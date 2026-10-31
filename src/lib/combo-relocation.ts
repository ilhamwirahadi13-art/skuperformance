import type { ComboDataset } from '@/lib/sku-combo';
import { coordinateLabel, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { physicalShelfKey, type KoliSlot } from '@/lib/koli-plan';
import { RACK_LENGTH_CM, type RackType, type ShelfCapacity, type SlotCapacity } from '@/lib/rack-capacity';

/** Satu kelompok SKU yang sering dipicking bersama (kombinasi Pareto 80% atau pasangan afinitas). */
export type ComboGroup = { key: string; brand: string; source: 'Pareto 80%' | 'Afinitas' | 'Pareto 80% + Afinitas'; label: string; skus: string[]; po: number };
export type GroupStatus = 'Sudah satu ambalan' | 'Dipindah' | 'Sebagian' | 'Bentrok' | 'Kurang dari 2 SKU di layout';
export type GroupResult = { group: ComboGroup; status: GroupStatus; shelf: string; location: string; members: { sku: string; name: string; from: string; to: string; note?: string }[] };
export type ComboMove = { sku: string; name: string; brand: string; from: string; to: string; reason: string; group: string };
/** Nasib setiap slot Layout Gudang setelah simulasi: SKU kombinasi yang masuk, SKU yang tergeser, kombinasi yang sudah satu ambalan, atau tidak termasuk. */
export type SlotOutcomeKind = 'Dipindah' | 'Tukar posisi' | 'Maju ke depan' | 'Ke rak akhir' | 'Sudah satu ambalan' | 'Tidak termasuk';
export type SlotOutcome = { kind: SlotOutcomeKind; group: string; from: number };

const norm = (value: string) => value.trim().toLowerCase();
const PICK_SHELVES = [3, 2, 4, 1];
const pickShelfRank = (shelving: number) => { const i = PICK_SHELVES.indexOf(shelving); return i < 0 ? PICK_SHELVES.length + shelving : i; };
const shelfOf = (row: WarehouseRow) => [row.location_type ?? 'D', row.zone, row.side, row.rack, row.shelving].join('|');
const shelfLabel = (row: WarehouseRow) => `${row.location_type ?? 'D'}${row.zone}${row.side}-${row.rack}.${row.shelving}`;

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

/**
 * Simulasi: setiap kombinasi dikumpulkan dalam satu ambalan Layout Gudang. SKU yang belum di ambalan tujuan
 * bertukar posisi dengan SKU merek yang sama di ambalan itu (paling jarang dipicking, lalu urutan paling belakang).
 * Kombinasi dengan PO terbesar diproses dulu dan posisinya dikunci. Jenis lokasi tidak pernah dicampur.
 * Bila `active` diberikan: per lokasi, lorong dan merek, SKU yang tidak ada di kombinasi / sell out bertukar dengan
 * SKU aktif di rak paling akhir (nomor rak terbesar, ambalan 1 terakhir) agar tidak mengganggu picking.
 */
export function planComboRelocation(layout: WarehouseRow[], groups: ComboGroup[], pickPo: Map<string, number> = new Map(), options: { active?: Set<string>; brand?: string } = {}) {
  // content[slot] = index baris asli yang sekarang menempati slot itu (slot = koordinat tetap).
  const content = layout.map((_, index) => index);
  const reasons = new Map<number, { reason: string; group: string; kind: SlotOutcomeKind }>();
  const locked = new Set<number>();
  const lockGroup = new Map<number, string>();
  const bySku = new Map<string, number[]>();
  layout.forEach((row, index) => { const list = bySku.get(row.sku) ?? []; list.push(index); bySku.set(row.sku, list); });
  const results: GroupResult[] = [];
  // where[sku] = slot yang saat ini ditempati SKU itu (diperbarui setiap tukar posisi).
  const where = new Map([...bySku.entries()].map(([sku, list]) => [sku, [...list]]));
  const slotsOf = (sku: string) => where.get(sku) ?? [];
  const relocate = (sku: string, fromSlot: number, toSlot: number) => { const list = where.get(sku)!; list[list.indexOf(fromSlot)] = toSlot; };

  for (const group of groups) {
    const present = group.skus.filter(sku => bySku.has(sku));
    const types = [...new Set(present.flatMap(sku => slotsOf(sku).map(slot => layout[slot]!.location_type ?? 'D')))];
    let handled = false;
    for (const type of types) {
      const members = present.filter(sku => slotsOf(sku).some(slot => (layout[slot]!.location_type ?? 'D') === type));
      if (members.length < 2) continue;
      handled = true;
      const inType = (sku: string) => slotsOf(sku).filter(slot => (layout[slot]!.location_type ?? 'D') === type).sort((a, b) => layout[content[b]!]!.qty - layout[content[a]!]!.qty);
      const anchor = [...members].sort((a, b) => (pickPo.get(b) ?? 0) - (pickPo.get(a) ?? 0) || group.skus.indexOf(a) - group.skus.indexOf(b))[0]!;
      const brand = norm(layout[content[inType(anchor)[0]!]!]!.brand);
      const result: GroupResult = { group, status: 'Dipindah', shelf: '', location: type, members: [] };
      const sameBrand = members.filter(sku => norm(layout[content[inType(sku)[0]!]!]!.brand) === brand);
      for (const sku of members.filter(s => !sameBrand.includes(s))) { const slot = inType(sku)[0]!; result.members.push({ sku, name: layout[content[slot]!]!.name, from: coordinateLabel(layout[slot]!), to: coordinateLabel(layout[slot]!), note: 'Beda merek, tidak dipindah' }); }
      if (sameBrand.length < 2) { result.status = 'Kurang dari 2 SKU di layout'; results.push(result); continue; }

      // Ambalan tujuan: ambalan yang sudah dikunci kombinasi sebelumnya, jika tidak ambalan dengan anggota terbanyak.
      const lockedShelves = new Set(sameBrand.flatMap(sku => inType(sku).filter(slot => locked.has(slot)).map(slot => shelfOf(layout[slot]!))));
      const counts = new Map<string, number>();
      for (const sku of sameBrand) for (const shelf of new Set(inType(sku).map(slot => shelfOf(layout[slot]!)))) counts.set(shelf, (counts.get(shelf) ?? 0) + 1);
      const anchorShelf = shelfOf(layout[inType(anchor)[0]!]!);
      let target: string;
      if (lockedShelves.size > 1) {
        result.status = 'Bentrok';
        for (const sku of sameBrand) { const slot = inType(sku)[0]!; result.members.push({ sku, name: layout[content[slot]!]!.name, from: coordinateLabel(layout[slot]!), to: coordinateLabel(layout[slot]!), note: 'Sudah dikunci kombinasi lain di ambalan berbeda' }); }
        results.push(result); continue;
      } else if (lockedShelves.size === 1) target = [...lockedShelves][0]!;
      else target = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] === anchorShelf ? -1 : b[0] === anchorShelf ? 1 : 0))[0]![0];
      const targetSlots = layout.flatMap((row, slot) => shelfOf(row) === target ? [slot] : []);
      result.shelf = shelfLabel(layout[targetSlots[0]!]!);

      let moved = 0, missed = 0;
      for (const sku of sameBrand) {
        const slots = inType(sku);
        const onTarget = slots.find(slot => shelfOf(layout[slot]!) === target);
        if (onTarget != null) { locked.add(onTarget); if (!lockGroup.has(onTarget)) lockGroup.set(onTarget, group.label); result.members.push({ sku, name: layout[content[onTarget]!]!.name, from: coordinateLabel(layout[onTarget]!), to: coordinateLabel(layout[onTarget]!) }); continue; }
        const from = slots.find(slot => !locked.has(slot));
        if (from == null) { missed++; result.members.push({ sku, name: layout[content[slots[0]!]!]!.name, from: coordinateLabel(layout[slots[0]!]!), to: coordinateLabel(layout[slots[0]!]!), note: 'Posisi dikunci kombinasi lain' }); continue; }
        const candidates = targetSlots.filter(slot => !locked.has(slot) && !sameBrand.includes(layout[content[slot]!]!.sku) && norm(layout[content[slot]!]!.brand) === brand)
          .sort((a, b) => (pickPo.get(layout[content[a]!]!.sku) ?? 0) - (pickPo.get(layout[content[b]!]!.sku) ?? 0) || (layout[b]!.item_position ?? 0) - (layout[a]!.item_position ?? 0));
        const swap = candidates[0];
        if (swap == null) { missed++; result.members.push({ sku, name: layout[content[from]!]!.name, from: coordinateLabel(layout[from]!), to: coordinateLabel(layout[from]!), note: 'Ambalan tujuan penuh / tidak ada SKU merek sama untuk ditukar' }); continue; }
        const mover = content[from]!, displaced = content[swap]!;
        content[swap] = mover; content[from] = displaced;
        relocate(layout[mover]!.sku, from, swap); relocate(layout[displaced]!.sku, swap, from);
        reasons.set(mover, { reason: `Disatukan dengan kombinasi di ${result.shelf}`, group: group.label, kind: 'Dipindah' });
        reasons.set(displaced, { reason: `Tukar posisi dengan ${layout[mover]!.sku}`, group: group.label, kind: 'Tukar posisi' });
        locked.add(swap); moved++;
        result.members.push({ sku, name: layout[mover]!.name, from: coordinateLabel(layout[from]!), to: coordinateLabel(layout[swap]!) });
      }
      result.status = !moved && !missed ? 'Sudah satu ambalan' : missed ? 'Sebagian' : 'Dipindah';
      results.push(result);
    }
    if (!handled) results.push({ group, status: 'Kurang dari 2 SKU di layout', shelf: '', location: '', members: present.map(sku => ({ sku, name: layout[bySku.get(sku)![0]!]!.name, from: coordinateLabel(layout[bySku.get(sku)![0]!]!), to: coordinateLabel(layout[bySku.get(sku)![0]!]!) })) });
  }

  if (options.active) {
    const active = options.active;
    const brandOnly = options.brand && options.brand !== 'all' ? norm(options.brand) : null;
    const buckets = new Map<string, number[]>();
    content.forEach((orig, slot) => {
      if (locked.has(slot)) return;
      const brand = norm(layout[orig]!.brand);
      if (brandOnly && brand !== brandOnly) return;
      const key = [layout[slot]!.location_type ?? 'D', zoneAisle(layout[slot]!.zone), brand].join('|');
      buckets.set(key, [...(buckets.get(key) ?? []), slot]);
    });
    for (const slots of buckets.values()) {
      // Urutan picking: rak terdepan dulu, ambalan 3 > 2 > 4 > 1, lalu urutan item.
      slots.sort((a, b) => { const x = layout[a]!, y = layout[b]!; return x.rack - y.rack || pickShelfRank(x.shelving) - pickShelfRank(y.shelving) || x.side.localeCompare(y.side) || (x.item_position ?? 999) - (y.item_position ?? 999); });
      const isActive = (slot: number) => active.has(layout[content[slot]!]!.sku);
      const count = slots.filter(isActive).length;
      const idleFront = slots.slice(0, count).filter(slot => !isActive(slot));
      const activeBack = slots.slice(count).filter(isActive);
      idleFront.forEach((front, n) => {
        const back = activeBack[n]!;
        const idle = content[front]!, mover = content[back]!;
        content[front] = mover; content[back] = idle;
        reasons.set(idle, { reason: 'Tidak ada di kombinasi / sell out → rak paling akhir', group: '', kind: 'Ke rak akhir' });
        reasons.set(mover, { reason: `Ada di kombinasi / sell out → maju menggantikan ${layout[idle]!.sku}`, group: reasons.get(mover)?.group ?? '', kind: 'Maju ke depan' });
      });
    }
  }

  const moves: ComboMove[] = [];
  content.forEach((orig, slot) => {
    if (orig === slot) return;
    const row = layout[orig]!, info = reasons.get(orig);
    moves.push({ sku: row.sku, name: row.name, brand: row.brand, from: coordinateLabel(row), to: coordinateLabel(layout[slot]!), reason: info?.reason ?? 'Tukar posisi', group: info?.group ?? '' });
  });
  const after = content.map((orig, slot) => ({ ...layout[slot]!, sku: layout[orig]!.sku, name: layout[orig]!.name, brand: layout[orig]!.brand, qty: layout[orig]!.qty }));
  // outcomes[slot] menjelaskan SKU yang menempati slot itu SETELAH simulasi; `from` = slot asalnya.
  const outcomes: SlotOutcome[] = content.map((orig, slot) => {
    if (orig !== slot) { const info = reasons.get(orig); return { kind: info?.kind ?? 'Tukar posisi', group: info?.group ?? '', from: orig }; }
    const label = lockGroup.get(slot);
    return label != null ? { kind: 'Sudah satu ambalan', group: label, from: slot } : { kind: 'Tidak termasuk', group: '', from: slot };
  });
  return { results, moves, after, outcomes };
}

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
  slot: number; sku: string; name: string; brand: string; before: string; after: string; kind: SlotOutcomeKind; group: string; qty: number;
  replacedSku: string; rackType: RackType; clearanceCm: number | null; comboQty: number; comboQtyMonth: number; pcsPerKoli: number | null; koli: number; koliStatus: KoliSlot['status'];
  capacityKoli: number | null; usedCm: number; capacityStatus: SlotCapacity['status']; shelfKey: string; shelfUsedCm: number | null; shelfRemainingCm: number | null; shelfRemainingM2: number | null; shelfStatus: ShelfCapacity['status'] | null; note: string;
};

/**
 * Satu baris per slot Layout Gudang (semua slot, termasuk yang tidak termasuk kombinasi):
 * koordinat Before (asal SKU) dan After (slot hasil rekomendasi), plus kapasitas nyata di koordinat After
 * menurut Master Rack Configuration, qty Kombinasi SKU ÷ pcs per koli (di bawah satu koli = keranjang) dan ukuran koli.
 */
export function comboResultRows(
  layout: WarehouseRow[],
  plan: { after: WarehouseRow[]; outcomes: SlotOutcome[] },
  koliSlots: KoliSlot[],
  report: { slotCaps: Map<KoliSlot, SlotCapacity>; shelfCaps: Map<string, ShelfCapacity> },
): ComboResultRow[] {
  return plan.after.map((row, slot) => {
    const outcome = plan.outcomes[slot]!;
    const k = koliSlots[slot]!;
    const cap = report.slotCaps.get(k);
    const shelfKey = physicalShelfKey(row);
    const shelf = report.shelfCaps.get(shelfKey);
    const counted = shelf && shelf.status !== 'Tidak dihitung';
    return {
      slot, sku: row.sku, name: row.name, brand: row.brand, before: coordinateLabel(layout[outcome.from]!), after: coordinateLabel(layout[slot]!), kind: outcome.kind, group: outcome.group, qty: row.qty,
      replacedSku: layout[slot]!.sku, rackType: cap?.rackType ?? 'Non-Conveyor', clearanceCm: cap?.clearanceCm ?? null, comboQty: k.sellOut, comboQtyMonth: k.sellOutMonth ?? k.sellOut, pcsPerKoli: k.pcsPerKoli, koli: k.koli || k.keranjang, koliStatus: k.status,
      capacityKoli: cap?.capacityKoli ?? null, usedCm: cap?.widthCm ?? 0, capacityStatus: cap?.status ?? 'Tidak dihitung', shelfKey,
      shelfUsedCm: counted ? shelf.usedCm : null, shelfRemainingCm: counted ? shelf.remainingCm : null, shelfRemainingM2: counted ? shelf.remainingAreaM2 : null, shelfStatus: shelf?.status ?? null, note: cap?.note ?? '',
    };
  });
}

export const koliStatusLabel = (status: KoliSlot['status']) => status === 'Tanpa sell out' ? 'Tanpa qty kombinasi' : status === 'Tanpa isi koli' ? 'Pcs per koli belum diisi' : status;

const dec = (value: number | null) => value == null ? '' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 });

export function downloadComboResultCsv(rows: ComboResultRow[], filename = 'hasil-perpindahan-kombinasi.csv') {
  const header = ['Barcode', 'Nama SKU', 'Merek', 'Koordinat Before', 'Koordinat After', 'Status', 'Kombinasi', 'Qty stok (pcs)', 'Barcode sebelumnya di koordinat After',
    'Tipe rak', 'Jarak bersih (cm)', 'Qty Kombinasi SKU per bulan (pcs)', 'Kebutuhan rak per hari (pcs)', 'Pcs per koli', 'Koli / keranjang', 'Jenis', 'Kapasitas maks (koli)', 'Panjang terpakai SKU (cm)', 'Status kapasitas SKU',
    'Ambalan terpakai (cm)', `Sisa ambalan dari ${RACK_LENGTH_CM} cm`, 'Sisa luas ambalan (m²)', 'Status ambalan', 'Catatan'];
  const sorted = [...rows].sort((a, b) => a.after.localeCompare(b.after, 'id', { numeric: true }));
  const csv = [header, ...sorted.map(r => [r.sku, r.name, r.brand, r.before, r.after, r.kind, r.group, r.qty, r.replacedSku, r.rackType, dec(r.clearanceCm), r.comboQtyMonth, r.comboQty, r.pcsPerKoli ?? '', r.koli, koliStatusLabel(r.koliStatus),
    dec(r.capacityKoli), dec(r.usedCm), r.capacityStatus, dec(r.shelfUsedCm), dec(r.shelfRemainingCm), dec(r.shelfRemainingM2), r.shelfStatus ?? '', r.note])]
    .map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
