import { Unzip, UnzipInflate } from 'fflate';

/**
 * Pembaca .ods bertahap: content.xml dibuka sepotong-sepotong dan baris tabel pertama langsung diubah
 * menjadi sel teks, sehingga file order besar (ratusan MB XML) tidak perlu dimuat utuh di memori browser.
 */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITY[e] ?? m);
const attr = (attrs: string, name: string) => { const m = new RegExp(name + '="([^"]*)"').exec(attrs); return m ? decode(m[1]!) : null; };

/** Teks sel: setiap <text:p> jadi satu baris; <text:s>, <text:tab>, <text:line-break> dipertahankan. */
function cellBody(inner: string) {
  const paragraphs: string[] = [];
  const re = /<text:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/text:p>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const p = (m[1] ?? '')
      .replace(/<text:s\b([^>]*)\/>/g, (_x, a: string) => ' '.repeat(Number(attr(a, 'text:c') ?? 1)))
      .replace(/<text:tab\b[^>]*\/>/g, '\t').replace(/<text:line-break\b[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, '');
    paragraphs.push(decode(p));
  }
  return paragraphs.join('\n');
}

export function cellValue(attrs: string, inner: string): string {
  const type = attr(attrs, 'office:value-type');
  if (type === 'float' || type === 'percentage' || type === 'currency') return attr(attrs, 'office:value') ?? cellBody(inner);
  if (type === 'date') return (attr(attrs, 'office:date-value') ?? cellBody(inner)).replace('T', ' ');
  if (type === 'boolean') return attr(attrs, 'office:boolean-value') ?? cellBody(inner);
  return cellBody(inner);
}

/** Sel-sel satu <table:table-row>; sel kosong berulang di ujung baris diabaikan. */
export function parseRow(rowXml: string): string[] {
  const cells: string[] = [];
  const re = /<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rowXml))) {
    const attrs = m[1] ?? '';
    const value = cellValue(attrs, m[2] ?? '');
    const repeat = Math.max(1, Number(attr(attrs, 'table:number-columns-repeated') ?? 1));
    for (let i = 0; i < Math.min(repeat, 512); i++) cells.push(value);
  }
  while (cells.length && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

/** Baca lembar pertama file .ods; onRow dipanggil per baris yang berisi data. */
export function streamOdsRows(buffer: ArrayBuffer, onRow: (cells: string[]) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let found = false, finished = false, pending = '';
    const decoder = new TextDecoder();
    const unzip = new Unzip(file => {
      if (file.name !== 'content.xml') return;
      found = true;
      file.ondata = (err, chunk, final) => {
        if (err) { reject(err); return; }
        if (finished) return;
        pending += decoder.decode(chunk, { stream: !final });
        const tableEnd = pending.indexOf('</table:table>');
        const lastRow = pending.lastIndexOf('</table:table-row>');
        const limit = tableEnd >= 0 ? tableEnd : lastRow >= 0 ? lastRow + '</table:table-row>'.length : 0;
        if (limit > 0) {
          const block = pending.slice(0, limit);
          pending = pending.slice(limit);
          const re = /<table:table-row\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-row>)/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(block))) { const cells = parseRow(m[1] ?? ''); if (cells.length) onRow(cells); }
        }
        if (tableEnd >= 0) { finished = true; pending = ''; }
        if (final) resolve();
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    try {
      const bytes = new Uint8Array(buffer);
      const step = 1 << 20;
      for (let i = 0; i < bytes.length; i += step) unzip.push(bytes.subarray(i, Math.min(i + step, bytes.length)), i + step >= bytes.length);
      if (!found) reject(new Error('Isi lembar (content.xml) tidak ditemukan di file .ods.'));
    } catch (error) { reject(error); }
  });
}
