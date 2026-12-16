/* Online rooms: a 5-character code, the host's device runs the rules engine (host-authoritative),
   guests send actions and receive state snapshots with the events to animate.

   tycoonTable/rooms/<CODE>/
     meta     { host, status: lobby|playing|over, created, board, ai }   written by the host
     seats/<uid> { name, token, skin, at, online }                       each player writes their own
     state    { json, events, v }                                        host only
     actions/<push> { by, a, at }                                        seated players add, host consumes
     emotes/<push>  { by, e, at }                                        seated players add
     chat/<push>    { by, t, at }                                        seated players add (text, ≤ 120)  */
import type { GameConfig, PlayerConfig } from '../engine/GameEngine';
import type { Action, GameEvent, GameState, SkinId, TokenId } from '../engine/types';
import type { BoardId } from '../engine/data/boards';
import type { Transport } from './transport';

export interface Seat { name: string; token: TokenId; skin?: SkinId; at: number; online?: boolean }
export interface RoomMeta { host: string; status: 'lobby' | 'playing' | 'over'; created: number; board: BoardId; rules: string; ai: string }
export const EMOTES = ['👋', '👍', '😂', '😮', '😬', '😡', '🎉', '🤝', '💸', '🏠', '🔥', '🙏'];
export const MAX_SEATS = 6;
export const CHAT_MAX = 120;
/** Chat text: single line, no control characters, ≤ CHAT_MAX. Empty string means nothing to send. */
export const cleanChat = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
export interface ChatMsg { by: string; t: string; at: number }
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
const COLORS = ['#E63946', '#3A86FF', '#2EC4B6', '#FFB703', '#9B5DE5', '#FB5607'];

/** What the host sends: a trimmed state (long histories are cut) plus the events of the last action. */
export function packState(s: GameState, evs: GameEvent[]) {
  const t = { ...s, transactions: s.transactions.slice(-150), log: s.log.slice(-80) };
  return { json: JSON.stringify(t), events: JSON.stringify(evs), v: s.version };
}

export class Room {
  private offs: (() => void)[] = [];
  seats: Record<string, Seat> = {};
  meta: RoomMeta | null = null;
  readonly joinedAt = Date.now();
  constructor(public t: Transport, public code: string) {}
  get uid() { return this.t.uid; }
  get isHost() { return this.meta?.host === this.uid; }
  private p(sub = '') { return `rooms/${this.code}${sub ? `/${sub}` : ''}`; }

  static async create(t: Transport, me: Omit<Seat, 'at'>, board: BoardId, rules: object, ai: PlayerConfig[]): Promise<Room> {
    for (let k = 0; k < 6; k++) {
      let code = '';
      for (let i = 0; i < 5; i++) code = code + CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (await t.get(`rooms/${code}/meta`)) continue;
      const r = new Room(t, code);
      r.meta = { host: t.uid, status: 'lobby', created: Date.now(), board, rules: JSON.stringify(rules), ai: JSON.stringify(ai) };
      await t.set(r.p('meta'), r.meta);
      await r.sit(me);
      return r;
    }
    throw new Error('Could not find a free room code. Try again.');
  }

  static async join(t: Transport, rawCode: string, me: Omit<Seat, 'at'>): Promise<Room> {
    const code = normCode(rawCode);
    if (code.length !== 5) throw new Error('Room codes have 5 letters and numbers.');
    const r = new Room(t, code);
    const meta = await t.get(r.p('meta')) as RoomMeta | null;
    if (!meta) throw new Error(`No room called ${code}. Check the code with the host.`);
    if (meta.status !== 'lobby' && !(await t.get(r.p(`seats/${t.uid}`)))) throw new Error('That game has already started.');
    const seats = (await t.get(r.p('seats')) ?? {}) as Record<string, Seat>;
    const ai = JSON.parse(meta.ai || '[]') as unknown[];
    if (!seats[t.uid] && Object.keys(seats).length + ai.length >= MAX_SEATS) throw new Error('That room is full.');
    r.meta = meta;
    const taken = new Set(Object.entries(seats).filter(([u]) => u !== t.uid).map(([, s]) => s.token));
    const token = taken.has(me.token) ? (['car', 'ship', 'cat', 'dog', 'rocket', 'crown', 'plane', 'robot'] as TokenId[]).find(x => !taken.has(x))! : me.token;
    await r.sit({ ...me, token });
    return r;
  }

  private async sit(me: Omit<Seat, 'at'>) {
    const seat: Seat = { name: me.name.slice(0, 14) || 'Player', token: me.token, at: Date.now(), online: true, ...(me.skin ? { skin: me.skin } : {}) };
    await this.t.set(this.p(`seats/${this.uid}`), seat);
    this.t.onDisconnectSet(this.p(`seats/${this.uid}/online`), false);
  }

  watch(onChange: () => void) {
    this.offs.push(this.t.onValue(this.p('meta'), v => { this.meta = v as RoomMeta | null; onChange(); }));
    this.offs.push(this.t.onValue(this.p('seats'), v => { this.seats = (v ?? {}) as Record<string, Seat>; onChange(); }));
  }

  /** Seat order: host first, then by join time. */
  orderedSeats(): [string, Seat][] {
    return Object.entries(this.seats).sort(([a, x], [b, y]) => Number(b === this.meta?.host) - Number(a === this.meta?.host) || x.at - y.at);
  }

  /** Host: the game config from the seats plus the host's AI players. */
  gameConfig(): GameConfig {
    const m = this.meta!;
    const humans: PlayerConfig[] = this.orderedSeats().map(([uid, s]) => ({ name: s.name, token: s.token, color: '', isAI: false, uid, skin: s.skin }));
    const used = new Set(humans.map(h => h.token));
    const ai = (JSON.parse(m.ai || '[]') as PlayerConfig[]).slice(0, MAX_SEATS - humans.length).map(p => {
      const token = used.has(p.token) ? (['car', 'ship', 'cat', 'dog', 'rocket', 'crown', 'plane', 'robot'] as TokenId[]).find(x => !used.has(x))! : p.token;
      used.add(token);
      return { ...p, token, isAI: true };
    });
    const players = [...humans, ...ai].map((p, i) => ({ ...p, color: COLORS[i] }));
    return { mode: 'online', board: m.board, rules: JSON.parse(m.rules || '{}'), players };
  }

  async start(state: GameState) {
    await this.publish(state, []);
    await this.t.set(this.p('meta/status'), 'playing');
    this.t.onDisconnectSet(this.p('meta/status'), 'over');
  }
  publish(state: GameState, evs: GameEvent[]) { return this.t.set(this.p('state'), packState(state, evs)); }
  onState(cb: (s: GameState, evs: GameEvent[], v: number) => void) {
    this.offs.push(this.t.onValue(this.p('state'), v => {
      const x = v as { json: string; events: string; v: number } | null;
      if (x) try { cb(JSON.parse(x.json), JSON.parse(x.events || '[]'), x.v); } catch { /* ignore a bad frame */ }
    }));
  }
  send(a: Action) { return this.t.push(this.p('actions'), { by: this.uid, a: JSON.stringify(a), at: Date.now() }); }
  /** Host: receive guests' actions (each is removed once handled). */
  onAction(cb: (by: string, a: Action) => void) {
    this.offs.push(this.t.onChildAdded(this.p('actions'), (k, v) => {
      const x = v as { by: string; a: string } | null;
      void this.t.remove(this.p(`actions/${k}`));
      if (x) try { cb(x.by, JSON.parse(x.a)); } catch { /* ignore */ }
    }));
  }
  emote(e: string) { if (EMOTES.includes(e)) void this.t.push(this.p('emotes'), { by: this.uid, e, at: Date.now() }); }
  onEmote(cb: (by: string, e: string) => void) {
    this.offs.push(this.t.onChildAdded(this.p('emotes'), (k, v) => {
      const x = v as { by: string; e: string; at: number } | null;
      if (!x || x.at < this.joinedAt - 2000) { if (this.isHost) void this.t.remove(this.p(`emotes/${k}`)); return; }
      cb(x.by, x.e);
      if (this.isHost) setTimeout(() => void this.t.remove(this.p(`emotes/${k}`)), 15000);
    }));
  }
  chat(text: string) {
    const t = cleanChat(text);
    if (t) void this.t.push(this.p('chat'), { by: this.uid, t, at: Date.now() });
    return t;
  }
  /** Room chat. Messages from before you joined are skipped; the host trims old ones (keeps the last 60). */
  onChat(cb: (m: ChatMsg) => void) {
    const keys: string[] = [];
    this.offs.push(this.t.onChildAdded(this.p('chat'), (k, v) => {
      const x = v as ChatMsg | null;
      if (this.isHost) { keys.push(k); while (keys.length > 60) void this.t.remove(this.p(`chat/${keys.shift()}`)); }
      if (!x || typeof x.t !== 'string' || x.at < this.joinedAt - 2000) return;
      cb({ by: x.by, t: cleanChat(x.t), at: x.at });
    }));
  }
  async finish() { if (this.isHost) await this.t.set(this.p('meta/status'), 'over').catch(() => {}); }
  async leave() {
    this.offs.splice(0).forEach(u => u());
    try {
      if (this.isHost) await this.t.remove(this.p());
      else if (this.meta?.status === 'lobby') await this.t.remove(this.p(`seats/${this.uid}`));
      else await this.t.set(this.p(`seats/${this.uid}/online`), false);
    } catch { /* already gone */ }
  }
}
