import { rankSkus, type WarehouseRow } from '@/lib/warehouse';

export function reviewRacks(input: WarehouseRow[], fullDataset: WarehouseRow[] = input) {
  const total = fullDataset.reduce((sum, row) => sum + row.qty, 0);
  const fullRackTotals = new Map<string, number>();
  const rackKey = (row: WarehouseRow) => `${row.location_type ?? 'D'}-${row.zone}-${row.side}-${row.rack}`;
  for (const row of fullDataset) fullRackTotals.set(rackKey(row), (fullRackTotals.get(rackKey(row)) ?? 0) + row.qty);
  const groups = new Map<string, WarehouseRow[]>();
  for (const row of input) {
    const key = rackKey(row);
    const previous = groups.get(key);
    if (previous) previous.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const first = items[0];
    if (!first) throw new Error('Rak tanpa data');
    const rackTotal = fullRackTotals.get(key) ?? 0;
    const products = rankSkus(items, rackTotal);
    const qty = items.reduce((sum, row) => sum + row.qty, 0);
    const shelves = [...new Set(items.map(row => row.shelving))].sort((a, b) => b - a).map(level => {
      const shelfRows = items.filter(row => row.shelving === level);
      const shelfQty = shelfRows.reduce((sum, row) => sum + row.qty, 0);
      return { level, qty: shelfQty, skuCount: new Set(shelfRows.map(row => row.sku)).size, contribution: rackTotal ? shelfQty / rackTotal * 100 : 0 };
    });
    return { key, location_type: first.location_type ?? 'D', zone: first.zone, side: first.side, rack: first.rack, qty, contribution: total ? qty / total * 100 : 0, products, shelves, rows: items, active: products.filter(row => row.qty > 0).length, zero: products.filter(row => row.qty === 0).length };
  }).sort((a, b) => b.qty - a.qty || a.key.localeCompare(b.key));
}

export type RackReview = ReturnType<typeof reviewRacks>[number];
export function heatLevel(qty: number, maximum: number) {
  if (qty <= 0 || maximum <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil(qty / maximum * 4)));
}