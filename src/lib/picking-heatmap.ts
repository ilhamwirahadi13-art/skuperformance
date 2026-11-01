import { koliAisleKey } from '@/lib/koli-plan';
import type { WarehouseRow } from '@/lib/warehouse';

/**
 * Heatmap picking: posisi rak/ambalan/urutan tetap dari Layout Gudang, kuantitasnya diganti
 * pcs yang dipicking per SKU (Kombinasi SKU). SKU yang ada di beberapa lokasi dibagi rata
 * agar total picking tidak terhitung ganda; SKU tanpa data picking bernilai 0.
 */
export function pickingRows(layout: WarehouseRow[], pickedBySku: Map<string, number>, allLayout: WarehouseRow[] = layout): WarehouseRow[] {
  const locations = new Map<string, number>();
  for (const row of allLayout) locations.set(row.sku, (locations.get(row.sku) ?? 0) + 1);
  return layout.map(row => {
    const picked = pickedBySku.get(row.sku) ?? 0;
    return { ...row, qty: picked ? Math.round(picked / (locations.get(row.sku) ?? 1)) : 0 };
  });
}

const scopeKey = (row: WarehouseRow) => `${row.sku}|${koliAisleKey(row)}`;

/**
 * After = posisi hasil rekomendasi Kombinasi SKU dengan pcs picking yang sama seperti Before.
 * Filter lokasi/zona/merek mengikuti baris Before yang tampil (SKU + lorong yang sama), pembagian per lokasi memakai seluruh After.
 */
export function pickingAfterRows(after: WarehouseRow[], scopedBefore: WarehouseRow[], pickedBySku: Map<string, number>) {
  const keep = new Set(scopedBefore.map(scopeKey));
  return { full: pickingRows(after, pickedBySku), shown: pickingRows(after.filter(row => keep.has(scopeKey(row))), pickedBySku, after) };
}

/** Ambalan paling mudah dijangkau picker (prioritas pengisian 3 > 2 > 4 > 1). */
export const PRIME_SHELVES = [3, 2];

/** Porsi pcs picking yang berada di ambalan 3 dan 2; 0 bila tidak ada picking. */
export function primePickingShare(rows: WarehouseRow[]) {
  let total = 0, prime = 0;
  for (const row of rows) { total += row.qty; if (PRIME_SHELVES.includes(row.shelving)) prime += row.qty; }
  return total ? prime / total : 0;
}
