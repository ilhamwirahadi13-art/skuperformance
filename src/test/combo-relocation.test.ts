import { describe, expect, it } from 'vitest';
import type { WarehouseRow } from '@/lib/warehouse';
import { comboGroups, planComboPacking, type ComboGroup } from '@/lib/combo-relocation';
import { planKoli } from '@/lib/koli-plan';
import { DEFAULT_RACK_CONFIG, layoutShelfCounts } from '@/lib/rack-capacity';
import type { ComboDataset } from '@/lib/sku-combo';

const slot = (sku: string, rack: number, shelving: number, item_position: number, brand = 'Wardah', location_type: WarehouseRow['location_type'] = 'D'): WarehouseRow =>
  ({ sku, name: sku, brand, location_type, zone: 'AA', side: 'L', rack, shelving, item_position, qty: 10 });
const group = (skus: string[], po = 100, brand = 'WARDAH'): ComboGroup => ({ key: skus.join('+'), brand, source: 'Pareto 80%', label: skus.join(' + '), skus, po });
/** Rak 1–n dengan 4 ambalan (jarak bersih 37 cm) berisi SKU pengisi tanpa kebutuhan. */
const racks = (count: number, brand = 'Wardah') => Array.from({ length: count }, (_, r) => [1, 2, 3, 4].flatMap(shelving => [1, 2, 3].map(pos => slot(`F${r + 1}${shelving}${pos}`, r + 1, shelving, pos, brand)))).flat();
/** need = pcs per shift; pcs per koli 1 → koli = need. Ukuran default 26 × 18 × 16 cm. */
function pack(layout: WarehouseRow[], need: Record<string, number>, groups: ComboGroup[] = [], perKoli: Record<string, number> = {}) {
  const qty = Object.entries(need).map(([sku, value]) => ({ ...slot(sku, 0, 0, 0), qty: value }));
  const packs = Object.keys(need).map(sku => ({ sku, pcs_per_koli: perKoli[sku] ?? 1 })) as never;
  const koliSlots = planKoli(layout, qty, packs, 1);
  return planComboPacking(layout, groups, { koliSlots, sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout), active: new Set(Object.keys(need)) });
}
const at = (result: ReturnType<typeof pack>, sku: string) => result.units.find(u => u.sku === sku)!;

describe('Rekomendasi kombinasi: penempatan menurut kebutuhan koli per shift', () => {
  it('puts all per-shift koli of one SKU on a single shelf, even when the layout has it in several positions', () => {
    const layout = [...racks(3), slot('A', 2, 1, 4), slot('A', 3, 4, 4)];
    const unit = at(pack(layout, { A: 6 }), 'A');
    expect(unit.slots).toHaveLength(1);
    expect(unit.slots[0]).toMatchObject({ koli: 6, status: 'Koli' });
  });

  it('places a combination together on the front-most shelf, ambalan 3 first', () => {
    const layout = [...racks(5), slot('A', 5, 1, 4), slot('B', 4, 4, 4)];
    const result = pack(layout, { A: 2, B: 2 }, [group(['A', 'B'])]);
    expect(at(result, 'A').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    expect(at(result, 'B').slots[0]?.coordinate).toBe('DAAL-1.3.2');
    expect(result.results[0]?.status).toBe('Satu ambalan');
    expect(at(result, 'A').outcome).toBe('Satu ambalan kombinasi');
  });

  it('puts at most 6 coordinates (SKUs) on one shelf and shifts the next SKU to the shelf beside it', () => {
    const skus = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7'];
    const layout = [...racks(2), ...skus.map((sku, i) => slot(sku, 2, 1, 4 + i))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    expect(skus.slice(0, 6).map(sku => at(result, sku).slots[0]?.coordinate)).toEqual(['DAAL-1.3.1', 'DAAL-1.3.2', 'DAAL-1.3.3', 'DAAL-1.3.4', 'DAAL-1.3.5', 'DAAL-1.3.6']);
    expect(at(result, 'K7').slots[0]?.coordinate).toBe('DAAL-2.3.1');
    for (const shelf of result.shelves.values()) expect(shelf.pieces.length).toBeLessThanOrEqual(6);
  });

  it('shifts koli that do not fit the 190 cm length to the shelf beside it', () => {
    // 26 × 18 × 16 cm di jarak bersih 37 cm: 190 ÷ 18 = 10 lajur × (60 ÷ 26 = 2) × (37 ÷ 16 = 2) = 40 koli per ambalan.
    const layout = [...racks(2), slot('A', 1, 3, 4)];
    expect(at(pack(layout, { A: 40 }), 'A').slots.map(s => [s.coordinate, s.koli])).toEqual([['DAAL-1.3.1', 40]]);
    expect(at(pack(layout, { A: 41 }), 'A').slots.map(s => [s.coordinate, s.koli])).toEqual([['DAAL-1.3.1', 40], ['DAAL-2.3.1', 1]]);
  });

  it('uses ambalan 3 > 2 > 4 > 1 in that order once each shelf has 6 SKUs', () => {
    const skus = Array.from({ length: 24 }, (_, i) => `K${String(i).padStart(2, '0')}`);
    const layout = [...racks(1), ...skus.map((sku, i) => slot(sku, 1, 1, 4 + i))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    expect(skus.map(sku => at(result, sku).slots[0]?.shelving)).toEqual([...Array(6).fill(3), ...Array(6).fill(2), ...Array(6).fill(4), ...Array(6).fill(1)]);
  });

  it('puts at most 10 keranjang on one shelf, the 11th goes to the shelf beside it', () => {
    const skus = Array.from({ length: 11 }, (_, i) => `B${String(i).padStart(2, '0')}`);
    const layout = [...racks(2), ...skus.map((sku, i) => slot(sku, 2, 1, 4 + i))];
    // 5 pcs per shift di bawah isi koli 12 = keranjang.
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 5])), [], Object.fromEntries(skus.map(sku => [sku, 12])));
    expect(skus.slice(0, 10).every(sku => at(result, sku).slots[0]?.coordinate.startsWith('DAAL-1.3.'))).toBe(true);
    expect(at(result, 'B09').slots[0]?.coordinate).toBe('DAAL-1.3.10');
    expect(at(result, 'B10').slots[0]?.coordinate).toBe('DAAL-2.3.1');
  });

  it('never mixes koli and keranjang on one shelf', () => {
    const layout = [...racks(2), slot('K', 2, 1, 4), slot('B', 2, 1, 5)];
    const result = pack(layout, { K: 2, B: 5 }, [], { K: 1, B: 12 });
    expect(at(result, 'B').status).toBe('Keranjang');
    expect(at(result, 'K').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    expect(at(result, 'B').slots[0]?.coordinate).toBe('DAAL-2.3.1');
  });

  it('fills every shelf to full in order 3 > 2 > 4 > 1, SKUs without need filling leftover koli space', () => {
    const result = pack([...racks(2), slot('A', 2, 1, 4)], { A: 1 });
    expect(at(result, 'A').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    // Sisa ambalan koli A diisi SKU tanpa kebutuhan (dihitung 1 koli) sampai 6 koordinat.
    const first = [...result.shelves.values()].find(s => s.key === 'D|A|L|1|3')!;
    expect(first.pieces).toHaveLength(6);
    expect(at(result, 'F111').slots[0]?.coordinate).toBe('DAAL-1.3.2');
    expect(at(result, 'F111').outcome).toBe('Mengisi sisa ambalan');
    // Berikutnya: rak di sampingnya (rak 2, ambalan 3), lalu ambalan 2, 4, 1.
    expect(at(result, 'F123').slots[0]?.coordinate).toBe('DAAL-2.3.1');
    // 25 SKU: ambalan 3 dan 2 kedua rak penuh 6 koordinat, sisa 1 SKU di ambalan 4 rak 1.
    const counts = Object.fromEntries([...result.shelves.values()].map(s => [s.key, s.pieces.length]));
    expect(counts).toMatchObject({ 'D|A|L|1|3': 6, 'D|A|L|2|3': 6, 'D|A|L|1|2': 6, 'D|A|L|2|2': 6, 'D|A|L|1|4': 1, 'D|A|L|1|1': 0 });
  });

  it('gives every SKU a coordinate: a SKU whose brand shelves are full takes the nearest free position in the aisle', () => {
    const layout = [...racks(1), slot('Z', 1, 3, 4, 'Emina')];
    const result = pack(layout, {});
    expect(at(result, 'Z').slots[0]?.coordinate).toBe('DAAL-1.4.1');
    expect(result.units.every(u => u.slots.length > 0)).toBe(true);
  });

  it('treats Display and Promotion Display as one rack: same shelves, Promotion SKUs keep their L prefix', () => {
    const result = pack([...racks(1), slot('P', 1, 3, 4, 'Wardah', 'L')], { P: 1 });
    expect([...result.shelves.keys()].some(key => key.startsWith('L|'))).toBe(false);
    expect(at(result, 'P').slots[0]?.coordinate).toBe('LAAL-1.3.1');
    expect(result.shelves.get('D|A|L|1|3')?.pieces[0]?.unit.sku).toBe('P');
  });

  it('only uses shelves of the same brand and never mixes Display and Storage', () => {
    const layout = [...racks(1, 'Emina'), ...racks(2).map(r => ({ ...r, rack: r.rack + 1, sku: `W${r.sku}` })), slot('A', 3, 1, 4), slot('S', 1, 3, 1, 'Wardah', 'S')];
    const result = pack(layout, { A: 1, S: 1 });
    expect(at(result, 'A').slots[0]?.rack).toBe(2);
    expect(at(result, 'S').slots[0]?.location_type).toBe('S');
  });

  it('uses both Pareto 80% combinations and affinity pairs, merging duplicates', () => {
    const data = {
      combos: [
        { brand: 'WARDAH', scope: 'Semua PO', rank: 1, kombinasi: 'a + b', kode_sku: 'A + B', jumlah_sku: 2, po: 90, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Pareto 80%' },
        { brand: 'WARDAH', scope: 'Semua PO', rank: 2, kombinasi: 'c', kode_sku: 'C', jumlah_sku: 1, po: 80, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Pareto 80%' },
        { brand: 'WARDAH', scope: 'Semua PO', rank: 3, kombinasi: 'c + d', kode_sku: 'C + D', jumlah_sku: 2, po: 5, pct_po: 0, kumulatif: 0, qty: 0, qty_per_po: 0, kelas: 'Ekor >95%' },
      ],
      pairs: [
        { brand: 'WARDAH', scope: 'Semua PO', pair: 'A|B', sku_a: 'B', sku_b: 'A', nama_a: 'b', nama_b: 'a', po_bersama: 95, support: 0, conf_a_ke_b: 0, conf_b_ke_a: 0, lift: 0 },
        { brand: 'WARDAH', scope: 'Semua PO', pair: 'E|F', sku_a: 'E', sku_b: 'F', nama_a: 'e', nama_b: 'f', po_bersama: 40, support: 0, conf_a_ke_b: 0, conf_b_ke_a: 0, lift: 0 },
      ],
    } as unknown as ComboDataset;
    const groups = comboGroups(data, 'Semua PO');
    expect(groups.map(g => [g.skus.slice().sort().join('+'), g.source])).toEqual([['A+B', 'Pareto 80% + Afinitas'], ['E+F', 'Afinitas']]);
  });
});


describe('Koli dari qty Kombinasi SKU', () => {
  it('divides the combination qty by pcs per koli, a basket below one koli', async () => {
    const { planKoli } = await import('@/lib/koli-plan');
    const { comboSkuQtyRows } = await import('@/lib/combo-relocation');
    const data = { sku: [
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'A', qty: 30 },
      { brand: 'Semua brand', scope: 'Semua PO', sku: 'A', qty: 30 },
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'B', qty: 5 },
      { brand: 'WARDAH', scope: 'Multi SKU', sku: 'B', qty: 99 },
    ] } as unknown as ComboDataset;
    const slots = planKoli([slot('A', 1, 3, 1), slot('B', 1, 3, 2)], comboSkuQtyRows(data, 'Semua PO'), [{ sku: 'A', pcs_per_koli: 1 }, { sku: 'B', pcs_per_koli: 12 }] as never, 10);
    // 30 ÷ 10 = 3 pcs ÷ isi 1 = 3 koli; 5 ÷ 10 → 1 pcs, di bawah isi 12 → keranjang.
    expect(slots[0]).toMatchObject({ status: 'Koli', koli: 3, sellOut: 3 });
    expect(slots[1]).toMatchObject({ status: 'Keranjang', keranjang: 1, koli: 0 });
  });
});


describe('sell out ÷ 30 hari ÷ 4 shift di rekomendasi', () => {
  it('divides the monthly Kombinasi SKU qty by 30 days and 4 shifts', async () => {
    const { buildComboPlan } = await import('@/lib/combo-relocation');
    const data = { brands: [], kpi: [], dist: [], combos: [], curve: [], coverage: [], pairs: [], pareto_sku: [],
      sku: [{ brand: 'WARDAH', scope: 'Semua PO', sku: 'A', qty: 1800, po: 10 }, { brand: 'WARDAH', scope: 'Semua PO', sku: 'B', qty: 100, po: 10 }] } as unknown as ComboDataset;
    const { koliSlots } = buildComboPlan({ layout: [slot('A', 1, 3, 1), slot('B', 1, 3, 2)], data, scope: 'Semua PO', summaryRows: [], packs: [{ sku: 'A', pcs_per_koli: 5 }, { sku: 'B', pcs_per_koli: 12 }] as never, sizes: [], config: DEFAULT_RACK_CONFIG });
    // 1.800 ÷ 30 ÷ 4 = 15 pcs ÷ isi 5 = 3 koli; 100 ÷ 120 → 1 pcs, di bawah isi 12 = keranjang.
    expect(koliSlots.find(s => s.sku === 'A')).toMatchObject({ sellOut: 15, koli: 3, status: 'Koli' });
    expect(koliSlots.find(s => s.sku === 'B')).toMatchObject({ keranjang: 1, status: 'Keranjang' });
  });

  it('divides pcs per shift by pcs per koli in the recommendation (12.000 ÷ 30 ÷ 4 = 100 pcs, isi 25 = 4 koli)', async () => {
    const { buildComboPlan } = await import('@/lib/combo-relocation');
    const data = { brands: [], kpi: [], dist: [], combos: [], curve: [], coverage: [], pairs: [], pareto_sku: [],
      sku: [{ brand: 'WARDAH', scope: 'Semua PO', sku: 'A', qty: 12000, po: 10 }] } as unknown as ComboDataset;
    const { plan } = buildComboPlan({ layout: [slot('A', 1, 3, 1)], data, scope: 'Semua PO', summaryRows: [], packs: [{ sku: 'A', pcs_per_koli: 25 }] as never, sizes: [], config: DEFAULT_RACK_CONFIG });
    expect(plan.units.find(u => u.sku === 'A')).toMatchObject({ need: 100, status: 'Koli', koli: 4 });
  });
});

describe('Urutan rak Fast Moving', () => {
  const sided = (sku: string, rack: number, side: string, brand = 'Wardah', shelving = 1): WarehouseRow => ({ ...slot(sku, rack, shelving, 1, brand), side });
  /** Rak dengan sisi L dan R, 4 ambalan, berisi SKU pengisi tanpa kebutuhan. */
  const bothSides = (from: number, to: number, brand: string) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .flatMap(rack => ['L', 'R'].flatMap(side => [1, 2, 3, 4].map(shelving => sided(`F-${brand}-${rack}${side}${shelving}`, rack, side, brand, shelving))));

  it('fills rack 1 on both sides R and L before moving to rack 2', () => {
    const skus = Array.from({ length: 13 }, (_, i) => `K${String(i).padStart(2, '0')}`);
    const layout = [...bothSides(1, 2, 'Wardah'), ...skus.map(sku => sided(sku, 2, 'L'))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    const where = (sku: string) => { const s = at(result, sku).slots[0]!; return `${s.side}${s.rack}.${s.shelving}`; };
    expect(skus.slice(0, 6).map(where)).toEqual(Array(6).fill('R1.3'));
    expect(skus.slice(6, 12).map(where)).toEqual(Array(6).fill('L1.3'));
    expect(where('K12')).toBe('R2.3');
  });

  it('puts fast movers of different brands on neighbouring racks, slow ones further back within the brand', () => {
    // Zona B: Make Over rak 1–6, OMG rak 7–10 → Fast Moving Make Over di rak 6, OMG di rak 7.
    const layout = [...bothSides(1, 6, 'Make Over'), ...bothSides(7, 10, 'OMG'), sided('MO-FAST', 1, 'L', 'Make Over'), sided('OMG-FAST', 10, 'L', 'OMG'), sided('MO-SLOW', 6, 'L', 'Make Over')];
    const result = pack(layout, { 'MO-FAST': 5, 'OMG-FAST': 5 });
    expect(at(result, 'MO-FAST').slots[0]).toMatchObject({ rack: 6, shelving: 3 });
    expect(at(result, 'OMG-FAST').slots[0]).toMatchObject({ rack: 7, shelving: 3 });
    // SKU tanpa sell out Make Over tidak menempati rak 6 ambalan 3 di depan Fast Moving.
    expect(at(result, 'MO-SLOW').slots[0]?.brand).toBe('Make Over');
    expect(at(result, 'MO-FAST').slots[0]?.brand).toBe('Make Over');
  });
});
