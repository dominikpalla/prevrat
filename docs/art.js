// Vlastní kresby. Každý hráč má jiného poslance: barva pozadí, pokrývka hlavy nebo účes, doplněk.
const NS = 'http://www.w3.org/2000/svg';
const INK = '#17191c';
const LOOKS = [
  ['#f2c500', 'bowler', 'glasses'], ['#7fb7be', 'bob', 'pearls'], ['#e08d79', 'bald', 'beard'], ['#b9c48a', 'cloche', 'none'], ['#c3b1d6', 'side', 'pipe'],
  ['#8fa3c7', 'cap', 'none'], ['#e9b44c', 'bun', 'glasses'], ['#9bc4a5', 'top', 'monocle'], ['#d8a7b1', 'curls', 'pearls'], ['#b7b2a3', 'side', 'beard'],
];

export function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
const path = (d, fill = INK) => svg('path', { d, fill });
const line = (d) => svg('path', { d, fill: 'none', stroke: INK, 'stroke-width': 2.4, 'stroke-linecap': 'round' });

const HEAD = {
  bowler: () => [path('M19 25c0-20 26-20 26 0z'), path('M12 24h40v4H12z')],
  top: () => [path('M21 4h22v21H21z'), path('M13 23h38v4H13z')],
  cap: () => [path('M17 25c0-13 30-15 31-2l8 4-39 1z')],
  cloche: () => [path('M16 31c-1-26 33-26 32 0l3 3H13z')],
  bob: () => [path('M15 44c-5-36 39-36 34 0h-6V28c-8 1-16-1-19-4-1 3-2 4-3 5v15z')],
  bun: () => [svg('circle', { cx: 32, cy: 9, r: 7, fill: INK }), path('M19 32c-2-22 28-22 26 0-2-6-6-9-13-9s-11 3-13 9z')],
  curls: () => [[19, 24], [24, 16], [32, 13], [40, 16], [45, 24], [17, 33], [47, 33]].map(([cx, cy]) => svg('circle', { cx, cy, r: 7, fill: INK })),
  side: () => [path('M19 30c-4-20 28-24 27-1-3-5-5-7-8-8-6 4-13 4-16 3-1 2-2 4-3 6z')],
  bald: () => [path('M18 37c-3-4-3-10 0-13l2 13z'), path('M46 37c3-4 3-10 0-13l-2 13z')],
};
const EXTRA = {
  glasses: () => [svg('circle', { cx: 26, cy: 34, r: 4.5, fill: 'none', stroke: INK, 'stroke-width': 2 }), svg('circle', { cx: 38, cy: 34, r: 4.5, fill: 'none', stroke: INK, 'stroke-width': 2 }), line('M30.500 34h3')],
  monocle: () => [svg('circle', { cx: 38, cy: 34, r: 5, fill: 'none', stroke: INK, 'stroke-width': 2 }), line('M43 36l3 14')],
  pearls: () => [23, 27.5, 32, 36.5, 41].map((cx, i) => svg('circle', { cx, cy: [53, 55.5, 56.5, 55.5, 53][i], r: 2.1, fill: '#fff' })),
  beard: () => [path('M20 38c0 20 24 20 24 0-3 4-7 4-12 4s-9 0-12-4z')],
  pipe: () => [path('M36 43h12v-4h6v9H46l-10-3z')],
  none: () => [],
};

export function face(look) {
  const [bg, head, extra] = LOOKS[look % LOOKS.length];
  return svg('svg', { viewBox: '0 0 64 64', class: 'face', 'aria-hidden': 'true' },
    svg('rect', { width: 64, height: 64, fill: bg }),
    path('M8 64c0-13 12-15 24-15s24 2 24 15z'),
    path('M26 48l6 10 6-10z', '#fff'),
    svg('ellipse', { cx: 32, cy: 34, rx: 13, ry: 16, fill: '#fbf7f0' }),
    svg('circle', { cx: 26, cy: 34, r: 1.7, fill: INK }), svg('circle', { cx: 38, cy: 34, r: 1.7, fill: INK }),
    line('M32 35l-1.500 5h2.500M28.500 44.500h7'),
    ...EXTRA[extra](), ...HEAD[head]());
}

// Listina: zákon se zeleným pruhem a paragrafem, dekret černý s razítkem.
export function paper(kind, full) {
  const s = svg('svg', { viewBox: '0 0 40 52', class: `paper ${kind}${full ? ' full' : ''}`, 'aria-hidden': 'true' },
    svg('path', { d: 'M2 2h27l9 9v39H2z', class: 'sheet' }));
  if (!full) return s;
  if (kind === 'zakon') {
    const sign = svg('text', { x: 20, y: 28, 'text-anchor': 'middle', class: 'sign' });
    sign.textContent = '§';
    s.append(sign, svg('path', { d: 'M9 36h22M9 41h22M9 46h13', class: 'lines' }));
  } else {
    s.append(svg('circle', { cx: 20, cy: 25, r: 11, class: 'stamp' }), svg('path', { d: 'M18 17h4l-1 10h-2zM18 29h4v4h-4z', class: 'bang' }), svg('path', { d: 'M9 42h22M9 46h22', class: 'lines' }));
  }
  return s;
}
