// Spojení mezi prohlížeči přes WebRTC. PeerJS broker jen seznámí dva prohlížeče,
// samotná hra pak teče přímo mezi nimi.
import { createHub } from './hub.js';
import { randomInt } from './engine.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // bez I a O, pletou se s číslicemi
export const CODE_LENGTH = 5;
const peerId = (code) => `prevrat-snemovna-${code.toLowerCase()}`;
const newCode = () => Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');

// Zavolá fn pokaždé, když se stránka vrátí z pozadí, probudí se telefon nebo naskočí síť.
function onWake(fn) {
  const visible = () => { if (document.visibilityState === 'visible') fn(); };
  const events = [[document, 'visibilitychange', visible], [document, 'resume', visible], [window, 'pageshow', visible], [window, 'online', fn]];
  for (const [target, name, f] of events) target.addEventListener(name, f);
  return () => { for (const [target, name, f] of events) target.removeEventListener(name, f); };
}

// Zakladatel: drží celou hru a přijímá ostatní. Handlery: onMessage, onStatus, onSave.
export function hostRoom({ saved, onMessage, onStatus, onSave }) {
  const code = saved?.code ?? newCode();
  // Stejné heslo k brokeru dovolí po obnovení stránky převzít původní adresu.
  const key = saved?.key ?? crypto.randomUUID();
  const hub = createHub({ code, saved: saved?.room, onSave: (room) => onSave({ code, key, room, at: Date.now() }) });
  let peer, timer, ended = false, tries = 0, lastBeat = Date.now();

  function accept(conn) {
    let client;
    conn.on('open', () => {
      client = hub.connect((raw) => { if (conn.open) conn.send(raw); }, () => setTimeout(() => conn.close(), 300));
    });
    conn.on('data', (raw) => client?.receive(raw));
    conn.on('close', () => client?.drop());
    conn.on('error', () => {});
  }

  function retry() {
    if (ended) return;
    onStatus('Pozvánky teď nefungují, obnovuji spojení…');
    clearTimeout(timer);
    timer = setTimeout(open, Math.min(10e3, 1000 * 2 ** tries++));
  }

  function open() {
    clearTimeout(timer);
    if (ended) return;
    if (peer && !peer.destroyed) {
      if (peer.disconnected) peer.reconnect();
      return;
    }
    peer = new Peer(peerId(code), { token: key, debug: 0 });
    peer.on('open', () => { tries = 0; clearTimeout(timer); onStatus(null); });
    peer.on('connection', accept);
    peer.on('disconnected', retry);
    // Chyba jednoho hráče se brokeru netýká, dokud je spojení s ním v pořádku.
    peer.on('error', () => { if (peer.disconnected || peer.destroyed || !peer.open) retry(); });
  }

  open();
  // Po probuzení může být spojení s brokerem mrtvé, aniž by to prohlížeč hlásil. Navážeme ho znovu,
  // hotová spojení s hráči tím neutrpí.
  const beat = setInterval(() => {
    if (Date.now() - lastBeat > 10e3) renew();
    lastBeat = Date.now();
  }, 2000);
  function renew() {
    tries = 0;
    if (peer && !peer.destroyed && !peer.disconnected) peer.disconnect(); // vyvolá retry
    clearTimeout(timer);
    open();
  }
  const stopWake = onWake(() => { if (peer?.disconnected || peer?.destroyed) { tries = 0; open(); } });

  const me = hub.connect((raw) => queueMicrotask(() => { if (!ended) onMessage(JSON.parse(raw)); }), () => {}, { local: true });
  return {
    code,
    send: (msg) => me.receive(JSON.stringify(msg)),
    close() {
      hub.close();
      ended = true;
      clearTimeout(timer);
      clearInterval(beat);
      stopWake();
      setTimeout(() => peer?.destroy(), 500); // ať stihne odejít rozloučení
    },
  };
}

// Host sněmovny: připojí se k zakladateli a po každém výpadku to zkouší znovu.
// hello() vrací aktuální přihlášku (jméno, nebo token místa).
export function joinRoom({ code, hello, onMessage, onStatus, onMissing }) {
  let peer, conn, timer, giveUp, ended = false, tries = 0, seen = Date.now(), lastBeat = Date.now();

  function again(text) {
    if (ended) return;
    drop();
    onStatus(text);
    timer = setTimeout(open, Math.min(3000, 500 * 2 ** tries++));
  }

  function drop() {
    clearTimeout(timer);
    clearTimeout(giveUp);
    const old = peer;
    peer = conn = null;
    old?.destroy();
  }

  function open() {
    if (ended) return;
    drop();
    const mine = peer = new Peer(`prevrat-host-${crypto.randomUUID()}`, { debug: 0 });
    const current = () => peer === mine && !ended;
    giveUp = setTimeout(() => { if (current()) again('Zakladatel se neozývá, zkouším to znovu…'); }, 6e3);
    mine.on('open', () => {
      if (!current() || conn) return;
      const c = conn = mine.connect(peerId(code), { reliable: true });
      c.on('open', () => {
        if (!current()) return;
        clearTimeout(giveUp);
        tries = 0;
        seen = Date.now();
        onStatus(null);
        c.send(JSON.stringify(hello()));
      });
      c.on('data', (raw) => {
        if (!current()) return;
        seen = Date.now();
        const m = JSON.parse(raw);
        if (m.t !== 'pong') onMessage(m);
      });
      c.on('close', () => { if (current()) again('Spojení vypadlo, připojuji znovu…'); });
      c.on('error', () => {});
    });
    mine.on('error', (e) => {
      if (!current()) return;
      if (e.type === 'peer-unavailable') {
        if (!hello().token) { close(); return onMissing(); }
        return again('Zakladatel má hru na pozadí nebo je bez signálu. Jakmile se vrátí, hra pokračuje.');
      }
      if (!conn?.open) again('Spojení vypadlo, připojuji znovu…'); // rozehrané spojení broker nepotřebuje
    });
  }

  const ping = () => { if (conn?.open) conn.send('{"t":"ping"}'); };
  const beat = setInterval(() => {
    const now = Date.now();
    if (now - lastBeat > 8e3) seen = Math.max(seen, now - 5e3); // spali jsme my, dej zakladateli chvíli na odpověď
    lastBeat = now;
    if (!conn?.open) return;
    if (now - seen > 9e3) return again('Zakladatel má hru na pozadí nebo je bez signálu. Jakmile se vrátí, hra pokračuje.');
    ping();
  }, 2500);
  const stopWake = onWake(() => {
    if (ended) return;
    if (!conn?.open) { tries = 0; return open(); }
    const asked = Date.now();
    ping();
    setTimeout(() => { if (!ended && conn?.open && seen < asked) { tries = 0; open(); } }, 2000);
  });

  function close() {
    ended = true;
    clearInterval(beat);
    stopWake();
    clearTimeout(timer);
    clearTimeout(giveUp);
    setTimeout(() => peer?.destroy(), 300);
  }

  open();
  return { code, send(msg) { if (!conn?.open) return false; conn.send(JSON.stringify(msg)); }, close };
}
