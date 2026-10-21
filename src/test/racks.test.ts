import { describe, expect, it } from 'vitest';
import { rows, type WarehouseRow } from '@/lib/warehouse';
import { rackShelfItems, reviewRacks } from '@/lib/racks';

describe('Rack quantity reviews', () => {
  it('uses the final coordinate number as the physical column, preserving gaps and aligning levels', () => {
    const base = { sku: 'A', name: 'A', brand: 'Wardah', zone: 'A', side: 'L', rack: 8, shelving: 2, qty: 10 };
    const shelves = rackShelfItems([{ ...base, item_position: 4 }, { ...base, item_position: 2 }, { ...base, shelving: 3, item_position: 4 }, { ...base }]);
    expect(shelves[1]?.items.map(item => item.column)).toEqual([2, 4, 5]);
    expect(shelves[0]?.items[0]?.column).toBe(4);
    expect(shelves[1]?.items.at(-1)?.position).toBeNull();
  });
  it('orders levels top to bottom and item positions left to right without inventing legacy positions', () => {
    const base = { sku: 'A', name: 'A', brand: 'Wardah', zone: 'A', side: 'L', rack: 8, shelving: 2, qty: 10 };
    const shelves = rackShelfItems([{ ...base, item_position: 4 }, { ...base, item_position: 2 }, { ...base }, { ...base, shelving: 5, item_position: 1 }]);
    expect(shelves.map(shelf => shelf.level)).toEqual([5, 2]);
    expect(shelves[1]?.items.map(item => item.position)).toEqual([2, 4, null]);
    expect(shelves[1]?.qty).toBe(30);
    expect(shelves[1]?.items[1]?.products[0]?.qty).toBe(10);
  });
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
  const aisleRows: WarehouseRow[] = [
    { sku: 'A', name: 'A', brand: 'Wardah', zone: 'AA', side: 'R', rack: 1, shelving: 1, qty: 5 },
    { sku: 'B', name: 'B', brand: 'Emina', zone: 'AB', side: 'L', rack: 2, shelving: 1, qty: 6 },
    { sku: 'C', name: 'C', brand: 'Wardah', zone: 'AC', side: 'R', rack: 3, shelving: 1, qty: 7 },
    { sku: 'D2', name: 'D', brand: 'Emina', zone: 'EA', side: 'R', rack: 1, shelving: 1, qty: 8 },
  ];
  it('merges zones sharing a leading letter into one aisle so racks run together', () => {
    const groups = rackReviewGroups(aisleRows);
    const aisleA = groups.find(group => group.key === 'D-A');
    expect(aisleA?.zones).toEqual(['AA', 'AB', 'AC']);
    expect(aisleA?.label).toBe('A (AA–AC)');
    expect(new Set((aisleA?.rows ?? []).map(row => row.rack))).toEqual(new Set([1, 2, 3]));
    expect(groups.map(group => group.key)).toEqual(['D-A', 'D-E']);
    expect(groups.find(group => group.key === 'D-E')?.label).toBe('EA');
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
  it('ignores Promotion Storage zones in the storage grid', () => { expect(storageRackGrid('Y', 'N', 7)).toBeNull(); });
});
import { promotionAisleGrid } from '@/lib/racks';
describe('Promotion Storage aisle (zona N & P jadi satu)', () => {
  const promoRows: WarehouseRow[] = [
    { sku: 'A', name: 'A', brand: 'Wardah', location_type: 'Y', zone: 'N', side: 'L', rack: 10, shelving: 1, qty: 5 },
    { sku: 'B', name: 'B', brand: 'Emina', location_type: 'Y', zone: 'P', side: 'L', rack: 7, shelving: 1, qty: 6 },
  ];
  it('renders zone P above zone N, each snaking left to right in rows of 7 split 3 + 4', () => {
    const grid = promotionAisleGrid(promoRows);
    expect(grid?.[0]).toEqual({ zone: 'P', left: [1, 2, 3], right: [4, 5, 6, 7] });
    expect(grid?.[1]).toEqual({ zone: 'N', left: [1, 2, 3], right: [4, 5, 6, 7] });
    expect(grid?.[2]).toEqual({ zone: 'N', left: [null, null, null], right: [null, 10, 9, 8] });
  });
  it('merges zones N & P into one rack-review group', () => {
    const groups = rackReviewGroups(promoRows);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.key).toBe('Y-NP');
    expect(groups[0]?.label).toBe('N & P');
  });
  it('returns null for non-promotion rows', () => { expect(promotionAisleGrid(rows)).toBeNull(); });
});
