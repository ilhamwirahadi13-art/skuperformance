import { rankSkus, type WarehouseRow } from '@/lib/warehouse';

export function reviewRacks(input: WarehouseRow[]) {
  const total = input.reduce((sum, row) => sum + row.qty, 0);
  const groups = new Map<string, WarehouseRow[]>();
  for (const row of input) {
    const key = `${row.zone}-${row.side}-${row.rack}`;
    const previous = groups.get(key);
    if (previous) previous.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const first = items[0];
    if (!first) throw new Error('Rak tanpa data');
    const products = rankSkus(items);
    const qty = items.reduce((sum, row) => sum + row.qty, 0);
    const shelves = [...new Set(items.map(row => row.shelving))].sort((a, b) => b - a).map(level => {
      const shelfRows = items.filter(row => row.shelving === level);
      const shelfQty = shelfRows.reduce((sum, row) => sum + row.qty, 0);
      return { level, qty: shelfQty, skuCount: new Set(shelfRows.map(row => row.sku)).size, contribution: qty ? shelfQty / qty * 100 : 0 };
    });
    return { key, zone: first.zone, side: first.side, rack: first.rack, qty, contribution: total ? qty / total * 100 : 0, products, shelves, rows: items, active: products.filter(row => row.qty > 0).length, zero: products.filter(row => row.qty === 0).length };
  }).sort((a, b) => b.qty - a.qty || a.key.localeCompare(b.key));
}

export type RackReview = ReturnType<typeof reviewRacks>[number];
export function heatLevel(qty: number, maximum: number) {
  if (qty <= 0 || maximum <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil(qty / maximum * 4)));
}