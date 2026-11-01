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
