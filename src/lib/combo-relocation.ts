import type { ComboDataset } from '@/lib/sku-combo';
import { coordinateLabel, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { physicalShelfKey, type KoliSlot, type KoliStatus } from '@/lib/koli-plan';
import { defaultKoliSize, type KoliSize } from '@/lib/koli-sizes';
import { capacityReport, RACK_LENGTH_CM, slotCapacity, type RackConfig, type RackType, type ShelfCapacity, type SlotCapacity } from '@/lib/rack-capacity';

/** Satu kelompok SKU yang sering dipicking bersama (kombinasi Pareto 80% atau pasangan afinitas). */
export type ComboGroup = { key: string; brand: string; source: 'Pareto 80%' | 'Afinitas' | 'Pareto 80% + Afinitas'; label: string; skus: string[]; po: number };

const norm = (value: string) => value.trim().toLowerCase();
const PICK_SHELVES = [3, 2, 4, 1];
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
/** Jenis isi satu ambalan After: koli, keranjang, atau SKU tanpa kebutuhan koli (tidak pernah dicampur). */
export type UnitKind = 'Koli' | 'Keranjang' | 'Lainnya';
export type PackOutcome = 'Satu ambalan kombinasi' | 'Dipindah' | 'Tetap' | 'Ke rak akhir' | 'Tidak mendapat ambalan' | 'Tidak dihitung ulang';

/** Satu SKU di satu jenis lokasi + lorong: seluruh kebutuhan per shift-nya ditaruh di SATU ambalan. */
export type PackUnit = {
  key: string; sku: string; name: string; brand: string; location_type: string; aisle: string; before: WarehouseRow[]; qty: number;
  sellOutMonth: number; need: number; pcsPerKoli: number | null; koli: number; keranjang: number; status: KoliStatus; kind: UnitKind; active: boolean;
  group: string; shelf: string | null; outcome: PackOutcome; reason: string; slots: KoliSlot[];
};
type PackShelf = { key: string; location_type: string; aisle: string; zone: string; side: string; rack: number; shelving: number; owner: string; brands: Set<string>; positions: number; kind: UnitKind | null; usedCm: number; units: PackUnit[] };

const unitKind = (status: KoliStatus): UnitKind => status === 'Koli' ? 'Koli' : status === 'Keranjang' ? 'Keranjang' : 'Lainnya';
const pickOrder = (a: PackShelf, b: PackShelf) => a.rack - b.rack || pickShelfRank(a.shelving) - pickShelfRank(b.shelving) || a.side.localeCompare(b.side);
const shelfName = (shelf: Pick<PackShelf, 'location_type' | 'aisle' | 'side' | 'rack' | 'shelving'>) => `${shelf.location_type}${shelf.aisle}${shelf.side}-${shelf.rack}.${shelf.shelving}`;

export type PackOptions = {
  /** Koli per SKU dari `planKoli` pada Layout Gudang (qty Kombinasi SKU ÷ hari ÷ shift ÷ pcs per koli). */
  koliSlots: KoliSlot[]; sizes: KoliSize[]; config: RackConfig; layoutShelves: Map<string, number>;
  pickPo?: Map<string, number>; active?: Set<string>; brand?: string;
};

/**
 * Rekomendasi penempatan (simulasi). Layout Gudang hanya dipakai untuk Before dan untuk tahu rak/ambalan mana
 * milik merek apa; posisi After TIDAK mengikuti slot layout, melainkan disusun ulang menurut kebutuhan koli:
 * - seluruh koli satu SKU per shift harus muat di SATU ambalan (panjang 190 cm, jarak bersih Master Rack Configuration);
 * - satu kombinasi (PO terbesar dulu) ditaruh bersama di satu ambalan bila muat;
 * - ambalan diisi dari rak terdepan, ambalan 3 > 2 > 4 > 1; koli, keranjang dan SKU tanpa kebutuhan tidak dicampur;
 * - SKU tanpa kombinasi / sell out diisi dari rak paling akhir;
 * - hanya di ambalan merek yang sama, lorong dan jenis lokasi yang sama.
 * Keranjang dan SKU tanpa kebutuhan dihitung per posisi: kapasitasnya = jumlah posisi ambalan itu di Layout Gudang.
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
    const shelf = shelves.get(key) ?? { key, location_type: row.location_type ?? 'D', aisle: zoneAisle(row.zone), zone: row.zone, side: row.side, rack: row.rack, shelving: row.shelving, owner: '', brands: new Set<string>(), positions: 0, kind: null, usedCm: 0, units: [] };
    shelf.brands.add(norm(row.brand));
    shelf.positions = Math.max(shelf.positions + 1, row.item_position ?? 0);
    const counts = brandCount.get(key) ?? new Map<string, number>();
    counts.set(norm(row.brand), (counts.get(norm(row.brand)) ?? 0) + 1);
    brandCount.set(key, counts); shelves.set(key, shelf);
  }
  for (const [key, counts] of brandCount) shelves.get(key)!.owner = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];

  // Unit = SKU per jenis lokasi + lorong; kebutuhan per shift dijumlahkan dari semua posisinya.
  const units = new Map<string, PackUnit>();
  layout.forEach((row, index) => {
    const type = row.location_type ?? 'D', aisle = zoneAisle(row.zone);
    const key = [row.sku, type, aisle].join('|');
    const k = koliSlots[index];
    const unit = units.get(key) ?? { key, sku: row.sku, name: row.name, brand: row.brand, location_type: type, aisle, before: [], qty: 0, sellOutMonth: 0, need: 0, pcsPerKoli: k?.pcsPerKoli ?? null, koli: 0, keranjang: 0, status: 'Tanpa sell out' as KoliStatus, kind: 'Lainnya' as UnitKind, active: options.active ? options.active.has(row.sku) : true, group: '', shelf: null, outcome: 'Tetap' as PackOutcome, reason: '', slots: [] };
    unit.before.push(row); unit.qty += row.qty; unit.need += k?.sellOut ?? 0; unit.sellOutMonth += k?.sellOutMonth ?? k?.sellOut ?? 0;
    units.set(key, unit);
  });
  for (const unit of units.values()) {
    const perKoli = unit.pcsPerKoli;
    unit.status = unit.need <= 0 ? 'Tanpa sell out' : !perKoli ? 'Tanpa isi koli' : unit.need < perKoli ? 'Keranjang' : 'Koli';
    unit.koli = unit.status === 'Koli' ? Math.ceil(unit.need / perKoli!) : 0;
    unit.keranjang = unit.status === 'Keranjang' ? 1 : 0;
    unit.kind = unitKind(unit.status);
  }

  const repack = (unit: PackUnit) => !brandOnly || norm(unit.brand) === brandOnly;
  const areaShelves = (unit: PackUnit) => {
    const inAisle = [...shelves.values()].filter(s => s.location_type === unit.location_type && s.aisle === unit.aisle);
    const own = inAisle.filter(s => s.owner === norm(unit.brand));
    return (own.length ? own : inAisle.filter(s => s.brands.has(norm(unit.brand)))).sort(pickOrder);
  };
  const probe = (unit: PackUnit, shelf: PackShelf, position: number): KoliSlot => ({
    ...unit.before[0]!, zone: shelf.zone, side: shelf.side, rack: shelf.rack, shelving: shelf.shelving, item_position: position, qty: unit.qty,
    coordinate: '', sellOut: unit.need, sellOutMonth: Math.round(unit.sellOutMonth), pcsPerKoli: unit.pcsPerKoli, koli: unit.koli, keranjang: unit.keranjang, status: unit.status, area: null,
  });
  /** Panjang rak (cm) yang dipakai unit di ambalan ini; null = tidak muat di satu ambalan. */
  const widthAt = (unit: PackUnit, shelf: PackShelf) => {
    if (unit.kind !== 'Koli') return 0;
    const cap = slotCapacity(probe(unit, shelf, 1), sizeBySku.get(unit.sku) ?? defaultKoliSize(unit.sku), config, layoutShelves);
    return cap.status === 'Layak' ? cap.widthCm : null;
  };
  /** Apakah semua unit muat bersama di ambalan (kapasitas tersisa, jenis isi tidak bercampur). */
  const fitsAll = (list: PackUnit[], shelf: PackShelf) => {
    if (!list.length) return true;
    const kind = list[0]!.kind;
    if (list.some(u => u.kind !== kind) || (shelf.kind && shelf.kind !== kind)) return false;
    if (kind !== 'Koli') return shelf.units.length + list.length <= shelf.positions;
    let used = shelf.usedCm;
    for (const unit of list) { const w = widthAt(unit, shelf); if (w == null) return false; used += w; }
    return used <= RACK_LENGTH_CM + 1e-9;
  };
  const put = (unit: PackUnit, shelf: PackShelf) => {
    shelf.kind = unit.kind; shelf.usedCm += widthAt(unit, shelf) ?? 0; shelf.units.push(unit); unit.shelf = shelf.key;
  };
  const placeOne = (unit: PackUnit, fromBack = false) => {
    const area = areaShelves(unit);
    const order = fromBack ? [...area].reverse() : area;
    const target = order.find(shelf => fitsAll([unit], shelf));
    if (target) { put(unit, target); return true; }
    unit.outcome = 'Tidak mendapat ambalan';
    const fitsEmpty = area.some(shelf => fitsAll([unit], { ...shelf, kind: null, usedCm: 0, units: [] }));
    unit.reason = !area.length ? 'Merek tidak punya ambalan di lorong ini' : fitsEmpty ? 'Ambalan merek ini penuh' : `Kebutuhan ${unit.koli} koli per shift tidak muat dalam satu ambalan`;
    return false;
  };

  // 1) Kombinasi: PO terbesar dulu, semua anggota (merek, lokasi, lorong sama) di satu ambalan.
  const results: GroupResult[] = [];
  const byKeySku = new Map<string, PackUnit[]>();
  for (const unit of units.values()) byKeySku.set(unit.sku, [...(byKeySku.get(unit.sku) ?? []), unit]);
  const memberships = new Map<PackUnit, Set<string>>();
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
      const area = areaShelves(members[0]!);
      const placed = members.filter(u => u.shelf);
      const open = members.filter(u => !u.shelf && u.outcome !== 'Tidak mendapat ambalan');
      // Pisah per jenis isi (koli / keranjang / lainnya) agar ambalan tidak bercampur.
      for (const kind of ['Koli', 'Keranjang', 'Lainnya'] as const) {
        const list = open.filter(u => u.kind === kind);
        if (!list.length) continue;
        const anchorShelf = placed.find(u => u.kind === kind)?.shelf;
        const preferred = anchorShelf ? [shelves.get(anchorShelf)!, ...area.filter(s => s.key !== anchorShelf)] : area;
        const together = preferred.find(shelf => fitsAll(list, shelf));
        if (together) list.forEach(u => put(u, together)); else list.forEach(u => placeOne(u));
      }
      for (const u of members) if (u.shelf) { if (!u.group) u.group = group.label; memberships.set(u, (memberships.get(u) ?? new Set()).add(group.label)); }
      const kinds = new Set(members.map(u => u.kind));
      const onShelves = new Set(members.map(u => u.shelf));
      const main = [...onShelves].filter(Boolean)[0] ?? null;
      results.push({
        group, status: onShelves.size === 1 && main && kinds.size === 1 ? 'Satu ambalan' : 'Sebagian', shelf: main ? shelfName(shelves.get(main)!) : '', location: members[0]!.location_type,
        members: members.map(u => ({ sku: u.sku, name: u.name, from: u.before.map(r => coordinateLabel(r)).join(', '), to: u.shelf ? shelfName(shelves.get(u.shelf)!) : '—', note: !u.shelf ? u.reason : kinds.size > 1 && u.kind !== members[0]!.kind ? `${u.kind} dipisah dari koli` : undefined })),
      });
    }
  }

  // 2) SKU aktif lainnya: paling sering dipicking dulu → rak terdepan. 3) Tanpa kombinasi/sell out → dari rak paling akhir.
  const rest = [...units.values()].filter(u => repack(u) && !u.shelf && u.outcome !== 'Tidak mendapat ambalan');
  const rank = (u: PackUnit) => [pickPo.get(u.sku) ?? 0, u.need] as const;
  const kindOrder: Record<UnitKind, number> = { Koli: 0, Keranjang: 1, Lainnya: 2 };
  rest.filter(u => u.active).sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1] || a.sku.localeCompare(b.sku)).forEach(u => placeOne(u));
  rest.filter(u => !u.active).sort((a, b) => b.qty - a.qty || a.sku.localeCompare(b.sku)).forEach(u => placeOne(u, true));

  // Slot After: urutan item 1..n per ambalan sesuai urutan pengisian. SKU merek lain (filter merek) tetap di posisi Before.
  const after: KoliSlot[] = [];
  for (const shelf of [...shelves.values()]) shelf.units.forEach((unit, index) => {
    const slot = { ...probe(unit, shelf, index + 1) };
    slot.coordinate = coordinateLabel(slot); slot.from = unit.before.map(r => coordinateLabel(r)).join(', ');
    unit.slots = [slot]; after.push(slot);
  });
  for (const unit of units.values()) {
    if (unit.shelf) {
      const beforeShelves = new Set(unit.before.map(physicalShelfKey));
      const same = beforeShelves.size === 1 && beforeShelves.has(unit.shelf);
      const mine = memberships.get(unit);
      const mate = mine ? shelves.get(unit.shelf)!.units.find(u => u !== unit && [...(memberships.get(u) ?? [])].some(label => mine.has(label))) : undefined;
      if (mate) unit.group = [...mine!].find(label => memberships.get(mate)!.has(label))!;
      const groupMates = !!mate;
      unit.outcome = groupMates ? 'Satu ambalan kombinasi' : !unit.active ? same ? 'Tetap' : 'Ke rak akhir' : same ? 'Tetap' : 'Dipindah';
      unit.reason = groupMates ? `Satu ambalan dengan kombinasi ${unit.group}` : !unit.active ? 'Tidak ada di kombinasi / sell out → rak paling akhir' : unit.kind === 'Koli' ? `${unit.koli} koli per shift dalam satu ambalan` : unit.kind === 'Keranjang' ? 'Kebutuhan per shift di bawah 1 koli → keranjang' : 'Pcs per koli belum diisi';
    } else if (!repack(unit)) {
      unit.outcome = 'Tidak dihitung ulang'; unit.reason = 'Merek lain — tetap di posisi Layout Gudang';
      unit.slots = unit.before.map(row => ({ ...row, coordinate: coordinateLabel(row), from: coordinateLabel(row), sellOut: unit.need, sellOutMonth: Math.round(unit.sellOutMonth), pcsPerKoli: unit.pcsPerKoli, koli: unit.koli, keranjang: unit.keranjang, status: unit.status, area: null }));
      after.push(...unit.slots);
    }
  }
  const report = capacityReport(after, sizes, config, layoutShelves);
  const moves: ComboMove[] = [...units.values()].filter(u => u.outcome !== 'Tetap' && u.outcome !== 'Tidak dihitung ulang')
    .map(u => ({ sku: u.sku, name: u.name, brand: u.brand, from: u.before.map(r => coordinateLabel(r)).join(', '), to: u.slots[0]?.coordinate ?? '—', reason: u.reason, group: u.group }));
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
  rackType: RackType; clearanceCm: number | null; comboQty: number; comboQtyMonth: number; pcsPerKoli: number | null; koli: number; koliStatus: KoliSlot['status'];
  capacityKoli: number | null; usedCm: number; capacityStatus: SlotCapacity['status'] | 'Tidak mendapat ambalan'; shelfUsedCm: number | null; shelfRemainingCm: number | null; shelfRemainingM2: number | null; shelfStatus: ShelfCapacity['status'] | null; note: string;
};

/** Satu baris per SKU (per lorong): koordinat Before (semua posisi di Layout Gudang) dan After, plus kapasitas nyata di ambalan After. */
export function comboResultRows(pack: ComboPack): ComboResultRow[] {
  return pack.units.flatMap((unit): ComboResultRow[] => {
    const base = { sku: unit.sku, name: unit.name, brand: unit.brand, aisleKey: `${unit.location_type}|${unit.aisle}`, before: unit.before.map(r => coordinateLabel(r)).join(', '), kind: unit.outcome, group: unit.group, qty: unit.qty, reason: unit.reason,
      comboQty: unit.need, comboQtyMonth: Math.round(unit.sellOutMonth), pcsPerKoli: unit.pcsPerKoli, koli: unit.koli || unit.keranjang, koliStatus: unit.status };
    if (!unit.slots.length) return [{ ...base, after: '—', shelfKey: null, rackType: 'Non-Conveyor', clearanceCm: null, capacityKoli: null, usedCm: 0, capacityStatus: 'Tidak mendapat ambalan', shelfUsedCm: null, shelfRemainingCm: null, shelfRemainingM2: null, shelfStatus: null, note: unit.reason }];
    return unit.slots.map(slot => {
      const cap = pack.report.slotCaps.get(slot);
      const shelfKey = physicalShelfKey(slot);
      const shelf = pack.report.shelfCaps.get(shelfKey);
      const counted = shelf && shelf.status !== 'Tidak dihitung';
      return { ...base, after: slot.coordinate, shelfKey, rackType: cap?.rackType ?? 'Non-Conveyor', clearanceCm: cap?.clearanceCm ?? null, capacityKoli: cap?.capacityKoli ?? null, usedCm: cap?.widthCm ?? 0, capacityStatus: cap?.status ?? 'Tidak dihitung',
        shelfUsedCm: counted ? shelf.usedCm : null, shelfRemainingCm: counted ? shelf.remainingCm : null, shelfRemainingM2: counted ? shelf.remainingAreaM2 : null, shelfStatus: shelf?.status ?? null, note: cap?.note ?? '' };
    });
  });
}

export const koliStatusLabel = (status: KoliSlot['status']) => status === 'Tanpa sell out' ? 'Tanpa qty kombinasi' : status === 'Tanpa isi koli' ? 'Pcs per koli belum diisi' : status;

const dec = (value: number | null) => value == null ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 });

export function downloadComboResultCsv(rows: ComboResultRow[], filename = 'hasil-perpindahan-kombinasi.csv') {
  const header = ['Barcode', 'Nama SKU', 'Merek', 'Koordinat Before', 'Koordinat After', 'Status', 'Alasan', 'Kombinasi', 'Qty stok (pcs)',
    'Tipe rak', 'Jarak bersih (cm)', 'Qty Kombinasi SKU per bulan (pcs)', 'Kebutuhan rak per shift (pcs)', 'Pcs per koli', 'Koli / keranjang per shift', 'Jenis', 'Kapasitas maks (koli)', 'Panjang terpakai SKU (cm)', 'Status kapasitas SKU',
    'Ambalan terpakai (cm)', `Sisa ambalan dari ${RACK_LENGTH_CM} cm`, 'Sisa luas ambalan (m²)', 'Status ambalan', 'Catatan'];
  const sorted = [...rows].sort((a, b) => a.after.localeCompare(b.after, 'id', { numeric: true }));
  const csv = [header, ...sorted.map(r => [r.sku, r.name, r.brand, r.before, r.after, r.kind, r.reason, r.group, r.qty, r.rackType, dec(r.clearanceCm), r.comboQtyMonth, r.comboQty, r.pcsPerKoli ?? '', r.koli, koliStatusLabel(r.koliStatus),
    dec(r.capacityKoli), dec(r.usedCm), r.capacityStatus, dec(r.shelfUsedCm), dec(r.shelfRemainingCm), dec(r.shelfRemainingM2), r.shelfStatus ?? '', r.note])]
    .map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
