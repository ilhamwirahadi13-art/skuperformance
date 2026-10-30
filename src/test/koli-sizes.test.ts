import { describe, expect, it } from 'vitest';
import { koliVolume, mergeSizes, parseSizeRecords, sizeClasses } from '@/lib/koli-sizes';

describe('ukuran koli', () => {
  it('reads panjang × lebar × tinggi in cm and rejects zero or missing sizes', () => {
    const { rows, errors } = parseSizeRecords([
      { sku: 'A', panjang_cm: '40', lebar_cm: '30,5', tinggi_cm: 20 },
      { sku: 'B', panjang_cm: 0, lebar_cm: 10, tinggi_cm: 10 },
    ]);
    expect(rows).toEqual([{ sku: 'A', name: 'A', brand: '-', length_cm: 40, width_cm: 30.5, height_cm: 20 }]);
    expect(errors).toHaveLength(1);
  });

  it('volume is in liters', () => {
    expect(koliVolume({ length_cm: 40, width_cm: 30, height_cm: 25 })).toBe(30);
  });

  it('an upload replaces the size of the same SKU and keeps the others', () => {
    const a = { sku: 'A', name: 'A', brand: '-', length_cm: 10, width_cm: 10, height_cm: 10 };
    const b = { ...a, sku: 'B' };
    const result = mergeSizes([a, b], [{ ...a, length_cm: 50 }]);
    expect(result.rows.map(row => [row.sku, row.length_cm])).toEqual([['A', 50], ['B', 10]]);
  });

  it('splits SKUs into Besar, Sedang and Kecil thirds by volume', () => {
    const size = (sku: string, length_cm: number) => ({ sku, name: sku, brand: '-', length_cm, width_cm: 10, height_cm: 10 });
    const classes = sizeClasses([size('A', 10), size('B', 20), size('C', 30), size('D', 40), size('E', 50), size('F', 60)]);
    expect(['F', 'E', 'D', 'C', 'B', 'A'].map(sku => classes.get(sku))).toEqual(['Besar', 'Besar', 'Sedang', 'Sedang', 'Kecil', 'Kecil']);
  });
});
