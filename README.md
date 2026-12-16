# Tycoon Table

A 3D property-trading board game for the web: roll, buy, build and bargain on a toy-like tabletop.
Live: https://tycoon-table.vercel.app

- Real 3D board in Three.js: brick townhouses, window-lit hotel towers, metallic tokens (car, ship, cat, dog, rocket, crown, plane, robot), rolling dice and flying gold coins.
- Every rent, tax and fine is paid by counting coins into a tray.
- Full rules engine: auctions, even building, mortgages with interest, jail, trading and bankruptcy, with atomic transactions and a complete transaction history.
- Five AI personalities (Conservative Investor, Aggressive Investor, Strategic Builder, Smart Trader, Balanced Player).
- Two boards: **Classic City** (dollars) and **Bharat Yatra**, with Indian cities and localities from Chandni Chowk to Malabar Hill, its own group colours, a rangoli centre, *Kismat* and *Mohalla Fund* cards and prices in ₹.
- **House rules** before every game: starting cash, auctions on/off, a jackpot pot for taxes and fines, double rent on full sets, even building, a turn timer (30/60/90 s, then the game plays a safe move), and game length by rounds or by time (ranked by net worth).
- **Online rooms**: host a room, share the 5-character code, friends join on their own phones; AI players can fill empty seats. Room text chat and quick emotes during the game.
- **Daily challenge**: one seeded game a day vs 3 AI (same dice, cards and rivals for everyone), with a 7-day results table and an opt-in **shared leaderboard** (today / yesterday): nickname only, a win ranks above any loss, then net worth.
- **Daily login streak** unlocks cosmetic token finishes (Chrome, Gold, Glass, Neon, Onyx & gold). No ads, nothing to buy.
- **Records** and the Baniantree account: inside games.baniantreee.com, wins post as the score, trophies are awarded, and stats, streak and finishes are cloud-saved.
- Local pass-and-play for 2 to 6 players, a guided tutorial, and a layout that works down to phone width.
- Offline: a full PWA. The service worker precaches the whole build on the first visit, so the game installs and plays with no connection. The current game and settings are saved in localStorage; no account needed.

All names, places, card texts and branding in the game are original (real Indian place names are used as locations only).

## Develop

```sh
npm install
npm run dev        # Vite dev server
npm test           # Vitest: engine, boards, house rules, daily seed, streak, online rooms, chat, leaderboard (in-memory backend)
npm run typecheck
npm run build      # static site in dist/ (vite.config.ts writes the precache list into dist/sw.js)
node tools/smoke.mjs   # headless Chrome: full game vs AI on Bharat Yatra with house rules, daily, rewards, offline PWA
```

`node tools/shots.mjs` captures the portfolio screenshots (prototype/shots and tools/web-tycoon.jpg).

### Code map

- `src/engine/` — pure rules engine (GameEngine, managers, AIManager incl. `safeAction` for the turn timer), board data and `data/boards.ts` (board themes swap names, colours, card texts and currency in place; the layout and economics are shared).
- `src/meta.ts` — daily challenge seed, login streak, token finishes.
- `src/net/` — online rooms: `room.ts` (protocol), `firebase.ts` (Realtime Database transport, loaded only when you open Online Room), `transport.ts` (interface + in-memory backend used by the tests).
- `src/ui/` — screens (`screens.ts`, `extra.ts`) and the in-game HUD (`GameView.ts`).

## Online rooms (Firebase)

Online play, room chat and the shared daily leaderboard use the shared Firebase project **gopinath-apps**: anonymous sign-in plus the Realtime Database under `/tycoonTable`.
The leaderboard lives at `/tycoonTable/leaderboard/daily/<date>/<uid>`; it is opt-in (nothing is posted until the player turns it on and picks a nickname), each player can write only their own row, the rules only accept a better result than the stored one, cap net worth, reject a "win" that wasn't 1st place, and block extra fields. Scores are still reported by the client, so a determined cheater could post a fake result within those limits.
Room chat (`rooms/<code>/chat`) accepts single-line messages up to 120 characters from seated players only; the host trims the history to the last 60.
The host's device runs the rules engine (host-authoritative). It publishes a trimmed state snapshot plus the events to animate after every move; guests send their actions, and the host only accepts actions for seats that guest controls. A guest who drops is auto-played with safe moves; if the host leaves, the room closes.

**The rules block is not deployed by this repo.** Until it is, the game shows "Online play isn't switched on yet" and everything else works.
To switch it on, merge only the `tycoonTable` block from `firebase/tycoon-table.rules.json` into the shared RTDB rules (next to the other apps' blocks) and deploy the merged file. `VITE_FIREBASE_CONFIG` (JSON) can override the built-in web config.

## Deploy

Vercel project connected to this repo: every push to `main` deploys production (`vercel.json` builds with `npm run build` and serves `dist/`).

### Android

The current APK (GitHub release `latest/download/tycoon-table.apk`) is a Capacitor shell that opens the live site.
To bundle the built game instead (fully offline), use the files in `android/`:

1. Copy `android/capacitor.config.json` and `android/sync-web.sh` into the wrapper folder `tycoon-table` of `tgopinath/android-wrappers`.
2. In that folder run `TYCOON_SRC=/path/to/tycoon-table ./sync-web.sh` (builds this repo, copies `dist/` to `www/`, marks the folder `.keep-native`, syncs Capacitor and builds a debug APK).
3. For the signed release: `../build-release.sh tycoon-table <android-signing-keys dir>`, then upload `tycoon-table.apk` to this repo's release.

The bundled app runs from `https://localhost`, so the service worker is skipped (assets are already on the device); online rooms and the Baniantree account still need a connection.
