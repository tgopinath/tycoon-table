// Headless smoke test: node tools/smoke.mjs  (needs Google Chrome; run `npm run build` first)
// 1. Dev server: a phone-sized Single Player game on the Bharat Yatra board with house rules, you vs 2 AI,
//    played to the end (your moves are the timer's safe moves), then the daily challenge and the rewards screen.
// 2. Built site on a *.localhost origin: the service worker precaches everything, then the game reloads offline.
// 3. Online room while offline shows the friendly "offline" message instead of failing.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = process.env.SMOKE_OUT ?? fs.mkdtempSync(path.join(ROOT, '.shots-smoke-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 5900 + Math.floor(Math.random() * 100), pport = port + 100, dbg = port + 1000;
const tmp = fs.mkdtempSync(path.join(ROOT, '.shots-'));
const dev = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const prev = spawn('npx', ['vite', 'preview', '--port', String(pport), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-proxy-server', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio',
  `--remote-debugging-port=${dbg}`, `--user-data-dir=${tmp}/profile`, 'about:blank'], { stdio: 'ignore' });
const fails = [];
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };
const click = (text) => `(() => { const b = [...document.querySelectorAll('button')].find((x) => !x.disabled && [x.getAttribute('aria-label'), x.title, x.textContent].join(' ').includes(${JSON.stringify(text)})); if (b) b.click(); return !!b; })()`;

try {
  let ws;
  for (let i = 0; i < 80 && !ws; i++) {
    try { const p = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((t) => t.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch {}
    if (!ws) await sleep(250);
  }
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = {}; const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64')); };
  const text = () => run('document.body.innerText');
  for (const o of [`http://127.0.0.1:${port}`, `http://127.0.0.1:${pport}`]) for (let i = 0; i < 80; i++) { try { if ((await fetch(o)).ok) break; } catch {} await sleep(250); }
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  /* ── 1. full game vs AI on the India board with house rules ── */
  const origin = `http://127.0.0.1:${port}`;
  await send('Page.navigate', { url: origin }); await sleep(2500);
  await run(`localStorage.clear(); localStorage.setItem('tycoon-table.settings', JSON.stringify({ music: false, sfx: false, volume: 0, quality: 'low', fast: true, follow: false, seenTutorial: true }))`);
  // the first dev-server load can re-optimise dependencies and reload: wait until the welcome screen is steady
  for (let i = 0; i < 3; i++) { await send('Page.navigate', { url: origin }); await sleep(4000); if ((await text())?.includes('Tap to start')) break; }
  await run(click('Tap to start')); await sleep(800);
  check((await text()).includes('Daily Challenge') && (await text()).includes('Online Room'), 'menu shows Daily Challenge and Online Room');
  await run(click('Single Player')); await sleep(800);
  await run(click('Bharat Yatra')); await sleep(300);
  const setRule = (k, v) => run(`(() => { const s = document.querySelector('[data-rule="${k}"]'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return s.value; })()`);
  await setRule('maxRounds', 15); await setRule('turnTimerSec', 30); await setRule('startingCash', 2000);
  await run(`(() => { const c = document.querySelector('[data-flag="freeParkingPot"]'); c.click(); return c.checked; })()`);
  await run(`(() => { const c = document.querySelector('[data-flag="fullSetDoubleRent"]'); c.click(); return c.checked; })()`);
  check((await text()).includes('House rules') && (await text()).includes('₹2,000'), 'setup shows house rules in rupees');
  await shot('1-setup');
  await run(click('−')); await sleep(200); // 2 players: you + 1 AI
  await run(click('+')); await sleep(200); // back to 3
  await run(click('Continue to lobby')); await sleep(500);
  await run(click('Start game')); await sleep(5000);
  const st = await run(`(async () => JSON.stringify({ b: __tycoon.engine.s.board, r: __tycoon.engine.s.rules, n: __tycoon.engine.s.players.length, t39: (await import('/src/engine/data/board.ts')).TILES[39].name }))()`);
  const s0 = JSON.parse(st);
  check(s0.b === 'india' && s0.t39 === 'Malabar Hill', 'game runs on the India board');
  check(s0.r.maxRounds === 15 && s0.r.turnTimerSec === 30 && s0.r.startingCash === 2000 && s0.r.freeParkingPot && !s0.r.fullSetDoubleRent, 'house rules reach the engine');
  check((await text()).includes('₹2,000'), 'HUD shows ₹ cash');
  check(await run(`!document.querySelector('#h-timer').hidden || __tycoon.engine.actor.isAI`), 'turn timer is visible on your turn');
  await shot('2-board-india');
  // play: you make the safe move; AI plays itself
  // software-rendered headless Chrome animates slowly: shorten the game to two more rounds once the rules are checked
  await run('__tycoon.engine.s.rules.maxRounds = __tycoon.engine.s.round + 1; __tycoon.scene.speed = 6');
  const t0 = Date.now();
  const PLAY = `(async () => { const t = __tycoon; const { safeAction } = await import('/src/engine/AIManager.ts');
    const a = t.engine.actor; if (!a || a.isAI || t.engine.s.phase === 'over') return t.engine.s.phase;
    const act = safeAction(t.engine.s, a.id); if (act) await t.view.act(act); return t.engine.s.phase + ':' + t.engine.s.round; })()`;
  let phase = '';
  while (Date.now() - t0 < 360000) {
    phase = String(await run(PLAY));
    if (phase === 'over' || (await run(`!!document.querySelector('.results')`))) break;
    await sleep(250);
  }
  await sleep(6000);
  const res = await text();
  check(res.includes('wins!') && /rounds played|Last player standing/.test(res), `game finished to the results screen (${phase})`);
  await shot('3-results');

  /* ── daily challenge + rewards ── */
  await run(click('Main menu')); await sleep(800);
  await run(click('Daily Challenge')); await sleep(800);
  check((await text()).includes('Everyone gets the same game today'), 'daily challenge screen opens');
  await shot('4-daily');
  await run(click('Play today')); await sleep(5000);
  const d = JSON.parse(await run(`JSON.stringify({ m: __tycoon.engine.s.mode, seed: __tycoon.engine.s.rngState, d: __tycoon.engine.s.daily, n: __tycoon.engine.s.players.length })`));
  check(d.m === 'daily' && d.seed > 0 && d.n === 4, 'daily game starts seeded vs 3 AI');
  await run(click('Pause')); await sleep(400); await run(click('Save')); await sleep(800);
  await run(click('streak')); await sleep(600);
  check((await text()).includes('Daily rewards') && (await text()).includes('Chrome'), 'rewards screen lists the token finishes');
  await shot('5-rewards');
  // streak popup on a new day with a skin unlock
  await run(`(() => { const m = JSON.parse(localStorage.getItem('tycoon-table:meta')); const y = new Date(Date.now() - 864e5); m.lastDay = y.getFullYear() + '-' + String(y.getMonth()+1).padStart(2,'0') + '-' + String(y.getDate()).padStart(2,'0'); m.streak = 1; m.bestStreak = 1; m.skins = ['classic']; localStorage.setItem('tycoon-table:meta', JSON.stringify(m)); })()`);
  await send('Page.navigate', { url: origin }); await sleep(3000);
  await run(click('Tap to start')); await sleep(900);
  check((await text()).includes('Day 2 streak') && (await text()).includes('Chrome'), 'next-day visit grows the streak and unlocks Chrome');
  await shot('6-streak');
  await run(click('Nice!')); await sleep(300);
  await run(click('Single Player')); await sleep(600);
  check(await run(`!!document.querySelector('[data-skin="0"] option[value="chrome"]')`), 'unlocked finish can be picked in setup');

  /* ── 3. online while offline ── */
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await run(click('Back')); await sleep(400);
  await run(click('Online Room')); await sleep(600);
  await run(`(() => { const c = document.querySelector('#on-code'); c.value = 'ABCDE'; return true; })()`);
  await run(click('Join room')); await sleep(2500);
  check((await text()).includes('offline'), 'online room offline → friendly message');
  await shot('7-online-offline');
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  /* ── 2. offline PWA from the production build ── */
  const porigin = `http://tycoon.localhost:${pport}`;
  await send('Page.navigate', { url: porigin }); await sleep(5000);
  const sw = await run(`navigator.serviceWorker.ready.then(async () => { const ks = await caches.keys(); const c = await caches.open(ks.find(k => /^tycoon-[0-9a-f]{12}$/.test(k))); return (await c.keys()).length; })`);
  check(sw > 8, `service worker precached the build (${sw} files)`);
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.navigate', { url: porigin }); await sleep(5000);
  await run(click('Tap to start')); await sleep(800);
  await run(click('Single Player')); await sleep(600);
  await run(click('Continue to lobby')); await sleep(400);
  await run(click('Start game')); await sleep(6000);
  check(await run(`!!document.querySelector('#stage canvas') && !document.querySelector('#hud').hidden`), 'offline reload: 3D game starts with no network');
  await shot('8-offline-game');

  const real = errors.filter((e) => !/fonts\.g|baniantree\.js|ERR_INTERNET_DISCONNECTED|net::|Failed to load resource|WebGL|GPU stall/i.test(e));
  check(real.length === 0, `no page errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
  ws.close();
} finally {
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill(); dev.kill(); prev.kill();
  await Promise.race([exited, sleep(5000)]);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`screens in ${OUT}`);
console.log(fails.length ? `${fails.length} FAILED` : 'ALL PASSED');
process.exit(fails.length ? 1 : 0);
