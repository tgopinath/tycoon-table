/* ---------- Daily challenge, login streak and token skins ----------
   Everything is stored on this device (and mirrored to the Baniantree account
   cloud save when the game runs inside games.baniantreee.com). */
import type { GameConfig } from './engine/GameEngine';
import type { Personality, SkinId } from './engine/types';
import type { BoardId } from './engine/data/boards';

export interface DailyResult { won: boolean; worth: number; rounds: number; place: number }
export interface Meta {
  v: 1;
  lastDay: string | null;
  streak: number;
  bestStreak: number;
  skins: SkinId[];
  skin: SkinId;
  daily: Record<string, DailyResult>;
  dailyWins: number;
  onlineGames: number;
  onlineWins: number;
}

export const SKINS: { id: SkinId; name: string; day: number; swatch: string }[] = [
  { id: 'classic', name: 'Classic', day: 1, swatch: 'linear-gradient(135deg,#E63946,#8a1d26)' },
  { id: 'chrome', name: 'Chrome', day: 2, swatch: 'linear-gradient(135deg,#ffffff,#9aa3ad)' },
  { id: 'gold', name: 'Gold', day: 3, swatch: 'linear-gradient(135deg,#fff1a8,#c9922c)' },
  { id: 'glass', name: 'Glass', day: 5, swatch: 'linear-gradient(135deg,#d8f3ff88,#6fb9d8)' },
  { id: 'neon', name: 'Neon', day: 7, swatch: 'radial-gradient(circle,#fff 0,#3A86FF 40%,#1b2a6b 100%)' },
  { id: 'onyx', name: 'Onyx & gold', day: 14, swatch: 'linear-gradient(135deg,#2a2a30,#050507)' },
];

const KEY = 'tycoon-table:meta';
const ZERO: Meta = { v: 1, lastDay: null, streak: 0, bestStreak: 0, skins: ['classic'], skin: 'classic', daily: {}, dailyWins: 0, onlineGames: 0, onlineWins: 0 };

export function loadMeta(): Meta {
  try { return { ...ZERO, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...ZERO }; }
}
let onSave: ((m: Meta) => void) | null = null;
export function onMetaSave(fn: (m: Meta) => void) { onSave = fn; }
export function saveMeta(m: Meta) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage unavailable */ }
  onSave?.(m);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function prevDay(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}

/** Count today's visit. Returns the skins newly unlocked (empty when already checked in today). */
export function checkIn(m: Meta, today = dayKey()): { fresh: boolean; unlocked: SkinId[] } {
  if (m.lastDay === today) return { fresh: false, unlocked: [] };
  m.streak = m.lastDay && prevDay(today) === m.lastDay ? m.streak + 1 : 1;
  m.lastDay = today;
  m.bestStreak = Math.max(m.bestStreak, m.streak);
  const unlocked = SKINS.filter(s => s.day <= m.bestStreak && !m.skins.includes(s.id)).map(s => s.id);
  m.skins.push(...unlocked);
  saveMeta(m);
  return { fresh: true, unlocked };
}

/** Merge a cloud copy into the local one (never loses progress). */
export function mergeMeta(m: Meta, c: Partial<Meta> | null | undefined) {
  if (!c || c.v !== 1) return;
  m.bestStreak = Math.max(m.bestStreak, c.bestStreak ?? 0);
  if (c.lastDay && (!m.lastDay || c.lastDay > m.lastDay)) { m.lastDay = c.lastDay; m.streak = c.streak ?? m.streak; }
  for (const s of c.skins ?? []) if (SKINS.some(x => x.id === s) && !m.skins.includes(s)) m.skins.push(s);
  for (const [d, r] of Object.entries(c.daily ?? {})) if (!m.daily[d] || (r.worth > m.daily[d].worth)) m.daily[d] = r;
  m.dailyWins = Math.max(m.dailyWins, c.dailyWins ?? 0);
  m.onlineGames = Math.max(m.onlineGames, c.onlineGames ?? 0);
  m.onlineWins = Math.max(m.onlineWins, c.onlineWins ?? 0);
}

/* ---------- daily challenge ---------- */
function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export interface DailyInfo { date: string; seed: number; board: BoardId; rivals: { name: string; personality: Personality }[]; rounds: number; cash: number }
const RIVALS: { name: string; personality: Personality }[] = [
  { name: 'Ravi', personality: 'builder' }, { name: 'Mei', personality: 'conservative' }, { name: 'Arjun', personality: 'aggressive' },
  { name: 'Zara', personality: 'trader' }, { name: 'Kofi', personality: 'balanced' }, { name: 'Lena', personality: 'builder' },
];
export function dailyInfo(date = dayKey()): DailyInfo {
  const seed = hash(`tycoon-daily:${date}`);
  const start = seed % RIVALS.length;
  return {
    date, seed,
    board: seed % 2 ? 'india' : 'classic',
    rivals: [0, 1, 2].map(k => RIVALS[(start + k) % RIVALS.length]),
    rounds: 20 + (seed % 3) * 5,
    cash: [1500, 1500, 2000][seed % 3],
  };
}
export function dailyConfig(d: DailyInfo, skin: SkinId): GameConfig {
  const colors = ['#E63946', '#3A86FF', '#2EC4B6', '#FFB703'];
  const tokens = ['car', 'ship', 'cat', 'rocket'] as const;
  return {
    mode: 'daily', board: d.board, seed: d.seed, daily: d.date,
    rules: { maxRounds: d.rounds, startingCash: d.cash, auctions: true, freeParkingPot: false, fullSetDoubleRent: true, evenBuild: true },
    players: [
      { name: 'You', token: tokens[0], color: colors[0], isAI: false, skin },
      ...d.rivals.map((r, i) => ({ name: r.name, token: tokens[i + 1], color: colors[i + 1], isAI: true, personality: r.personality })),
    ],
  };
}
export function recordDaily(m: Meta, date: string, r: DailyResult) {
  const old = m.daily[date];
  if (r.won && !old?.won) m.dailyWins++;
  if (!old || r.worth > old.worth || (r.won && !old.won)) m.daily[date] = { ...r, won: r.won || !!old?.won };
  const keys = Object.keys(m.daily).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete m.daily[k];
  saveMeta(m);
}
