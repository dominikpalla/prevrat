import test from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../docs/hub.js';

function room(t, opts = {}) {
  let last = null;
  const hub = createHub({ code: 'ABCDE', botDelay: 1, onSave: (r) => { last = JSON.stringify(r); }, ...opts });
  t.after(() => hub.close());
  const client = (local = false) => {
    const inbox = [];
    const c = hub.connect((raw) => inbox.push(JSON.parse(raw)), () => {}, { local });
    return {
      inbox, raw: c.receive, drop: c.drop,
      say(m) { c.receive(JSON.stringify(m)); return inbox.at(-1); },
      get state() { return inbox.findLast((m) => m.t === 'state'); },
      get token() { return inbox.findLast((m) => m.t === 'joined').token; },
    };
  };
  return { hub, client, saved: () => JSON.parse(last) };
}
const fill = (host, n) => { for (let i = host.state.seats.length; i < n; i++) host.say({ t: 'addBot' }); };

test('lobby hlídá jména, práva a počet hráčů', (t) => {
  const { client } = room(t);
  const a = client(true); const b = client();
  a.say({ t: 'join', name: 'Ája' });
  assert.match(b.say({ t: 'join', name: 'ája' }).text, /jméno/);
  assert.match(b.say({ t: 'join', name: '  ' }).text, /jméno/);
  b.say({ t: 'join', name: 'Bára' });
  assert.equal(b.state.host, a.state.you);
  assert.match(b.say({ t: 'start' }).text, /zakladatel/);
  assert.match(a.say({ t: 'start' }).text, /5 až 10/);
  fill(a, 5);
  a.say({ t: 'start' });
  assert.ok(b.state.game);
  assert.ok(!JSON.stringify(b.inbox).includes(a.token), 'cizí token unikl');
});

test('odpojený hráč se vrátí na svoje místo, i když ho mezitím hraje bot', (t) => {
  const { client } = room(t, { botDelay: 1e6 });
  const a = client(true); const b = client();
  a.say({ t: 'join', name: 'A' }); b.say({ t: 'join', name: 'B' });
  fill(a, 5); a.say({ t: 'start' });
  const { you, game } = b.state;
  const seat = () => a.state.seats.find((s) => s.id === you);
  b.drop();
  assert.equal(seat().online, false);
  a.say({ t: 'kick', id: you });
  assert.equal(seat().bot, true);
  const b2 = client();
  b2.say({ t: 'join', token: b.token });
  assert.equal(seat().bot, false);
  assert.equal(seat().online, true);
  assert.equal(b2.state.you, you);
  assert.equal(b2.state.game.me.role, game.me.role);
});

test('návrat se starým spojením ho nahradí a pozdní odpojení starého nevadí', (t) => {
  const { client } = room(t);
  const a = client(true); const b = client();
  a.say({ t: 'join', name: 'A' }); b.say({ t: 'join', name: 'B' });
  const b2 = client();
  b2.say({ t: 'join', token: b.token });
  assert.equal(b.inbox.at(-1).t, 'replaced');
  b.drop();
  assert.ok(a.state.seats.every((s) => s.online));
});

test('zakladatel obnoví rozehranou hru z uložených dat', (t) => {
  const first = room(t, { botDelay: 1e6 });
  const a = first.client(true); const b = first.client();
  a.say({ t: 'join', name: 'A' }); b.say({ t: 'join', name: 'B' });
  fill(a, 7); a.say({ t: 'start' });
  const before = a.state.game;

  const second = room(t, { botDelay: 1e6, saved: first.saved() });
  const a2 = second.client(true); const b2 = second.client();
  a2.say({ t: 'join', token: a.token });
  assert.deepEqual(a2.state.game, before);
  assert.equal(a2.state.host, a2.state.you);
  b2.say({ t: 'join', token: b.token });
  assert.equal(b2.state.game.me.role, b.state.game.me.role);
  assert.equal(second.client().say({ t: 'join', token: 'cizí' }).t, 'gone');
});

test('nesmyslné zprávy sněmovnu neshodí', (t) => {
  const { client } = room(t);
  const a = client(true); const x = client();
  a.say({ t: 'join', name: '<b>x</b>' });
  for (const raw of ['{', 'null', '[]', '{"t":"__proto__"}', '{"t":"act"}', '{"t":"kick"}', '{"t":"leave"}', '{"t":"chat"}', 'x'.repeat(9999), 42, null]) x.raw(raw);
  for (let i = 0; i < 50; i++) x.say({ t: 'ping' });
  assert.match(x.inbox.at(-1).text, /Pomaleji/);
  assert.equal(a.say({ t: 'addBot' }).seats.length, 2);
});

test('režim volí jen zakladatel a přežije uložení', (t) => {
  const first = room(t, { botDelay: 1e6 });
  const a = first.client(true); const b = first.client();
  a.say({ t: 'join', name: 'A' }); b.say({ t: 'join', name: 'B' });
  assert.match(b.say({ t: 'mode', mode: 'vlada' }).text, /zakladatel/);
  assert.match(a.say({ t: 'mode', mode: 'constructor' }).text, /Neznámý/);
  a.say({ t: 'mode', mode: 'vlada' });
  fill(a, 5); a.say({ t: 'start' });
  assert.equal(b.state.game.mode, 'vlada');
  const second = room(t, { botDelay: 1e6, saved: first.saved() });
  const a2 = second.client(true);
  a2.say({ t: 'join', token: a.token });
  assert.equal(a2.state.mode, 'vlada');
  assert.deepEqual(a2.state.game, a.state.game);
});
