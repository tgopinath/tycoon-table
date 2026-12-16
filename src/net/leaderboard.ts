/* Shared Daily Challenge leaderboard.
   Everyone plays the same seeded game each day, so net worth at the end is directly comparable.
   Opt-in only: nothing is posted until the player turns it on and picks a nickname.

   tycoonTable/leaderboard/daily/<YYYY-MM-DD>/<uid>
     { name, worth, won, place, rounds, board, at }   each player writes only their own row;
                                                       the rules only accept a better result than the stored one. */
import type { BoardId } from '../engine/data/boards';
import type { DailyResult } from '../meta';
import type { Transport } from './transport';

export interface LbRow { name: string; worth: number; won: boolean; place: number; rounds: number; board: BoardId; at: number }
export interface LbEntry extends LbRow { uid: string; rank: number; me: boolean }
export const LB_MAX_WORTH = 10_000_000;
export const LB_TOP = 25;

const NAME_KEY = 'tycoon-table:lb';
export interface LbPrefs { optIn: boolean; name: string }
export function loadLbPrefs(): LbPrefs {
  try { return { optIn: false, name: '', ...JSON.parse(localStorage.getItem(NAME_KEY) ?? '{}') }; } catch { return { optIn: false, name: '' }; }
}
export function saveLbPrefs(p: LbPrefs) { try { localStorage.setItem(NAME_KEY, JSON.stringify(p)); } catch { /* ignore */ } }

/** Nicknames: 2–14 letters, digits, spaces, - and _. No links, no e-mail addresses. */
export function cleanNick(raw: string): string | null {
  const n = raw.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 14);
  if (n.length < 2 || !/^[\p{L}\p{M}\p{N} _-]+$/u.test(n)) return null;
  return n;
}

const path = (date: string) => `leaderboard/daily/${date}`;

/** True when `next` beats `prev` (a win beats a loss, otherwise higher net worth). Matches the database rules. */
export function better(next: Pick<LbRow, 'won' | 'worth'>, prev: Pick<LbRow, 'won' | 'worth'> | null) {
  if (!prev) return true;
  if (next.won !== prev.won) return next.won;
  return next.worth > prev.worth;
}

/** Post today's result if it beats what is stored. Returns true when written. */
export async function submitDaily(t: Transport, date: string, name: string, board: BoardId, r: DailyResult): Promise<boolean> {
  const nick = cleanNick(name);
  if (!nick || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const row: LbRow = {
    name: nick, worth: Math.max(0, Math.min(LB_MAX_WORTH, Math.round(r.worth))), won: r.won && r.place === 1,
    place: Math.max(1, Math.min(6, r.place)), rounds: Math.max(1, Math.min(60, r.rounds)), board, at: Date.now(),
  };
  const prev = await t.get(`${path(date)}/${t.uid}`) as LbRow | null;
  if (!better(row, prev)) {
    if (prev && prev.name !== nick) await t.set(`${path(date)}/${t.uid}/name`, nick);
    return false;
  }
  await t.set(`${path(date)}/${t.uid}`, row);
  return true;
}

/** Top results for a day: winners first, then by net worth. */
export async function topDaily(t: Transport, date: string, n = LB_TOP): Promise<LbEntry[]> {
  const rows = await t.top(path(date), 'worth', 200);
  const list = rows.filter((x): x is [string, LbRow] => !!x[1] && typeof (x[1] as LbRow).worth === 'number')
    .sort(([, a], [, b]) => Number(b.won) - Number(a.won) || b.worth - a.worth || a.at - b.at)
    .slice(0, n)
    .map(([uid, r], i) => ({ ...r, uid, rank: i + 1, me: uid === t.uid }));
  if (!list.some(e => e.me)) {
    const mine = await t.get(`${path(date)}/${t.uid}`) as LbRow | null;
    if (mine) list.push({ ...mine, uid: t.uid, rank: 0, me: true });
  }
  return list;
}

/** Remove my row for a day (when the player opts out). */
export async function removeMine(t: Transport, date: string) { await t.remove(`${path(date)}/${t.uid}`); }
