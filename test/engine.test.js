import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, pending, viewFor, living, INTRUDERS, RULES, GOV_RULES, MIN, MAX } from '../docs/engine.js';
import { decide } from '../docs/bots.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const byRole = (g, role) => g.order.filter((id) => g.players[id].role === role);
const others = (g) => living(g).filter((id) => id !== g.chair);

function voteAll(g, yes) { for (const id of pending(g)) act(g, id, 'vote', { yes }); }
// Sestaví výbor s předem danými návrhy.
function work(g, tokens, pair = others(g).slice(0, 2)) {
  act(g, g.chair, 'nominate', { pair });
  voteAll(g, true);
  pair.forEach((id, i) => { g.hands[id] = [tokens[i], 'zakon']; });
  pair.forEach((id) => act(g, id, 'deliver', { index: 0 }));
}

test('počty rolí sedí pro všechny velikosti', () => {
  for (let n = MIN; n <= MAX; n++) {
    const g = createGame(people(n));
    assert.equal(byRole(g, 'diktator').length, 1);
    assert.equal(byRole(g, 'fasista').length, INTRUDERS[n] - 1);
    assert.equal(byRole(g, 'demokrat').length, n - INTRUDERS[n]);
  }
  assert.throws(() => createGame(people(4)));
  assert.throws(() => createGame(people(11)));
});

test('pohled demokrata neprozradí cizí role ani návrhy', () => {
  const g = createGame(people(7));
  const democrat = byRole(g, 'demokrat')[0];
  const v = viewFor(g, democrat);
  assert.deepEqual(v.me.knows, []);
  assert.ok(v.players.every((p) => p.role === null && p.team === null));
  act(g, g.chair, 'nominate', { pair: others(g).slice(0, 2) });
  voteAll(g, true);
  const outsider = g.order.find((id) => !g.pair.includes(id));
  const text = JSON.stringify(viewFor(g, outsider));
  assert.equal(viewFor(g, outsider).me.hand, null);
  assert.ok(!text.includes('"hands"') && !text.includes('"delivered"'));
});

test('hlasy jsou tajné, dokud neodhlasují všichni', () => {
  const g = createGame(people(5));
  act(g, g.chair, 'nominate', { pair: others(g).slice(0, 2) });
  act(g, g.order[0], 'vote', { yes: false });
  assert.ok(!('votes' in viewFor(g, g.order[1])));
  assert.equal(g.history.length, 0);
});

test('Diktátor zná fašisty jen v malé hře', () => {
  for (const [n, size] of [[5, 1], [6, 1], [7, 0], [10, 0]]) {
    const g = createGame(people(n));
    assert.equal(viewFor(g, byRole(g, 'diktator')[0]).me.knows.length, size);
    assert.equal(viewFor(g, byRole(g, 'fasista')[0]).me.knows.length, INTRUDERS[n] - 1);
  }
});

test('neplatné tahy neprojdou', () => {
  const g = createGame(people(5));
  const [a, b] = others(g);
  assert.throws(() => act(g, a, 'nominate', { pair: [b, g.chair] }), /na tahu/);
  assert.throws(() => act(g, g.chair, 'nominate', { pair: [a, a] }));
  assert.throws(() => act(g, g.chair, 'nominate', { pair: [g.chair, a] }));
  assert.throws(() => act(g, g.chair, 'constructor', {}), /Neznámý/);
  act(g, g.chair, 'nominate', { pair: [a, b] });
  act(g, a, 'vote', { yes: true });
  assert.throws(() => act(g, a, 'vote', { yes: false }), /na tahu/);
});

test('stejná dvojice není ve výboru dvakrát po sobě', () => {
  const g = createGame(people(6));
  const pair = g.order.slice(2, 4);
  work(g, ['zakon', 'zakon'], pair);
  assert.throws(() => act(g, g.chair, 'nominate', { pair: [pair[1], pair[0]] }), /dvakrát/);
});

test('nerozhodné hlasování výbor zamítne a tři zamítnutí vyvolají nepokoje', () => {
  const g = createGame(people(6));
  act(g, g.chair, 'nominate', { pair: others(g).slice(0, 2) });
  g.order.forEach((id, i) => act(g, id, 'vote', { yes: i < 3 }));
  assert.equal(g.rejected, 1);
  for (let i = 0; i < 2; i++) { act(g, g.chair, 'nominate', { pair: others(g).slice(0, 2) }); voteAll(g, false); }
  assert.equal(g.laws + g.decrees, 1);
  assert.equal(g.rejected, 0);
  assert.equal(g.history.at(-1).type, 'riot');
});

test('2. dekret spustí prověrku a Diktátor projde jako demokrat', () => {
  const g = createGame(people(7));
  const dictator = byRole(g, 'diktator')[0];
  const spy = byRole(g, 'fasista')[0];
  g.chair = byRole(g, 'demokrat')[0];
  const chair = g.chair;
  work(g, ['dekret', 'dekret']);
  assert.equal(g.phase, 'check');
  act(g, chair, 'check', { target: dictator });
  assert.equal(viewFor(g, chair).me.checked[dictator], 'demokrat');
  g.phase = 'check'; g.chair = chair;
  act(g, chair, 'check', { target: spy });
  assert.equal(viewFor(g, chair).me.checked[spy], 'fasista');
  assert.deepEqual(viewFor(g, dictator).me.checked, {});
});

test('vyloučení platí jen při jasném výsledku, pád Diktátora končí hru', () => {
  const start = () => { const g = createGame(people(5)); g.decrees = 2; work(g, ['dekret', 'zakon']); assert.equal(g.phase, 'expel'); return g; };
  let g = start();
  g.order.forEach((id) => act(g, id, 'expel', { target: null }));
  assert.equal(living(g).length, 5);
  assert.equal(g.phase, 'nominate');
  g = start();
  const dictator = byRole(g, 'diktator')[0];
  g.order.forEach((id) => act(g, id, 'expel', { target: id === dictator ? null : dictator }));
  assert.equal(g.winner, 'demokrat');
  assert.equal(g.reason, 'expelled');
});

test('oba cíle naráz znamenají výhru fašistů', () => {
  const g = createGame(people(5));
  g.laws = RULES.lawGoal - 1; g.decrees = RULES.decreeGoal - 1;
  work(g, ['dekret', 'zakon']);
  assert.equal(g.winner, 'fasista');
});

test('hry botů vždy doběhnou a návrhy se neztrácejí', () => {
  for (let n = MIN; n <= MAX; n++) {
    for (let i = 0; i < 100; i++) {
      const g = createGame(people(n));
      for (let step = 0; g.phase !== 'over'; step++) {
        assert.ok(step < 2000, 'hra se zasekla');
        const pid = pending(g)[0];
        act(g, pid, ...decide(viewFor(g, pid)));
        const inHands = Object.values(g.hands).flat().length;
        assert.equal(g.bag.length + g.discard.length + g.laws + g.decrees + inHands, RULES.bagSize);
      }
    }
  }
});

const gov = (n) => createGame(people(n), undefined, 'vlada');
function form(g, minister) { act(g, g.chair, 'nominate', { pair: [minister] }); voteAll(g, true); }

test('Vláda: předsedající pošle dva ze čtyř, ministr prosadí jeden a návrhy zůstanou tajné', () => {
  const g = gov(7);
  const minister = others(g)[0];
  const chair = g.chair;
  form(g, minister);
  g.hands[chair] = ['zakon', 'dekret', 'dekret', 'zakon'];
  assert.equal(viewFor(g, minister).me.hand, null);
  assert.throws(() => act(g, chair, 'sift', { keep: [1, 1] }));
  assert.throws(() => act(g, minister, 'sift', { keep: [0, 1] }), /na tahu/);
  act(g, chair, 'sift', { keep: [0, 1] });
  assert.deepEqual(viewFor(g, minister).me.hand, ['zakon', 'dekret']);
  for (const id of g.order.filter((x) => x !== minister)) assert.equal(viewFor(g, id).me.hand, null);
  act(g, minister, 'enact', { index: 0 });
  assert.equal(g.laws, 1);
  const outsider = g.order.find((id) => id !== chair && id !== minister);
  assert.deepEqual(viewFor(g, outsider).me.drafts, []);
  assert.throws(() => act(g, g.chair, 'nominate', { pair: [minister === g.chair ? g.chair : minister] }));
});

test('Vláda: Diktátor vyhraje jako ministr až od 3. dekretu', () => {
  for (const [decrees, over] of [[GOV_RULES.coupFrom - 1, false], [GOV_RULES.coupFrom, true]]) {
    const g = gov(7);
    const dictator = byRole(g, 'diktator')[0];
    g.chair = byRole(g, 'demokrat')[0];
    g.decrees = decrees;
    form(g, dictator);
    assert.equal(g.phase === 'over', over);
    assert.equal(g.history.at(-1).cleared, false);
    if (over) assert.equal(g.reason, 'coup');
  }
  const g = gov(7);
  const [a, b] = byRole(g, 'demokrat');
  g.chair = a; g.decrees = 3;
  form(g, b);
  assert.equal(g.history.at(-1).cleared, true);
});

test('Vláda: umlčený hráč vynechá právě jedno hlasování', () => {
  const g = gov(5);
  const chair = g.chair;
  const target = others(g)[2];
  g.phase = 'censor';
  act(g, chair, 'censor', { target });
  for (const expected of [4, 5]) {
    act(g, g.chair, 'nominate', { pair: [others(g)[0]] });
    assert.equal(pending(g).length, expected);
    voteAll(g, false);
  }
});

test('Vláda: hry botů vždy doběhnou a návrhy se neztrácejí', () => {
  for (let n = MIN; n <= MAX; n++) {
    for (let i = 0; i < 100; i++) {
      const g = gov(n);
      for (let step = 0; g.phase !== 'over'; step++) {
        assert.ok(step < 2000, 'hra se zasekla');
        const pid = pending(g)[0];
        act(g, pid, ...decide(viewFor(g, pid)));
        const inHands = Object.values(g.hands).flat().length;
        assert.equal(g.bag.length + g.discard.length + g.laws + g.decrees + inHands, GOV_RULES.bagSize);
      }
    }
  }
});
