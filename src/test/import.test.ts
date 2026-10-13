import { describe, expect, it } from 'vitest';
import { parseRecords } from '@/lib/import';
describe('parseRecords', () => {
  it('accepts template rows and Indonesian headers', () => {
    const { rows } = parseRecords([{ SKU: 'A1', Nama: 'X', Zona: 'ea', Sisi: 'l', Rak: 2, Ambalan: 3, Kuantitas: 10 }]);
    expect(rows[0]).toMatchObject({ sku: 'A1', zone: 'EA', side: 'L', rack: 2, shelving: 3, qty: 10 });
  });
  it('skips rows with invalid qty', () => {
    const r = parseRecords([{ sku: 'A1', zone: 'EA', side: 'L', rack: 1, shelving: 1, qty: 'abc' }]);
    expect(r.rows).toHaveLength(0); expect(r.errors).toHaveLength(1);
  });
});
