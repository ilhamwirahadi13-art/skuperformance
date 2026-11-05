/** File order dari laptop (CSV/XLSX/XLSM/XLS/ODS) → baris → kombinasi SKU. Semua format dibaca bertahap bila bisa. */
import type { ComboDataset, ComboOptions } from './sku-combo';

const pad = (n: number) => String(n).padStart(2, '0');

/** Nilai sel apa adanya; tanggal Excel menjadi yyyy-mm-dd hh:mm:ss agar ORDER_TIMESTAMP tetap terbaca. */
export function cellText(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
  }
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value);
  return String(value);
}

const quote = (text: string) => (/[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text);

export function rowsToCSV(rows: unknown[][]): string {
  return rows.map(row => row.map(cell => quote(cellText(cell))).join(',')).join('\n');
}

export const isExcelFile = (name: string) => /\.(xlsx|xlsm|xls|ods)$/i.test(name);
const isOoxml = (name: string) => /\.(xlsx|xlsm)$/i.test(name);

/** Lembar pertama file Excel lama (.xls) atau cadangan bila pembaca bertahap gagal, lewat SheetJS. */
async function sheetJsRows(buffer: ArrayBuffer, onRow: (cells: string[]) => void) {
  const XLSX = await import('xlsx');
  const book = XLSX.read(buffer, { cellDates: true, dense: true });
  const sheet = book.Sheets[book.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('Lembar data tidak ditemukan di file Excel.');
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: false });
  for (const row of rows) onRow(row.map(cellText));
}

/** Lembar pertama file Excel/ODS, baris per baris. .xlsx/.xlsm/.ods dibaca bertahap sehingga ukuran file tidak dibatasi memori teks. */
export async function excelRows(buffer: ArrayBuffer, name: string, onRow: (cells: string[]) => void) {
  if (/\.ods$/i.test(name)) {
    const { streamOdsRows } = await import('./ods-stream');
    return streamOdsRows(buffer, onRow);
  }
  if (isOoxml(name)) {
    const { streamXlsxRows } = await import('./xlsx-stream');
    let rows = 0;
    try { return await streamXlsxRows(buffer, cells => { rows++; onRow(cells); }); }
    catch (error) { if (rows) throw error; /* bukan OOXML biasa: coba SheetJS */ }
  }
  return sheetJsRows(buffer, onRow);
}

/** CSV dibaca per potongan; potongan hanya dipotong di akhir baris yang berada di luar tanda kutip. */
export async function csvRows(chunks: AsyncIterable<string> | Iterable<string>, onRow: (cells: string[]) => void) {
  const { parseCSV, detectDelimiter } = await import('./sku-combo');
  let pending = '', delim: ',' | ';' | null = null, first = true;
  const flush = (text: string) => {
    if (!text) return;
    if (first) { if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); first = false; }
    delim ??= detectDelimiter(text);
    for (const row of parseCSV(text, delim)) onRow(row);
  };
  for await (const chunk of chunks) {
    pending += chunk;
    let cut = pending.lastIndexOf('\n');
    if (cut < 0) continue;
    let quotes = 0;
    for (let i = 0; i < cut; i++) if (pending.charCodeAt(i) === 34) quotes++;
    while (cut >= 0 && quotes % 2) {
      const prev = pending.lastIndexOf('\n', cut - 1);
      for (let i = prev + 1; i < cut; i++) if (pending.charCodeAt(i) === 34) quotes--;
      cut = prev;
    }
    if (cut < 0) continue;
    if (delim === null) delim = detectDelimiter(pending.charCodeAt(0) === 0xfeff ? pending.slice(1) : pending);
    flush(pending.slice(0, cut + 1));
    pending = pending.slice(cut + 1);
  }
  flush(pending);
}

async function* fileText(file: Blob): AsyncGenerator<string> {
  if (typeof file.stream !== 'function') { yield await file.text(); return; }
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    yield decoder.decode(value, { stream: true });
  }
  const rest = decoder.decode();
  if (rest) yield rest;
}

/** Olah satu file order menjadi dataset kombinasi SKU; onProgress melaporkan jumlah baris yang sudah dibaca. */
export async function computeComboFile(file: File, options: ComboOptions, onProgress: (text: string) => void): Promise<ComboDataset> {
  const { createComboCollector } = await import('./sku-combo');
  const collector = createComboCollector(options);
  const onRow = (cells: string[]) => {
    collector.push(cells);
    if (collector.rows && collector.rows % 100000 === 0) onProgress('Membaca ' + collector.rows.toLocaleString('id-ID') + ' baris…');
  };
  if (isExcelFile(file.name)) await excelRows(await file.arrayBuffer(), file.name, onRow);
  else await csvRows(fileText(file), onRow);
  onProgress('Mengolah kombinasi SKU dari ' + collector.rows.toLocaleString('id-ID') + ' baris…');
  return collector.finish(file.name);
}

/** Lembar pertama file Excel menjadi teks CSV (dipakai tes dan file kecil). */
export async function excelToCSV(buffer: ArrayBuffer, name = ''): Promise<string> {
  const lines: string[] = [];
  await excelRows(buffer, name || 'file.xlsx', cells => { lines.push(cells.map(quote).join(',')); });
  return lines.join('\n');
}
export const odsToCSV = (buffer: ArrayBuffer) => excelToCSV(buffer, 'file.ods');

/** Olah file order di Web Worker (tanpa membekukan halaman); fallback langsung bila Worker tidak tersedia. */
export async function processComboFile(file: File, options: ComboOptions, onProgress: (text: string) => void): Promise<ComboDataset> {
  if (typeof Worker === 'undefined' || import.meta.env['VITE_STANDALONE']) return computeComboFile(file, options, onProgress);
  const worker = new Worker(new URL('./sku-combo.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ type: string; text?: string; out?: ComboDataset; message?: string }>) => {
        const msg = event.data;
        if (msg.type === 'progress' && msg.text) onProgress(msg.text);
        else if (msg.type === 'done' && msg.out) resolve(msg.out);
        else if (msg.type === 'error') reject(new Error(msg.message));
      };
      worker.onerror = event => reject(new Error(event.message || 'File gagal diolah. Memori browser mungkin tidak cukup; tutup tab lain lalu coba lagi.'));
      worker.postMessage({ file, brands: [...(options.brandBySku ?? new Map()).entries()] });
    });
  } finally { worker.terminate(); }
}
