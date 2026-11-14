import { describe, expect, it } from 'vitest';
import { comboResultRows, missingRows, planComboPacking, productSeries } from '@/lib/combo-relocation';
import { planKoli } from '@/lib/koli-plan';
import { DEFAULT_RACK_CONFIG, layoutShelfCounts } from '@/lib/rack-capacity';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (sku: string, name: string, rack = 2, shelving = 1): WarehouseRow => ({ sku, name, brand: 'Wardah', location_type: 'D', zone: 'AA', side: 'R', rack, shelving, item_position: 1, qty: 10 });
function run(items: WarehouseRow[], needs: Record<string, number>) {
  // Structure-only rows have no independent SKU: repeated source positions are consolidated by the planner.
  const first = items[0];
  if (!first) throw new Error('Test requires products');
  const layout = [...items, ...[1, 2].flatMap(rack => [1, 2, 3, 4].map(level => ({ ...first, rack, shelving: level, qty: 0 })))];
  const summary = Object.entries(needs).map(([sku, qty]) => ({ ...row(sku, sku), qty }));
  const packs = items.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, pcs_per_koli: 10 }));
  // Explicit shares avoid duplicate source coordinates overwriting the synthetic daily need.
  const shares = new Map<string, number>();
  for (const item of layout) shares.set(item.sku, (shares.get(item.sku) ?? 0) + 1);
  const koliSlots = planKoli(layout, summary, packs, 1).map(item => ({ ...item, sellOutDay: (needs[item.sku] ?? 0) / (shares.get(item.sku) ?? 1), sellOutMonth: (needs[item.sku] ?? 0) / (shares.get(item.sku) ?? 1) }));
  return planComboPacking(layout, [], { koliSlots, sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout), active: new Set(Object.keys(needs)) });
}

describe('Rack-first fill and gift series', () => {
  it('takes out sell-out 0 then 1, retaining higher-selling baskets despite gift and series order', () => {
    const layout = Array.from({ length: 12 }, (_, i) => ({ ...row(`S${i}`, i < 2 ? 'NFS A series' : 'Z retail', 1, 4), item_position: i + 1 }));
    const summary = layout.map((item, i) => ({ ...item, qty: i }));
    const packs = layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, pcs_per_koli: 100 }));
    const result = planComboPacking(layout, [], { koliSlots: planKoli(layout, summary, packs, 1), sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout) });
    expect(result.after.map(slot => slot.sku).sort()).toEqual(layout.slice(2).map(item => item.sku).sort());
    expect(missingRows(comboResultRows(result)).noShelf.map(item => [item.sku, item.comboQtyMonth])).toEqual([['S0', 0], ['S1', 1]]);
  });
  it('retains the six highest-selling koli SKUs when only six coordinates exist', () => {
    const layout = Array.from({ length: 8 }, (_, i) => ({ ...row(`K${i}`, `K${i}`, 1, 3), item_position: i + 1 }));
    const summary = layout.map((item, i) => ({ ...item, qty: 10 + i }));
    const packs = layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, pcs_per_koli: 10 }));
    const result = planComboPacking(layout, [], { koliSlots: planKoli(layout, summary, packs, 1), sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: new Map([['D|A|R|1', 4]]) });
    expect(result.after.map(slot => slot.sku)).toEqual(['K7', 'K6', 'K5', 'K4', 'K3', 'K2']);
    expect(missingRows(comboResultRows(result)).noShelf.map(item => [item.sku, item.comboQtyMonth])).toEqual([['K0', 10], ['K1', 11]]);
  });
  it('tops up higher sell-out first while reserving a place for the lower SKU on the same shelf', () => {
    const layout = [row('A', 'A', 1, 3), row('B', 'B', 1, 2)];
    const packs = layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, pcs_per_koli: 10 }));
    const koliSlots = planKoli(layout, layout.map(item => ({ ...item, qty: item.sku === 'A' ? 20 : 160 })), packs, 1);
    const result = planComboPacking(layout, [{ key: 'AB', brand: 'Wardah', source: 'Afinitas', label: 'A + B', skus: ['A', 'B'], po: 10 }], {
      koliSlots, sizes: layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, length_cm: 60, width_cm: 47.5, height_cm: 30 })),
      config: DEFAULT_RACK_CONFIG, layoutShelves: new Map([['D|A|R|1', 4]]),
    });
    const unit = result.units.find(u => u.sku === 'B');
    expect(unit?.slots).toHaveLength(1);
    expect(unit?.slots[0]).toMatchObject({ shelving: 3, koli: 3 });
    expect(result.units.find(u => u.sku === 'A')?.slots[0]).toMatchObject({ shelving: 3, koli: 1 });
    expect(unit?.unplacedKoli).toBe(0);
    expect(result.shelves.get('D|A|R|1|2')?.pieces).toHaveLength(0);
  });
  it('gives all four koli SKUs a place even when the first SKU needs the whole shelf', () => {
    const layout = ['A', 'B', 'C', 'D'].map((sku, i) => ({ ...row(sku, sku, 1, 3), item_position: i + 1 }));
    const packs = layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, pcs_per_koli: 10 }));
    const result = planComboPacking(layout, [], {
      koliSlots: planKoli(layout, layout.map(item => ({ ...item, qty: item.sku === 'A' ? 160 : 10 })), packs, 1),
      sizes: layout.map(item => ({ sku: item.sku, name: item.name, brand: item.brand, length_cm: 60, width_cm: 47.5, height_cm: 30 })),
      config: DEFAULT_RACK_CONFIG, layoutShelves: new Map([['D|A|R|1', 4]]),
    });
    expect(result.after.map(slot => [slot.sku, slot.koli, slot.sellOut])).toEqual([['A', 1, 10], ['B', 1, 10], ['C', 1, 10], ['D', 1, 10]]);
    expect(comboResultRows(result).filter(item => item.after === '—')).toHaveLength(0);
    expect(result.report.shelfCaps.get('D|A|R|1|3')?.usedCm).toBe(190);
  });
  it('preserves all gift qty without the day or replenishment divisor', () => {
    const layout = [row('GIFT', 'NFS Hydra Rose', 1, 4)];
    const packs = [{ sku: 'GIFT', name: 'NFS Hydra Rose', brand: 'Wardah', pcs_per_koli: 10 }];
    const result = planComboPacking(layout, [], {
      koliSlots: planKoli(layout, [{ ...layout[0], ...row('GIFT', 'NFS Hydra Rose', 1, 4), qty: 12000 }], packs, 30, 4),
      sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout), replenishments: 4,
    });
    expect(comboResultRows(result)[0]).toMatchObject({ comboQty: 12000, koliStatus: 'Keranjang' });
  });
  it('fills koli at 3 then 2 then 4, never 1, before moving to the next rack', () => {
    const items = Array.from({ length: 25 }, (_, i) => row(`K${String(i).padStart(2, '0')}`, `K${i}`));
    const result = run(items, Object.fromEntries(items.map(item => [item.sku, 10])));
    expect(items.slice(0, 18).map(item => result.units.find(u => u.sku === item.sku)?.slots[0]?.shelving)).toEqual([...Array(6).fill(3), ...Array(6).fill(2), ...Array(6).fill(4)]);
    expect(result.units.find(u => u.sku === 'K12')?.slots[0]?.rack).toBe(1);
    expect(result.units.find(u => u.sku === 'K18')?.slots[0]).toMatchObject({ rack: 2, shelving: 3 });
    expect(result.units.find(u => u.sku === 'K24')?.slots[0]).toMatchObject({ rack: 2, shelving: 2 });
    expect(result.after.filter(slot => slot.status === 'Koli' && slot.shelving === 1)).toHaveLength(0);
  });

  it('fills gift level 4 then 1 of the same rack and keeps shelves gift-only while gifts remain', () => {
    const items = Array.from({ length: 21 }, (_, i) => row(`G${String(i).padStart(2, '0')}`, 'NFS Hydra Rose 5ml'));
    const result = run([...items, row('LOW', 'Hydra Rose regular')], { LOW: 1 });
    expect(items.slice(0, 10).map(item => result.units.find(u => u.sku === item.sku)?.slots[0]?.shelving)).toEqual(Array(10).fill(4));
    expect(items.slice(10, 20).map(item => result.units.find(u => u.sku === item.sku)?.slots[0]?.shelving)).toEqual(Array(10).fill(1));
    for (const shelf of result.shelves.values()) {
      if (shelf.rack === 1 && (shelf.shelving === 4 || shelf.shelving === 1)) expect(shelf.pieces.every(p => p.unit.name.includes('NFS'))).toBe(true);
    }
    expect(result.units.find(u => u.sku === 'G20')?.slots[0]).toMatchObject({ rack: 1, shelving: 2 });
    expect(result.units.every(u => u.slots[0]?.rack === 1)).toBe(true);
  });

  it('allows low sell-out items to fill a gift shelf only after all gifts have been placed', () => {
    const result = run([row('G1', 'GWP Hydra Rose'), row('G2', 'NFS Hydra Rose'), row('LOW', 'Hydra Rose retail'), row('FAST', 'Everyday Foundation')], { LOW: 1, FAST: 10 });
    const giftShelf = result.shelves.get('D|A|R|1|4');
    expect(giftShelf?.pieces.map(p => p.unit.sku)).toEqual(['G1', 'G2', 'LOW']);
    expect(result.units.find(u => u.sku === 'FAST')?.slots[0]?.shelving).toBe(3);
    expect(giftShelf?.pieces.every(p => p.unit.kind === 'Keranjang')).toBe(true);
  });

  it('keeps interleaved GWP/NFS of the same series adjacent', () => {
    const result = run([row('A', 'GWP Hydra Rose 5ml'), row('B', 'NFS UV Shield 10ml'), row('C', 'NFS Hydra Rose 10ml'), row('D', 'GWP UV Shield 5ml')], {});
    expect(result.shelves.get('D|A|R|1|4')?.pieces.map(p => p.unit.sku)).toEqual(['A', 'C', 'B', 'D']);
    expect(productSeries('Wardah NFS Hydra Rose 5ml', 'Wardah')).toBe('hydra rose');
  });

  it('uses baskets for NFS/GWP even when their daily sell out qualifies for koli', () => {
    const result = run([row('GIFT', 'GWP Hydra Rose')], { GIFT: 100 });
    const unit = result.units.find(u => u.sku === 'GIFT');
    expect(unit?.kind).toBe('Keranjang');
    expect(unit?.koli).toBe(0);
    expect(unit?.need).toBe(100);
    expect(unit?.slots[0]?.shelving).toBe(4);
    expect(unit?.slots[0]?.sellOut).toBe(100);
  });

  it('uses every level for low-selling baskets and fills the first rack before the next', () => {
    const items = Array.from({ length: 41 }, (_, i) => row(`LOW${String(i).padStart(2, '0')}`, 'Low retail'));
    const result = run(items, Object.fromEntries(items.map(item => [item.sku, 1])));
    expect(result.after).toHaveLength(41);
    expect(result.after.filter(slot => slot.rack === 1)).toHaveLength(40);
    expect(result.units.find(u => u.sku === 'LOW20')?.slots[0]).toMatchObject({ rack: 1, shelving: 2 });
    expect(result.units.find(u => u.sku === 'LOW30')?.slots[0]).toMatchObject({ rack: 1, shelving: 3 });
    expect(result.units.find(u => u.sku === 'LOW40')?.slots[0]).toMatchObject({ rack: 2, shelving: 4 });
  });

  it('places all koli before gifts or low-selling baskets can occupy remaining shelves', () => {
    const koli = Array.from({ length: 19 }, (_, i) => row(`K${String(i).padStart(2, '0')}`, `K${i}`));
    const result = run([...koli, row('GIFT', 'GWP Hydra Rose'), row('LOW', 'Low retail')], { ...Object.fromEntries(koli.map(item => [item.sku, 10])), LOW: 1 });
    expect(result.units.find(u => u.sku === 'K18')?.slots[0]).toMatchObject({ rack: 2, shelving: 3 });
    expect(result.units.find(u => u.sku === 'GIFT')?.slots[0]).toMatchObject({ rack: 1, shelving: 1 });
    expect(result.units.every(u => u.slots.length === 1)).toBe(true);
    for (const shelf of result.shelves.values()) expect(new Set(shelf.pieces.map(p => p.unit.kind)).size).toBeLessThanOrEqual(1);
  });
});