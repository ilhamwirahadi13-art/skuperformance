/** Excel (.xlsx/.xls) export transaction_line → teks CSV, supaya perhitungan computeAll tetap sama persis dengan versi CSV. */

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

/** Lembar pertama file .ods dibaca bertahap (file order besar bisa berisi ratusan MB XML). */
export async function odsToCSV(buffer: ArrayBuffer): Promise<string> {
  const { streamOdsRows } = await import('./ods-stream');
  const lines: string[] = [];
  await streamOdsRows(buffer, cells => { lines.push(cells.map(quote).join(',')); });
  return lines.join('\n');
}

/** Lembar pertama file Excel menjadi teks CSV. */
export async function excelToCSV(buffer: ArrayBuffer, name = ''): Promise<string> {
  if (/\.ods$/i.test(name)) return odsToCSV(buffer);
  const XLSX = await import('xlsx');
  const book = XLSX.read(buffer, { cellDates: true });
  const sheet = book.Sheets[book.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('Lembar data tidak ditemukan di file Excel.');
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: false });
  return rowsToCSV(rows);
}

/** Baca file dari laptop (CSV atau Excel) menjadi teks CSV. */
export async function readComboFile(file: File): Promise<string> {
  return isExcelFile(file.name) ? excelToCSV(await file.arrayBuffer(), file.name) : file.text();
}

/** Olah file order di Web Worker (tanpa membekukan halaman); fallback langsung bila Worker tidak tersedia. */
export async function processComboFile(file: File, onProgress: (text: string) => void): Promise<import('./sku-combo').ComboDataset> {
  if (typeof Worker === 'undefined') {
    const { computeAll } = await import('./sku-combo');
    const text = await readComboFile(file);
    onProgress('Mengolah kombinasi SKU…');
    return computeAll(text, file.name);
  }
  const worker = new Worker(new URL('./sku-combo.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ type: string; text?: string; out?: import('./sku-combo').ComboDataset; message?: string }>) => {
        const msg = event.data;
        if (msg.type === 'progress' && msg.text) onProgress(msg.text);
        else if (msg.type === 'done' && msg.out) resolve(msg.out);
        else if (msg.type === 'error') reject(new Error(msg.message));
      };
      worker.onerror = event => reject(new Error(event.message || 'File gagal diolah.'));
      worker.postMessage({ file });
    });
  } finally { worker.terminate(); }
}
