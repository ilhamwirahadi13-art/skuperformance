/** Database kombinasi SKU (bundle → BOM). Browser-safe, tanpa I/O. */
export type BundleRow = { bundle_barcode: string; bom_barcode: string; sku_name: string };

export const bundleTemplateHeaders = ['Barcode Bundle', 'Barcode BOM', 'Nama SKU'] as const;

const aliases: Record<string, keyof BundleRow> = {
  'barcode bundle': 'bundle_barcode', bundle_barcode: 'bundle_barcode', 'bundle barcode': 'bundle_barcode', bundle: 'bundle_barcode', 'sku bundle': 'bundle_barcode', 'kode bundle': 'bundle_barcode',
  'barcode bom': 'bom_barcode', bom_barcode: 'bom_barcode', 'bom barcode': 'bom_barcode', bom: 'bom_barcode', 'sku bom': 'bom_barcode', 'kode bom': 'bom_barcode',
  'nama sku': 'sku_name', sku_name: 'sku_name', nama: 'sku_name', 'nama produk': 'sku_name', name: 'sku_name',
};

const cell = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? (Number.isInteger(value) ? value.toFixed(0) : String(value)) : String(value ?? '')).trim();

/** Satu baris = satu barcode BOM di dalam bundle. Dalam satu file, baris bundle+BOM yang sama memakai baris terakhir. */
export function parseBundleRecords(records: Record<string, unknown>[]): { rows: BundleRow[]; errors: string[] } {
  const byKey = new Map<string, BundleRow>();
  const errors: string[] = [];
  records.forEach((raw, index) => {
    const record: Partial<Record<keyof BundleRow, string>> = {};
    for (const [key, value] of Object.entries(raw)) { const field = aliases[key.trim().toLowerCase().replace(/\s+/g, ' ')]; if (field) record[field] = cell(value); }
    const bundle = record.bundle_barcode ?? '', bom = record.bom_barcode ?? '', name = record.sku_name ?? '';
    if (!bundle && !bom && !name) return;
    const line = index + 2;
    if (!bundle) errors.push(`Baris ${line}: Barcode Bundle kosong`);
    else if (!bom) errors.push(`Baris ${line}: Barcode BOM kosong`);
    else byKey.set(bundle + '|' + bom, { bundle_barcode: bundle, bom_barcode: bom, sku_name: name });
  });
  return { rows: [...byKey.values()], errors };
}

const order = (a: BundleRow, b: BundleRow) => a.bundle_barcode.localeCompare(b.bundle_barcode) || a.bom_barcode.localeCompare(b.bom_barcode);

/** Upload: isi BOM setiap bundle yang diupload diganti seluruhnya; bundle lain tetap. */
export function mergeBundles(existing: BundleRow[], incoming: BundleRow[]) {
  const touched = new Set(incoming.map(row => row.bundle_barcode));
  const before = new Set(existing.map(row => row.bundle_barcode));
  const rows = [...existing.filter(row => !touched.has(row.bundle_barcode)), ...incoming].sort(order);
  let added = 0, updated = 0;
  touched.forEach(bundle => { if (before.has(bundle)) updated++; else added++; });
  return { rows, added, updated };
}
