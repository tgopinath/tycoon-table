// Online services: Google sign-in, public player profiles, presence, friends,
// game invites and online tables. Backed by the shared "gopinath-apps" Firebase
// project; firestore.tycoon.rules holds the security rules for these collections.
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, getAuth, getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User,
} from 'firebase/auth';
import {
  Timestamp, addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, increment, limit, onSnapshot, orderBy,
  query, serverTimestamp, setDoc, updateDoc, where, type Unsubscribe,
} from 'firebase/firestore';
import type { Rules, TokenId, Personality } from '../engine/types';

// Public web config for the shared project (security comes from Firestore rules).
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAAfa2HyBS5G2Jduael4xCK-Dx2QNncWms',
  authDomain: 'gopinath-apps.firebaseapp.com',
  projectId: 'gopinath-apps',
  storageBucket: 'gopinath-apps.firebasestorage.app',
  messagingSenderId: '649205795156',
  appId: '1:649205795156:web:4c862128a89af5e98ae0c1',
};

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const PLAYERS = 'tycoon_players', FRIENDS = 'tycoon_friends', INVITES = 'tycoon_invites', ROOMS = 'tycoon_rooms';
const ONLINE_MS = 3 * 60_000;

export interface PlayerProfile {
  uid: string; name: string; nameLower: string; photo: string; code: string;
  lastSeen: Timestamp | null; status: 'online' | 'in-game'; games: number; wins: number;
}
export interface Friendship {
  id: string; users: [string, string]; requester: string; status: 'pending' | 'accepted';
  names: Record<string, string>; photos: Record<string, string>;
}
export interface Invite {
  id: string; from: string; fromName: string; fromPhoto: string; to: string; toName: string;
  roomId: string; roomCode: string; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: Timestamp | null;
}
export interface Seat { uid: string; name: string; photo: string; token: TokenId; ready: boolean; joinedAt: number }
export interface BotSeat { id: string; name: string; token: TokenId; personality: Personality }
export interface Room {
  id: string; code: string; host: string; hostName: string; public: boolean;
  status: 'lobby' | 'playing' | 'over' | 'closed'; rules: Partial<Rules>; bots: BotSeat[];
  playerUids: string[]; uidToPlayer: Record<string, string>;
  state: string | null; events: string | null; version: number;
  lastError: { uid: string; message: string; at: number } | null;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
/** Stable, human-friendly friend code derived from the uid. */
export function friendCode(uid: string) {
  let h = 2166136261;
  for (const c of uid) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  let out = '';
  for (let i = 0; i < 6; i++) { out += CODE_CHARS[h % CODE_CHARS.length]; h = Math.floor(h / CODE_CHARS.length) ^ Math.imul(h, 31) >>> 0; }
  return out;
}
const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

export function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'auth/unauthorized-domain') return `Google sign-in isn't enabled for ${location.hostname} yet.`;
  if (code === 'auth/network-request-failed') return 'No internet connection. Connect and try again.';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') return 'Online play isn’t switched on for this app yet.';
  return `Something went wrong (${code || (err as Error)?.message || 'unknown'}). Try again.`;
}

type Listener = () => void;

export class Online {
  user: User | null = null;
  profile: PlayerProfile | null = null;
  friends: Friendship[] = [];
  invites: Invite[] = [];      // incoming, pending
  sentInvites: Invite[] = [];  // outgoing, pending
  ready = false;
  lastError: string | null = null;
  private listeners = new Set<Listener>();
  private unsubs: Unsubscribe[] = [];
  private presence: number | null = null;
  private status: 'online' | 'in-game' = 'online';
  onInvite: (inv: Invite) => void = () => {};
  onFriendRequest: (f: Friendship) => void = () => {};
  private seenInvites = new Set<string>();
  private seenRequests = new Set<string>();

  constructor() {
    getRedirectResult(auth).catch(err => { this.lastError = friendlyAuthError(err); this.emit(); });
    onAuthStateChanged(auth, u => this.onUser(u));
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const l of this.listeners) l(); }

  async signIn() {
    this.lastError = null;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, provider); }
    catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/popup-blocked') await signInWithRedirect(auth, provider);
      else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') { this.lastError = friendlyAuthError(err); this.emit(); throw err; }
    }
  }
  async signOut() { await this.setStatus('online').catch(() => {}); await signOut(auth); }

  private async onUser(u: User | null) {
    this.unsubs.forEach(f => f()); this.unsubs = [];
    if (this.presence) clearInterval(this.presence);
    this.user = u; this.profile = null; this.friends = []; this.invites = []; this.sentInvites = [];
    if (u) {
      try {
        await this.ensureProfile(u);
        this.presence = window.setInterval(() => this.touch(), 45_000);
        this.listenSocial(u.uid);
      } catch (err) { this.lastError = friendlyAuthError(err); console.warn('Tycoon online:', err); }
    }
    this.ready = true;
    this.emit();
  }

  private async ensureProfile(u: User) {
    const ref = doc(db, PLAYERS, u.uid);
    const snap = await getDoc(ref);
    const name = u.displayName || u.email?.split('@')[0] || 'Player';
    const base = { uid: u.uid, name, nameLower: name.toLowerCase(), photo: u.photoURL ?? '', code: friendCode(u.uid), lastSeen: serverTimestamp(), status: this.status };
    if (snap.exists()) await updateDoc(ref, base);
    else await setDoc(ref, { ...base, games: 0, wins: 0 });
    this.profile = { ...(snap.data() as PlayerProfile | undefined), ...base, lastSeen: Timestamp.now(), games: snap.data()?.games ?? 0, wins: snap.data()?.wins ?? 0 } as PlayerProfile;
  }
  private touch() { if (this.user) updateDoc(doc(db, PLAYERS, this.user.uid), { lastSeen: serverTimestamp(), status: this.status }).catch(() => {}); }
  async setStatus(s: 'online' | 'in-game') { this.status = s; if (this.user) await updateDoc(doc(db, PLAYERS, this.user.uid), { status: s, lastSeen: serverTimestamp() }); }
  async recordResult(won: boolean) {
    if (!this.user) return;
    await updateDoc(doc(db, PLAYERS, this.user.uid), { games: increment(1), wins: increment(won ? 1 : 0) }).catch(() => {});
  }

  private listenSocial(uid: string) {
    this.unsubs.push(onSnapshot(query(collection(db, FRIENDS), where('users', 'array-contains', uid)), snap => {
      this.friends = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Friendship);
      for (const f of this.friends) {
        if (f.status === 'pending' && f.requester !== uid && !this.seenRequests.has(f.id)) { this.seenRequests.add(f.id); this.onFriendRequest(f); }
      }
      this.emit();
    }, err => console.warn('friends', err)));
    this.unsubs.push(onSnapshot(query(collection(db, INVITES), where('to', '==', uid), where('status', '==', 'pending')), snap => {
      this.invites = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Invite);
      for (const inv of this.invites) if (!this.seenInvites.has(inv.id)) { this.seenInvites.add(inv.id); this.onInvite(inv); }
      this.emit();
    }, err => console.warn('invites', err)));
    this.unsubs.push(onSnapshot(query(collection(db, INVITES), where('from', '==', uid), where('status', '==', 'pending')), snap => {
      this.sentInvites = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Invite);
      this.emit();
    }, err => console.warn('sent invites', err)));
  }

  /* ───────────── players ───────────── */
  isOnline(p: PlayerProfile) { return !!p.lastSeen && Date.now() - p.lastSeen.toMillis() < ONLINE_MS; }
  async searchPlayers(text: string): Promise<PlayerProfile[]> {
    const q = text.trim();
    if (!q) return [];
    const byCode = /^[A-Z0-9]{6}$/i.test(q)
      ? (await getDocs(query(collection(db, PLAYERS), where('code', '==', q.toUpperCase()), limit(5)))).docs : [];
    const lower = q.toLowerCase();
    const byName = (await getDocs(query(collection(db, PLAYERS), where('nameLower', '>=', lower), where('nameLower', '<=', lower + ''), limit(20)))).docs;
    const seen = new Set<string>();
    return [...byCode, ...byName].map(d => d.data() as PlayerProfile)
      .filter(p => p.uid !== this.user?.uid && !seen.has(p.uid) && seen.add(p.uid));
  }
  async onlinePlayers(): Promise<PlayerProfile[]> {
    const since = Timestamp.fromMillis(Date.now() - ONLINE_MS);
    const docs = (await getDocs(query(collection(db, PLAYERS), where('lastSeen', '>=', since), orderBy('lastSeen', 'desc'), limit(30)))).docs;
    return docs.map(d => d.data() as PlayerProfile).filter(p => p.uid !== this.user?.uid);
  }
  async getPlayer(uid: string) { const s = await getDoc(doc(db, PLAYERS, uid)); return s.exists() ? s.data() as PlayerProfile : null; }

  /* ───────────── friends ───────────── */
  friendshipWith(uid: string) { return this.friends.find(f => f.users.includes(uid)) ?? null; }
  async requestFriend(p: { uid: string; name: string; photo: string }) {
    const me = this.need();
    const users = [me.uid, p.uid].sort() as [string, string];
    await setDoc(doc(db, FRIENDS, pairId(me.uid, p.uid)), {
      users, requester: me.uid, status: 'pending',
      names: { [me.uid]: this.profile?.name ?? 'Player', [p.uid]: p.name },
      photos: { [me.uid]: this.profile?.photo ?? '', [p.uid]: p.photo },
      createdAt: serverTimestamp(),
    });
  }
  acceptFriend(id: string) { return updateDoc(doc(db, FRIENDS, id), { status: 'accepted' }); }
  removeFriend(id: string) { return deleteDoc(doc(db, FRIENDS, id)); }
  otherOf(f: Friendship) { const me = this.user!.uid; const uid = f.users[0] === me ? f.users[1] : f.users[0]; return { uid, name: f.names?.[uid] ?? 'Player', photo: f.photos?.[uid] ?? '' }; }

  /* ───────────── invites ───────────── */
  async invite(to: { uid: string; name: string }, room: { id: string; code: string }) {
    const me = this.need();
    const dup = this.sentInvites.find(i => i.to === to.uid && i.roomId === room.id);
    if (dup) return dup.id;
    const ref = await addDoc(collection(db, INVITES), {
      from: me.uid, fromName: this.profile?.name ?? 'Player', fromPhoto: this.profile?.photo ?? '', to: to.uid, toName: to.name,
      roomId: room.id, roomCode: room.code, status: 'pending', createdAt: serverTimestamp(),
    });
    return ref.id;
  }
  respondInvite(id: string, accept: boolean) { return updateDoc(doc(db, INVITES, id), { status: accept ? 'accepted' : 'declined' }); }
  cancelInvite(id: string) { return updateDoc(doc(db, INVITES, id), { status: 'cancelled' }); }

  /* ───────────── rooms ───────────── */
  async createRoom(opts: { public: boolean; rules: Partial<Rules>; token: TokenId }): Promise<string> {
    const me = this.need();
    let code = randomCode();
    for (let i = 0; i < 4 && (await this.findRoomByCode(code)); i++) code = randomCode();
    const ref = await addDoc(collection(db, ROOMS), {
      code, host: me.uid, hostName: this.profile?.name ?? 'Player', public: opts.public, status: 'lobby', rules: opts.rules, bots: [],
      playerUids: [], uidToPlayer: {}, state: null, events: null, version: 0, lastError: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await this.takeSeat(ref.id, opts.token);
    return ref.id;
  }
  async findRoomByCode(code: string): Promise<Room | null> {
    const s = await getDocs(query(collection(db, ROOMS), where('code', '==', code.trim().toUpperCase()), limit(1)));
    return s.empty ? null : ({ id: s.docs[0].id, ...s.docs[0].data() } as Room);
  }
  async getRoom(id: string): Promise<Room | null> { const s = await getDoc(doc(db, ROOMS, id)); return s.exists() ? ({ id, ...s.data() } as Room) : null; }
  async takeSeat(roomId: string, token: TokenId) {
    const me = this.need();
    await setDoc(doc(db, ROOMS, roomId, 'seats', me.uid), {
      uid: me.uid, name: this.profile?.name ?? 'Player', photo: this.profile?.photo ?? '', token, ready: false, joinedAt: Date.now(),
    }, { merge: true });
  }
  updateSeat(roomId: string, patch: Partial<Seat>) { return updateDoc(doc(db, ROOMS, roomId, 'seats', this.need().uid), patch); }
  leaveSeat(roomId: string) { return deleteDoc(doc(db, ROOMS, roomId, 'seats', this.need().uid)); }
  updateRoom(roomId: string, patch: Partial<Omit<Room, 'id'>>) { return updateDoc(doc(db, ROOMS, roomId), { ...patch, updatedAt: serverTimestamp() }); }
  watchRoom(id: string, cb: (r: Room | null) => void) {
    return onSnapshot(doc(db, ROOMS, id), s => cb(s.exists() ? ({ id, ...s.data() } as Room) : null), () => cb(null));
  }
  watchSeats(id: string, cb: (s: Seat[]) => void) {
    return onSnapshot(collection(db, ROOMS, id, 'seats'), s => cb(s.docs.map(d => d.data() as Seat).sort((a, b) => a.joinedAt - b.joinedAt)));
  }
  async openTables(): Promise<Room[]> {
    const s = await getDocs(query(collection(db, ROOMS), where('public', '==', true), where('status', '==', 'lobby'), limit(20)));
    return s.docs.map(d => ({ id: d.id, ...d.data() }) as Room);
  }
  async myGames(): Promise<Room[]> {
    const s = await getDocs(query(collection(db, ROOMS), where('playerUids', 'array-contains', this.need().uid), limit(20)));
    return s.docs.map(d => ({ id: d.id, ...d.data() }) as Room).filter(r => r.status === 'playing');
  }

  /* ───────────── in-game sync ───────────── */
  sendAction(roomId: string, action: unknown) {
    return addDoc(collection(db, ROOMS, roomId, 'actions'), { uid: this.need().uid, action: JSON.stringify(action), at: serverTimestamp() });
  }
  watchActions(roomId: string, cb: (a: { id: string; uid: string; action: string }) => void) {
    return onSnapshot(collection(db, ROOMS, roomId, 'actions'), s => {
      for (const ch of s.docChanges()) if (ch.type === 'added') cb({ id: ch.doc.id, ...(ch.doc.data() as { uid: string; action: string }) });
    });
  }
  deleteAction(roomId: string, id: string) { return deleteDoc(doc(db, ROOMS, roomId, 'actions', id)); }

  private need(): User { if (!this.user) throw new Error('Sign in first'); return this.user; }
}

let instance: Online | null = null;
export const getOnline = () => (instance ??= new Online());
