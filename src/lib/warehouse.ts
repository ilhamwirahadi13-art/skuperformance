import source from '@/data/warehouse.json';

export type WarehouseRow = { sku: string; name: string; brand: string; zone: string; side: string; rack: number; shelving: number; qty: number };
export type RankedSku = WarehouseRow & { rank: number; contribution: number; cumulative: number; group: 'A' | 'B' | 'C'; locations: string[] };
export const rows: WarehouseRow[] = source;
export const number = (value: number) => new Intl.NumberFormat('id-ID').format(value);
export const percent = (value: number) => `${value.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

export function rankSkus(input: WarehouseRow[]): RankedSku[] {
  const map = new Map<string, WarehouseRow & { locations: string[] }>();
  for (const row of input) {
    const location = `${row.zone} · ${row.side} · Rak ${row.rack} · Ambalan ${row.shelving}`;
    const previous = map.get(row.sku);
    if (previous) { previous.qty += row.qty; previous.locations.push(location); }
    else map.set(row.sku, { ...row, locations: [location] });
  }
  const sorted = [...map.values()].sort((a, b) => b.qty - a.qty || a.sku.localeCompare(b.sku));
  const total = sorted.reduce((sum, row) => sum + row.qty, 0);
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
  const key = (r: WarehouseRow) => [r.sku, r.zone, r.side, r.rack, r.shelving].join('|');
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