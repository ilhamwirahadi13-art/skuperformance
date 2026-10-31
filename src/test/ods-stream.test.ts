import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { computeAll } from '@/lib/sku-combo';
import { odsToCSV } from '@/lib/sku-combo-excel';
import { parseRow } from '@/lib/ods-stream';

const cell = (v: string) => `<table:table-cell office:value-type="string"><text:p>${v}</text:p></table:table-cell>`;
const num = (v: number) => `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;
const row = (...cells: string[]) => `<table:table-row>${cells.join('')}<table:table-cell table:number-columns-repeated="1000"/></table:table-row>`;

function ods(rows: string[]) {
  const xml = `<?xml version="1.0"?><office:document-content><office:body><office:spreadsheet><table:table table:name="Query result">${rows.join('')}</table:table><table:table table:name="Other">${row(cell('IGNORED'))}</table:table></office:spreadsheet></office:body></office:document-content>`;
  const zip = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(xml) });
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}

describe('upload .ods export transaction_line', () => {
  it('reads cell values, entities, repeated columns and dates', () => {
    expect(parseRow(cell('J&amp;T') + '<table:table-cell table:number-columns-repeated="2"/>' + num(2030091791562) + '<table:table-cell office:value-type="date" office:date-value="2026-10-28T21:18:45"><text:p>x</text:p></table:table-cell>'))
      .toEqual(['J&T', '', '', '2030091791562', '2026-10-28 21:18:45']);
  });

  it('processes the first sheet into the same dashboard numbers as a CSV export', async () => {
    const header = row(...['AWB_CODE', 'SKU', 'VARIANT_FULLNAME', 'QUANTITY', 'MARKETPLACE_STATUS', 'ORDER_TIMESTAMP', 'BRAND_NAME'].map(cell));
    const line = (awb: string, sku: string, qty: number, status: string) => row(cell(awb), cell(sku), cell('KAHF FACE WASH, 100 ML'), num(qty), cell(status), '<table:table-cell office:value-type="date" office:date-value="2026-10-28T10:00:00"/>', cell('KAHF'));
    const text = await odsToCSV(ods([header, line('A1', 'S1', 2, 'delivered'), line('A1', 'S2', 1, 'delivered'), line('A2', 'S1', 1, 'cancelled')]));
    const out = computeAll(text, 'order.ods');
    expect(out.kpi.find(k => k.scope === 'Semua PO')!.total_po).toBe(2);
    expect(out.kpi.find(k => k.scope === 'Tanpa PO batal')!.total_po).toBe(1);
    expect(out.kpi.find(k => k.scope === 'Semua PO')!.periode).toBe('28 Okt 2026');
  });
});
