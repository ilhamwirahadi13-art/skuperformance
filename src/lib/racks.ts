import { rankSkus, uniqueBrands, type WarehouseRow } from '@/lib/warehouse';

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
    const brands = uniqueBrands(fullDataset.filter(row => rackKey(row) === key)).filter(brand => brand !== '-');
    return { key, location_type: first.location_type ?? 'D', zone: first.zone, side: first.side, rack: first.rack, qty, contribution: total ? qty / total * 100 : 0, products, shelves, brands, rows: items, active: products.filter(row => row.qty > 0).length, zero: products.filter(row => row.qty === 0).length };
  }).sort((a, b) => b.qty - a.qty || a.key.localeCompare(b.key));
}

export type RackReview = ReturnType<typeof reviewRacks>[number];
export function heatLevel(qty: number, maximum: number) {
  if (qty <= 0 || maximum <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil(qty / maximum * 4)));
}
/** Storage rack placement rules: width per row and whether rows snake. */
const STORAGE_LAYOUTS: Record<string, { width: number; snake: boolean; firstRightToLeft: boolean }> = {
  S: { width: 7, snake: true, firstRightToLeft: true },
  Y: { width: 8, snake: true, firstRightToLeft: false },
  X: { width: 13, snake: false, firstRightToLeft: true },
};

/** Promotion Storage placement: zones N & P snake left to right, 7 racks per row. */
const PROMOTION_LAYOUTS: Record<string, { width: number; snake: boolean; firstRightToLeft: boolean }> = {
  N: { width: 7, snake: true, firstRightToLeft: false },
  P: { width: 7, snake: true, firstRightToLeft: false },
};

/** Returns rows of rack numbers (null = empty slot) in physical order, or null when no rule applies. */
export function storageRackGrid(locationType: string | undefined, zone: string, maxRack: number): (number | null)[][] | null {
  const zoneKey = zone.toUpperCase();
  const layout = locationType === 'S' ? STORAGE_LAYOUTS[zoneKey] : locationType === 'Y' ? PROMOTION_LAYOUTS[zoneKey] : undefined;
  if (!layout || maxRack < 1) return null;
  const grid: (number | null)[][] = [];
  for (let r = 0; r * layout.width < maxRack; r++) {
    const row = Array.from({ length: layout.width }, (_, i) => r * layout.width + i + 1);
    const rtl = layout.snake ? (r % 2 === 1) !== layout.firstRightToLeft : layout.firstRightToLeft;
    grid.push((rtl ? row.reverse() : row).map(n => (n <= maxRack ? n : null)));
  }
  return grid;
}

/** Rack-review grouping: zones sharing the same leading letter form one aisle (their racks run 1–10 across sub-zones). */
export function rackReviewGroups(input: WarehouseRow[]) {
  const map = new Map<string, WarehouseRow[]>();
  for (const row of input) {
    const key = `${row.location_type ?? 'D'}-${(row.zone ?? '').charAt(0).toUpperCase()}`;
    const items = map.get(key);
    if (items) items.push(row); else map.set(key, [row]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, groupRows]) => {
      const zones = [...new Set(groupRows.map(row => row.zone))].sort((a, b) => a.localeCompare(b));
      const prefix = key.slice(key.indexOf('-') + 1);
      return { key, rows: groupRows, zones, label: zones.length > 1 ? `${prefix} (${zones[0]}–${zones[zones.length - 1]})` : zones[0] ?? '' };
    });
}
