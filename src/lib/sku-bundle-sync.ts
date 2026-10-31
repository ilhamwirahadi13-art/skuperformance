import { supabase } from '@/integrations/supabase/client';
import { mergeBundles, type BundleRow } from '@/lib/sku-bundles';

export const BUNDLE_CACHE_KEY = 'sku-bundles';

export async function fetchBundles(): Promise<BundleRow[]> {
  const out: BundleRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('sku_bundles').select('bundle_barcode,bom_barcode,sku_name').order('bundle_barcode').order('bom_barcode').range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/** Hanya bundle yang diupload yang ditulis ulang (hapus BOM lamanya, lalu simpan yang baru); tabel tidak pernah dikosongkan saat upload. */
export async function saveBundles(incoming: BundleRow[]) {
  const existing = await fetchBundles();
  const bundles = [...new Set(incoming.map(row => row.bundle_barcode))];
  for (let i = 0; i < bundles.length; i += 200) {
    const { error } = await supabase.from('sku_bundles').delete().in('bundle_barcode', bundles.slice(i, i + 200));
    if (error) throw error;
  }
  for (let i = 0; i < incoming.length; i += 500) {
    const { error } = await supabase.from('sku_bundles').upsert(incoming.slice(i, i + 500).map(row => ({ ...row, updated_at: new Date().toISOString() })), { onConflict: 'bundle_barcode,bom_barcode' });
    if (error) throw error;
  }
  return mergeBundles(existing, incoming);
}

export async function deleteBundleRow(row: BundleRow) {
  const { error } = await supabase.from('sku_bundles').delete().eq('bundle_barcode', row.bundle_barcode).eq('bom_barcode', row.bom_barcode);
  if (error) throw error;
}

export async function clearBundles() {
  const { error } = await supabase.from('sku_bundles').delete().neq('bundle_barcode', '');
  if (error) throw error;
}
