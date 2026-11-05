import { describe, expect, it } from 'vitest';
import { filterRanked, filterWarehouse, rankSkus, uniqueBrands, type WarehouseRow } from '@/lib/warehouse';

const sample: WarehouseRow[] = [
  { sku: 'A1', name: 'Wardah UV Shield', brand: 'Wardah', zone: 'EA', side: 'R', rack: 1, shelving: 1, qty: 70 },
  { sku: 'A2', name: 'Make Over Power Stay', brand: 'Make Over', zone: 'EA', side: 'R', rack: 1, shelving: 2, qty: 20 },
  { sku: 'A3', name: 'Emina Sun SPF', brand: 'Emina', zone: 'EA', side: 'L', rack: 2, shelving: 1, qty: 10 },
];

describe('Brand filter', () => {
  const ranked = rankSkus(sample);

  it('lists every brand once, alphabetically', () => {
    expect(uniqueBrands(sample)).toEqual(['Emina', 'Make Over', 'Wardah']);
  });

  it('keeps full-dataset contributions when a brand is selected', () => {
    const wardah = filterRanked(ranked, { brand: 'Wardah' });
    expect(wardah).toHaveLength(1);
    expect(wardah[0]?.qty).toBe(70);
    expect(wardah[0]?.contribution).toBeCloseTo(70, 8);
  });

  it('combines brand with class and search filters', () => {
    expect(filterRanked(ranked, { brand: 'Wardah', group: 'A' })).toHaveLength(1);
    expect(filterRanked(ranked, { brand: 'Wardah', group: 'C' })).toHaveLength(0);
    expect(filterRanked(ranked, { brand: 'Emina', search: 'sun' })).toHaveLength(1);
    expect(filterRanked(ranked, { brand: 'Emina', search: 'shield' })).toHaveLength(0);
  });

  it('keeps one row per SKU when a brand repeats across locations', () => {
    const first = sample[0];
    if (!first) throw new Error('Missing sample row');
    const duplicated = rankSkus([...sample, { ...first, qty: 30, rack: 3 }]);
    const wardah = filterRanked(duplicated, { brand: 'Wardah' });
    expect(wardah).toHaveLength(1);
    expect(wardah[0]?.qty).toBe(100);
    expect(uniqueBrands(duplicated)).toEqual(['Emina', 'Make Over', 'Wardah']);
  });

  it('shows every SKU when no brand is selected', () => {
    expect(filterRanked(ranked)).toHaveLength(3);
    expect(filterRanked(ranked, { brand: 'all' })).toHaveLength(3);
  });
});

describe('Rack filter', () => {
  it('narrows rows to one rack number and combines with zone', () => {
    expect(filterWarehouse(sample, { rack: '1' }).map(row => row.sku)).toEqual(['A1', 'A2']);
    expect(filterWarehouse(sample, { rack: '2' }).map(row => row.sku)).toEqual(['A3']);
    expect(filterWarehouse(sample, { rack: '99' })).toHaveLength(0);
    expect(filterWarehouse(sample, { zone: 'EA', rack: '1' })).toHaveLength(2);
  });
});
