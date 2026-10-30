import { coordinateLabel, locationKey, type WarehouseRow } from '@/lib/warehouse';
import type { PackSize } from '@/lib/pack-sizes';

export type KoliStatus = 'Koli' | 'Keranjang' | 'Tanpa isi koli' | 'Tanpa sell out';
export type KoliSlot = WarehouseRow & { coordinate: string; sellOut: number; pcsPerKoli: number | null; koli: number; keranjang: number; status: KoliStatus };
export type KoliShelf = { key: string; label: string; location_type: string; zone: string; side: string; rack: number; shelving: number; koli: number; keranjang: number; sellOut: number; slots: KoliSlot[] };

/**
 * Ringkasan sell-out ÷ pcs per koli, applied to Layout Gudang slots.
 * - A SKU in several layout slots gets its Ringkasan total split by each slot's layout stock
 *   (evenly when the SKU has no layout stock), using the full layout so filters never change shares.
 * - Share below one koli → 1 keranjang; otherwise koli rounded up.
 */
export function planKoli(layoutRows: WarehouseRow[], summaryRows: WarehouseRow[], packs: PackSize[]): KoliSlot[] {
  const sellOut = new Map<string, number>();
  for (const row of summaryRows) sellOut.set(row.sku, (sellOut.get(row.sku) ?? 0) + row.qty);
  const pcs = new Map(packs.map(pack => [pack.sku, pack.pcs_per_koli]));
  const bySku = new Map<string, WarehouseRow[]>();
  for (const row of layoutRows) bySku.set(row.sku, [...(bySku.get(row.sku) ?? []), row]);

  const share = new Map<string, number>();
  for (const [sku, slots] of bySku) {
    const total = sellOut.get(sku) ?? 0;
    const stock = slots.reduce((sum, row) => sum + Math.max(0, row.qty), 0);
    const exact = slots.map(row => stock > 0 ? total * Math.max(0, row.qty) / stock : total / slots.length);
    // Largest remainder: whole pcs per slot that still add up to the Ringkasan total.
    const whole = exact.map(Math.floor);
    let left = Math.round(total - whole.reduce((a, b) => a + b, 0));
    exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest || a.index - b.index)
      .forEach(({ index }) => { if (left > 0) { whole[index]! += 1; left--; } });
    slots.forEach((row, index) => share.set(locationKey(row), whole[index] ?? 0));
  }

  return layoutRows.map(row => {
    const qty = share.get(locationKey(row)) ?? 0;
    const perKoli = pcs.get(row.sku) ?? null;
    const base = { ...row, coordinate: coordinateLabel(row), sellOut: qty, pcsPerKoli: perKoli, koli: 0, keranjang: 0 };
    if (qty <= 0) return { ...base, status: 'Tanpa sell out' as const };
    if (!perKoli) return { ...base, status: 'Tanpa isi koli' as const };
    if (qty < perKoli) return { ...base, keranjang: 1, status: 'Keranjang' as const };
    return { ...base, koli: Math.ceil(qty / perKoli), status: 'Koli' as const };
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
