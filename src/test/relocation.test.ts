import { describe, expect, it } from 'vitest';
import { buildRelocations, relocationStats } from '@/lib/relocation';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (over: Partial<WarehouseRow>): WarehouseRow => ({ sku: 'X', name: 'Produk X', brand: 'Wardah', location_type: 'D', zone: 'A', side: 'R', rack: 1, shelving: 3, item_position: 1, qty: 10, ...over });

describe('Rekomendasi perpindahan SKU', () => {
  // Ringkasan: SKU-A besar (kelas A), SKU-B menengah, SKU-C nol, SKU-D & SKU-E tidak tercatat.
  const summary: WarehouseRow[] = [
    row({ sku: 'SKU-A', qty: 1000 }),
    row({ sku: 'SKU-B', qty: 100 }),
    row({ sku: 'SKU-C', qty: 0 }),
  ];
  // Layout: rak 1 dengan ambalan 1–4 (ambalan 4 punya 2 posisi item).
  const layout: WarehouseRow[] = [
    row({ sku: 'SKU-A', shelving: 2, item_position: 1, qty: 50 }),
    row({ sku: 'SKU-B', shelving: 3, item_position: 1, qty: 20 }),
    row({ sku: 'SKU-C', shelving: 1, item_position: 1, qty: 5 }),
    row({ sku: 'SKU-D', name: 'Produk D', shelving: 4, item_position: 1, qty: 8 }),
    row({ sku: 'SKU-E', name: 'Produk E', shelving: 4, item_position: 2, qty: 3 }),
  ];

  it('mengelompokkan SKU dari Pareto Ringkasan: A=Tertinggi, lalu Menengah, Terendah', () => {
    const [rack] = buildRelocations(summary, layout);
    const slot = (sku: string) => rack?.slots.find(s => s.sku === sku);
    expect(slot('SKU-A')?.group).toBe('Tertinggi');
    expect(slot('SKU-B')?.group).toBe('Menengah');
    expect(slot('SKU-C')?.group).toBe('Terendah');
    expect(slot('SKU-D')?.group).toBe('Terendah');
  });

  it('mengisi ambalan 3 > 4 > 2 dulu, ambalan 1 paling terakhir', () => {
    const [rack] = buildRelocations(summary, layout);
    const slot = (sku: string) => rack?.slots.find(s => s.sku === sku);
    expect(slot('SKU-A')?.shelving).toBe(3);
    expect(slot('SKU-B')?.shelving).toBe(4);
    expect(slot('SKU-C')?.shelving).toBe(4);
    expect(slot('SKU-D')?.shelving).toBe(2);
    // Ambalan 1 hanya terisi setelah 3, 4, dan 2 penuh.
    expect(slot('SKU-E')?.shelving).toBe(1);
  });

  it('satu posisi item hanya diisi satu SKU', () => {
    const [rack] = buildRelocations(summary, layout);
    const positions = rack?.slots.map(s => `${s.shelving}.${s.itemPosition}`);
    expect(new Set(positions).size).toBe(positions?.length);
  });

  it('SKU yang melebihi kapasitas rak masuk daftar take out, didahulukan yang tanpa sell out', () => {
    const extra = Array.from({ length: 6 }, (_, i) => row({ sku: `SKU-F${i}`, name: `Produk F${i}`, shelving: 2, item_position: 2, qty: 1 }));
    const [rack] = buildRelocations(summary, [...layout, ...extra]);
    expect(rack?.slots.length).toBe(rack?.capacity);
    expect(rack?.takeOut.length).toBeGreaterThan(0);
    expect(rack?.takeOut.every(item => !summary.some(s => s.sku === item.sku && s.qty > 0))).toBe(true);
  });

  it('dalam satu zona, merek fast-moving berdekatan dan SKU satu merek tetap bersama', () => {
    // Dua rak di zona yang sama, masing-masing ambalan 3 dengan 2 posisi.
    const zoneSummary: WarehouseRow[] = [
      row({ sku: 'F1', qty: 500 }), row({ sku: 'F2', qty: 400 }),
      row({ sku: 'S1', qty: 300 }), row({ sku: 'S2', qty: 200 }),
    ];
    const zoneLayout: WarehouseRow[] = [
      // Sengaja selang-seling merek di layout saat ini.
      row({ sku: 'S1', name: 'Slow 1', brand: 'Slow', rack: 1, shelving: 3, item_position: 1 }),
      row({ sku: 'F1', name: 'Fast 1', brand: 'Fast', rack: 1, shelving: 3, item_position: 2 }),
      row({ sku: 'F2', name: 'Fast 2', brand: 'Fast', rack: 2, shelving: 3, item_position: 1 }),
      row({ sku: 'S2', name: 'Slow 2', brand: 'Slow', rack: 2, shelving: 3, item_position: 2 }),
    ];
    const racks = buildRelocations(zoneSummary, zoneLayout);
    const rack1 = racks.find(r => r.rack === 1);
    const rack2 = racks.find(r => r.rack === 2);
    // Merek Fast (total sell out 900) lebih dulu dan mengisi rak 1 secara berurutan.
    expect(rack1?.slots.map(s => s.sku)).toEqual(['F1', 'F2']);
    expect(rack2?.slots.map(s => s.sku)).toEqual(['S1', 'S2']);
  });

  it('merek fast-moving mengisi rak yang bersebelahan lintas sisi, dan rak 0 diisi paling belakang', () => {
    // Zona dengan rak 1 sisi R & L, rak 2 sisi R, dan rak 0 (R & L) — masing-masing 1 posisi.
    const zoneSummary: WarehouseRow[] = [
      row({ sku: 'F1', qty: 500 }), row({ sku: 'F2', qty: 400 }),
      row({ sku: 'S1', qty: 300 }), row({ sku: 'S2', qty: 200 }), row({ sku: 'S3', qty: 100 }),
    ];
    const zoneLayout: WarehouseRow[] = [
      row({ sku: 'F1', name: 'Fast 1', brand: 'Fast', rack: 1, side: 'L', shelving: 3, item_position: 1 }),
      row({ sku: 'S1', name: 'Slow 1', brand: 'Slow', rack: 1, side: 'R', shelving: 3, item_position: 1 }),
      row({ sku: 'F2', name: 'Fast 2', brand: 'Fast', rack: 2, side: 'R', shelving: 3, item_position: 1 }),
      row({ sku: 'S2', name: 'Slow 2', brand: 'Slow', rack: 0, side: 'L', shelving: 3, item_position: 1 }),
      row({ sku: 'S3', name: 'Slow 3', brand: 'Slow', rack: 0, side: 'R', shelving: 3, item_position: 1 }),
    ];
    const racks = buildRelocations(zoneSummary, zoneLayout);
    const slotOf = (rackNum: number, side: string) => racks.find(r => r.rack === rackNum && r.side === side)?.slots.map(s => s.sku);
    // Merek Fast mengisi rak 1 L lalu rak 1 R (bersebelahan), bukan terpencar per sisi.
    expect(slotOf(1, 'L')).toEqual(['F1']);
    expect(slotOf(1, 'R')).toEqual(['F2']);
    expect(slotOf(2, 'R')).toEqual(['S1']);
    // Rak 0 (kedua sisi) diisi paling belakang.
    expect(slotOf(0, 'L')).toEqual(['S2']);
    expect(slotOf(0, 'R')).toEqual(['S3']);
  });

  it('menghitung statistik penempatan dan take out', () => {
    const stats = relocationStats(buildRelocations(summary, layout));
    expect(stats.racks).toBe(1);
    expect(stats.placed).toBe(5);
    expect(stats.byGroup.Tertinggi).toBe(1);
  });
});
