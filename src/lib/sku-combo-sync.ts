import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { db as supabase } from '@/lib/db';
import type { ComboDataset } from '@/lib/sku-combo';
import { getStorageMode } from '@/lib/db';

const CACHE_KEY = 'sku-combo-dataset-gz';

/** Data awal = dataset bawaan dashboard kombinasi SKU; dimuat terpisah agar halaman lain tidak ikut berat. */
export async function defaultComboDataset(): Promise<ComboDataset> {
  // Mode lokal mulai kosong: tidak memakai contoh data bawaan.
  if (getStorageMode() === 'local') return { brands: [], kpi: [], dist: [], combos: [], curve: [], sku: [], coverage: [], pairs: [], pareto_sku: [] };
  const mod = await import('@/data/sku-combo-default.json');
  return (mod.default ?? mod) as unknown as ComboDataset;
}

const isDataset = (value: unknown): value is ComboDataset => !!value && typeof value === 'object' && Array.isArray((value as ComboDataset).kpi) && Array.isArray((value as ComboDataset).brands);

function toBase64(bytes: Uint8Array) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
function fromBase64(text: string) {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Hasil olahan disimpan terkompresi (gzip+base64): export order besar bisa ~20 MB sebagai JSON. */
export const packDataset = (dataset: ComboDataset) => toBase64(gzipSync(strToU8(JSON.stringify(dataset)), { level: 6 }));
export const unpackDataset = (packed: string): unknown => JSON.parse(strFromU8(gunzipSync(fromBase64(packed))));

function readCache(): ComboDataset | null {
  try { const packed = localStorage.getItem(CACHE_KEY); const value = packed ? unpackDataset(packed) : null; return isDataset(value) ? value : null; } catch { return null; }
}
function writeCache(packed: string) {
  try { localStorage.setItem(CACHE_KEY, packed); } catch { /* cache penuh */ }
}

/** Dataset kombinasi SKU bersama (satu baris); cache perangkat hanya cadangan, lalu data bawaan. */
export async function fetchComboDataset(): Promise<ComboDataset> {
  try {
    const { data, error } = await supabase.from('sku_combo_dataset').select('data,data_gz').eq('id', 'default').maybeSingle();
    if (error) throw error;
    if (data?.data_gz) {
      const value = unpackDataset(data.data_gz);
      if (isDataset(value)) { writeCache(data.data_gz); return value; }
    }
    if (data && isDataset(data.data)) return data.data;
    return defaultComboDataset();
  } catch {
    return readCache() ?? defaultComboDataset();
  }
}

/** Upload mengganti seluruh dataset (data lama tidak digabung, sama seperti dashboard asal). */
export async function saveComboDataset(dataset: ComboDataset, fileName: string) {
  const packed = packDataset(dataset);
  const { error } = await supabase.from('sku_combo_dataset').upsert({ id: 'default', file_name: fileName, data: {}, data_gz: packed, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
  writeCache(packed);
}

/** Semua halaman tabel (Data API maksimal 1000 baris per permintaan). */
async function allSkuBrands(table: 'warehouse_layout_rows' | 'warehouse_rows' | 'sku_pack_sizes' | 'sku_koli_sizes') {
  const out: { sku: string; brand: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('sku,brand').order('sku').range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/**
 * Brand per barcode SKU untuk file order tanpa kolom BRAND_NAME: Layout Gudang dulu, lalu Pcs per Koli,
 * Ringkasan dan Ukuran Koli. Tabel yang gagal dibaca dilewati agar upload tetap jalan.
 */
export async function fetchBrandBySku(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const table of ['warehouse_layout_rows', 'sku_pack_sizes', 'warehouse_rows', 'sku_koli_sizes'] as const) {
    try {
      for (const { sku, brand } of await allSkuBrands(table)) {
        const b = (brand ?? '').trim();
        if (sku && b && b !== '-' && !map.has(sku.trim())) map.set(sku.trim(), b);
      }
    } catch { /* lewati sumber ini */ }
  }
  return map;
}
