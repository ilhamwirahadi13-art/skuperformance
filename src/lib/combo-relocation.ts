import type { ComboDataset } from '@/lib/sku-combo';
import { normalizeSellOutSettings, type SellOutSettings } from '@/lib/sell-out-settings';
import { coordinateLabel, physicalLocation, physicalLocationLabel, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { koliNeed, physicalShelfKey, planKoli, type KoliSlot, type KoliStatus } from '@/lib/koli-plan';
import type { PackSize } from '@/lib/pack-sizes';
import { defaultKoliSize, type KoliSize } from '@/lib/koli-sizes';
import { capacityReport, layoutShelfCounts, RACK_LENGTH_CM, slotCapacity, type RackConfig, type RackType, type ShelfCapacity, type SlotCapacity } from '@/lib/rack-capacity';

/** Satu kelompok SKU yang sering dipicking bersama (kombinasi Pareto 80% atau pasangan afinitas). */
export type ComboGroup = { key: string; brand: string; source: 'Pareto 80%' | 'Afinitas' | 'Pareto 80% + Afinitas'; label: string; skus: string[]; po: number };

const norm = (value: string) => value.trim().toLowerCase();
const PICK_SHELVES = [3, 2, 4];
const pickShelfRank = (shelving: number) => { const i = PICK_SHELVES.indexOf(shelving); return i < 0 ? PICK_SHELVES.length + shelving : i; };

/** Kombinasi Pareto 80% (≥2 SKU) dan pasangan afinitas per brand dataset kombinasi; duplikat digabung, PO terbesar dulu. */
export function comboGroups(data: ComboDataset, scope: string, brand = 'all'): ComboGroup[] {
  const brands = brand === 'all' ? [...new Set(data.combos.map(c => c.brand))].filter(b => b !== 'Semua brand') : [brand];
  const out = new Map<string, ComboGroup>();
  const add = (group: Omit<ComboGroup, 'key'>) => {
    const key = `${group.brand}|${[...group.skus].sort().join('+')}`;
    const prev = out.get(key);
    if (prev) { if (prev.source !== group.source) prev.source = 'Pareto 80% + Afinitas'; prev.po = Math.max(prev.po, group.po); }
    else out.set(key, { ...group, key });
  };
  for (const b of brands) {
    for (const c of data.combos) if (c.brand === b && c.scope === scope && c.kelas === 'Pareto 80%' && c.jumlah_sku >= 2)
      add({ brand: b, source: 'Pareto 80%', label: c.kombinasi, skus: c.kode_sku.split(' + ').map(s => s.trim()).filter(Boolean), po: c.po });
    for (const p of data.pairs) if (p.brand === b && p.scope === scope)
      add({ brand: b, source: 'Afinitas', label: `${p.nama_a} + ${p.nama_b}`, skus: [p.sku_a, p.sku_b], po: p.po_bersama });
  }
  return [...out.values()].sort((a, b) => b.po - a.po || a.key.localeCompare(b.key));
}


export type GroupStatus = 'Satu ambalan' | 'Sebagian' | 'Kurang dari 2 SKU di layout';
export type GroupResult = { group: ComboGroup; status: GroupStatus; shelf: string; location: string; members: { sku: string; name: string; from: string; to: string; note?: string | undefined }[] };
export type ComboMove = { sku: string; name: string; brand: string; from: string; to: string; reason: string; group: string };
/** Jenis isi satu ambalan After: koli, keranjang, atau SKU tanpa kebutuhan koli. Koli tidak pernah dicampur dengan keranjang. */
export type UnitKind = 'Koli' | 'Keranjang' | 'Lainnya';
export type PackOutcome = 'Satu ambalan kombinasi' | 'Dipindah' | 'Tetap' | 'Ke rak akhir' | 'Mengisi sisa ambalan' | 'Tidak mendapat ambalan' | 'Tidak dihitung ulang';
/** `filler` = SKU tanpa kebutuhan koli yang mengisi sisa panjang ambalan koli, dihitung 1 koli ukurannya (atau ukuran default). */
type Piece = { shelf: string; koli: number; filler?: boolean };

/** Satu SKU di satu jenis lokasi + lorong; koli yang tidak muat digeser ke ambalan di sampingnya (`pieces`). */
export type PackUnit = {
  key: string; sku: string; name: string; brand: string; location_type: string; aisle: string; before: WarehouseRow[]; qty: number;
  sellOutMonth: number; need: number; pcsPerKoli: number | null; koli: number; keranjang: number; status: KoliStatus; kind: UnitKind; active: boolean;
  group: string; pieces: Piece[]; unplacedKoli: number; outcome: PackOutcome; reason: string; slots: KoliSlot[];
};
/** `fill` = Koli (panjang rak) atau Posisi (keranjang & SKU tanpa kebutuhan, dihitung per posisi). */
type PackShelf = { key: string; location_type: string; aisle: string; zone: string; side: string; rack: number; shelving: number; owner: string; brands: Set<string>; positions: number; maxPositions: number; fill: 'Koli' | 'Posisi' | null; usedCm: number; koli: number; pieces: { unit: PackUnit; koli: number; filler?: boolean }[] };

/** Satu ambalan menampung paling banyak 6 koordinat (urutan item 1–6 = 6 barang/SKU); SKU berikutnya digeser ke ambalan di sampingnya. */
export const MAX_ITEMS_PER_SHELF = 6;
/** Ambalan keranjang menampung paling banyak 10 keranjang (koordinat). */
export const MAX_KERANJANG_PER_SHELF = 10;
const hasBasket = (shelf: { pieces: { unit: { kind: string } }[] }) => shelf.pieces.some(p => p.unit.kind === 'Keranjang');
/** Batas koordinat ambalan posisi: 10 bila ambalan (atau SKU yang akan masuk) berisi keranjang, selain itu 6. */
const positionLimit = (shelf: { pieces: { unit: { kind: string } }[] }, unit: { kind: string }) => unit.kind === 'Keranjang' || hasBasket(shelf) ? MAX_KERANJANG_PER_SHELF : MAX_ITEMS_PER_SHELF;

/** SKU tanpa sell out dihitung keranjang (maks. 10 per ambalan) agar semua SKU muat di lorongnya. */
const unitKind = (status: KoliStatus): UnitKind => status === 'Koli' ? 'Koli' : status === 'Keranjang' || status === 'Tanpa sell out' ? 'Keranjang' : 'Lainnya';
/** Dalam satu rak sisi R dulu lalu L, baru pindah ke rak berikutnya. */
const sideRank = (side: string) => side === 'R' ? 0 : side === 'L' ? 1 : 2;
/** Rak 0 selalu paling akhir (paling belakang). */
const LAST_RACK = 1e9;
/** Rak Display (termasuk Promotion Display) yang berfungsi hanya rak 1–10. */
export const DISPLAY_RACK_MIN = 1, DISPLAY_RACK_MAX = 10;
/** Ambalan boleh jadi tujuan After? Display/Promotion Display hanya rak 1–10; rak lain (mis. 99) tidak dipakai. */
export const usableRack = (location_type: string, rack: number) => physicalLocation(location_type) !== 'D' || (rack >= DISPLAY_RACK_MIN && rack <= DISPLAY_RACK_MAX);
/** GWP / NJ / NFS (gift, not for sale) diprioritaskan ke ambalan 4. */
export const isGiftSku = (name: string) => /\b(GWP|NJ|NFS)\b|not\s+for\s+sale/i.test(name);
/** Series inferred from the product name; ignore gift markers, pack sizes and shade numbers. */
export function productSeries(name: string, brand: string) {
  const clean = norm(name).replace(/\b(gwp|nj|nfs)\b|not\s+for\s+sale/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:ml|gr|g|pcs|pc)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const brandWords = new Set(norm(brand).split(/\s+/));
  return clean.split(/\s+/).filter(word => word && !brandWords.has(word)).slice(0, 3).join(' ');
}

/**
 * Titik temu Fast Moving per lorong. Lorong satu merek: null (mulai rak 1). Lorong multi-merek: batas antara dua blok
 * merek yang bersebelahan dengan kebutuhan picking terbesar (mis. Make Over rak 1–6 | OMG rak 7–10 → 6,5), sehingga
 * Fast Moving tiap merek berdampingan di batas itu dan SKU lambat merek itu menjauh ke belakang.
 */
export function fastMeetingPoint(rackOwners: [number, string][], volume: (brand: string) => number): number | null {
  const seq = rackOwners.filter(([rack]) => rack > 0).sort((a, b) => a[0] - b[0]);
  let best: number | null = null, score = -1;
  for (let i = 0; i + 1 < seq.length; i++) {
    const current = seq[i], next = seq[i + 1];
    if (!current || !next) continue;
    const [rackA, brandA] = current, [rackB, brandB] = next;
    if (brandA === brandB) continue;
    const s = volume(brandA) + volume(brandB);
    if (s > score) { score = s; best = (rackA + rackB) / 2; }
  }
  return best;
}
const shelfName = (shelf: Pick<PackShelf, 'location_type' | 'aisle' | 'side' | 'rack' | 'shelving'>) => `${shelf.location_type}${shelf.aisle}${shelf.side}-${shelf.rack}.${shelf.shelving}`;

export type PackOptions = {
  /** Sell out per hari per slot dari `planKoli` pada Layout Gudang (qty Kombinasi SKU per bulan ÷ 30 hari); koli dihitung dengan `koliNeed`. */
  koliSlots: KoliSlot[]; sizes: KoliSize[]; config: RackConfig; layoutShelves: Map<string, number>;
  pickPo?: Map<string, number>; active?: Set<string>; brand?: string;
  replenishments?: number;
};

/**
 * Rekomendasi penempatan (simulasi). Layout Gudang hanya dipakai untuk Before dan untuk tahu rak/ambalan mana
 * milik merek apa; posisi After disusun ulang menurut kebutuhan koli:
 * - satu SKU hanya satu koordinat per lorong (semua kolinya dalam satu ambalan; yang tidak muat di ambalan mana pun dicatat);
 * - semua koli dahulu, satu rak sebelum rak berikutnya: 3 R/L → 2 R/L → 4 R/L; bukan ambalan 1;
 *   lalu keranjang sell out rendah / GWP / NJ / NFS pada semua ambalan kosong, dikelompokkan per seri;
 * - kombinasi (PO terbesar dulu) diisi berdampingan, lalu SKU aktif lain (paling sering dipicking dulu),
 *   terakhir SKU tanpa kombinasi / sell out (dihitung keranjang) sehingga berada di rak paling akhir;
 * - koli dan keranjang tidak dicampur; ambalan merek sendiri dulu, lalu ambalan lain di lorong dan jenis lokasi yang sama
 *   agar semua SKU masuk lorongnya.
 * Setiap ambalan berisi paling banyak 6 barang (koordinat urutan 1–6), ambalan keranjang paling banyak 10 keranjang;
 * ambalan koli juga dibatasi panjang 190 cm.
 */
export function planComboPacking(layout: WarehouseRow[], groups: ComboGroup[], options: PackOptions) {
  const { koliSlots, sizes, config, layoutShelves } = options;
  const pickPo = options.pickPo ?? new Map<string, number>();
  const brandOnly = options.brand && options.brand !== 'all' ? norm(options.brand) : null;
  const sizeBySku = new Map(sizes.map(size => [size.sku, size]));

  // Ambalan fisik dari Layout Gudang; pemilik = merek terbanyak di ambalan itu sekarang.
  const shelves = new Map<string, PackShelf>();
  const brandCount = new Map<string, Map<string, number>>();
  for (const row of layout) {
    const key = physicalShelfKey(row);
    const shelf = shelves.get(key) ?? { key, location_type: physicalLocation(row.location_type), aisle: zoneAisle(row.zone), zone: row.zone, side: row.side, rack: row.rack, shelving: row.shelving, owner: '', brands: new Set<string>(), positions: MAX_ITEMS_PER_SHELF, maxPositions: MAX_ITEMS_PER_SHELF, fill: null, usedCm: 0, koli: 0, pieces: [] };
    shelf.brands.add(norm(row.brand));
    const counts = brandCount.get(key) ?? new Map<string, number>();
    counts.set(norm(row.brand), (counts.get(norm(row.brand)) ?? 0) + 1);
    brandCount.set(key, counts); shelves.set(key, shelf);
  }
  for (const [key, counts] of brandCount) shelves.get(key)!.owner = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];

  // Unit = SKU per jenis lokasi + lorong: satu SKU hanya satu koordinat per lorong; sell out per hari dijumlahkan dari semua posisinya.
  const units = new Map<string, PackUnit>();
  const daily = new Map<PackUnit, number>();
  layout.forEach((row, index) => {
    const type = physicalLocation(row.location_type), aisle = zoneAisle(row.zone);
    const key = [row.sku, type, aisle].join('|');
    const k = koliSlots[index];
    const unit = units.get(key) ?? { key, sku: row.sku, name: row.name, brand: row.brand, location_type: type, aisle, before: [], qty: 0, sellOutMonth: 0, need: 0, pcsPerKoli: k?.pcsPerKoli ?? null, koli: 0, keranjang: 0, status: 'Tanpa sell out' as KoliStatus, kind: 'Lainnya' as UnitKind, active: options.active ? options.active.has(row.sku) : true, group: '', pieces: [], unplacedKoli: 0, outcome: 'Tetap' as PackOutcome, reason: '', slots: [] };
    unit.before.push(row); unit.qty += row.qty; unit.sellOutMonth += k?.sellOutMonth ?? 0;
    daily.set(unit, (daily.get(unit) ?? 0) + (k?.sellOutDay ?? 0));
    units.set(key, unit);
  });
  for (const unit of units.values()) {
    // Aturan sama dengan Koli per ambalan: < 80% isi koli = keranjang, mendekati 1 koli = 1 koli, > 2 koli per hari ÷ 4 shift (min. 2 koli).
    const need = koliNeed(daily.get(unit) ?? 0, unit.pcsPerKoli, options.replenishments);
    unit.status = need.status; unit.need = need.pcs; unit.koli = need.koli;
    unit.kind = unitKind(unit.status);
    if (isGiftSku(unit.name)) {
      unit.status = 'Keranjang'; unit.kind = 'Keranjang'; unit.koli = 0;
    }
    if (unit.kind === 'Keranjang') unit.need = Math.ceil(unit.sellOutMonth - 1e-9);
    unit.keranjang = unit.kind === 'Keranjang' ? 1 : 0;
  }
  const gift = (unit: PackUnit) => isGiftSku(unit.name);

  // Hanya ambalan di rak yang berfungsi yang boleh jadi tujuan After (Display: rak 1–10); SKU di rak lain ikut dipindah.
  const targetShelves = [...shelves.values()].filter(s => usableRack(s.location_type, s.rack));
  // Urutan rak per lorong: titik temu Fast Moving antar merek (lorong multi-merek) atau rak 1 (lorong satu merek).
  const aisleOf = (s: { location_type: string; aisle: string }) => `${s.location_type}|${s.aisle}`;
  const rackOwnerCounts = new Map<string, Map<number, Map<string, number>>>();
  for (const shelf of targetShelves) {
    if (!shelf.owner) continue;
    const racks = rackOwnerCounts.get(aisleOf(shelf)) ?? new Map<number, Map<string, number>>();
    const counts = racks.get(shelf.rack) ?? new Map<string, number>();
    counts.set(shelf.owner, (counts.get(shelf.owner) ?? 0) + 1);
    racks.set(shelf.rack, counts); rackOwnerCounts.set(aisleOf(shelf), racks);
  }
  // Satu rak = satu merek: pemilik rak = merek mayoritas ambalan di Layout; rak yang sudah terisi di After terkunci untuk merek itu.
  const rackKey = (s: PackShelf) => `${aisleOf(s)}|${s.rack}`;
  const rackOwner = new Map<string, string>();
  for (const [aisle, racks] of rackOwnerCounts) for (const [rack, counts] of racks) rackOwner.set(`${aisle}|${rack}`, [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]);
  const rackClaim = new Map<string, string>();
  const aisleBrands = new Map<string, Set<string>>();
  for (const unit of units.values()) aisleBrands.set(aisleOf(unit), (aisleBrands.get(aisleOf(unit)) ?? new Set()).add(norm(unit.brand)));
  const brandVolume = new Map<string, number>();
  for (const unit of units.values()) { const key = `${aisleOf(unit)}|${norm(unit.brand)}`; brandVolume.set(key, (brandVolume.get(key) ?? 0) + (daily.get(unit) ?? 0)); }
  const meeting = new Map<string, number | null>();
  for (const [aisle, racks] of rackOwnerCounts) {
    const owners = [...racks].map(([rack, counts]): [number, string] => [rack, [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]]);
    meeting.set(aisle, fastMeetingPoint(owners, brand => brandVolume.get(`${aisle}|${brand}`) ?? 0));
  }
  const rackRank = (shelf: PackShelf) => {
    if (shelf.rack <= 0) return LAST_RACK;
    const point = meeting.get(aisleOf(shelf));
    return point == null ? shelf.rack : Math.abs(shelf.rack - point);
  };
  /**
   * Rack first: koli 3 → 2 → 4 (never 1), baskets 4 → 1 → 2 → 3, R and L per level.
   */
  const giftShelfRank = (level: number) => level === 4 ? 0 : level === 1 ? 1 : 2 + level;
  const orderBy = (levelRank: (shelving: number) => number) => (a: PackShelf, b: PackShelf) =>
    rackRank(a) - rackRank(b) || a.rack - b.rack || levelRank(a.shelving) - levelRank(b.shelving) || sideRank(a.side) - sideRank(b.side) || a.side.localeCompare(b.side);
  const regularOrder = orderBy(pickShelfRank), giftOrder = orderBy(giftShelfRank);
  const orderFor = (unit: PackUnit) => gift(unit) ? giftOrder : regularOrder;

  const repack = (unit: PackUnit) => !brandOnly || norm(unit.brand) === brandOnly;
  const areaCache = new Map<string, PackShelf[]>();
  const areaShelves = (unit: PackUnit) => {
    const cacheKey = [unit.location_type, unit.aisle, norm(unit.brand), gift(unit)].join('|');
    const hit = areaCache.get(cacheKey);
    if (hit) return hit;
    const inAisle = targetShelves.filter(s => s.location_type === unit.location_type && s.aisle === unit.aisle);
    const own = inAisle.filter(s => (rackOwner.get(rackKey(s)) ?? s.owner) === norm(unit.brand));
    const list = (own.length ? own : inAisle.filter(s => s.brands.has(norm(unit.brand)))).sort(orderFor(unit));
    areaCache.set(cacheKey, list);
    return list;
  };
  // Fallback hanya ke rak tanpa pemilik, atau rak milik merek yang tidak punya SKU di lorong ini.
  const aisleShelves = (unit: PackUnit) => targetShelves.filter(s => {
    if (s.location_type !== unit.location_type || s.aisle !== unit.aisle) return false;
    const owner = rackOwner.get(rackKey(s));
    return !owner || owner === norm(unit.brand) || !aisleBrands.get(aisleOf(s))?.has(owner);
  }).sort(orderFor(unit));
  // Prefix koordinat After mengikuti posisi SKU dengan stok terbanyak (D atau L tetap seperti asalnya).
  const baseRow = (unit: PackUnit) => unit.before.reduce((best, row) => row.qty > best.qty ? row : best, unit.before[0]!);
  const probe = (unit: PackUnit, shelf: PackShelf, position: number, koli: number, filler = false): KoliSlot => ({
    ...baseRow(unit), zone: shelf.zone, side: shelf.side, rack: shelf.rack, shelving: shelf.shelving, item_position: position, qty: unit.qty,
    coordinate: '', sellOut: unit.kind === 'Koli' ? koli * (unit.pcsPerKoli ?? 0) : unit.need, sellOutDay: daily.get(unit) ?? 0, sellOutMonth: Math.round(unit.sellOutMonth),
    pcsPerKoli: unit.pcsPerKoli, koli, keranjang: filler ? 0 : unit.keranjang, status: filler ? 'Koli' : unit.status, area: null,
  });
  /** Panjang rak (cm) untuk `koli` koli unit ini di ambalan; null = tidak muat. */
  const widthFor = (unit: PackUnit, shelf: PackShelf, koli: number, filler = false) => {
    const cap = slotCapacity(probe(unit, shelf, 1, koli, filler), sizeBySku.get(unit.sku) ?? defaultKoliSize(unit.sku), config, layoutShelves);
    return cap.status === 'Layak' ? cap.widthCm : null;
  };
  /** Koli terbanyak (≤ `want`) yang masih muat di sisa panjang ambalan. */
  const koliFitting = (unit: PackUnit, shelf: PackShelf, want: number) => {
    const room = RACK_LENGTH_CM - shelf.usedCm + 1e-9;
    const ok = (n: number) => { const w = widthFor(unit, shelf, n); return w != null && w <= room; };
    if (ok(want)) return want;
    let lo = 0, hi = want;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (ok(mid)) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const put = (unit: PackUnit, shelf: PackShelf, koli: number, filler = false) => {
    if (koli || filler) { shelf.usedCm += widthFor(unit, shelf, koli, filler) ?? 0; shelf.koli += koli; }
    shelf.fill = unit.kind === 'Koli' || filler ? 'Koli' : 'Posisi';
    rackClaim.set(rackKey(shelf), norm(unit.brand));
    shelf.pieces.push({ unit, koli, ...(filler ? { filler } : {}) }); unit.pieces.push({ shelf: shelf.key, koli, ...(filler ? { filler } : {}) });
  };
  /**
   * Satu SKU = satu koordinat: reserve one koli before allocating any extra quantities.
   * Reduced quantities do not count as missing SKUs.
   */
  const placeIn = (unit: PackUnit, list: PackShelf[]) => {
    const claimOk = (shelf: PackShelf) => { const c = rackClaim.get(rackKey(shelf)); return !c || c === norm(unit.brand); };
    list = list.filter(shelf => claimOk(shelf) && (unit.kind === 'Koli' || unit.kind === 'Lainnya' ? PICK_SHELVES.includes(shelf.shelving) : [1, 2, 3, 4].includes(shelf.shelving)));
    if (unit.kind === 'Koli') {
      for (const shelf of list) {
        if ((shelf.fill && shelf.fill !== 'Koli') || shelf.pieces.length >= MAX_ITEMS_PER_SHELF) continue;
        const n = koliFitting(unit, shelf, 1);
        if (n <= 0) continue;
        put(unit, shelf, n);
        return true;
      }
      return false;
    }
    // SKU tanpa isi koli mengisi sisa panjang ambalan koli (dihitung 1 koli); keranjang & SKU tanpa sell out di ambalan keranjang (maks. 10).
    const filler = unit.kind === 'Lainnya';
    for (const shelf of list) {
      if (shelf.fill === 'Koli') {
        if (!filler || shelf.pieces.length >= MAX_ITEMS_PER_SHELF) continue;
        const w = widthFor(unit, shelf, 1, true);
        if (w == null || shelf.usedCm + w > RACK_LENGTH_CM + 1e-9) continue;
        put(unit, shelf, 1, true); return true;
      }
      if (shelf.pieces.length >= positionLimit(shelf, unit)) continue;
      put(unit, shelf, 0); return true;
    }
    return false;
  };

  // Urutan kebutuhan: kombinasi (PO terbesar) berdampingan → SKU aktif lain (paling sering dipicking) → SKU tanpa kombinasi/sell out.
  const byKeySku = new Map<string, PackUnit[]>();
  for (const unit of units.values()) byKeySku.set(unit.sku, [...(byKeySku.get(unit.sku) ?? []), unit]);
  const memberships = new Map<PackUnit, Set<string>>();
  const sequence: PackUnit[] = [];
  const queued = new Set<PackUnit>();
  const usableGroups: { group: ComboGroup; members: PackUnit[] }[] = [];
  const results: GroupResult[] = [];
  for (const group of groups) {
    const present = group.skus.flatMap(sku => (byKeySku.get(sku) ?? []).filter(repack));
    const areas = new Map<string, PackUnit[]>();
    for (const unit of present) { const key = [unit.location_type, unit.aisle, norm(unit.brand)].join('|'); areas.set(key, [...(areas.get(key) ?? []), unit]); }
    const usable = [...areas.values()].filter(list => list.length >= 2);
    if (!usable.length) {
      results.push({ group, status: 'Kurang dari 2 SKU di layout', shelf: '', location: '', members: present.map(u => ({ sku: u.sku, name: u.name, from: coordinateLabel(u.before[0]!), to: coordinateLabel(u.before[0]!) })) });
      continue;
    }
    for (const members of usable) {
      usableGroups.push({ group, members });
      for (const u of members) { memberships.set(u, (memberships.get(u) ?? new Set()).add(group.label)); if (!u.group) u.group = group.label; if (!queued.has(u)) { queued.add(u); sequence.push(u); } }
    }
  }
  const rank = (u: PackUnit) => [pickPo.get(u.sku) ?? 0, u.need] as const;
  const rest = [...units.values()].filter(u => repack(u) && !queued.has(u));
  sequence.push(...rest.filter(u => u.active).sort((a, b) => rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1] || a.sku.localeCompare(b.sku)));
  sequence.push(...rest.filter(u => !u.active).sort((a, b) => b.qty - a.qty || a.sku.localeCompare(b.sku)));
  const kindOrder: Record<UnitKind, number> = { Koli: 0, Keranjang: 1, Lainnya: 2 };
  // Urutan stabil: koli dulu, lalu keranjang, lalu SKU tanpa isi koli; aktif sebelum yang tidak aktif; urutan kombinasi/picking dipertahankan.
  const sellOutPriority = (a: PackUnit, b: PackUnit) => Math.abs(b.sellOutMonth - a.sellOutMonth) > 1e-9 ? b.sellOutMonth - a.sellOutMonth : 0;
  const ordered = sequence.map((u, i) => ({ u, i })).sort((a, b) => kindOrder[a.u.kind] - kindOrder[b.u.kind] || sellOutPriority(a.u, b.u) || Number(!a.u.active) - Number(!b.u.active) || a.i - b.i).map(x => x.u);
  const done = (u: PackUnit) => u.pieces.length > 0;
  const series = (u: PackUnit) => productSeries(u.name, u.brand);
  // Group gifts and basket/low-selling items by series, keeping higher sell out first within each series.
  const seriesOrder = (a: PackUnit, b: PackUnit) => norm(a.brand).localeCompare(norm(b.brand)) || Number(!a.active) - Number(!b.active) || series(a).localeCompare(series(b)) || (daily.get(b) ?? 0) - (daily.get(a) ?? 0) || a.sku.localeCompare(b.sku);
  const gifts = ordered.filter(gift).sort(seriesOrder);
  const regular = [...ordered.filter(u => !gift(u) && u.kind === 'Koli'), ...ordered.filter(u => !gift(u) && u.kind !== 'Koli').sort(seriesOrder)];
  const fillRacks = (phase: PackUnit[], candidates: (unit: PackUnit) => PackShelf[], fallback: boolean) => {
    const areas = new Map<string, PackUnit[]>();
    for (const u of phase) {
      const key = fallback ? aisleOf(u) : `${aisleOf(u)}|${norm(u.brand)}`;
      const list = areas.get(key) ?? []; list.push(u); areas.set(key, list);
    }
    for (const areaUnits of areas.values()) {
      const members = new Set(areaUnits);
      const areaGifts = gifts.filter(u => members.has(u)), areaRegular = regular.filter(u => members.has(u));
      const racksInArea = [...new Set(areaUnits.flatMap(u => candidates(u)))].sort(regularOrder);
      const rackKeys = [...new Set(racksInArea.map(s => s.rack))];
      for (const rack of rackKeys) {
        const listFor = (u: PackUnit) => candidates(u).filter(s => s.rack === rack);
        const place = (u: PackUnit, list: PackShelf[]) => {
          if (done(u) || !placeIn(u, list)) return;
          if (fallback) u.reason = 'Rak merek sendiri penuh → rak kosong terdekat di lorong yang sama (tetap satu merek per rak)';
        };
        for (const u of areaGifts) {
          // Keep a series together on an already opened gift shelf of the same preferred level.
          const list = listFor(u).sort((a, b) => giftShelfRank(a.shelving) - giftShelfRank(b.shelving) ||
            Number(!a.pieces.some(p => gift(p.unit) && series(p.unit) === series(u))) - Number(!b.pieces.some(p => gift(p.unit) && series(p.unit) === series(u))) || giftOrder(a, b));
          place(u, list);
        }
        const giftsRemaining = areaGifts.some(u => !done(u));
        for (const u of areaRegular) {
          const list = listFor(u).filter(s => {
            if (!s.pieces.some(p => gift(p.unit))) return true;
            // Gift shelves stay gift-only until gifts run out; only low-selling baskets may fill the remainder.
            return !giftsRemaining && u.kind === 'Keranjang';
          }).sort(u.kind === 'Keranjang' ? giftOrder : regularOrder);
          place(u, list);
        }
      }
    }
  };
  // Finish every koli placement, including same-aisle overflow, before baskets claim empty shelves.
  const koliPhase = ordered.filter(u => u.kind === 'Koli');
  const basketPhase = ordered.filter(u => u.kind !== 'Koli');
  fillRacks(koliPhase, areaShelves, false);
  fillRacks(koliPhase, aisleShelves, true);
  // Every eligible koli SKU gets a coordinate first. Top up only within that coordinate,
  // so large sell-out needs cannot consume the space needed by later SKUs.
  for (const unit of koliPhase) {
    const piece = unit.pieces[0];
    if (!piece) continue;
    const shelf = shelves.get(piece.shelf);
    const occupant = shelf?.pieces.find(p => p.unit === unit);
    if (!shelf || !occupant) continue;
    const originalWidth = widthFor(unit, shelf, piece.koli) ?? 0;
    shelf.usedCm -= originalWidth;
    const total = koliFitting(unit, shelf, unit.koli);
    const placed = Math.max(piece.koli, total);
    shelf.usedCm += widthFor(unit, shelf, placed) ?? originalWidth;
    shelf.koli += placed - piece.koli;
    piece.koli = placed; occupant.koli = placed;
  }
  // Admission precedes series/gift arrangement: low-selling gifts or an alphabetically
  // earlier series must not displace higher-selling baskets when the aisle is full.
  const admitted = new Set<PackUnit>();
  const basketAreas = new Map<string, PackUnit[]>();
  for (const unit of basketPhase) {
    const key = aisleOf(unit);
    const list = basketAreas.get(key) ?? []; list.push(unit); basketAreas.set(key, list);
  }
  for (const [key, list] of basketAreas) {
    const capacity = targetShelves.filter(s => aisleOf(s) === key && [1, 2, 3, 4].includes(s.shelving) && s.fill !== 'Koli')
      .reduce((sum, shelf) => sum + Math.max(0, MAX_KERANJANG_PER_SHELF - shelf.pieces.length), 0);
    const baskets = list.filter(u => u.kind === 'Keranjang').sort((a, b) => b.sellOutMonth - a.sellOutMonth || a.sku.localeCompare(b.sku));
    for (const unit of baskets.slice(0, capacity)) admitted.add(unit);
    for (const unit of list.filter(u => u.kind !== 'Keranjang')) admitted.add(unit);
  }
  const admittedBaskets = basketPhase.filter(u => admitted.has(u));
  fillRacks(admittedBaskets, areaShelves, false);
  fillRacks(admittedBaskets, aisleShelves, true);
  for (const u of ordered) if (!done(u)) {
    u.outcome = 'Tidak mendapat ambalan';
    u.reason = u.kind === 'Keranjang' && !admitted.has(u) ? 'Kapasitas zona penuh → takeout dari sell out terkecil' : !areaShelves(u).length ? 'Merek tidak punya ambalan di lorong ini' : 'Tidak muat di satu ambalan mana pun di lorong ini';
  }

  // Slot After: urutan item 1..n per ambalan sesuai urutan pengisian. SKU merek lain (filter merek) tetap di posisi Before.
  const after: KoliSlot[] = [];
  for (const shelf of shelves.values()) shelf.pieces.forEach((piece, index) => {
    const slot = probe(piece.unit, shelf, index + 1, piece.koli, piece.filler);
    slot.coordinate = coordinateLabel(slot); slot.from = piece.unit.before.map(r => coordinateLabel(r)).join(', ');
    piece.unit.slots.push(slot); after.push(slot);
  });
  const shelfOfPiece = (unit: PackUnit) => new Set(unit.pieces.map(p => p.shelf));
  for (const unit of units.values()) {
    if (unit.pieces.length) {
      const beforeShelves = new Set(unit.before.map(physicalShelfKey));
      const onShelves = shelfOfPiece(unit);
      const same = beforeShelves.size === 1 && beforeShelves.has(unit.pieces[0]!.shelf);
      const mine = memberships.get(unit);
      const mate = mine ? [...units.values()].find(u => u !== unit && [...shelfOfPiece(u)].some(k => onShelves.has(k)) && [...(memberships.get(u) ?? [])].some(label => mine.has(label))) : undefined;
      if (mate) unit.group = [...mine!].find(label => memberships.get(mate)!.has(label))!;
      const spareNote = unit.reason.startsWith('Ambalan merek sendiri penuh') ? unit.reason : '';
      const fill = unit.pieces.some(p => p.filler) ? ' · mengisi sisa ambalan koli (dihitung 1 koli)' : '';
      const lost = unit.unplacedKoli ? ` · ${unit.unplacedKoli} koli tidak muat dalam satu ambalan` : '';
      const giftNote = gift(unit) ? ` · GWP / NJ / NFS per seri → ambalan ${unit.slots[0]?.shelving ?? '—'}` : '';
      const offRack = unit.before.some(r => !usableRack(r.location_type ?? 'D', r.rack)) ? ` · Before di luar rak ${DISPLAY_RACK_MIN}–${DISPLAY_RACK_MAX} → dipindah ke rak ${DISPLAY_RACK_MIN}–${DISPLAY_RACK_MAX}` : '';
      unit.outcome = mate ? 'Satu ambalan kombinasi' : fill && !same ? 'Mengisi sisa ambalan' : !unit.active ? same ? 'Tetap' : 'Ke rak akhir' : same ? 'Tetap' : 'Dipindah';
      unit.reason = spareNote || (mate ? `Berdampingan dengan kombinasi ${unit.group}` : gift(unit) ? 'GWP / NJ / NFS → keranjang di ambalan yang tersedia setelah kolian' : fill ? 'Pcs per koli belum diisi' : !unit.active ? 'Tidak ada di kombinasi / sell out → keranjang setelah kolian' : unit.kind === 'Koli' ? `${unit.pieces[0]?.koli ?? 0} koli dalam satu ambalan — semua SKU kebagian dahulu` : 'Keranjang — qty sumber utuh, tanpa pembagi hari/replenishment');
      unit.reason += fill && unit.reason !== 'Pcs per koli belum diisi' ? fill : '';
      unit.reason += lost + giftNote + offRack;
    } else if (!repack(unit)) {
      unit.outcome = 'Tidak dihitung ulang'; unit.reason = 'Merek lain — tetap di posisi Layout Gudang';
      unit.slots = unit.before.map(row => ({ ...row, coordinate: coordinateLabel(row), from: coordinateLabel(row), sellOut: unit.need, sellOutMonth: Math.round(unit.sellOutMonth), pcsPerKoli: unit.pcsPerKoli, koli: unit.koli, keranjang: unit.keranjang, status: unit.status, area: null }));
      after.push(...unit.slots);
    }
  }
  for (const { group, members } of usableGroups) {
    const all = new Set(members.flatMap(u => u.pieces.map(p => p.shelf)));
    const main = members[0]!.pieces[0]?.shelf;
    results.push({
      group, status: all.size === 1 && members.every(u => u.pieces.length && !u.unplacedKoli) ? 'Satu ambalan' : 'Sebagian', shelf: main ? shelfName(shelves.get(main)!) : '', location: members[0]!.location_type,
      members: members.map(u => ({ sku: u.sku, name: u.name, from: u.before.map(r => coordinateLabel(r)).join(', '), to: u.pieces.length ? u.pieces.map(p => shelfName(shelves.get(p.shelf)!)).join(', ') : '—', note: !u.pieces.length ? u.reason : undefined })),
    });
  }
  const report = capacityReport(after, sizes, config, layoutShelves);
  const moves: ComboMove[] = [...units.values()].filter(u => u.outcome !== 'Tetap' && u.outcome !== 'Tidak dihitung ulang')
    .map(u => ({ sku: u.sku, name: u.name, brand: u.brand, from: u.before.map(r => coordinateLabel(r)).join(', '), to: u.slots.map(slot => slot.coordinate).join(', ') || '—', reason: u.reason, group: u.group }));
  return { units: [...units.values()], shelves, results, moves, after, report };
}

export type ComboPack = ReturnType<typeof planComboPacking>;

/**
 * Qty (pcs) per SKU dari Kombinasi SKU untuk cakupan terpilih, dalam bentuk baris yang dibaca `planKoli`:
 * qty ÷ pcs per koli → koli (dibulatkan ke atas); di bawah isi satu koli → keranjang.
 */
export function comboSkuQtyRows(data: ComboDataset, scope: string): WarehouseRow[] {
  const qty = new Map<string, number>();
  for (const row of data.sku) if (row.scope === scope) qty.set(row.sku, Math.max(qty.get(row.sku) ?? 0, row.qty));
  return [...qty].map(([sku, value]) => ({ sku, name: '', brand: '', zone: '', side: '', rack: 0, shelving: 0, qty: value }));
}

/** PO per SKU dari Kombinasi SKU (cakupan terpilih, per brand) untuk memilih SKU yang paling jarang ikut tergeser. */
export function skuPickCounts(data: ComboDataset, scope: string) {
  const map = new Map<string, number>();
  for (const row of data.sku) if (row.scope === scope && row.brand !== 'Semua brand') map.set(row.sku, Math.max(map.get(row.sku) ?? 0, row.po));
  return map;
}

export function downloadComboMovesCsv(moves: ComboMove[]) {
  const header = ['Barcode', 'Nama SKU', 'Merek', 'Dari', 'Ke', 'Alasan', 'Kombinasi'];
  const csv = [header, ...moves.map(m => [m.sku, m.name, m.brand, m.from, m.to, m.reason, m.group])]
    .map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'rekomendasi-perpindahan-kombinasi.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}


export type ComboResultRow = {
  sku: string; name: string; brand: string; aisleKey: string; before: string; after: string; shelfKey: string | null; kind: PackOutcome; group: string; qty: number; reason: string;
  /** false = SKU tidak ada di Kombinasi SKU maupun sell out Ringkasan. */
  active: boolean;
  rackType: RackType; clearanceCm: number | null; comboQty: number; comboQtyMonth: number; pcsPerKoli: number | null; koli: number; koliStatus: KoliSlot['status'];
  capacityKoli: number | null; usedCm: number; capacityStatus: SlotCapacity['status'] | 'Tidak mendapat ambalan'; shelfUsedCm: number | null; shelfRemainingCm: number | null; shelfRemainingM2: number | null; shelfStatus: ShelfCapacity['status'] | null; note: string;
};

/** Satu baris per SKU (per lorong): koordinat Before (semua posisi di Layout Gudang) dan After, plus kapasitas nyata di ambalan After. */
export function comboResultRows(pack: ComboPack): ComboResultRow[] {
  return pack.units.flatMap((unit): ComboResultRow[] => {
    const base = { sku: unit.sku, name: unit.name, brand: unit.brand, aisleKey: `${unit.location_type}|${unit.aisle}`, before: unit.before.map(r => coordinateLabel(r)).join(', '), kind: unit.outcome, group: unit.group, qty: unit.qty, reason: unit.reason, active: unit.active,
      comboQty: unit.need, comboQtyMonth: Math.round(unit.sellOutMonth), pcsPerKoli: unit.pcsPerKoli, koli: unit.koli || unit.keranjang, koliStatus: unit.status };
    if (!unit.slots.length) return [{ ...base, after: '—', shelfKey: null, rackType: 'Non-Conveyor', clearanceCm: null, capacityKoli: null, usedCm: 0, capacityStatus: 'Tidak mendapat ambalan', shelfUsedCm: null, shelfRemainingCm: null, shelfRemainingM2: null, shelfStatus: null, note: unit.reason }];
    const lost: ComboResultRow[] = unit.unplacedKoli ? [{ ...base, koli: unit.unplacedKoli, comboQty: unit.koli ? Math.round(unit.need * unit.unplacedKoli / unit.koli) : 0, kind: 'Tidak mendapat ambalan', after: '—', shelfKey: null, rackType: 'Non-Conveyor', clearanceCm: null, capacityKoli: null, usedCm: 0, capacityStatus: 'Tidak mendapat ambalan', shelfUsedCm: null, shelfRemainingCm: null, shelfRemainingM2: null, shelfStatus: null, note: 'Sisa koli tidak muat — ambalan merek ini penuh' }] : [];
    return [...unit.slots.map((slot): ComboResultRow => {
      const cap = pack.report.slotCaps.get(slot);
      const shelfKey = physicalShelfKey(slot);
      const shelf = pack.report.shelfCaps.get(shelfKey);
      const counted = shelf && shelf.status !== 'Tidak dihitung';
      return { ...base, after: slot.coordinate, shelfKey, rackType: cap?.rackType ?? 'Non-Conveyor', clearanceCm: cap?.clearanceCm ?? null, capacityKoli: cap?.capacityKoli ?? null, usedCm: cap?.widthCm ?? 0, capacityStatus: cap?.status ?? 'Tidak dihitung',
        comboQty: slot.sellOut, comboQtyMonth: slot.sellOutMonth ?? slot.sellOut, koli: slot.koli || slot.keranjang,
        shelfUsedCm: counted ? shelf.usedCm : null, shelfRemainingCm: counted ? shelf.remainingCm : null, shelfRemainingM2: counted ? shelf.remainingAreaM2 : null, shelfStatus: shelf?.status ?? null, note: cap?.note ?? '' };
    }), ...lost];
  });
}

export const koliStatusLabel = (status: KoliSlot['status']) => status === 'Tanpa sell out' ? 'Tanpa qty kombinasi' : status === 'Tanpa isi koli' ? 'Pcs per koli belum diisi' : status;

const dec = (value: number | null) => value == null ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 });

/** Unduhan hasil: No SKU, Kode SAP, Koordinat After dan rekomendasi kapasitas (koli/keranjang per shift). */
export function downloadComboResultCsv(rows: ComboResultRow[], filename = 'hasil-perpindahan-kombinasi.csv', sap: Map<string, string> = new Map()) {
  const header = ['No SKU', 'Kode SAP', 'Koordinat', 'Rekomendasi Capacity (pcs)'];
  const sorted = [...rows].sort((a, b) => a.after.localeCompare(b.after, 'id', { numeric: true }));
  const capacity = (r: ComboResultRow) => r.comboQty ? String(r.comboQty) : '';
  const csv = [header, ...sorted.map(r => [r.sku, sap.get(r.sku) ?? '', r.after, capacity(r)])]
    .map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Baris Excel "tanpa ambalan / sell out": satu baris per SKU per zona; SKU yang keduanya tercatat di kedua lembar. */
export function missingRows(rows: ComboResultRow[]) {
  const pick = (want: (r: ComboResultRow) => boolean) => {
    const seen = new Set<string>();
    return rows.filter(r => want(r) && !seen.has(`${r.sku}|${r.aisleKey}`) && seen.add(`${r.sku}|${r.aisleKey}`));
  };
  return { noShelf: pick(r => r.kind === 'Tidak mendapat ambalan').sort((a, b) => a.comboQtyMonth - b.comboQtyMonth || a.sku.localeCompare(b.sku)), noSellOut: pick(r => !r.active) };
}

/** Unduhan Excel: lembar "Tidak mendapat ambalan" dan "Tanpa sell out" (tidak ada di Kombinasi SKU maupun Ringkasan). */
export async function downloadMissingExcel(rows: ComboResultRow[], filename = 'sku-tanpa-ambalan-sell-out.xlsx', sap: Map<string, string> = new Map()) {
  const XLSX = await import('xlsx');
  const { noShelf, noSellOut } = missingRows(rows);
  const zone = (key: string) => { const [type, letter] = key.split('|'); return `${physicalLocationLabel(type)} · Zona ${letter ?? ''}`; };
  const header = ['No SKU', 'Kode SAP', 'Nama SKU', 'Merek', 'Zona', 'Koordinat Before', 'Koordinat After', 'Kebutuhan (pcs)', 'Keterangan'];
  const sheet = (list: ComboResultRow[]) => {
    const ws = XLSX.utils.aoa_to_sheet([header, ...list.map(r => [r.sku, sap.get(r.sku) ?? '', r.name, r.brand, zone(r.aisleKey), r.before, r.after === '—' ? '' : r.after, r.comboQty || 0, r.reason])]);
    ws['!cols'] = [16, 14, 48, 14, 28, 28, 16, 14, 60].map(wch => ({ wch }));
    return ws;
  };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet(noShelf), 'Tidak mendapat ambalan');
  XLSX.utils.book_append_sheet(book, sheet(noSellOut), 'Tanpa sell out');
  XLSX.writeFile(book, filename);
}

/** Semua masukan rekomendasi Kombinasi SKU dalam satu panggilan, agar Ringkasan dan heatmap picking Layout Gudang memakai hasil yang sama. */
export function buildComboPlan(input: { layout: WarehouseRow[]; data: ComboDataset; scope: string; brand?: string; summaryRows: WarehouseRow[]; packs: PackSize[]; sizes: KoliSize[]; config: RackConfig; sellOutSettings?: SellOutSettings }) {
  const { layout, data, scope, brand = 'all', summaryRows, packs, sizes, config } = input;
  const layoutShelves = layoutShelfCounts(layout);
  const divisors = normalizeSellOutSettings(input.sellOutSettings);
  // Pembagi yang sama saat menghitung slot Before dan menggabungkan SKU untuk After.
  const koliSlots = planKoli(layout, comboSkuQtyRows(data, scope), packs, divisors.days, divisors.replenishments);
  // SKU aktif = ada qty di Kombinasi SKU (cakupan terpilih) atau ada sell out di Ringkasan; sisanya ke rak paling akhir.
  const active = new Set([...comboSkuQtyRows(data, scope), ...summaryRows].filter(row => row.qty > 0).map(row => row.sku));
  const plan = planComboPacking(layout, comboGroups(data, scope, brand), { koliSlots, sizes, config, layoutShelves, pickPo: skuPickCounts(data, scope), active, brand, replenishments: divisors.replenishments });
  return { koliSlots, layoutShelves, plan };
}
