import { describe, expect, it } from 'vitest';
import type { WarehouseRow } from '@/lib/warehouse';
import { comboGroups, planComboRelocation, type ComboGroup } from '@/lib/combo-relocation';
import type { ComboDataset } from '@/lib/sku-combo';

const slot = (sku: string, rack: number, shelving: number, item_position: number, brand = 'Wardah', location_type: WarehouseRow['location_type'] = 'D'): WarehouseRow =>
  ({ sku, name: sku, brand, location_type, zone: 'AA', side: 'L', rack, shelving, item_position, qty: 10 });
const group = (skus: string[], po = 100, brand = 'WARDAH'): ComboGroup => ({ key: skus.join('+'), brand, source: 'Pareto 80%', label: skus.join(' + '), skus, po });

describe('Rekomendasi perpindahan dari kombinasi SKU', () => {
  it('collects every SKU of a combination on one shelf by swapping positions', () => {
    const layout = [slot('A', 1, 3, 1), slot('X', 1, 3, 2), slot('B', 5, 1, 1)];
    const { results, moves } = planComboRelocation(layout, [group(['A', 'B'])]);
    expect(results[0]?.status).toBe('Dipindah');
    expect(moves.find(m => m.sku === 'B')).toMatchObject({ from: 'DAAL-5.1.1', to: 'DAAL-1.3.2' });
    expect(moves.find(m => m.sku === 'X')).toMatchObject({ from: 'DAAL-1.3.2', to: 'DAAL-5.1.1' });
  });

  it('only swaps with a SKU of the same brand', () => {
    const layout = [slot('A', 1, 3, 1), slot('X', 1, 3, 2, 'Emina'), slot('B', 5, 1, 1)];
    const { results, moves } = planComboRelocation(layout, [group(['A', 'B'])]);
    expect(moves).toHaveLength(0);
    expect(results[0]?.status).toBe('Sebagian');
  });

  it('reports a combination already on one shelf without moves', () => {
    const { results, moves } = planComboRelocation([slot('A', 1, 3, 1), slot('B', 1, 3, 2)], [group(['A', 'B'])]);
    expect(results[0]?.status).toBe('Sudah satu ambalan');
    expect(moves).toHaveLength(0);
  });

  it('keeps an earlier (higher PO) combination locked in place', () => {
    const layout = [slot('A', 1, 3, 1), slot('B', 1, 3, 2), slot('C', 5, 1, 1)];
    const { moves } = planComboRelocation(layout, [group(['A', 'B'], 200), group(['B', 'C'], 50)]);
    expect(moves.some(m => m.sku === 'A' || m.sku === 'B')).toBe(false);
  });

  it('never mixes Display and Storage locations', () => {
    const layout = [slot('A', 1, 3, 1), slot('X', 1, 3, 2), slot('B', 5, 1, 1, 'Wardah', 'S')];
    const { moves } = planComboRelocation(layout, [group(['A', 'B'])]);
    expect(moves).toHaveLength(0);
  });

  it('uses both Pareto 80% combinations and affinity pairs, merging duplicates', () => {
    const data = {
      combos: [
        { brand: 'WARDAH', scope: 'Semua PO', rank: 1, kombinasi: 'a + b', kode_sku: 'A + B', jumlah_sku: 2, po: 90, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Pareto 80%' },
        { brand: 'WARDAH', scope: 'Semua PO', rank: 2, kombinasi: 'c', kode_sku: 'C', jumlah_sku: 1, po: 80, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Pareto 80%' },
        { brand: 'WARDAH', scope: 'Semua PO', rank: 3, kombinasi: 'c + d', kode_sku: 'C + D', jumlah_sku: 2, po: 5, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Ekor >95%' },
      ],
      pairs: [
        { brand: 'WARDAH', scope: 'Semua PO', pair: 'A|B', sku_a: 'B', sku_b: 'A', nama_a: 'b', nama_b: 'a', po_bersama: 95, support: 0, conf_a_ke_b: 0, conf_b_ke_a: 0, lift: 0 },
        { brand: 'WARDAH', scope: 'Semua PO', pair: 'E|F', sku_a: 'E', sku_b: 'F', nama_a: 'e', nama_b: 'f', po_bersama: 40, support: 0, conf_a_ke_b: 0, conf_b_ke_a: 0, lift: 0 },
      ],
    } as unknown as ComboDataset;
    const groups = comboGroups(data, 'Semua PO');
    expect(groups.map(g => [g.skus.slice().sort().join('+'), g.source])).toEqual([['A+B', 'Pareto 80% + Afinitas'], ['E+F', 'Afinitas']]);
  });
});

describe('Heatmap Before → After kombinasi', () => {
  it('labels every layout slot: moved in, swapped, already on one shelf, or not included', () => {
    const layout = [slot('A', 1, 3, 1), slot('X', 1, 3, 2), slot('B', 5, 1, 1), slot('C', 2, 3, 1), slot('D', 2, 3, 2), slot('Z', 9, 1, 1)];
    const { outcomes, after } = planComboRelocation(layout, [group(['A', 'B']), group(['C', 'D'], 50)]);
    expect(outcomes).toHaveLength(layout.length);
    expect(after[1]?.sku).toBe('B');
    expect(outcomes[1]).toMatchObject({ kind: 'Dipindah', from: 2 });
    expect(outcomes[2]).toMatchObject({ kind: 'Tukar posisi', from: 1 });
    expect(outcomes[0]?.kind).toBe('Sudah satu ambalan');
    expect(outcomes[3]).toMatchObject({ kind: 'Sudah satu ambalan', group: 'C + D' });
    expect(outcomes[5]).toMatchObject({ kind: 'Tidak termasuk', from: 5 });
  });
});

describe('Koli dari qty Kombinasi SKU', () => {
  it('divides combination qty by pcs per koli, rounding up, and uses a basket below one koli', async () => {
    const { planKoli } = await import('@/lib/koli-plan');
    const { comboSkuQtyRows } = await import('@/lib/combo-relocation');
    const data = { sku: [
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'A', qty: 30 },
      { brand: 'Semua brand', scope: 'Semua PO', sku: 'A', qty: 30 },
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'B', qty: 5 },
      { brand: 'WARDAH', scope: 'Multi SKU', sku: 'B', qty: 99 },
    ] } as unknown as ComboDataset;
    const slots = planKoli([slot('A', 1, 3, 1), slot('B', 1, 3, 2)], comboSkuQtyRows(data, 'Semua PO'), [{ sku: 'A', pcs_per_koli: 12 }, { sku: 'B', pcs_per_koli: 12 }] as never, 1);
    expect(slots[0]).toMatchObject({ status: 'Koli', koli: 3, sellOut: 30 });
    expect(slots[1]).toMatchObject({ status: 'Keranjang', keranjang: 1, koli: 0, sellOut: 5 });
  });
});

describe('SKU tanpa kombinasi / sell out ke rak paling akhir', () => {
  it('swaps idle SKUs in front racks with active SKUs from the last racks, within brand and aisle', () => {
    const layout = [slot('IDLE', 1, 3, 1), slot('ACT', 9, 3, 1), slot('OTHER', 10, 3, 1, 'Emina')];
    const { outcomes, after, moves } = planComboRelocation(layout, [], new Map(), { active: new Set(['ACT', 'OTHER']) });
    expect(after.map(r => r.sku)).toEqual(['ACT', 'IDLE', 'OTHER']);
    expect(outcomes[1]?.kind).toBe('Ke rak akhir');
    expect(outcomes[0]?.kind).toBe('Maju ke depan');
    expect(moves.find(m => m.sku === 'IDLE')).toMatchObject({ from: 'DAAL-1.3.1', to: 'DAAL-9.3.1' });
  });

  it('puts idle SKUs on ambalan 1 of the last rack after shelves 3 > 2 > 4', () => {
    const layout = [slot('IDLE', 5, 3, 1), slot('ACT', 5, 1, 1)];
    const { after } = planComboRelocation(layout, [], new Map(), { active: new Set(['ACT']) });
    expect(after.map(r => r.sku)).toEqual(['ACT', 'IDLE']);
  });

  it('never moves SKUs locked by a combination', () => {
    const layout = [slot('A', 1, 3, 1), slot('B', 1, 3, 2), slot('ACT', 9, 3, 1)];
    const { after } = planComboRelocation(layout, [group(['A', 'B'])], new Map(), { active: new Set(['ACT']) });
    expect(after.map(r => r.sku)).toEqual(['A', 'B', 'ACT']);
  });
});
