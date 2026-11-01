import { describe, expect, it } from 'vitest';
import { pickingAfterRows, pickingRows, primePickingShare } from '@/lib/picking-heatmap';
import type { WarehouseRow } from '@/lib/warehouse';

const row = (sku: string, rack: number, qty = 99, shelving = 1, zone = 'AA'): WarehouseRow => ({ sku, name: sku, brand: 'Wardah', zone, side: 'L', rack, shelving, qty, location_type: 'D' });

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

describe('pickingAfterRows', () => {
  it('keeps the same picked pcs per SKU at the recommended position', () => {
    const { full } = pickingAfterRows([row('A', 7, 0, 3)], [row('A', 1)], new Map([['A', 40]]));
    expect(full[0]).toMatchObject({ rack: 7, shelving: 3, qty: 40 });
  });

  it('shows only SKUs from the filtered Before view, in the same aisle', () => {
    const after = [row('A', 1), row('B', 2), row('A', 3, 0, 1, 'BA')];
    const { shown } = pickingAfterRows(after, [row('A', 5)], new Map([['A', 10]]));
    expect(shown.map(r => r.rack)).toEqual([1]);
  });
});

describe('primePickingShare', () => {
  it('measures the share of picking on shelves 3 and 2', () => {
    expect(primePickingShare([row('A', 1, 30, 3), row('B', 1, 10, 2), row('C', 1, 60, 1)])).toBeCloseTo(0.4);
  });
});
