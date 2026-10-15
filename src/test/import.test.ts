import { describe, expect, it } from 'vitest';
import { parseCoordinate, parseRecords } from '@/lib/import';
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
describe('parseCoordinate', () => {
  it('parses 2-digit zone: DCCR-1.3.1', () => {
    expect(parseCoordinate('DCCR-1.3.1')).toEqual({ zone: 'CC', side: 'R', rack: 1, shelving: 3 });
  });
  it('parses 1-digit zone: DDR-2.1.1', () => {
    expect(parseCoordinate('DDR-2.1.1')).toEqual({ zone: 'D', side: 'R', rack: 2, shelving: 1 });
  });
  it('parses left side and ignores trailing segment', () => {
    expect(parseCoordinate('DDL-10.4.2')).toEqual({ zone: 'D', side: 'L', rack: 10, shelving: 4 });
  });
  it('rejects invalid coordinate', () => {
    expect(parseCoordinate('X-1.2')).toBeNull();
    expect(parseCoordinate('DCCX-1.3.1')).toBeNull();
  });
});
describe('parseRecords with coordinate', () => {
  it('uses coordinate over zone/side/rack/shelving columns', () => {
    const { rows, errors } = parseRecords([{ sku: 'A1', name: 'X', koordinat: 'DCCR-1.3.1', qty: 10 }]);
    expect(errors).toHaveLength(0);
    expect(rows[0]).toMatchObject({ zone: 'CC', side: 'R', rack: 1, shelving: 3, qty: 10 });
  });
  it('reports invalid coordinate with line number', () => {
    const r = parseRecords([{ sku: 'A1', koordinat: 'salah', qty: 10 }]);
    expect(r.rows).toHaveLength(0);
    expect(r.errors[0]).toContain('Baris 2');
  });
});
