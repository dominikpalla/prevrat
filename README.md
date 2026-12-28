# Převrat

Online společenská hra se skrytými rolemi pro 5 až 10 hráčů. Hraje se v prohlížeči, bez registrace.

![Rozehraná hra](docs/hra.png)

Píše se rok 1933. Demokraté chtějí prosadit 7 zákonů nebo vyloučit skrytého Diktátora. Fašisté chtějí prosadit 7 dekretů. Úplná pravidla jsou ve hře pod tlačítkem Pravidla.

## Spuštění

Potřebuješ Node.js 20 nebo novější.

```bash
npm ci
npm start
```

Hra poběží na <http://localhost:3000>. Jiný port nastavíš proměnnou `PORT`.

Přes Docker:

```bash
docker build -t prevrat .
docker run -p 3000:3000 prevrat
```

## Nasazení na internet

GitHub Pages nestačí, hra potřebuje běžící server s WebSockety. Repozitář obsahuje `render.yaml` pro [Render](https://render.com): zvol New, Blueprint a vyber tento repozitář. Poslouží i každý jiný hosting pro Node.js nebo Docker.

Rozehrané hry drží server v paměti. Restart je smaže. Spouštěj jen jednu instanci.

## Jak se hraje

1. Zakladatel založí sněmovnu a pošle odkaz ostatním.
2. Chybějící hráče doplní boti.
3. Kdo vypadne, vrátí se stejným prohlížečem na své místo. Zakladatel ho může nahradit botem.

Každý hráč potřebuje vlastní prohlížeč nebo zařízení. Dvě záložky jednoho prohlížeče patří jednomu hráči.

## Kód

| Soubor | Obsah |
| --- | --- |
| `src/engine.js` | pravidla hry bez sítě |
| `src/bots.js` | boti, vidí jen to, co by viděl člověk |
| `src/server.js` | HTTP, WebSockety, místnosti |
| `public/` | klient bez frameworku a bez sestavování |
| `scripts/balance.js` | simulace vyváženosti |

`npm test` spustí testy. `npm run balance` odehraje 2000 her botů pro každý počet hráčů.

Server posílá každému jen to, co smí vědět. Cizí roli ani návrhy nejde vyčíst z prohlížeče.

## Licence

[MIT](LICENSE)
