import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { computeAll } from '@/lib/sku-combo';
import { csvRows, excelToCSV } from '@/lib/sku-combo-excel';
import { parseXlsxRow } from '@/lib/xlsx-stream';

const header = ['AWB_CODE', 'SKU', 'VARIANT_FULLNAME', 'QUANTITY', 'MARKETPLACE_STATUS', 'ORDER_TIMESTAMP'];

describe('upload kombinasi SKU tanpa batas ukuran', () => {
  it('fills a missing BRAND_NAME from the Layout Gudang brand of the SKU', () => {
    const csv = [header.join(','), 'A1,S1,FACE WASH,1,completed,09 Sep 2026', 'A1,S9,UNKNOWN,1,completed,09 Sep 2026'].join('\n');
    const out = computeAll(csv, 'x.csv', { brandBySku: new Map([['S1', 'Kahf']]) });
    expect(out.brands.map(b => b.brand).filter((b, i, a) => a.indexOf(b) === i).sort()).toEqual(['(TANPA BRAND)', 'KAHF', 'Semua brand']);
  });

  it('keeps the file BRAND_NAME when it is filled in', () => {
    const csv = [[...header, 'BRAND_NAME'].join(','), 'A1,S1,FACE WASH,1,completed,09 Sep 2026,WARDAH'].join('\n');
    expect(computeAll(csv, 'x.csv', { brandBySku: new Map([['S1', 'Kahf']]) }).kpi[0]!.brand).toBe('WARDAH');
  });

  it('reads CSV in chunks even when a quoted name with a line break is split across chunks', async () => {
    const text = header.join(',') + '\n' + 'A1,S1,"FACE\nWASH, 100 ML",2,completed,09 Sep 2026\nA2,S1,X,1,completed,10 Sep 2026\n';
    const rows: string[][] = [];
    await csvRows([text.slice(0, 60), text.slice(60, 75), text.slice(75)], r => rows.push(r));
    expect(rows).toHaveLength(3);
    expect(rows[1]![2]).toBe('FACE\nWASH, 100 ML');
  });

  it('reads xlsx cells by column letter, shared strings and full-digit barcodes', () => {
    const shared = ['AWB1', 'Face <wash>'];
    expect(parseXlsxRow('<c r="A2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c><c r="D2"><v>8.997241852524E+12</v></c><c r="E2" t="inlineStr"><is><t>done</t></is></c>', shared))
      .toEqual(['AWB1', '', 'Face <wash>', '8997241852524', 'done']);
  });

  it('streams a real .xlsx (shared strings and Excel date numbers) to the same totals', async () => {
    const rows = [header,
      ['A1', 8997241852524, 'KAHF FACE WASH 100 ML', 2, 'completed', new Date(2026, 8, 9, 10)],
      ['A1', 'S2', 'KAHF SUNSCREEN', 1, 'completed', new Date(2026, 8, 9, 10)],
      ['A2', 'S2', 'KAHF SUNSCREEN', 1, 'cancelled', new Date(2026, 8, 10, 9)]];
    for (const bookSST of [true, false]) {
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), 'transaction_line');
      const buf = XLSX.write(book, { type: 'array', bookType: 'xlsx', bookSST }) as ArrayBuffer;
      const out = computeAll(await excelToCSV(buf, 'order.xlsx'), 'order.xlsx');
      const kpi = out.kpi.find(k => k.scope === 'Semua PO')!;
      expect(kpi.total_po).toBe(2);
      expect(kpi.periode).toBe('9 Sep 2026 – 10 Sep 2026');
      expect(out.sku.some(s => s.sku === '8997241852524')).toBe(true);
    }
  });
});
