import { describe, expect, it } from 'vitest';
import { mergeBundles, parseBundleRecords } from '@/lib/sku-bundles';

describe('database kombinasi SKU', () => {
  it('reads Barcode Bundle, Barcode BOM and Nama SKU, keeping numeric barcodes intact', () => {
    const { rows, errors } = parseBundleRecords([{ 'Barcode Bundle': 'B1', 'Barcode BOM': 8997241852524, 'Nama SKU': 'Produk A' }]);
    expect(errors).toEqual([]);
    expect(rows).toEqual([{ bundle_barcode: 'B1', bom_barcode: '8997241852524', sku_name: 'Produk A' }]);
  });

  it('skips rows without a bundle or BOM barcode', () => {
    const { rows, errors } = parseBundleRecords([{ 'Barcode Bundle': '', 'Barcode BOM': 'X' }, { 'Barcode Bundle': 'B1', 'Barcode BOM': '' }, { 'Barcode Bundle': 'B2', 'Barcode BOM': 'Y' }]);
    expect(rows.map(r => r.bundle_barcode)).toEqual(['B2']);
    expect(errors).toHaveLength(2);
  });

  it('upload replaces the whole BOM of uploaded bundles and keeps other bundles', () => {
    const result = mergeBundles(
      [{ bundle_barcode: 'B1', bom_barcode: 'X', sku_name: '' }, { bundle_barcode: 'B1', bom_barcode: 'Y', sku_name: '' }, { bundle_barcode: 'B2', bom_barcode: 'Z', sku_name: '' }],
      [{ bundle_barcode: 'B1', bom_barcode: 'W', sku_name: '' }, { bundle_barcode: 'B3', bom_barcode: 'V', sku_name: '' }],
    );
    expect(result.rows.map(r => r.bundle_barcode + ':' + r.bom_barcode)).toEqual(['B1:W', 'B2:Z', 'B3:V']);
    expect([result.added, result.updated]).toEqual([1, 1]);
  });
});
