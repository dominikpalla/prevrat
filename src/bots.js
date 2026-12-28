// Bot dostává stejný pohled jako člověk (viewFor), takže nemůže podvádět.
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function suspicion(v) {
  const s = Object.fromEntries(v.players.map((p) => [p.id, Math.random() * 0.3]));
  const mine = Object.fromEntries(v.me.drafts.map((t) => [t.no, t.delivered]));
  v.history.forEach((h, no) => {
    if (h.type !== 'report') return;
    for (const id of h.pair) {
      let guilt = [-0.7, 0.3, 1.1][h.decrees];
      if (h.pair.includes(v.me.id) && id !== v.me.id) {
        // Sám vím, co jsem předložil, takže znám i návrh druhého zpravodaje.
        guilt = h.decrees - (mine[no] === 'dekret' ? 1 : 0) ? 1.3 : -0.9;
      }
      s[id] += guilt;
    }
    s[h.chair] += [-0.2, 0, 0.3][h.decrees];
  });
  for (const [id, team] of Object.entries(v.me.checked)) s[id] += team === 'fasista' ? 10 : -1;
  return s;
}

export function decide(v) {
  const me = v.me.id;
  const evil = v.me.role !== 'demokrat';
  const mates = new Set(v.me.knows.map((k) => k.id));
  const dictator = v.me.knows.find((k) => k.role === 'diktator')?.id;
  const others = v.players.filter((p) => p.alive && p.id !== me).map((p) => p.id);
  const s = suspicion(v);
  const banned = (a, b) => v.lastPair && others.length > 2 && v.lastPair.includes(a) && v.lastPair.includes(b);

  switch (v.phase) {
    case 'nominate': {
      const pairs = [];
      others.forEach((a, i) => others.slice(i + 1).forEach((b) => { if (!banned(a, b)) pairs.push([a, b]); }));
      const score = ([a, b]) => {
        const allies = mates.has(a) + mates.has(b);
        return s[a] + s[b] - (evil && allies === 1 ? 1.5 : 0) + Math.random() * 0.4;
      };
      pairs.sort((x, y) => score(x) - score(y));
      return ['nominate', { pair: pairs[0] }];
    }
    case 'vote': {
      if (v.rejected === v.rules.maxRejected - 1) return ['vote', { yes: true }];
      if (evil && v.pair.some((id) => mates.has(id) || id === me)) return ['vote', { yes: Math.random() < 0.9 }];
      const sorted = Object.keys(s).filter((id) => others.includes(id)).sort((a, b) => s[b] - s[a]);
      const worst = sorted.slice(0, Math.max(1, v.intruders - 1)).filter((id) => s[id] > 0.6);
      return ['vote', { yes: !v.pair.some((id) => worst.includes(id)) }];
    }
    case 'draft': {
      const decree = v.me.hand.indexOf('dekret');
      const laws = v.me.hand.indexOf('zakon');
      let want = evil ? decree : laws;
      // Občas se fašista zamaskuje, dokud nejde o všechno.
      if (evil && v.decrees < 4 && v.laws < 5 && Math.random() < 0.3) want = laws;
      return ['deliver', { index: want >= 0 ? want : 0 }];
    }
    case 'check': {
      const fresh = others.filter((id) => !(id in v.me.checked));
      const pool = fresh.length ? fresh : others;
      return ['check', { target: pool.sort((a, b) => s[b] - s[a])[0] }];
    }
    case 'expel': {
      const pool = others.filter((id) => id !== dictator && !(evil && mates.has(id)));
      const target = pool.sort((a, b) => s[b] - s[a])[0] ?? null;
      if (evil) return ['expel', { target: target ?? pick([null, ...others]) }];
      return ['expel', { target: target && s[target] > 0.7 ? target : null }];
    }
    default: return null;
  }
}
