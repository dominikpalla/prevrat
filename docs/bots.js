// Bot dostává stejný pohled jako člověk (viewFor), takže nemůže podvádět.
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function suspicion(v) {
  const s = Object.fromEntries(v.players.map((p) => [p.id, Math.random() * 0.3]));
  const mine = Object.fromEntries(v.me.drafts.map((t) => [t.no, t.delivered]));
  const sent = Object.fromEntries(v.me.drafts.filter((t) => t.passed).map((t) => [t.no, t.passed]));
  const got = Object.fromEntries(v.me.drafts.filter((t) => !t.passed).map((t) => [t.no, t.hand]));
  v.history.forEach((h, no) => {
    if (h.type === 'law') {
      const bad = h.token === 'dekret';
      s[h.chair] += bad ? 0.7 : -0.5;
      s[h.pair[0]] += bad ? 0.7 : -0.5;
      // Vláda ví víc než ostatní: předsedající zná odeslané návrhy, ministr přijaté.
      if (sent[no]?.includes('zakon')) s[h.pair[0]] += bad ? 4 : -0.5;
      if (got[no]) s[h.chair] += got[no].includes('zakon') ? -0.3 : 1;
      return;
    }
    if (h.cleared) s[h.pair[0]] -= 0.2;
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
      if (v.mode === 'vlada') {
        const open = others.filter((id) => !(others.length > 2 && v.lastPair?.includes(id)));
        const coup = v.decrees >= v.rules.coupFrom;
        const rank = (id) => s[id] + Math.random() * 0.4 - (evil && mates.has(id) ? 0.8 : 0) - (evil && coup && id === dictator ? 2 : 0);
        return ['nominate', { pair: [open.sort((a, b) => rank(a) - rank(b))[0]] }];
      }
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
      if (v.mode === 'vlada') {
        const [minister] = v.pair;
        const coup = v.decrees >= v.rules.coupFrom;
        if (evil && coup && (minister === dictator || (v.me.role === 'diktator' && minister === me))) return ['vote', { yes: true }];
        if (v.rejected === v.rules.maxRejected - 1 && !coup) return ['vote', { yes: true }];
        if (evil && [v.chair, minister].some((id) => mates.has(id) || id === me)) return ['vote', { yes: Math.random() < 0.9 }];
        const ranked = others.toSorted((a, b) => s[b] - s[a]).slice(0, Math.max(1, v.intruders - 1)).filter((id) => s[id] > 0.6);
        const limit = coup ? 0.4 : 0.9;
        return ['vote', { yes: !ranked.includes(minister) && !(ranked[0] === v.chair) && (minister === me || s[minister] < limit) }];
      }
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
    case 'sift': {
      const order = [0, 1, 2, 3].sort((a, b) => (v.me.hand[a] === 'zakon' ? 0 : 1) - (v.me.hand[b] === 'zakon' ? 0 : 1));
      if (!evil) return ['sift', { keep: order.slice(0, 2) }];
      const friend = mates.has(v.pair[0]);
      return ['sift', { keep: friend || Math.random() < 0.35 ? [order[0], order[3]] : order.slice(2) }];
    }
    case 'enact': {
      // Diktátor se zpočátku tváří jako vzorný demokrat.
      const shy = v.me.role === 'diktator' ? 0.7 : 0.3;
      const want = evil && !(v.decrees < 3 && v.laws < 4 && Math.random() < shy) ? 'dekret' : 'zakon';
      return ['enact', { index: Math.max(0, v.me.hand.indexOf(want)) }];
    }
    case 'censor': {
      const pool = others.filter((id) => !mates.has(id));
      return ['censor', { target: pool.sort((a, b) => (evil ? s[a] - s[b] : s[b] - s[a]))[0] }];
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
