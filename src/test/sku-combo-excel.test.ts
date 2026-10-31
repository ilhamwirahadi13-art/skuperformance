import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { computeAll } from '@/lib/sku-combo';
import { readComboFile } from '@/lib/sku-combo-excel';

const header = ['AWB_CODE', 'SKU', 'VARIANT_FULLNAME', 'QUANTITY', 'MARKETPLACE_STATUS', 'ORDER_TIMESTAMP', 'BRAND_NAME'];
const body: unknown[][] = [
  ['A1', 8997241852524, 'KAHF FACE WASH 100 ML', 2, 'completed', new Date(2026, 8, 9, 10, 0, 0), 'KAHF'],
  ['A1', 'S2', 'KAHF SUNSCREEN 30 ML, NEW', 1, 'completed', new Date(2026, 8, 9, 10, 0, 0), 'KAHF'],
  ['A2', 8997241852524, 'KAHF FACE WASH 100 ML', 1, 'completed', new Date(2026, 8, 10, 9, 0, 0), 'KAHF'],
  ['A3', 'S2', 'KAHF SUNSCREEN 30 ML, NEW', 3, 'cancelled', new Date(2026, 8, 10, 9, 0, 0), 'KAHF'],
];

function excelFile(name: string, bookType: 'xlsx' | 'xls') {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, ...body], { cellDates: true }), 'transaction_line');
  const data = XLSX.write(book, { type: 'array', bookType }) as ArrayBuffer;
  return new File([data], name);
}

describe('upload Excel kombinasi SKU dari laptop', () => {
  it('reads an .xlsx export with the same result as the CSV path, keeping barcodes and dates', async () => {
    const text = await readComboFile(excelFile('export.xlsx', 'xlsx'));
    const out = computeAll(text, 'export.xlsx');
    const kpi = out.kpi.find(k => k.scope === 'Semua PO')!;
    expect(kpi.total_po).toBe(3);
    expect(kpi.periode).toBe('9 Sep 2026 – 10 Sep 2026');
    expect(out.kpi.find(k => k.scope === 'Tanpa PO batal')!.total_po).toBe(2);
    expect(out.sku.some(s => s.sku === '8997241852524')).toBe(true);
  });

  it('also reads old .xls files', async () => {
    const text = await readComboFile(excelFile('export.xls', 'xls'));
    expect(computeAll(text, 'export.xls').kpi.find(k => k.scope === 'Semua PO')!.total_po).toBe(3);
  });
});
