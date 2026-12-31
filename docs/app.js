import { face, paper, emblem, chamber } from './art.js';
import { hostRoom, joinRoom, CODE_LENGTH } from './net.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
// Každý režim má svoje slova.
const WORDS = {
  vybor: { demokrat: 'Demokrat', team: 'Demokraté', chair: 'předsedající', partner: 'zpravodaj' },
  vlada: { demokrat: 'Liberál', team: 'Liberálové', chair: 'prezident', partner: 'kancléř' },
};
const words = () => WORDS[state?.game?.mode ?? 'vybor'];
const roleName = (role) => ({ demokrat: words().demokrat, fasista: 'Fašista', diktator: 'Diktátor' })[role];
const LOAD = { zakon: 'zákon', dekret: 'dekret' };
const EVENT = { check: 'prověrka', expel: 'vyloučení', censor: 'umlčení' };
const MODE = {
  vybor: ['Výbor', 'Dva zpravodajové předloží každý jeden návrh. Nikdo neví, čí byl který.'],
  vlada: ['Vláda', 'Prezident a kancléř spolu projednají čtyři návrhy. Od 3. dekretu vyhrává Diktátor, když se stane kancléřem.'],
};

const KEEP = 12 * 3600e3; // po dvanácti hodinách se stará hra neobnovuje

let link = null, state = null, session = load('prevrat');
let picked = [], pickKey = '', showRole = false;

function load(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && Date.now() - v.at < KEEP ? v : null;
  } catch { return null; }
}
function store(key, value) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key);
  } catch { /* soukromé okno bez úložiště: hra běží, jen nepřežije zavření */ }
}
function save(s) { session = s; store('prevrat', s); }
const cleanCode = (raw) => raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
const inviteCode = () => cleanCode(location.hash.slice(1));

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
  if (!link || link.send(msg) === false) toast('Teď nejsi ve spojení. Hra se sama obnoví.');
}
const play = (type, payload) => send({ t: 'act', type, payload });

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function status(text) {
  $('net').textContent = text ?? '';
  $('net').hidden = !text;
}

function onMessage(m) {
  if (m.t === 'state') {
    state = m;
    if (session) save({ ...session, at: Date.now() });
    keepAwake();
    render();
  } else if (m.t === 'joined') {
    save({ code: m.code, token: m.token, host: session?.host ?? false, at: Date.now() });
    history.replaceState(null, '', `#${m.code}`);
  } else if (m.t === 'gone') quit('V téhle sněmovně už nejsi.');
  else if (m.t === 'closed') quit('Zakladatel sněmovnu rozpustil.');
  else if (m.t === 'replaced') { link.close(); link = null; status('Hra běží v jiné záložce.'); }
  else if (m.t === 'error') {
    toast(m.text);
    if (!state) quit(); // přihláška neprošla, třeba kvůli jménu
  }
}

// Jeden prohlížeč smí hostit sněmovnu jen v jedné záložce.
let unlock = () => {};
function takeLock() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((done) => {
    navigator.locks.request('prevrat-host', { ifAvailable: true }, (lock) => {
      done(!!lock);
      return lock && new Promise((release) => { unlock = release; });
    });
  });
}

async function host(name) {
  const saved = name ? null : load('prevrat-host');
  if (!name && !saved) return quit('Uložená hra už není k dispozici.');
  if (!(await takeLock())) return status('Tvoje sněmovna běží v jiné záložce.');
  const token = saved ? session.token : undefined;
  if (!saved) save({ host: true, at: Date.now() });
  link = hostRoom({ saved, onMessage, onStatus: status, onSave: (room) => store('prevrat-host', room) });
  link.send({ t: 'join', name, token });
}

function join(code, name) {
  if (!saveable(code, name)) return;
  link?.close();
  link = joinRoom({
    code, onMessage, onStatus: status,
    hello: () => (session?.token ? { t: 'join', token: session.token } : { t: 'join', name }),
    onMissing: () => quit('Sněmovna s tímhle kódem neběží.'),
  });
  render();
}
function saveable(code, name) {
  if (session?.token) return true;
  if (!name?.trim()) toast('Napiš svoje jméno.');
  else if (code.length !== CODE_LENGTH) toast(`Kód má ${CODE_LENGTH} písmen.`);
  else return true;
  return false;
}

function quit(text) {
  link?.close();
  if (session?.host) store('prevrat-host', null);
  unlock();
  link = state = null;
  save(null);
  status(null);
  history.replaceState(null, '', location.pathname);
  render();
  if (text) toast(text);
}

// Během hry nenechá displej zhasnout, pokud to prohlížeč umí.
let awake = null;
async function keepAwake() {
  if (!state || awake || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  awake = true;
  try {
    awake = await navigator.wakeLock.request('screen');
    awake.addEventListener('release', () => { awake = null; });
  } catch { awake = null; }
}
document.addEventListener('visibilitychange', keepAwake);

function render() {
  const focus = document.activeElement?.dataset?.key;
  $('leave-btn').hidden = !link;
  $('chat').hidden = !state;
  app.replaceChildren(...(state ? (state.game ? gameView() : lobbyView()) : link ? waitView() : homeView()));
  if (focus) app.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  renderChat();
}

function renderChat() {
  if (!state) return;
  const log = $('chat-log');
  log.replaceChildren(...state.chat.map((c) => h('li', {}, h('b', {}, c.name), ' ', c.text)));
  log.scrollTop = log.scrollHeight;
}

function waitView() {
  return [h('section', { class: 'home' }, h('p', { class: 'lead' }, `Připojuji se ke sněmovně ${link.code}…`))];
}

function homeView() {
  const name = h('input', { id: 'name', maxlength: 16, autocomplete: 'nickname', placeholder: 'Jak ti máme říkat' });
  const code = h('input', { id: 'code', maxlength: CODE_LENGTH, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'ABCDE', class: 'code' });
  code.value = inviteCode();
  const submit = (e) => { e.preventDefault(); join(cleanCode(code.value), name.value); };
  const found = () => (name.value.trim() ? host(name.value) : toast('Napiš svoje jméno.'));
  return [h('section', { class: 'home' },
    chamber(),
    h('p', { class: 'lead' }, 'Republika má ještě pár dní. Jeden z vás je Diktátor.'),
    h('form', { onsubmit: submit },
      h('label', { for: 'name' }, 'Jméno'), name,
      h('label', { for: 'code' }, 'Kód sněmovny'), code,
      h('button', { class: 'primary' }, 'Vstoupit do sněmovny')),
    h('p', { class: 'or' }, 'nebo'),
    h('button', { onclick: found }, 'Založit novou sněmovnu'), installHint())];
}

// Instalace na plochu: Android a počítač nabídnou tlačítko, iPhone jen návod.
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (!state) render(); });
window.addEventListener('appinstalled', () => { installPrompt = null; if (!state) render(); });
function installHint() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return null;
  if (installPrompt) {
    return h('button', { class: 'quiet', 'data-key': 'install', onclick: () => { installPrompt.prompt(); installPrompt = null; render(); } }, 'Nainstalovat jako aplikaci');
  }
  return /iPhone|iPad/.test(navigator.userAgent) ? h('p', { class: 'muted small' }, 'Na plochu hru přidáš v Safari přes Sdílet a Přidat na plochu.') : null;
}

function lobbyView() {
  const { seats, you, host, min, max, code } = state;
  const boss = you === host;
  const link = `${location.origin}${location.pathname}#${code}`;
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
    h('fieldset', { class: 'modes' }, h('legend', {}, 'Režim hry'), Object.entries(MODE).map(([id, [label, about]]) =>
      h('button', { type: 'button', class: state.mode === id ? 'on' : '', 'aria-pressed': String(state.mode === id), disabled: !boss, 'data-key': `mode-${id}`, onclick: () => send({ t: 'mode', mode: id }) },
        h('b', {}, label), h('span', {}, about)))),
    boss
      ? h('div', { class: 'row' },
        h('button', { disabled: seats.length >= max, 'data-key': 'bot', onclick: () => send({ t: 'addBot' }) }, 'Přidat bota'),
        h('button', { class: 'primary', disabled: missing > 0, 'data-key': 'start', onclick: () => send({ t: 'start' }) },
          missing > 0 ? `Začít (chybí ${missing})` : 'Začít hru'))
      : h('p', { class: 'muted' }, 'Hru spustí zakladatel.'),
    boss ? h('p', { class: 'muted small' }, 'Hra běží v tvém prohlížeči. Když ho dáš do pozadí, ostatním se pozastaví, dokud se nevrátíš.') : null)];
}

const seat = (id) => state.seats.find((s) => s.id === id);
const nameOf = (id) => (id === state.you ? `${seat(id).name} (ty)` : seat(id).name);
const names = (ids) => ids.map(nameOf).join(' + ');

function gameView() {
  const g = state.game;
  const key = `${g.phase}:${g.history.length}`;
  if (key !== pickKey) { pickKey = key; picked = []; }
  if (g.phase === 'over') showRole = false;
  noteProgress(g);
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

// Animuje se jen listina, která od minula přibyla.
let seen = {};
let freshUntil = 0;
function noteProgress(g) {
  const now = { zakon: g.laws, dekret: g.decrees };
  if (Date.now() < freshUntil) return;
  seen = { ...current };
  if (now.zakon < (current.zakon ?? 0) || now.dekret < (current.dekret ?? 0) || current.zakon === undefined) seen = now;
  if (now.zakon !== seen.zakon || now.dekret !== seen.dekret) freshUntil = Date.now() + 900;
  current = now;
}
let current = {};

function track(label, kind, have, goal, events) {
  return h('div', { class: 'track' },
    h('h2', {}, label, ' ', h('span', {}, `${Math.min(have, goal)} / ${goal}`)),
    h('ol', {}, Array.from({ length: goal }, (_, i) => h('li', { class: i < have && i >= (seen[kind] ?? have) ? 'fresh' : '' }, paper(kind, i < have), h('small', {}, EVENT[events[i + 1]] || '')))));
}

function selectable(g, id) {
  const p = g.players.find((x) => x.id === id);
  if (!g.pending.includes(state.you) || !p.alive || id === state.you) return false;
  if (g.phase === 'nominate' && g.mode === 'vlada' && lastMinister(g, id)) return false;
  return ['nominate', 'check', 'expel', 'censor'].includes(g.phase);
}

const lastMinister = (g, id) => !!g.lastPair?.includes(id) && g.players.filter((p) => p.alive).length > 3;

function toggle(g, id) {
  const max = g.phase === 'nominate' ? g.rules.pairSize : g.phase === 'sift' ? 2 : 1;
  picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-max);
  render();
}

function playerCard(g, p) {
  const s = seat(p.id);
  const known = g.me.knows.find((k) => k.id === p.id);
  const verdict = g.me.checked[p.id];
  const tags = [
    g.chair === p.id && g.phase !== 'over' && [g.mode === 'vlada' ? 'prezident' : 'předsedá', 'chair'],
    g.pair?.includes(p.id) && g.phase !== 'over' && [words().partner, 'work'],
    g.mode === 'vlada' && g.phase === 'nominate' && p.alive && lastMinister(g, p.id) && ['minulý kancléř', ''],
    g.censored === p.id && g.phase !== 'over' && ['nehlasuje', ''],
    p.role && [roleName(p.role), p.role === 'demokrat' ? 'good' : 'bad'],
    !p.role && p.team && [`mimo hru: ${roleName(p.team).toLowerCase()}`, p.team === 'demokrat' ? 'good' : 'bad'],
    showRole && known && [roleName(known.role), 'bad'],
    showRole && verdict && [`prověrka: ${roleName(verdict).toLowerCase()}`, verdict === 'demokrat' ? 'good' : 'bad'],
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
  const gov = g.mode === 'vlada';
  const coup = gov && g.decrees >= g.rules.coupFrom;
  let title, text, controls = [];
  switch (g.phase) {
    case 'nominate': {
      if (gov) {
        title = mine ? 'Jsi prezident. Vyber kancléře' : `Prezident: ${chair}`;
        text = mine ? 'Klepni na hráče, se kterým chceš vládnout.' : 'Vybírá kancléře.';
        if (coup) text += ' Pozor: jestli je to Diktátor a vláda projde, republika končí.';
        if (mine) controls = [h('button', { class: 'primary', disabled: picked.length !== 1, 'data-key': 'go', onclick: () => play('nominate', { pair: picked }) }, 'Navrhnout vládu')];
        break;
      }
      title = mine ? 'Předsedáš. Vyber dva zpravodaje' : `Předsedá ${chair}`;
      text = mine ? 'Klepni na dva hráče a navrhni výbor.' : 'Vybírá dvojici do výboru.';
      const banned = picked.length === 2 && g.lastPair && g.players.filter((p) => p.alive).length > 3 && picked.every((id) => g.lastPair.includes(id));
      if (banned) text = 'Tahle dvojice byla ve výboru naposledy. Vyměň aspoň jednoho.';
      if (mine) controls = [h('button', { class: 'primary', disabled: picked.length !== 2 || banned, 'data-key': 'go', onclick: () => play('nominate', { pair: picked }) }, 'Navrhnout výbor')];
      break;
    }
    case 'vote':
      title = gov ? 'Schválíš tuhle vládu?' : `Výbor: ${names(g.pair)}. Souhlasíš?`;
      text = mine ? `${gov ? '' : `Navrhuje ${chair}. `}Hlasy se ukážou, až odhlasují všichni.` : g.censored === state.you ? 'Umlčeli tě, o téhle vládě nehlasuješ.' : `Čeká se na hlasy: ${g.pending.length}.`;
      if (coup) text += ' Jestli je kancléřem Diktátor, schválením vyhraje.';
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
    case 'sift':
      title = mine ? `Které dva návrhy dostane ${names(g.pair)}?` : `${chair} vybírá návrhy`;
      text = mine ? 'Vyber dva ze čtyř. Zbylé dva skartuješ a nikdo je neuvidí.' : 'Prezident pošle kancléři dva návrhy ze čtyř.';
      if (mine) {
        controls = [...g.me.hand.map((t, i) => h('button', { class: `load ${t}${picked.includes(i) ? ' picked' : ''}`, 'aria-pressed': String(picked.includes(i)), 'data-key': `load${i}`, onclick: () => toggle(g, i) }, paper(t, true), LOAD[t])),
          h('button', { class: 'primary wide', disabled: picked.length !== 2, 'data-key': 'go', onclick: () => play('sift', { keep: picked }) }, 'Poslat kancléři')];
      }
      break;
    case 'enact':
      title = mine ? 'Který návrh začne platit?' : `Rozhoduje ${names(g.pair)}`;
      text = mine ? `Tyhle dva ti předává ${chair}. Jeden začne platit, druhý skartuješ.` : 'Kancléř vybírá ze dvou návrhů.';
      if (mine) controls = g.me.hand.map((t, i) => h('button', { class: `load ${t}`, 'data-key': `load${i}`, onclick: () => play('enact', { index: i }) }, paper(t, true), LOAD[t]));
      break;
    case 'censor':
      title = mine ? 'Koho umlčíš?' : `${chair} umlčuje`;
      text = 'Umlčený hráč vynechá příští hlasování o vládě.';
      if (mine) controls = [h('button', { class: 'primary', disabled: !picked.length, 'data-key': 'go', onclick: () => play('censor', { target: picked[0] }) }, 'Umlčet')];
      break;
    case 'check':
      title = mine ? 'Koho prověříš?' : `Prověřuje ${chair}`;
      text = mine ? 'Výsledek uvidíš jen ty, u své role. Diktátor má falešné papíry a vypadá jako poctivý poslanec.' : `Dekret vyvolal podezření. ${gov ? 'Prezident' : 'Předsedající'} nahlíží do jednoho spisu.`;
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
      text = { laws: `${words().team} prosadili dost zákonů: ${g.laws}.`, decrees: `Dekrety rozhodly: ${g.decrees}. Vyhráli fašisté.`, coup: `Diktátor se stal kancléřem: ${g.pair ? names(g.pair) : ''}. Vyhráli fašisté.`, expelled: `${words().team} odhalili a vyloučili Diktátora.` }[g.reason];
      controls = state.you === state.host
        ? [h('button', { class: 'primary', onclick: () => send({ t: 'start' }) }, 'Hrát znovu'), h('button', { onclick: () => send({ t: 'lobby' }) }, 'Zpět do lobby')]
        : [h('p', { class: 'muted' }, 'Další hru spustí zakladatel.')];
  }
  if (!g.me.alive && g.phase !== 'over') text += ' Nejsi ve sněmovně, dál jen sleduješ.';
  return h('section', { class: `action${mine ? ' mine' : ''}${g.phase === 'over' ? ` over ${g.winner}` : ''}`, 'aria-live': 'polite' },
    h('h2', {}, title), cabinet(g), h('p', {}, text), controls.length ? h('div', { class: 'row' }, controls) : null);
}

// Vládní dvojice, o které se právě rozhoduje.
function cabinet(g) {
  if (g.mode !== 'vlada' || !g.pair || !['vote', 'sift', 'enact'].includes(g.phase)) return null;
  const member = (id, label) => h('figure', { class: g.pending.includes(id) && g.phase !== 'vote' ? 'now' : '' }, face(seat(id).look), h('figcaption', {}, h('small', {}, label), h('b', {}, nameOf(id))));
  return h('div', { class: 'cabinet' }, member(g.chair, 'prezident'), member(g.pair[0], 'kancléř'));
}

function rolePanel(g) {
  const { me } = g;
  const good = me.role === 'demokrat';
  const lines = [good ? 'Prosazuj zákony a najdi Diktátora.' : me.role === 'diktator' ? 'Nenech se vyloučit. V prověrce vypadáš jako poctivý poslanec.' : 'Prosazuj dekrety a chraň Diktátora.'];
  if (me.knows.length) lines.push(`S tebou v tom jsou: ${me.knows.map((k) => `${nameOf(k.id)} (${roleName(k.role).toLowerCase()})`).join(', ')}.`);
  else if (me.role === 'diktator') lines.push('Svoje fašisty neznáš, ale oni znají tebe.');
  for (const [id, t] of Object.entries(me.checked)) lines.push(`${nameOf(id)}: prověrka ukázala, že ${t === 'demokrat' ? `jde o ${words().demokrat.toLowerCase()}a nebo Diktátora` : 'jde o fašistu'}.`);
  if (g.mode === 'vlada' && !good) lines.push(`Od ${g.rules.coupFrom}. dekretu vyhrajete i tím, že se Diktátor stane kancléřem.`);
  const list = (hand) => hand.map((x) => LOAD[x]).join(', ');
  me.drafts.forEach((t, i) => lines.push(t.passed
    ? `${i + 1}. úkol, ${words().chair}: na stole ${list(t.hand)}. Posláno: ${list(t.passed)}.`
    : `${i + 1}. úkol, ${words().partner}: na výběr ${list(t.hand)}. Předloženo: ${LOAD[t.delivered]}.`));
  return h('section', { class: 'role' },
    h('button', { 'aria-expanded': String(showRole), 'data-key': 'role', onclick: () => { showRole = !showRole; render(); } },
      showRole ? 'Skrýt moji roli' : 'Ukázat moji roli'),
    showRole ? h('div', { class: good ? 'good' : 'bad' }, emblem(me.role), h('div', {}, h('h2', {}, roleName(me.role)), lines.map((l) => h('p', {}, l)))) : null);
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
    case 'vote': return [h('b', {}, e.passed ? 'Schváleno' : 'Zamítnuto'), `: ${state.game.mode === 'vlada' ? `prezident ${nameOf(e.chair)}, kancléř ${names(e.pair)}` : `${names(e.pair)}. Navrhuje ${nameOf(e.chair)}`}. Pro: ${voters(e.votes, true)}. Proti: ${voters(e.votes, false)}.${e.muted ? ` Nehlasuje: ${nameOf(e.muted)}.` : ''}${e.cleared ? ` ${names(e.pair)}: Diktátor to není.` : ''}`];
    case 'law': return [h('b', {}, e.token === 'zakon' ? 'Nový zákon' : 'Nový dekret'), `: prezident ${nameOf(e.chair)}, kancléř ${names(e.pair)}.`];
    case 'censor': return [h('b', {}, 'Umlčení'), `: ${nameOf(e.chair)} umlčuje: ${nameOf(e.target)}.`];
    case 'report': return [h('b', {}, ['Dva zákony', 'Zákon a dekret', 'Dva dekrety'][e.decrees]), `: ${names(e.pair)}.`];
    case 'riot': return [h('b', {}, 'Nepokoje'), `: bez hlasování platí ${LOAD[e.token]}.`];
    case 'check': return [h('b', {}, 'Prověrka'), `: ${nameOf(e.chair)} prověřuje: ${nameOf(e.target)}.`];
    default: return [h('b', {}, 'Mimořádná schůze'), `: ${e.out ? `vyloučení: ${nameOf(e.out)} (${roleName(e.team).toLowerCase()})` : 'všichni zůstávají'}. `,
      Object.entries(e.votes).map(([a, b]) => `${nameOf(a)} → ${b ? nameOf(b) : 'nikdo'}`).join(', '), '.'];
  }
}

$('rules-btn').onclick = () => $('rules').showModal();
$('leave-btn').onclick = () => {
  const running = state?.game && state.game.phase !== 'over';
  if (session?.host) {
    if (!confirm('Opravdu odejít? Sněmovna skončí všem.')) return;
  } else {
    if (running && !confirm('Opravdu odejít? Tvoje místo převezme bot.')) return;
    if (state) link.send({ t: 'leave' });
  }
  quit();
};
$('chat-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('chat-input');
  if (input.value.trim()) send({ t: 'chat', text: input.value });
  input.value = '';
};
navigator.serviceWorker?.register('./sw.js').catch(() => {});
window.addEventListener('hashchange', () => { if (!link) render(); });

const invited = inviteCode();
if (session?.host && (!invited || invited === session.code)) host();
else if (session?.token && !session.host && (!invited || invited === session.code)) join(session.code);
render();
