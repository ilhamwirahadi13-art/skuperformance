import { coordinateLabel, locationKey, physicalLocation, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import type { PackSize } from '@/lib/pack-sizes';
import { koliVolume, sizeClasses, type KoliSize, type SizeClass } from '@/lib/koli-sizes';
import { normalizeSellOutSettings } from '@/lib/sell-out-settings';

/** Conveyor Ambalan 2 punya area Depan dan Belakang terpisah. */
export type ShelfArea = 'Depan' | 'Belakang';
export type KoliStatus = 'Koli' | 'Keranjang' | 'Tanpa isi koli' | 'Tanpa sell out';
export type KoliSlot = WarehouseRow & { coordinate: string; sellOut: number; sellOutDay?: number; sellOutMonth?: number; pcsPerKoli: number | null; koli: number; keranjang: number; status: KoliStatus; from?: string; originKey?: string; volume?: number | null; sizeClass?: SizeClass | null; manual?: boolean; area?: ShelfArea | null };
export type KoliShelf = { key: string; label: string; location_type: string; zone: string; side: string; rack: number; shelving: number; koli: number; keranjang: number; sellOut: number; slots: KoliSlot[] };

/** Sell out adalah angka satu bulan (30 hari); satu hari ada 4 shift dan rak di-replenish setiap shift. */
export const SELL_OUT_DAYS = 30;
export const SHIFTS_PER_DAY = 4;
/** Sell out per hari antara 80% dan 120% isi satu koli ("mendekati 1 koli") dihitung tepat 1 koli. */
export const NEAR_KOLI_MIN = 0.8;
export const NEAR_KOLI_MAX = 1.2;
/** ÷ 4 shift hanya untuk SKU yang per harinya lebih dari 2 koli; hasilnya tidak pernah di bawah 2 koli. */
export const SHIFT_SPLIT_FROM_KOLI = 2;

export type KoliNeed = { status: KoliStatus; koli: number; keranjang: number; pcs: number };
/**
 * Kebutuhan satu SKU dari sell out per hari (sell out bulan ÷ 30):
 * - di bawah 80% isi koli → 1 keranjang (pcs per hari, tidak dibagi 4 shift);
 * - 80–120% isi koli → 1 koli; sampai 2 koli → 2 koli (tidak dibagi 4 shift);
 * - lebih dari 2 koli per hari → ÷ 4 shift = pcs per shift, ÷ pcs per koli dibulatkan ke atas, minimal 2 koli.
 */
export function koliNeed(daily: number, perKoli: number | null, replenishments: number = SHIFTS_PER_DAY): KoliNeed {
  const eps = 1e-9;
  if (!(daily > eps)) return { status: 'Tanpa sell out', koli: 0, keranjang: 0, pcs: 0 };
  const dayPcs = Math.ceil(daily - eps);
  if (!perKoli || perKoli <= 0) return { status: 'Tanpa isi koli', koli: 0, keranjang: 0, pcs: dayPcs };
  const k = daily / perKoli;
  if (k < NEAR_KOLI_MIN - eps) return { status: 'Keranjang', koli: 0, keranjang: 1, pcs: dayPcs };
  if (k <= NEAR_KOLI_MAX + eps) return { status: 'Koli', koli: 1, keranjang: 0, pcs: dayPcs };
  if (k <= SHIFT_SPLIT_FROM_KOLI + eps) return { status: 'Koli', koli: SHIFT_SPLIT_FROM_KOLI, keranjang: 0, pcs: dayPcs };
  const shift = Math.ceil(daily / normalizeSellOutSettings({ replenishments }).replenishments - eps);
  return { status: 'Koli', koli: Math.max(SHIFT_SPLIT_FROM_KOLI, Math.ceil(shift / perKoli - eps)), keranjang: 0, pcs: shift };
}

/**
 * Ringkasan sell-out (per bulan) ÷ 30 hari = sell out per hari, applied to Layout Gudang slots with `koliNeed`.
 * - A SKU in several layout slots gets its total split by each slot's layout stock
 *   (evenly when the SKU has no layout stock), using the full layout so filters never change shares.
 * - `sellOut` = undivided source share for baskets, daily/shift need for koli; `sellOutDay` = exact daily share.
 *   SKUs without pcs per koli are flagged, not guessed.
 */
export function planKoli(layoutRows: WarehouseRow[], summaryRows: WarehouseRow[], packs: PackSize[], days: number = SELL_OUT_DAYS, replenishments: number = SHIFTS_PER_DAY): KoliSlot[] {
  const divisors = normalizeSellOutSettings({ days, replenishments });
  const sellOut = new Map<string, number>();
  for (const row of summaryRows) sellOut.set(row.sku, (sellOut.get(row.sku) ?? 0) + row.qty);
  const pcs = new Map(packs.map(pack => [pack.sku, pack.pcs_per_koli]));
  const bySku = new Map<string, WarehouseRow[]>();
  for (const row of layoutRows) bySku.set(row.sku, [...(bySku.get(row.sku) ?? []), row]);

  const month = new Map<string, number>();
  for (const [sku, slots] of bySku) {
    const monthly = Math.max(0, sellOut.get(sku) ?? 0);
    const stock = slots.reduce((sum, row) => sum + Math.max(0, row.qty), 0);
    slots.forEach(row => month.set(locationKey(row), stock > 0 ? monthly * Math.max(0, row.qty) / stock : monthly / slots.length));
  }

  return layoutRows.map(row => {
    const monthly = month.get(locationKey(row)) ?? 0;
    const daily = monthly / divisors.days;
    const perKoli = pcs.get(row.sku) ?? null;
    const need = koliNeed(daily, perKoli, divisors.replenishments);
    return { ...row, coordinate: coordinateLabel(row), sellOut: need.status === 'Keranjang' ? Math.ceil(monthly - 1e-9) : need.pcs, sellOutDay: daily, sellOutMonth: monthly, pcsPerKoli: perKoli, koli: need.koli, keranjang: need.keranjang, status: need.status };
  });
}

/** Total koli and keranjang per shelving (ambalan), in physical order. */
export function koliPerShelf(slots: KoliSlot[]): KoliShelf[] {
  const map = new Map<string, KoliShelf>();
  for (const slot of slots) {
    const type = slot.location_type ?? 'D';
    const key = [type, slot.zone, slot.side, slot.rack, slot.shelving].join('|');
    const shelf = map.get(key) ?? { key, label: `${type}${slot.zone}${slot.side}-${slot.rack}.${slot.shelving}`, location_type: type, zone: slot.zone, side: slot.side, rack: slot.rack, shelving: slot.shelving, koli: 0, keranjang: 0, sellOut: 0, slots: [] };
    shelf.koli += slot.koli; shelf.keranjang += slot.keranjang; shelf.sellOut += slot.sellOut; shelf.slots.push(slot);
    map.set(key, shelf);
  }
  return [...map.values()]
    .map(shelf => ({ ...shelf, slots: shelf.slots.sort((a, b) => (a.item_position ?? 999) - (b.item_position ?? 999) || a.sku.localeCompare(b.sku)) }))
    .sort((a, b) => a.location_type.localeCompare(b.location_type) || a.zone.localeCompare(b.zone) || a.side.localeCompare(b.side) || a.rack - b.rack || a.shelving - b.shelving);
}

export type ShelfKind = 'Koli' | 'Keranjang' | 'Netral' | 'Campur';
export type KoliMove = { sku: string; name: string; brand: string; status: KoliStatus; from: string; to: string };
export type KoliSeparation = { after: KoliSlot[]; moves: KoliMove[]; shelfKinds: Map<string, ShelfKind>; conflicts: string[]; unplaced: KoliSlot[] };

/** One physical shelf: zones sharing a leading letter are one aisle; Display and Promotion Display share racks. */
export const physicalShelfKey = (row: WarehouseRow) => [physicalLocation(row.location_type), zoneAisle(row.zone), row.side, row.rack, row.shelving].join('|');
export const koliAisleKey = (row: WarehouseRow) => [physicalLocation(row.location_type), zoneAisle(row.zone)].join('|');

const category = (slot: KoliSlot) => slot.status === 'Koli' ? 'Koli' : slot.status === 'Keranjang' ? 'Keranjang' : null;

/** Kind of a shelf from what it holds: Campur when koli and keranjang SKUs share it. */
export function shelfKind(slots: KoliSlot[]): ShelfKind {
  const koli = slots.some(slot => slot.status === 'Koli');
  const keranjang = slots.some(slot => slot.status === 'Keranjang');
  return koli && keranjang ? 'Campur' : koli ? 'Koli' : keranjang ? 'Keranjang' : 'Netral';
}

/**
 * Simulation: every shelf holds only Koli SKUs or only Keranjang SKUs.
 * Works per aisle and location type; slot structure never changes, SKUs only swap slots.
 * A shelf keeps the kind most of its SKUs already have (ties → Koli); empty shelves are
 * converted only when a kind lacks capacity. SKUs on the wrong kind of shelf first swap with
 * each other, then with SKUs that have no koli data/sell out, always the nearest slot first.
 */
export function separateKoli(slots: KoliSlot[]): KoliSeparation {
  const after: KoliSlot[] = [];
  const unplaced: KoliSlot[] = [];
  const moves: KoliMove[] = [];
  const conflicts: string[] = [];
  const shelfKinds = new Map<string, ShelfKind>();
  const aisles = new Map<string, KoliSlot[]>();
  for (const slot of slots) aisles.set(koliAisleKey(slot), [...(aisles.get(koliAisleKey(slot)) ?? []), slot]);

  for (const [aisle, members] of aisles) {
    const shelves = new Map<string, KoliSlot[]>();
    for (const slot of members) shelves.set(physicalShelfKey(slot), [...(shelves.get(physicalShelfKey(slot)) ?? []), slot]);
    const kind = new Map<string, 'Koli' | 'Keranjang' | 'Netral'>();
    for (const [key, list] of shelves) {
      const k = list.filter(slot => slot.status === 'Koli').length, b = list.filter(slot => slot.status === 'Keranjang').length;
      kind.set(key, k === 0 && b === 0 ? 'Netral' : k >= b ? 'Koli' : 'Keranjang');
    }
    const need = { Koli: members.filter(slot => slot.status === 'Koli').length, Keranjang: members.filter(slot => slot.status === 'Keranjang').length };
    const cap = (type: string) => [...shelves].filter(([key]) => kind.get(key) === type).reduce((sum, [, list]) => sum + list.length, 0);
    for (const [type, other] of [['Koli', 'Keranjang'], ['Keranjang', 'Koli']] as const) {
      while (cap(type) < need[type]) {
        const count = (list: KoliSlot[]) => list.filter(slot => slot.status === type).length;
        const netral = [...shelves].filter(([key]) => kind.get(key) === 'Netral').sort((a, b) => b[1].length - a[1].length)[0];
        const spare = cap(other) - need[other];
        const borrowed = [...shelves].filter(([key, list]) => kind.get(key) === other && list.length <= spare)
          .sort((a, b) => count(b[1]) - count(a[1]) || a[1].length - b[1].length)[0];
        const pick = netral ?? borrowed;
        if (!pick) break;
        kind.set(pick[0], type);
      }
    }

    // Positions keep their place; occupants swap.
    const positions = members.map(slot => ({ slot, shelf: physicalShelfKey(slot), occupant: slot }));
    const wrong = (p: (typeof positions)[number]) => { const c = category(p.occupant); return c !== null && kind.get(p.shelf) !== c; };
    const distance = (a: KoliSlot, b: KoliSlot) => Math.abs(a.rack - b.rack) * 10 + (a.side === b.side ? 0 : 5) + Math.abs(a.shelving - b.shelving) + Math.abs((a.item_position ?? 0) - (b.item_position ?? 0)) / 100;
    const swap = (moverType: 'Koli' | 'Keranjang', partner: (p: (typeof positions)[number]) => boolean) => {
      for (const p of positions) {
        if (!wrong(p) || category(p.occupant) !== moverType) continue;
        let best: (typeof positions)[number] | undefined, bestDistance = Infinity;
        for (const q of positions) {
          if (q === p || kind.get(q.shelf) !== moverType || !partner(q)) continue;
          const d = distance(p.slot, q.slot);
          if (d < bestDistance) { best = q; bestDistance = d; }
        }
        if (best) [p.occupant, best.occupant] = [best.occupant, p.occupant];
      }
    };
    swap('Koli', q => wrong(q) && category(q.occupant) === 'Keranjang');
    swap('Keranjang', q => wrong(q) && category(q.occupant) === 'Koli');
    swap('Koli', q => category(q.occupant) === null);
    swap('Keranjang', q => category(q.occupant) === null);
    // Never leave a mixed shelf: SKUs that still don't fit are taken off the shelf and listed.
    const left = new Set(positions.filter(wrong));
    if (left.size) conflicts.push(`${aisle.replace('|', ' · Zona ')}: ${left.size} SKU tidak muat di ambalan sejenis — dikeluarkan dari ambalan agar tidak campur, perlu ambalan tambahan.`);

    for (const p of positions) {
      const target = p.slot, sku = p.occupant;
      if (left.has(p)) { unplaced.push({ ...sku, from: sku.coordinate, originKey: locationKey(sku) }); continue; }
      const moved = { ...sku, location_type: target.location_type ?? 'D', zone: target.zone, side: target.side, rack: target.rack, shelving: target.shelving, item_position: target.item_position ?? null };
      const coordinate = coordinateLabel(moved);
      after.push({ ...moved, coordinate, from: sku.coordinate, originKey: locationKey(sku) });
      if (target !== sku) moves.push({ sku: sku.sku, name: sku.name, brand: sku.brand, status: sku.status, from: sku.coordinate, to: coordinate });
    }
    for (const key of shelves.keys()) shelfKinds.set(key, shelfKind(positions.filter(p => p.shelf === key && !left.has(p)).map(p => p.occupant)));
  }
  return { after, moves, shelfKinds, conflicts, unplaced };
}

/** Shelf priority for koli size: the largest koli fill ambalan 3 first, then 2, then 4, then 1. */
export const SIZE_SHELF_PRIORITY = [3, 2, 4, 1];
const shelfRank = (shelving: number) => { const index = SIZE_SHELF_PRIORITY.indexOf(shelving); return index === -1 ? SIZE_SHELF_PRIORITY.length + shelving : index; };

/**
 * Simulation after separation: within each aisle and location type, Koli SKUs that have a recorded
 * koli size swap among the existing Koli slots so the largest koli sit on ambalan 3 > 2 > 4 > 1
 * (nearest rack first). Keranjang SKUs, SKUs without a size and slot structure stay unchanged, and
 * because Koli SKUs only trade Koli slots no shelf ever mixes koli and keranjang.
 */
export function arrangeBySize(slots: KoliSlot[], sizes: KoliSize[]): KoliSlot[] {
  const volume = new Map(sizes.map(size => [size.sku, koliVolume(size)]));
  const classes = sizeClasses(sizes);
  const tag = (slot: KoliSlot): KoliSlot => ({ ...slot, volume: volume.get(slot.sku) ?? null, sizeClass: classes.get(slot.sku) ?? null });
  const pools = new Map<string, number[]>();
  slots.forEach((slot, index) => {
    if (slot.status !== 'Koli' || !volume.has(slot.sku)) return;
    pools.set(koliAisleKey(slot), [...(pools.get(koliAisleKey(slot)) ?? []), index]);
  });
  const out = slots.map(tag);
  for (const indices of pools.values()) {
    const places = [...indices].sort((a, b) => {
      const x = slots[a]!, y = slots[b]!;
      return shelfRank(x.shelving) - shelfRank(y.shelving) || x.rack - y.rack || x.side.localeCompare(y.side) || x.zone.localeCompare(y.zone) || (x.item_position ?? 999) - (y.item_position ?? 999);
    });
    const occupants = [...indices].map(index => slots[index]!).sort((a, b) => volume.get(b.sku)! - volume.get(a.sku)! || a.sku.localeCompare(b.sku));
    places.forEach((place, n) => {
      const target = slots[place]!, sku = occupants[n]!;
      const moved = { ...sku, location_type: target.location_type ?? 'D', zone: target.zone, side: target.side, rack: target.rack, shelving: target.shelving, item_position: target.item_position ?? null };
      out[place] = tag({ ...moved, coordinate: coordinateLabel(moved), from: sku.from ?? sku.coordinate, originKey: sku.originKey ?? locationKey(sku) });
    });
  }
  return out;
}
