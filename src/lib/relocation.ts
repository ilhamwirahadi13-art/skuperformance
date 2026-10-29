import { rankSkus, type RankedSku, type WarehouseRow } from '@/lib/warehouse';

export type RelocationGroup = 'Tertinggi' | 'Menengah' | 'Terendah';

export interface RecommendedSlot {
  sku: string;
  name: string;
  brand: string;
  group: RelocationGroup;
  sellOutQty: number;
  layoutQty: number;
  shelving: number;
  itemPosition: number;
  noSellOut: boolean;
}

export interface TakeOutItem {
  sku: string;
  name: string;
  brand: string;
  layoutQty: number;
  shelving: number;
  itemPosition: number | null;
  reason: string;
}

export interface RackRelocation {
  key: string;
  location_type: string;
  zone: string;
  side: string;
  rack: number;
  slots: RecommendedSlot[];
  takeOut: TakeOutItem[];
  capacity: number;
}

const GROUP_LABEL: Record<RankedSku['group'], RelocationGroup> = { A: 'Tertinggi', B: 'Menengah', C: 'Terendah' };

/**
 * Rekomendasi perpindahan SKU per rak.
 * - Kelompok Tertinggi/Menengah/Terendah = kelas A/B/C Pareto dari data Ringkasan.
 * - "Tidak ada sell out" = qty 0 di Ringkasan ATAU tidak tercatat di Ringkasan.
 * - Ambalan: Tertinggi & Menengah diisi ke ambalan 3 > 4 > 2 (sesuai yang ada di rak), Terendah ke ambalan 1.
 * - Satu posisi item = satu SKU; kapasitas posisi per ambalan mengikuti angka terakhir koordinat di Layout Gudang.
 * - SKU yang tidak muat: yang tanpa sell out masuk daftar Take out, sisanya tetap take out dengan alasan kapasitas.
 */
export function buildRelocations(summaryRows: WarehouseRow[], layoutRows: WarehouseRow[]): RackRelocation[] {
  const ranked = rankSkus(summaryRows);
  const bySku = new Map(ranked.map(row => [row.sku, row]));

  // Kelompokkan baris layout per rak fisik (Promotion Display L digabung ke Display seperti heatmap).
  const rackKey = (row: WarehouseRow) => `${row.location_type === 'L' ? 'D' : row.location_type ?? 'D'}-${row.zone}-${row.side}-${row.rack}`;
  const racks = new Map<string, WarehouseRow[]>();
  for (const row of layoutRows) {
    const key = rackKey(row);
    const list = racks.get(key);
    if (list) list.push(row);
    else racks.set(key, [row]);
  }

  const result: RackRelocation[] = [];
  for (const [key, rows] of racks) {
    const first = rows[0];
    if (!first) continue;

    // Struktur ambalan & kapasitas posisi mengikuti layout gudang.
    const levels = [...new Set(rows.map(row => row.shelving))].sort((a, b) => a - b);
    const capacity = new Map<number, number>();
    for (const level of levels) {
      const positions = rows.filter(row => row.shelving === level).map(row => row.item_position ?? 0);
      const occupied = new Set(rows.filter(row => row.shelving === level).map(row => row.item_position ?? null));
      capacity.set(level, Math.max(positions.length ? Math.max(...positions) : 0, occupied.size, 1));
    }
    // Urutan pengisian ambalan: 3 > 4 > 2 untuk Tertinggi/Menengah, ambalan 1 untuk Terendah.
    const preferred = [3, 4, 2].filter(level => levels.includes(level));
    const rest = levels.filter(level => level !== 1 && !preferred.includes(level)).sort((a, b) => a - b);
    const mainOrder = [...preferred, ...rest];
    // Terendah mengisi ambalan 1 dulu; jika penuh, meluber ke ambalan lain dari bawah.
    const lowOrder = [...(levels.includes(1) ? [1] : []), ...levels.filter(level => level !== 1).sort((a, b) => a - b)];

    // SKU unik di rak, diurutkan: sell out terbesar dulu, tanpa sell out paling belakang.
    const skuMap = new Map<string, { sku: string; name: string; brand: string; layoutQty: number; rows: WarehouseRow[] }>();
    for (const row of rows) {
      const found = skuMap.get(row.sku);
      if (found) { found.layoutQty += row.qty; found.rows.push(row); }
      else skuMap.set(row.sku, { sku: row.sku, name: row.name, brand: row.brand, layoutQty: row.qty, rows: [row] });
    }
    const skus = [...skuMap.values()].sort((a, b) => {
      const qa = bySku.get(a.sku)?.qty ?? 0;
      const qb = bySku.get(b.sku)?.qty ?? 0;
      return qb - qa || a.sku.localeCompare(b.sku);
    });

    // Penunjuk posisi berikutnya per ambalan.
    const nextPosition = new Map<number, number>(levels.map(level => [level, 1]));
    const slots: RecommendedSlot[] = [];
    const takeOut: TakeOutItem[] = [];

    for (const item of skus) {
      const summaryRow: RankedSku | undefined = bySku.get(item.sku);
      const noSellOut = !summaryRow || summaryRow.qty <= 0;
      const group: RelocationGroup = summaryRow ? GROUP_LABEL[summaryRow.group] : 'Terendah';
      const order = group === 'Terendah' ? lowOrder : mainOrder;

      let placed: RecommendedSlot | null = null;
      for (const level of order) {
        const cap = capacity.get(level) ?? 0;
        const pos = nextPosition.get(level) ?? 1;
        if (pos <= cap) {
          nextPosition.set(level, pos + 1);
          placed = { sku: item.sku, name: item.name, brand: item.brand, group, sellOutQty: summaryRow?.qty ?? 0, layoutQty: item.layoutQty, shelving: level, itemPosition: pos, noSellOut };
          break;
        }
      }

      if (placed) slots.push(placed);
      else {
        const origin = item.rows[0];
        takeOut.push({
          sku: item.sku, name: item.name, brand: item.brand, layoutQty: item.layoutQty,
          shelving: origin?.shelving ?? 0, itemPosition: origin?.item_position ?? null,
          reason: noSellOut ? 'Tidak ada sell out — take out dari rak' : 'Kapasitas rak penuh — take out dari rak',
        });
      }
    }

    const totalCapacity = levels.reduce((sum, level) => sum + (capacity.get(level) ?? 0), 0);
    result.push({
      key,
      location_type: first.location_type === 'L' ? 'D' : first.location_type ?? 'D',
      zone: first.zone, side: first.side, rack: first.rack,
      slots, takeOut, capacity: totalCapacity,
    });
  }

  return result.sort((a, b) => a.key.localeCompare(b.key));
}

/** Ringkasan jumlah untuk kartu metrik. */
export function relocationStats(relocations: RackRelocation[]) {
  const slots = relocations.flatMap(rack => rack.slots);
  const takeOut = relocations.flatMap(rack => rack.takeOut);
  return {
    racks: relocations.length,
    placed: slots.length,
    takeOut: takeOut.length,
    takeOutQty: takeOut.reduce((sum, item) => sum + item.layoutQty, 0),
    byGroup: {
      Tertinggi: slots.filter(slot => slot.group === 'Tertinggi').length,
      Menengah: slots.filter(slot => slot.group === 'Menengah').length,
      Terendah: slots.filter(slot => slot.group === 'Terendah').length,
    },
  };
}
