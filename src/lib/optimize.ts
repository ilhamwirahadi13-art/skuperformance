import { coordinateLabel, rankSkus, zoneAisle, type LocationType, type WarehouseRow } from '@/lib/warehouse';
import { rackReviewGroups } from '@/lib/racks';

// ============= Smart Rack Optimization (simulasi, tidak mengubah data aktual) =============

export type SkuClass = 'fast' | 'medium' | 'slow' | 'nostock';
export const CLASS_LABEL: Record<SkuClass, string> = { fast: 'Fast Moving', medium: 'Medium Moving', slow: 'Slow Moving', nostock: 'No Stock' };

/** Prioritas ambalan: 3 > 2 > 4 > 1 (aturan penempatan, bukan perubahan nomor fisik). */
export const SHELF_PRIORITY = [3, 2, 4, 1];

export interface SkuInfo { sku: string; name: string; brand: string; soldQty: number; skuClass: SkuClass }
export interface Slot { location_type: LocationType; zone: string; side: string; rack: number; shelving: number; item_position: number | null; key: string }
export interface Move { sku: string; name: string; brand: string; skuClass: SkuClass; soldQty: number; from: string; to: string; fromRack: number; toRack: number; toShelving: number; moved: boolean; reason: string; fromSlot: Slot; toSlot: Slot }
export interface AisleResult {
  key: string; label: string; brands: string[]; mode: 'manual' | 'auto';
  rackOptions: number[]; fastRacks: number[];
  /** Slot After (struktur Layout Gudang + setting manual); currentSlots = struktur Layout Gudang saat ini. */
  slots: Slot[]; currentSlots: Slot[]; moves: Move[]; unassigned: SkuInfo[];
  shortage: number; shortageSuggestion: string; conflicts: string[];
  counts: Record<SkuClass, number>; usedSlots: number; distanceBefore: number; distanceAfter: number;
}

/** Setting manual struktur rak (simulasi): kunci rak → jumlah urutan item per ambalan; indeks 0 = ambalan 1. */
export type StructureOverrides = Record<string, number[]>;

/** Penempatan manual SKU (simulasi): SKU → rak (structureUnitKey), ambalan dan urutan item tujuan. */
export interface SkuPin { unit: string; shelving: number; position: number | null }
export type SkuPins = Record<string, SkuPin>;

/** Kunci fisik rak; Promotion Display (L) berbagi rak dengan Display (D). */
export const structureUnitKey = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack'>) =>
  `${(row.location_type ?? 'D') === 'L' ? 'D' : row.location_type ?? 'D'}|${row.zone}|${row.side}|${row.rack}`;

/** Struktur rak saat ini dari Layout Gudang: jumlah urutan item per ambalan (indeks 0 = ambalan 1). */
export function rackStructure(rows: WarehouseRow[], unit: string): number[] {
  const rackRows = rows.filter(row => structureUnitKey(row) === unit);
  const levels = Math.max(0, ...rackRows.map(row => row.shelving));
  return Array.from({ length: levels }, (_, index) => {
    const shelf = rackRows.filter(row => row.shelving === index + 1);
    const distinct = new Set(shelf.map(row => row.item_position ?? null)).size;
    return Math.max(distinct, ...shelf.map(row => row.item_position ?? 0));
  });
}

/** Terapkan setting manual: rak yang diatur diganti slotnya sesuai jumlah ambalan & urutan; rak lain tidak berubah. */
export function applyStructure(slots: Slot[], overrides: StructureOverrides = {}): Slot[] {
  if (!Object.keys(overrides).length) return slots;
  const result: Slot[] = [];
  const done = new Set<string>();
  for (const slot of slots) {
    const unit = structureUnitKey(slot);
    const plan = overrides[unit];
    if (!plan) { result.push(slot); continue; }
    if (done.has(unit)) continue;
    done.add(unit);
    plan.forEach((count, index) => {
      for (let position = 1; position <= count; position++) {
        const generated = { ...slot, shelving: index + 1, item_position: position };
        result.push({ ...generated, key: slotKey(generated) });
      }
    });
  }
  return result;
}

/** Klasifikasi SKU dari data Ringkasan memakai Pareto ABC yang sudah ada: A=Fast, B=Medium, C=Slow, stok 0/tidak tercatat=No Stock. */
export function classifySkus(summaryRows: WarehouseRow[], layoutRows: WarehouseRow[]): Map<string, SkuInfo> {
  const ranked = rankSkus(summaryRows);
  const map = new Map<string, SkuInfo>();
  for (const row of ranked) {
    const skuClass: SkuClass = row.qty <= 0 ? 'nostock' : row.group === 'A' ? 'fast' : row.group === 'B' ? 'medium' : 'slow';
    map.set(row.sku, { sku: row.sku, name: row.name, brand: row.brand, soldQty: row.qty, skuClass });
  }
  // SKU di layout yang tidak tercatat di Ringkasan dianggap tanpa penjualan → No Stock, tetapi tetap di layout.
  for (const row of layoutRows) {
    if (!map.has(row.sku)) map.set(row.sku, { sku: row.sku, name: row.name, brand: row.brand, soldQty: 0, skuClass: 'nostock' });
  }
  return map;
}

const slotKey = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack' | 'shelving' | 'item_position'>) =>
  [row.location_type ?? 'D', row.zone, row.side, row.rack, row.shelving, row.item_position ?? 'x'].join('|');

/** Slot fisik dari layout: struktur existing dipertahankan apa adanya (rak, sisi, ambalan, urutan slot). */
export function buildSlots(rows: WarehouseRow[]): Slot[] {
  const seen = new Map<string, Slot>();
  for (const row of rows) {
    const key = slotKey(row);
    if (!seen.has(key)) seen.set(key, { location_type: row.location_type ?? 'D', zone: row.zone, side: row.side, rack: row.rack, shelving: row.shelving, item_position: row.item_position ?? null, key });
  }
  return [...seen.values()];
}

const shelfRank = (shelving: number) => {
  const index = SHELF_PRIORITY.indexOf(shelving);
  return index === -1 ? SHELF_PRIORITY.length : index;
};

/** Jarak estimasi memakai nomor rak (ditandai estimasi; koordinat jarak aktual tidak tersedia). */
const rackDistance = (rack: number, fastRacks: number[]) => (fastRacks.length ? Math.min(...fastRacks.map(target => Math.abs(rack - target))) : 0);

/** Urutan slot untuk Fast/Medium: rak Fast dulu, lalu terdekat, ambalan 3>2>4>1, urutan slot. */
const byFastPriority = (fastRacks: number[]) => (a: Slot, b: Slot) =>
  shelfRank(a.shelving) - shelfRank(b.shelving) || rackDistance(a.rack, fastRacks) - rackDistance(b.rack, fastRacks) || (a.item_position ?? 999) - (b.item_position ?? 999) || a.key.localeCompare(b.key);

/** Pilih rak Fast Moving otomatis untuk lorong multi-brand: rak bernomor terbesar, cukup untuk menampung seluruh SKU Fast. */
export function pickAutoFastRacks(slots: Slot[], fastCount: number): number[] {
  const capacity = new Map<number, number>();
  for (const slot of slots) capacity.set(slot.rack, (capacity.get(slot.rack) ?? 0) + 1);
  const racks = [...capacity.keys()].sort((a, b) => b - a);
  const chosen: number[] = [];
  let room = 0;
  for (const rack of racks) {
    if (room >= fastCount) break;
    chosen.push(rack);
    room += capacity.get(rack) ?? 0;
  }
  return chosen.sort((a, b) => a - b);
}

export interface AisleInput { key: string; label: string; rows: WarehouseRow[]; classes: Map<string, SkuInfo>; manualFastRacks?: number[] | undefined;
  /** Rak Fast Moving pilihan pengguna per merek (lorong multi-brand). */
  brandFastRacks?: Record<string, number[]> | undefined;
  /** Rencana rak per kelas untuk merek tertentu (Fast, Medium, Slow + No Stock); urutan rak = urutan pengisian. */
  brandClassRacks?: Record<string, ClassRackPlan> | undefined;
  /** Setting manual jumlah ambalan & urutan item per rak (hanya simulasi After). */
  structure?: StructureOverrides | undefined;
  /** Penempatan manual SKU ke slot tertentu; SKU yang semula di slot itu bertukar tempat. */
  pins?: SkuPins | undefined }

export interface ClassRackPlan { fast: number[]; medium: number[]; slow: number[] }

/** Optimasi satu lorong. Hasil berupa simulasi: tidak menulis ke data aktual. */
export function optimizeAisle({ key, label, rows, classes, manualFastRacks, brandFastRacks = {}, brandClassRacks = {}, structure = {}, pins = {} }: AisleInput): AisleResult {
  const currentSlots = buildSlots(rows);
  const slots = applyStructure(currentSlots, structure);
  const overridden = (slot: Slot) => Boolean(structure[structureUnitKey(slot)]);
  const rackOptions = [...new Set(slots.map(slot => slot.rack))].sort((a, b) => a - b);
  const brands = [...new Set(rows.map(row => row.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));

  // SKU unik di lorong ini beserta slotnya saat ini.
  const current = new Map<string, Slot>();
  for (const row of rows) if (!current.has(row.sku)) current.set(row.sku, currentSlots.find(slot => slotKey(slot) === slotKey(row))!);
  const infos = [...current.keys()].map(sku => classes.get(sku) ?? { sku, name: sku, brand: '-', soldQty: 0, skuClass: 'nostock' as SkuClass });

  const counts: Record<SkuClass, number> = { fast: 0, medium: 0, slow: 0, nostock: 0 };
  for (const info of infos) counts[info.skuClass]++;

  const mode: 'manual' | 'auto' = brands.length > 1 ? 'auto' : 'manual';
  const fastCount = infos.filter(info => info.skuClass === 'fast').length;
  let shortage = 0;
  let shortageSuggestion = '';
  let fastRacks: number[];
  if (mode === 'auto') {
    fastRacks = pickAutoFastRacks(slots, fastCount);
  } else {
    fastRacks = (manualFastRacks ?? []).filter(rack => rackOptions.includes(rack)).sort((a, b) => a - b);
    if (!fastRacks.length) fastRacks = pickAutoFastRacks(slots, fastCount);
    const capacity = slots.filter(slot => fastRacks.includes(slot.rack)).length;
    if (fastCount > capacity) {
      shortage = fastCount - capacity;
      const overflowRacks = rackOptions.filter(rack => !fastRacks.includes(rack)).sort((a, b) => rackDistance(a, fastRacks) - rackDistance(b, fastRacks));
      shortageSuggestion = `Rak Fast Moving pilihan kurang ${shortage} slot. Alternatif terdekat: ${overflowRacks.slice(0, 3).map(rack => `Rak ${rack}`).join(', ') || 'tidak ada rak lain'}.`;
    }
  }
  if (!fastRacks.length) fastRacks = rackOptions.slice(-1);

  const fastSort = byFastPriority(fastRacks);
  const classRank = (skuClass: SkuClass) => (skuClass === 'fast' ? 0 : skuClass === 'medium' ? 1 : skuClass === 'slow' ? 2 : 3);

  // SKU tetap di zonanya (1 brand, 1 zona). Lorong satu brand: merek memakai slot yang sudah ditempatinya.
  // Lorong multi-brand: tiap zona disusun ulang menjadi blok rak bersebelahan per merek; merek dengan Fast
  // Moving terbanyak ditempatkan berurutan dari rak Fast sehingga kelompok Fast antarbrand berdekatan.
  // Di dalam blok merek, slot diurutkan ambalan 3>2>4>1 lalu kedekatan rak Fast; SKU diisi Fast → Medium → Slow → No Stock.
  const pools: { slots: Slot[]; skus: SkuInfo[]; fastRacks?: number[] }[] = [];
  const conflicts: string[] = [];
  const unitKey = (slot: Slot) => `${slot.zone}|${slot.side}|${slot.rack}`;
  const planOf = (brand: string): ClassRackPlan | undefined => {
    const plan = brandClassRacks[brand];
    if (!plan) return undefined;
    const valid = { fast: plan.fast.filter(rack => rackOptions.includes(rack)), medium: plan.medium.filter(rack => rackOptions.includes(rack)), slow: plan.slow.filter(rack => rackOptions.includes(rack)) };
    return valid.fast.length || valid.medium.length || valid.slow.length ? valid : undefined;
  };
  const planned: { sku: string; slot: Slot | null; reason: string }[] = [];
  if (mode === 'manual' && !brands.some(brand => planOf(brand))) {
    const byBrand = new Map<string, { slots: Slot[]; skus: SkuInfo[] }>();
    for (const info of infos) {
      const slot = current.get(info.sku)!;
      const keyOf = `${slot.location_type}|${slot.zone}|${info.brand}`;
      const pool = byBrand.get(keyOf) ?? { slots: [], skus: [] };
      if (!pool.slots.includes(slot)) pool.slots.push(slot);
      pool.skus.push(info);
      byBrand.set(keyOf, pool);
    }
    // Rak dengan setting manual memakai slot hasil setting (ambalan/urutan baru) milik merek yang menempatinya.
    const claimed = new Set<string>();
    for (const pool of byBrand.values()) {
      const units = new Set(pool.slots.filter(overridden).map(structureUnitKey).filter(unit => !claimed.has(unit)));
      for (const unit of units) claimed.add(unit);
      pools.push({ skus: pool.skus, slots: [...pool.slots.filter(slot => !overridden(slot)), ...slots.filter(slot => overridden(slot) && units.has(structureUnitKey(slot)))] });
    }
  } else {
    const zones = new Map<string, SkuInfo[]>();
    for (const info of infos) {
      const slot = current.get(info.sku)!;
      const keyOf = `${slot.location_type}|${slot.zone}`;
      zones.set(keyOf, [...(zones.get(keyOf) ?? []), info]);
    }
    for (const [zoneKey, zoneSkus] of zones) {
      // Urutan linear rak dalam zona: dari rak Fast (nomor terbesar) menurun, sisi R & L rak yang sama berdampingan, rak 0 terakhir.
      const sequence = slots.filter(slot => `${slot.location_type}|${slot.zone}` === zoneKey).sort((a, b) =>
        Number(a.rack === 0) - Number(b.rack === 0) || rackDistance(a.rack, fastRacks) - rackDistance(b.rack, fastRacks) || b.rack - a.rack || a.side.localeCompare(b.side) || shelfRank(a.shelving) - shelfRank(b.shelving) || (a.item_position ?? 999) - (b.item_position ?? 999));
      const brandsInZone = new Map<string, SkuInfo[]>();
      for (const info of zoneSkus) brandsInZone.set(info.brand, [...(brandsInZone.get(info.brand) ?? []), info]);
      const score = (list: SkuInfo[]) => [list.filter(item => item.skuClass === 'fast').length, list.filter(item => item.skuClass === 'medium').length, list.reduce((sum, item) => sum + item.soldQty, 0)];
      const picksOf = (brand: string) => (brandFastRacks[brand] ?? []).filter(rack => rackOptions.includes(rack));
      // Merek dengan rak Fast pilihan pengguna mendapat slotnya lebih dulu; sisanya mengikuti skor Fast/Medium/sell out.
      const order = [...brandsInZone.entries()].sort(([na, a], [nb, b]) => {
        const [fa, ma, sa] = score(a); const [fb, mb, sb] = score(b);
        return Number(!picksOf(na).length) - Number(!picksOf(nb).length) || fb! - fa! || mb! - ma! || sb! - sa! || na.localeCompare(nb);
      });
      const free = [...sequence];
      let remainingNeed = zoneSkus.length;
      // Merek dengan rencana rak per kelas ditempatkan lebih dulu, langsung ke rak kelasnya.
      for (const [brand, list] of [...brandsInZone.entries()]) {
        const plan = planOf(brand);
        if (!plan) continue;
        brandsInZone.delete(brand);
        const tiers: [string, number[], SkuInfo[]][] = [
          ['Fast Moving', plan.fast, list.filter(item => item.skuClass === 'fast')],
          ['Medium Moving', plan.medium, list.filter(item => item.skuClass === 'medium')],
          ['Slow Moving & No Stock', plan.slow, list.filter(item => item.skuClass === 'slow' || item.skuClass === 'nostock')],
        ];
        const overflow: { info: SkuInfo; racks: number[]; label: string }[] = [];
        for (const [tierLabel, racks, skus] of tiers) {
          const ordered = [...skus].sort((a, b) => classRank(a.skuClass) - classRank(b.skuClass) || b.soldQty - a.soldQty || a.sku.localeCompare(b.sku));
          const candidates = free.filter(slot => racks.includes(slot.rack)).sort((a, b) =>
            shelfRank(a.shelving) - shelfRank(b.shelving) || racks.indexOf(a.rack) - racks.indexOf(b.rack) || a.side.localeCompare(b.side) || (a.item_position ?? 999) - (b.item_position ?? 999));
          ordered.forEach((info, index) => {
            const slot = candidates[index];
            if (!slot) { overflow.push({ info, racks, label: tierLabel }); return; }
            free.splice(free.indexOf(slot), 1);
            planned.push({ sku: info.sku, slot, reason: `${CLASS_LABEL[info.skuClass]} ${brand} — rak rencana ${tierLabel} (${racks.map(rack => `Rak ${rack}`).join(', ')}), ambalan 3>2>4>1` });
          });
          if (racks.length && ordered.length > candidates.length) conflicts.push(`${brand} zona ${zoneKey.split('|')[1]}: rak ${tierLabel} (${racks.map(rack => `Rak ${rack}`).join(', ') || 'belum dipilih'}) hanya ${candidates.length} slot untuk ${ordered.length} SKU — sisanya ke rak terdekat yang masih kosong.`);
        }
        for (const { info, racks } of overflow) {
          const best = [...free].sort((a, b) => rackDistance(a.rack, racks) - rackDistance(b.rack, racks) || shelfRank(a.shelving) - shelfRank(b.shelving))[0];
          if (best) free.splice(free.indexOf(best), 1);
          planned.push({ sku: info.sku, slot: best ?? null, reason: best ? `${CLASS_LABEL[info.skuClass]} — rak rencana penuh, dipindah ke rak terdekat` : 'Tidak ada slot tersisa' });
        }
        remainingNeed -= list.length;
      }
      const unitOwners = new Map<string, Set<string>>();
      for (const [brand, list] of order) {
        if (planOf(brand)) continue;
        const chosen = picksOf(brand);
        let block: Slot[];
        if (chosen.length) {
          // Blok merek dipusatkan di rak pilihan, lalu meluas ke rak terdekat bila tidak muat.
          const ranked = free.map((slot, index) => ({ slot, index })).sort((a, b) => rackDistance(a.slot.rack, chosen) - rackDistance(b.slot.rack, chosen) || a.index - b.index);
          block = ranked.slice(0, list.length).map(item => item.slot);
          const fastNeed = list.filter(item => item.skuClass === 'fast').length;
          const room = free.filter(slot => chosen.includes(slot.rack)).length;
          if (fastNeed > room) conflicts.push(`${brand} zona ${zoneKey.split('|')[1]}: rak pilihan (${chosen.map(rack => `Rak ${rack}`).join(', ')}) hanya ${room} slot untuk ${fastNeed} SKU Fast Moving — sisanya ditempatkan di rak terdekat.`);
        } else {
          let start = 0;
          // Hindari berbagi rak dengan merek lain bila masih ada slot cadangan: lompat ke awal rak berikutnya.
          if (free.length && free.length < sequence.length) {
            const first = free[0]!;
            const unitTaken = sequence.some(slot => !free.includes(slot) && unitKey(slot) === unitKey(first));
            if (unitTaken) {
              let next = 0;
              while (next < free.length && unitKey(free[next]!) === unitKey(first)) next++;
              if (free.length - next >= remainingNeed) start = next;
            }
          }
          block = free.slice(start, start + list.length);
        }
        for (const slot of block) free.splice(free.indexOf(slot), 1);
        remainingNeed -= list.length;
        for (const slot of block) unitOwners.set(unitKey(slot), new Set([...(unitOwners.get(unitKey(slot)) ?? []), brand]));
        pools.push({ slots: block, skus: list, ...(chosen.length ? { fastRacks: chosen } : {}) });
      }
      for (const [unit, owners] of unitOwners) {
        if (owners.size > 1) {
          const [zone, side, rack] = unit.split('|');
          conflicts.push(`Zona ${zone} sisi ${side} rak ${rack} dipakai bersama ${[...owners].join(' & ')} — kapasitas rak tidak pas dengan jumlah SKU merek. Alternatif: tambah slot di rak bersebelahan atau pisahkan sebagian SKU Slow/No Stock.`);
        }
      }
      if (zoneSkus.length > sequence.length) conflicts.push(`Zona ${zoneKey.split('|')[1]} kekurangan ${zoneSkus.length - sequence.length} slot — SKU Slow/No Stock terakhir tidak mendapat slot.`);
    }
  }

  const assignments = new Map<string, { slot: Slot | null; reason: string }>();
  for (const item of planned) assignments.set(item.sku, { slot: item.slot, reason: item.reason });
  for (const pool of pools) {
    const orderedSlots = [...pool.slots].sort(pool.fastRacks ? byFastPriority(pool.fastRacks) : fastSort);
    const orderedSkus = [...pool.skus].sort((a, b) => classRank(a.skuClass) - classRank(b.skuClass) || b.soldQty - a.soldQty || a.sku.localeCompare(b.sku));
    orderedSkus.forEach((info, index) => {
      const slot = orderedSlots[index];
      const reason = info.skuClass === 'fast' ? 'Fast Moving — slot terdepan merek ini (dekat rak Fast, ambalan 3>2>4)'
        : info.skuClass === 'medium' ? 'Medium Moving — setelah Fast Moving dalam merek yang sama'
        : info.skuClass === 'slow' ? 'Slow Moving — dipindah ke urutan belakang merek ini'
        : 'No Stock — ditaruh di urutan paling akhir merek ini';
      assignments.set(info.sku, { slot: slot ?? null, reason: slot ? reason : 'Tidak ada slot tersisa' });
    });
  }

  // Penempatan manual pengguna diterapkan terakhir: SKU dipasang di slot pilihan, SKU yang semula di slot
  // itu bertukar ke slot hasil otomatis SKU tersebut. SKU hanya bisa dipasang di slot lorong ini.
  const pinned = new Set<string>();
  for (const [sku, pin] of Object.entries(pins)) {
    const mine = assignments.get(sku);
    if (!mine) continue;
    const slot = slots.find(item => structureUnitKey(item) === pin.unit && item.shelving === pin.shelving && (item.item_position ?? null) === pin.position);
    const where = `${pin.unit.split('|').slice(1).join(' · ')} · ambalan ${pin.shelving} · urutan ${pin.position ?? '-'}`;
    if (!slot) { conflicts.push(`Penempatan manual ${sku}: slot ${where} tidak ada di lorong ini — tidak diterapkan.`); continue; }
    const holder = [...assignments.entries()].find(([other, item]) => other !== sku && item.slot?.key === slot.key)?.[0];
    if (holder && pinned.has(holder)) { conflicts.push(`Penempatan manual ${sku}: slot ${where} sudah dipakai penempatan manual ${holder} — tidak diterapkan.`); continue; }
    if (holder) assignments.set(holder, { slot: mine.slot, reason: mine.slot ? `Bertukar slot dengan ${sku} (penempatan manual)` : 'Slotnya dipakai penempatan manual — tidak ada slot tersisa' });
    assignments.set(sku, { slot, reason: 'Penempatan manual pengguna' });
    pinned.add(sku);
  }

  const moves: Move[] = [];
  const unassigned: SkuInfo[] = [];
  let distanceBefore = 0;
  let distanceAfter = 0;
  for (const info of infos) {
    const from = current.get(info.sku)!;
    const target = assignments.get(info.sku)!;
    distanceBefore += rackDistance(from.rack, fastRacks);
    if (!target.slot) {
      unassigned.push(info);
      continue;
    }
    distanceAfter += rackDistance(target.slot.rack, fastRacks);
    const moved = target.slot.key !== from.key;
    moves.push({
      sku: info.sku, name: info.name, brand: info.brand, skuClass: info.skuClass, soldQty: info.soldQty,
      from: coordinateLabel({ ...from, sku: info.sku, name: info.name, brand: info.brand, qty: 0 } as WarehouseRow),
      to: coordinateLabel({ ...target.slot, sku: info.sku, name: info.name, brand: info.brand, qty: 0 } as WarehouseRow),
      fromRack: from.rack, toRack: target.slot.rack, toShelving: target.slot.shelving,
      moved, reason: moved || pinned.has(info.sku) ? target.reason : 'Tetap di lokasi semula', fromSlot: from, toSlot: target.slot,
    });
  }

  return {
    key, label, brands, mode, rackOptions, fastRacks, slots, currentSlots, moves, unassigned,
    shortage, shortageSuggestion, conflicts, counts,
    usedSlots: assignments.size - unassigned.length,
    distanceBefore, distanceAfter,
  };
}

/** Kelompokkan layout per lorong (aturan sama dengan review rak) lalu optimasi tiap lorong. */
export function optimizeLayout(layoutRows: WarehouseRow[], summaryRows: WarehouseRow[], manualFastRacks: Record<string, number[]> = {}): AisleResult[] {
  const classes = classifySkus(summaryRows, layoutRows);
  return rackReviewGroups(layoutRows).map(group =>
    optimizeAisle({ key: group.key, label: group.label, rows: group.rows, classes, manualFastRacks: manualFastRacks[group.key] })
  );
}

/** Nilai heatmap simulasi: 'sold' = stok terjual dari Ringkasan (dasar optimasi), 'stock' = stok fisik Layout Gudang. */
export type HeatValue = 'sold' | 'stock';

/** Baris sintetis susunan After: posisi dari slot Layout Gudang (+ setting manual), nilai dari sell out Ringkasan (default). */
export function afterRows(result: AisleResult, sourceRows: WarehouseRow[], value: HeatValue = 'sold'): WarehouseRow[] {
  const stock = new Map<string, number>();
  for (const row of sourceRows) if (!stock.has(row.sku)) stock.set(row.sku, row.qty);
  return result.moves.map(move => {
    const slot = move.toSlot;
    return { sku: move.sku, name: move.name, brand: move.brand, location_type: slot.location_type, zone: slot.zone, side: slot.side, rack: slot.rack, shelving: slot.shelving, item_position: slot.item_position, qty: value === 'sold' ? move.soldQty : stock.get(move.sku) ?? 0 };
  });
}

/** Baris sintetis susunan Before dengan nilai sell out Ringkasan pada posisi Layout Gudang saat ini. */
export function beforeRows(result: AisleResult): WarehouseRow[] {
  return result.moves.map(move => {
    const slot = move.fromSlot;
    return { sku: move.sku, name: move.name, brand: move.brand, location_type: slot.location_type, zone: slot.zone, side: slot.side, rack: slot.rack, shelving: slot.shelving, item_position: slot.item_position, qty: move.soldQty };
  });
}

/** Kerangka rak After (semua slot, termasuk ambalan/urutan hasil setting manual) untuk heatmap. */
export function structureRows(result: AisleResult): WarehouseRow[] {
  return result.slots.map(slot => ({ sku: '', name: '', brand: '', location_type: slot.location_type, zone: slot.zone, side: slot.side, rack: slot.rack, shelving: slot.shelving, item_position: slot.item_position, qty: 0 }));
}

/** Lokasi fisik zona; Promotion Display (L) berbagi rak dengan Display (D). */
const zoneScopeKey = (row: Pick<WarehouseRow, 'location_type' | 'zone'>) => `${(row.location_type ?? 'D') === 'L' ? 'D' : row.location_type ?? 'D'}|${row.zone}`;

/** Hanya zona yang tercatat di Ringkasan yang ikut relayout After; zona lain tetap apa adanya. */
export function relayoutScope(layoutRows: WarehouseRow[], summaryRows: WarehouseRow[]) {
  const summaryZones = new Set(summaryRows.map(zoneScopeKey));
  const included = layoutRows.filter(row => summaryZones.has(zoneScopeKey(row)));
  const excludedZones = [...new Set(layoutRows.filter(row => !summaryZones.has(zoneScopeKey(row))).map(row => row.zone))].sort((a, b) => a.localeCompare(b));
  return { included, excludedZones };
}

export { zoneAisle };
