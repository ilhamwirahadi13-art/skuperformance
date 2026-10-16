import { supabase } from '@/integrations/supabase/client';
import { locationKey, type WarehouseRow } from '@/lib/warehouse';

const key = locationKey;

/** Fetch the full shared dataset from the database (handles >1000 rows via paging). */
export async function fetchSharedRows(): Promise<WarehouseRow[]> {
  const out: WarehouseRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('warehouse_rows').select('sku,name,brand,location_type,zone,side,rack,shelving,qty').order('id').range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data.map(r => ({ ...r, location_type: r.location_type === 'S' ? 'S' as const : 'D' as const, qty: Number(r.qty) })));
    if (data.length < 1000) break;
  }
  return out;
}

/** Merge incoming rows into the shared dataset: same SKU+location accumulates qty, nothing is removed. */
export async function mergeIntoShared(incoming: WarehouseRow[]) {
  const existing = await fetchSharedRows();
  const map = new Map(existing.map(r => [key(r), { ...r }]));
  let accumulated = 0, added = 0;
  for (const row of incoming) {
    const found = map.get(key(row));
    if (found) { found.qty += row.qty; accumulated++; }
    else { map.set(key(row), { ...row }); added++; }
  }
  const rows = [...map.values()];
  // Replace the whole dataset atomically enough for this use case: delete + bulk insert.
  const { error: delError } = await supabase.from('warehouse_rows').delete().gte('id', 0);
  if (delError) throw delError;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('warehouse_rows').insert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  return { rows, accumulated, added };
}

/** Delete every row from the shared dataset. */
export async function clearShared() {
  const { error } = await supabase.from('warehouse_rows').delete().gte('id', 0);
  if (error) throw error;
}

/** Reset the shared dataset back to the bundled initial rows. */
export async function resetShared(initial: WarehouseRow[]) {
  const { error: delError } = await supabase.from('warehouse_rows').delete().gte('id', 0);
  if (delError) throw delError;
  for (let i = 0; i < initial.length; i += 500) {
    const { error } = await supabase.from('warehouse_rows').insert(initial.slice(i, i + 500));
    if (error) throw error;
  }
  return initial;
}
