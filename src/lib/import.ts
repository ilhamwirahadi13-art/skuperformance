import type { LocationType, WarehouseRow } from '@/lib/warehouse';

// Template hanya sampai koordinat, lalu langsung ke qty (zona/sisi/rak/ambalan
// dihilangkan dari template, tetapi tetap diterima saat upload file lama).
export const templateHeaders = ['sku', 'name', 'brand', 'coordinate', 'qty'] as const;
const parseFields = ['sku', 'name', 'brand', 'coordinate', 'zone', 'side', 'rack', 'shelving', 'item_position', 'qty'] as const;

const aliases: Record<string, (typeof parseFields)[number]> = {
  sku: 'sku', kode: 'sku', 'kode sku': 'sku', name: 'name', nama: 'name', 'nama produk': 'name', product: 'name',
  brand: 'brand', merek: 'brand', coordinate: 'coordinate', koordinat: 'coordinate', lokasi: 'coordinate', location: 'coordinate',
  zone: 'zone', zona: 'zone', side: 'side', sisi: 'side', rack: 'rack', rak: 'rack',
  shelving: 'shelving', ambalan: 'shelving', shelf: 'shelving', qty: 'qty', quantity: 'qty', kuantitas: 'qty', jumlah: 'qty',
  item_position: 'item_position', 'urutan item': 'item_position', 'posisi item': 'item_position',
};

/**
 * Format koordinat gudang, contoh: DCCR-1.3.1
 * D/S/Y/L = Display / Storage / Promotion Storage / Promotion Display
 * CC     = Zona (bisa 1 atau 2 huruf, mis. D atau CC)
 * R      = Sisi (R = kanan, L = kiri)
 * 1      = Urutan rak
 * 3      = Ambalan ke-
 * 1      = Urutan item pada ambalan
 */
const COORDINATE = /^([DSYL])([A-Za-z]{1,2})([RL])-(\d+)\.(\d+)(?:\.(\d+))?$/i;

export function parseCoordinate(value: string): { location_type: LocationType; zone: string; side: string; rack: number; shelving: number; item_position: number | null } | null {
  const match = COORDINATE.exec(value.trim());
  if (!match) return null;
  const [, prefix, zone, side, rack, shelving, position] = match;
  if (!prefix || !zone || !side || !rack || !shelving) return null;
  const location_type = prefix.toUpperCase() === 'Y' ? 'Y' : prefix.toUpperCase() === 'S' ? 'S' : prefix.toUpperCase() === 'L' ? 'L' : 'D';
  const values = [Number(rack), Number(shelving), ...(position ? [Number(position)] : [])];
  if (!values.every(value => Number.isSafeInteger(value) && value > 0)) return null;
  return { location_type, zone: zone.toUpperCase(), side: side.toUpperCase(), rack: Number(rack), shelving: Number(shelving), item_position: position ? Number(position) : null };
}

export function parseRecords(records: Record<string, unknown>[]): { rows: WarehouseRow[]; errors: string[] } {
  const rows: WarehouseRow[] = [];
  const errors: string[] = [];
  records.forEach((raw, index) => {
    const record: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) { const field = aliases[key.trim().toLowerCase()]; if (field) record[field] = value; }
    const text = (key: string) => String(record[key] ?? '').trim();
    const num = (key: string) => Number(String(record[key] ?? '').replace(/\./g, '').replace(',', '.'));
    if (!text('sku') && !text('name')) return;
    const line = index + 2;
    let zone = text('zone').toUpperCase();
    let side = text('side').toUpperCase();
    let rack = num('rack');
    let shelving = num('shelving');
    let item_position = text('item_position') ? num('item_position') : null;
    const coordinate = text('coordinate');
    let location_type: LocationType = 'D';
    if (coordinate) {
      const parsed = parseCoordinate(coordinate);
      if (!parsed) { errors.push(`Baris ${line}: koordinat "${coordinate}" tidak valid (contoh: DCCR-1.3.1)`); return; }
      zone = parsed.zone; side = parsed.side; rack = parsed.rack; shelving = parsed.shelving;
      location_type = parsed.location_type;
      item_position = parsed.item_position;
    }
    const row = { sku: text('sku'), name: text('name'), brand: text('brand') || '-', location_type, zone, side, rack, shelving, item_position, qty: num('qty') };
    if (!row.sku) errors.push(`Baris ${line}: SKU kosong`);
    else if (!row.zone || !row.side) errors.push(`Baris ${line}: zona/sisi kosong`);
    else if (![row.rack, row.shelving, row.qty].every(Number.isFinite) || row.qty < 0) errors.push(`Baris ${line}: rak, ambalan, atau qty bukan angka valid`);
    else if (row.item_position !== null && (!Number.isSafeInteger(row.item_position) || row.item_position < 1)) errors.push(`Baris ${line}: urutan item harus bilangan bulat positif`);
    else rows.push({ ...row, name: row.name || row.sku });
  });
  return { rows, errors };
}
