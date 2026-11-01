import { describe, expect, it } from 'vitest';
import { applyManualPlacements, capacityReport, DEFAULT_RACK_CONFIG, layoutShelfCounts, normalizeRackConfig, RACK_AREA_M2, rackId, shelfClearance, slotCapacity, type RackConfig } from '@/lib/rack-capacity';
import { locationKey } from '@/lib/warehouse';
import type { KoliSlot, ShelfArea } from '@/lib/koli-plan';

const koli = (sku: string, shelving: number, count: number, item_position = 1, rack = 1, area: ShelfArea | null = null): KoliSlot => ({
  sku, name: sku, brand: 'WARDAH', location_type: 'D', zone: 'A', side: 'L', rack, shelving, item_position, qty: 1, area,
  coordinate: `DAL-${rack}.${shelving}.${item_position}`, sellOut: count * 24, pcsPerKoli: 24, koli: count, keranjang: 0, status: 'Koli',
});
const size = (sku: string, length_cm: number, width_cm: number, height_cm: number) => ({ sku, name: sku, brand: 'WARDAH', length_cm, width_cm, height_cm });
const conveyor = (extra: Partial<RackConfig> = {}): RackConfig => normalizeRackConfig({ ...DEFAULT_RACK_CONFIG, racks: { [rackId(koli('X', 1, 1))]: { type: 'Conveyor' } }, ...extra });
const layout4 = layoutShelfCounts([1, 2, 3, 4].map(shelving => koli('L', shelving, 1)));

describe('master rack configuration', () => {
  it('rak dasar 190 × 60 cm = 1,14 m²', () => {
    expect(RACK_AREA_M2).toBeCloseTo(1.14, 10);
  });

  it('Non-Conveyor: 3 ambalan 52 cm, 4 ambalan 37 cm, 5 ambalan 27 cm', () => {
    const at = (shelves: number) => shelfClearance(koli('A', 1, 1), normalizeRackConfig({ racks: { [rackId(koli('A', 1, 1))]: { type: 'Non-Conveyor', shelves } } }), new Map());
    expect([at(3), at(4), at(5)]).toEqual([52, 37, 27]);
  });

  it('Non-Conveyor tanpa pengaturan memakai jumlah ambalan dari layout', () => {
    expect(shelfClearance(koli('A', 2, 1), DEFAULT_RACK_CONFIG, layout4)).toBe(37);
  });

  it('Conveyor: A1 27, A2 Depan 20, A2 Belakang 40, A3 27, A4 27 cm', () => {
    const c = conveyor();
    expect([shelfClearance(koli('A', 1, 1), c, layout4), shelfClearance(koli('A', 2, 1), c, layout4, 'Depan'), shelfClearance(koli('A', 2, 1), c, layout4, 'Belakang'), shelfClearance(koli('A', 3, 1), c, layout4), shelfClearance(koli('A', 4, 1), c, layout4)]).toEqual([27, 20, 40, 27, 27]);
  });

  it('aturan kedua tipe tidak tercampur: Non-Conveyor Ambalan 2 tidak punya area Depan/Belakang', () => {
    const result = slotCapacity(koli('A', 2, 4), size('A', 30, 20, 15), DEFAULT_RACK_CONFIG, layout4);
    expect(result.rackType).toBe('Non-Conveyor');
    expect(result.clearanceCm).toBe(37);
    expect(result.front).toBeUndefined();
  });

  it('tidak mengasumsikan kapasitas bila ukuran koli belum diisi', () => {
    const result = slotCapacity(koli('A', 1, 3), undefined, DEFAULT_RACK_CONFIG, layout4);
    expect(result.status).toBe('Ukuran koli belum diisi');
    expect(result.capacityKoli).toBeNull();
  });

  it('panjang rak 190 cm dibagi L koli, lebar rak 60 cm dibagi P koli', () => {
    // P 20 × L 50 × T 30 cm, 6 koli, jarak bersih 37: 60 ÷ 20 = 3 ke dalam, 190 ÷ 50 = 3 lajur → 2 lajur × 50 = 100 cm.
    const result = slotCapacity(koli('A', 1, 6), size('A', 20, 50, 30), DEFAULT_RACK_CONFIG, layout4);
    expect(result.widthCm).toBe(100);
    expect(result.orientation).toEqual({ along: 50, deep: 20, high: 30 });
    expect(result.capacityKoli).toBe(9);
    expect(result.status).toBe('Layak');
  });

  it('Conveyor Ambalan 2: Depan maksimal 1 koli, sisanya di Belakang sesuai dimensi koli', () => {
    const result = slotCapacity(koli('A', 2, 4), size('A', 30, 20, 15), conveyor(), layout4);
    expect(result.rackType).toBe('Conveyor');
    expect(result.front).toMatchObject({ koli: 1, clearanceCm: 20, depthCm: 30 });
    // Belakang 40 cm × (60 − 30) cm: 1 ke dalam (P 30) × 2 tumpuk per lajur → 3 koli = 2 lajur × L 20 = 40 cm.
    expect(result.back).toMatchObject({ koli: 3, clearanceCm: 40, depthCm: 30, widthCm: 40 });
    expect(result.status).toBe('Layak');
  });

  it('Conveyor Ambalan 2 Depan lebih dari 1 koli melebihi kapasitas', () => {
    const result = slotCapacity(koli('A', 2, 2, 1, 1, 'Depan'), size('A', 30, 20, 15), conveyor(), layout4);
    expect(result.status).toBe('Melebihi kapasitas');
    expect(result.capacityKoli).toBe(1);
  });

  it('koli lebih tinggi dari Depan 20 cm masuk Belakang semuanya', () => {
    const result = slotCapacity(koli('A', 2, 2), size('A', 30, 20, 30), conveyor(), layout4);
    expect(result.front?.koli).toBe(0);
    expect(result.back?.koli).toBe(2);
  });

  it('ambalan yang terpakai lebih dari 190 cm tidak layak', () => {
    const slots = [koli('A', 1, 3, 1), koli('B', 1, 3, 2)];
    const { shelfCaps } = capacityReport(slots, [size('A', 40, 60, 30), size('B', 40, 60, 30)], DEFAULT_RACK_CONFIG, layout4);
    const shelf = [...shelfCaps.values()][0]!;
    // L 60 cm sepanjang rak: 3 lajur × 60 cm per SKU → 360 cm.
    expect(shelf.usedCm).toBe(360);
    expect(shelf.remainingCm).toBe(0);
    expect(shelf.status).toBe('Tidak layak');
  });

  it('Conveyor Ambalan 2 menghitung area Depan dan Belakang terpisah', () => {
    const slots = [koli('A', 2, 1, 1, 1, 'Depan'), koli('B', 2, 2, 2, 1, 'Belakang')];
    const { shelfCaps } = capacityReport(slots, [size('A', 30, 20, 15), size('B', 30, 20, 15)], conveyor(), layout4);
    const shelf = [...shelfCaps.values()][0]!;
    expect(shelf.areas?.depan.usedCm).toBe(20);
    expect(shelf.areas?.belakang.usedCm).toBe(20);
  });

  it('penempatan manual memindah SKU dan menukar penghuni slot tujuan', () => {
    const a = koli('A', 1, 2, 1), b = koli('B', 3, 5, 2);
    const { slots } = applyManualPlacements([a, b], [{ originKey: locationKey(a), sku: 'A', rackType: 'Non-Conveyor', location_type: 'D', aisle: 'A', side: 'L', rack: 1, shelving: 3, area: null, item_position: 2, koli: 4 }]);
    expect(slots.find(s => s.sku === 'A')).toMatchObject({ shelving: 3, item_position: 2, koli: 4, manual: true });
    expect(slots.find(s => s.sku === 'B')).toMatchObject({ shelving: 1, item_position: 1 });
  });
});

describe('ukuran koli default', () => {
  it('26 × 18 × 16 cm di rak 4 ambalan (37 cm): 190 ÷ 18 = 10 lajur, 60 ÷ 26 = 2 ke dalam, 37 ÷ 16 = 2 tumpuk → 40 koli', () => {
    const result = slotCapacity(koli('A', 1, 4), size('A', 26, 18, 16), DEFAULT_RACK_CONFIG, layout4);
    expect(result.orientation).toEqual({ along: 18, deep: 26, high: 16 });
    expect(result.capacityKoli).toBe(40);
    expect(result.widthCm).toBe(18);
  });

  it('uses 26 × 18 × 16 cm when a SKU has no koli size', async () => {
    const { capacityReport } = await import('@/lib/rack-capacity');
    const slot = koli('A', 1, 3);
    const { slotCaps } = capacityReport([slot], [], DEFAULT_RACK_CONFIG, layout4);
    const cap = slotCaps.get(slot)!;
    expect(cap.status).not.toBe('Ukuran koli belum diisi');
    expect(cap.capacityKoli).not.toBeNull();
    expect(cap.note).toContain('26 × 18 × 16');
  });
});
