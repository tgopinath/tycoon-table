import './style.css';
import { GameEngine, type GameConfig } from './engine/GameEngine';
import type { GameState, SkinId } from './engine/types';
import type { BoardScene } from './three/BoardScene';
import { sound } from './audio/Sound';
import { GameView, type NetLink } from './ui/GameView';
import { hideScreen, howTo, mainMenu, results, settingsModal, setup } from './ui/screens';
import { welcome } from './ui/screens';
import { dailyScreen, onlineHub, onlineLobby, recordsScreen, rewardsScreen, streakToast, type LbHooks, type OnlineProfile } from './ui/extra';
import * as L from './net/leaderboard';
import type { LbPrefs } from './net/leaderboard';
import { btStats, btStreak, initBaniantree } from './baniantree';
import { checkIn, dailyConfig, dailyInfo, dayKey, loadMeta, recordDaily, saveMeta, type DailyResult } from './meta';
import { $, clearGame, loadGame, loadSettings, saveGame, toast, type Settings } from './ui/util';
import type { Room } from './net/room';
import { OnlineUnavailable } from './net/transport';

const settings = loadSettings();
let scene: BoardScene | null = null;
// The three.js board is its own chunk: the welcome screen paints first and the table appears behind it once loaded.
const sceneReady = import('./three/BoardScene').then(({ BoardScene }) => {
  const sc = new BoardScene($('#stage'));
  scene = sc;
  applySettings(settings);
  sc.idleSpin = !view;
  return sc;
});
let view: GameView | null = null;
let lastConfig: GameConfig | null = null;
let room: Room | null = null;
const meta = loadMeta();

function applySettings(s: Settings) {
  sound.sfxOn = s.sfx;
  sound.setVolume(s.volume);
  sound.setMusic(s.music);
  if (!scene) return;
  scene.setQuality(s.quality);
  scene.speed = s.fast ? 2.2 : 1;
  scene.follow = s.follow;
}
applySettings(settings);

const skinOpts = () => ({ skins: meta.skins, skin: meta.skin });

function menu() {
  view?.destroy(); view = null;
  if (room) { void room.leave(); room = null; }
  if (scene) scene.idleSpin = true;
  const saved = loadGame<GameState>();
  const d = dailyInfo();
  const today = meta.daily[d.date];
  mainMenu({
    newGame: mode => setup(mode, startNew, menu, skinOpts()),
    tutorial: () => startNew({
      mode: 'tutorial',
      players: [
        { name: 'You', token: 'car', color: '#E63946', isAI: false, skin: meta.skin },
        { name: 'Coach Bot', token: 'robot', color: '#3A86FF', isAI: true, personality: 'balanced' },
      ],
    }),
    resume: saved && saved.phase !== 'over' ? () => startGame(new GameEngine(saved)) : null,
    settings: () => settingsModal(settings, applySettings),
    howTo: () => howTo(menu),
    online: () => online(),
    daily: () => daily(),
    rewards: () => rewardsScreen(meta, menu, pickSkin),
    records: () => recordsScreen(meta, btStats(), menu),
    dailyNote: today ? (today.won ? `Won today 🏆 · ${d.rounds} rounds vs 3 AI` : `Played · best #${today.place} — try again`) : `New today: ${d.rounds} rounds vs 3 AI, same dice for everyone`,
    streak: meta.streak,
  });
}
function pickSkin(s: SkinId) { if (meta.skins.includes(s)) { meta.skin = s; saveMeta(meta); } }

function daily() {
  const d = dailyInfo();
  const saved = loadGame<GameState>();
  const resume = saved && saved.mode === 'daily' && saved.daily === d.date && saved.phase !== 'over' ? () => startGame(new GameEngine(saved)) : null;
  dailyScreen(d, meta, { play: () => startNew(dailyConfig(d, meta.skin)), back: menu, resume, lb: lbHooks() });
}

/* ───────────── shared daily leaderboard (opt-in) ───────────── */
async function lbNet() { return { t: (await net()).t, L }; }
function lbHooks(): LbHooks {
  const prefs = loadLbPrefsSync();
  return {
    prefs,
    load: async date => { const { t, L } = await lbNet(); return L.topDaily(t, date); },
    save: async p => {
      const { t, L } = await lbNet();
      const d = dailyInfo();
      L.saveLbPrefs(p); Object.assign(prefs, p);
      const mine = meta.daily[d.date];
      if (p.optIn && mine) await L.submitDaily(t, d.date, p.name, d.board, mine);
      if (!p.optIn) await L.removeMine(t, d.date).catch(() => {});
    },
  };
}
const loadLbPrefsSync = (): LbPrefs => L.loadLbPrefs();
function postDaily(date: string, r: DailyResult) {
  const p = loadLbPrefsSync();
  if (!p.optIn || !navigator.onLine) return;
  void lbNet().then(({ t, L }) => L.submitDaily(t, date, p.name, dailyInfo(date).board, r))
    .then(ok => { if (ok) toast('🌍 Posted to the daily leaderboard', 'info', 2500); }).catch(() => {});
}

function startNew(cfg: GameConfig) {
  lastConfig = cfg;
  const e = GameEngine.create(cfg);
  saveGame(e.s);
  startGame(e);
}

function startGame(e: GameEngine, net: NetLink | null = null) {
  void sceneReady.then((scene) => runGame(e, scene, net));
}

function runGame(e: GameEngine, scene: BoardScene, net: NetLink | null) {
  hideScreen();
  view?.destroy();
  const v = new GameView(e, scene, settings, {
    exit: menu,
    applySettings,
    finished: () => {
      if (!net) clearGame();
      view?.destroy(); view = null;
      scene.idleSpin = true;
      const rank = e.ranking();
      let note = '';
      if (e.s.mode === 'daily' && e.s.daily) {
        const place = rank.findIndex(r => !r.p.isAI) + 1;
        const me = rank[place - 1];
        const res: DailyResult = { won: place === 1, worth: me.worth, rounds: e.s.round, place };
        recordDaily(meta, e.s.daily, res);
        postDaily(e.s.daily, res);
        note = place === 1 ? '📅 Daily challenge won! Come back tomorrow for a new one.' : `📅 You finished #${place} in today’s challenge. Try again to climb.`;
      }
      if (net) {
        meta.onlineGames++;
        if (rank[0]?.p.uid === net.uid) meta.onlineWins++;
        saveMeta(meta);
        void room?.finish();
      }
      const again = net ? null : e.s.mode === 'daily' ? () => daily() : () => (lastConfig ? startNew(lastConfig) : menu());
      results(e, again, menu, note);
    },
  }, net);
  view = v;
  v.start();
  if (import.meta.env.DEV) Object.assign(window, { __tycoon: { engine: e, scene, view: v } });
}

/* ───────────── online rooms ───────────── */
const profile: OnlineProfile = { name: localStorage.getItem('tycoon-table:name') || 'You', token: 'car', skin: meta.skin };
function online(error = '', busy = '') {
  profile.skin = meta.skin;
  onlineHub(profile, {
    back: menu,
    host: me => {
      remember(me);
      setup('online', cfg => void hostRoom(cfg), () => online(), { ...skinOpts(), name: me.name });
    },
    join: (code, me) => { remember(me); void joinRoom(code, me); },
  }, error, busy);
}
function remember(me: OnlineProfile) { try { localStorage.setItem('tycoon-table:name', me.name); } catch { /* ignore */ } }

async function net() {
  if (!navigator.onLine) throw new OnlineUnavailable('offline');
  const mods = await Promise.all([import('./net/firebase'), import('./net/room')]).catch(() => { throw new OnlineUnavailable('offline'); });
  const [{ connect }, R] = mods;
  return { t: await connect(), R };
}
function failed(err: unknown) {
  online(err instanceof Error ? err.message : 'Could not reach the online service.');
}

async function hostRoom(cfg: GameConfig) {
  online('', 'Opening a room…');
  try {
    const { t, R } = await net();
    const me = cfg.players[0];
    const ai = cfg.players.slice(1).filter(p => p.isAI);
    room = await R.Room.create(t, { name: me.name || profile.name, token: me.token, skin: me.skin ?? meta.skin }, cfg.board ?? 'classic', cfg.rules ?? {}, ai);
    lobby(room);
  } catch (err) { failed(err); }
}
async function joinRoom(code: string, me: OnlineProfile) {
  online('', 'Joining…');
  try {
    const { t, R } = await net();
    room = await R.Room.join(t, code, me);
    lobby(room);
  } catch (err) { failed(err); }
}

function lobby(r: Room) {
  let started = false;
  const render = onlineLobby(r, {
    leave: () => { void r.leave(); room = null; menu(); },
    start: () => {
      if (started) return;
      started = true;
      const e = GameEngine.create(r.gameConfig());
      void r.start(e.s).then(() => play(r, e)).catch(err => { started = false; toast(String((err as Error).message ?? err), 'error'); });
    },
  });
  r.watch(() => {
    if (started) return;
    if (r.meta?.status === 'playing' && !r.isHost) {
      started = true;
      let launched = false;
      r.onState((st) => {
        if (!launched) { launched = true; play(r, new GameEngine(st)); }
      });
      return;
    }
    render();
  });
  render();
}

function play(r: Room, e: GameEngine) {
  const link: NetLink = {
    role: r.isHost ? 'host' : 'guest', uid: r.uid, code: r.code,
    send: a => void r.send(a),
    publish: (s, evs) => void r.publish(s, evs).catch(() => toast('Connection problem: a move could not be sent', 'error')),
    emote: em => r.emote(em),
    chat: t => { r.chat(t); },
    isOnline: uid => r.seats[uid]?.online !== false,
    leave: () => { void r.leave(); room = null; },
  };
  startGame(e, link);
  void sceneReady.then(() => {
    if (r.isHost) r.onAction((by, a) => view?.remoteAction(by, a));
    else r.onState((st, evs) => view?.remoteState(st, evs));
    r.onEmote((by, em) => view?.showEmote(by, em));
    r.onChat(m => view?.showChat(m.by, m.t));
    let warned = false;
    r.watch(() => {
      if (!r.isHost && (!r.meta || r.meta.status === 'over') && view && view.s.phase !== 'over' && !warned) {
        warned = true;
        toast('The host left — the room has closed.', 'bad', 5000);
        setTimeout(menu, 2500);
      }
    });
  });
}

welcome(() => {
  menu();
  const { fresh, unlocked } = checkIn(meta, dayKey());
  if (fresh) { btStreak(meta.streak); if (meta.streak > 1 || unlocked.length > 1) streakToast(meta, unlocked, () => rewardsScreen(meta, menu, pickSkin)); }
});
initBaniantree();
