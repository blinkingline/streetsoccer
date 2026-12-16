# CLAUDE.md — StreetSoccer (streetsoccer.geeb.us)

Web version of the StreetSoccer board game (5 a side, dice-driven, 25 "minutes"; rules in `rules.txt`). Play the computer, or a friend by invite link (also from the Games Hub). BGG id 3421. Repo: blinkingline/streetsoccer (branch `main`).

## Layout
- `game.js` — the rules engine, plain JS usable in the browser (`window.Game`) **and** Node (`require`). State is plain JSON. `applyAction(state, team, action)` is the one entry point for a human's move (`roll`, `place`, `move`, `kick`, `keeper`): it returns a new state or `null` (illegal) and is shared by the browser (vs computer) and the server (vs friend). `setRandom` lets the server supply the dice. A boxed-in coach (nothing can move) loses the turn.
- `renderer.js` — canvas drawing. `Renderer.setView({flip, names})`: online, the blue coach sees the pitch mirrored so everyone attacks right with their goal on the left.
- `ai.js` — the computer (Easy / Difficult / Expert). Only used by `index.html` in "vs computer" mode.
- `index.html` — page + game controller (inline script). `mode` is `menu` | `ai` | `online`; clicks become actions via `dispatch()`; online they go to the server and the new state replaces the local one.
- `src/online.ts` (+ `net.ts`, `protocol.ts`) — online client bundled to `dist/online.js` as `window.SSOnline`: connection, "send this link" screen, status bar, rematch, hub links, Log to BGG.
- `server/` — authoritative game server: one JSON file per room, seat tokens optionally bound to hub accounts, 7-day no-move cancel, hub reporting (game id `streetsoccer`), colours swap on rematch. Port 8796. Dice are rolled on the server.
- `vendor/geebkit/` — shared kit from `../geebkit/sync.sh` (don't edit here).
- `test/`, `server/server.test.ts` — vitest: random-legal-move games to the end through the engine and over real sockets.

## Commands
`npm test`, `npm run build` (typecheck + `dist/` + `dist-server/main.mjs`), `npm run dev` (build + serve on :8796; `SS_HUB_URL` sets the hub the page talks to, default https://games.geeb.us).

## Deploy
`git push`, then `./deploy.sh streetsoccer` from the workspace root (VPS clone `/var/www/html/streetsoccer`: `git reset --hard origin/main && npm ci && npm run build`, restart `streetsoccer.service`). First-time setup (root): `deploy/streetsoccer.service` → `/etc/systemd/system/`, `mkdir /home/gee/streetsoccer-data`, nginx vhost per `deploy/nginx.conf.snippet` (the site was static before).
