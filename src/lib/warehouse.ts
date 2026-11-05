import source from '@/data/warehouse.json';

export type LocationType = 'D' | 'S' | 'Y' | 'L';
export type WarehouseRow = { sku: string; name: string; brand: string; location_type?: LocationType; zone: string; side: string; rack: number; shelving: number; item_position?: number | null; qty: number };
export type RankedSku = WarehouseRow & { rank: number; contribution: number; cumulative: number; group: 'A' | 'B' | 'C'; locations: string[] };
export const rows: WarehouseRow[] = source;
export const number = (value: number) => new Intl.NumberFormat('id-ID').format(value);
export const percent = (value: number) => `${value.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

export const locationLabel = (row: Pick<WarehouseRow, 'location_type'>) => row.location_type === 'Y' ? 'Promotion Storage' : row.location_type === 'L' ? 'Promotion Display' : row.location_type === 'S' ? 'Storage' : 'Display';
/** Display (D) dan Promotion Display (L) ada di rak fisik yang sama: digabung jadi satu rak dan satu heatmap. */
export const physicalLocation = (type?: string | null): LocationType => type === 'L' ? 'D' : type === 'S' || type === 'Y' ? type : 'D';
export const physicalLocationLabel = (type?: string | null) => physicalLocation(type) === 'D' ? 'Display & Promotion Display' : locationLabel({ location_type: physicalLocation(type) });
export const locationKey = (row: WarehouseRow) => [row.sku, row.location_type ?? 'D', row.zone, row.side, row.rack, row.shelving, row.item_position ?? 'unknown'].join('|');

/** Full coordinate label, e.g. DDR-4.3.1 (item position appended when known). */
export function coordinateLabel(row: WarehouseRow) {
  const base = `${row.location_type ?? 'D'}${row.zone}${row.side}-${row.rack}.${row.shelving}`;
  return row.item_position != null ? `${base}.${row.item_position}` : base;
}

/** Download rows as CSV with columns Barcode, Koordinat, Qty (semicolon-separated for Indonesian Excel). */
export function downloadRowsCsv(input: WarehouseRow[], filename: string) {
  const header = ['Barcode', 'Koordinat', 'Qty'];
  const lines = input.map(row => [row.sku, coordinateLabel(row), row.qty]);
  const csv = [header, ...lines].map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Zones sharing the leading letter are one physical aisle (AA–AG → A), matching rack review grouping. */
export const zoneAisle = (zone?: string) => (zone ?? '').charAt(0).toUpperCase();

export function uniqueZoneAisles(input: WarehouseRow[]) {
  return [...new Set(input.map(row => zoneAisle(row.zone)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function filterWarehouse(input: WarehouseRow[], { brand = 'all', zone = 'all', location = 'all', rack = 'all' }: { brand?: string; zone?: string; location?: string; rack?: string } = {}) {
  return input.filter(row => (brand === 'all' || row.brand === brand) && (zone === 'all' || zoneAisle(row.zone) === zoneAisle(zone)) && (location === 'all' || (row.location_type ?? 'D') === location) && (rack === 'all' || row.rack === Number(rack)));
}

export function rankSkus(input: WarehouseRow[], fullTotal?: number): RankedSku[] {
  const map = new Map<string, WarehouseRow & { locations: string[] }>();
  for (const row of input) {
    const location = `${locationLabel(row)} · ${row.zone} · ${row.side} · Rak ${row.rack} · Ambalan ${row.shelving}${row.item_position != null ? ` · Item ${row.item_position}` : ''}`;
    const previous = map.get(row.sku);
    if (previous) { previous.qty += row.qty; previous.locations.push(location); }
    else map.set(row.sku, { ...row, locations: [location] });
  }
  const sorted = [...map.values()].sort((a, b) => b.qty - a.qty || a.sku.localeCompare(b.sku));
  const total = fullTotal ?? sorted.reduce((sum, row) => sum + row.qty, 0);
  let cumulative = 0;
  return sorted.map((row, index) => {
    const group = cumulative < 80 ? 'A' : cumulative < 95 ? 'B' : 'C';
    const contribution = total ? row.qty / total * 100 : 0;
    cumulative += contribution;
    return { ...row, rank: index + 1, contribution, cumulative, group };
  });
}

export function summary(ranked: RankedSku[]) {
  return {
    total: ranked.reduce((sum, row) => sum + row.qty, 0),
    active: ranked.filter(row => row.qty > 0).length,
    zero: ranked.filter(row => row.qty === 0).length,
    top10: ranked.slice(0, 10).reduce((sum, row) => sum + row.contribution, 0),
    paretoCount: ranked.find(row => row.cumulative >= 80 - 1e-9)?.rank ?? 0,
  };
}

export function shortName(name: string) {
  return name.replace(/^\[.*?\]\s*/g, '').replace(/^NEW!\s*/i, '').replace(/^Wardah\s*/i, '').split(' - ')[0];
}

/** Merge uploaded rows into existing rows: same SKU+location accumulates qty, nothing is removed. */
export function mergeRows(existing: WarehouseRow[], incoming: WarehouseRow[]) {
  const key = locationKey;
  const map = new Map(existing.map(r => [key(r), { ...r }]));
  let accumulated = 0, added = 0;
  for (const row of incoming) {
    const found = map.get(key(row));
    if (found) { found.qty += row.qty; accumulated++; }
    else { map.set(key(row), { ...row }); added++; }
  }
  return { rows: [...map.values()], accumulated, added };
}

/** Distinct brand names, alphabetically, ignoring blanks. */
export function uniqueBrands(rows: { brand: string }[]) {
  return [...new Set(rows.map(row => (row.brand ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Narrow the displayed ranking by brand, class and search. Contributions keep the full-dataset denominator. */
export function filterRanked(ranked: RankedSku[], { search = '', group = 'all', brand = 'all' }: { search?: string; group?: string; brand?: string } = {}) {
  const query = search.toLowerCase().trim();
  return ranked.filter(row =>
    (group === 'all' || row.group === group) &&
    (brand === 'all' || row.brand === brand) &&
    (!query || `${row.name} ${row.sku}`.toLowerCase().includes(query))
  );
}