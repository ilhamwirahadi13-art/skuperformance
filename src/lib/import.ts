import type { WarehouseRow } from '@/lib/warehouse';

export const templateHeaders = ['sku', 'name', 'brand', 'zone', 'side', 'rack', 'shelving', 'qty'] as const;

const aliases: Record<string, (typeof templateHeaders)[number]> = {
  sku: 'sku', kode: 'sku', 'kode sku': 'sku', name: 'name', nama: 'name', 'nama produk': 'name', product: 'name',
  brand: 'brand', merek: 'brand', zone: 'zone', zona: 'zone', side: 'side', sisi: 'side', rack: 'rack', rak: 'rack',
  shelving: 'shelving', ambalan: 'shelving', shelf: 'shelving', qty: 'qty', quantity: 'qty', kuantitas: 'qty', jumlah: 'qty',
};

export function parseRecords(records: Record<string, unknown>[]): { rows: WarehouseRow[]; errors: string[] } {
  const rows: WarehouseRow[] = [];
  const errors: string[] = [];
  records.forEach((raw, index) => {
    const record: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) { const field = aliases[key.trim().toLowerCase()]; if (field) record[field] = value; }
    const text = (key: string) => String(record[key] ?? '').trim();
    const num = (key: string) => Number(String(record[key] ?? '').replace(/\./g, '').replace(',', '.'));
    if (!text('sku') && !text('name')) return;
    const row = { sku: text('sku'), name: text('name'), brand: text('brand') || '-', zone: text('zone').toUpperCase(), side: text('side').toUpperCase(), rack: num('rack'), shelving: num('shelving'), qty: num('qty') };
    const line = index + 2;
    if (!row.sku) errors.push(`Baris ${line}: SKU kosong`);
    else if (!row.zone || !row.side) errors.push(`Baris ${line}: zona/sisi kosong`);
    else if (![row.rack, row.shelving, row.qty].every(Number.isFinite) || row.qty < 0) errors.push(`Baris ${line}: rak, ambalan, atau qty bukan angka valid`);
    else rows.push({ ...row, name: row.name || row.sku });
  });
  return { rows, errors };
}
