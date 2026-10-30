import { supabase } from '@/integrations/supabase/client';
import { mergePackSizes, type PackSize } from '@/lib/pack-sizes';

export const PACK_CACHE_KEY = 'sku-pack-sizes';

export async function fetchPackSizes(): Promise<PackSize[]> {
  const out: PackSize[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('sku_pack_sizes').select('sku,name,brand,pcs_per_koli').order('sku').range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data.map(r => ({ sku: r.sku, name: r.name, brand: r.brand, pcs_per_koli: Number(r.pcs_per_koli) })));
    if (data.length < 1000) break;
  }
  return out;
}

/** Upsert only the uploaded SKUs; never clears the table during an upload. */
export async function savePackSizes(incoming: PackSize[]) {
  const existing = await fetchPackSizes();
  for (let i = 0; i < incoming.length; i += 500) {
    const { error } = await supabase.from('sku_pack_sizes').upsert(incoming.slice(i, i + 500).map(row => ({ ...row, updated_at: new Date().toISOString() })), { onConflict: 'sku' });
    if (error) throw error;
  }
  return mergePackSizes(existing, incoming);
}

export async function deletePackSize(sku: string) {
  const { error } = await supabase.from('sku_pack_sizes').delete().eq('sku', sku);
  if (error) throw error;
}

export async function clearPackSizes() {
  const { error } = await supabase.from('sku_pack_sizes').delete().neq('sku', '');
  if (error) throw error;
}
