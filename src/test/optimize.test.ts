import { describe, expect, it } from 'vitest';
import { afterRows, applyStructure, beforeRows, buildSlots, rackStructure, relayoutScope, classifySkus, optimizeAisle, pickAutoFastRacks, SHELF_PRIORITY, type SkuInfo } from '@/lib/optimize';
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

  it('No Stock ditaruh di urutan paling akhir: rak terjauh, ambalan 1', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [8] });
    for (const sku of ['N1', 'X4']) {
      const move = result.moves.find(item => item.sku === sku)!;
      expect(move.toRack).toBe(1);
      expect(move.toShelving).toBe(1);
    }
  });

  it('SKU tetap di merek & zona asalnya; Slow/No Stock di belakang Fast dalam merek itu', () => {
    const mixed = [
      row('W1', 1, 3, 1, 1, 'Wardah', 'DA'), row('W2', 2, 3, 1, 1, 'Wardah', 'DA'),
      row('E1', 5, 3, 1, 1, 'Emina', 'DB'), row('E2', 6, 3, 1, 1, 'Emina', 'DB'),
    ];
    const mixedClasses = new Map<string, SkuInfo>([
      ['W1', { sku: 'W1', name: 'W1', brand: 'Wardah', soldQty: 0, skuClass: 'nostock' }],
      ['W2', { sku: 'W2', name: 'W2', brand: 'Wardah', soldQty: 90, skuClass: 'fast' }],
      ['E1', { sku: 'E1', name: 'E1', brand: 'Emina', soldQty: 5, skuClass: 'slow' }],
      ['E2', { sku: 'E2', name: 'E2', brand: 'Emina', soldQty: 0, skuClass: 'nostock' }],
    ]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: mixed, classes: mixedClasses });
    const at = (sku: string) => result.moves.find(move => move.sku === sku)!;
    expect([at('W1').toRack, at('W2').toRack].sort()).toEqual([1, 2]);
    expect([at('E1').toRack, at('E2').toRack].sort()).toEqual([5, 6]);
    expect(at('W2').to.startsWith('DDA')).toBe(true);
    expect(at('E2').to.startsWith('DDB')).toBe(true);
  });

  it('tidak ada dua SKU menempati slot yang sama dan struktur slot tidak berubah', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [8] });
    const targets = result.moves.map(move => move.to);
    expect(new Set(targets).size).toBe(targets.length);
    expect(result.slots).toHaveLength(buildSlots(layout).length);
  });

  it('menampilkan kekurangan slot tanpa memaksakan penempatan saat rak pilihan tidak cukup', () => {
    // Rak 8 hanya punya 2 slot; 3 SKU Fast → kurang 1 slot, tampilkan alternatif.
    const tightLayout = [row('F1', 1, 3, 1, 10), row('F2', 1, 3, 2, 10), row('F3', 1, 1, 1, 8), row('X1', 8, 3, 1, 3), row('X2', 8, 1, 1, 2)];
    const tightClasses = classesOf([['F1', 'fast'], ['F2', 'fast'], ['F3', 'fast'], ['X1', 'slow'], ['X2', 'slow']]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: tightLayout, classes: tightClasses, manualFastRacks: [8] });
    expect(result.shortage).toBe(1);
    expect(result.shortageSuggestion).toContain('Alternatif');
    // Kelebihan SKU Fast tetap ditempatkan di rak terdekat berikutnya, tidak dipaksakan ke rak penuh.
    const targets = result.moves.map(move => move.to);
    expect(new Set(targets).size).toBe(targets.length);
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
    expect(result.fastRacks).toEqual([5, 6, 9, 10]);
    // Tiap merek tetap di raknya sendiri; No Stock di slot paling belakang merek tersebut.
    // Emina (Fast terbanyak/terlaris) mengisi blok rak dari rak Fast; Kahf blok bersebelahan berikutnya — tidak tercampur.
    const racksOf = (brand: string) => result.moves.filter(item => item.brand === brand).map(item => item.toRack).sort((a, b) => a - b);
    expect(racksOf('Emina')).toEqual([6, 9, 10]);
    expect(racksOf('Kahf')).toEqual([1, 2, 5]);
    expect(result.conflicts).toEqual([]);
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

describe('multi-brand clustering', () => {
  it('merek tidak dipecah ke rak berjauhan dan tidak berbagi rak bila ada slot cadangan', () => {
    const rows = [
      ...[1, 2, 3, 4].flatMap(rack => [1, 2].map(pos => row(`W${rack}${pos}`, rack, 3, pos, 1, rack % 2 ? 'Wardah' : 'Emina'))),
      row('SPARE', 5, 3, 1, 1, 'Wardah'), row('SPARE2', 5, 3, 2, 1, 'Emina'),
      // Slot cadangan: SKU yang sama tercatat di dua slot rak 6.
      row('SPARE', 6, 3, 1, 1, 'Wardah'), row('SPARE', 6, 3, 2, 1, 'Wardah'),
    ];
    const classes = new Map<string, SkuInfo>(rows.map(r => [r.sku, { sku: r.sku, name: r.sku, brand: r.brand, soldQty: r.brand === 'Wardah' ? 50 : 10, skuClass: r.brand === 'Wardah' ? 'fast' : 'slow' }]));
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes });
    const racks = (brand: string) => new Set(result.moves.filter(m => m.brand === brand).map(m => m.toRack));
    const wardah = [...racks('Wardah')].sort(); const emina = [...racks('Emina')].sort();
    expect(wardah.some(rack => emina.includes(rack))).toBe(false);
    expect(Math.max(...wardah) - Math.min(...wardah)).toBe(wardah.length - 1);
    expect(Math.max(...emina) - Math.min(...emina)).toBe(emina.length - 1);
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

describe('sumber data After', () => {
  it('nilai After = sell out Ringkasan, posisi = slot Layout Gudang', () => {
    const layout = [row('F1', 1, 1, 1, 7), row('S1', 2, 3, 1, 9)];
    const classes = new Map<string, SkuInfo>([
      ['F1', { sku: 'F1', name: 'F1', brand: 'Wardah', soldQty: 120, skuClass: 'fast' }],
      ['S1', { sku: 'S1', name: 'S1', brand: 'Wardah', soldQty: 3, skuClass: 'slow' }],
    ]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows: layout, classes, manualFastRacks: [2] });
    const after = afterRows(result, layout);
    expect(after.find(r => r.sku === 'F1')).toMatchObject({ qty: 120, rack: 2, shelving: 3 });
    expect(after.find(r => r.sku === 'S1')).toMatchObject({ qty: 3, rack: 1, shelving: 1 });
    expect(afterRows(result, layout, 'stock').find(r => r.sku === 'F1')!.qty).toBe(7);
    expect(beforeRows(result).find(r => r.sku === 'F1')).toMatchObject({ qty: 120, rack: 1, shelving: 1 });
  });
});

describe('relayoutScope', () => {
  it('zona yang tidak ada di Ringkasan tidak masuk relayout After; L dihitung sebagai rak Display', () => {
    const summary = [row('A', 1, 1, 1, 5, 'Wardah', 'BA')];
    const layout = [
      row('A', 1, 1, 1, 5, 'Wardah', 'BA'),
      { ...row('P', 2, 1, 1, 5, 'Wardah', 'BA'), location_type: 'L' as const },
      row('X', 1, 1, 1, 5, 'Wardah', 'AA'),
    ];
    const { included, excludedZones } = relayoutScope(layout, summary);
    expect(included.map(r => r.sku)).toEqual(['A', 'P']);
    expect(excludedZones).toEqual(['AA']);
  });
});

describe('rak Fast Moving pilihan per merek', () => {
  it('di lorong multi-brand, Fast Moving merek terpilih ditempatkan di rak pilihannya', () => {
    const rows = [
      row('W1', 1, 3, 1, 1, 'Wardah'), row('W2', 2, 3, 1, 1, 'Wardah'),
      row('E1', 9, 3, 1, 1, 'Emina'), row('E2', 10, 3, 1, 1, 'Emina'),
    ];
    const classes = new Map<string, SkuInfo>([
      ['W1', { sku: 'W1', name: 'W1', brand: 'Wardah', soldQty: 5, skuClass: 'fast' }],
      ['W2', { sku: 'W2', name: 'W2', brand: 'Wardah', soldQty: 1, skuClass: 'slow' }],
      ['E1', { sku: 'E1', name: 'E1', brand: 'Emina', soldQty: 90, skuClass: 'fast' }],
      ['E2', { sku: 'E2', name: 'E2', brand: 'Emina', soldQty: 80, skuClass: 'fast' }],
    ]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, brandFastRacks: { Wardah: [10] } });
    expect(result.moves.find(m => m.sku === 'W1')!.toRack).toBe(10);
    expect(result.moves.find(m => m.sku === 'W2')!.toRack).toBe(9);
  });
});

describe('rencana rak per kelas (Wardah: Fast 4-6, Medium 3,2,1, Slow & No Stock 7-10)', () => {
  it('menempatkan tiap kelas di rak rencananya', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`K${i + 1}`, i + 1, 3, 1, 1));
    const classes = new Map<string, SkuInfo>([
      ...['K1', 'K2', 'K3'].map(sku => [sku, { sku, name: sku, brand: 'Wardah', soldQty: 0, skuClass: 'nostock' }] as const),
      ...['K4', 'K5'].map(sku => [sku, { sku, name: sku, brand: 'Wardah', soldQty: 5, skuClass: 'slow' }] as const),
      ...['K6', 'K7', 'K8'].map(sku => [sku, { sku, name: sku, brand: 'Wardah', soldQty: 50, skuClass: 'medium' }] as const),
      ...['K9', 'K10'].map(sku => [sku, { sku, name: sku, brand: 'Wardah', soldQty: 100, skuClass: 'fast' }] as const),
    ] as [string, SkuInfo][]);
    const plan = { Wardah: { fast: [4, 5, 6], medium: [3, 2, 1], slow: [7, 8, 9, 10] } };
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, brandClassRacks: plan });
    const rackOf = (sku: string) => result.moves.find(m => m.sku === sku)!.toRack;
    for (const sku of ['K9', 'K10']) expect([4, 5, 6]).toContain(rackOf(sku));
    expect(['K6', 'K7', 'K8'].map(rackOf).sort()).toEqual([1, 2, 3]);
    for (const sku of ['K1', 'K2', 'K3', 'K4', 'K5']) expect([4, 5, 6, 7, 8, 9, 10]).toContain(rackOf(sku));
    // Slow diisi lebih dulu dari No Stock mulai rak 7.
    expect(['K4', 'K5'].map(rackOf).sort()).toEqual([7, 8]);
    // Rak 7-10 hanya 4 slot: 1 No Stock meluber ke rak kosong terdekat (rak 6) dan dicatat sebagai konflik.
    expect(['K1', 'K2', 'K3'].map(rackOf).sort((a, b) => a - b)).toEqual([6, 9, 10]);
    expect(result.conflicts.some(text => text.includes('Slow Moving & No Stock'))).toBe(true);
  });
});

describe('setting manual ambalan & urutan', () => {
  it('rak 3 dari 3 ambalan diubah menjadi 4 ambalan: slot After mengikuti setting, rak lain tetap', () => {
    const rows = [
      ...[1, 2, 3].flatMap(level => [1, 2].map(pos => row(`R3-${level}${pos}`, 3, level, pos, 1))),
      row('R1', 1, 1, 1, 1),
    ];
    expect(rackStructure(rows, 'D|D|R|3')).toEqual([2, 2, 2]);
    const classes = classesOf(rows.map(item => [item.sku, 'fast']));
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, structure: { 'D|D|R|3': [2, 2, 2, 2] } });
    const rack3 = result.slots.filter(slot => slot.rack === 3);
    expect(rack3).toHaveLength(8);
    expect(rack3.some(slot => slot.shelving === 4)).toBe(true);
    expect(result.slots.filter(slot => slot.rack === 1)).toHaveLength(1);
    expect(result.currentSlots.filter(slot => slot.rack === 3)).toHaveLength(6);
    // Semua SKU mendapat slot dan tidak ada slot ganda.
    expect(result.unassigned).toHaveLength(0);
    const targets = result.moves.map(move => move.to);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('mengurangi urutan item: SKU yang tidak kebagian slot menjadi Unassigned, tidak dihapus', () => {
    const rows = [row('A', 1, 1, 1, 1), row('B', 1, 1, 2, 1), row('C', 1, 1, 3, 0)];
    const classes = classesOf([['A', 'fast'], ['B', 'medium'], ['C', 'nostock']]);
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, structure: { 'D|D|R|1': [2] } });
    expect(result.slots).toHaveLength(2);
    expect(result.unassigned.map(info => info.sku)).toEqual(['C']);
  });

  it('applyStructure tidak mengubah apa pun tanpa setting', () => {
    const slots = buildSlots([row('A', 1, 1, 1, 1)]);
    expect(applyStructure(slots, {})).toBe(slots);
  });
});

describe('penempatan manual SKU', () => {
  const rows = [row('A', 1, 3, 1, 1), row('B', 1, 3, 2, 1), row('C', 2, 1, 1, 0)];
  const classes = classesOf([['A', 'fast'], ['B', 'medium'], ['C', 'nostock']]);

  it('SKU dipasang di rak, ambalan dan urutan pilihan; SKU di slot itu bertukar tempat', () => {
    const auto = optimizeAisle({ key: 'D-D', label: 'D', rows, classes });
    const cAuto = auto.moves.find(m => m.sku === 'C')!.to;
    const holderSku = auto.moves.find(m => m.toRack === 1 && m.toShelving === 3 && m.toSlot.item_position === 1)!.sku;
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, pins: { C: { unit: 'D|D|R|1', shelving: 3, position: 1 } } });
    const c = result.moves.find(m => m.sku === 'C')!;
    expect(c).toMatchObject({ toRack: 1, toShelving: 3, reason: 'Penempatan manual pengguna' });
    expect(c.toSlot.item_position).toBe(1);
    expect(result.moves.find(m => m.sku === holderSku)!.to).toBe(cAuto);
    const targets = result.moves.map(m => m.to);
    expect(new Set(targets).size).toBe(3);
    expect(result.unassigned).toHaveLength(0);
  });

  it('slot yang tidak ada di lorong tidak diterapkan dan dicatat sebagai konflik', () => {
    const result = optimizeAisle({ key: 'D-D', label: 'D', rows, classes, pins: { C: { unit: 'D|D|R|9', shelving: 3, position: 1 } } });
    expect(result.moves.find(m => m.sku === 'C')!.reason).not.toBe('Penempatan manual pengguna');
    expect(result.conflicts.some(text => text.includes('Penempatan manual C'))).toBe(true);
  });
});
