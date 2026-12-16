/* Firebase Realtime Database transport for online rooms. Loaded only when a player opens Online play,
   so the Firebase SDK is its own chunk and offline / local games never download it.
   Project gopinath-apps (shared): this game only reads and writes under /tycoonTable,
   guarded by the rules block in firebase/tycoon-table.rules.json. */
import { OnlineUnavailable, type Transport } from './transport';

// Public web config (not a secret). VITE_FIREBASE_CONFIG (JSON) overrides it at build time.
const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyAAfa2HyBS5G2Jduael4xCK-Dx2QNncWms',
  authDomain: 'gopinath-apps.firebaseapp.com',
  databaseURL: 'https://gopinath-apps-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'gopinath-apps',
  appId: '1:649205795156:web:4c862128a89af5e98ae0c1',
};
function config() {
  const env = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined;
  if (env) try { return JSON.parse(env); } catch { /* fall back */ }
  return DEFAULT_CONFIG;
}

export const ROOT = 'tycoonTable';

function classify(err: unknown): OnlineUnavailable {
  const msg = String((err as { code?: string; message?: string })?.code ?? (err as Error)?.message ?? err);
  if (/permission|PERMISSION_DENIED/i.test(msg)) return new OnlineUnavailable('rules', msg);
  if (/admin-restricted|operation-not-allowed|auth\//i.test(msg)) return new OnlineUnavailable('auth', msg);
  if (/network|offline|unavailable/i.test(msg) || !navigator.onLine) return new OnlineUnavailable('offline', msg);
  return new OnlineUnavailable('rules', msg);
}

let cached: Promise<Transport> | null = null;
/** Sign in anonymously and return a transport. Throws OnlineUnavailable when online play can't work yet. */
export function connect(): Promise<Transport> {
  if (!navigator.onLine) return Promise.reject(new OnlineUnavailable('offline'));
  cached ??= open().catch(e => { cached = null; throw e instanceof OnlineUnavailable ? e : classify(e); });
  return cached;
}

async function open(): Promise<Transport> {
  const [{ initializeApp, getApps }, auth, db] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/database')]);
  const app = getApps().find(a => a.name === 'tycoon') ?? initializeApp(config(), 'tycoon');
  const a = auth.getAuth(app);
  const cred = a.currentUser ?? (await auth.signInAnonymously(a)).user;
  const d = db.getDatabase(app);
  const r = (p: string) => db.ref(d, `${ROOT}/${p}`);
  // Probe once: with the rules block missing this is PERMISSION_DENIED.
  await db.get(r('probe')).catch(e => { throw classify(e); });
  const unsubs: (() => void)[] = [];
  return {
    uid: cred.uid,
    get: async p => (await db.get(r(p))).val(),
    set: async (p, v) => { await db.set(r(p), v); },
    push: async (p, v) => (await db.push(r(p), v)).key!,
    remove: async p => { await db.remove(r(p)); },
    onValue: (p, cb) => { const u = db.onValue(r(p), s => cb(s.val()), () => cb(null)); unsubs.push(u); return u; },
    onChildAdded: (p, cb) => { const u = db.onChildAdded(r(p), s => cb(s.key!, s.val())); unsubs.push(u); return u; },
    top: async (p, child, n) => {
      const snap = await db.get(db.query(r(p), db.orderByChild(child), db.limitToLast(n)));
      const out: [string, unknown][] = [];
      snap.forEach(c => { out.push([c.key!, c.val()]); });
      return out.reverse();
    },
    onDisconnectSet: (p, v) => { void db.onDisconnect(r(p)).set(v); },
    close: () => { unsubs.splice(0).forEach(u => u()); },
  };
}
