import { rankSkus, uniqueBrands, type WarehouseRow } from '@/lib/warehouse';

export function reviewRacks(input: WarehouseRow[], fullDataset: WarehouseRow[] = input) {
  const total = fullDataset.reduce((sum, row) => sum + row.qty, 0);
  const fullRackTotals = new Map<string, number>();
  // Promotion Display (L) berbagi heatmap yang sama dengan Display: koordinat fisiknya dihitung satu rak.
  const rackKey = (row: WarehouseRow) => `${row.location_type === 'L' ? 'D' : row.location_type ?? 'D'}-${row.zone}-${row.side}-${row.rack}`;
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

/** Physical shelf contents; missing historical positions are not guessed. */
export function rackShelfItems(input: WarehouseRow[]) {
  const lastPosition = input.reduce((maximum, row) => Math.max(maximum, row.item_position ?? 0), 0);
  return [...new Set(input.map(row => row.shelving))].sort((a, b) => b - a).map(level => {
    const rows = input.filter(row => row.shelving === level);
    const positions = [...new Set(rows.map(row => row.item_position ?? null))].sort((a, b) => a === null ? 1 : b === null ? -1 : a - b);
    return { level, rows, qty: rows.reduce((sum, row) => sum + row.qty, 0), items: positions.map(position => {
      const items = rows.filter(row => (row.item_position ?? null) === position);
      return { position, column: position ?? lastPosition + 1, rows: items, qty: items.reduce((sum, row) => sum + row.qty, 0), products: rankSkus(items), brands: uniqueBrands(items).filter(brand => brand !== '-') };
    }) };
  });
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

/** Returns rows of rack numbers (null = empty slot) in physical order, or null when no rule applies. */
export function storageRackGrid(locationType: string | undefined, zone: string, maxRack: number): (number | null)[][] | null {
  const layout = locationType === 'S' ? STORAGE_LAYOUTS[zone.toUpperCase()] : undefined;
  if (!layout || maxRack < 1) return null;
  const grid: (number | null)[][] = [];
  for (let r = 0; r * layout.width < maxRack; r++) {
    const row = Array.from({ length: layout.width }, (_, i) => r * layout.width + i + 1);
    const rtl = layout.snake ? (r % 2 === 1) !== layout.firstRightToLeft : layout.firstRightToLeft;
    grid.push((rtl ? row.reverse() : row).map(n => (n <= maxRack ? n : null)));
  }
  return grid;
}

/** Promotion Storage (lokasi Y) zona N & P membentuk satu lorong: tiap zona mengular 7 rak per baris
 *  mulai kiri ke kanan, tiap baris dipecah menjadi 3 rak di blok kiri + 4 rak di blok kanan,
 *  dan rak 1–7 tampil di bagian bawah — baris berikutnya mengular ke atas. */
export interface PromotionAisleRow { zone: string; left: (number | null)[]; right: (number | null)[] }

export function promotionAisleGrid(input: WarehouseRow[]): PromotionAisleRow[] | null {
  const promoRows = input.filter(row => (row.location_type ?? 'D') === 'Y');
  const zones = [...new Set(promoRows.map(row => row.zone.toUpperCase()))]
    // Zona P tampil di atas, zona N di bawah pada lorong yang sama.
    .sort((a, b) => (a === 'P' ? -1 : b === 'P' ? 1 : 0) || a.localeCompare(b));
  if (!zones.length || !zones.every(zone => zone === 'N' || zone === 'P')) return null;
  const result: PromotionAisleRow[] = [];
  for (const zone of zones) {
    const maxRack = Math.max(0, ...promoRows.filter(row => row.zone.toUpperCase() === zone).map(row => row.rack));
    const zoneRows: PromotionAisleRow[] = [];
    for (let r = 0; r * 7 < maxRack; r++) {
      const line = Array.from({ length: 7 }, (_, i) => r * 7 + i + 1).map(n => (n <= maxRack ? n : null));
      if (r % 2 === 1) line.reverse(); // baris genap berjalan kanan ke kiri (mengular)
      zoneRows.push({ zone, left: line.slice(0, 3), right: line.slice(3) });
    }
    // Baris pertama (rak 1–7) ditampilkan paling bawah; baris berikutnya naik ke atas.
    result.push(...zoneRows.reverse());
  }
  return result;
}

/** Rack-review grouping: zones sharing the same leading letter form one aisle (their racks run 1–10 across sub-zones). */
export function rackReviewGroups(input: WarehouseRow[]) {
  const map = new Map<string, WarehouseRow[]>();
  for (const row of input) {
    // Promotion Display (L) digabung ke dalam kelompok Display sehingga heatmap-nya satu.
    const locationType = row.location_type === 'L' ? 'D' : row.location_type ?? 'D';
    const zoneLetter = (row.zone ?? '').charAt(0).toUpperCase();
    // Promotion Storage zona N & P membentuk satu lorong yang sama.
    const key = locationType === 'Y' && (zoneLetter === 'N' || zoneLetter === 'P') ? 'Y-NP' : `${locationType}-${zoneLetter}`;
    const items = map.get(key);
    if (items) items.push(row); else map.set(key, [row]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, groupRows]) => {
      const zones = [...new Set(groupRows.map(row => row.zone))].sort((a, b) => a.localeCompare(b));
      const prefix = key.slice(key.indexOf('-') + 1);
      const label = key === 'Y-NP' ? 'N & P' : zones.length > 1 ? `${prefix} (${zones[0]}–${zones[zones.length - 1]})` : zones[0] ?? '';
      return { key, rows: groupRows, zones, label };
    });
}
