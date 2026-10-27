import { describe, expect, it } from 'vitest';
import { filterWarehouse, mergeRows, rankSkus, uniqueZoneAisles, type WarehouseRow } from '@/lib/warehouse';
import { reviewRacks } from '@/lib/racks';

const sample: WarehouseRow[] = [
  { sku: 'A', name: 'A', brand: 'Wardah', zone: 'D', side: 'R', rack: 1, shelving: 1, qty: 40 },
  { sku: 'A', name: 'A', brand: 'Wardah', location_type: 'S', zone: 'D', side: 'R', rack: 1, shelving: 1, qty: 30 },
  { sku: 'B', name: 'B', brand: 'Emina', location_type: 'D', zone: 'D', side: 'R', rack: 1, shelving: 2, qty: 20 },
  { sku: 'C', name: 'C', brand: 'Wardah', location_type: 'S', zone: 'CC', side: 'L', rack: 2, shelving: 1, qty: 10 },
];

describe('Global warehouse filters and separate locations', () => {
  it('keeps Promotion Storage distinct when SKU and physical coordinates match', () => {
    const first = sample[0];
    if (!first) throw new Error('Missing fixture');
    const promotion: WarehouseRow = { ...first, location_type: 'Y', qty: 15 };
    const merged = mergeRows(sample, [promotion]).rows;
    expect(merged).toHaveLength(5);
    expect(filterWarehouse(merged, { location: 'Y' })).toEqual([promotion]);
    expect(filterWarehouse(merged, { location: 'S' })).toHaveLength(2);
    const rack = reviewRacks(merged).find(item => item.key === 'Y-D-R-1');
    expect(rack?.qty).toBe(15);
    expect(rack?.contribution).toBeCloseTo(15 / 115 * 100);
  });
  it('merges Promotion Display (L) into the Display heatmap at identical coordinates', () => {
    const first = sample[0];
    if (!first) throw new Error('Missing fixture');
    const promoDisplay: WarehouseRow = { ...first, location_type: 'L', qty: 12 };
    const merged = mergeRows(sample, [promoDisplay]).rows;
    expect(merged).toHaveLength(5);
    expect(filterWarehouse(merged, { location: 'L' })).toEqual([promoDisplay]);
    const rack = reviewRacks(merged).find(item => item.key === 'D-D-R-1');
    expect(rack?.qty).toBe(72); // 40 + 20 Display dan 12 Promotion Display dalam satu sel heatmap
    expect(reviewRacks(merged).find(item => item.key === 'L-D-R-1')).toBeUndefined();
  });
  it('lists every brand physically present in a rack even under a brand filter', () => {
    const racks = reviewRacks(filterWarehouse(sample, { location: 'D', brand: 'Wardah' }), sample);
    expect(racks[0]?.brands).toEqual(['Emina', 'Wardah']);
    expect(reviewRacks(sample).find(rack => rack.key === 'S-D-R-1')?.brands).toEqual(['Wardah']);
  });
  it('combines location, brand and zone, treating legacy rows as Display', () => {
    expect(filterWarehouse(sample, { location: 'D', brand: 'Wardah', zone: 'D' })).toEqual([sample[0]]);
    expect(filterWarehouse(sample, { location: 'S' })).toHaveLength(2);
    expect(filterWarehouse(sample, { zone: 'CC', brand: 'Emina' })).toHaveLength(0);
    expect(filterWarehouse(sample)).toHaveLength(4);
  });
  it('does not accumulate Storage into Display at identical coordinates', () => {
    const first = sample[0]; const storage = sample[1];
    if (!first || !storage) throw new Error('Missing fixture');
    const result = mergeRows([first], [storage, { ...first, location_type: 'D', qty: 5 }]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]?.qty).toBe(45);
    expect(result.rows[1]?.qty).toBe(30);
  });
  it('ranks scoped quantities with full-dataset contributions', () => {
    const ranked = rankSkus(filterWarehouse(sample, { location: 'S', zone: 'D' }), 100);
    expect(ranked[0]?.qty).toBe(30);
    expect(ranked[0]?.contribution).toBe(30);
    expect(ranked[0]?.locations[0]).toContain('Storage');
  });
  it('keeps rack identities and global / selected-rack denominators stable', () => {
    expect(reviewRacks(sample)).toHaveLength(3);
    const rack = reviewRacks(filterWarehouse(sample, { location: 'D', brand: 'Wardah' }), sample)[0];
    expect(rack?.key).toBe('D-D-R-1');
    expect(rack?.contribution).toBe(40);
    expect(rack?.products[0]?.contribution).toBeCloseTo(40 / 60 * 100);
    expect(rack?.shelves[0]?.contribution).toBeCloseTo(40 / 60 * 100);
  });
  it('filters zones by leading letter so one aisle option covers its sub-zones', () => {
    const aisle: WarehouseRow[] = [
      { sku: 'P', name: 'P', brand: 'Wardah', zone: 'AA', side: 'R', rack: 1, shelving: 1, qty: 5 },
      { sku: 'Q', name: 'Q', brand: 'Emina', zone: 'AB', side: 'L', rack: 2, shelving: 1, qty: 7 },
      { sku: 'R', name: 'R', brand: 'Wardah', zone: 'BA', side: 'R', rack: 1, shelving: 1, qty: 9 },
    ];
    expect(uniqueZoneAisles(aisle)).toEqual(['A', 'B']);
    expect(filterWarehouse(aisle, { zone: 'A' })).toHaveLength(2);
    expect(filterWarehouse(aisle, { zone: 'B' })).toEqual([aisle[2]]);
  });
});