import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGame, act, pending, viewFor, RuleError, MIN, MAX } from './engine.js';
import { decide } from './bots.js';

const PUBLIC = new URL('../public/', import.meta.url);
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/art.js': ['art.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // bez I a O, pletou se s číslicemi
const BOT_NAMES = ['Hedvika', 'Bohumil', 'Klotylda', 'Ctibor', 'Žofie', 'Oldřich', 'Leopolda', 'Evžen', 'Amálie'];

export function startServer({ port = 3000, botDelay = 1400, maxRooms = 500, idleMs = 2 * 3600e3 } = {}) {
  const rooms = new Map();

  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/healthz') return res.end('ok');
    const file = FILES[path];
    if (!file || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Nenalezeno');
    }
    try {
      const body = await readFile(new URL(file[0], PUBLIC));
      res.writeHead(200, {
        'content-type': file[1],
        'cache-control': 'no-cache',
        'x-content-type-options': 'nocheck',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  const wss = new WebSocketServer({ server, maxPayload: 4096 });

  const send = (ws, msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };
  const fail = (msg) => { throw new RuleError(msg); };

  function cleanName(raw) {
    const name = String(raw ?? '').normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16);
    return name || fail('Napiš svoje jméno.');
  }

  function roomView(room, seat) {
    return {
      code: room.code, host: room.host, you: seat.id, min: MIN, max: MAX, chat: room.chat,
      seats: room.seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, online: s.bot || !!s.ws, look: i })),
      game: room.game ? viewFor(room.game, seat.id) : null,
    };
  }

  function update(room) {
    room.touched = Date.now();
    for (const s of room.seats) if (s.ws) send(s.ws, { t: 'state', ...roomView(room, s) });
    clearTimeout(room.timer);
    if (!room.game) return;
    const id = pending(room.game).find((pid) => room.seats.find((s) => s.id === pid).bot);
    if (!id) return;
    room.timer = setTimeout(() => {
      act(room.game, id, ...decide(viewFor(room.game, id)));
      update(room);
    }, botDelay * (0.6 + Math.random() * 0.8));
  }

  function addSeat(room, name, bot, ws = null) {
    if (room.game) fail('Tahle hra už běží.');
    if (room.seats.length >= MAX) fail('Sněmovna je plná.');
    if (room.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) fail('Tohle jméno už ve sněmovně je.');
    const seat = { id: randomUUID().slice(0, 8), token: randomUUID(), name, bot, ws };
    room.seats.push(seat);
    return seat;
  }

  function attach(ws, room, seat) {
    if (seat.ws && seat.ws !== ws) {
      seat.ws.seat = null;
      send(seat.ws, { t: 'replaced' });
      seat.ws.close();
    }
    seat.ws = ws;
    seat.bot = false;
    ws.room = room;
    ws.seat = seat;
    send(ws, { t: 'joined', code: room.code, token: seat.token });
  }

  function dropRoom(room) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
  }

  function passHost(room) {
    const next = room.seats.find((s) => s.ws) || room.seats.find((s) => !s.bot);
    if (next) room.host = next.id;
  }

  const handlers = {
    create(ws, m) {
      if (ws.seat) fail('Už v jedné sněmovně sedíš.');
      if (rooms.size >= maxRooms) fail('Server je plný, zkus to později.');
      const name = cleanName(m.name);
      let code;
      do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
      const room = { code, seats: [], host: null, game: null, chat: [], timer: null, touched: Date.now() };
      rooms.set(code, room);
      const seat = addSeat(room, name, false);
      room.host = seat.id;
      attach(ws, room, seat);
      update(room);
    },
    join(ws, m) {
      if (ws.seat) fail('Už v jedné sněmovně sedíš.');
      const room = rooms.get(String(m.code ?? '').trim().toUpperCase());
      if (!room) {
        if (m.token) return send(ws, { t: 'gone' });
        fail('Sněmovna s tímhle kódem neexistuje.');
      }
      const known = m.token && room.seats.find((s) => s.token === m.token);
      if (!known && m.token && !m.name) return send(ws, { t: 'gone' });
      attach(ws, room, known || addSeat(room, cleanName(m.name), false));
      update(room);
    },
    leave(ws) {
      const { room, seat } = ws;
      if (!room) return;
      ws.room = ws.seat = null;
      seat.ws = null;
      if (room.game) seat.bot = true;
      else room.seats = room.seats.filter((s) => s !== seat);
      if (!room.seats.some((s) => !s.bot)) return dropRoom(room);
      if (room.host === seat.id) passHost(room);
      update(room);
    },
    addBot(ws) {
      asHost(ws);
      const used = new Set(ws.room.seats.map((s) => s.name));
      addSeat(ws.room, BOT_NAMES.find((n) => !used.has(n)) || `Bot ${ws.room.seats.length}`, true);
      update(ws.room);
    },
    // V lobby hráče odebere, v rozehrané hře ho nahradí botem.
    kick(ws, m) {
      const room = asHost(ws);
      const seat = room.seats.find((s) => s.id === m.id);
      if (!seat || seat === ws.seat) fail('Tohohle hráče odebrat nejde.');
      if (room.game) {
        if (seat.ws) fail('Botem jde nahradit jen odpojeného hráče.');
        seat.bot = true;
      } else {
        room.seats = room.seats.filter((s) => s !== seat);
        if (seat.ws) { seat.ws.room = seat.ws.seat = null; send(seat.ws, { t: 'gone' }); }
      }
      update(room);
    },
    start(ws) {
      const room = asHost(ws);
      if (room.game && room.game.phase !== 'over') fail('Hra už běží.');
      room.game = createGame(room.seats.map(({ id, name }) => ({ id, name })));
      update(room);
    },
    lobby(ws) {
      const room = asHost(ws);
      if (room.game?.phase !== 'over') fail('Hra ještě neskončila.');
      room.game = null;
      update(room);
    },
    act(ws, m) {
      if (!ws.room?.game) fail('Hra ještě nezačala.');
      act(ws.room.game, ws.seat.id, String(m.type), m.payload ?? {});
      update(ws.room);
    },
    chat(ws, m) {
      const { room, seat } = ws;
      const text = String(m.text ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 200);
      if (!room || !text) return;
      const g = room.game;
      if (g && g.phase !== 'over' && !g.players[seat.id].alive) fail('Vyloučení do konce hry mlčí.');
      room.chat.push({ id: seat.id, name: seat.name, text });
      if (room.chat.length > 60) room.chat.shift();
      update(room);
    },
  };

  function asHost(ws) {
    if (!ws.room || ws.room.host !== ws.seat.id) fail('Tohle může jen zakladatel sněmovny.');
    return ws.room;
  }

  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.budget = 20;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', (raw) => {
      if (ws.budget-- <= 0) return send(ws, { t: 'error', text: 'Pomaleji, prosím.' });
      try {
        const m = JSON.parse(raw);
        if (!m || !Object.hasOwn(handlers, m.t)) fail('Neznámá zpráva.');
        handlers[m.t](ws, m);
      } catch (e) {
        if (!(e instanceof RuleError || e instanceof SyntaxError)) console.error(e);
        send(ws, { t: 'error', text: e instanceof RuleError ? e.message : 'Neplatná zpráva.' });
      }
    });
    ws.on('close', () => {
      const { room, seat } = ws;
      if (!seat || seat.ws !== ws) return;
      seat.ws = null;
      if (room.host === seat.id && room.seats.some((s) => s.ws)) passHost(room);
      update(room);
    });
  });

  const refill = setInterval(() => { for (const ws of wss.clients) ws.budget = Math.min(20, ws.budget + 5); }, 1000);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
    for (const room of rooms.values()) {
      if (!room.seats.some((s) => s.ws) && Date.now() - room.touched > idleMs) dropRoom(room);
    }
  }, 30e3);

  server.on('close', () => {
    clearInterval(refill); clearInterval(heartbeat);
    for (const room of rooms.values()) clearTimeout(room.timer);
  });
  return new Promise((resolve) => server.listen(port, () => resolve({
    port: server.address().port,
    rooms,
    close: () => { for (const ws of wss.clients) ws.terminate(); return new Promise((r) => server.close(r)); },
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startServer({ port: Number(process.env.PORT) || 3000 });
  console.log(`Převrat běží na http://localhost:${port}`);
}
