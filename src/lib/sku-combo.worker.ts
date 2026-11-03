/// <reference lib="webworker" />
// Membaca file order (Excel/ODS/CSV) baris per baris dan menghitung kombinasi SKU di latar belakang agar halaman tidak macet untuk file besar.
import { computeComboFile } from './sku-combo-excel';

self.onmessage = async (event: MessageEvent<{ file: File; brands?: [string, string][] }>) => {
  const { file, brands } = event.data;
  try {
    const out = await computeComboFile(file, { brandBySku: new Map(brands ?? []) }, text => self.postMessage({ type: 'progress', text }));
    self.postMessage({ type: 'done', out });
  } catch (error) {
    const message = (error as Error)?.message || 'kesalahan tidak dikenal';
    self.postMessage({ type: 'error', message: /allocation|memory|Invalid string length|Invalid array length/i.test(message) ? 'Memori browser tidak cukup untuk file ini. Tutup tab lain lalu coba lagi.' : message });
  }
};
