import { describe, expect, it } from 'vitest';
import { koliPerShelf, planKoli } from '@/lib/koli-plan';
import type { WarehouseRow } from '@/lib/warehouse';

const slot = (sku: string, rack: number, shelving: number, qty: number, item_position = 1): WarehouseRow =>
  ({ sku, name: sku, brand: 'WARDAH', location_type: 'D', zone: 'A', side: 'L', rack, shelving, item_position, qty });
const sold = (sku: string, qty: number): WarehouseRow => ({ ...slot(sku, 1, 1, qty), zone: 'X' });
const pack = (sku: string, pcs_per_koli: number) => ({ sku, name: sku, brand: 'WARDAH', pcs_per_koli });

describe('koli per ambalan', () => {
  it('sell out below one koli goes to a keranjang', () => {
    const [result] = planKoli([slot('A', 1, 3, 50)], [sold('A', 10)], [pack('A', 24)]);
    expect(result).toMatchObject({ sellOut: 10, koli: 0, keranjang: 1, status: 'Keranjang' });
  });

  it('a leftover after full koli rounds up to one more koli', () => {
    const [result] = planKoli([slot('A', 1, 3, 50)], [sold('A', 100)], [pack('A', 24)]);
    expect(result).toMatchObject({ koli: 5, keranjang: 0, status: 'Koli' });
  });

  it('a SKU in several slots splits its sell out by layout stock', () => {
    const result = planKoli([slot('A', 1, 3, 30), slot('A', 2, 3, 10)], [sold('A', 100), sold('A', 20)], [pack('A', 24)]);
    expect(result.map(row => row.sellOut)).toEqual([90, 30]);
    expect(result.map(row => row.koli)).toEqual([4, 2]);
  });

  it('marks SKUs without pcs per koli or without sell out', () => {
    const result = planKoli([slot('A', 1, 1, 5), slot('B', 1, 1, 5, 2)], [sold('A', 10)], []);
    expect(result.map(row => row.status)).toEqual(['Tanpa isi koli', 'Tanpa sell out']);
  });

  it('totals koli and keranjang per shelving', () => {
    const shelves = koliPerShelf(planKoli([slot('A', 1, 3, 1), slot('B', 1, 3, 1, 2), slot('C', 1, 2, 1)], [sold('A', 48), sold('B', 5), sold('C', 30)], [pack('A', 24), pack('B', 24), pack('C', 12)]));
    expect(shelves.map(shelf => [shelf.label, shelf.koli, shelf.keranjang])).toEqual([['DAL-1.2', 3, 0], ['DAL-1.3', 2, 1]]);
  });
});
