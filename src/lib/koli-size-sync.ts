import { supabase } from '@/integrations/supabase/client';
import { mergeSizes, type KoliSize } from '@/lib/koli-sizes';

export const SIZE_CACHE_KEY = 'sku-koli-sizes';

export async function fetchKoliSizes(): Promise<KoliSize[]> {
  const out: KoliSize[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('sku_koli_sizes').select('sku,name,brand,length_cm,width_cm,height_cm').order('sku').range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data.map(r => ({ sku: r.sku, name: r.name, brand: r.brand, length_cm: Number(r.length_cm), width_cm: Number(r.width_cm), height_cm: Number(r.height_cm) })));
    if (data.length < 1000) break;
  }
  return out;
}

/** Upsert only the uploaded SKUs; never clears the table during an upload. */
export async function saveKoliSizes(incoming: KoliSize[]) {
  const existing = await fetchKoliSizes();
  for (let i = 0; i < incoming.length; i += 500) {
    const { error } = await supabase.from('sku_koli_sizes').upsert(incoming.slice(i, i + 500).map(row => ({ ...row, updated_at: new Date().toISOString() })), { onConflict: 'sku' });
    if (error) throw error;
  }
  return mergeSizes(existing, incoming);
}

export async function deleteKoliSize(sku: string) {
  const { error } = await supabase.from('sku_koli_sizes').delete().eq('sku', sku);
  if (error) throw error;
}

export async function clearKoliSizes() {
  const { error } = await supabase.from('sku_koli_sizes').delete().neq('sku', '');
  if (error) throw error;
}
