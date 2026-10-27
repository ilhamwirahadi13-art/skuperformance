import { supabase } from '@/integrations/supabase/client';
import { locationKey, type LocationType, type WarehouseRow } from '@/lib/warehouse';
import { inventoryConfig, type InventoryScope } from '@/lib/inventory-scope';

const key = locationKey;
type StoredRow = WarehouseRow & { id: number; location_type: LocationType };

/** Strip the database id so callers only ever see dataset fields. */
function plain(row: StoredRow): WarehouseRow {
  return {
    sku: row.sku, name: row.name, brand: row.brand, location_type: row.location_type,
    zone: row.zone, side: row.side, rack: row.rack, shelving: row.shelving, item_position: row.item_position ?? null, qty: row.qty,
  };
}

/** Fetch the whole shared dataset with its database ids (handles >1000 rows via paging). */
async function fetchStoredRows(scope: InventoryScope): Promise<StoredRow[]> {
  const out: StoredRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(inventoryConfig(scope).table)
      .select('id,sku,name,brand,location_type,zone,side,rack,shelving,item_position,qty')
      .order('id')
      .range(from, from + 999);
    if (error) throw error;
    if (!data?.length) break;
    out.push(...data.map(r => ({
      id: r.id, sku: r.sku, name: r.name, brand: r.brand, zone: r.zone, side: r.side,
      rack: r.rack, shelving: r.shelving, item_position: r.item_position, qty: Number(r.qty),
      location_type: r.location_type === 'Y' ? 'Y' as const : r.location_type === 'S' ? 'S' as const : r.location_type === 'L' ? 'L' as const : 'D' as const,
    })));
    if (data.length < 1000) break;
  }
  return out;
}

/** Fetch the full shared dataset from the database (handles >1000 rows via paging). */
export async function fetchSharedRows(scope: InventoryScope = 'summary'): Promise<WarehouseRow[]> {
  return (await fetchStoredRows(scope)).map(plain);
}

/**
 * Merge incoming rows into the shared dataset: same SKU+location accumulates qty,
 * nothing is removed. Only the locations this upload touches are rewritten, so an
 * unrelated (or partially read) dataset can never be wiped by an upload.
 */
export async function mergeIntoShared(incoming: WarehouseRow[], scope: InventoryScope = 'summary') {
  const existing = await fetchStoredRows(scope);
  const map = new Map(existing.map(r => [key(r), { ...r }]));
  const touched = new Set<string>();
  let accumulated = 0, added = 0;
  for (const row of incoming) {
    const k = key(row);
    const found = map.get(k);
    if (found) { found.qty += row.qty; accumulated++; }
    else { map.set(k, { ...row, location_type: row.location_type ?? 'D', id: 0 }); added++; }
    touched.add(k);
  }
  const rewritten = [...touched].map(k => map.get(k)).filter((r): r is StoredRow => !!r);
  const staleIds = rewritten.filter(r => r.id > 0).map(r => r.id);
  for (let i = 0; i < staleIds.length; i += 200) {
    const { error } = await supabase.from(inventoryConfig(scope).table).delete().in('id', staleIds.slice(i, i + 200));
    if (error) throw error;
  }
  for (let i = 0; i < rewritten.length; i += 500) {
    const { error } = await supabase.from(inventoryConfig(scope).table).insert(rewritten.slice(i, i + 500).map(plain));
    if (error) throw error;
  }
  return { rows: [...map.values()].map(plain), accumulated, added };
}

/** Delete every row from the shared dataset. */
export async function clearShared(scope: InventoryScope = 'summary') {
  const { error } = await supabase.from(inventoryConfig(scope).table).delete().gte('id', 0);
  if (error) throw error;
}

/** Reset the shared dataset back to the bundled initial rows. */
export async function resetShared(initial: WarehouseRow[], scope: InventoryScope = 'summary') {
  const { error: delError } = await supabase.from(inventoryConfig(scope).table).delete().gte('id', 0);
  if (delError) throw delError;
  for (let i = 0; i < initial.length; i += 500) {
    const { error } = await supabase.from(inventoryConfig(scope).table).insert(initial.slice(i, i + 500));
    if (error) throw error;
  }
  return initial;
}
