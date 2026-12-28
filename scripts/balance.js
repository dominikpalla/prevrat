// Odehraje hry samých botů a vypíše, jak často vyhrává která strana.
import { createGame, act, pending, viewFor, MIN, MAX } from '../docs/engine.js';
import { decide } from '../docs/bots.js';

const games = Number(process.argv[2]) || 2000;
for (let n = MIN; n <= MAX; n++) {
  const wins = {};
  let drafts = 0;
  for (let i = 0; i < games; i++) {
    const g = createGame(Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}` })));
    while (g.phase !== 'over') {
      const pid = pending(g)[0];
      act(g, pid, ...decide(viewFor(g, pid)));
    }
    const key = `${g.winner}/${g.reason}`;
    wins[key] = (wins[key] || 0) + 1;
    drafts += g.history.filter((h) => h.type === 'report').length;
  }
  const pct = (k) => `${((100 * (wins[k] || 0)) / games).toFixed(0)} %`;
  console.log(`${n} hráčů: demokraté zákony ${pct('demokrat/laws')}, vyloučení ${pct('demokrat/expelled')}, ` +
    `fašisté ${pct('fasista/decrees')}, výborů průměrně ${(drafts / games).toFixed(1)}`);
}
