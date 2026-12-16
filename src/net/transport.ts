/** The few realtime-database calls online rooms need. Firebase RTDB in the app, an in-memory copy in tests. */
export interface Transport {
  uid: string;
  get(path: string): Promise<unknown>;
  set(path: string, v: unknown): Promise<void>;
  push(path: string, v: unknown): Promise<string>;
  remove(path: string): Promise<void>;
  onValue(path: string, cb: (v: unknown) => void): () => void;
  onChildAdded(path: string, cb: (key: string, v: unknown) => void): () => void;
  /** The `n` children of `path` with the highest numeric `child` value, highest first. */
  top(path: string, child: string, n: number): Promise<[string, unknown][]>;
  /** Value the server writes if this client disconnects (presence). */
  onDisconnectSet(path: string, v: unknown): void;
  close(): void;
}

/** Shown when the backend refuses us (rules not deployed yet, anonymous sign-in off, offline). */
export class OnlineUnavailable extends Error {
  constructor(public reason: 'rules' | 'auth' | 'offline' | 'config', detail?: string) {
    super(reason === 'offline' ? 'You are offline. Online rooms need an internet connection.'
      : reason === 'config' ? 'Online play is not configured in this build.'
      : 'Online play isn’t switched on yet. Local and AI games work as usual.');
    if (detail) this.stack = detail;
  }
}

/* ───────────── in-memory transport (tests, and two seats in one tab) ───────────── */
type Listener = { path: string; cb: (v: unknown) => void } | { path: string; child: (k: string, v: unknown) => void; seen: Set<string> };

export class MemoryHub {
  data: Record<string, unknown> = {};
  private listeners = new Set<Listener>();
  private n = 0;
  read(path: string): unknown {
    let cur: unknown = this.data;
    for (const k of path.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = (cur as Record<string, unknown>)[k]; }
    return cur === undefined ? null : structuredClone(cur);
  }
  write(path: string, v: unknown) {
    const keys = path.split('/').filter(Boolean);
    let cur = this.data as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {}) as Record<string, unknown>;
    const last = keys[keys.length - 1];
    if (v === null || v === undefined) delete cur[last]; else cur[last] = structuredClone(v);
    queueMicrotask(() => this.notify());
  }
  nextKey() { return `k${String(++this.n).padStart(8, '0')}`; }
  listen(l: Listener) { this.listeners.add(l); queueMicrotask(() => this.notify()); return () => this.listeners.delete(l); }
  private notify() {
    for (const l of this.listeners) {
      const v = this.read(l.path);
      if ('cb' in l) l.cb(v);
      else for (const [k, x] of Object.entries((v ?? {}) as Record<string, unknown>)) if (!l.seen.has(k)) { l.seen.add(k); l.child(k, x); }
    }
  }
  transport(uid: string): Transport {
    const unsubs: (() => void)[] = [];
    return {
      uid,
      get: async p => this.read(p),
      set: async (p, v) => this.write(p, v),
      push: async (p, v) => { const k = this.nextKey(); this.write(`${p}/${k}`, v); return k; },
      remove: async p => this.write(p, null),
      onValue: (p, cb) => { let last = ''; const u = this.listen({ path: p, cb: v => { const j = JSON.stringify(v); if (j !== last) { last = j; cb(v); } } }); unsubs.push(u); return u; },
      onChildAdded: (p, child) => { const u = this.listen({ path: p, child, seen: new Set() }); unsubs.push(u); return u; },
      top: async (p, child, n) => Object.entries((this.read(p) ?? {}) as Record<string, Record<string, unknown>>)
        .sort(([, a], [, b]) => Number(b?.[child] ?? 0) - Number(a?.[child] ?? 0)).slice(0, n),
      onDisconnectSet: () => {},
      close: () => unsubs.forEach(u => u()),
    };
  }
}
