import { describe, expect, it } from 'vitest';
import { mergePackSizes, parsePackRecords, toKoli } from '@/lib/pack-sizes';

describe('pcs per koli', () => {
  it('reads template columns and keeps the last row of a duplicated SKU', () => {
    const { rows, errors } = parsePackRecords([
      { sku: 'A1', name: 'Produk A', brand: 'WARDAH', pcs_per_koli: 24 },
      { 'Kode SKU': 'A1', 'Pcs per koli': '36' },
    ]);
    expect(errors).toEqual([]);
    expect(rows).toEqual([{ sku: 'A1', name: 'A1', brand: '-', pcs_per_koli: 36 }]);
  });

  it('skips rows whose pcs per koli is not a whole number above 0', () => {
    const { rows, errors } = parsePackRecords([{ sku: 'A', pcs_per_koli: 0 }, { sku: 'B', pcs_per_koli: '2,5' }, { sku: 'C', pcs_per_koli: 12 }]);
    expect(rows.map(row => row.sku)).toEqual(['C']);
    expect(errors).toHaveLength(2);
  });

  it('upload replaces uploaded SKUs and keeps all others', () => {
    const result = mergePackSizes(
      [{ sku: 'A', name: 'A', brand: '-', pcs_per_koli: 10 }, { sku: 'B', name: 'B', brand: '-', pcs_per_koli: 20 }],
      [{ sku: 'B', name: 'B', brand: '-', pcs_per_koli: 25 }, { sku: 'C', name: 'C', brand: '-', pcs_per_koli: 5 }],
    );
    expect(result.rows.map(row => [row.sku, row.pcs_per_koli])).toEqual([['A', 10], ['B', 25], ['C', 5]]);
    expect([result.added, result.updated]).toEqual([1, 1]);
  });

  it('converts stock to whole koli plus leftover pcs', () => {
    expect(toKoli(100, 24)).toEqual({ koli: 4, sisa: 4 });
  });
});
