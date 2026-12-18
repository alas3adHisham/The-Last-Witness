// Save storage: versioned IndexedDB with three slots plus a separate chapter-replay slot.
// Completely separate from Cursed Maze: own database name, own localStorage prefix, own cache names.
// Falls back to localStorage if IndexedDB is unavailable (private mode on some browsers).
import { type SaveFile, type SlotId, type SlotSummary, SLOT_IDS, REPLAY_SLOT, migrate, summarize, SCHEMA, needsMigration } from './format';

export const DB_NAME = 'the-last-witness';
export const DB_VERSION = 1;
const STORE = 'saves';
export const LS_PREFIX = 'the-last-witness.v1.';
export const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';

declare const __BUILD__: string;

/** Storage backend; swappable for tests. */
export interface Backend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export function memoryBackend(): Backend & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    async get(k) { return data.has(k) ? structuredClone(data.get(k)) : undefined; },
    async put(k, v) { data.set(k, structuredClone(v)); },
    async del(k) { data.delete(k); },
  };
}

function idbBackend(): Promise<Backend> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Future DB_VERSION bumps add stores here without touching existing data.
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
      const wrap = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      resolve({
        get: (k) => wrap(tx('readonly').get(k)),
        put: async (k, v) => { await wrap(tx('readwrite').put(v, k)); },
        del: async (k) => { await wrap(tx('readwrite').delete(k)); },
      });
    };
  });
}

function lsBackend(): Backend {
  return {
    async get(k) { const raw = localStorage.getItem(LS_PREFIX + k); return raw ? JSON.parse(raw) : undefined; },
    async put(k, v) { localStorage.setItem(LS_PREFIX + k, JSON.stringify(v)); },
    async del(k) { localStorage.removeItem(LS_PREFIX + k); },
  };
}

let persistAsked = false;
/** Ask the browser to keep our storage permanently (same approach as Cursed Maze), once. */
export function requestPersistentStorage() {
  if (persistAsked) return;
  persistAsked = true;
  try { navigator.storage?.persisted?.().then((p) => (p ? true : navigator.storage.persist())).catch(() => {}); } catch { /* unsupported */ }
}
export async function storageIsPersistent() { try { return !!(await navigator.storage?.persisted?.()); } catch { return false; } }

export class SaveStore {
  backend: Backend;
  kind: string;
  /** serialize writes so a quick succession of autosaves lands in order */
  private chain: Promise<void> = Promise.resolve();
  constructor(backend: Backend, kind = 'memory') { this.backend = backend; this.kind = kind; }

  static async open(): Promise<SaveStore> {
    try { return new SaveStore(await idbBackend(), 'indexeddb'); }
    catch { try { localStorage.setItem(LS_PREFIX + 'probe', '1'); return new SaveStore(lsBackend(), 'localstorage'); } catch { return new SaveStore(memoryBackend(), 'memory'); } }
  }

  async load(slot: SlotId): Promise<SaveFile | null> {
    const raw = await this.backend.get(slot);
    if (!raw) return null;
    // keep an untouched copy of any save written by an older build before upgrading it (once per schema)
    if (needsMigration(raw)) {
      const v = (raw as { schema?: number }).schema ?? 0;
      const key = `${slot}.backup.schema${v}`;
      try { if (!(await this.backend.get(key))) await this.backend.put(key, raw); } catch (e) { console.warn('backup failed', e); }
    }
    try { return migrate(raw); } catch (e) { console.warn('save unreadable', slot, e); return null; }
  }

  write(file: Omit<SaveFile, 'schema' | 'build' | 'savedAt'> & Partial<SaveFile>): Promise<void> {
    const out: SaveFile = { ...file, schema: SCHEMA, build: BUILD, savedAt: Date.now() } as SaveFile;
    const data = JSON.parse(JSON.stringify(out)); // drop anything non-serializable
    this.chain = this.chain.then(() => this.backend.put(file.slot, data)).catch((e) => console.warn('save failed', e));
    if (typeof navigator !== 'undefined') requestPersistentStorage();
    return this.chain;
  }

  async remove(slot: SlotId) { await this.backend.del(slot); }
  /** the untouched pre-migration copy, if one was made */
  async backup(slot: SlotId, schema: number) { return this.backend.get(`${slot}.backup.schema${schema}`); }

  async summaries(): Promise<(SlotSummary | null)[]> {
    return Promise.all(SLOT_IDS.map(async (s) => { const f = await this.load(s); return f ? summarize(f) : null; }));
  }

  async getMeta(): Promise<Record<string, unknown>> { return ((await this.backend.get('meta')) as Record<string, unknown>) || {}; }
  async setMeta(m: Record<string, unknown>) { await this.backend.put('meta', m); }
  flush() { return this.chain; }
}

export { REPLAY_SLOT, SLOT_IDS };
