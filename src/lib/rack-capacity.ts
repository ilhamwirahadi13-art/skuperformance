import { coordinateLabel, locationKey, zoneAisle, type WarehouseRow } from '@/lib/warehouse';
import { koliAisleKey, physicalShelfKey, type KoliSlot } from '@/lib/koli-plan';
import type { KoliSize } from '@/lib/koli-sizes';

/** Master Rack Configuration — dimensi dasar rak picking (cm). */
export const RACK_LENGTH_CM = 190;
export const RACK_DEPTH_CM = 60;
/** Luas alas dalam m² (cm × cm ÷ 10.000). */
export const areaM2 = (lengthCm: number, depthCm: number) => lengthCm * depthCm / 10_000;
export const RACK_AREA_M2 = areaM2(RACK_LENGTH_CM, RACK_DEPTH_CM);

export const RACK_TYPES = ['Non-Conveyor', 'Conveyor'] as const;
export type RackType = (typeof RACK_TYPES)[number];

export type RackConfig = {
  /** Jarak bersih (tinggi maksimum barang, cm) per nomor ambalan untuk tiap tipe rak. */
  clearance: Record<RackType, Record<string, number | null>>;
  /** Kedalaman bagian depan Conveyor Ambalan 2 (cm); bagian belakang = 60 − depan. */
  conveyorFrontDepthCm: number | null;
  /** true: koli boleh dibalik (tinggi berubah); false: hanya diputar mendatar. */
  allowTipping: boolean;
  /** Rak bertipe Conveyor (lainnya Non-Conveyor), kunci dari `rackId`. */
  conveyorRacks: string[];
};

export const DEFAULT_RACK_CONFIG: RackConfig = { clearance: { 'Non-Conveyor': {}, Conveyor: {} }, conveyorFrontDepthCm: null, allowTipping: false, conveyorRacks: [] };

const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };

export function normalizeRackConfig(raw: unknown): RackConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<RackConfig>;
  const clearance = { 'Non-Conveyor': {}, Conveyor: {} } as RackConfig['clearance'];
  for (const type of RACK_TYPES) {
    for (const [shelf, value] of Object.entries(input.clearance?.[type] ?? {})) { const cm = positive(value); if (cm) clearance[type][shelf] = cm; }
  }
  const front = positive(input.conveyorFrontDepthCm);
  return {
    clearance,
    conveyorFrontDepthCm: front && front < RACK_DEPTH_CM ? front : null,
    allowTipping: input.allowTipping === true,
    conveyorRacks: Array.isArray(input.conveyorRacks) ? [...new Set(input.conveyorRacks.filter((key): key is string => typeof key === 'string'))].sort() : [],
  };
}

/** One physical rack: location type, aisle (zone leading letter), side and rack number. */
export const rackId = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack'>) => [row.location_type ?? 'D', zoneAisle(row.zone), row.side, row.rack].join('|');
export const rackTypeOf = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack'>, config: RackConfig): RackType => config.conveyorRacks.includes(rackId(row)) ? 'Conveyor' : 'Non-Conveyor';
export const clearanceOf = (type: RackType, shelving: number, config: RackConfig) => config.clearance[type][String(shelving)] ?? null;

/** Orientasi koli: `along` = sepanjang rak, `deep` = ke dalam rak, `high` = tinggi. */
export type Orientation = { along: number; deep: number; high: number };

export function orientations(size: Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>, allowTipping: boolean): Orientation[] {
  const { length_cm: p, width_cm: l, height_cm: t } = size;
  const list: [number, number, number][] = allowTipping ? [[p, l, t], [l, p, t], [p, t, l], [t, p, l], [l, t, p], [t, l, p]] : [[p, l, t], [l, p, t]];
  const seen = new Set<string>();
  return list.filter(o => { const key = o.join('x'); if (seen.has(key)) return false; seen.add(key); return true; }).map(([along, deep, high]) => ({ along, deep, high }));
}

const fits = (space: number, item: number) => Math.floor(space / item + 1e-9);

export type Placement = { orientation: Orientation; perLane: number; lanes: number; widthCm: number; capacityKoli: number };

/**
 * Lajur koli: satu lajur = tumpukan (jarak bersih ÷ tinggi) × baris ke dalam (kedalaman ÷ dalam).
 * Dipilih orientasi yang memakai panjang rak paling sedikit untuk `need` koli.
 * `capacityKoli` = koli maksimum bila SKU memakai seluruh panjang dengan orientasi itu. null = tidak ada orientasi yang muat.
 */
export function placeKoli(need: number, size: Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>, space: { lengthCm: number; depthCm: number; heightCm: number }, allowTipping: boolean): Placement | null {
  let best: Placement | null = null;
  for (const orientation of orientations(size, allowTipping)) {
    const perLane = fits(space.depthCm, orientation.deep) * fits(space.heightCm, orientation.high);
    const maxLanes = fits(space.lengthCm, orientation.along);
    if (!perLane || !maxLanes) continue;
    const lanes = Math.ceil(Math.max(0, need) / perLane);
    const candidate = { orientation, perLane, lanes, widthCm: lanes * orientation.along, capacityKoli: maxLanes * perLane };
    if (!best || candidate.widthCm < best.widthCm || (candidate.widthCm === best.widthCm && candidate.capacityKoli > best.capacityKoli)) best = candidate;
  }
  return best;
}

export type SlotCapacityStatus = 'Layak' | 'Melebihi kapasitas' | 'Tidak muat' | 'Ukuran koli belum diisi' | 'Jarak bersih belum diisi' | 'Tidak dihitung';
export type SlotCapacity = {
  status: SlotCapacityStatus; rackType: RackType; clearanceCm: number | null;
  /** Panjang rak yang dipakai SKU (cm) dan luas alas terpakai (m²). */
  widthCm: number; areaM2: number;
  /** Koli maksimum bila SKU memakai seluruh ambalan; null bila tidak bisa dihitung. */
  capacityKoli: number | null;
  orientation: Orientation | null;
  /** Conveyor Ambalan 2: koli di depan (maks 1) dan di belakang. */
  front?: { koli: number; depthCm: number }; back?: { koli: number; depthCm: number };
  note?: string;
};

/** Kapasitas satu slot koli: tidak pernah mengasumsikan kapasitas bila ukuran koli atau jarak bersih belum diisi. */
export function slotCapacity(slot: KoliSlot, size: KoliSize | undefined, config: RackConfig): SlotCapacity {
  const rackType = rackTypeOf(slot, config);
  const clearanceCm = clearanceOf(rackType, slot.shelving, config);
  const base = { rackType, clearanceCm, widthCm: 0, areaM2: 0, capacityKoli: null, orientation: null };
  if (slot.status !== 'Koli') return { ...base, status: 'Tidak dihitung', note: slot.status === 'Keranjang' ? 'Keranjang tidak dihitung (ukuran keranjang belum ada)' : slot.status };
  if (!clearanceCm) return { ...base, status: 'Jarak bersih belum diisi', note: `Jarak bersih ${rackType} Ambalan ${slot.shelving} belum diisi` };
  if (!size) return { ...base, status: 'Ukuran koli belum diisi', note: 'Isi P × L × T di tab Ukuran Koli' };
  const result = (placement: { widthCm: number; capacityKoli: number; orientation: Orientation | null }, extra: Partial<SlotCapacity> = {}): SlotCapacity => ({
    ...base, ...placement, ...extra, areaM2: areaM2(placement.widthCm, RACK_DEPTH_CM),
    status: placement.widthCm > RACK_LENGTH_CM || placement.capacityKoli < slot.koli ? 'Melebihi kapasitas' : 'Layak',
  });

  if (rackType === 'Conveyor' && slot.shelving === 2) {
    const frontDepth = config.conveyorFrontDepthCm;
    if (!frontDepth) return { ...base, status: 'Jarak bersih belum diisi', note: 'Kedalaman depan Conveyor Ambalan 2 belum diisi' };
    const backDepth = RACK_DEPTH_CM - frontDepth;
    const front = placeKoli(1, size, { lengthCm: RACK_LENGTH_CM, depthCm: frontDepth, heightCm: clearanceCm }, config.allowTipping);
    const frontKoli = front ? Math.min(1, slot.koli) : 0;
    const backNeed = slot.koli - frontKoli;
    const back = placeKoli(backNeed, size, { lengthCm: RACK_LENGTH_CM, depthCm: backDepth, heightCm: clearanceCm }, config.allowTipping);
    if (!front && !back) return { ...base, status: 'Tidak muat', note: 'Koli lebih besar dari ruang depan dan belakang' };
    const capacityKoli = (front ? 1 : 0) + (back?.capacityKoli ?? 0);
    const widthCm = Math.max(front && frontKoli ? front.orientation.along : 0, back?.widthCm ?? 0);
    return result({ widthCm, capacityKoli, orientation: back?.orientation ?? front!.orientation }, { front: { koli: frontKoli, depthCm: frontDepth }, back: { koli: backNeed, depthCm: backDepth } });
  }

  const placement = placeKoli(slot.koli, size, { lengthCm: RACK_LENGTH_CM, depthCm: RACK_DEPTH_CM, heightCm: clearanceCm }, config.allowTipping);
  if (!placement) return { ...base, status: 'Tidak muat', note: `Koli tidak muat di ruang ${RACK_LENGTH_CM} × ${RACK_DEPTH_CM} × ${clearanceCm} cm` };
  return result(placement);
}

export type ShelfCapacityStatus = 'Layak' | 'Tidak layak' | 'Belum lengkap' | 'Tidak dihitung';
export type ShelfCapacity = {
  key: string; rackType: RackType; clearanceCm: number | null;
  lengthCm: number; usedCm: number; remainingCm: number; areaM2: number; usedAreaM2: number; remainingAreaM2: number;
  status: ShelfCapacityStatus; pending: number; overflowSkus: string[];
};

/** Ruang terpakai per ambalan: jumlah panjang yang dipakai tiap SKU koli dibanding panjang rak 190 cm. */
export function shelfCapacity(key: string, slots: KoliSlot[], capacities: Map<KoliSlot, SlotCapacity>, config: RackConfig): ShelfCapacity {
  const sample = slots[0];
  const rackType = sample ? rackTypeOf(sample, config) : 'Non-Conveyor';
  const list = slots.map(slot => capacities.get(slot)).filter((c): c is SlotCapacity => !!c);
  const counted = list.filter(c => c.status === 'Layak' || c.status === 'Melebihi kapasitas');
  const usedCm = counted.reduce((sum, c) => sum + c.widthCm, 0);
  const pending = list.filter(c => c.status === 'Ukuran koli belum diisi' || c.status === 'Jarak bersih belum diisi').length;
  const overflowSkus = slots.filter(slot => { const c = capacities.get(slot); return c?.status === 'Melebihi kapasitas' || c?.status === 'Tidak muat'; }).map(slot => slot.sku);
  const anyKoli = list.some(c => c.status !== 'Tidak dihitung');
  const status: ShelfCapacityStatus = !anyKoli ? 'Tidak dihitung' : overflowSkus.length || usedCm > RACK_LENGTH_CM ? 'Tidak layak' : pending ? 'Belum lengkap' : 'Layak';
  const remainingCm = Math.max(0, RACK_LENGTH_CM - usedCm);
  return {
    key, rackType, clearanceCm: sample ? clearanceOf(rackType, sample.shelving, config) : null,
    lengthCm: RACK_LENGTH_CM, usedCm, remainingCm, areaM2: RACK_AREA_M2, usedAreaM2: areaM2(usedCm, RACK_DEPTH_CM), remainingAreaM2: areaM2(remainingCm, RACK_DEPTH_CM),
    status, pending, overflowSkus,
  };
}

/** Kapasitas semua slot dan ambalan sekaligus (per ambalan fisik). */
export function capacityReport(slots: KoliSlot[], sizes: KoliSize[], config: RackConfig) {
  const bySku = new Map(sizes.map(size => [size.sku, size]));
  const slotCaps = new Map<KoliSlot, SlotCapacity>();
  const shelves = new Map<string, KoliSlot[]>();
  for (const slot of slots) {
    slotCaps.set(slot, slotCapacity(slot, bySku.get(slot.sku), config));
    shelves.set(physicalShelfKey(slot), [...(shelves.get(physicalShelfKey(slot)) ?? []), slot]);
  }
  const shelfCaps = new Map<string, ShelfCapacity>();
  for (const [key, list] of shelves) shelfCaps.set(key, shelfCapacity(key, list, slotCaps, config));
  return { slotCaps, shelfCaps };
}

/** Penempatan manual (simulasi): SKU dari slot asal dipindah ke urutan tujuan di lorong yang sama; jumlah koli bisa diubah. */
export type ManualPlacement = { originKey: string; side: string; rack: number; shelving: number; item_position: number; koli: number | null };

const slotOrigin = (slot: KoliSlot) => slot.originKey ?? locationKey(slot);

export function applyManualPlacements(slots: KoliSlot[], placements: ManualPlacement[]): { slots: KoliSlot[]; errors: string[] } {
  let out = [...slots];
  const errors: string[] = [];
  for (const placement of placements) {
    const index = out.findIndex(slot => slotOrigin(slot) === placement.originKey);
    if (index === -1) { errors.push('SKU penempatan manual tidak ditemukan lagi di layout'); continue; }
    const source = out[index]!;
    const aisle = koliAisleKey(source);
    const rackMates = out.filter(slot => koliAisleKey(slot) === aisle && slot.side === placement.side && slot.rack === placement.rack);
    if (!rackMates.length) { errors.push(`${source.sku}: rak ${placement.side}-${placement.rack} tidak ada di lorong ini`); continue; }
    const occupantIndex = out.findIndex(slot => slot !== source && koliAisleKey(slot) === aisle && slot.side === placement.side && slot.rack === placement.rack && slot.shelving === placement.shelving && slot.item_position === placement.item_position);
    const zone = out[occupantIndex]?.zone ?? rackMates[0]!.zone;
    const koli = placement.koli ?? source.koli;
    const moved = { ...source, zone, side: placement.side, rack: placement.rack, shelving: placement.shelving, item_position: placement.item_position };
    const status = placement.koli == null ? source.status : koli > 0 ? 'Koli' as const : 'Keranjang' as const;
    out[index] = { ...moved, coordinate: coordinateLabel(moved), koli: status === 'Koli' ? koli : 0, keranjang: status === 'Keranjang' ? 1 : source.keranjang && status === source.status ? source.keranjang : 0, status, manual: true, from: source.from ?? source.coordinate, originKey: slotOrigin(source) };
    if (occupantIndex !== -1) {
      const occupant = out[occupantIndex]!;
      const back = { ...occupant, zone: source.zone, side: source.side, rack: source.rack, shelving: source.shelving, item_position: source.item_position ?? null };
      out[occupantIndex] = { ...back, coordinate: coordinateLabel(back), from: occupant.from ?? occupant.coordinate, originKey: slotOrigin(occupant) };
    }
  }
  out = out.map(slot => slot);
  return { slots: out, errors };
}

export const formatCm = (value: number) => `${value.toLocaleString('id-ID', { maximumFractionDigits: 1 })} cm`;
export const formatM2 = (value: number) => `${value.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;
export const orientationLabel = (o: Orientation) => `${formatCm(o.along).replace(' cm', '')} × ${formatCm(o.deep).replace(' cm', '')} × ${formatCm(o.high)} (panjang rak × dalam × tinggi)`;
