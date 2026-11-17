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
/**
 * need = sell out per hari (pembagi 1); pcs per koli 1 → 1 = 1 koli, 2 = 2 koli, 4n (n ≥ 2) = n koli (÷ 4 shift).
 * Ukuran default 26 × 18 × 16 cm.
 */
function pack(layout: WarehouseRow[], need: Record<string, number>, groups: ComboGroup[] = [], perKoli: Record<string, number> = {}) {
  const qty = Object.entries(need).map(([sku, value]) => ({ ...slot(sku, 0, 0, 0), qty: value }));
  const packs = Object.keys(need).map(sku => ({ sku, pcs_per_koli: perKoli[sku] ?? 1 })) as never;
  const koliSlots = planKoli(layout, qty, packs, 1);
  return planComboPacking(layout, groups, { koliSlots, sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout), active: new Set(Object.keys(need)) });
}
const at = (result: ReturnType<typeof pack>, sku: string) => result.units.find(u => u.sku === sku)!;

describe('Rekomendasi kombinasi: penempatan menurut kebutuhan koli', () => {
  it('a SKU appears only once per zone: all its koli on a single shelf, even when the layout has it in several positions', () => {
    const layout = [...racks(3), slot('A', 2, 1, 4), slot('A', 3, 4, 4), { ...slot('A', 1, 2, 4), zone: 'AB' }];
    const result = pack(layout, { A: 24 });
    const unit = at(result, 'A');
    expect(unit.slots).toHaveLength(1);
    expect(unit.slots[0]).toMatchObject({ koli: 6, status: 'Koli' });
    expect(result.after.filter(s => s.sku === 'A')).toHaveLength(1);
  });

  it('places a combination together on the front-most shelf, ambalan 3 first', () => {
    const layout = [...racks(5), slot('A', 5, 1, 4), slot('B', 4, 4, 4)];
    const result = pack(layout, { A: 2, B: 2 }, [group(['A', 'B'])]);
    expect(at(result, 'A').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    expect(at(result, 'B').slots[0]?.coordinate).toBe('DAAL-1.3.2');
    expect(result.results[0]?.status).toBe('Satu ambalan');
    expect(at(result, 'A').outcome).toBe('Satu ambalan kombinasi');
  });

  it('puts at most 6 coordinates (SKUs) on one shelf; the next SKU goes to ambalan 2 of the same rack', () => {
    const skus = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7'];
    const layout = [...racks(2), ...skus.map((sku, i) => slot(sku, 2, 1, 4 + i))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    expect(skus.slice(0, 6).map(sku => at(result, sku).slots[0]?.coordinate)).toEqual(['DAAL-1.3.1', 'DAAL-1.3.2', 'DAAL-1.3.3', 'DAAL-1.3.4', 'DAAL-1.3.5', 'DAAL-1.3.6']);
    expect(at(result, 'K7').slots[0]?.coordinate).toBe('DAAL-1.2.1');
    for (const shelf of result.shelves.values()) expect(shelf.pieces.length).toBeLessThanOrEqual(shelf.fill === 'Koli' ? 6 : 10);
  });

  it('never splits a SKU over shelves and accepts fewer koli without marking the SKU missing', () => {
    // 26 × 18 × 16 cm di jarak bersih 37 cm: 190 ÷ 18 = 10 lajur × (60 ÷ 26 = 2) × (37 ÷ 16 = 2) = 40 koli per ambalan.
    const layout = [...racks(2), slot('A', 1, 3, 4)];
    expect(at(pack(layout, { A: 160 }), 'A').slots.map(s => [s.coordinate, s.koli])).toEqual([['DAAL-1.3.1', 40]]);
    const over = at(pack(layout, { A: 164 }), 'A');
    expect(over.slots.map(s => [s.coordinate, s.koli])).toEqual([['DAAL-1.3.1', 40]]);
    expect(over.unplacedKoli).toBe(0);
  });

  it('uses 4 for koli after 3/2 fill up but never uses 1 even when empty', () => {
    const skus = Array.from({ length: 24 }, (_, i) => `K${String(i).padStart(2, '0')}`);
    const layout = [...racks(1), ...skus.map((sku, i) => slot(sku, 1, 1, 4 + i))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    expect(skus.map(sku => at(result, sku).slots[0]?.shelving)).toEqual([...Array(6).fill(3), ...Array(6).fill(2), ...Array(6).fill(4), ...Array(6).fill(undefined)]);
  });

  it('puts at most 10 low-selling keranjang on ambalan 4, the 11th goes to ambalan 1 of the same rack', () => {
    const skus = Array.from({ length: 11 }, (_, i) => `B${String(i).padStart(2, '0')}`);
    const layout = [...racks(2), ...skus.map((sku, i) => slot(sku, 2, 1, 4 + i))];
    // 5 pcs per hari di bawah 80% isi koli 12 = keranjang.
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 5])), [], Object.fromEntries(skus.map(sku => [sku, 12])));
    expect(skus.slice(0, 10).every(sku => at(result, sku).slots[0]?.coordinate.startsWith('DAAL-1.4.'))).toBe(true);
    expect(at(result, 'B09').slots[0]?.coordinate).toBe('DAAL-1.4.10');
    expect(at(result, 'B10').slots[0]?.coordinate).toBe('DAAL-1.1.1');
  });

  it('never mixes koli and keranjang on one shelf', () => {
    const layout = [...racks(2), slot('K', 2, 1, 4), slot('B', 2, 1, 5)];
    const result = pack(layout, { K: 2, B: 5 }, [], { K: 1, B: 12 });
    expect(at(result, 'B').status).toBe('Keranjang');
    expect(at(result, 'K').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    expect(at(result, 'B').slots[0]?.coordinate).toBe('DAAL-1.4.1');
  });

  it('counts SKUs without sell out as keranjang and uses every empty level of the first rack', () => {
    const result = pack([...racks(2), slot('A', 2, 1, 4)], { A: 1 });
    expect(at(result, 'A').slots[0]?.coordinate).toBe('DAAL-1.3.1');
    expect(at(result, 'F111')).toMatchObject({ status: 'Tanpa sell out', kind: 'Keranjang', keranjang: 1 });
    // 24 baskets: rack 1 level 4 (10), 1 (10), then level 2 (4); level 3 contains koli.
    const counts = Object.fromEntries([...result.shelves.values()].map(s => [s.key, s.pieces.length]));
    expect(counts).toMatchObject({ 'D|A|L|1|3': 1, 'D|A|L|1|2': 4, 'D|A|L|2|3': 0, 'D|A|L|2|2': 0, 'D|A|L|1|4': 10, 'D|A|L|1|1': 10, 'D|A|L|2|4': 0 });
  });

  it('one rack holds one brand only: another brand never joins a rack owned by a different brand', () => {
    const layout = [...racks(1), slot('Z', 1, 3, 4, 'Emina')];
    const result = pack(layout, {});
    expect(at(result, 'Z').slots).toHaveLength(0);
    expect(at(result, 'Z').outcome).toBe('Tidak mendapat ambalan');
  });

  it('a brand whose racks are full moves to an unowned rack in the same aisle, keeping one brand per rack', () => {
    const layout = [...racks(1), slot('Z', 1, 3, 4, 'Emina'), slot('E1', 2, 3, 1, 'Unknown'), slot('E2', 2, 3, 2, 'Unknown')].filter(r => r.sku !== 'E1' && r.sku !== 'E2');
    const result = pack(layout, {});
    const brandsPerRack = new Map<number, Set<string>>();
    for (const s of result.shelves.values()) for (const p of s.pieces) brandsPerRack.set(s.rack, (brandsPerRack.get(s.rack) ?? new Set()).add(p.unit.brand));
    expect([...brandsPerRack.values()].every(set => set.size === 1)).toBe(true);
  });

  it('gives GWP / NJ / NFS items ambalan 4 first, regular SKUs keep ambalan 3', () => {
    const named = (sku: string, name: string) => ({ ...slot(sku, 1, 1, 9), name });
    const layout = [...racks(1), named('G1', '[NJ Gift Not For Sale] Lip Cream'), named('G2', 'Wardah NFS Foundation 5ml'), named('G3', 'GWP Pouch'), slot('R', 1, 1, 9)];
    const result = pack(layout, { R: 1 });
    expect(['G1', 'G2', 'G3'].map(sku => at(result, sku).slots[0]?.shelving)).toEqual([4, 4, 4]);
    expect(at(result, 'R').slots[0]?.shelving).toBe(3);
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
  it('divides the monthly combination qty by 30 days, splits by 4 shifts only above 2 koli per day', async () => {
    const { planKoli } = await import('@/lib/koli-plan');
    const { comboSkuQtyRows } = await import('@/lib/combo-relocation');
    const data = { sku: [
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'A', qty: 12000 },
      { brand: 'Semua brand', scope: 'Semua PO', sku: 'A', qty: 12000 },
      { brand: 'WARDAH', scope: 'Semua PO', sku: 'B', qty: 150 },
      { brand: 'WARDAH', scope: 'Multi SKU', sku: 'B', qty: 99999 },
    ] } as unknown as ComboDataset;
    const slots = planKoli([slot('A', 1, 3, 1), slot('B', 1, 3, 2)], comboSkuQtyRows(data, 'Semua PO'), [{ sku: 'A', pcs_per_koli: 25 }, { sku: 'B', pcs_per_koli: 12 }] as never);
    // 12.000 ÷ 30 = 400 pcs/hari = 16 koli → ÷ 4 shift = 100 pcs → 4 koli; 150 ÷ 30 = 5 pcs/hari < 80% isi 12 → keranjang, tidak dibagi 4.
    expect(slots[0]).toMatchObject({ status: 'Koli', koli: 4, sellOut: 100 });
    expect(slots[1]).toMatchObject({ status: 'Keranjang', keranjang: 1, koli: 0, sellOut: 150 });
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

  it('fills koli at 3 then 2 of rack 1 on both sides R and L before moving to rack 2', () => {
    const skus = Array.from({ length: 25 }, (_, i) => `K${String(i).padStart(2, '0')}`);
    const layout = [...bothSides(1, 2, 'Wardah'), ...skus.map(sku => sided(sku, 2, 'L'))];
    const result = pack(layout, Object.fromEntries(skus.map(sku => [sku, 1])));
    const where = (sku: string) => { const s = at(result, sku).slots[0]!; return `${s.side}${s.rack}.${s.shelving}`; };
    expect(skus.slice(0, 6).map(where)).toEqual(Array(6).fill('R1.3'));
    expect(skus.slice(6, 12).map(where)).toEqual(Array(6).fill('L1.3'));
    expect(skus.slice(12, 18).map(where)).toEqual(Array(6).fill('R1.2'));
    expect(skus.slice(18, 24).map(where)).toEqual(Array(6).fill('L1.2'));
    expect(where('K24')).toBe('R1.4');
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

describe('Rak Display yang berfungsi hanya 1–10', () => {
  it('never places a SKU on a Display rack above 10; a SKU sitting on rack 99 moves into racks 1–10', () => {
    const layout = [...racks(10), slot('A', 99, 3, 3), slot('B', 11, 3, 1, 'Wardah', 'L')];
    const result = pack(layout, { A: 2, B: 2 });
    for (const s of result.after) expect(s.rack).toBeGreaterThanOrEqual(1), expect(s.rack).toBeLessThanOrEqual(10);
    expect(at(result, 'A').slots[0]?.rack).toBeLessThanOrEqual(10);
    expect(at(result, 'A').outcome).toBe('Dipindah');
    expect(at(result, 'B').slots[0]?.coordinate.startsWith('L')).toBe(true);
  });

  it('keeps Storage racks above 10 usable', () => {
    const layout = [slot('S1', 12, 3, 1, 'Wardah', 'S')];
    expect(pack(layout, { S1: 2 }).after[0]?.rack).toBe(12);
  });
});

describe('Excel SKU tanpa ambalan / sell out', () => {
  it('lists SKUs without a shelf and SKUs without sell out, one row per SKU per zone', async () => {
    const { comboResultRows, missingRows } = await import('@/lib/combo-relocation');
    // Satu ambalan keranjang saja (rak 1 ambalan 4): 10 muat, sisanya tidak mendapat ambalan.
    const skus = Array.from({ length: 12 }, (_, i) => `N${i + 1}`);
    const layout = skus.map((sku, i) => slot(sku, 1, 4, i + 1));
    const qty = [{ ...slot('N1', 0, 0, 0), qty: 0 }];
    const koliSlots = planKoli(layout, qty, [] as never, 1);
    const result = planComboPacking(layout, [], { koliSlots, sizes: [], config: DEFAULT_RACK_CONFIG, layoutShelves: layoutShelfCounts(layout), active: new Set(['N1']) });
    const { noShelf, noSellOut } = missingRows(comboResultRows(result));
    expect(noShelf).toHaveLength(2);
    expect(noShelf.every(r => r.after === '—')).toBe(true);
    expect(noSellOut).toHaveLength(11);
    expect(noSellOut.some(r => r.sku === 'N1')).toBe(false);
  });
});
