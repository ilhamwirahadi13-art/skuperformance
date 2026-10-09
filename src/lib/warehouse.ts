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