import { describe, expect, it } from 'vitest';
import { rows } from '@/lib/warehouse';
import { reviewRacks } from '@/lib/racks';

describe('Rack quantity reviews', () => {
  const racks = reviewRacks(rows);
  it('preserves all quantities across the 20 rack locations', () => {
    expect(racks).toHaveLength(20);
    expect(racks.reduce((sum, rack) => sum + rack.qty, 0)).toBe(2337978);
  });
  it('identifies the highest quantity rack and uses the complete dataset denominator', () => {
    expect(racks[0]?.key).toBe('D-EA-R-5');
    expect(racks[0]?.qty).toBe(243228);
    expect(racks[0]?.contribution).toBeCloseTo(243228 / 2337978 * 100, 8);
  });
  it('keeps rack 4 separate by side and sums its shelves correctly', () => {
    const rack = racks.find(item => item.key === 'D-EA-L-4');
    expect(rack?.qty).toBe(235843);
    expect(rack?.shelves.find(item => item.level === 3)?.qty).toBe(160384);
    expect(rack?.shelves.reduce((sum, shelf) => sum + shelf.qty, 0)).toBe(235843);
  });
  it('consolidates repeated SKUs within a rack without merging other racks', () => {
    const item = rows[0];
    if (!item) throw new Error('Missing source data');
    const result = reviewRacks([{ ...item, qty: 20 }, { ...item, qty: 30, shelving: 2 }, { ...item, qty: 50, rack: 1 }]);
    const rack = result.find(row => row.rack === 4);
    expect(rack?.products).toHaveLength(1);
    expect(rack?.products[0]?.qty).toBe(50);
    expect(rack?.products[0]?.contribution).toBe(100);
    expect(rack?.contribution).toBe(50);
  });
});