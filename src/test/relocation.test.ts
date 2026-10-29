import { describe, expect, it } from 'vitest';
import { buildRelocations, relocationStats } from '@/lib/relocation';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (over: Partial<WarehouseRow>): WarehouseRow => ({ sku: 'X', name: 'Produk X', brand: 'Wardah', location_type: 'D', zone: 'A', side: 'R', rack: 1, shelving: 3, item_position: 1, qty: 10, ...over });

describe('Rekomendasi perpindahan SKU', () => {
  // Ringkasan: SKU-A besar (kelas A), SKU-B menengah, SKU-C nol, SKU-D tidak tercatat.
  const summary: WarehouseRow[] = [
    row({ sku: 'SKU-A', qty: 1000 }),
    row({ sku: 'SKU-B', qty: 100 }),
    row({ sku: 'SKU-C', qty: 0 }),
  ];
  // Layout: rak 1 dengan ambalan 1–4, masing-masing 2 posisi item.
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
  });

  it('menempatkan Tertinggi/Menengah di ambalan 3 > 4 > 2 dan Terendah di ambalan 1', () => {
    const [rack] = buildRelocations(summary, layout);
    const slot = (sku: string) => rack?.slots.find(s => s.sku === sku);
    expect(slot('SKU-A')?.shelving).toBe(3);
    expect(slot('SKU-B')?.shelving).toBe(4);
    // SKU-C qty 0 di Ringkasan dan SKU-D tidak tercatat: keduanya tanpa sell out → Terendah → ambalan 1.
    expect(slot('SKU-C')?.group).toBe('Terendah');
    expect(slot('SKU-C')?.shelving).toBe(1);
    expect(slot('SKU-D')?.group).toBe('Terendah');
    // Ambalan 1 sudah terisi SKU-C, jadi SKU-D meluber ke ambalan berikutnya dari bawah.
    expect(slot('SKU-D')?.shelving).toBe(2);
  });

  it('satu posisi item hanya diisi satu SKU', () => {
    const [rack] = buildRelocations(summary, layout);
    const positions = rack?.slots.map(s => `${s.shelving}.${s.itemPosition}`);
    expect(new Set(positions).size).toBe(positions?.length);
  });

  it('SKU yang melebihi kapasitas rak masuk daftar take out', () => {
    // Kapasitas: ambalan 1,2,3,4 masing-masing 2 posisi = 8; tambah SKU sampai penuh.
    const extra = Array.from({ length: 6 }, (_, i) => row({ sku: `SKU-F${i}`, name: `Produk F${i}`, shelving: 2, item_position: 2, qty: 1 }));
    const [rack] = buildRelocations(summary, [...layout, ...extra]);
    expect(rack?.slots.length).toBe(rack?.capacity);
    expect(rack?.takeOut.length).toBeGreaterThan(0);
    // Yang di-take out adalah yang tanpa sell out.
    expect(rack?.takeOut.every(item => !summary.some(s => s.sku === item.sku && s.qty > 0))).toBe(true);
  });

  it('menghitung statistik penempatan dan take out', () => {
    const stats = relocationStats(buildRelocations(summary, layout));
    expect(stats.racks).toBe(1);
    expect(stats.placed).toBe(5);
    expect(stats.byGroup.Tertinggi).toBe(1);
  });
});
