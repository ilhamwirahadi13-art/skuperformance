import { describe, expect, it } from 'vitest';
import { applyManualPlacements, capacityReport, normalizeRackConfig, RACK_AREA_M2, rackId, slotCapacity, type RackConfig } from '@/lib/rack-capacity';
import { locationKey } from '@/lib/warehouse';
import type { KoliSlot } from '@/lib/koli-plan';

const koli = (sku: string, shelving: number, count: number, item_position = 1, rack = 1): KoliSlot => ({
  sku, name: sku, brand: 'WARDAH', location_type: 'D', zone: 'A', side: 'L', rack, shelving, item_position, qty: 1,
  coordinate: `DAL-${rack}.${shelving}.${item_position}`, sellOut: count * 24, pcsPerKoli: 24, koli: count, keranjang: 0, status: 'Koli',
});
const size = (sku: string, length_cm: number, width_cm: number, height_cm: number) => ({ sku, name: sku, brand: 'WARDAH', length_cm, width_cm, height_cm });
const config = (extra: Partial<RackConfig> = {}): RackConfig => normalizeRackConfig({ clearance: { 'Non-Conveyor': { 1: 35, 2: 35, 3: 35 }, Conveyor: { 2: 35 } }, ...extra });

describe('master rack configuration', () => {
  it('rak dasar 190 × 60 cm = 1,14 m²', () => {
    expect(RACK_AREA_M2).toBeCloseTo(1.14, 10);
  });

  it('tidak mengasumsikan kapasitas bila ukuran koli belum diisi', () => {
    const result = slotCapacity(koli('A', 1, 3), undefined, config());
    expect(result.status).toBe('Ukuran koli belum diisi');
    expect(result.capacityKoli).toBeNull();
  });

  it('tidak menghitung bila jarak bersih ambalan belum diisi', () => {
    expect(slotCapacity(koli('A', 4, 3), size('A', 30, 20, 20), config()).status).toBe('Jarak bersih belum diisi');
  });

  it('memutar koli bila menghemat panjang rak', () => {
    // 20 × 50 × 30 cm, 6 koli: tanpa putar 6 lajur × 20 = 120 cm; diputar 50 × 20 → 3 baris ke dalam → 2 lajur × 50 = 100 cm.
    const result = slotCapacity(koli('A', 1, 6), size('A', 20, 50, 30), config());
    expect(result.widthCm).toBe(100);
    expect(result.orientation).toEqual({ along: 50, deep: 20, high: 30 });
    expect(result.capacityKoli).toBe(9);
    expect(result.status).toBe('Layak');
  });

  it('koli lebih tinggi dari jarak bersih hanya muat bila boleh dibalik', () => {
    const big = size('A', 30, 30, 40);
    expect(slotCapacity(koli('A', 1, 1), big, config()).status).toBe('Tidak muat');
    expect(slotCapacity(koli('A', 1, 1), big, config({ allowTipping: true })).status).toBe('Tidak muat');
    const flat = size('A', 40, 30, 50);
    expect(slotCapacity(koli('A', 1, 1), flat, config({ allowTipping: true })).status).toBe('Layak');
  });

  it('Conveyor Ambalan 2: depan maksimal 1 koli, sisanya di belakang sesuai ruang', () => {
    const slot = koli('A', 2, 4);
    const result = slotCapacity(slot, size('A', 30, 20, 30), config({ conveyorFrontDepthCm: 25, conveyorRacks: [rackId(slot)] }));
    expect(result.rackType).toBe('Conveyor');
    expect(result.front).toEqual({ koli: 1, depthCm: 25 });
    expect(result.back).toEqual({ koli: 3, depthCm: 35 });
    expect(result.capacityKoli).toBe(10);
  });

  it('ambalan yang terpakai lebih dari 190 cm tidak layak', () => {
    const slots = [koli('A', 1, 3, 1), koli('B', 1, 3, 2)];
    const { shelfCaps } = capacityReport(slots, [size('A', 40, 60, 30), size('B', 40, 60, 30)], config());
    const shelf = [...shelfCaps.values()][0]!;
    expect(shelf.usedCm).toBe(240);
    expect(shelf.remainingCm).toBe(0);
    expect(shelf.status).toBe('Tidak layak');
  });

  it('penempatan manual memindah SKU dan menukar penghuni slot tujuan', () => {
    const a = koli('A', 1, 2, 1), b = koli('B', 3, 5, 2);
    const { slots } = applyManualPlacements([a, b], [{ originKey: locationKey(a), side: 'L', rack: 1, shelving: 3, item_position: 2, koli: 4 }]);
    expect(slots.find(s => s.sku === 'A')).toMatchObject({ shelving: 3, item_position: 2, koli: 4, manual: true });
    expect(slots.find(s => s.sku === 'B')).toMatchObject({ shelving: 1, item_position: 1 });
  });
});
