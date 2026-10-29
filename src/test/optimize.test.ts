import { describe, expect, it } from 'vitest';
import { buildSlots, classifySkus, optimizeAisle, pickAutoFastRacks, SHELF_PRIORITY, type SkuInfo } from '@/lib/optimize';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (sku: string, rack: number, shelving: number, position: number, qty: number, brand = 'Wardah', zone = 'D', side = 'R'): WarehouseRow =>
  ({ sku, name: `Produk ${sku}`, brand, location_type: 'D', zone, side, rack, shelving, item_position: position, qty });

const classesOf = (entries: [string, SkuInfo['skuClass']][]): Map<string, SkuInfo> =>
  new Map(entries.map(([sku, skuClass]) => [sku, { sku, name: `Produk ${sku}`, brand: 'Wardah', soldQty: skuClass === 'fast' ? 100 : skuClass === 'medium' ? 50 : skuClass === 'slow' ? 10 : 0, skuClass }]));

describe('classifySkus', () => {
  it('memakai Pareto ABC dari Ringkasan: A=Fast, B=Medium, C=Slow, stok 0=No Stock', () => {
    const summaryRows: WarehouseRow[] = [
      row('A1', 1, 1, 1, 800), row('B1', 1, 1, 2, 150), row('C1', 1, 1, 3, 50), row('Z1', 1, 1, 4, 0),
    ];
    const map = classifySkus(summaryRows, summaryRows);
    expect(map.get('A1')!.skuClass).toBe('fast');
    expect(map.get('B1')!.skuClass).toBe('medium');
    expect(map.get('C1')!.skuClass).toBe('slow');
    expect(map.get('Z1')!.skuClass).toBe('nostock');
  });

  it('SKU di layout yang tidak tercatat di Ringkasan ditandai No Stock tetapi tetap ada', () => {
    const map = classifySkus([row('A1', 1, 1, 1, 100)], [row('A1', 1, 1, 1, 100), row('GHOST', 2, 1, 1, 5)]);
    expect(map.get('GHOST')!.skuClass).toBe('nostock');
  });
});

describe('buildSlots', () => {
  it('mempertahankan struktur slot existing termasuk perbedaan jumlah slot antar-rak', () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => row(`S${i}`, 1, 3, i + 1, 1)),
      ...Array.from({ length: 6 }, (_, i) => row(`T${i}`, 2, 3, i + 1, 1)),
    ];
    const slots = buildSlots(rows);
    expect(slots.filter(slot => slot.rack === 1)).toHaveLength(10);
    expect(slots.filter(slot => slot.rack === 2)).toHaveLength(6);
  });
});

describe('optimizeAisle', () => {
  const layout = [
    // Rak 8: 4 slot (ambalan 3 & 1, posisi 1-2); rak 1: 4 slot.
    row('F1', 1, 3, 1, 10), row('F2', 1, 3, 2, 10), row('S1', 1, 1, 1, 5), row('N1', 1, 1, 2, 0),
    row('X1', 8, 3, 1, 3), row('X2', 8, 3, 2, 3), row('X3', 8, 1, 1, 2), row('X4', 8, 1, 2, 0),
  ];
  const classes = classesOf([['F1', 'fast'], ['F2', 'fast'], ['S1', 'slow'], ['N1', 'nostock'], ['X1', 'slow'], ['X2', 'slow'], ['X3', 'slow'], ['X4', 'nostock']]);

  it('lorong satu brand: Fast Moving pindah ke rak pilihan manual, ambalan 3 > 2 > 4 > 1', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [8] });
    expect(result.mode).toBe('manual');
    const f1 = result.moves.find(move => move.sku === 'F1')!;
    expect(f1.toRack).toBe(8);
    expect(f1.toShelving).toBe(3);
    expect(f1.moved).toBe(true);
  });

  it('Slow & No Stock dijauhkan ke rak terjauh dan ambalan 1', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [8] });
    for (const sku of ['S1', 'N1']) {
      const move = result.moves.find(item => item.sku === sku)!;
      expect(move.toRack).toBe(1);
      expect(move.toShelving).toBe(1);
    }
  });

  it('tidak ada dua SKU menempati slot yang sama dan struktur slot tidak berubah', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [8] });
    const targets = result.moves.map(move => move.to);
    expect(new Set(targets).size).toBe(targets.length);
    expect(result.slots).toHaveLength(buildSlots(layout).length);
  });

  it('menampilkan kekurangan slot tanpa memaksakan penempatan saat rak pilihan tidak cukup', () => {
    const manyFast = [...layout, row('F3', 2, 3, 1, 8), row('F4', 2, 3, 2, 8)];
    const manyClasses = classesOf([['F1', 'fast'], ['F2', 'fast'], ['F3', 'fast'], ['F4', 'fast'], ['S1', 'slow'], ['N1', 'nostock'], ['X1', 'slow'], ['X2', 'slow'], ['X3', 'slow'], ['X4', 'nostock']]);
    // Rak 8 hanya punya 2 slot non-ambalan-1 yang terkunci prioritas; pilih rak 8 saja untuk 4 SKU Fast.
    const tight = manyFast.filter(item => item.rack !== 2);
    const tightClasses = new Map([...manyClasses].filter(([sku]) => !['F3', 'F4'].includes(sku)));
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: tight, classes: tightClasses, manualFastRacks: [8] });
    expect(result.shortage).toBe(0); // 2 fast muat di rak 8 (2 slot ambalan 3)
    const big = optimizeAisle({ key: 'D-D', label: 'D', rows: manyFast, classes: manyClasses, manualFastRacks: [8] });
    expect(big.shortage).toBeGreaterThan(0);
    expect(big.shortageSuggestion).toContain('Alternatif');
  });

  it('lorong multi-brand: mode otomatis, Fast antarbrand berdekatan di rak bernomor besar', () => {
    const multi = [
      row('E1', 1, 3, 1, 10, 'Emina'), row('E2', 2, 3, 1, 10, 'Emina'),
      row('K1', 5, 3, 1, 10, 'Kahf'), row('K2', 6, 3, 1, 10, 'Kahf'),
      row('Z1', 9, 1, 1, 1, 'Emina'), row('Z2', 10, 1, 1, 1, 'Kahf'),
    ];
    const multiClasses = new Map<string, SkuInfo>([
      ['E1', { sku: 'E1', name: 'E1', brand: 'Emina', soldQty: 90, skuClass: 'fast' }],
      ['E2', { sku: 'E2', name: 'E2', brand: 'Emina', soldQty: 80, skuClass: 'fast' }],
      ['K1', { sku: 'K1', name: 'K1', brand: 'Kahf', soldQty: 70, skuClass: 'fast' }],
      ['K2', { sku: 'K2', name: 'K2', brand: 'Kahf', soldQty: 60, skuClass: 'fast' }],
      ['Z1', { sku: 'Z1', name: 'Z1', brand: 'Emina', soldQty: 0, skuClass: 'nostock' }],
      ['Z2', { sku: 'Z2', name: 'Z2', brand: 'Kahf', soldQty: 0, skuClass: 'nostock' }],
    ]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: multi, classes: multiClasses });
    expect(result.mode).toBe('auto');
    const fastRacks = new Set(result.moves.filter(move => move.skuClass === 'fast').map(move => move.toRack));
    expect(Math.max(...fastRacks) - Math.min(...fastRacks)).toBeLessThanOrEqual(2);
    expect(Math.min(...fastRacks)).toBeGreaterThanOrEqual(9);
  });

  it('SKU No Stock tanpa slot ditandai Unassigned, tidak dihapus', () => {
    const tightLayout = [row('F1', 1, 3, 1, 10), row('N1', 1, 1, 1, 0)];
    const tightClasses = classesOf([['F1', 'fast'], ['N1', 'nostock']]);
    // Hanya 2 slot; kunci N1 tidak berlaku karena rak 1 bukan yang terjauh dari rak Fast (1).
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: tightLayout, classes: tightClasses, manualFastRacks: [1] });
    const total = result.moves.length + result.unassigned.length;
    expect(total).toBe(2);
    for (const info of result.unassigned) expect(info.skuClass).toBe('nostock');
  });
});

describe('pickAutoFastRacks', () => {
  it('memilih rak bernomor terbesar yang cukup menampung SKU Fast', () => {
    const slots = buildSlots([
      ...Array.from({ length: 4 }, (_, i) => row(`A${i}`, 8, 3, i + 1, 1)),
      ...Array.from({ length: 4 }, (_, i) => row(`B${i}`, 9, 3, i + 1, 1)),
      ...Array.from({ length: 4 }, (_, i) => row(`C${i}`, 10, 3, i + 1, 1)),
    ]);
    expect(pickAutoFastRacks(slots, 5)).toEqual([9, 10]);
  });
});

describe('SHELF_PRIORITY', () => {
  it('mengikuti aturan 3 > 2 > 4 > 1', () => {
    expect(SHELF_PRIORITY).toEqual([3, 2, 4, 1]);
  });
});
