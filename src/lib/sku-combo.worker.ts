/// <reference lib="webworker" />
// Membaca file order (Excel/ODS/CSV) dan menjalankan computeAll di latar belakang agar halaman tidak macet untuk file besar.
import { computeAll } from './sku-combo';
import { excelToCSV, isExcelFile } from './sku-combo-excel';

self.onmessage = async (event: MessageEvent<{ file: File }>) => {
  const { file } = event.data;
  try {
    const text = isExcelFile(file.name) ? await excelToCSV(await file.arrayBuffer(), file.name) : await file.text();
    self.postMessage({ type: 'progress', text: 'Mengolah kombinasi SKU…' });
    self.postMessage({ type: 'done', out: computeAll(text, file.name) });
  } catch (error) {
    self.postMessage({ type: 'error', message: (error as Error)?.message || 'kesalahan tidak dikenal' });
  }
};
