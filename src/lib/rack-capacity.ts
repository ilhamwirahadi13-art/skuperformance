import { physicalLocation, coordinateLabel, locationKey, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { koliAisleKey, physicalShelfKey, type KoliSlot, type ShelfArea } from '@/lib/koli-plan';
import { DEFAULT_KOLI_SIZE, defaultKoliSize, type KoliSize } from '@/lib/koli-sizes';

/** Master Rack Configuration — dimensi dasar rak picking (cm). */
export const RACK_LENGTH_CM = 190;
export const RACK_DEPTH_CM = 60;
/** Luas alas dalam m² (cm × cm ÷ 10.000). */
export const areaM2 = (lengthCm: number, depthCm: number) => lengthCm * depthCm / 10_000;
export const RACK_AREA_M2 = areaM2(RACK_LENGTH_CM, RACK_DEPTH_CM);

export const RACK_TYPES = ['Non-Conveyor', 'Conveyor'] as const;
export type RackType = (typeof RACK_TYPES)[number];
export const NON_CONVEYOR_SHELF_COUNTS = [3, 4, 5] as const;
export const CONVEYOR_SHELVES = ['1', '2-depan', '2-belakang', '3', '4'] as const;
export type ConveyorShelf = (typeof CONVEYOR_SHELVES)[number];

export type RackSetting = { type: RackType; shelves?: number };
export type RackConfig = {
  /** Non-Conveyor: jarak bersih (cm) tiap ambalan, ditentukan oleh jumlah ambalan rak (3 / 4 / 5). */
  nonConveyorClearance: Record<string, number | null>;
  /** Conveyor: jarak bersih (cm) per ambalan; Ambalan 2 punya area Depan dan Belakang terpisah. */
  conveyorClearance: Record<ConveyorShelf, number | null>;
  /** Opsional: kedalaman area Depan Conveyor Ambalan 2 (cm). Kosong = sedalam koli yang ditaruh di depan. */
  conveyorFrontDepthCm: number | null;
  /** true: koli boleh dibalik (tinggi berubah); false: orientasi tetap L sepanjang rak, P ke dalam, T tinggi. */
  allowTipping: boolean;
  /** Pengaturan per rak (`rackId`); rak tanpa pengaturan = Non-Conveyor dengan jumlah ambalan dari layout. */
  racks: Record<string, RackSetting>;
};

export const DEFAULT_RACK_CONFIG: RackConfig = {
  nonConveyorClearance: { '3': 52, '4': 37, '5': 27 },
  conveyorClearance: { '1': 27, '2-depan': 20, '2-belakang': 40, '3': 27, '4': 27 },
  conveyorFrontDepthCm: null,
  allowTipping: false,
  racks: {},
};
/** Conveyor Ambalan 2 Depan: maksimal 1 koli per SKU/posisi. */
export const CONVEYOR_FRONT_MAX_KOLI = 1;

const positive = (value: unknown) => { const n = Number(value); return value !== null && value !== '' && Number.isFinite(n) && n > 0 ? n : null; };

export function normalizeRackConfig(raw: unknown): RackConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<RackConfig> & { conveyorRacks?: unknown };
  const pick = <K extends string>(defaults: Record<K, number | null>, given: Record<string, unknown> | undefined) =>
    Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, given && key in given ? positive(given[key]) : value])) as Record<K, number | null>;
  const racks: Record<string, RackSetting> = {};
  for (const [rawId, setting] of Object.entries(input.racks ?? {})) {
    const id = rawId.startsWith('L|') ? `D|${rawId.slice(2)}` : rawId;
    if (racks[id] && rawId !== id) continue;
    if (setting?.type === 'Conveyor') racks[id] = { type: 'Conveyor' };
    else if (setting?.type === 'Non-Conveyor') racks[id] = NON_CONVEYOR_SHELF_COUNTS.includes(Number(setting.shelves) as 3) ? { type: 'Non-Conveyor', shelves: Number(setting.shelves) } : { type: 'Non-Conveyor' };
  }
  // Konfigurasi lama: daftar rak Conveyor.
  if (Array.isArray(input.conveyorRacks)) for (const id of input.conveyorRacks) if (typeof id === 'string' && !racks[id]) racks[id] = { type: 'Conveyor' };
  const front = positive(input.conveyorFrontDepthCm);
  return {
    nonConveyorClearance: pick(DEFAULT_RACK_CONFIG.nonConveyorClearance, input.nonConveyorClearance as Record<string, unknown> | undefined),
    conveyorClearance: pick(DEFAULT_RACK_CONFIG.conveyorClearance, input.conveyorClearance as Record<string, unknown> | undefined),
    conveyorFrontDepthCm: front && front < RACK_DEPTH_CM ? front : null,
    allowTipping: input.allowTipping === true,
    racks: Object.fromEntries(Object.entries(racks).sort(([a], [b]) => a.localeCompare(b))),
  };
}

type RackRef = Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack'>;
/** One physical rack: location type, aisle (zone leading letter), side and rack number. */
/** Display dan Promotion Display memakai rak fisik yang sama, jadi satu pengaturan rak. */
export const rackId = (row: RackRef) => [physicalLocation(row.location_type), zoneAisle(row.zone), row.side, row.rack].join('|');
export const rackTypeOf = (row: RackRef, config: RackConfig): RackType => config.racks[rackId(row)]?.type ?? 'Non-Conveyor';

/** Jumlah ambalan tiap rak menurut Layout Gudang (struktur layout tidak diubah). */
export function layoutShelfCounts(rows: WarehouseRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(rackId(row), Math.max(counts.get(rackId(row)) ?? 0, row.shelving));
  return counts;
}

/** Jumlah ambalan rak Non-Conveyor: pilihan user, kalau tidak ada dari layout. */
export function nonConveyorShelves(row: RackRef, config: RackConfig, layoutShelves: Map<string, number>) {
  return config.racks[rackId(row)]?.shelves ?? layoutShelves.get(rackId(row)) ?? null;
}

// ---------- Geometri koli (dipakai kedua tipe rak) ----------

/** Orientasi koli: `along` = sepanjang rak, `deep` = ke dalam rak, `high` = tinggi. */
export type Orientation = { along: number; deep: number; high: number };

export function orientations(size: Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>, allowTipping: boolean): Orientation[] {
  const { length_cm: p, width_cm: l, height_cm: t } = size;
  // Aturan tetap: L koli sepanjang rak (190 cm ÷ L), P koli ke dalam rak (60 cm ÷ P), T = tinggi.
  const list: [number, number, number][] = allowTipping ? [[l, p, t], [p, l, t], [p, t, l], [t, p, l], [l, t, p], [t, l, p]] : [[l, p, t]];
  const seen = new Set<string>();
  return list.filter(o => { const key = o.join('x'); if (seen.has(key)) return false; seen.add(key); return true; }).map(([along, deep, high]) => ({ along, deep, high }));
}

const fits = (space: number, item: number) => Math.floor(space / item + 1e-9);

export type Placement = { orientation: Orientation; perLane: number; lanes: number; widthCm: number; capacityKoli: number };
type Space = { lengthCm: number; depthCm: number; heightCm: number; maxPerLane?: number };

/**
 * Lajur koli: satu lajur = tumpukan (jarak bersih ÷ tinggi) × baris ke dalam (kedalaman ÷ dalam).
 * Dipilih orientasi yang memakai panjang rak paling sedikit untuk `need` koli.
 * `capacityKoli` = koli maksimum bila SKU memakai seluruh panjang dengan orientasi itu. null = tidak ada orientasi yang muat.
 */
export function placeKoli(need: number, size: Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>, space: Space, allowTipping: boolean): Placement | null {
  let best: Placement | null = null;
  for (const orientation of orientations(size, allowTipping)) {
    let perLane = fits(space.depthCm, orientation.deep) * fits(space.heightCm, orientation.high);
    if (space.maxPerLane != null) perLane = Math.min(perLane, space.maxPerLane);
    const maxLanes = fits(space.lengthCm, orientation.along);
    if (!perLane || !maxLanes) continue;
    const lanes = Math.ceil(Math.max(0, need) / perLane);
    const candidate = { orientation, perLane, lanes, widthCm: lanes * orientation.along, capacityKoli: maxLanes * perLane };
    if (!best || candidate.widthCm < best.widthCm || (candidate.widthCm === best.widthCm && candidate.capacityKoli > best.capacityKoli)) best = candidate;
  }
  return best;
}

// ---------- Kapasitas slot ----------

export type SlotCapacityStatus = 'Layak' | 'Melebihi kapasitas' | 'Tidak muat' | 'Ukuran koli belum diisi' | 'Jarak bersih belum diisi' | 'Tidak dihitung';
export type AreaUse = { koli: number; depthCm: number; clearanceCm: number; widthCm: number; capacityKoli: number };
export type SlotCapacity = {
  status: SlotCapacityStatus; rackType: RackType; clearanceCm: number | null;
  /** Panjang rak yang dipakai SKU (cm) dan luas alas terpakai (m²). */
  widthCm: number; areaM2: number;
  /** Koli maksimum bila SKU memakai seluruh ambalan/area; null bila tidak bisa dihitung. */
  capacityKoli: number | null;
  orientation: Orientation | null;
  /** Conveyor Ambalan 2: area Depan (maks 1 koli) dan Belakang terpisah. */
  front?: AreaUse; back?: AreaUse;
  note?: string;
};

type SizeDims = Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>;
const base = (rackType: RackType, clearanceCm: number | null) => ({ rackType, clearanceCm, widthCm: 0, areaM2: 0, capacityKoli: null, orientation: null });
const judged = (rackType: RackType, clearanceCm: number | null, koli: number, p: { widthCm: number; capacityKoli: number; orientation: Orientation | null }, extra: Partial<SlotCapacity> = {}): SlotCapacity => ({
  ...base(rackType, clearanceCm), ...p, ...extra, areaM2: areaM2(p.widthCm, RACK_DEPTH_CM),
  status: p.widthCm > RACK_LENGTH_CM || p.capacityKoli < koli ? 'Melebihi kapasitas' : 'Layak',
});

/** Aturan Non-Conveyor: ruang 190 × 60 cm, tinggi = jarak bersih menurut jumlah ambalan rak. */
export function nonConveyorSlotCapacity(koli: number, size: SizeDims, clearanceCm: number, allowTipping: boolean): SlotCapacity {
  const placement = placeKoli(koli, size, { lengthCm: RACK_LENGTH_CM, depthCm: RACK_DEPTH_CM, heightCm: clearanceCm }, allowTipping);
  if (!placement) return { ...base('Non-Conveyor', clearanceCm), status: 'Tidak muat', note: `Koli tidak muat di ruang ${RACK_LENGTH_CM} × ${RACK_DEPTH_CM} × ${clearanceCm} cm` };
  return judged('Non-Conveyor', clearanceCm, koli, placement);
}

/**
 * Aturan Conveyor Ambalan 2: Depan maksimal 1 koli (jarak bersih Depan), sisanya di Belakang (jarak bersih Belakang).
 * Kedalaman Depan = pengaturan, atau sedalam koli yang ditaruh di depan; Belakang = 60 cm − Depan.
 * `area` dari penempatan manual: Depan saja, Belakang saja, atau otomatis (1 depan + sisa belakang).
 */
export function conveyorShelf2Capacity(koli: number, size: SizeDims, config: RackConfig, area?: ShelfArea | null): SlotCapacity {
  const frontH = config.conveyorClearance['2-depan'], backH = config.conveyorClearance['2-belakang'];
  if (!frontH || !backH) return { ...base('Conveyor', frontH), status: 'Jarak bersih belum diisi', note: 'Jarak bersih Conveyor Ambalan 2 Depan/Belakang belum diisi' };
  const frontSpace = (depthCm: number) => ({ lengthCm: RACK_LENGTH_CM, depthCm, heightCm: frontH, maxPerLane: CONVEYOR_FRONT_MAX_KOLI });
  // Tanpa pengaturan kedalaman: koli depan dihadapkan dengan sisi terdangkal agar Belakang mendapat ruang terbesar.
  const shallow = orientations(size, config.allowTipping).filter(o => o.high <= frontH + 1e-9 && o.deep <= RACK_DEPTH_CM && o.along <= RACK_LENGTH_CM).sort((a, b) => a.deep - b.deep || a.along - b.along)[0];
  const front = config.conveyorFrontDepthCm != null
    ? placeKoli(1, size, frontSpace(config.conveyorFrontDepthCm), config.allowTipping)
    : shallow ? { orientation: shallow, perLane: 1, lanes: 1, widthCm: shallow.along, capacityKoli: CONVEYOR_FRONT_MAX_KOLI } : null;
  const frontDepth = config.conveyorFrontDepthCm ?? front?.orientation.deep ?? Math.min(...orientations(size, config.allowTipping).map(o => o.deep));
  const backDepth = RACK_DEPTH_CM - frontDepth;
  const frontKoli = area === 'Belakang' || !front ? 0 : area === 'Depan' ? koli : Math.min(CONVEYOR_FRONT_MAX_KOLI, koli);
  const backKoli = koli - frontKoli;
  const back = area === 'Depan' || backDepth <= 0 ? null : placeKoli(backKoli, size, { lengthCm: RACK_LENGTH_CM, depthCm: backDepth, heightCm: backH }, config.allowTipping);

  if (area === 'Depan' && !front) return { ...base('Conveyor', frontH), status: 'Tidak muat', note: `Koli lebih tinggi/dalam dari area Depan (${frontH} cm)` };
  if (backKoli > 0 && !back) return { ...base('Conveyor', backH), status: 'Tidak muat', note: area === 'Belakang' || !front ? `Koli tidak muat di area Belakang (${backH} cm)` : 'Sisa koli tidak muat di area Belakang' };
  if (!front && !back) return { ...base('Conveyor', frontH), status: 'Tidak muat', note: 'Koli tidak muat di area Depan maupun Belakang' };

  const frontUse: AreaUse = { koli: frontKoli, depthCm: frontDepth, clearanceCm: frontH, widthCm: frontKoli && front ? front.orientation.along : 0, capacityKoli: front ? CONVEYOR_FRONT_MAX_KOLI : 0 };
  const backUse: AreaUse = { koli: backKoli, depthCm: backDepth, clearanceCm: backH, widthCm: backKoli && back ? back.widthCm : 0, capacityKoli: area === 'Depan' ? 0 : back?.capacityKoli ?? 0 };
  const capacityKoli = area === 'Depan' ? frontUse.capacityKoli : area === 'Belakang' ? backUse.capacityKoli : frontUse.capacityKoli + backUse.capacityKoli;
  const overFront = frontKoli > CONVEYOR_FRONT_MAX_KOLI;
  const result = judged('Conveyor', area === 'Belakang' ? backH : frontH, koli, { widthCm: Math.max(frontUse.widthCm, backUse.widthCm), capacityKoli, orientation: back?.orientation ?? front?.orientation ?? null }, { front: frontUse, back: backUse });
  return overFront ? { ...result, status: 'Melebihi kapasitas', note: `Area Depan maksimal ${CONVEYOR_FRONT_MAX_KOLI} koli` } : result;
}

/** Aturan Conveyor ambalan selain 2: ruang 190 × 60 cm, tinggi = jarak bersih ambalan Conveyor. */
export function conveyorSlotCapacity(koli: number, size: SizeDims, clearanceCm: number, allowTipping: boolean): SlotCapacity {
  const placement = placeKoli(koli, size, { lengthCm: RACK_LENGTH_CM, depthCm: RACK_DEPTH_CM, heightCm: clearanceCm }, allowTipping);
  if (!placement) return { ...base('Conveyor', clearanceCm), status: 'Tidak muat', note: `Koli tidak muat di ruang ${RACK_LENGTH_CM} × ${RACK_DEPTH_CM} × ${clearanceCm} cm` };
  return judged('Conveyor', clearanceCm, koli, placement);
}

/** Jarak bersih satu ambalan menurut tipe raknya (aturan kedua tipe tidak pernah dicampur). */
export function shelfClearance(row: RackRef & { shelving: number }, config: RackConfig, layoutShelves: Map<string, number>, area?: ShelfArea | null): number | null {
  if (rackTypeOf(row, config) === 'Conveyor') {
    if (row.shelving === 2) return config.conveyorClearance[area === 'Belakang' ? '2-belakang' : '2-depan'];
    return config.conveyorClearance[String(row.shelving) as ConveyorShelf] ?? null;
  }
  const shelves = nonConveyorShelves(row, config, layoutShelves);
  return shelves ? config.nonConveyorClearance[String(shelves)] ?? null : null;
}

/** Kapasitas satu slot koli: tidak pernah mengasumsikan kapasitas bila ukuran koli atau jarak bersih belum diisi. */
export function slotCapacity(slot: KoliSlot, size: KoliSize | undefined, config: RackConfig, layoutShelves: Map<string, number> = new Map()): SlotCapacity {
  const rackType = rackTypeOf(slot, config);
  const clearanceCm = shelfClearance(slot, config, layoutShelves, slot.area);
  if (slot.status !== 'Koli') return { ...base(rackType, clearanceCm), status: 'Tidak dihitung', note: slot.status === 'Keranjang' ? 'Keranjang tidak dihitung (ukuran keranjang belum ada)' : slot.status };
  if (!clearanceCm) {
    const note = rackType === 'Conveyor' ? `Conveyor tidak punya jarak bersih untuk Ambalan ${slot.shelving}` : `Jumlah ambalan rak ini (${nonConveyorShelves(slot, config, layoutShelves) ?? '?'}) tidak ada di konfigurasi Non-Conveyor 3/4/5`;
    return { ...base(rackType, null), status: 'Jarak bersih belum diisi', note };
  }
  if (!size) return { ...base(rackType, clearanceCm), status: 'Ukuran koli belum diisi', note: 'Isi P × L × T di tab Ukuran Koli' };
  if (rackType === 'Conveyor') return slot.shelving === 2 ? conveyorShelf2Capacity(slot.koli, size, config, slot.area) : conveyorSlotCapacity(slot.koli, size, clearanceCm, config.allowTipping);
  return nonConveyorSlotCapacity(slot.koli, size, clearanceCm, config.allowTipping);
}

// ---------- Kapasitas ambalan ----------

export type ShelfCapacityStatus = 'Layak' | 'Tidak layak' | 'Belum lengkap' | 'Tidak dihitung';
export type AreaTotal = { usedCm: number; remainingCm: number; clearanceCm: number | null };
export type ShelfCapacity = {
  key: string; rackType: RackType; clearanceCm: number | null; shelves: number | null;
  lengthCm: number; usedCm: number; remainingCm: number; areaM2: number; usedAreaM2: number; remainingAreaM2: number;
  /** Conveyor Ambalan 2: pemakaian area Depan dan Belakang dihitung terpisah. */
  areas?: { depan: AreaTotal; belakang: AreaTotal };
  status: ShelfCapacityStatus; pending: number; overflowSkus: string[];
};

const areaTotal = (usedCm: number, clearanceCm: number | null): AreaTotal => ({ usedCm, remainingCm: Math.max(0, RACK_LENGTH_CM - usedCm), clearanceCm });

/** Ruang terpakai per ambalan: jumlah panjang yang dipakai tiap SKU koli dibanding panjang rak 190 cm. */
export function shelfCapacity(key: string, slots: KoliSlot[], capacities: Map<KoliSlot, SlotCapacity>, config: RackConfig, layoutShelves: Map<string, number> = new Map()): ShelfCapacity {
  const sample = slots[0];
  const rackType = sample ? rackTypeOf(sample, config) : 'Non-Conveyor';
  const list = slots.map(slot => capacities.get(slot)).filter((c): c is SlotCapacity => !!c);
  const counted = list.filter(c => c.status === 'Layak' || c.status === 'Melebihi kapasitas');
  const split = rackType === 'Conveyor' && sample?.shelving === 2;
  const frontUsed = counted.reduce((sum, c) => sum + (c.front?.widthCm ?? 0), 0);
  const backUsed = counted.reduce((sum, c) => sum + (c.back?.widthCm ?? 0), 0);
  const usedCm = split ? Math.max(frontUsed, backUsed) : counted.reduce((sum, c) => sum + c.widthCm, 0);
  const pending = list.filter(c => c.status === 'Ukuran koli belum diisi' || c.status === 'Jarak bersih belum diisi').length;
  const overflowSkus = slots.filter(slot => { const c = capacities.get(slot); return c?.status === 'Melebihi kapasitas' || c?.status === 'Tidak muat'; }).map(slot => slot.sku);
  const anyKoli = list.some(c => c.status !== 'Tidak dihitung');
  const status: ShelfCapacityStatus = !anyKoli ? 'Tidak dihitung' : overflowSkus.length || usedCm > RACK_LENGTH_CM ? 'Tidak layak' : pending ? 'Belum lengkap' : 'Layak';
  const remainingCm = Math.max(0, RACK_LENGTH_CM - usedCm);
  return {
    key, rackType, clearanceCm: sample ? shelfClearance(sample, config, layoutShelves) : null,
    shelves: sample ? rackType === 'Conveyor' ? 4 : nonConveyorShelves(sample, config, layoutShelves) : null,
    lengthCm: RACK_LENGTH_CM, usedCm, remainingCm, areaM2: RACK_AREA_M2, usedAreaM2: areaM2(usedCm, RACK_DEPTH_CM), remainingAreaM2: areaM2(remainingCm, RACK_DEPTH_CM),
    ...(split ? { areas: { depan: areaTotal(frontUsed, config.conveyorClearance['2-depan']), belakang: areaTotal(backUsed, config.conveyorClearance['2-belakang']) } } : {}),
    status, pending, overflowSkus,
  };
}

/** Kapasitas semua slot dan ambalan sekaligus (per ambalan fisik). */
export function capacityReport(slots: KoliSlot[], sizes: KoliSize[], config: RackConfig, layoutShelves: Map<string, number> = new Map()) {
  const bySku = new Map(sizes.map(size => [size.sku, size]));
  const slotCaps = new Map<KoliSlot, SlotCapacity>();
  const shelves = new Map<string, KoliSlot[]>();
  for (const slot of slots) {
    // SKU tanpa ukuran di tab Ukuran Koli memakai ukuran koli default.
    const own = bySku.get(slot.sku);
    const cap = slotCapacity(slot, own ?? defaultKoliSize(slot.sku), config, layoutShelves);
    slotCaps.set(slot, own || cap.status === 'Tidak dihitung' ? cap : { ...cap, note: [cap.note, `Ukuran default ${DEFAULT_KOLI_SIZE.length_cm} × ${DEFAULT_KOLI_SIZE.width_cm} × ${DEFAULT_KOLI_SIZE.height_cm} cm`].filter(Boolean).join(' · ') });
    shelves.set(physicalShelfKey(slot), [...(shelves.get(physicalShelfKey(slot)) ?? []), slot]);
  }
  const shelfCaps = new Map<string, ShelfCapacity>();
  for (const [key, list] of shelves) shelfCaps.set(key, shelfCapacity(key, list, slotCaps, config, layoutShelves));
  return { slotCaps, shelfCaps };
}

// ---------- Penempatan manual ----------

/** Penempatan manual (simulasi), disimpan per tipe rak, rak, ambalan, area dan posisi. */
export type ManualPlacement = { originKey: string; sku: string; rackType: RackType; location_type: string; aisle: string; side: string; rack: number; shelving: number; area: ShelfArea | null; item_position: number; koli: number | null };

const slotOrigin = (slot: KoliSlot) => slot.originKey ?? locationKey(slot);

/** SKU dari slot asal dipindah ke posisi tujuan di lorong yang sama; penghuni posisi (dan area) tujuan bertukar tempat. */
export function applyManualPlacements(slots: KoliSlot[], placements: ManualPlacement[]): { slots: KoliSlot[]; errors: string[] } {
  const out = [...slots];
  const errors: string[] = [];
  for (const placement of placements) {
    const index = out.findIndex(slot => slotOrigin(slot) === placement.originKey);
    if (index === -1) { errors.push(`${placement.sku}: slot asal tidak ditemukan lagi di layout`); continue; }
    const source = out[index]!;
    const aisle = koliAisleKey(source);
    if (aisle !== [placement.location_type, placement.aisle].join('|')) { errors.push(`${placement.sku}: lorong tujuan berbeda dari lorong asal`); continue; }
    const rackMates = out.filter(slot => koliAisleKey(slot) === aisle && slot.side === placement.side && slot.rack === placement.rack);
    if (!rackMates.length) { errors.push(`${placement.sku}: rak ${placement.side}-${placement.rack} tidak ada di lorong ini`); continue; }
    const area = placement.shelving === 2 ? placement.area : null;
    const occupantIndex = out.findIndex(slot => slot !== source && koliAisleKey(slot) === aisle && slot.side === placement.side && slot.rack === placement.rack && slot.shelving === placement.shelving && slot.item_position === placement.item_position && (slot.area ?? null) === area);
    const zone = out[occupantIndex]?.zone ?? rackMates[0]!.zone;
    const koli = placement.koli ?? source.koli;
    const moved = { ...source, zone, side: placement.side, rack: placement.rack, shelving: placement.shelving, item_position: placement.item_position };
    const status = placement.koli == null ? source.status : koli > 0 ? 'Koli' as const : 'Keranjang' as const;
    out[index] = { ...moved, coordinate: coordinateLabel(moved), area, koli: status === 'Koli' ? koli : 0, keranjang: status === 'Keranjang' ? 1 : 0, status, manual: true, from: source.from ?? source.coordinate, originKey: slotOrigin(source) };
    if (occupantIndex !== -1) {
      const occupant = out[occupantIndex]!;
      const back = { ...occupant, zone: source.zone, side: source.side, rack: source.rack, shelving: source.shelving, item_position: source.item_position ?? null };
      out[occupantIndex] = { ...back, coordinate: coordinateLabel(back), area: source.shelving === 2 ? source.area ?? null : null, from: occupant.from ?? occupant.coordinate, originKey: slotOrigin(occupant) };
    }
  }
  return { slots: out, errors };
}

export const formatCm = (value: number) => `${value.toLocaleString('id-ID', { maximumFractionDigits: 1 })} cm`;
export const formatM2 = (value: number) => `${value.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;
export const orientationLabel = (o: Orientation) => `${formatCm(o.along).replace(' cm', '')} × ${formatCm(o.deep).replace(' cm', '')} × ${formatCm(o.high)} (panjang rak × dalam × tinggi)`;
