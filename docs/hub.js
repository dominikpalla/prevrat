// Sněmovna: lobby, místa hráčů, chat a rozehraná hra. Běží v prohlížeči zakladatele.
// Neví nic o síti: každý klient je jen dvojice funkcí send a close.
import { createGame, act, pending, viewFor, revive, RuleError, MIN, MAX, MODES } from './engine.js';
import { decide } from './bots.js';

const BOT_NAMES = ['Hedvika', 'Bohumil', 'Klotylda', 'Ctibor', 'Žofie', 'Oldřich', 'Leopolda', 'Evžen', 'Amálie'];
const MAX_MESSAGE = 4096;
const SILENCE = 15e3; // po takové době ticha je hráč odpojený
const fail = (msg) => { throw new RuleError(msg); };
const clean = (raw, max) => String(raw ?? '').normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max);

export function createHub({ code, saved = null, onSave = () => {}, botDelay = 1400 }) {
  const room = saved
    ? { code, host: saved.host, chat: saved.chat, mode: saved.mode ?? 'vybor', seats: saved.seats.map((s) => ({ ...s, client: null })), game: saved.game && revive(saved.game) }
    : { code, host: null, mode: 'vybor', chat: [], seats: [], game: null };
  let botTimer;
  let closed = false;

  const snapshot = () => ({
    host: room.host, mode: room.mode, chat: room.chat, game: room.game,
    seats: room.seats.map(({ id, token, name, bot }) => ({ id, token, name, bot })),
  });
  const send = (client, msg) => client.send(JSON.stringify(msg));

  function viewOf(seat) {
    return {
      code, host: room.host, mode: room.mode, you: seat.id, min: MIN, max: MAX, chat: room.chat,
      seats: room.seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, online: s.bot || !!s.client, look: i })),
      game: room.game ? viewFor(room.game, seat.id) : null,
    };
  }

  function update() {
    if (closed) return;
    onSave(snapshot());
    for (const s of room.seats) if (s.client) send(s.client, { t: 'state', ...viewOf(s) });
    clearTimeout(botTimer);
    if (!room.game) return;
    const id = pending(room.game).find((pid) => room.seats.find((s) => s.id === pid).bot);
    if (!id) return;
    botTimer = setTimeout(() => {
      act(room.game, id, ...decide(viewFor(room.game, id)));
      update();
    }, botDelay * (0.6 + Math.random() * 0.8));
  }

  function addSeat(name, bot) {
    if (!name) fail('Napiš svoje jméno.');
    if (room.game) fail('Tahle hra už běží.');
    if (room.seats.length >= MAX) fail('Sněmovna je plná.');
    if (room.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) fail('Tohle jméno už ve sněmovně je.');
    const seat = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name, bot, client: null };
    room.seats.push(seat);
    return seat;
  }

  const hostOnly = (client) => { if (!client.seat || client.seat.id !== room.host) fail('Tohle může jen zakladatel sněmovny.'); };

  const handlers = {
    join(client, m) {
      if (client.seat) return;
      let seat = m.token && room.seats.find((s) => s.token === m.token);
      if (!seat && m.token) return send(client, { t: 'gone' });
      seat ||= addSeat(clean(m.name, 16), false);
      if (client.local) room.host = seat.id;
      if (seat.client) {
        seat.client.seat = null;
        send(seat.client, { t: 'replaced' });
        seat.client.close();
      }
      seat.client = client;
      seat.bot = false; // hráč se vrátil, bot mu místo uvolní
      client.seat = seat;
      send(client, { t: 'joined', code, token: seat.token });
      update();
    },
    ping(client) { send(client, { t: 'pong' }); },
    leave(client) {
      const { seat } = client;
      if (!seat || seat.id === room.host) return;
      client.seat = seat.client = null;
      if (room.game) seat.bot = true;
      else room.seats = room.seats.filter((s) => s !== seat);
      update();
    },
    addBot(client) {
      hostOnly(client);
      const used = new Set(room.seats.map((s) => s.name));
      addSeat(BOT_NAMES.find((n) => !used.has(n)) || `Bot ${room.seats.length}`, true);
      update();
    },
    // V lobby hráče odebere, v rozehrané hře ho nahradí botem, dokud se nevrátí.
    kick(client, m) {
      hostOnly(client);
      const seat = room.seats.find((s) => s.id === m.id);
      if (!seat || seat === client.seat) fail('Tohohle hráče odebrat nejde.');
      if (room.game) {
        if (seat.client) fail('Botem jde nahradit jen odpojeného hráče.');
        seat.bot = true;
      } else {
        room.seats = room.seats.filter((s) => s !== seat);
        if (seat.client) { seat.client.seat = null; send(seat.client, { t: 'gone' }); }
      }
      update();
    },
    mode(client, m) {
      hostOnly(client);
      if (room.game) fail('Režim jde změnit jen v lobby.');
      if (!Object.hasOwn(MODES, m.mode)) fail('Neznámý režim.');
      room.mode = m.mode;
      update();
    },
    start(client) {
      hostOnly(client);
      if (room.game && room.game.phase !== 'over') fail('Hra už běží.');
      room.game = createGame(room.seats.map(({ id, name }) => ({ id, name })), undefined, room.mode);
      update();
    },
    lobby(client) {
      hostOnly(client);
      if (room.game?.phase !== 'over') fail('Hra ještě neskončila.');
      room.game = null;
      update();
    },
    act(client, m) {
      if (!client.seat || !room.game) fail('Hra ještě nezačala.');
      act(room.game, client.seat.id, String(m.type), m.payload ?? {});
      update();
    },
    chat(client, m) {
      const { seat } = client;
      const text = clean(m.text, 200);
      if (!seat || !text) return;
      const g = room.game;
      if (g && g.phase !== 'over' && !g.players[seat.id].alive) fail('Vyloučení do konce hry mlčí.');
      room.chat.push({ id: seat.id, name: seat.name, text });
      if (room.chat.length > 60) room.chat.shift();
      update();
    },
  };

  const clients = new Set();

  function connect(sendRaw, close, { local = false } = {}) {
    const client = { send: sendRaw, close, local, seat: null, seen: Date.now(), budget: 20, refilled: Date.now() };
    clients.add(client);
    client.receive = (raw) => {
      if (closed) return;
      const now = Date.now();
      client.seen = now;
      client.budget = Math.min(20, client.budget + (now - client.refilled) / 200);
      client.refilled = now;
      if (client.budget < 1) return send(client, { t: 'error', text: 'Pomaleji, prosím.' });
      client.budget--;
      try {
        if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) fail('Neplatná zpráva.');
        const m = JSON.parse(raw);
        if (!m || !Object.hasOwn(handlers, m.t)) fail('Neznámá zpráva.');
        handlers[m.t](client, m);
      } catch (e) {
        if (!(e instanceof RuleError || e instanceof SyntaxError)) console.error(e);
        send(client, { t: 'error', text: e instanceof RuleError ? e.message : 'Neplatná zpráva.' });
      }
    };
    client.drop = () => {
      clients.delete(client);
      const { seat } = client;
      if (!seat || seat.client !== client) return;
      client.seat = seat.client = null;
      update();
    };
    return client;
  }

  // Hlídá odmlčené hráče. Když spal sám zakladatel, dá všem čas se znovu ozvat.
  let lastTick = Date.now();
  const watchdog = setInterval(() => {
    const now = Date.now();
    const slept = now - lastTick > 8e3;
    lastTick = now;
    for (const c of [...clients]) {
      if (c.local) continue;
      if (slept) c.seen = now;
      else if (now - c.seen > SILENCE) { c.drop(); c.close(); }
    }
  }, 3000);

  if (saved) update();

  return {
    connect,
    close() {
      for (const c of clients) if (!c.local) send(c, { t: 'closed' });
      closed = true;
      clearTimeout(botTimer);
      clearInterval(watchdog);
    },
  };
}
