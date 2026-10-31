import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { ComboDataset } from '@/lib/sku-combo';

const CACHE_KEY = 'sku-combo-dataset';

/** Data awal = dataset bawaan dashboard kombinasi SKU; dimuat terpisah agar halaman lain tidak ikut berat. */
export async function defaultComboDataset(): Promise<ComboDataset> {
  const mod = await import('@/data/sku-combo-default.json');
  return (mod.default ?? mod) as unknown as ComboDataset;
}

const isDataset = (value: unknown): value is ComboDataset => !!value && typeof value === 'object' && Array.isArray((value as ComboDataset).kpi) && Array.isArray((value as ComboDataset).brands);

/** Dataset kombinasi SKU bersama (satu baris); cache perangkat hanya cadangan, lalu data bawaan. */
export async function fetchComboDataset(): Promise<ComboDataset> {
  try {
    const { data, error } = await supabase.from('sku_combo_dataset').select('data').eq('id', 'default').maybeSingle();
    if (error) throw error;
    if (data && isDataset(data.data)) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data.data)); } catch { /* cache penuh */ }
      return data.data;
    }
    return defaultComboDataset();
  } catch {
    try { const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null'); if (isDataset(cached)) return cached; } catch { /* abaikan */ }
    return defaultComboDataset();
  }
}

/** Upload mengganti seluruh dataset (data lama tidak digabung, sama seperti dashboard asal). */
export async function saveComboDataset(dataset: ComboDataset, fileName: string) {
  const { error } = await supabase.from('sku_combo_dataset').upsert({ id: 'default', file_name: fileName, data: dataset as unknown as Json, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(dataset)); } catch { /* cache penuh */ }
}
