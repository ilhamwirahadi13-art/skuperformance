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
  it('reads DAL-8.2.4 as Display A left rack 8 level 2 item 4', () => {
    expect(parseCoordinate('DAL-8.2.4')).toEqual({ location_type: 'D', zone: 'A', side: 'L', rack: 8, shelving: 2, item_position: 4 });
    expect(parseRecords([{ sku: 'A', coordinate: 'DAL-8.2.4', qty: 10 }]).rows[0]?.item_position).toBe(4);
  });
  it('keeps missing final segments unknown rather than guessing a position', () => {
    expect(parseCoordinate('DAL-8.2')?.item_position).toBeNull();
  });
  it('rejects zero item positions', () => {
    expect(parseCoordinate('DAL-8.2.0')).toBeNull();
  });
  it('recognizes Y as Promotion Storage for one- and two-letter zones', () => {
    expect(parseCoordinate('YDR-1.1.1')).toEqual({ location_type: 'Y', zone: 'D', side: 'R', rack: 1, shelving: 1, item_position: 1 });
    expect(parseCoordinate('yccl-2.3.9')).toEqual({ location_type: 'Y', zone: 'CC', side: 'L', rack: 2, shelving: 3, item_position: 9 });
    expect(parseRecords([{ sku: 'P1', coordinate: 'YDR-1.1.1', qty: 15 }]).rows[0]?.location_type).toBe('Y');
    expect(parseCoordinate('SYR-1.1.1')?.location_type).toBe('S');
  });
  it('parses 2-digit zone: DCCR-1.3.1', () => {
    expect(parseCoordinate('DCCR-1.3.1')).toEqual({ location_type: 'D', zone: 'CC', side: 'R', rack: 1, shelving: 3, item_position: 1 });
  });
  it('parses 1-digit zone: DDR-2.1.1', () => {
    expect(parseCoordinate('DDR-2.1.1')).toEqual({ location_type: 'D', zone: 'D', side: 'R', rack: 2, shelving: 1, item_position: 1 });
  });
  it('parses left side and preserves trailing item position', () => {
    expect(parseCoordinate('DDL-10.4.2')).toEqual({ location_type: 'D', zone: 'D', side: 'L', rack: 10, shelving: 4, item_position: 2 });
  });
  it('recognizes L as Promotion Display and keeps it separate from Display', () => {
    expect(parseCoordinate('LDR-1.1.1')).toEqual({ location_type: 'L', zone: 'D', side: 'R', rack: 1, shelving: 1, item_position: 1 });
    expect(parseCoordinate('lccl-2.3.9')).toEqual({ location_type: 'L', zone: 'CC', side: 'L', rack: 2, shelving: 3, item_position: 9 });
    const row = parseRecords([{ sku: 'P1', coordinate: 'LDR-1.1.1', qty: 15 }]).rows[0];
    expect(row?.location_type).toBe('L');
    expect(row?.zone).toBe('D');
  });
  it('rejects invalid coordinate', () => {
    expect(parseCoordinate('XDR-1.1.1')).toBeNull();
    expect(parseCoordinate('X-1.2')).toBeNull();
    expect(parseCoordinate('DCCX-1.3.1')).toBeNull();
  });
  it('preserves Storage for one- and two-letter zones', () => {
    expect(parseCoordinate('SDR-1.1.1')).toEqual({ location_type: 'S', zone: 'D', side: 'R', rack: 1, shelving: 1, item_position: 1 });
    expect(parseCoordinate('sccl-2.3.9')).toEqual({ location_type: 'S', zone: 'CC', side: 'L', rack: 2, shelving: 3, item_position: 9 });
    expect(parseRecords([{ sku: 'A1', coordinate: 'SDR-1.1.1', qty: 10 }]).rows[0]?.location_type).toBe('S');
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
