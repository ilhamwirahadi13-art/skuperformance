import { describe, expect, it } from 'vitest';
import { pickingRows } from '@/lib/picking-heatmap';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (sku: string, rack: number, qty = 99): WarehouseRow => ({ sku, name: sku, brand: 'Wardah', zone: 'AA', side: 'L', rack, shelving: 1, qty, location_type: 'D' });

describe('pickingRows', () => {
  it('replaces stock with picked pcs and keeps the layout position', () => {
    const [out] = pickingRows([row('A', 3)], new Map([['A', 120]]));
    expect(out).toMatchObject({ sku: 'A', rack: 3, shelving: 1, qty: 120 });
  });

  it('splits picking evenly when a SKU sits in two locations', () => {
    const out = pickingRows([row('A', 1), row('A', 2)], new Map([['A', 10]]));
    expect(out.map(r => r.qty)).toEqual([5, 5]);
  });

  it('gives zero picking to SKUs not in Kombinasi SKU', () => {
    expect(pickingRows([row('B', 1)], new Map([['A', 10]]))[0]!.qty).toBe(0);
  });

  it('divides by locations in the whole layout even when the view is filtered', () => {
    const all = [row('A', 1), row('A', 2)];
    expect(pickingRows([all[0]!], new Map([['A', 10]]), all)[0]!.qty).toBe(5);
  });
});
