// Pravidla hry. Čistá logika bez sítě i bez stránky: stav se mění jen přes exportované funkce.
export const MIN = 5;
export const MAX = 10;
// Režim Výbor: dva zpravodajové předloží každý jeden návrh.
export const RULES = {
  pairSize: 2,
  lawGoal: 7,
  decreeGoal: 7,
  bagSize: 32,
  maxRejected: 3,
  // Co se stane, když projde n-tý dekret.
  events: { 2: 'check', 3: 'expel', 4: 'check', 5: 'expel' },
};
// Režim Vláda: předsedající a ministr spolu projednají čtyři návrhy, platit začne jeden.
export const GOV_RULES = {
  pairSize: 1,
  lawGoal: 5,
  decreeGoal: 5,
  bagSize: 32,
  maxRejected: 3,
  coupFrom: 3, // od tolika dekretů vyhrává Diktátor, když se stane ministrem
  events: { 1: 'check', 2: 'censor', 3: 'expel', 4: 'expel' },
};
export const MODES = { vybor: RULES, vlada: GOV_RULES };
// Počet fašistů včetně Diktátora.
export const INTRUDERS = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 4, 10: 4 };

// Zákony v balíčku podle počtu hráčů, vyladěno přes npm run balance. Zbytek jsou dekrety.
export const BAG_LAWS = { 5: 14, 6: 12, 7: 14, 8: 13, 9: 14, 10: 13 };

export const GOV_BAG_LAWS = { 5: 9, 6: 7, 7: 9, 8: 8, 9: 9, 10: 8 };
const bagLaws = (mode, n) => (mode === 'vlada' ? GOV_BAG_LAWS : BAG_LAWS)[n];
export const rulesOf = (g) => MODES[g.mode ?? 'vybor'];

export class RuleError extends Error {}
const need = (ok, msg) => { if (!ok) throw new RuleError(msg); };

// Rovnoměrné náhodné číslo 0 až n-1 z kryptografického zdroje.
export function randomInt(n) {
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createGame(people, rng = randomInt, mode = 'vybor') {
  need(Object.hasOwn(MODES, mode), 'Neznámý režim.');
  const n = people.length;
  need(n >= MIN && n <= MAX, `Hra je pro ${MIN} až ${MAX} hráčů.`);
  const roles = shuffle(
    Array.from({ length: n }, (_, i) => (i === 0 ? 'diktator' : i < INTRUDERS[n] ? 'fasista' : 'demokrat')), rng);
  const order = shuffle(people.map((p) => p.id), rng);
  const g = {
    rng, mode, order, players: {}, phase: 'nominate',
    chair: order[0], pair: null, lastPair: null, rejected: 0,
    laws: 0, decrees: 0, discard: [],
    bag: shuffle(Array.from({ length: MODES[mode].bagSize }, (_, i) => (i < bagLaws(mode, n) ? 'zakon' : 'dekret')), rng),
    votes: {}, hands: {}, delivered: {}, queue: [], censored: null,
    history: [], winner: null, reason: null,
  };
  people.forEach((p, i) => {
    g.players[p.id] = { id: p.id, name: p.name, role: roles[i], alive: true, checked: {}, drafts: [] };
  });
  return g;
}

// Uložená hra je čistý JSON, generátor náhody se doplní znovu.
export const revive = (saved) => ({ ...saved, rng: randomInt });

export const teamOf = (role) => (role === 'demokrat' ? 'demokrat' : 'fasista');
export const living = (g) => g.order.filter((id) => g.players[id].alive);

export function pairBanned(g, a, b = a) {
  return !!g.lastPair && living(g).length > 3 && g.lastPair.includes(a) && g.lastPair.includes(b);
}

// Kdo je právě na tahu.
export function pending(g) {
  switch (g.phase) {
    case 'nominate': case 'check': case 'censor': case 'sift': return [g.chair];
    case 'enact': return g.pair;
    case 'vote': return living(g).filter((id) => !(id in g.votes) && id !== g.censored);
    case 'expel': return living(g).filter((id) => !(id in g.votes));
    case 'draft': return g.pair.filter((id) => !(id in g.delivered));
    default: return [];
  }
}

function nextChair(g) {
  let i = g.order.indexOf(g.chair);
  do { i = (i + 1) % g.order.length; } while (!g.players[g.order[i]].alive);
  g.chair = g.order[i];
  g.pair = null;
  g.votes = {}; g.hands = {}; g.delivered = {};
  g.phase = 'nominate';
}

function finish(g, winner, reason) {
  g.winner = winner; g.reason = reason; g.phase = 'over'; g.queue = [];
}

function draw(g) {
  if (!g.bag.length) g.bag = shuffle(g.discard.splice(0), g.rng);
  return g.bag.pop();
}

function store(g, token) {
  if (token === 'zakon') g.laws++; else g.decrees++;
}

function checkGoals(g) {
  // Když oba cíle padnou v jednom výboru, vyhrávají fašisté.
  if (g.decrees >= rulesOf(g).decreeGoal) finish(g, 'fasista', 'decrees');
  else if (g.laws >= rulesOf(g).lawGoal) finish(g, 'demokrat', 'laws');
  return g.phase === 'over';
}

function advance(g) {
  if (g.phase === 'over') return;
  while (g.queue.length) {
    const ev = g.queue.shift();
    g.votes = {};
    if (ev !== 'expel' && !g.players[g.chair].alive) continue;
    g.phase = ev;
    return;
  }
  nextChair(g);
}

function requireTurn(g, pid, phase) {
  need(g.phase === phase, 'Tenhle krok teď není na řadě.');
  need(pending(g).includes(pid), 'Teď nejsi na tahu.');
}

const actions = {
  nominate(g, pid, { pair }) {
    requireTurn(g, pid, 'nominate');
    const gov = g.mode === 'vlada';
    need(Array.isArray(pair) && pair.length === rulesOf(g).pairSize && new Set(pair).size === pair.length,
      gov ? 'Vyber jednoho ministra.' : 'Vyber dva různé zpravodaje.');
    need(pair.every((id) => id !== pid && living(g).includes(id)), 'Tuhle volbu navrhnout nejde.');
    need(!pairBanned(g, ...pair), gov ? 'Poslední ministr nesmí být ministrem znovu hned po sobě.' : 'Stejná dvojice nesmí být ve výboru dvakrát po sobě.');
    g.pair = [...pair]; g.votes = {}; g.phase = 'vote';
  },

  vote(g, pid, { yes }) {
    requireTurn(g, pid, 'vote');
    need(typeof yes === 'boolean', 'Neplatný hlas.');
    g.votes[pid] = yes;
    if (pending(g).length) return;
    const votes = { ...g.votes };
    const ayes = Object.values(votes).filter(Boolean).length;
    const passed = ayes * 2 > Object.keys(votes).length;
    const risky = passed && g.mode === 'vlada' && g.decrees >= rulesOf(g).coupFrom;
    const coup = risky && g.players[g.pair[0]].role === 'diktator';
    g.history.push({ type: 'vote', chair: g.chair, pair: [...g.pair], votes, passed, muted: g.censored, cleared: risky && !coup });
    g.censored = null;
    if (coup) return finish(g, 'fasista', 'coup');
    if (passed) {
      g.rejected = 0;
      g.lastPair = [...g.pair];
      g.hands = {}; g.delivered = {};
      if (g.mode === 'vlada') {
        g.hands[g.chair] = [draw(g), draw(g), draw(g), draw(g)];
        g.phase = 'sift';
        return;
      }
      for (const id of g.pair) g.hands[id] = [draw(g), draw(g)];
      g.phase = 'draft';
      return;
    }
    if (++g.rejected >= rulesOf(g).maxRejected) {
      g.rejected = 0;
      const token = draw(g);
      store(g, token);
      g.history.push({ type: 'riot', token });
      if (checkGoals(g)) return;
    }
    nextChair(g);
  },

  deliver(g, pid, { index }) {
    requireTurn(g, pid, 'draft');
    need(index === 0 || index === 1, 'Vyber jeden ze dvou návrhů.');
    g.delivered[pid] = index;
    if (pending(g).length) return;
    const before = g.decrees;
    const tokens = g.pair.map((id) => {
      const hand = g.hands[id];
      const token = hand[g.delivered[id]];
      g.discard.push(hand[1 - g.delivered[id]]);
      g.players[id].drafts.push({ no: g.history.length, hand: [...hand], delivered: token });
      return token;
    });
    tokens.forEach((t) => store(g, t));
    const decrees = tokens.filter((t) => t === 'dekret').length;
    // Zveřejní se jen součet, ne kdo co předložil.
    g.history.push({ type: 'report', chair: g.chair, pair: [...g.pair], decrees });
    g.hands = {}; g.delivered = {};
    if (checkGoals(g)) return;
    for (let e = before + 1; e <= g.decrees; e++) if (RULES.events[e]) g.queue.push(RULES.events[e]);
    advance(g);
  },

  // Předsedající pošle ministrovi dva návrhy ze čtyř.
  sift(g, pid, { keep }) {
    requireTurn(g, pid, 'sift');
    need(Array.isArray(keep) && keep.length === 2 && keep[0] !== keep[1] && keep.every((i) => [0, 1, 2, 3].includes(i)), 'Vyber dva návrhy ze čtyř.');
    const hand = g.hands[pid];
    const passed = hand.filter((_, i) => keep.includes(i));
    g.discard.push(...hand.filter((_, i) => !keep.includes(i)));
    g.players[pid].drafts.push({ no: g.history.length, hand, passed });
    g.hands = { [g.pair[0]]: passed };
    g.phase = 'enact';
  },

  enact(g, pid, { index }) {
    requireTurn(g, pid, 'enact');
    need(index === 0 || index === 1, 'Vyber jeden ze dvou návrhů.');
    const hand = g.hands[pid];
    const token = hand[index];
    g.discard.push(hand[1 - index]);
    g.players[pid].drafts.push({ no: g.history.length, hand: [...hand], delivered: token });
    store(g, token);
    g.history.push({ type: 'law', chair: g.chair, pair: [...g.pair], token });
    g.hands = {};
    if (checkGoals(g)) return;
    const ev = token === 'dekret' && rulesOf(g).events[g.decrees];
    if (ev) g.queue.push(ev);
    advance(g);
  },

  // Umlčený hráč vynechá příští hlasování o vládě.
  censor(g, pid, { target }) {
    requireTurn(g, pid, 'censor');
    need(target !== pid && living(g).includes(target), 'Tohohle hráče umlčet nejde.');
    g.censored = target;
    g.history.push({ type: 'censor', chair: pid, target });
    advance(g);
  },

  check(g, pid, { target }) {
    requireTurn(g, pid, 'check');
    need(target !== pid && living(g).includes(target), 'Tohohle hráče prověřit nejde.');
    // Diktátor má falešné papíry, takže prověrka ukáže demokrata.
    g.players[pid].checked[target] = g.players[target].role === 'fasista' ? 'fasista' : 'demokrat';
    g.history.push({ type: 'check', chair: pid, target });
    advance(g);
  },

  expel(g, pid, { target }) {
    requireTurn(g, pid, 'expel');
    need(target === null || (target !== pid && living(g).includes(target)), 'Pro tohohle hráče hlasovat nejde.');
    g.votes[pid] = target;
    if (pending(g).length) return;
    const tally = {};
    for (const t of Object.values(g.votes)) tally[t ?? ''] = (tally[t ?? ''] || 0) + 1;
    const top = Math.max(...Object.values(tally));
    const leaders = Object.keys(tally).filter((k) => tally[k] === top);
    const out = leaders.length === 1 && leaders[0] !== '' ? leaders[0] : null;
    const role = out && g.players[out].role;
    g.history.push({ type: 'expel', votes: { ...g.votes }, out, team: out && teamOf(role) });
    if (out) {
      g.players[out].alive = false;
      if (role === 'diktator') return finish(g, 'demokrat', 'expelled');
    }
    advance(g);
  },
};

export function act(g, pid, type, payload = {}) {
  need(Object.hasOwn(actions, type), 'Neznámý tah.');
  need(g.players[pid], 'V téhle hře nehraješ.');
  actions[type](g, pid, payload);
}

// Co smí vidět konkrétní hráč. Nic jiného se neposílá, ani botům.
export function viewFor(g, pid) {
  const me = g.players[pid];
  const over = g.phase === 'over';
  const n = g.order.length;
  let knows = [];
  if (me.role === 'fasista' || (me.role === 'diktator' && n <= 6)) {
    knows = g.order.filter((id) => id !== pid && g.players[id].role !== 'demokrat')
      .map((id) => ({ id, role: g.players[id].role }));
  }
  const expelled = Object.fromEntries(g.history.filter((h) => h.out).map((h) => [h.out, h.team]));
  return {
    mode: g.mode ?? 'vybor', censored: g.censored ?? null,
    phase: g.phase, chair: g.chair, pair: g.pair, lastPair: g.lastPair, rejected: g.rejected,
    laws: g.laws, decrees: g.decrees, bag: g.bag.length, pending: pending(g),
    history: g.history, winner: g.winner, reason: g.reason,
    rules: rulesOf(g), intruders: INTRUDERS[n], bagLaws: bagLaws(g.mode, n),
    players: g.order.map((id) => ({
      id, name: g.players[id].name, alive: g.players[id].alive,
      team: expelled[id] || null, role: over ? g.players[id].role : null,
    })),
    me: {
      id: pid, role: me.role, alive: me.alive, knows, checked: me.checked, drafts: me.drafts,
      hand: ['draft', 'sift', 'enact'].includes(g.phase) && !(pid in g.delivered) ? g.hands[pid] || null : null,
      voted: pid in g.votes,
    },
  };
}
