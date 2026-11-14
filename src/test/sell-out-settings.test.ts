import { describe, expect, it } from 'vitest';
import { DEFAULT_SELL_OUT_SETTINGS, normalizeSellOutSettings, validSellOutDivisor } from '@/lib/sell-out-settings';
import { koliNeed, planKoli } from '@/lib/koli-plan';
import { buildComboPlan, comboResultRows } from '@/lib/combo-relocation';
import { DEFAULT_RACK_CONFIG } from '@/lib/rack-capacity';
import type { WarehouseRow } from '@/lib/warehouse';
import type { ComboDataset } from '@/lib/sku-combo';

const row: WarehouseRow = { sku: 'QA-DIVISOR', name: 'QA product', brand: 'Wardah', location_type: 'D', zone: 'A', side: 'R', rack: 1, shelving: 3, item_position: 1, qty: 10 };
const packs = [{ sku: row.sku, name: row.name, brand: row.brand, pcs_per_koli: 25 }];
const data = { brands: [], kpi: [], dist: [], combos: [], curve: [], coverage: [], pairs: [], pareto_sku: [], sku: [{ brand: 'Wardah', scope: 'Semua PO', sku: row.sku, qty: 12000, po: 100 }] } as unknown as ComboDataset;

describe('manual sell-out recommendation divisors', () => {
  it('uses the manually entered number of days', () => {
    const slots = planKoli([row], [{ ...row, qty: 12000 }], packs, 20, 4);
    expect(slots[0]).toMatchObject({ sellOutDay: 600, sellOut: 150, koli: 6 });
  });
  it('uses manual replenishments in both initial slots and regrouped After/export needs', () => {
    const built = buildComboPlan({ layout: [row], data, scope: 'Semua PO', summaryRows: [], packs, sizes: [], config: DEFAULT_RACK_CONFIG, sellOutSettings: { days: 30, replenishments: 2 } });
    expect(built.koliSlots[0]).toMatchObject({ sellOut: 200, koli: 8 });
    expect(built.plan.units[0]).toMatchObject({ need: 200, koli: 8 });
    expect(comboResultRows(built.plan)[0]).toMatchObject({ comboQty: 200, koli: 8, after: 'DAR-1.3.1' });
  });
  it('still does not divide baskets or up-to-two-koli SKUs by replenishments', () => {
    expect(koliNeed(19, 25, 2)).toEqual({ status: 'Keranjang', koli: 0, keranjang: 1, pcs: 19 });
    expect(koliNeed(27, 25, 2)).toEqual({ status: 'Koli', koli: 1, keranjang: 0, pcs: 27 });
    expect(koliNeed(50, 25, 2)).toEqual({ status: 'Koli', koli: 2, keranjang: 0, pcs: 50 });
  });
  it('keeps all 570 basket pcs undivided by days and replenishments in After and exports', () => {
    const basketData = { ...data, sku: [{ ...data.sku[0], qty: 570 }] } as ComboDataset;
    for (const [days, replenishments] of [[30, 1], [30, 2], [30, 4], [40, 8]]) {
      const built = buildComboPlan({ layout: [row], data: basketData, scope: 'Semua PO', summaryRows: [], packs, sizes: [], config: DEFAULT_RACK_CONFIG, sellOutSettings: { days: days ?? 30, replenishments: replenishments ?? 4 } });
      expect(built.koliSlots[0]).toMatchObject({ sellOut: 570 });
      expect(built.plan.units[0]).toMatchObject({ kind: 'Keranjang', need: 570 });
      expect(comboResultRows(built.plan)[0]).toMatchObject({ comboQty: 570, koliStatus: 'Keranjang' });
    }
  });
  it('rejects zero, negative, fractional and non-finite divisors', () => {
    expect([0, -1, 1.5, Infinity, NaN].map(validSellOutDivisor)).toEqual([false, false, false, false, false]);
    expect(normalizeSellOutSettings({ days: 0, replenishments: -2 })).toEqual(DEFAULT_SELL_OUT_SETTINGS);
    expect(normalizeSellOutSettings({ days: 20, replenishments: 2 })).toEqual({ days: 20, replenishments: 2 });
  });
});