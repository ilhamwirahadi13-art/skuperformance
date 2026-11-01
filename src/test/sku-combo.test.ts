import { describe, expect, it } from 'vitest';
import { computeAll } from '@/lib/sku-combo';

const csv = [
  'AWB_CODE,SKU,VARIANT_FULLNAME,QUANTITY,MARKETPLACE_STATUS,ORDER_TIMESTAMP,BRAND_NAME',
  'A1,S1,KAHF FACE WASH 100 ML,2,completed,09 Sep 2026,KAHF',
  'A1,S2,KAHF SUNSCREEN 30 ML,1,completed,09 Sep 2026,KAHF',
  'A2,S1,KAHF FACE WASH 100 ML,1,completed,09 Sep 2026,KAHF',
  'A2,S2,KAHF SUNSCREEN 30 ML,1,completed,09 Sep 2026,KAHF',
  'A3,S1,KAHF FACE WASH 100 ML,3,cancelled,10 Sep 2026,KAHF',
].join('\n');

describe('kombinasi SKU per PO', () => {
  it('counts one PO per AWB and one combination per unique SKU set', () => {
    const out = computeAll(csv, 'x.csv');
    const kpi = out.kpi.find(k => k.scope === 'Semua PO')!;
    expect(kpi.total_po).toBe(3);
    expect(kpi.kombinasi_unik).toBe(2);
    expect(out.combos.find(c => c.scope === 'Semua PO' && c.rank === 1)!.po).toBe(2);
  });

  it('drops cancelled POs only in the "Tanpa PO batal" scope', () => {
    const out = computeAll(csv, 'x.csv');
    expect(out.kpi.find(k => k.scope === 'Tanpa PO batal')!.total_po).toBe(2);
  });

  it('rejects files missing a required column', () => {
    expect(() => computeAll('AWB_CODE,SKU\nA1,S1', 'x.csv')).toThrow(/Kolom wajib/);
  });
});

describe('afinitas SKU', () => {
  const header = 'AWB_CODE,SKU,VARIANT_FULLNAME,QUANTITY,MARKETPLACE_STATUS,ORDER_TIMESTAMP,BRAND_NAME';
  const po = (id: string, a: string, b: string, qty: number) => [`${id},${a},${a} NAME,${qty},completed,09 Sep 2026,KAHF`, `${id},${b},${b} NAME,${qty},completed,09 Sep 2026,KAHF`];
  // P+Q: 40 PO × 1 pcs = 80 pcs bersama; R+S: 30 PO × 5 pcs = 300 pcs bersama; T+U: 29 PO (di bawah batas).
  const lines = [header,
    ...Array.from({ length: 40 }, (_, i) => po(`PQ${i}`, 'P', 'Q', 1)).flat(),
    ...Array.from({ length: 30 }, (_, i) => po(`RS${i}`, 'R', 'S', 5)).flat(),
    ...Array.from({ length: 29 }, (_, i) => po(`TU${i}`, 'T', 'U', 50)).flat()];
  const pairs = computeAll(lines.join('\n'), 'x.csv').pairs.filter(p => p.scope === 'Semua PO');

  it('ranks pairs by total pcs bought together, not by PO count', () => {
    expect(pairs.map(p => [p.pair, p.qty_bersama, p.po_bersama])).toEqual([['R|S', 300, 30], ['P|Q', 80, 40]]);
  });

  it('only lists pairs bought together in at least 30 POs', () => {
    expect(pairs.some(p => p.pair === 'T|U')).toBe(false);
  });
});

describe('unduh Excel kombinasi SKU', () => {
  it('lists every combination as Bundle SKU with its total qty in pcs', async () => {
    const { bundleQtyRows } = await import('@/lib/sku-combo');
    const out = computeAll(csv, 'x.csv');
    expect(bundleQtyRows(out, 'KAHF', 'Semua PO')).toEqual([{ bundle: 'S1 + S2', qty: 5 }, { bundle: 'S1', qty: 3 }]);
  });
});
