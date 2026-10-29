import { coordinateLabel, rankSkus, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { rackReviewGroups } from '@/lib/racks';

// ============= Smart Rack Optimization (simulasi, tidak mengubah data aktual) =============

export type SkuClass = 'fast' | 'medium' | 'slow' | 'nostock';
export const CLASS_LABEL: Record<SkuClass, string> = { fast: 'Fast Moving', medium: 'Medium Moving', slow: 'Slow Moving', nostock: 'No Stock' };

/** Prioritas ambalan: 3 > 2 > 4 > 1 (aturan penempatan, bukan perubahan nomor fisik). */
export const SHELF_PRIORITY = [3, 2, 4, 1];

export interface SkuInfo { sku: string; name: string; brand: string; soldQty: number; skuClass: SkuClass }
export interface Slot { location_type: string; zone: string; side: string; rack: number; shelving: number; item_position: number | null; key: string }
export interface Move { sku: string; name: string; brand: string; skuClass: SkuClass; soldQty: number; from: string; to: string; fromRack: number; toRack: number; toShelving: number; moved: boolean; reason: string }
export interface AisleResult {
  key: string; label: string; brands: string[]; mode: 'manual' | 'auto';
  rackOptions: number[]; fastRacks: number[];
  slots: Slot[]; moves: Move[]; unassigned: SkuInfo[];
  shortage: number; shortageSuggestion: string;
  counts: Record<SkuClass, number>; usedSlots: number; distanceBefore: number; distanceAfter: number;
}

/** Klasifikasi SKU dari data Ringkasan memakai Pareto ABC yang sudah ada: A=Fast, B=Medium, C=Slow, stok 0/tidak tercatat=No Stock. */
export function classifySkus(summaryRows: WarehouseRow[], layoutRows: WarehouseRow[]): Map<string, SkuInfo> {
  const ranked = rankSkus(summaryRows);
  const map = new Map<string, SkuInfo>();
  for (const row of ranked) {
    const skuClass: SkuClass = row.qty <= 0 ? 'nostock' : row.group === 'A' ? 'fast' : row.group === 'B' ? 'medium' : 'slow';
    map.set(row.sku, { sku: row.sku, name: row.name, brand: row.brand, soldQty: row.qty, skuClass });
  }
  // SKU di layout yang tidak tercatat di Ringkasan dianggap tanpa penjualan → No Stock, tetapi tetap di layout.
  for (const row of layoutRows) {
    if (!map.has(row.sku)) map.set(row.sku, { sku: row.sku, name: row.name, brand: row.brand, soldQty: 0, skuClass: 'nostock' });
  }
  return map;
}

const slotKey = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack' | 'shelving' | 'item_position'>) =>
  [row.location_type ?? 'D', row.zone, row.side, row.rack, row.shelving, row.item_position ?? 'x'].join('|');

/** Slot fisik dari layout: struktur existing dipertahankan apa adanya (rak, sisi, ambalan, urutan slot). */
export function buildSlots(rows: WarehouseRow[]): Slot[] {
  const seen = new Map<string, Slot>();
  for (const row of rows) {
    const key = slotKey(row);
    if (!seen.has(key)) seen.set(key, { location_type: row.location_type ?? 'D', zone: row.zone, side: row.side, rack: row.rack, shelving: row.shelving, item_position: row.item_position ?? null, key });
  }
  return [...seen.values()];
}

const shelfRank = (shelving: number) => {
  const index = SHELF_PRIORITY.indexOf(shelving);
  return index === -1 ? SHELF_PRIORITY.length : index;
};

/** Jarak estimasi memakai nomor rak (ditandai estimasi; koordinat jarak aktual tidak tersedia). */
const rackDistance = (rack: number, fastRacks: number[]) => Math.min(...fastRacks.map(target => Math.abs(rack - target)), 0);

/** Urutan slot untuk Fast/Medium: rak Fast dulu, lalu terdekat, ambalan 3>2>4>1, urutan slot. */
const byFastPriority = (fastRacks: number[]) => (a: Slot, b: Slot) =>
  rackDistance(a.rack, fastRacks) - rackDistance(b.rack, fastRacks) || shelfRank(a.shelving) - shelfRank(b.shelving) || (a.item_position ?? 999) - (b.item_position ?? 999) || a.key.localeCompare(b.key);

/** Urutan slot untuk Slow/No Stock: terjauh dari area Fast dulu, ambalan 1 diprioritaskan. */
const bySlowPriority = (fastRacks: number[]) => (a: Slot, b: Slot) =>
  rackDistance(b.rack, fastRacks) - rackDistance(a.rack, fastRacks) || (a.shelving === 1 ? -1 : b.shelving === 1 ? 1 : shelfRank(a.shelving) - shelfRank(b.shelving)) || (a.item_position ?? 999) - (b.item_position ?? 999) || a.key.localeCompare(b.key);

/** Pilih rak Fast Moving otomatis untuk lorong multi-brand: rak bernomor terbesar, cukup untuk menampung seluruh SKU Fast. */
export function pickAutoFastRacks(slots: Slot[], fastCount: number): number[] {
  const capacity = new Map<number, number>();
  for (const slot of slots) capacity.set(slot.rack, (capacity.get(slot.rack) ?? 0) + 1);
  const racks = [...capacity.keys()].sort((a, b) => b - a);
  const chosen: number[] = [];
  let room = 0;
  for (const rack of racks) {
    if (room >= fastCount) break;
    chosen.push(rack);
    room += capacity.get(rack) ?? 0;
  }
  return chosen.sort((a, b) => a - b);
}

export interface AisleInput { key: string; label: string; rows: WarehouseRow[]; classes: Map<string, SkuInfo>; manualFastRacks?: number[] }

/** Optimasi satu lorong. Hasil berupa simulasi: tidak menulis ke data aktual. */
export function optimizeAisle({ key, label, rows, classes, manualFastRacks }: AisleInput): AisleResult {
  const slots = buildSlots(rows);
  const rackOptions = [...new Set(slots.map(slot => slot.rack))].sort((a, b) => a - b);
  const brands = [...new Set(rows.map(row => row.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  // SKU unik di lorong ini beserta slotnya saat ini.
  const current = new Map<string, Slot>();
  for (const row of rows) if (!current.has(row.sku)) current.set(row.sku, slots.find(slot => slotKey(slot) === slotKey(row))!);
  const infos = [...current.keys()].map(sku => classes.get(sku) ?? { sku, name: sku, brand: '-', soldQty: 0, skuClass: 'nostock' as SkuClass });

  const counts: Record<SkuClass, number> = { fast: 0, medium: 0, slow: 0, nostock: 0 };
  for (const info of infos) counts[info.skuClass]++;

  const mode: 'manual' | 'auto' = brands.length > 1 ? 'auto' : 'manual';
  const fastCount = infos.filter(info => info.skuClass === 'fast').length;
  let shortage = 0;
  let shortageSuggestion = '';
  let fastRacks: number[];
  if (mode === 'auto') {
    fastRacks = pickAutoFastRacks(slots, fastCount);
  } else {
    fastRacks = (manualFastRacks ?? []).filter(rack => rackOptions.includes(rack)).sort((a, b) => a - b);
    if (!fastRacks.length) fastRacks = pickAutoFastRacks(slots, fastCount);
    const capacity = slots.filter(slot => fastRacks.includes(slot.rack)).length;
    if (fastCount > capacity) {
      shortage = fastCount - capacity;
      const overflowRacks = rackOptions.filter(rack => !fastRacks.includes(rack)).sort((a, b) => rackDistance(a, fastRacks) - rackDistance(b, fastRacks));
      shortageSuggestion = `Rak Fast Moving pilihan kurang ${shortage} slot. Alternatif terdekat: ${overflowRacks.slice(0, 3).map(rack => `Rak ${rack}`).join(', ') || 'tidak ada rak lain'}.`;
    }
  }
  if (!fastRacks.length) fastRacks = rackOptions.slice(-1);

  const fastSort = byFastPriority(fastRacks);
  const slowSort = bySlowPriority(fastRacks);
  const farDistance = Math.max(...slots.map(slot => rackDistance(slot.rack, fastRacks)), 0);

  // Tahap validasi awal: kunci SKU yang sudah berada di slot sesuai kelasnya (meminimalkan perpindahan).
  const locked = new Map<string, Slot>();
  const usedSlots = new Set<string>();
  for (const info of infos) {
    const slot = current.get(info.sku)!;
    const fitsFast = (info.skuClass === 'fast' || info.skuClass === 'medium') && fastRacks.includes(slot.rack) && slot.shelving !== 1;
    const fitsSlow = (info.skuClass === 'slow' || info.skuClass === 'nostock') && rackDistance(slot.rack, fastRacks) === farDistance && slot.shelving === 1;
    if (fitsFast || fitsSlow) { locked.set(info.sku, slot); usedSlots.add(slot.key); }
  }

  const freeSlots = slots.filter(slot => !usedSlots.has(slot.key));
  const freeFast = freeSlots.filter(slot => slot.shelving !== 1).sort(fastSort);
  const freeSlow = freeSlots.filter(slot => slot.shelving === 1).sort(slowSort);
  const freeRest: Slot[] = [];

  const assignments = new Map<string, { slot: Slot | null; reason: string }>();
  for (const [sku, slot] of locked) {
    const info = infos.find(item => item.sku === sku)!;
    assignments.set(sku, { slot, reason: info.skuClass === 'fast' || info.skuClass === 'medium' ? 'Tetap — sudah di rak Fast Moving dengan ambalan prioritas' : 'Tetap — sudah di area terjauh ambalan 1' });
  }

  const queue = [...infos].filter(info => !locked.has(info.sku))
    .sort((a, b) => (a.skuClass === 'fast' ? 0 : a.skuClass === 'medium' ? 1 : a.skuClass === 'slow' ? 2 : 3) - (b.skuClass === 'fast' ? 0 : b.skuClass === 'medium' ? 1 : b.skuClass === 'slow' ? 2 : 3) || b.soldQty - a.soldQty || a.sku.localeCompare(b.sku));

  const take = (list: Slot[]) => list.shift();
  for (const info of queue) {
    let slot: Slot | undefined;
    let reason = '';
    if (info.skuClass === 'fast') {
      slot = take(freeFast) ?? take(freeSlow) ?? take(freeRest);
      reason = 'Fast Moving — ditempatkan di rak prioritas dengan ambalan 3>2>4';
    } else if (info.skuClass === 'medium') {
      slot = take(freeFast) ?? take(freeSlow) ?? take(freeRest);
      reason = 'Medium Moving — mengikuti area Fast Moving yang masih efisien';
    } else {
      slot = take(freeSlow) ?? take(freeRest) ?? take(freeFast);
      reason = info.skuClass === 'nostock' ? 'No Stock — dijauhkan ke area terjauh, ambalan 1' : 'Slow Moving — area kurang strategis, ambalan 1 diprioritaskan';
    }
    assignments.set(info.sku, { slot: slot ?? null, reason: slot ? reason : 'Tidak ada slot tersisa' });
  }

  const moves: Move[] = [];
  const unassigned: SkuInfo[] = [];
  let distanceBefore = 0;
  let distanceAfter = 0;
  for (const info of infos) {
    const from = current.get(info.sku)!;
    const target = assignments.get(info.sku)!;
    distanceBefore += rackDistance(from.rack, fastRacks);
    if (!target.slot) {
      unassigned.push(info);
      continue;
    }
    distanceAfter += rackDistance(target.slot.rack, fastRacks);
    const moved = target.slot.key !== from.key;
    moves.push({
      sku: info.sku, name: info.name, brand: info.brand, skuClass: info.skuClass, soldQty: info.soldQty,
      from: coordinateLabel({ ...from, sku: info.sku, name: info.name, brand: info.brand, qty: 0 } as WarehouseRow),
      to: coordinateLabel({ ...target.slot, sku: info.sku, name: info.name, brand: info.brand, qty: 0 } as WarehouseRow),
      fromRack: from.rack, toRack: target.slot.rack, toShelving: target.slot.shelving,
      moved, reason: moved ? target.reason : 'Tetap di lokasi semula',
    });
  }

  return {
    key, label, brands, mode, rackOptions, fastRacks, slots, moves, unassigned,
    shortage, shortageSuggestion, counts,
    usedSlots: assignments.size - unassigned.length,
    distanceBefore, distanceAfter,
  };
}

/** Kelompokkan layout per lorong (aturan sama dengan review rak) lalu optimasi tiap lorong. */
export function optimizeLayout(layoutRows: WarehouseRow[], summaryRows: WarehouseRow[], manualFastRacks: Record<string, number[]> = {}): AisleResult[] {
  const classes = classifySkus(summaryRows, layoutRows);
  return rackReviewGroups(layoutRows).map(group =>
    optimizeAisle({ key: group.key, label: group.label, rows: group.rows, classes, manualFastRacks: manualFastRacks[group.key] })
  );
}

/** Baris sintetis susunan After untuk divisualkan dengan heatmap yang sama seperti Layout Gudang. */
export function afterRows(result: AisleResult, sourceRows: WarehouseRow[]): WarehouseRow[] {
  const bySku = new Map<string, WarehouseRow>();
  for (const row of sourceRows) if (!bySku.has(row.sku)) bySku.set(row.sku, row);
  return result.moves.map(move => {
    const slot = result.slots.find(candidate => coordinateLabel({ ...candidate, sku: move.sku, name: move.name, brand: move.brand, qty: 0 } as WarehouseRow) === move.to)!;
    const source = bySku.get(move.sku);
    return { sku: move.sku, name: move.name, brand: move.brand, location_type: (slot.location_type === 'L' ? 'L' : slot.location_type) as WarehouseRow['location_type'], zone: slot.zone, side: slot.side, rack: slot.rack, shelving: slot.shelving, item_position: slot.item_position, qty: source?.qty ?? move.soldQty };
  });
}

export { zoneAisle };
