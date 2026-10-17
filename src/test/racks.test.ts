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
import { rackReviewGroups, storageRackGrid } from '@/lib/racks';
describe('Zone grouping in rack review', () => {
  it('merges zones sharing a leading letter into one aisle with racks 1–10', () => {
    const groups = rackReviewGroups(rows);
    const aisleA = groups.find(group => group.key === 'D-A');
    expect(aisleA?.zones).toEqual(['AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG']);
    expect(aisleA?.label).toBe('A (AA–AG)');
    expect(new Set((aisleA?.rows ?? []).map(row => row.rack))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(groups.map(group => group.key)).toEqual(['D-A', 'D-B', 'D-C', 'D-D', 'D-E', 'D-G', 'S-S', 'S-X', 'S-Y']);
  });
});
describe('Storage rack placement', () => {
  it('starts Storage S on the right and snakes every 7 racks', () => {
    expect(storageRackGrid('S', 'S', 21)).toEqual([[7,6,5,4,3,2,1],[8,9,10,11,12,13,14],[21,20,19,18,17,16,15]]);
    expect(storageRackGrid('S', 'S', 3)).toEqual([[null,null,null,null,3,2,1]]);
  });
  it('snakes Y by 8 starting on the left', () => {
    expect(storageRackGrid('S', 'Y', 16)?.[1]).toEqual([16,15,14,13,12,11,10,9]);
  });
  it('places X right to left in every row of 13', () => {
    const g = storageRackGrid('S', 'X', 26);
    expect(g?.[0]?.[0]).toBe(13); expect(g?.[1]?.[0]).toBe(26); expect(g?.[1]?.[12]).toBe(14);
  });
  it('ignores Display and other zones', () => { expect(storageRackGrid('D', 'S', 7)).toBeNull(); expect(storageRackGrid('S', 'EA', 7)).toBeNull(); });
});
