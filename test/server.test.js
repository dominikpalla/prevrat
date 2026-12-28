import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer } from '../src/server.js';

async function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const seen = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    seen.push(m);
    for (const w of [...waiters]) if (w.test(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  await new Promise((r) => ws.on('open', r));
  return {
    ws, seen,
    send: (m) => ws.send(JSON.stringify(m)),
    // Čeká na příští zprávu, která vyhoví podmínce.
    next: (check) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('zpráva nedorazila')), 8000);
      waiters.push({ test: check, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    }),
  };
}
const ask = (c, msg, check) => { const p = c.next(check); c.send(msg); return p; };

test('lobby, hra s boty, odpojení a návrat', async (t) => {
  const srv = await startServer({ port: 0, botDelay: 1 });
  t.after(() => srv.close());
  const a = await client(srv.port);
  const { code, token } = await ask(a, { t: 'create', name: 'Ája' }, (m) => m.t === 'joined');

  const b = await client(srv.port);
  assert.match((await ask(b, { t: 'join', code: 'ZZZZZ', name: 'B' }, (m) => m.t === 'error')).text, /neexistuje/);
  assert.match((await ask(b, { t: 'join', code, name: 'ája' }, (m) => m.t === 'error')).text, /jméno/);
  await ask(b, { t: 'join', code: code.toLowerCase(), name: 'Bára' }, (m) => m.t === 'state');
  assert.match((await ask(b, { t: 'start' }, (m) => m.t === 'error')).text, /zakladatel/);
  assert.match((await ask(a, { t: 'start' }, (m) => m.t === 'error')).text, /5 až 10/);
  for (let n = 3; n <= 5; n++) await ask(a, { t: 'addBot' }, (m) => m.t === 'state' && m.seats.length === n);
  await ask(a, { t: 'start' }, (m) => m.t === 'state' && m.game);
  assert.ok(!JSON.stringify(b.seen).includes(token), 'cizí token unikl');

  // Zakladatel vypadne, místo zůstane a vlastnictví přejde.
  const moved = b.next((m) => m.t === 'state' && !m.seats.find((s) => s.name === 'Ája').online);
  a.ws.close();
  const lost = await moved;
  assert.equal(lost.host, lost.you);
  const a2 = await client(srv.port);
  const back = await ask(a2, { t: 'join', code, token }, (m) => m.t === 'state');
  assert.equal(back.seats.find((s) => s.id === back.you).name, 'Ája');

  // Oba odejdou z rozehrané hry: místnost zmizí.
  b.send({ t: 'leave' });
  a2.send({ t: 'leave' });
  for (let i = 0; i < 50 && srv.rooms.size; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(srv.rooms.size, 0);
});

test('nesmyslné zprávy server neshodí', async (t) => {
  const srv = await startServer({ port: 0 });
  t.after(() => srv.close());
  const c = await client(srv.port);
  for (const raw of ['{', 'null', '[]', '{"t":"__proto__"}', '{"t":"act"}', '{"t":"kick"}', '{"t":"leave"}', '{"t":"chat"}']) c.ws.send(raw);
  await ask(c, { t: 'create', name: '<b>x</b>' }, (m) => m.t === 'state');
  await ask(c, { t: 'act', type: 'vote' }, (m) => m.t === 'error');
  const res = await fetch(`http://localhost:${srv.port}/..%2fpackage.json`);
  assert.equal(res.status, 404);
  assert.equal((await fetch(`http://localhost:${srv.port}/`)).status, 200);
});
