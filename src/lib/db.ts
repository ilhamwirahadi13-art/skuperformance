import { supabase } from '@/integrations/supabase/client';

/**
 * Mode penyimpanan: 'cloud' = data bersama, 'local' = data hanya di perangkat ini (IndexedDB).
 * Default selalu lokal agar data tiap pengguna langsung terpisah; data bersama hanya jika dipilih.
 */
export type StorageMode = 'cloud' | 'local';
const MODE_KEY = 'provio-storage-mode';
const OWNER_KEY = 'provio-owner';
/** Tautan pemilik: buka aplikasi dengan ?akses=<kode> sekali; hanya perangkat itu yang melihat data bersama. */
const OWNER_CODE = 'provio-pemilik-7k2q';
export function isOwner() {
  try { return localStorage.getItem(OWNER_KEY) === '1'; } catch { return false; }
}

export function getStorageMode(): StorageMode {
  if (typeof window === 'undefined') return 'cloud';
  try {
    if (new URLSearchParams(window.location.search).get('akses') === OWNER_CODE) localStorage.setItem(OWNER_KEY, '1');
    return isOwner() && localStorage.getItem(MODE_KEY) !== 'local' ? 'cloud' : 'local';
  } catch { return 'cloud'; }
}

/** Ganti mode: cache perangkat dibersihkan agar data kedua mode tidak tercampur; data di database tidak disentuh. */
export function setStorageMode(mode: StorageMode) {
  if (mode === 'cloud' && !isOwner()) return;
  const keep = new Set([MODE_KEY, OWNER_KEY]);
  for (const k of Object.keys(localStorage)) if (!keep.has(k) && !k.startsWith('sb-')) localStorage.removeItem(k);
  localStorage.setItem(MODE_KEY, mode);
  window.location.reload();
}

// ---------- penyimpanan lokal (IndexedDB) ----------
type Row = Record<string, unknown>;
const DB_NAME = 'provio-scope-local';
let dbPromise: Promise<IDBDatabase> | null = null;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('tables');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function readTable(table: string): Promise<Row[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('tables').objectStore('tables').get(table);
    req.onsuccess = () => resolve((req.result as Row[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}
async function writeTable(table: string, rows: Row[]) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('tables', 'readwrite');
    tx.objectStore('tables').put(rows, table);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

type Filter = (r: Row) => boolean;
const cmp = (a: unknown, b: unknown) => (a === b ? 0 : a == null ? -1 : b == null ? 1 : (a as number) < (b as number) ? -1 : 1);

/** Subset query builder yang dipakai modul sinkronisasi, berperilaku seperti klien database. */
class LocalQuery implements PromiseLike<{ data: any; error: any }> {
  private op: 'select' | 'delete' | 'insert' | 'upsert' = 'select';
  private cols: string[] | null = null;
  private filters: Filter[] = [];
  private orderCol: string | null = null;
  private from = 0; private to = Infinity;
  private single = false;
  private payload: Row[] = [];
  private conflict = 'id';
  constructor(private table: string) {}
  select(cols = '*') { this.cols = cols === '*' ? null : cols.split(',').map(s => s.trim()); return this; }
  order(col: string) { this.orderCol = col; return this; }
  range(a: number, b: number) { this.from = a; this.to = b; return this; }
  eq(c: string, v: unknown) { this.filters.push(r => r[c] === v); return this; }
  neq(c: string, v: unknown) { this.filters.push(r => r[c] !== v); return this; }
  gte(c: string, v: number) { this.filters.push(r => (r[c] as number) >= v); return this; }
  in(c: string, vs: unknown[]) { const s = new Set(vs); this.filters.push(r => s.has(r[c])); return this; }
  maybeSingle() { this.single = true; return this; }
  delete() { this.op = 'delete'; return this; }
  insert(rows: Row | Row[]) { this.op = 'insert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows: Row | Row[], opts?: { onConflict?: string }) { this.op = 'upsert'; this.payload = Array.isArray(rows) ? rows : [rows]; this.conflict = opts?.onConflict ?? 'id'; return this; }

  private async run() {
    const rows = await readTable(this.table);
    const match = (r: Row) => this.filters.every(f => f(r));
    if (this.op === 'delete') { await writeTable(this.table, rows.filter(r => !match(r))); return null; }
    if (this.op === 'insert') {
      let next = rows.reduce((m, r) => Math.max(m, Number(r['id']) || 0), 0);
      await writeTable(this.table, [...rows, ...this.payload.map(r => ({ ...r, id: r['id'] ?? ++next }))]);
      return null;
    }
    if (this.op === 'upsert') {
      const map = new Map(rows.map(r => [r[this.conflict], r]));
      for (const r of this.payload) map.set(r[this.conflict], { ...map.get(r[this.conflict]), ...r });
      await writeTable(this.table, [...map.values()]);
      return null;
    }
    let out = rows.filter(match);
    if (this.orderCol) { const c = this.orderCol; out = [...out].sort((a, b) => cmp(a[c], b[c])); }
    out = out.slice(this.from, this.to + 1);
    if (this.cols) out = out.map(r => Object.fromEntries(this.cols!.map(c => [c, r[c] ?? null])));
    return this.single ? out[0] ?? null : out;
  }
  then<A = { data: any; error: any }, B = never>(ok?: ((v: { data: any; error: any }) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(data => ({ data, error: null }), error => ({ data: null, error })).then(ok, fail);
  }
}

/** Gunakan `db.from(...)` di semua modul sinkronisasi; otomatis memilih database bersama atau penyimpanan lokal. */
export const db = {
  from: ((table: string) => (getStorageMode() === 'local' ? new LocalQuery(table) : (supabase.from as any)(table))) as typeof supabase.from,
};
