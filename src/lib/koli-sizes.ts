export type KoliSize = { sku: string; name: string; brand: string; length_cm: number; width_cm: number; height_cm: number };
export type SizeClass = 'Besar' | 'Sedang' | 'Kecil';

/** Ukuran koli default (cm) untuk SKU yang belum punya P × L × T di tab Ukuran Koli. */
export const DEFAULT_KOLI_SIZE = { length_cm: 26, width_cm: 18, height_cm: 16 } as const;
export const defaultKoliSize = (sku: string): KoliSize => ({ sku, name: sku, brand: '-', ...DEFAULT_KOLI_SIZE });

export const sizeTemplateHeaders = ['sku', 'name', 'brand', 'panjang_cm', 'lebar_cm', 'tinggi_cm'] as const;

type Field = 'sku' | 'name' | 'brand' | 'length_cm' | 'width_cm' | 'height_cm';
const aliases: Record<string, Field> = {
  sku: 'sku', barcode: 'sku', kode: 'sku', 'kode sku': 'sku',
  name: 'name', nama: 'name', 'nama produk': 'name', product: 'name',
  brand: 'brand', merek: 'brand',
  panjang_cm: 'length_cm', panjang: 'length_cm', 'panjang (cm)': 'length_cm', p: 'length_cm', length_cm: 'length_cm', length: 'length_cm',
  lebar_cm: 'width_cm', lebar: 'width_cm', 'lebar (cm)': 'width_cm', l: 'width_cm', width_cm: 'width_cm', width: 'width_cm',
  tinggi_cm: 'height_cm', tinggi: 'height_cm', 'tinggi (cm)': 'height_cm', t: 'height_cm', height_cm: 'height_cm', height: 'height_cm',
};

/** Volume of one koli in liters (cm³ ÷ 1000). */
export const koliVolume = (size: Pick<KoliSize, 'length_cm' | 'width_cm' | 'height_cm'>) => size.length_cm * size.width_cm * size.height_cm / 1000;

const toNumber = (value: string) => Number(value.replace(/\s/g, '').replace(',', '.'));

/** Parse uploaded rows. Panjang, lebar and tinggi must be numbers above 0 (cm); within one file the last row of a SKU wins. */
export function parseSizeRecords(records: Record<string, unknown>[]): { rows: KoliSize[]; errors: string[] } {
  const bySku = new Map<string, KoliSize>();
  const errors: string[] = [];
  records.forEach((raw, index) => {
    const record: Partial<Record<Field, unknown>> = {};
    for (const [key, value] of Object.entries(raw)) { const field = aliases[key.trim().toLowerCase()]; if (field) record[field] = value; }
    const text = (key: Field) => String(record[key] ?? '').trim();
    if (!text('sku') && !text('name') && !text('length_cm') && !text('width_cm') && !text('height_cm')) return;
    const line = index + 2;
    const [length, width, height] = (['length_cm', 'width_cm', 'height_cm'] as const).map(key => toNumber(text(key)));
    if (!text('sku')) errors.push(`Baris ${line}: SKU kosong`);
    else if (![length, width, height].every(value => Number.isFinite(value) && value! > 0)) errors.push(`Baris ${line}: panjang, lebar dan tinggi harus angka lebih dari 0 (cm)`);
    else bySku.set(text('sku'), { sku: text('sku'), name: text('name') || text('sku'), brand: text('brand') || '-', length_cm: length!, width_cm: width!, height_cm: height! });
  });
  return { rows: [...bySku.values()], errors };
}

/** Upload result: uploaded SKUs replace their old size, every other SKU stays unchanged. */
export function mergeSizes(existing: KoliSize[], incoming: KoliSize[]) {
  const map = new Map(existing.map(row => [row.sku, row]));
  let added = 0, updated = 0;
  for (const row of incoming) { if (map.has(row.sku)) updated++; else added++; map.set(row.sku, row); }
  return { rows: [...map.values()].sort((a, b) => a.sku.localeCompare(b.sku)), added, updated };
}

/** Besar / Sedang / Kecil by volume: largest third of the recorded SKUs is Besar, smallest third Kecil. */
export function sizeClasses(sizes: KoliSize[]): Map<string, SizeClass> {
  const sorted = [...sizes].sort((a, b) => koliVolume(b) - koliVolume(a) || a.sku.localeCompare(b.sku));
  const third = sorted.length / 3;
  return new Map(sorted.map((size, index) => [size.sku, index < third ? 'Besar' : index < third * 2 ? 'Sedang' : 'Kecil'] as const));
}
