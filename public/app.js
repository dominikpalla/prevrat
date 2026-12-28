import { face, paper } from './art.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const ROLE = { demokrat: 'Demokrat', fasista: 'Fašista', diktator: 'Diktátor' };
const LOAD = { zakon: 'zákon', dekret: 'dekret' };
const EVENT = { check: 'prověrka', expel: 'vyloučení' };

let ws, state = null, session = load(), retry = 0;
let picked = [], pickKey = '', showRole = false;

function load() { try { return JSON.parse(localStorage.getItem('prevrat')); } catch { return null; } }
function save(s) {
  session = s;
  if (s) localStorage.setItem('prevrat', JSON.stringify(s)); else localStorage.removeItem('prevrat');
}
const inviteCode = () => location.hash.slice(1).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

// Texty hráčů jdou do stránky vždy jako text, nikdy jako HTML.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v === 'boolean') el[k] = v;
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

function send(msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); else toast('Teď nejsi ve spojení.');
}
const play = (type, payload) => send({ t: 'act', type, payload });

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => {
    retry = 0;
    $('net').hidden = true;
    const invited = inviteCode();
    if (session && (!invited || invited === session.code)) send({ t: 'join', code: session.code, token: session.token });
    else render();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { state = m; render(); }
    else if (m.t === 'joined') { save({ code: m.code, token: m.token }); history.replaceState(null, '', `#${m.code}`); }
    else if (m.t === 'gone') { home(); toast('V téhle sněmovně už nejsi.'); }
    else if (m.t === 'replaced') { ws.onclose = null; $('net').textContent = 'Hra běží v jiné záložce.'; $('net').hidden = false; }
    else if (m.t === 'error') toast(m.text);
  };
  ws.onclose = () => {
    $('net').hidden = false;
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
}

function home() {
  save(null);
  state = null;
  history.replaceState(null, '', location.pathname);
  render();
}

function render() {
  const focus = document.activeElement?.dataset?.key;
  $('leave-btn').hidden = $('chat').hidden = !state;
  app.replaceChildren(...(state ? (state.game ? gameView() : lobbyView()) : homeView()));
  if (focus) app.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  renderChat();
}

function renderChat() {
  if (!state) return;
  const log = $('chat-log');
  log.replaceChildren(...state.chat.map((c) => h('li', {}, h('b', {}, c.name), ' ', c.text)));
  log.scrollTop = log.scrollHeight;
}

function homeView() {
  const name = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', placeholder: 'Jak ti máme říkat' });
  const code = h('input', { id: 'code', maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'ABCD', class: 'code' });
  code.value = inviteCode();
  const join = (e) => { e.preventDefault(); send({ t: 'join', code: code.value, name: name.value }); };
  return [h('section', { class: 'home' },
    h('div', { class: 'lineup' }, [0, 1, 2, 3, 4].map((i) => face(i))),
    h('p', { class: 'lead' }, 'Republika má ještě pár dní. Jeden z vás je Diktátor.'),
    h('form', { onsubmit: join },
      h('label', { for: 'name' }, 'Jméno'), name,
      h('label', { for: 'code' }, 'Kód sněmovny'), code,
      h('button', { class: 'primary' }, 'Vstoupit do sněmovny')),
    h('p', { class: 'or' }, 'nebo'),
    h('button', { onclick: () => send({ t: 'create', name: name.value }) }, 'Založit novou sněmovnu'))];
}

function lobbyView() {
  const { seats, you, host, min, max, code } = state;
  const boss = you === host;
  const link = `${location.origin}/#${code}`;
  const copy = () => (navigator.clipboard?.writeText(link) ?? Promise.reject())
    .then(() => toast('Odkaz je ve schránce.'), () => toast(link));
  const missing = min - seats.length;
  return [h('section', { class: 'lobby' },
    h('p', { class: 'muted' }, 'Kód sněmovny'),
    h('p', { class: 'bigcode' }, code),
    h('button', { onclick: copy, 'data-key': 'copy' }, 'Zkopírovat pozvánku'),
    h('h2', {}, `Ve sněmovně ${seats.length} z ${max}`),
    h('ul', { class: 'seats' }, seats.map((s) => h('li', { class: s.online ? '' : 'offline' },
      face(s.look), h('span', {}, s.name, s.id === host ? h('small', {}, 'zakladatel') : null, s.bot ? h('small', {}, 'bot') : null),
      boss && s.id !== you ? h('button', { class: 'quiet', 'aria-label': `Odebrat: ${s.name}`, onclick: () => send({ t: 'kick', id: s.id }) }, 'Odebrat') : null))),
    boss
      ? h('div', { class: 'row' },
        h('button', { disabled: seats.length >= max, 'data-key': 'bot', onclick: () => send({ t: 'addBot' }) }, 'Přidat bota'),
        h('button', { class: 'primary', disabled: missing > 0, 'data-key': 'start', onclick: () => send({ t: 'start' }) },
          missing > 0 ? `Začít (chybí ${missing})` : 'Začít hru'))
      : h('p', { class: 'muted' }, 'Hru spustí zakladatel.'))];
}

const seat = (id) => state.seats.find((s) => s.id === id);
const nameOf = (id) => (id === state.you ? `${seat(id).name} (ty)` : seat(id).name);
const names = (ids) => ids.map(nameOf).join(' + ');

function gameView() {
  const g = state.game;
  const key = `${g.phase}:${g.history.length}`;
  if (key !== pickKey) { pickKey = key; picked = []; }
  if (g.phase === 'over') showRole = false;
  return [
    h('section', { class: 'board' },
      track('Zákony', 'zakon', g.laws, g.rules.lawGoal, {}),
      track('Dekrety', 'dekret', g.decrees, g.rules.decreeGoal, g.rules.events),
      h('p', { class: 'muted small' }, `Zamítnuto v řadě: ${g.rejected} ze ${g.rules.maxRejected}. V balíčku zbývá návrhů: ${g.bag}.`),
      latest(g)),
    actionPanel(g),
    h('ul', { class: 'players' }, g.players.map((p) => playerCard(g, p))),
    g.phase === 'over' ? null : rolePanel(g),
    logPanel(g),
  ].filter(Boolean);
}

function track(label, kind, have, goal, events) {
  return h('div', { class: 'track' },
    h('h2', {}, label, ' ', h('span', {}, `${Math.min(have, goal)} / ${goal}`)),
    h('ol', {}, Array.from({ length: goal }, (_, i) => h('li', {}, paper(kind, i < have), h('small', {}, EVENT[events[i + 1]] || '')))));
}

function selectable(g, id) {
  const p = g.players.find((x) => x.id === id);
  if (!g.pending.includes(state.you) || !p.alive || id === state.you) return false;
  return ['nominate', 'check', 'expel'].includes(g.phase);
}

function toggle(g, id) {
  const max = g.phase === 'nominate' ? 2 : 1;
  picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-max);
  render();
}

function playerCard(g, p) {
  const s = seat(p.id);
  const known = g.me.knows.find((k) => k.id === p.id);
  const verdict = g.me.checked[p.id];
  const tags = [
    g.chair === p.id && g.phase !== 'over' && ['předsedá', 'chair'],
    g.pair?.includes(p.id) && g.phase !== 'over' && ['zpravodaj', 'work'],
    p.role && [ROLE[p.role], p.role === 'demokrat' ? 'good' : 'bad'],
    !p.role && p.team && [`mimo hru: ${ROLE[p.team].toLowerCase()}`, p.team === 'demokrat' ? 'good' : 'bad'],
    showRole && known && [ROLE[known.role], 'bad'],
    showRole && verdict && [`prověrka: ${ROLE[verdict].toLowerCase()}`, verdict === 'demokrat' ? 'good' : 'bad'],
    s.bot && ['bot', ''],
    !s.online && ['odpojení', ''],
  ].filter(Boolean);
  const can = selectable(g, p.id);
  const body = [face(s.look), h('span', { class: 'name' }, nameOf(p.id)),
    h('span', { class: 'tags' }, tags.map(([t, c]) => h('small', { class: `tag ${c}` }, t))),
    g.pending.includes(p.id) ? h('span', { class: 'wait' }, 'na tahu') : null];
  const cls = `player${p.alive ? '' : ' out'}${picked.includes(p.id) ? ' picked' : ''}`;
  return h('li', {},
    can ? h('button', { class: cls, 'aria-pressed': String(picked.includes(p.id)), 'data-key': p.id, onclick: () => toggle(g, p.id) }, body)
      : h('div', { class: cls }, body),
    state.you === state.host && !s.online && g.phase !== 'over'
      ? h('button', { class: 'quiet', onclick: () => send({ t: 'kick', id: p.id }) }, 'Nahradit botem') : null);
}

function actionPanel(g) {
  const mine = g.pending.includes(state.you);
  const chair = nameOf(g.chair);
  let title, text, controls = [];
  switch (g.phase) {
    case 'nominate': {
      title = mine ? 'Předsedáš. Vyber dva zpravodaje' : `Předsedá ${chair}`;
      text = mine ? 'Klepni na dva hráče a navrhni výbor.' : 'Vybírá dvojici do výboru.';
      const banned = picked.length === 2 && g.lastPair && g.players.filter((p) => p.alive).length > 3 && picked.every((id) => g.lastPair.includes(id));
      if (banned) text = 'Tahle dvojice byla ve výboru naposledy. Vyměň aspoň jednoho.';
      if (mine) controls = [h('button', { class: 'primary', disabled: picked.length !== 2 || banned, 'data-key': 'go', onclick: () => play('nominate', { pair: picked }) }, 'Navrhnout výbor')];
      break;
    }
    case 'vote':
      title = `Výbor: ${names(g.pair)}. Souhlasíš?`;
      text = mine ? `Navrhuje ${chair}. Hlasy se ukážou, až odhlasují všichni.` : `Čeká se na hlasy: ${g.pending.length}.`;
      if (mine) {
        controls = [h('button', { class: 'primary', 'data-key': 'yes', onclick: () => play('vote', { yes: true }) }, 'Pro'),
          h('button', { 'data-key': 'no', onclick: () => play('vote', { yes: false }) }, 'Proti')];
      }
      break;
    case 'draft':
      title = mine ? 'Co předložíš sněmovně?' : `Ve výboru: ${names(g.pair)}`;
      text = mine ? 'Vyber jeden návrh. Druhý skartuješ a nikdo ho neuvidí.' : 'Zpravodajové vybírají návrhy.';
      if (mine) controls = g.me.hand.map((t, i) => h('button', { class: `load ${t}`, 'data-key': `load${i}`, onclick: () => play('deliver', { index: i }) }, paper(t, true), LOAD[t]));
      break;
    case 'check':
      title = mine ? 'Koho prověříš?' : `Prověřuje ${chair}`;
      text = mine ? 'Výsledek uvidíš jen ty, u své role. Diktátor má falešné papíry a vypadá jako demokrat.' : 'Dekret vyvolal podezření. Předsedající nahlíží do jednoho spisu.';
      if (mine) controls = [h('button', { class: 'primary', disabled: !picked.length, 'data-key': 'go', onclick: () => play('check', { target: picked[0] }) }, 'Prověřit')];
      break;
    case 'expel':
      title = 'Mimořádná schůze';
      text = mine ? 'Vyber, koho vyloučit ze sněmovny, nebo nikoho.' : `Čeká se na hlasy: ${g.pending.length}.`;
      if (mine) {
        controls = [h('button', { class: 'primary', disabled: !picked.length, 'data-key': 'go', onclick: () => play('expel', { target: picked[0] }) }, 'Vyloučit'),
          h('button', { 'data-key': 'none', onclick: () => play('expel', { target: null }) }, 'Nikoho')];
      }
      break;
    default:
      title = g.winner === 'demokrat' ? 'Republika přežila' : 'Převrat se podařil';
      text = { laws: 'Demokraté prosadili sedm zákonů.', decrees: 'Sedm dekretů stačilo. Vyhráli fašisté.', expelled: 'Demokraté odhalili a vyloučili Diktátora.' }[g.reason];
      controls = state.you === state.host
        ? [h('button', { class: 'primary', onclick: () => send({ t: 'start' }) }, 'Hrát znovu'), h('button', { onclick: () => send({ t: 'lobby' }) }, 'Zpět do lobby')]
        : [h('p', { class: 'muted' }, 'Další hru spustí zakladatel.')];
  }
  if (!g.me.alive && g.phase !== 'over') text += ' Nejsi ve sněmovně, dál jen sleduješ.';
  return h('section', { class: `action${mine ? ' mine' : ''}${g.phase === 'over' ? ` over ${g.winner}` : ''}`, 'aria-live': 'polite' },
    h('h2', {}, title), h('p', {}, text), controls.length ? h('div', { class: 'row' }, controls) : null);
}

function rolePanel(g) {
  const { me } = g;
  const good = me.role === 'demokrat';
  const lines = [good ? 'Prosazuj zákony a najdi Diktátora.' : me.role === 'diktator' ? 'Nenech se vyloučit. V prověrce vypadáš jako demokrat.' : 'Prosazuj dekrety a chraň Diktátora.'];
  if (me.knows.length) lines.push(`S tebou v tom jsou: ${me.knows.map((k) => `${nameOf(k.id)} (${ROLE[k.role].toLowerCase()})`).join(', ')}.`);
  else if (me.role === 'diktator') lines.push('Svoje fašisty neznáš, ale oni znají tebe.');
  for (const [id, t] of Object.entries(me.checked)) lines.push(`${nameOf(id)}: prověrka ukázala, že ${t === 'demokrat' ? 'jde o demokrata nebo Diktátora' : 'jde o fašistu'}.`);
  me.drafts.forEach((t, i) => lines.push(`${i + 1}. výbor: na výběr ${t.hand.map((x) => LOAD[x]).join(' a ')}, předloženo: ${LOAD[t.delivered]}.`));
  return h('section', { class: 'role' },
    h('button', { 'aria-expanded': String(showRole), 'data-key': 'role', onclick: () => { showRole = !showRole; render(); } },
      showRole ? 'Skrýt moji roli' : 'Ukázat moji roli'),
    showRole ? h('div', { class: good ? 'good' : 'bad' }, h('h2', {}, ROLE[me.role]), lines.map((l) => h('p', {}, l))) : null);
}

// Poslední událost je vidět hned pod přehledem, zápis bývá na mobilu daleko.
function latest(g) {
  const last = g.history.findLast((e) => e.type !== 'vote' || !e.passed);
  return last ? h('p', { class: 'latest' }, 'Naposledy: ', logLine(last)) : null;
}

function logPanel(g) {
  return h('section', { class: 'log' }, h('h2', {}, 'Zápis ze schůze'),
    g.history.length ? h('ol', { reversed: true }, g.history.map((e) => h('li', {}, logLine(e))).reverse()) : h('p', { class: 'muted' }, 'Zatím se nic nestalo.'));
}

function logLine(e) {
  const voters = (votes, val) => Object.keys(votes).filter((id) => votes[id] === val).map(nameOf).join(', ') || 'nikdo';
  switch (e.type) {
    case 'vote': return [h('b', {}, e.passed ? 'Schváleno' : 'Zamítnuto'), `: ${names(e.pair)}. Navrhuje ${nameOf(e.chair)}. Pro: ${voters(e.votes, true)}. Proti: ${voters(e.votes, false)}.`];
    case 'report': return [h('b', {}, ['Dva zákony', 'Zákon a dekret', 'Dva dekrety'][e.decrees]), `: ${names(e.pair)}.`];
    case 'riot': return [h('b', {}, 'Nepokoje'), `: bez hlasování platí ${LOAD[e.token]}.`];
    case 'check': return [h('b', {}, 'Prověrka'), `: ${nameOf(e.chair)} prověřuje: ${nameOf(e.target)}.`];
    default: return [h('b', {}, 'Mimořádná schůze'), `: ${e.out ? `vyloučení: ${nameOf(e.out)} (${ROLE[e.team].toLowerCase()})` : 'všichni zůstávají'}. `,
      Object.entries(e.votes).map(([a, b]) => `${nameOf(a)} → ${b ? nameOf(b) : 'nikdo'}`).join(', '), '.'];
  }
}

$('rules-btn').onclick = () => $('rules').showModal();
$('leave-btn').onclick = () => {
  const running = state?.game && state.game.phase !== 'over';
  if (running && !confirm('Opravdu odejít? Tvoje místo převezme bot.')) return;
  send({ t: 'leave' });
  home();
};
$('chat-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('chat-input');
  if (input.value.trim()) send({ t: 'chat', text: input.value });
  input.value = '';
};
connect();
