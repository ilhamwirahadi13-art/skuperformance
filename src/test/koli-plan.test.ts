import { describe, expect, it } from 'vitest';
import { arrangeBySize, koliNeed, koliPerShelf, planKoli as planKoliDays, separateKoli } from '@/lib/koli-plan';
import type { WarehouseRow } from '@/lib/warehouse';

const slot = (sku: string, rack: number, shelving: number, qty: number, item_position = 1): WarehouseRow =>
  ({ sku, name: sku, brand: 'WARDAH', location_type: 'D', zone: 'A', side: 'L', rack, shelving, item_position, qty });
const sold = (sku: string, qty: number): WarehouseRow => ({ ...slot(sku, 1, 1, qty), zone: 'X' });
const pack = (sku: string, pcs_per_koli: number) => ({ sku, name: sku, brand: 'WARDAH', pcs_per_koli });
// Tes memakai pembagi 1 (sell out = pcs per hari) agar angkanya kecil; aturan 30 hari diuji terpisah.
const planKoli = (...args: Parameters<typeof planKoliDays>) => planKoliDays(args[0], args[1], args[2], args[3] ?? 1);

describe('koli per ambalan', () => {
  it('sell out below one koli goes to a keranjang', () => {
    const [result] = planKoli([slot('A', 1, 3, 50)], [sold('A', 10)], [pack('A', 24)]);
    expect(result).toMatchObject({ sellOut: 10, koli: 0, keranjang: 1, status: 'Keranjang' });
  });

  it('more than 2 koli a day is split over 4 shifts, rounded up, never below 2 koli', () => {
    // 100 pcs/hari, isi 24 → 4,2 koli → ÷ 4 = 25 pcs → 2 koli.
    const [result] = planKoli([slot('A', 1, 3, 50)], [sold('A', 100)], [pack('A', 24)]);
    expect(result).toMatchObject({ sellOut: 25, koli: 2, keranjang: 0, status: 'Koli' });
  });

  it('a SKU in several slots splits its sell out by layout stock', () => {
    const result = planKoli([slot('A', 1, 3, 30), slot('A', 2, 3, 10)], [sold('A', 100), sold('A', 20)], [pack('A', 24)]);
    // 90 pcs/hari (3,75 koli) → ÷ 4 = 23 pcs → minimal 2 koli; 30 pcs/hari (1,25 koli) → 2 koli tanpa ÷ 4.
    expect(result.map(row => row.sellOut)).toEqual([23, 30]);
    expect(result.map(row => row.koli)).toEqual([2, 2]);
  });

  it('SKU tanpa pcs per koli memakai bawaan 1 pcs; tanpa sell out tetap Tanpa sell out', () => {
    const result = planKoli([slot('A', 1, 1, 5), slot('B', 1, 1, 5, 2)], [sold('A', 10)], []);
    // Tes memakai pembagi 1 hari: 10 pcs/hari dengan isi bawaan 1 pcs = 10 koli → ÷ 4 shift = 3 pcs → 3 koli.
    expect(result.map(row => row.status)).toEqual(['Koli', 'Tanpa sell out']);
    expect(result[0]).toMatchObject({ pcsPerKoli: 1, koli: 3, keranjang: 0, sellOut: 3 });
  });

  it('totals koli and keranjang per shelving', () => {
    const shelves = koliPerShelf(planKoli([slot('A', 1, 3, 1), slot('B', 1, 3, 1, 2), slot('C', 1, 2, 1)], [sold('A', 48), sold('B', 5), sold('C', 30)], [pack('A', 24), pack('B', 24), pack('C', 12)]));
    expect(shelves.map(shelf => [shelf.label, shelf.koli, shelf.keranjang])).toEqual([['DAL-1.2', 2, 0], ['DAL-1.3', 2, 1]]);
  });
});

describe('koli dan keranjang tidak tercampur', () => {
  const plan = (layout: WarehouseRow[], sales: [string, number][]) =>
    planKoli(layout, sales.map(([sku, qty]) => sold(sku, qty)), layout.map(row => pack(row.sku, 24)));

  it('every shelf ends up holding only koli or only keranjang SKUs', () => {
    // Ambalan 3: koli A, keranjang B, koli C · Ambalan 2: keranjang D, keranjang E, koli F
    const layout = [slot('A', 1, 3, 1, 1), slot('B', 1, 3, 1, 2), slot('C', 1, 3, 1, 3), slot('D', 1, 2, 1, 1), slot('E', 1, 2, 1, 2), slot('F', 1, 2, 1, 3)];
    const result = separateKoli(plan(layout, [['A', 48], ['B', 5], ['C', 30], ['D', 5], ['E', 3], ['F', 60]]));
    expect([...result.shelfKinds.values()].sort()).toEqual(['Keranjang', 'Koli']);
    const shelf3 = result.after.filter(row => row.shelving === 3).map(row => row.status);
    expect(new Set(shelf3)).toEqual(new Set(['Koli']));
    expect(result.moves.map(move => move.sku).sort()).toEqual(['B', 'F']);
    expect(result.after).toHaveLength(6);
  });

  it('SKUs without koli data give their slot to a misplaced SKU', () => {
    // Ambalan 3: koli A, tanpa sell out N · Ambalan 2: keranjang B, koli C (minoritas)
    const layout = [slot('A', 1, 3, 1, 1), slot('N', 1, 3, 1, 2), slot('B', 1, 2, 1, 1), slot('C', 1, 2, 1, 2), slot('D', 1, 2, 1, 3)];
    const result = separateKoli(plan(layout, [['A', 48], ['B', 5], ['C', 30], ['D', 2]]));
    expect(result.after.find(row => row.sku === 'C')?.shelving).toBe(3);
    expect(result.after.find(row => row.sku === 'N')?.shelving).toBe(2);
    expect(result.conflicts).toEqual([]);
  });

  it('never leaves a shelf mixed when a SKU cannot fit', () => {
    const layout = [slot('A', 1, 3, 1, 1), slot('B', 1, 3, 1, 2)];
    const result = separateKoli(plan(layout, [['A', 48], ['B', 5]]));
    expect(result.conflicts).toHaveLength(1);
    // The SKU that doesn't fit is taken off the shelf, so the shelf is never mixed.
    expect(result.unplaced.map(row => row.sku)).toEqual(['B']);
    expect([...result.shelfKinds.values()]).toEqual(['Koli']);
  });
});

describe('ukuran koli menentukan ambalan', () => {
  const size = (sku: string, length_cm: number) => ({ sku, name: sku, brand: 'WARDAH', length_cm, width_cm: 10, height_cm: 10 });
  const plan = (layout: WarehouseRow[], sales: [string, number][]) =>
    planKoli(layout, sales.map(([sku, qty]) => sold(sku, qty)), layout.map(row => pack(row.sku, 24)));

  it('the largest koli fill ambalan 3 first, then 2, then 4, then 1', () => {
    const layout = [slot('S1', 1, 1, 1), slot('S2', 1, 2, 1), slot('S3', 1, 3, 1), slot('S4', 1, 4, 1)];
    const slots = separateKoli(plan(layout, [['S1', 48], ['S2', 48], ['S3', 48], ['S4', 48]])).after;
    // S1 is the biggest koli, S3 the smallest.
    const result = arrangeBySize(slots, [size('S1', 80), size('S2', 60), size('S3', 20), size('S4', 40)]);
    const shelfOf = (sku: string) => result.find(row => row.sku === sku)?.shelving;
    expect([shelfOf('S1'), shelfOf('S2'), shelfOf('S4'), shelfOf('S3')]).toEqual([3, 2, 4, 1]);
    expect(result.find(row => row.sku === 'S1')?.from).toBe('DAL-1.1.1');
  });

  it('keranjang SKUs and koli without a size stay put, so no shelf mixes', () => {
    const layout = [slot('K1', 1, 3, 1, 1), slot('B1', 1, 2, 1, 1), slot('K2', 1, 4, 1, 1), slot('K3', 1, 1, 1, 1)];
    const slots = separateKoli(plan(layout, [['K1', 48], ['B1', 5], ['K2', 48], ['K3', 48]])).after;
    const result = arrangeBySize(slots, [size('K1', 10), size('K3', 90), size('B1', 99)]);
    expect(result.find(row => row.sku === 'B1')?.shelving).toBe(2);
    expect(result.find(row => row.sku === 'K2')?.shelving).toBe(4);
    expect(result.find(row => row.sku === 'K3')?.shelving).toBe(3);
    expect(result.find(row => row.sku === 'K1')?.shelving).toBe(1);
  });
});

describe('sell out satu bulan', () => {
  it('divides monthly sell out by 30 days, then by 4 shifts only above 2 koli a day', () => {
    // 12.000 pcs ÷ 30 = 400 pcs/hari, isi 25 = 16 koli → ÷ 4 = 100 pcs per shift → 4 koli.
    const [koli] = planKoliDays([slot('A', 1, 3, 50)], [sold('A', 12000)], [pack('A', 25)]);
    expect(koli).toMatchObject({ sellOut: 100, sellOutMonth: 12000, koli: 4, status: 'Koli' });
    // 4.320 ÷ 30 = 144 pcs/hari, isi 12 = 12 koli → ÷ 4 = 36 pcs → 3 koli.
    expect(planKoliDays([slot('A', 1, 3, 50)], [sold('A', 4320)], [pack('A', 12)])[0]).toMatchObject({ sellOut: 36, koli: 3 });
    // 100 ÷ 30 = 4 pcs/hari, di bawah 80% isi koli (12) → keranjang berisi pcs per hari.
    const [basket] = planKoliDays([slot('B', 1, 3, 50)], [sold('B', 100)], [pack('B', 12)]);
    expect(basket).toMatchObject({ sellOut: 4, keranjang: 1, status: 'Keranjang' });
  });
});

describe('koliNeed (isi koli 25 pcs, sell out per hari)', () => {
  it('below 80% of one koli is a keranjang, not divided by 4 shifts', () => {
    expect(koliNeed(19, 25)).toEqual({ status: 'Keranjang', koli: 0, keranjang: 1, pcs: 19 });
  });
  it('close to one koli (20 to 30 pcs) is exactly 1 koli', () => {
    expect([20, 27, 30].map(d => koliNeed(d, 25).koli)).toEqual([1, 1, 1]);
  });
  it('above 1,2 koli up to 2 koli is 2 koli without dividing by 4', () => {
    expect([31, 50].map(d => koliNeed(d, 25))).toEqual([{ status: 'Koli', koli: 2, keranjang: 0, pcs: 31 }, { status: 'Koli', koli: 2, keranjang: 0, pcs: 50 }]);
  });
  it('more than 2 koli is divided by 4 shifts with a minimum of 2 koli (75 pcs → 19 pcs → 2 koli)', () => {
    expect(koliNeed(75, 25)).toEqual({ status: 'Koli', koli: 2, keranjang: 0, pcs: 19 });
    expect(koliNeed(400, 25)).toEqual({ status: 'Koli', koli: 4, keranjang: 0, pcs: 100 });
  });
  it('missing pcs per koli falls back to 1 pcs per koli; zero sell out stays Tanpa sell out', () => {
    // 10 pcs/hari dengan isi bawaan 1 pcs = 10 koli/hari → ÷ 4 shift = 3 pcs → 3 koli.
    expect(koliNeed(10, null)).toEqual({ status: 'Koli', koli: 3, keranjang: 0, pcs: 3 });
    expect(koliNeed(0, 25).status).toBe('Tanpa sell out');
  });
});
