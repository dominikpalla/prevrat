# Převrat

Online společenská hra se skrytými rolemi pro 5 až 10 hráčů. Hraje se v prohlížeči, bez registrace a bez vlastního serveru.

![Rozehraná hra](img/hra.png)

Píše se rok 1933. Demokraté chtějí prosadit 7 zákonů nebo vyloučit skrytého Diktátora. Fašisté chtějí prosadit 7 dekretů. Úplná pravidla jsou ve hře pod tlačítkem Pravidla.

Zakladatel v lobby vybírá ze dvou režimů:

- **Výbor:** dva zpravodajové předloží každý jeden návrh a nikdo neví, čí byl který.
- **Vláda:** prezident pošle kancléři dva návrhy ze čtyř a kancléř jeden prosadí. Hraje se na 5 zákonů nebo 5 dekretů. Od 3. dekretu vyhrává Diktátor, když se stane kancléřem.

## Zapnutí na GitHub Pages

1. V repozitáři otevři Settings, Pages.
2. U Source nech Deploy from a branch.
3. Zvol větev `main`, složku `/docs` a ulož.

Za chvíli hra poběží na `https://<uživatel>.github.io/<repozitář>/`. V bezplatném tarifu GitHubu musí být repozitář veřejný.

## Jak to funguje bez serveru

Hra běží v prohlížeči zakladatele. Ostatní se k němu připojí přímo přes WebRTC. Prohlížeče se navzájem najdou přes veřejnou službu [PeerJS](https://peerjs.com), ta herní zprávy nečte. Když přímé spojení nejde, šifrovaná data přepošle její relay server.

- **Hráč zhasne mobil nebo odejde z prohlížeče:** místo mu zůstane a po návratu se sám připojí. Zakladatel ho může mezitím nahradit botem.
- **Zakladatel zhasne mobil:** hra se všem pozastaví a po jeho návratu pokračuje. Stav se ukládá do prohlížeče, takže přežije i znovunačtení stránky, nejdéle 12 hodin.
- **Zakladatel klepne na Odejít:** sněmovna skončí všem.

Hru jde nainstalovat na plochu jako aplikaci. S boty se dá hrát i bez internetu.

Omezení:

- Dokud je zakladatel pryč, ostatní čekají. Nejlíp zakládá ten, kdo sedí u počítače.
- Zakladatel má v prohlížeči celý stav hry. Přes vývojářské nástroje by si mohl přečíst cizí role. Ostatní to nemůžou, dostávají jen to, co smí vědět.
- Zakladatel a hráči si při přímém spojení navzájem prozradí IP adresu.
- Dvě záložky jednoho prohlížeče patří jednomu hráči.

## Kód

| Soubor | Obsah |
| --- | --- |
| `docs/engine.js` | pravidla hry |
| `docs/bots.js` | boti, vidí jen to, co by viděl člověk |
| `docs/hub.js` | sněmovna: lobby, místa hráčů, chat, ukládání |
| `docs/net.js` | WebRTC spojení a obnova po výpadku |
| `docs/app.js`, `docs/art.js`, `docs/style.css` | rozhraní |
| `docs/sw.js`, `docs/manifest.webmanifest`, `docs/icons/` | instalace na plochu (PWA) |
| `docs/vendor/` | knihovna PeerJS 1.5.5 (MIT) |
| `scripts/balance.js` | simulace vyváženosti |

Nic se nesestavuje ani neinstaluje. Místně hru spustíš přes `python3 -m http.server -d docs` a otevřeš <http://localhost:8000>. Testy spustí `npm test` (Node.js 20 nebo novější), simulaci `npm run balance` (druhý režim: `npm run balance 2000 vlada`).

## Licence

[MIT](LICENSE)
