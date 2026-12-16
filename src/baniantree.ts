/* ---------- Baniantree account (games.baniantreee.com) ----------
   When Tycoon Table runs inside the games site, the SDK sends trophies, the
   number of games won against the AI and a small stats snapshot to the
   player's account. On its own, the SDK keeps them in this browser.
   Everything is optional: if the script is missing, blocked or offline,
   nothing here does anything and the game is unchanged. */
import type { GameEngine } from './engine/GameEngine';
import type { Action, GameEvent, GameState, Prompt } from './engine/types';
import { loadMeta, mergeMeta, onMetaSave, saveMeta, type Meta } from './meta';

interface BtSdk {
  ready(): Promise<{ embedded: boolean }>;
  trophy(id: string, title: string, emoji: string): Promise<unknown>;
  score(n: number): Promise<unknown>;
  save(data: unknown): Promise<unknown>;
  load(): Promise<unknown>;
}
const sdk = (): BtSdk | undefined => (window as unknown as { Baniantree?: BtSdk }).Baniantree;

function award(id: string, title: string, emoji: string) { try { sdk()?.trophy(id, title, emoji); } catch { /* optional */ } }
function btScore(n: number) { try { if (n > 0) sdk()?.score(n); } catch { /* optional */ } }

/* Lifetime stats for the account (own key; the game's own save/settings keys are untouched). */
const KEY = 'tycoon-table:bt-stats';
interface Stats { games: number; aiWins: number; hotels: number; botsBankrupted: number; wins: number }
const ZERO: Stats = { games: 0, aiWins: 0, hotels: 0, botsBankrupted: 0, wins: 0 };
function readStats(): Stats {
  try { return { ...ZERO, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...ZERO }; }
}
let stats = readStats();
function saveStats() {
  try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch { /* storage unavailable */ }
  cloudSave();
}

let cloudReady = false;
let cloudTimer: number | null = null;
function cloudSave() {
  if (!cloudReady) return;
  if (cloudTimer) clearTimeout(cloudTimer);
  cloudTimer = window.setTimeout(() => { try { sdk()?.save({ v: 1, ...stats, meta: loadMeta() }); } catch { /* optional */ } }, 1500);
}

let me: string | undefined;
const isHuman = (s: GameState, id: string | null | undefined) => !!id && s.players.some(p => p.id === id && !p.isAI && (!me || p.uid === me));
const isBot = (s: GameState, id: string | null | undefined) => !!id && s.players.some(p => p.id === id && p.isAI);

/** After an action resolves: hotels and bots bankrupted by a human. `head` is the prompt before the action. */
export function btEvents(s: GameState, evs: GameEvent[], a: Action, head: Prompt | undefined, uid?: string) {
  me = uid;
  try {
    if (s.mode === 'tutorial') return;
    let changed = false;
    for (const ev of evs) {
      if (ev.type === 'build' && ev.houses > ev.prev && isHuman(s, s.props[ev.tileId]?.owner)) {
        award('first-house', 'First house', '🏠');
        if (ev.houses === 5 && ev.prev < 5) { award('first-hotel', 'First hotel', '🏨'); stats.hotels++; changed = true; }
      }
      if (ev.type === 'bankrupt' && isBot(s, ev.playerId) && a.type === 'bankrupt' && head?.kind === 'pay' && !head.split && isHuman(s, head.to)) {
        award('bankrupt-bot', 'Bankrupted a bot', '💥');
        stats.botsBankrupted++; changed = true;
      }
    }
    if (changed) saveStats();
  } catch { /* optional */ }
}

/** When a game ends (results screen). Wins (any mode but the tutorial) are the account score. */
export function btGameOver(e: GameEngine, uid?: string) {
  try {
    const s = e.s;
    if (s.mode === 'tutorial') { award('tutorial', 'Learned the ropes', '🎓'); return; }
    const top = e.ranking()[0]?.p;
    const mine = (id?: string) => !!id && s.players.some(p => p.id === id && !p.isAI && (!uid || p.uid === uid));
    const humans = s.players.filter(p => !p.isAI).length;
    const won = !!top && mine(top.id) && (s.players.some(p => p.isAI) || (s.mode === 'online' && humans >= 2));
    stats.games++;
    if (s.mode === 'local' && humans >= 2) award('pass-and-play', 'Pass-and-play night', '🎲');
    if (s.mode === 'online') award('online-table', 'Played an online room', '🌐');
    if (won) {
      stats.wins++;
      if (s.players.some(p => p.isAI)) stats.aiWins++;
      award('beat-ai', 'Beat the AI', '🏆');
      if (s.endReason === 'last') award('last-standing', 'Last one standing', '👑');
      if (s.players.filter(p => p.isAI).length >= 5) award('full-table', 'Beat a full table', '🎩');
      if (stats.wins >= 5) award('tycoon', 'Real tycoon: 5 wins', '💰');
      if (s.board === 'india') award('bharat-yatra', 'Won on Bharat Yatra', '🇮🇳');
      if (s.mode === 'daily') award('daily-win', 'Won a daily challenge', '📅');
      if (s.mode === 'online' && s.players.filter(p => !p.isAI).length >= 2) award('online-win', 'Won an online room', '🥇');
    }
    btScore(stats.wins);
    saveStats();
  } catch { /* optional */ }
}

/** Login streak trophies. */
export function btStreak(streak: number) {
  if (streak >= 3) award('streak-3', '3-day streak', '🔥');
  if (streak >= 7) award('streak-7', '7-day streak', '🌟');
}

const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
async function cloudLoad() {
  try {
    const b = sdk();
    if (!b || !(await b.ready()).embedded) return;
    const d = (await b.load()) as (Partial<Stats> & { v?: number; meta?: Partial<Meta> }) | null;
    if (d?.meta) { const m = loadMeta(); mergeMeta(m, d.meta); saveMeta(m); }
    if (d && d.v === 1) for (const k of Object.keys(ZERO) as (keyof Stats)[]) if (num(d[k])) stats[k] = Math.max(stats[k], d[k]);
    cloudReady = true;
    saveStats();
    btScore(stats.wins);
  } catch { /* optional */ }
}

export function initBaniantree() {
  onMetaSave(() => cloudSave());
  if (sdk()) void cloudLoad();
  else document.getElementById('btsdk')?.addEventListener('load', () => void cloudLoad());
}

/** Lifetime stats for the Records screen. */
export function btStats() { stats.wins = Math.max(stats.wins, stats.aiWins); return { ...stats }; }
