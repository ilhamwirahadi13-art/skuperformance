/** Analisa kombinasi SKU per PO (port dari dashboard kombinasi SKU DC Ecommerce Tegal). Browser-safe, tanpa I/O. */

export type Scope = 'Semua PO' | 'Tanpa PO batal';
export const SCOPES: Scope[] = ['Semua PO', 'Tanpa PO batal'];

type Base = { brand: string; scope: string };
export type ComboKpi = Base & {
  periode: string; jumlah_hari: number; nama_file: string; jumlah_brand: number; total_po: number; total_line: number; total_qty: number; sku_aktif: number;
  avg_sku_per_po: number; avg_qty_per_po: number; pct_po_single_sku: number; kombinasi_unik: number; kombinasi_pareto80: number; pct_kombinasi_pareto80: number;
  pct_po_pareto80: number; qty_pareto80: number; sku_dalam_pareto80: number; sku_kelas_a: number; top_n_cover80: number;
};
export type BrandRow = Base & { total_po: number; pct_po_total: number; total_qty: number; pct_qty_total: number; sku_aktif: number; kombinasi_unik: number; kombinasi_pareto80: number; pct_po_pareto80: number; sku_dalam_pareto80: number; top_n_cover80: number; po_multi_brand: number };
export type DistRow = Base & { jumlah_sku: string; po: number; pct: number; qty: number };
export type ComboRow = Base & { rank: number; kombinasi: string; kode_sku: string; jumlah_sku: number; po: number; pct_po: number; kumulatif: number; qty: number; qty_per_po: number; kelas: string };
export type CurveRow = Base & { rank: number; kumulatif: number };
export type SkuRow = Base & { sku: string; kode_sap: string; nama: string; tipe: string; rank: number; po: number; pct_po: number; qty: number; share_pick: number; kumulatif: number; kelas_abc: string; di_kombinasi_pareto: string };
export type CoverageRow = Base & { top_n: number; po_full: number; pct_po_full: number };
/** `qty_bersama` = total pcs A+B dalam PO yang memuat keduanya; kosong pada dataset lama (sebelum diunggah ulang). */
export type PairRow = Base & { pair: string; sku_a: string; sku_b: string; sap_a?: string; sap_b?: string; nama_a: string; nama_b: string; po_bersama: number; qty_bersama?: number; support: number; conf_a_ke_b: number; conf_b_ke_a: number; lift: number };
/** Pasangan afinitas minimal muncul bersama di sekian PO agar satu PO borongan tidak mendominasi. */
export const MIN_PAIR_PO = 30;
/** Ukuran pembelian bersama: pcs bersama bila ada, jika dataset lama pakai jumlah PO. */
export const pairStrength = (p: PairRow) => p.qty_bersama ?? p.po_bersama;
export type ParetoSkuRow = Base & { sku: string; kode_sap: string; urutan: number; nama: string; tipe: string; kombinasi_pareto: number; po_pareto: number; pct_po_pareto: number; qty_pareto: number; pct_qty_pareto: number; po_single_sku: number; qty_single_sku: number; po_total_sku: number; qty_total_sku: number; kelas_abc: string };

export type ComboDataset = { brands: BrandRow[]; kpi: ComboKpi[]; dist: DistRow[]; combos: ComboRow[]; curve: CurveRow[]; sku: SkuRow[]; coverage: CoverageRow[]; pairs: PairRow[]; pareto_sku: ParetoSkuRow[] };

// ---------- CSV parser (RFC4180, auto , or ;) ----------
export const detectDelimiter = (text: string) => {
  const nl = text.indexOf('\n');
  const head = text.slice(0, nl < 0 ? text.length : nl);
  return head.split(';').length > head.split(',').length ? ';' : ',';
};
export function parseCSV(text: string, delimiter?: ',' | ';'): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delim = delimiter ?? detectDelimiter(text);
  const rows: string[][] = []; let row: string[] = []; const n = text.length; let i = 0;
  while (i < n) {
    let f: string;
    if (text[i] === '"') {
      let j = i + 1, buf = '';
      for (;;) {
        const k = text.indexOf('"', j);
        if (k < 0) { buf += text.slice(j); j = n; break; }
        buf += text.slice(j, k);
        if (text[k + 1] === '"') { buf += '"'; j = k + 2; } else { j = k + 1; break; }
      }
      f = buf; i = j;
    } else {
      let j = i;
      while (j < n) { const c = text.charCodeAt(j); if ((c === 44 && delim === ',') || (c === 59 && delim === ';') || c === 10 || c === 13) break; j++; }
      f = text.slice(i, j); i = j;
    }
    row.push(f);
    const c = text[i];
    if (c === delim) { i++; if (i === n) row.push(''); }
    else { if (c === '\r') i++; if (text[i] === '\n') i++; rows.push(row); row = []; }
  }
  if (row.length) rows.push(row);
  return rows;
}

// ---------- short SKU names ----------
export function shortName(v: string) {
  const parts = v.split(' - ').map(p => p.trim());
  let head = parts[0]!.split('|')[0]!.trim();
  const gift = /NOT FOR SALE|GIFT/.test(head);
  head = head.replace(/^\[[^\]]*\]\s*/, '');
  if (head.startsWith('SPECIAL RP') && parts.length > 1) head = parts[1]!;
  ['NEW ARRIVAL! ', 'NEW LOOK BETTER FORMULA! ', 'NEW! ', 'NFS ', '2024 ', '2025 ', '2026 '].forEach(p => { head = head.split(p).join(''); });
  head = head.replace(/\bKAHF\s+/, '').replace(/\s*UNTUK PRIA/g, '');
  head = head.replace(/ANTIPERSPIRANT/g, 'AP').replace(/DEODORANT/g, 'DEO').replace(/FACE WASH/g, 'FW').replace(/SUNSCREEN/g, 'SS')
    .replace(/EAU DE TOILETTE/g, 'EDT').replace(/EAU DE PARFUM/g, 'EDP').replace(/EXTRAIT DE PARFUM/g, 'EDP');
  head = head.replace(/\s+/g, ' ').trim();
  if (head.includes('DEO ROLL ON AP 45 ML') && parts.length > 1) head += ' ' + parts[parts.length - 1]!.replace('NEW! ', '');
  if (parts[0]!.startsWith('[GIFT NOT FOR SALE] KAHF ANTIPERSPIRANT') && parts.length > 1) head += ' ' + parts[parts.length - 1];
  head = head.toLowerCase().replace(/(^|[^a-z0-9'])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
  head = head.replace(/ Ml\b/g, ' ml').replace(/ G\b/g, ' g').replace(/\bFw\b/g, 'FW').replace(/\bSs\b/g, 'SS').replace(/\bEdt\b/g, 'EDT')
    .replace(/\bEdp\b/g, 'EDP').replace(/\bAp\b/g, 'AP').replace(/\bSpf/g, 'SPF').replace(/\bPa\+/g, 'PA+').replace(/\bXdp\b/g, 'XDP');
  head = head.replace(/(\d)Ml\b/g, '$1 ml').replace(/ And /g, ' & ').replace(/ -Paket Haji Dan Umroh/, '').replace(/\bSgw\b/, 'SGW').replace(/\bFm\b/, 'FM').replace(/(\d)\s?ml\b/gi, '$1 ml').replace(/SPF(\d)/g, 'SPF $1');
  return { name: (gift ? 'Gift · ' : '') + head, tipe: gift ? 'Gift' : 'Produk' };
}

const MON: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, mei: 4, jun: 5, jul: 6, aug: 7, agu: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11, des: 11 };
function parseDay(s?: string) {
  const m = /(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*,?\s+(\d{4})/.exec(s || '');
  if (m && MON[m[2]!.toLowerCase()] !== undefined) return Date.UTC(+m[3]!, MON[m[2]!.toLowerCase()]!, +m[1]!);
  const m2 = /(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  if (m2) return Date.UTC(+m2[1]!, +m2[2]! - 1, +m2[3]!);
  // Excel menyimpan tanggal sebagai nomor seri hari sejak 30 Des 1899 (dibaca langsung dari .xlsx bertahap).
  const serial = /^\s*(\d{5})(?:\.\d+)?\s*$/.exec(s || '');
  if (serial && +serial[1]! >= 20000 && +serial[1]! <= 80000) return Date.UTC(1899, 11, 30) + +serial[1]! * 864e5;
  return null;
}
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const fmtDay = (t: number) => { const d = new Date(t); return d.getUTCDate() + ' ' + MN[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const r2 = (x: number) => Math.round(x * 100) / 100;

export const REQUIRED_COLUMNS = ['AWB_CODE', 'SKU', 'VARIANT_FULLNAME', 'QUANTITY', 'MARKETPLACE_STATUS', 'ORDER_TIMESTAMP'];
export const NO_BRAND = '(TANPA BRAND)';

type Line = { po: string; sku: string; qty: number; brand: string; cancel: boolean; day: number | null };

/** Salinan string mandiri: potongan dari teks file besar tidak ikut menahan seluruh potongan file di memori. */
const own = (s: string) => (s.length > 12 ? (JSON.parse(JSON.stringify(s)) as string) : s);
function interner() {
  const seen = new Map<string, string>();
  return (s: string) => { let v = seen.get(s); if (v === undefined) { v = own(s); seen.set(v, v); } return v; };
}

export type ComboOptions = {
  /** Brand per barcode SKU (mis. dari Layout Gudang), dipakai bila file tidak punya BRAND_NAME atau selnya kosong. */
  brandBySku?: Map<string, string>;
};

/**
 * Pengumpul baris order: baris pertama = header, lalu setiap baris data. Hanya isi yang dibutuhkan yang disimpan
 * (string di-intern), sehingga file order sangat besar bisa dibaca baris per baris tanpa batas ukuran teks.
 */
export function createComboCollector(options: ComboOptions = {}) {
  let ix: Record<string, number> | null = null;
  const lines: Line[] = [];
  const nc = new Map<string, Map<string, number>>();
  const sc_ = new Map<string, Map<string, number>>();
  const iPo = interner(), iSku = interner(), iBrand = interner(), iName = interner();
  let dmin: number | null = null, dmax: number | null = null, rows = 0;
  const brandFor = (sku: string, cell: string) => {
    const fromFile = cell.trim().toUpperCase();
    if (fromFile) return iBrand(fromFile);
    const known = options.brandBySku?.get(sku)?.trim().toUpperCase();
    return iBrand(known || NO_BRAND);
  };
  return {
    get rows() { return rows; },
    push(row: string[]) {
      if (!ix) {
        const hdr = row.map(h => String(h ?? '').trim().toUpperCase());
        const miss = REQUIRED_COLUMNS.filter(c => !hdr.includes(c));
        if (miss.length) throw new Error('Kolom wajib tidak ditemukan: ' + miss.join(', '));
        ix = {};
        hdr.forEach((h, i) => { ix![h] = i; });
        return;
      }
      rows++;
      if (row.length < 2) return;
      const sku = (row[ix['SKU']!] || '').trim();
      let po = (row[ix['AWB_CODE']!] || '').trim();
      if (!po && ix['ORDER_NUMBER'] !== undefined) po = 'ORD:' + (row[ix['ORDER_NUMBER']] || '').trim();
      if (!sku || !po || po === 'ORD:') return;
      const s = iSku(sku);
      const name = iName(row[ix['VARIANT_FULLNAME']!] || sku);
      let m = nc.get(s); if (!m) nc.set(s, (m = new Map())); m.set(name, (m.get(name) || 0) + 1);
      const sap = ix['SAP_CODE'] !== undefined ? String(row[ix['SAP_CODE']] || '').trim() : '';
      if (sap) { const sv = iName(sap); let sm = sc_.get(s); if (!sm) sc_.set(s, (sm = new Map())); sm.set(sv, (sm.get(sv) || 0) + 1); }
      const day = parseDay(row[ix['ORDER_TIMESTAMP']!]);
      if (day !== null) { if (dmin === null || day < dmin) dmin = day; if (dmax === null || day > dmax) dmax = day; }
      lines.push({
        po: iPo(po), sku: s, qty: +String(row[ix['QUANTITY']!] || '0').replace(',', '.') || 0,
        brand: brandFor(s, ix['BRAND_NAME'] !== undefined ? String(row[ix['BRAND_NAME']] || '') : ''),
        cancel: String(row[ix['MARKETPLACE_STATUS']!] || '').trim().toLowerCase() === 'cancelled', day,
      });
    },
    finish(fileName: string): ComboDataset {
      if (!ix) throw new Error('File kosong: header kolom tidak ditemukan.');
      return summarize(lines, nc, sc_, dmin, dmax, fileName);
    },
  };
}

/** Hitung seluruh tabel dashboard dari CSV export transaction_line. Data lama tidak digabung. */
export function computeAll(text: string, fileName: string, options: ComboOptions = {}): ComboDataset {
  const collector = createComboCollector(options);
  const t0 = parseCSV(text);
  if (!t0.length) throw new Error('File kosong: header kolom tidak ditemukan.');
  for (const row of t0) collector.push(row);
  return collector.finish(fileName);
}

function summarize(lines: Line[], nc: Map<string, Map<string, number>>, sc_: Map<string, Map<string, number>>, dmin: number | null, dmax: number | null, fileName: string): ComboDataset {
  if (!lines.length) throw new Error('Tidak ada baris order yang valid di file.');
  // names: most common variant name per SKU
  const NAME: Record<string, string> = {}, TIPE: Record<string, string> = {};
  nc.forEach((m, s) => { let best = '', bc = -1; m.forEach((c, n) => { if (c > bc) { bc = c; best = n; } }); const sn = shortName(best); NAME[s] = sn.name; TIPE[s] = sn.tipe; });
  const SAP: Record<string, string> = {};
  Object.keys(NAME).forEach(s => { const m = sc_.get(s); let best = '', bc = -1; if (m) m.forEach((n, v) => { if (n > bc) { bc = n; best = v; } }); SAP[s] = best; });
  const cnt: Record<string, number> = {}; Object.values(NAME).forEach(n => { cnt[n] = (cnt[n] || 0) + 1; });
  Object.keys(NAME).forEach(s => { if (cnt[NAME[s]!]! > 1) NAME[s] += ' (' + s.slice(-4) + ')'; });
  const periode = dmin === null || dmax === null ? '-' : dmin === dmax ? fmtDay(dmin) : fmtDay(dmin) + ' – ' + fmtDay(dmax);
  const nHari = dmin === null || dmax === null ? 0 : Math.round((dmax - dmin) / 864e5) + 1;

  const out: ComboDataset = { brands: [], kpi: [], dist: [], combos: [], curve: [], sku: [], coverage: [], pairs: [], pareto_sku: [] };
  const brandList = [...new Set(lines.map(l => l.brand))].sort();
  const groups: [string, Line[]][] = brandList.length > 1 ? [['Semua brand', lines], ...brandList.map(b => [b, lines.filter(l => l.brand === b)] as [string, Line[]])] : [[brandList[0]!, lines]];
  // PO multi-brand per scope
  type Multi = { _all: number; _multi: number; per: Record<string, { po: number; multi: number }> };
  const multi: Record<string, Multi> = {};
  for (const [scope, L] of [['Semua PO', lines], ['Tanpa PO batal', lines.filter(l => !l.cancel)]] as [string, Line[]][]) {
    const pb = new Map<string, Set<string>>(); L.forEach(l => { let s = pb.get(l.po); if (!s) pb.set(l.po, (s = new Set())); s.add(l.brand); });
    const m: Multi = { _all: pb.size, _multi: 0, per: {} };
    pb.forEach(s => { const mb = s.size > 1; if (mb) m._multi++; s.forEach(b => { m.per[b] = m.per[b] || { po: 0, multi: 0 }; m.per[b]!.po++; if (mb) m.per[b]!.multi++; }); });
    multi[scope] = m;
  }
  for (const [brand, BL] of groups)
    for (const [scope, L] of [['Semua PO', BL], ['Tanpa PO batal', BL.filter(l => !l.cancel)]] as [string, Line[]][]) {
      if (!L.length) continue;
      const P = new Map<string, { skus: Map<string, number>; qty: number }>();
      L.forEach(l => { let p = P.get(l.po); if (!p) P.set(l.po, (p = { skus: new Map(), qty: 0 })); p.skus.set(l.sku, (p.skus.get(l.sku) || 0) + l.qty); p.qty += l.qty; });
      const N = P.size;
      let lineCount = 0, totalQty = 0;
      const hits = new Map<string, number>(), sQty = new Map<string, number>();
      const pos: { ks: string[]; key: string; qty: number; sq: Map<string, number> }[] = [];
      P.forEach(p => {
        const ks = [...p.skus.keys()].sort();
        lineCount += ks.length; totalQty += p.qty;
        ks.forEach(s => { hits.set(s, (hits.get(s) || 0) + 1); sQty.set(s, (sQty.get(s) || 0) + p.skus.get(s)!); });
        pos.push({ ks, key: ks.join(' + '), qty: p.qty, sq: p.skus });
      });
      const skuList = [...hits.keys()].sort((a, b) => hits.get(b)! - hits.get(a)! || sQty.get(b)! - sQty.get(a)! || (a < b ? -1 : 1));
      const rank = new Map(skuList.map((s, i) => [s, i + 1]));
      const totHits = lineCount;
      type Combo = { k: string; ks: string[]; po: number; qty: number; sq: Map<string, number>; rank: number; pct: number; prev: number; cum: number; kelas: string };
      const CM = new Map<string, { ks: string[]; po: number; qty: number; sq: Map<string, number> }>();
      pos.forEach(p => { let c = CM.get(p.key); if (!c) CM.set(p.key, (c = { ks: p.ks, po: 0, qty: 0, sq: new Map() })); c.po++; c.qty += p.qty; p.sq.forEach((q, s) => c!.sq.set(s, (c!.sq.get(s) || 0) + q)); });
      const cc: Combo[] = [...CM.entries()].map(([k, c]) => ({ k, ...c, rank: 0, pct: 0, prev: 0, cum: 0, kelas: '' })).sort((a, b) => b.po - a.po || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
      let cum = 0; cc.forEach((c, i) => { c.rank = i + 1; c.pct = c.po / N; c.prev = cum; cum += c.po; c.cum = cum / N; });
      let k80 = cc.findIndex(c => c.cum >= 0.8) + 1; if (k80 <= 0) k80 = cc.length;
      cc.forEach(c => { c.kelas = c.rank <= k80 ? 'Pareto 80%' : c.prev / N < 0.95 ? '80–95%' : 'Ekor >95%'; });
      const paretoSkus = new Set<string>(); cc.slice(0, k80).forEach(c => c.ks.forEach(s => paretoSkus.add(s)));
      let cH = 0; const skuRows = skuList.map(s => { const prev = cH; cH += hits.get(s)!; return { s, prev, cum: cH / totHits, abc: '' }; });
      skuRows.forEach(r => { r.abc = r.prev / totHits < 0.8 ? 'A' : r.prev / totHits < 0.95 ? 'B' : 'C'; });
      // coverage
      const mx = pos.map(p => Math.max(...p.ks.map(s => rank.get(s)!)));
      const byMax = new Array<number>(skuList.length + 2).fill(0); mx.forEach(m => byMax[m]!++);
      let acc = 0, cover80: number | null = null;
      for (let n = 1; n <= skuList.length; n++) {
        acc += byMax[n]!;
        out.coverage.push({ brand, scope, top_n: n, po_full: acc, pct_po_full: r4(acc / N) });
        if (cover80 === null && acc / N >= 0.8) cover80 = n;
      }
      // pairs: PO bersama dan total pcs A+B yang dibeli dalam PO yang sama; urut pcs bersama terbesar dulu
      const PC = new Map<string, number>(), PQ = new Map<string, number>();
      pos.forEach(p => { const k = p.ks; for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) { const key = k[i] + '|' + k[j]; PC.set(key, (PC.get(key) || 0) + 1); PQ.set(key, (PQ.get(key) || 0) + p.sq.get(k[i]!)! + p.sq.get(k[j]!)!); } });
      [...PC.entries()].filter(([, c]) => c >= MIN_PAIR_PO).sort((a, b) => PQ.get(b[0])! - PQ.get(a[0])! || b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).forEach(([key, c]) => {
        const [a, b] = key.split('|') as [string, string];
        out.pairs.push({ brand, scope, pair: key, sku_a: a, sku_b: b, sap_a: SAP[a] ?? '', sap_b: SAP[b] ?? '', nama_a: NAME[a]!, nama_b: NAME[b]!, po_bersama: c, qty_bersama: Math.round(PQ.get(key)!), support: r4(c / N),
          conf_a_ke_b: r4(c / hits.get(a)!), conf_b_ke_a: r4(c / hits.get(b)!), lift: r2((c * N) / (hits.get(a)! * hits.get(b)!)) });
      });
      // kpi
      const single = pos.filter(p => p.ks.length === 1).length;
      const kelasA = skuRows.filter(r => r.abc === 'A').length;
      out.kpi.push({ brand, scope, periode, jumlah_hari: nHari, nama_file: fileName, jumlah_brand: brandList.length, total_po: N, total_line: lineCount, total_qty: Math.round(totalQty), sku_aktif: skuList.length,
        avg_sku_per_po: r2(lineCount / N), avg_qty_per_po: r2(totalQty / N), pct_po_single_sku: r4(single / N), kombinasi_unik: cc.length,
        kombinasi_pareto80: k80, pct_kombinasi_pareto80: r4(k80 / cc.length), pct_po_pareto80: r4(cc[k80 - 1]!.cum),
        qty_pareto80: Math.round(cc.slice(0, k80).reduce((a, c) => a + c.qty, 0)),
        sku_dalam_pareto80: paretoSkus.size, sku_kelas_a: kelasA, top_n_cover80: cover80 || skuList.length });
      const mm = multi[scope]!, totAll = mm._all, totQtyAll = (scope === 'Semua PO' ? lines : lines.filter(l => !l.cancel)).reduce((a, l) => a + l.qty, 0);
      out.brands.push({ brand, scope, total_po: N, pct_po_total: r4(N / totAll), total_qty: Math.round(totalQty), pct_qty_total: r4(totalQty / totQtyAll), sku_aktif: skuList.length,
        kombinasi_unik: cc.length, kombinasi_pareto80: k80, pct_po_pareto80: r4(cc[k80 - 1]!.cum), sku_dalam_pareto80: paretoSkus.size, top_n_cover80: cover80 || skuList.length,
        po_multi_brand: brand === 'Semua brand' ? mm._multi : mm.per[brand] ? mm.per[brand]!.multi : 0 });
      // dist
      const D = new Map<number, { po: number; qty: number }>(); pos.forEach(p => { const k = Math.min(8, p.ks.length); let d = D.get(k); if (!d) D.set(k, (d = { po: 0, qty: 0 })); d.po++; d.qty += p.qty; });
      [...D.keys()].sort((a, b) => a - b).forEach(k => out.dist.push({ brand, scope, jumlah_sku: k === 8 ? '8+' : String(k), po: D.get(k)!.po, pct: r4(D.get(k)!.po / N), qty: Math.round(D.get(k)!.qty) }));
      // combos list
      const ord = (ks: string[]) => ks.slice().sort((a, b) => rank.get(a)! - rank.get(b)!);
      cc.forEach(c => {
        if (!(c.prev / N < 0.95 || c.rank <= 300)) return;
        const o = ord(c.ks);
        out.combos.push({ brand, scope, rank: c.rank, kombinasi: o.map(s => NAME[s]).join(' + '), kode_sku: o.join(' + '), jumlah_sku: o.length, po: c.po,
          pct_po: r4(c.pct), kumulatif: r4(c.cum), qty: Math.round(c.qty), qty_per_po: r2(c.qty / c.po), kelas: c.kelas });
      });
      // curve
      const idx = new Set<number>(); for (let i = 0; i < Math.min(cc.length, 400); i++) idx.add(i);
      for (let i = 0; i < 300; i++) idx.add(Math.floor((i * (cc.length - 1)) / 299));
      [...idx].sort((a, b) => a - b).forEach(i => out.curve.push({ brand, scope, rank: cc[i]!.rank, kumulatif: r4(cc[i]!.cum) }));
      // sku table
      skuRows.forEach((r, i) => out.sku.push({ brand, scope, sku: r.s, kode_sap: SAP[r.s] ?? '', nama: NAME[r.s]!, tipe: TIPE[r.s]!, rank: i + 1, po: hits.get(r.s)!, pct_po: r4(hits.get(r.s)! / N),
        qty: Math.round(sQty.get(r.s)!), share_pick: r4(hits.get(r.s)! / totHits), kumulatif: r4(r.cum), kelas_abc: r.abc, di_kombinasi_pareto: paretoSkus.has(r.s) ? 'Ya' : 'Tidak' }));
      // pareto sku
      const par = cc.slice(0, k80); const totPar = par.reduce((a, c) => a + c.po, 0);
      const AG = new Map<string, { k: number; po: number; single: number; qty: number; qsingle: number }>();
      par.forEach(c => c.ks.forEach(s => { let a = AG.get(s); if (!a) AG.set(s, (a = { k: 0, po: 0, single: 0, qty: 0, qsingle: 0 })); a.k++; a.po += c.po; a.qty += c.sq.get(s)!; if (c.ks.length === 1) { a.single += c.po; a.qsingle += c.sq.get(s)!; } }));
      const group: ParetoSkuRow[] = [];
      [...AG.entries()].sort((a, b) => b[1].po - a[1].po || b[1].qty - a[1].qty).forEach(([s, a], i) => {
        const ab = skuRows.find(r => r.s === s)!.abc;
        group.push({ brand, scope, sku: s, kode_sap: SAP[s] ?? '', urutan: i + 1, nama: NAME[s]!, tipe: TIPE[s]!, kombinasi_pareto: a.k, po_pareto: a.po, pct_po_pareto: r4(a.po / totPar),
          qty_pareto: Math.round(a.qty), pct_qty_pareto: 0, po_single_sku: a.single, qty_single_sku: Math.round(a.qsingle), po_total_sku: hits.get(s)!, qty_total_sku: Math.round(sQty.get(s)!), kelas_abc: ab });
      });
      const totQP = group.reduce((a, r) => a + r.qty_pareto, 0);
      group.forEach(r => { r.pct_qty_pareto = r4(r.qty_pareto / totQP); });
      out.pareto_sku.push(...group);
    }
  return out;
}

/** Brand aktif: pilihan user bila tersedia, jika tidak "Semua brand" atau brand pertama. */
export function resolveBrand(data: ComboDataset, wanted: string | null) {
  const av = [...new Set(data.brands.map(d => d.brand))];
  if (wanted && av.includes(wanted)) return wanted;
  return av.includes('Semua brand') ? 'Semua brand' : av[0] ?? wanted ?? '';
}

export function brandOptions(data: ComboDataset) {
  const names: string[] = [...new Set(data.brands.map(d => d.brand))];
  return names.filter((n): n is string => n === 'Semua brand').concat(names.filter(n => n !== 'Semua brand').sort());
}

/** Isi Unduh Excel: setiap kombinasi SKU (kode SKU digabung " + ") dengan total qty pcs-nya, urut peringkat kombinasi. */
export function bundleQtyRows(data: ComboDataset, brand: string, scope: string) {
  return data.combos.filter(c => c.brand === brand && c.scope === scope).sort((a, b) => a.rank - b.rank).map(c => ({ bundle: c.kode_sku, qty: c.qty }));
}
