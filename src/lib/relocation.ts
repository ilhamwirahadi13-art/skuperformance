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

interface ZoneSku {
  sku: string;
  name: string;
  brand: string;
  layoutQty: number;
  sellOutQty: number;
  noSellOut: boolean;
  group: RelocationGroup;
  origin: WarehouseRow;
  originRackKey: string;
}

/**
 * Rekomendasi perpindahan SKU.
 * - Kelompok Tertinggi/Menengah/Terendah = kelas A/B/C Pareto dari data Ringkasan.
 * - "Tidak ada sell out" = qty 0 di Ringkasan ATAU tidak tercatat di Ringkasan — ditaruh paling belakang.
 * - Dalam satu zona, SKU dikelompokkan per merek: merek fast-moving (total sell out terbesar) berdekatan,
 *   dan SKU dalam satu merek tetap bersama, diurutkan dari sell out terbesar.
 * - Ambalan diisi 3 > 4 > 2 dulu, ambalan 1 paling terakhir (sesuai ambalan yang ada di rak).
 * - Satu posisi item = satu SKU; kapasitas posisi per ambalan mengikuti angka terakhir koordinat di Layout Gudang.
 * - SKU yang tidak muat di seluruh rak zonanya masuk daftar Take out.
 */
export function buildRelocations(summaryRows: WarehouseRow[], layoutRows: WarehouseRow[]): RackRelocation[] {
  const ranked = rankSkus(summaryRows);
  const bySku = new Map(ranked.map(row => [row.sku, row]));

  // Kelompokkan baris layout per rak fisik (Promotion Display L digabung ke Display seperti heatmap).
  const rackKey = (row: WarehouseRow) => `${row.location_type === 'L' ? 'D' : row.location_type ?? 'D'}-${row.zone}-${row.side}-${row.rack}`;
  const rackRows = new Map<string, WarehouseRow[]>();
  for (const row of layoutRows) {
    const key = rackKey(row);
    const list = rackRows.get(key);
    if (list) list.push(row);
    else rackRows.set(key, [row]);
  }

  // Struktur tiap rak: ambalan diurut 3 > 4 > 2 > 1 (sisanya menyusul), kapasitas posisi per ambalan.
  interface RackStructure { key: string; rows: WarehouseRow[]; levels: number[]; capacity: Map<number, number>; totalCapacity: number }
  const structures = new Map<string, RackStructure>();
  for (const [key, rows] of rackRows) {
    const levels = [...new Set(rows.map(row => row.shelving))].sort((a, b) => a - b);
    const capacity = new Map<number, number>();
    for (const level of levels) {
      const positions = rows.filter(row => row.shelving === level).map(row => row.item_position ?? 0);
      const occupied = new Set(rows.filter(row => row.shelving === level).map(row => row.item_position ?? null));
      capacity.set(level, Math.max(positions.length ? Math.max(...positions) : 0, occupied.size, 1));
    }
    const preferred = [3, 4, 2].filter(level => levels.includes(level));
    const rest = levels.filter(level => !preferred.includes(level) && level !== 1).sort((a, b) => a - b);
    const ordered = [...preferred, ...rest, ...(levels.includes(1) ? [1] : [])];
    structures.set(key, { key, rows, levels: ordered, capacity, totalCapacity: levels.reduce((sum, level) => sum + (capacity.get(level) ?? 0), 0) });
  }

  // Kelompokkan rak per zona (satu zona = satu kesatuan penempatan merek).
  const zoneKey = (key: string) => {
    const [location, zone] = key.split('-');
    return `${location}-${zone}`;
  };
  const zones = new Map<string, RackStructure[]>();
  for (const structure of structures.values()) {
    const key = zoneKey(structure.key);
    const list = zones.get(key);
    if (list) list.push(structure);
    else zones.set(key, [structure]);
  }

  const result = new Map<string, RackRelocation>();
  for (const structure of structures.values()) {
    const first = structure.rows[0];
    if (!first) continue;
    result.set(structure.key, {
      key: structure.key,
      location_type: first.location_type === 'L' ? 'D' : first.location_type ?? 'D',
      zone: first.zone, side: first.side, rack: first.rack,
      slots: [], takeOut: [], capacity: structure.totalCapacity,
    });
  }

  for (const [, racks] of zones) {
    // Urutan rak dalam zona: nomor rak dulu lalu sisi, agar merek fast-moving mengisi rak yang
    // bersebelahan (misal rak 6 dan 7). Rak 0 ditaruh paling belakang — sisi R & L jadi satu urutan.
    racks.sort((a, b) => {
      const fa = a.rows[0], fb = b.rows[0];
      const ra = fa?.rack ?? 0, rb = fb?.rack ?? 0;
      return Number(ra === 0) - Number(rb === 0) || ra - rb || (fa?.side ?? '').localeCompare(fb?.side ?? '');
    });

    // SKU unik di zona beserta sell out-nya.
    const skuMap = new Map<string, ZoneSku>();
    for (const structure of racks) {
      for (const row of structure.rows) {
        const summaryRow: RankedSku | undefined = bySku.get(row.sku);
        const found = skuMap.get(row.sku);
        if (found) found.layoutQty += row.qty;
        else skuMap.set(row.sku, {
          sku: row.sku, name: row.name, brand: row.brand, layoutQty: row.qty,
          sellOutQty: summaryRow?.qty ?? 0,
          noSellOut: !summaryRow || summaryRow.qty <= 0,
          group: summaryRow ? GROUP_LABEL[summaryRow.group] : 'Terendah',
          origin: row, originRackKey: structure.key,
        });
      }
    }

    // Total sell out per merek untuk menentukan merek fast-moving.
    const brandTotals = new Map<string, number>();
    for (const item of skuMap.values()) brandTotals.set(item.brand, (brandTotals.get(item.brand) ?? 0) + item.sellOutQty);

    // Urutan penempatan: yang ada sell out dulu; merek fast-moving berdekatan; dalam satu merek, sell out terbesar dulu.
    const ordered = [...skuMap.values()].sort((a, b) =>
      Number(a.noSellOut) - Number(b.noSellOut) ||
      (brandTotals.get(b.brand) ?? 0) - (brandTotals.get(a.brand) ?? 0) ||
      a.brand.localeCompare(b.brand) ||
      b.sellOutQty - a.sellOutQty ||
      a.sku.localeCompare(b.sku));

    // Isi rak satu per satu: ambalan 3 > 4 > 2 > 1, posisi item berurutan.
    let index = 0;
    for (const structure of racks) {
      const target = result.get(structure.key);
      if (!target) continue;
      for (const level of structure.levels) {
        const cap = structure.capacity.get(level) ?? 0;
        for (let position = 1; position <= cap && index < ordered.length; position++, index++) {
          const item = ordered[index];
          if (!item) break;
          target.slots.push({
            sku: item.sku, name: item.name, brand: item.brand, group: item.group,
            sellOutQty: item.sellOutQty, layoutQty: item.layoutQty,
            shelving: level, itemPosition: position, noSellOut: item.noSellOut,
          });
        }
      }
    }

    // Sisa yang tidak muat: take out, dicatat di rak asalnya.
    for (; index < ordered.length; index++) {
      const item = ordered[index];
      if (!item) continue;
      const target = result.get(item.originRackKey) ?? result.get(racks[racks.length - 1]?.key ?? '');
      target?.takeOut.push({
        sku: item.sku, name: item.name, brand: item.brand, layoutQty: item.layoutQty,
        shelving: item.origin.shelving, itemPosition: item.origin.item_position ?? null,
        reason: item.noSellOut ? 'Tidak ada sell out — take out dari rak' : 'Kapasitas rak penuh — take out dari rak',
      });
    }
  }

  return [...result.values()].sort((a, b) => a.key.localeCompare(b.key));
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
