import { Unzip, UnzipInflate, unzipSync, strFromU8 } from 'fflate';

/**
 * Pembaca .xlsx/.xlsm bertahap: lembar pertama dan shared strings dibuka sepotong-sepotong langsung dari zip,
 * sehingga export order sampai batas baris Excel (±1 juta baris) tidak perlu dimuat utuh seperti SheetJS.
 */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s
  .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITY[e] ?? m)
  .replace(/_x([0-9A-F]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
const attr = (attrs: string, name: string) => { const m = new RegExp('\\b' + name + '="([^"]*)"').exec(attrs); return m ? decode(m[1]!) : null; };

/** Gabungan semua <t> dalam satu <si>/<is> (rich text), tanpa teks fonetik <rPh>. */
export function richText(xml: string) {
  const body = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out += m[1] ?? '';
  return decode(out);
}

/** Kolom "AB12" → indeks 0-based. */
function colIndex(ref: string) {
  let n = 0;
  for (const ch of ref) { const c = ch.charCodeAt(0); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); }
  return n - 1;
}

/** Angka ditulis apa adanya; bilangan bulat dalam notasi ilmiah (barcode) dikembalikan ke digit penuh. */
function numberText(v: string) {
  if (!/e/i.test(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) && Number.isInteger(n) ? n.toFixed(0) : v;
}

/** Sel-sel satu <row>; posisi kolom mengikuti atribut r agar sel kosong yang dilewati tetap kosong. */
export function parseXlsxRow(rowXml: string, shared: string[]): string[] {
  const cells: string[] = [];
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rowXml))) {
    const attrs = m[1] ?? '', inner = m[2] ?? '';
    const ref = attr(attrs, 'r');
    const at = ref ? colIndex(ref) : cells.length;
    const type = attr(attrs, 't');
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    let value = '';
    if (type === 's') value = v !== undefined ? shared[Number(v)] ?? '' : '';
    else if (type === 'inlineStr') value = richText(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
    else if (v !== undefined) value = type === 'str' || type === 'e' || type === 'b' ? decode(v) : numberText(v);
    while (cells.length < at) cells.push('');
    cells[at] = value;
  }
  while (cells.length && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

/** Isi satu file dalam zip dibaca bertahap; onText menerima teks yang sudah aman dipotong di elemen penutup `closeTag`. */
function streamEntry(bytes: Uint8Array, name: string, closeTag: string, onBlock: (block: string) => boolean | void): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let found = false, stopped = false, pending = '';
    const decoder = new TextDecoder();
    const unzip = new Unzip(file => {
      if (file.name !== name) return;
      found = true;
      file.ondata = (err, chunk, final) => {
        if (err) { reject(err); return; }
        if (stopped) return;
        pending += decoder.decode(chunk, { stream: !final });
        const cut = final ? pending.length : pending.lastIndexOf(closeTag);
        if (cut > 0) {
          const end = final ? cut : cut + closeTag.length;
          const block = pending.slice(0, end);
          pending = pending.slice(end);
          if (onBlock(block) === false) { stopped = true; pending = ''; }
        }
        if (final) resolve(true);
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    try {
      const step = 1 << 20;
      for (let i = 0; i < bytes.length; i += step) unzip.push(bytes.subarray(i, Math.min(i + step, bytes.length)), i + step >= bytes.length);
      if (!found) resolve(false);
    } catch (error) { reject(error); }
  });
}

/** Lokasi lembar pertama dari workbook.xml + relasinya; standar sheet1.xml bila tidak terbaca. */
function firstSheetPath(bytes: Uint8Array) {
  const small = unzipSync(bytes, { filter: f => f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' });
  const wb = small['xl/workbook.xml'] ? strFromU8(small['xl/workbook.xml']) : '';
  const rels = small['xl/_rels/workbook.xml.rels'] ? strFromU8(small['xl/_rels/workbook.xml.rels']) : '';
  const sheet = /<sheet\b([^>]*)\/?>/.exec(wb)?.[1] ?? '';
  const rid = /\br:id="([^"]+)"/.exec(sheet)?.[1] ?? /\bid="([^"]+)"/.exec(sheet)?.[1];
  if (rid) {
    const rel = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map(r => r[1]!).find(a => attr(a, 'Id') === rid);
    const target = rel ? attr(rel, 'Target') : null;
    if (target) return target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  }
  return 'xl/worksheets/sheet1.xml';
}

/** Baca lembar pertama file .xlsx/.xlsm; onRow dipanggil per baris yang berisi data. */
export async function streamXlsxRows(buffer: ArrayBuffer, onRow: (cells: string[]) => void): Promise<void> {
  const bytes = new Uint8Array(buffer);
  const sheetPath = firstSheetPath(bytes);
  const shared: string[] = [];
  await streamEntry(bytes, 'xl/sharedStrings.xml', '</si>', block => {
    const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(block))) shared.push(richText(m[1] ?? ''));
  });
  const found = await streamEntry(bytes, sheetPath, '</row>', block => {
    const end = block.indexOf('</sheetData>');
    const part = end >= 0 ? block.slice(0, end) : block;
    const re = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(part))) { const cells = parseXlsxRow(m[1] ?? '', shared); if (cells.length) onRow(cells); }
    return end < 0;
  });
  if (!found) throw new Error('Lembar data tidak ditemukan di file Excel.');
}
