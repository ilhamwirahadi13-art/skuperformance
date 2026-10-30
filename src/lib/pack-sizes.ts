export type PackSize = { sku: string; name: string; brand: string; pcs_per_koli: number };

export const packTemplateHeaders = ['sku', 'name', 'brand', 'pcs_per_koli'] as const;

const aliases: Record<string, keyof PackSize> = {
  sku: 'sku', barcode: 'sku', kode: 'sku', 'kode sku': 'sku',
  name: 'name', nama: 'name', 'nama produk': 'name', product: 'name',
  brand: 'brand', merek: 'brand',
  pcs_per_koli: 'pcs_per_koli', 'pcs per koli': 'pcs_per_koli', 'pcs/koli': 'pcs_per_koli', isi: 'pcs_per_koli', 'isi koli': 'pcs_per_koli', 'isi per koli': 'pcs_per_koli', pcs: 'pcs_per_koli',
};

/** Parse uploaded sheet rows. Pcs per koli must be a whole number above 0; within one file the last row of a SKU wins. */
export function parsePackRecords(records: Record<string, unknown>[]): { rows: PackSize[]; errors: string[] } {
  const bySku = new Map<string, PackSize>();
  const errors: string[] = [];
  records.forEach((raw, index) => {
    const record: Partial<Record<keyof PackSize, unknown>> = {};
    for (const [key, value] of Object.entries(raw)) { const field = aliases[key.trim().toLowerCase()]; if (field) record[field] = value; }
    const text = (key: keyof PackSize) => String(record[key] ?? '').trim();
    if (!text('sku') && !text('name') && !text('pcs_per_koli')) return;
    const line = index + 2;
    const pcs = Number(text('pcs_per_koli').replace(/\./g, '').replace(',', '.'));
    if (!text('sku')) errors.push(`Baris ${line}: SKU kosong`);
    else if (!Number.isSafeInteger(pcs) || pcs < 1) errors.push(`Baris ${line}: pcs per koli harus bilangan bulat lebih dari 0`);
    else bySku.set(text('sku'), { sku: text('sku'), name: text('name') || text('sku'), brand: text('brand') || '-', pcs_per_koli: pcs });
  });
  return { rows: [...bySku.values()], errors };
}

/** Upload result: uploaded SKUs replace their old pcs per koli, every other SKU stays unchanged. */
export function mergePackSizes(existing: PackSize[], incoming: PackSize[]) {
  const map = new Map(existing.map(row => [row.sku, row]));
  let added = 0, updated = 0;
  for (const row of incoming) { if (map.has(row.sku)) updated++; else added++; map.set(row.sku, row); }
  return { rows: [...map.values()].sort((a, b) => a.sku.localeCompare(b.sku)), added, updated };
}

/** Whole koli and leftover pieces for a stock quantity. */
export function toKoli(qty: number, pcsPerKoli: number) {
  if (!(pcsPerKoli > 0)) return { koli: 0, sisa: qty };
  return { koli: Math.floor(qty / pcsPerKoli), sisa: qty % pcsPerKoli };
}
