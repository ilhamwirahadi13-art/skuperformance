import { describe, expect, it } from 'vitest';
import { coordinateLabel, mergeRows, rankSkus, rows, summary } from '@/lib/warehouse';

describe('Heatmap download coordinates', () => {
  const base = { sku: 'A', name: 'A', brand: 'Wardah', zone: 'D', side: 'R', rack: 4, shelving: 3, qty: 10 };
  it('builds the full coordinate with the item position as the last number', () => {
    expect(coordinateLabel({ ...base, item_position: 1 })).toBe('DDR-4.3.1');
    expect(coordinateLabel({ ...base, location_type: 'L', item_position: 7 })).toBe('LDR-4.3.7');
  });
  it('omits the final number when the item position is unknown', () => {
    expect(coordinateLabel(base)).toBe('DDR-4.3');
    expect(coordinateLabel({ ...base, item_position: null })).toBe('DDR-4.3');
  });
});

describe('Uploaded warehouse quantities', () => {
  it('keeps identical SKUs at different item positions separate and accumulates only the same position', () => {
    const base = { sku: 'A', name: 'A', brand: 'Wardah', zone: 'A', side: 'L', rack: 8, shelving: 2, qty: 10 };
    const merged = mergeRows([{ ...base, item_position: 4 }], [{ ...base, item_position: 5 }, { ...base, item_position: 4, qty: 3 }]);
    expect(merged.rows).toHaveLength(2);
    expect(merged.rows.find(row => row.item_position === 4)?.qty).toBe(13);
    expect(merged.rows.find(row => row.item_position === 5)?.qty).toBe(10);
    expect(rankSkus(merged.rows)[0]?.qty).toBe(23);
  });
  const ranked = rankSkus(rows);
  it('preserves total quantity when consolidating repeated SKUs', () => {
    expect(summary(ranked).total).toBe(2337978);
    expect(ranked).toHaveLength(573);
  });
  it('ranks the largest quantity first and computes the 80% crossing', () => {
    expect(ranked[0]?.sku).toBe('8993137006521');
    expect(ranked[0]?.qty).toBe(160384);
    expect(summary(ranked).paretoCount).toBe(123);
    expect(ranked[121]?.cumulative).toBeLessThan(80);
    expect(ranked[122]?.cumulative).toBeGreaterThanOrEqual(80);
  });
  it('consolidates duplicate locations instead of counting them as extra products', () => {
    const item = rows[0];
    if (!item) throw new Error('Missing source data');
    const result = rankSkus([{...item, qty: 20}, {...item, qty: 30, side: 'R'}]);
    expect(result[0]?.qty).toBe(50);
    expect(result[0]?.locations).toHaveLength(2);
    expect(result[0]?.contribution).toBe(100);
  });
  it('handles zero quantities without invalid percentages', () => {
    expect(summary(ranked).zero).toBe(83);
    const item = rows[0];
    if (!item) throw new Error('Missing source data');
    expect(rankSkus([{...item, qty: 0}])[0]?.contribution).toBe(0);
  });
});