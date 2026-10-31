import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { AppShell } from '@/components/app-shell';
import { ABC_LEGEND, AffinityHeatmap, CoverageChart, CurveChart, DistChart, F, SkuBarChart } from '@/components/sku-combo-charts';
import { brandOptions, computeAll, resolveBrand, SCOPES, type ComboDataset, type Scope } from '@/lib/sku-combo';
import { fetchComboDataset, saveComboDataset } from '@/lib/sku-combo-sync';

type Tab = 'kombinasi' | 'sku' | 'afinitas' | 'metode';
const TABS: [Tab, string][] = [['kombinasi', 'Pareto kombinasi'], ['sku', 'SKU & slotting'], ['afinitas', 'Afinitas SKU'], ['metode', 'Metode & rekomendasi']];

type Col<T> = { field: keyof T & string; label: string; fmt: (v: never, row: T) => string; cls?: string; pill?: (row: T) => string };
type TableCfg<T> = { sort: [keyof T & string, 'asc' | 'desc']; num: (keyof T & string)[]; bar?: keyof T & string; cols: Col<T>[]; rowKey: (row: T) => string; onRow?: (row: T) => void; selected?: (row: T) => boolean };

const id_ = (v: unknown) => String(v ?? '');
const int = (v: number) => F.int(v), pct = (v: number) => F.pct(v);

/** Tabel dengan judul kolom yang bisa diklik untuk mengurutkan (sama seperti dashboard asal). */
function SortTable<T extends Record<string, unknown>>({ rows, cfg }: { rows: T[]; cfg: TableCfg<T> }) {
  const [st, setSt] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: cfg.sort[0], dir: cfg.sort[1] });
  const sorted = useMemo(() => {
    const num = cfg.num.includes(st.key as keyof T & string);
    return rows.slice().sort((a, b) => { const x = a[st.key], y = b[st.key]; const c = num ? +(x as number) - +(y as number) : String(x).localeCompare(String(y)); return st.dir === 'asc' ? c : -c; });
  }, [rows, st, cfg.num]);
  const max = cfg.bar ? Math.max(1, ...rows.map(d => +(d[cfg.bar!] as number))) : 1;
  const click = (f: string) => setSt(prev => (prev.key === f ? { key: f, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key: f, dir: cfg.num.includes(f as keyof T & string) ? 'desc' : 'asc' }));
  return (
    <div className="sk-tblbox">
      <table className={`sk-tbl ${cfg.onRow ? 'sk-click' : ''}`}>
        <thead><tr>{cfg.cols.map(c => (
          <th key={c.field} className={c.cls} aria-sort={st.key === c.field ? (st.dir === 'asc' ? 'ascending' : 'descending') : 'none'}><button type="button" onClick={() => click(c.field)}>{c.label}</button></th>
        ))}</tr></thead>
        <tbody>{sorted.map(d => (
          <tr key={cfg.rowKey(d)} className={cfg.selected?.(d) ? 'sel' : undefined} onClick={cfg.onRow ? () => cfg.onRow!(d) : undefined}>
            {cfg.cols.map(c => {
              const text = c.fmt(d[c.field] as never, d);
              if (c.field === cfg.bar) return <td key={c.field} className={c.cls}><div className="sk-cellbar"><span>{text}</span><i style={{ width: Math.max(2, (48 * +(d[c.field] as number)) / max) + 'px' }} /></div></td>;
              if (c.pill) return <td key={c.field} className={c.cls}><span className={`sk-pill ${c.pill(d)}`}>{text}</span></td>;
              return <td key={c.field} className={c.cls}>{text}</td>;
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Kpi({ label, value, sub, hl }: { label: string; value: ReactNode; sub: ReactNode; hl?: boolean }) {
  return <div className={`sk-kpi ${hl ? 'hl' : ''}`}><span className="lbl">{label}</span><span className="val">{value}</span><span className="sub">{sub}</span></div>;
}

function downloadExcel(data: ComboDataset, brand: string, scope: string) {
  const pick = <T extends { brand: string; scope: string }>(rows: T[]) => rows.filter(r => r.brand === brand && r.scope === scope).map(({ brand: _b, scope: _s, ...rest }) => rest);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.brands.filter(r => r.scope === scope)), 'Ringkasan brand');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pick(data.combos)), 'Kombinasi SKU');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pick(data.pareto_sku)), 'SKU Pareto 80%');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pick(data.sku)), 'Klasifikasi ABC');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pick(data.pairs)), 'Pasangan SKU');
  const periode = data.kpi[0]?.periode ?? 'data';
  XLSX.writeFile(wb, `kombinasi_sku_${String(brand).replace(/[^0-9A-Za-z]+/g, '_')}_${String(periode).replace(/[^0-9A-Za-z]+/g, '_')}.xlsx`);
}

export function SkuComboDashboard() {
  const [data, setData] = useState<ComboDataset | null>(null);
  const [tab, setTab] = useState<Tab>('kombinasi');
  const [scope, setScope] = useState<Scope>('Semua PO');
  const [brandParam, setBrandParam] = useState<string | null>(null);
  const [upOpen, setUpOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [log, setLog] = useState<{ text: string; cls?: string | undefined }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const combosRef = useRef<HTMLDivElement>(null);
  // filters
  const [comboKelas, setComboKelas] = useState('Pareto 80%');
  const [comboN, setComboN] = useState('');
  const [comboQ, setComboQ] = useState('');
  const [pskuTipe, setPskuTipe] = useState('');
  const [pskuQ, setPskuQ] = useState('');
  const [skuKelas, setSkuKelas] = useState('');
  const [skuTipe, setSkuTipe] = useState('');
  const [skuQ, setSkuQ] = useState('');
  const [pairQ, setPairQ] = useState('');

  useEffect(() => { fetchComboDataset().then(setData); }, []);
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (TABS.some(([t]) => t === h)) setTab(h as Tab); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const show = (t: Tab) => { setTab(t); try { history.replaceState(null, '', '#' + t); } catch { /* abaikan */ } };

  const brand = data ? resolveBrand(data, brandParam) : '';
  const opts = data ? brandOptions(data) : [];
  const sel = <T extends { brand: string; scope: string }>(rows: T[]) => rows.filter(r => r.scope === scope && r.brand === brand);
  const kpi = data?.kpi.find(d => d.scope === scope && d.brand === brand);
  const has = (s: string, q: string) => !q || s.toLowerCase().includes(q);

  const view = useMemo(() => {
    if (!data) return null;
    const cq = comboQ.trim().toLowerCase(), pq = pskuQ.trim().toLowerCase(), sq = skuQ.trim().toLowerCase(), aq = pairQ.trim().toLowerCase();
    const s = <T extends { brand: string; scope: string }>(rows: T[]) => rows.filter(r => r.scope === scope && r.brand === brand);
    return {
      brands: data.brands.filter(d => d.scope === scope),
      combos: s(data.combos).filter(d => (!comboKelas || d.kelas === comboKelas) && (!comboN || (comboN === '4+' ? d.jumlah_sku >= 4 : d.jumlah_sku === +comboN)) && (has(d.kombinasi, cq) || has(d.kode_sku, cq))),
      psku: s(data.pareto_sku).filter(d => (!pskuTipe || d.tipe === pskuTipe) && (has(d.nama, pq) || has(d.sku, pq) || has(d.kode_sap || '', pq))),
      sku: s(data.sku).filter(d => (!skuKelas || d.kelas_abc === skuKelas) && (!skuTipe || d.tipe === skuTipe) && (has(d.nama, sq) || has(d.sku, sq) || has(d.kode_sap || '', sq))),
      pairs: s(data.pairs).filter(d => has(d.nama_a, aq) || has(d.nama_b, aq) || has(d.pair, aq)),
      curve: s(data.curve), dist: s(data.dist), coverage: s(data.coverage), skuAll: s(data.sku), pairsAll: s(data.pairs),
    };
  }, [data, scope, brand, comboKelas, comboN, comboQ, pskuTipe, pskuQ, skuKelas, skuTipe, skuQ, pairQ]);

  const run = async () => {
    if (!file || busy) return;
    setBusy(true);
    const lines: { text: string; cls?: string | undefined }[] = [];
    const say = (text: string, cls?: string) => { lines.push({ text, cls }); setLog([...lines]); };
    const tick = () => new Promise(r => setTimeout(r, 30));
    try {
      say('Membaca ' + file.name + ' (' + (file.size / 1048576).toFixed(1) + ' MB)…'); await tick();
      const text = await file.text();
      say('Mengolah kombinasi SKU…'); await tick();
      const out = computeAll(text, file.name);
      const k = out.kpi[0]!;
      say('Menyimpan ke data bersama…'); await tick();
      await saveComboDataset(out, file.name);
      setData(out); setBrandParam(null);
      const nb = out.brands.filter(b => b.scope === 'Semua PO' && b.brand !== 'Semua brand').length;
      say('Selesai: ' + F.int(k.total_po) + ' PO, ' + F.int(k.total_qty) + ' pcs, ' + nb + ' brand, periode ' + k.periode + '. Data tersimpan untuk semua pengguna.', 'ok');
      setFile(null); if (fileRef.current) fileRef.current.value = '';
    } catch (e) {
      say('Gagal: ' + ((e as Error)?.message || 'kesalahan tidak dikenal'), 'bad');
    } finally { setBusy(false); }
  };

  const onParetoSku = (sku: string) => {
    setComboQ(sku); setComboKelas('Pareto 80%'); setComboN('');
    setTimeout(() => combosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const b = (v: ReactNode) => <b>{kpi ? v : '—'}</b>;

  return (
    <AppShell active="kombinasi">
      <div className="sk">
        <header className="sk-head">
          <h1 className="sk-title">Analisa kombinasi SKU per PO — DC Ecommerce Tegal</h1>
          <p className="sk-take">
            Dari {b(kpi && F.int(kpi.total_po))} PO, terdapat {b(kpi && F.int(kpi.kombinasi_unik))} kombinasi SKU unik. Cukup {b(kpi && F.int(kpi.kombinasi_pareto80))} kombinasi
            ({b(kpi && F.pct(kpi.pct_kombinasi_pareto80))} dari seluruh kombinasi) sudah menutup {b(kpi && F.pct(kpi.pct_po_pareto80))} PO, dan kombinasi tersebut hanya memakai
            {' '}{b(kpi && F.int(kpi.sku_dalam_pareto80))} SKU. Menaruh {b(kpi && F.int(kpi.top_n_cover80))} SKU teratas di zona dekat packing membuat 80% PO bisa dipicking komplit tanpa keluar zona.
          </p>
          <div className="sk-bar">
            <div className="sk-tabs" role="tablist" aria-label="Halaman">
              {TABS.map(([t, label]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => show(t)}>{label}</button>)}
            </div>
            <div className="sk-right">
              {opts.length > 1 && <label className="sk-seg-wrap">Brand
                <select className="sk-brandsel" aria-label="Brand" value={brand} onChange={e => setBrandParam(e.target.value || null)}>{opts.map(n => <option key={n} value={n}>{n}</option>)}</select>
              </label>}
              <div className="sk-seg-wrap">Cakupan
                <div className="sk-seg">{SCOPES.map(s => <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}>{s}</button>)}</div>
              </div>
              <button type="button" className="sk-upbtn" aria-expanded={upOpen} onClick={() => setUpOpen(o => !o)}>⤒ Update data</button>
            </div>
          </div>
          <p className="sk-meta">Brand: <b>{brand || '—'}</b> · Data: <b>{kpi?.periode ?? '—'}</b> · file <span>{kpi?.nama_file ?? '—'}</span></p>
        </header>

        {upOpen && <section className="sk-card">
          <h2>Update data order</h2>
          <p className="sk-note">Upload file CSV export <i>transaction_line</i> dengan format kolom yang sama (minimal: AWB_CODE, SKU, VARIANT_FULLNAME, QUANTITY, MARKETPLACE_STATUS, ORDER_TIMESTAMP; SAP_CODE dan BRAND_NAME dipakai bila ada; beberapa brand otomatis dianalisa per brand). File diolah langsung di browser ini, lalu hasil analisanya disimpan sebagai data bersama sehingga seluruh tabel &amp; grafik diganti dengan data baru untuk semua pengguna. Klik "Unduh Excel" untuk menyimpan hasil analisa brand &amp; cakupan yang sedang dipilih. Data lama tidak digabung — untuk analisa beberapa hari/minggu, export rentang tanggal yang diinginkan dalam satu file.</p>
          <div className={`sk-drop ${over ? 'over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}>
            <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="Pilih file CSV" disabled={busy} onChange={e => setFile(e.target.files?.[0] ?? null)} />
            {file && <span className="sk-meta">{file.name}</span>}
            <button type="button" className="sk-upbtn primary" disabled={busy || !file} onClick={run}>Proses data</button>
            <button type="button" className="sk-upbtn" disabled={busy || !data} onClick={() => data && downloadExcel(data, brand, scope)}>Unduh Excel</button>
          </div>
          {log.length > 0 && <ol className="sk-log">{log.map((l, i) => <li key={i} className={l.cls}>{l.text}</li>)}</ol>}
        </section>}

        {!data || !view ? <p className="sk-note">Memuat data kombinasi SKU…</p> : <>
          {tab === 'kombinasi' && <section className="sk-page">
            <div className="sk-card">
              <h2>Ringkasan per brand</h2>
              <p className="sk-note">Jika file berisi lebih dari satu brand, analisa dihitung per brand: hanya SKU brand tersebut yang membentuk kombinasi, dan PO yang berisi beberapa brand dihitung di setiap brand-nya (lihat kolom PO multi-brand). Baris "Semua brand" = gabungan semua SKU. Klik baris atau pilih Brand di kanan atas untuk mengganti analisa di seluruh dashboard.</p>
              <SortTable rows={view.brands} cfg={{
                sort: ['total_po', 'desc'], num: ['total_po', 'pct_po_total', 'total_qty', 'pct_qty_total', 'sku_aktif', 'kombinasi_unik', 'kombinasi_pareto80', 'sku_dalam_pareto80', 'top_n_cover80', 'po_multi_brand'], bar: 'total_po',
                rowKey: d => d.brand + d.scope, onRow: d => setBrandParam(d.brand), selected: d => d.brand === brand,
                cols: [
                  { field: 'brand', label: 'Brand', fmt: id_ },
                  { field: 'total_po', label: 'PO', fmt: int, cls: 'num' },
                  { field: 'pct_po_total', label: '% PO', fmt: pct, cls: 'num sk-hide-sm' },
                  { field: 'total_qty', label: 'Qty (pcs)', fmt: int, cls: 'num' },
                  { field: 'pct_qty_total', label: '% Qty', fmt: pct, cls: 'num sk-hide-sm' },
                  { field: 'sku_aktif', label: 'SKU aktif', fmt: int, cls: 'num' },
                  { field: 'kombinasi_unik', label: 'Kombinasi unik', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'kombinasi_pareto80', label: 'Kombinasi Pareto 80%', fmt: int, cls: 'num' },
                  { field: 'sku_dalam_pareto80', label: 'SKU di Pareto', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'top_n_cover80', label: 'Top-N SKU 80% PO', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'po_multi_brand', label: 'PO multi-brand', fmt: int, cls: 'num sk-hide-sm' },
                ],
              }} />
            </div>
            <div className="sk-kpis">
              <Kpi label="Total PO (AWB)" value={kpi ? F.int(kpi.total_po) : '—'} sub={kpi?.periode ?? '—'} />
              <Kpi label="Kombinasi SKU unik" value={kpi ? F.int(kpi.kombinasi_unik) : '—'} sub="set SKU berbeda per PO" />
              <Kpi hl label="Kombinasi Pareto 80%" value={kpi ? F.int(kpi.kombinasi_pareto80) : '—'} sub={<>{kpi ? F.pct(kpi.pct_kombinasi_pareto80) : '—'} dari kombinasi unik</>} />
              <Kpi label="SKU di kombinasi Pareto" value={kpi ? F.int(kpi.sku_dalam_pareto80) : '—'} sub={<>dari {kpi ? F.int(kpi.sku_aktif) : '—'} SKU aktif</>} />
              <Kpi label="Rata-rata SKU per PO" value={kpi ? F.dec(kpi.avg_sku_per_po) : '—'} sub="SKU unik per PO" />
              <Kpi label="Qty di kombinasi Pareto" value={kpi ? F.int(kpi.qty_pareto80) : '—'} sub={<>pcs, dari {kpi ? F.int(kpi.total_qty) : '—'} pcs total</>} />
              <Kpi label="PO berisi 1 SKU" value={kpi ? F.pct(kpi.pct_po_single_sku) : '—'} sub="single-line, picking 1 lokasi" />
            </div>
            <div className="sk-grid">
              <div className="sk-card">
                <h2>Kurva Pareto kombinasi SKU</h2>
                <p className="sk-note">Kombinasi diurutkan dari yang paling sering muncul; garis menunjukkan % kumulatif PO. Titik potong 80% ditandai.</p>
                <CurveChart rows={view.curve} kpi={kpi} />
              </div>
              <div className="sk-card">
                <h2>Distribusi jumlah SKU per PO</h2>
                <p className="sk-note">Berapa SKU berbeda yang harus diambil untuk menyelesaikan satu PO. Makin banyak SKU, makin panjang rute picking.</p>
                <DistChart rows={view.dist} />
              </div>
            </div>
            <div className="sk-card" ref={combosRef}>
              <h2>Daftar kombinasi SKU</h2>
              <p className="sk-note">Satu baris = satu set SKU yang muncul bersama dalam satu PO (qty tidak membedakan kombinasi; kolom Qty = total pcs semua PO di kombinasi itu). Urutan nama dalam kombinasi mengikuti ranking frekuensi SKU. Klik judul kolom untuk mengurutkan.</p>
              <div className="sk-tools">
                <select aria-label="Kelas" value={comboKelas} onChange={e => setComboKelas(e.target.value)}>
                  <option value="Pareto 80%">Pareto 80%</option><option value="80–95%">Kontribusi 80–95%</option><option value="">Semua (s.d. 95% + top 300)</option>
                </select>
                <select aria-label="Jumlah SKU" value={comboN} onChange={e => setComboN(e.target.value)}>
                  <option value="">Semua jumlah SKU</option><option value="1">1 SKU</option><option value="2">2 SKU</option><option value="3">3 SKU</option><option value="4+">4+ SKU</option>
                </select>
                <input type="search" placeholder="Cari nama / kode SKU…" aria-label="Cari kombinasi" value={comboQ} onChange={e => setComboQ(e.target.value)} />
                <span className="sk-count">{F.int(view.combos.length)} kombinasi · {F.int(view.combos.reduce((a, d) => a + d.po, 0))} PO · {F.int(view.combos.reduce((a, d) => a + d.qty, 0))} pcs</span>
              </div>
              <SortTable rows={view.combos} cfg={{
                sort: ['rank', 'asc'], num: ['rank', 'jumlah_sku', 'po', 'pct_po', 'kumulatif', 'qty', 'qty_per_po'], bar: 'po', rowKey: d => d.brand + d.scope + d.rank,
                cols: [
                  { field: 'rank', label: '#', fmt: id_, cls: 'num' },
                  { field: 'kombinasi', label: 'Kombinasi SKU', fmt: id_, cls: 'wrap' },
                  { field: 'jumlah_sku', label: 'SKU', fmt: int, cls: 'num' },
                  { field: 'po', label: 'PO', fmt: int, cls: 'num' },
                  { field: 'pct_po', label: '% PO', fmt: pct, cls: 'num' },
                  { field: 'kumulatif', label: 'Kumulatif', fmt: pct, cls: 'num' },
                  { field: 'qty', label: 'Qty (pcs)', fmt: int, cls: 'num' },
                  { field: 'qty_per_po', label: 'Pcs/PO', fmt: (v: number) => F.dec(v), cls: 'num sk-hide-sm' },
                  { field: 'kelas', label: 'Kelas', fmt: id_, pill: d => (d.kelas === 'Pareto 80%' ? 'a' : d.kelas === '80–95%' ? 'b' : 'c') },
                ],
              }} />
            </div>
            <div className="sk-card">
              <h2>SKU penyusun kombinasi Pareto 80%</h2>
              <p className="sk-note">Daftar SKU tunggal yang muncul di kombinasi Pareto 80%. "PO Pareto" = jumlah PO dalam kombinasi Pareto yang memuat SKU ini; karena satu PO bisa berisi beberapa SKU, total persentasenya lebih dari 100%. "Qty Pareto" = total pcs SKU ini yang dipicking untuk PO-PO Pareto. "PO 1 SKU" = PO yang hanya berisi SKU ini saja. Kode SAP kosong (—) berarti SKU tersebut tidak punya SAP_CODE di data, umumnya item gift. Klik baris untuk melihat kombinasinya di tabel atas.</p>
              <div className="sk-tools">
                <select aria-label="Tipe" value={pskuTipe} onChange={e => setPskuTipe(e.target.value)}><option value="">Produk &amp; gift</option><option>Produk</option><option>Gift</option></select>
                <input type="search" placeholder="Cari nama / kode SKU / kode SAP…" aria-label="Cari SKU Pareto" value={pskuQ} onChange={e => setPskuQ(e.target.value)} />
                <span className="sk-count">{F.int(view.psku.length)} SKU · {F.int(view.psku.reduce((a, d) => a + d.qty_pareto, 0))} pcs</span>
              </div>
              <SortTable rows={view.psku} cfg={{
                sort: ['urutan', 'asc'], num: ['urutan', 'kombinasi_pareto', 'po_pareto', 'pct_po_pareto', 'qty_pareto', 'pct_qty_pareto', 'po_single_sku', 'qty_single_sku', 'po_total_sku', 'qty_total_sku'], bar: 'po_pareto',
                rowKey: d => d.brand + d.scope + d.sku, onRow: d => onParetoSku(d.sku),
                cols: [
                  { field: 'urutan', label: '#', fmt: id_, cls: 'num' },
                  { field: 'nama', label: 'Nama SKU', fmt: id_, cls: 'wrap' },
                  { field: 'sku', label: 'Kode SKU', fmt: id_ },
                  { field: 'kode_sap', label: 'Kode SAP', fmt: (v: string) => v || '—' },
                  { field: 'tipe', label: 'Tipe', fmt: id_, cls: 'sk-hide-sm' },
                  { field: 'kombinasi_pareto', label: 'Kombinasi Pareto', fmt: int, cls: 'num' },
                  { field: 'po_pareto', label: 'PO Pareto', fmt: int, cls: 'num' },
                  { field: 'pct_po_pareto', label: '% PO Pareto', fmt: pct, cls: 'num' },
                  { field: 'qty_pareto', label: 'Qty Pareto (pcs)', fmt: int, cls: 'num' },
                  { field: 'pct_qty_pareto', label: '% Qty Pareto', fmt: pct, cls: 'num sk-hide-sm' },
                  { field: 'po_single_sku', label: 'PO 1 SKU', fmt: int, cls: 'num' },
                  { field: 'qty_single_sku', label: 'Qty 1 SKU', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'po_total_sku', label: 'Total hit', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'qty_total_sku', label: 'Total qty', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'kelas_abc', label: 'Kelas', fmt: id_, pill: d => d.kelas_abc.toLowerCase() },
                ],
              }} />
            </div>
          </section>}

          {tab === 'sku' && <section className="sk-page">
            <div className="sk-kpis">
              <Kpi label="SKU aktif" value={kpi ? F.int(kpi.sku_aktif) : '—'} sub="muncul di ≥1 PO" />
              <Kpi hl label="SKU kelas A" value={kpi ? F.int(kpi.sku_kelas_a) : '—'} sub="80% dari total pick (hit)" />
              <Kpi hl label="Top-N SKU untuk 80% PO komplit" value={kpi ? F.int(kpi.top_n_cover80) : '—'} sub="semua SKU PO ada di zona ini" />
              <Kpi label="Total line picking" value={kpi ? F.int(kpi.total_line) : '—'} sub="PO × SKU unik" />
              <Kpi label="Total qty" value={kpi ? F.int(kpi.total_qty) : '—'} sub={<>pcs · rata-rata {kpi ? F.dec(kpi.avg_qty_per_po) : '—'} pcs/PO</>} />
            </div>
            <div className="sk-grid">
              <div className="sk-card">
                <h2>25 SKU dengan hit picking tertinggi</h2>
                <p className="sk-note">Hit = jumlah PO yang memuat SKU tersebut (= berapa kali picker harus mendatangi lokasinya).</p>
                <div className="sk-legend">{ABC_LEGEND.map(([c, t, color]) => <span key={c}><i style={{ background: color }} />{t}</span>)}</div>
                <SkuBarChart rows={view.skuAll} />
              </div>
              <div className="sk-card">
                <h2>Cakupan PO komplit vs jumlah SKU di zona cepat</h2>
                <p className="sk-note">Jika N SKU teratas ditaruh di satu zona, berapa % PO yang semua SKU-nya ada di zona itu (bisa selesai tanpa jalan ke zona lain).</p>
                <CoverageChart rows={view.coverage} kpi={kpi} />
              </div>
            </div>
            <div className="sk-card">
              <h2>Klasifikasi ABC SKU untuk penempatan</h2>
              <p className="sk-note">A = SKU yang menyumbang 80% hit picking pertama, B = 80–95%, C = sisanya. Kolom "Di kombinasi Pareto" menandai SKU yang ada di salah satu kombinasi Pareto 80%.</p>
              <div className="sk-tools">
                <select aria-label="Kelas ABC" value={skuKelas} onChange={e => setSkuKelas(e.target.value)}><option value="">Semua kelas</option><option>A</option><option>B</option><option>C</option></select>
                <select aria-label="Tipe" value={skuTipe} onChange={e => setSkuTipe(e.target.value)}><option value="">Produk &amp; gift</option><option>Produk</option><option>Gift</option></select>
                <input type="search" placeholder="Cari nama / kode SKU / kode SAP…" aria-label="Cari SKU" value={skuQ} onChange={e => setSkuQ(e.target.value)} />
                <span className="sk-count">{F.int(view.sku.length)} SKU</span>
              </div>
              <SortTable rows={view.sku} cfg={{
                sort: ['rank', 'asc'], num: ['rank', 'po', 'pct_po', 'qty', 'kumulatif'], bar: 'po', rowKey: d => d.brand + d.scope + d.sku,
                cols: [
                  { field: 'rank', label: '#', fmt: id_, cls: 'num' },
                  { field: 'nama', label: 'Nama SKU', fmt: id_, cls: 'wrap' },
                  { field: 'sku', label: 'Kode SKU', fmt: id_, cls: 'sk-hide-sm' },
                  { field: 'kode_sap', label: 'Kode SAP', fmt: (v: string) => v || '—', cls: 'sk-hide-sm' },
                  { field: 'tipe', label: 'Tipe', fmt: id_, cls: 'sk-hide-sm' },
                  { field: 'po', label: 'Hit (PO)', fmt: int, cls: 'num' },
                  { field: 'pct_po', label: '% PO', fmt: pct, cls: 'num' },
                  { field: 'qty', label: 'Qty', fmt: int, cls: 'num sk-hide-sm' },
                  { field: 'kumulatif', label: 'Kumulatif hit', fmt: pct, cls: 'num' },
                  { field: 'kelas_abc', label: 'Kelas', fmt: id_, pill: d => d.kelas_abc.toLowerCase() },
                  { field: 'di_kombinasi_pareto', label: 'Di kombinasi Pareto', fmt: id_, cls: 'sk-hide-sm' },
                ],
              }} />
            </div>
          </section>}

          {tab === 'afinitas' && <section className="sk-page">
            <div className="sk-card">
              <h2>Matriks afinitas 15 SKU teratas</h2>
              <p className="sk-note">Angka = jumlah PO yang memuat kedua SKU sekaligus. Pasangan dengan angka tinggi sebaiknya diletakkan bersebelahan / satu aisle. Sel kosong = di bawah 30 PO.</p>
              <AffinityHeatmap skus={view.skuAll} pairs={view.pairsAll} />
            </div>
            <div className="sk-card">
              <h2>Pasangan SKU yang sering dibeli bersama</h2>
              <p className="sk-note">Support = % PO berisi keduanya. Confidence A→B = dari PO yang berisi A, berapa % juga berisi B. Lift &gt; 1 = muncul bersama lebih sering dari kebetulan. Hanya pasangan ≥ 30 PO.</p>
              <div className="sk-tools">
                <input type="search" placeholder="Cari nama SKU…" aria-label="Cari pasangan" value={pairQ} onChange={e => setPairQ(e.target.value)} />
                <span className="sk-count">{F.int(view.pairs.length)} pasangan</span>
              </div>
              <SortTable rows={view.pairs} cfg={{
                sort: ['po_bersama', 'desc'], num: ['po_bersama', 'support', 'conf_a_ke_b', 'conf_b_ke_a', 'lift'], bar: 'po_bersama', rowKey: d => d.brand + d.scope + d.pair,
                cols: [
                  { field: 'nama_a', label: 'SKU A', fmt: id_, cls: 'wrap' },
                  { field: 'nama_b', label: 'SKU B', fmt: id_, cls: 'wrap' },
                  { field: 'po_bersama', label: 'PO bersama', fmt: int, cls: 'num' },
                  { field: 'support', label: 'Support', fmt: pct, cls: 'num' },
                  { field: 'conf_a_ke_b', label: 'Conf A→B', fmt: pct, cls: 'num sk-hide-sm' },
                  { field: 'conf_b_ke_a', label: 'Conf B→A', fmt: pct, cls: 'num sk-hide-sm' },
                  { field: 'lift', label: 'Lift', fmt: (v: number) => F.lift(v), cls: 'num' },
                ],
              }} />
            </div>
          </section>}

          {tab === 'metode' && <section className="sk-page">
            <div className="sk-grid">
              <div className="sk-card">
                <h2>Rekomendasi layout</h2>
                <ol className="sk-steps">
                  <li><b>Zona emas (paling dekat area packing/dispatch):</b> SKU kelas A. Di sinilah sebagian besar langkah picker terjadi, jadi jarak terpendek harus dipakai untuk mereka.</li>
                  <li><b>Kelompokkan kombinasi Pareto:</b> SKU yang membentuk kombinasi Pareto 80% ditempatkan dalam satu aisle/satu blok rak agar satu PO bisa selesai dalam satu putaran pendek.</li>
                  <li><b>Pasangan afinitas tinggi bersebelahan:</b> gunakan tab Afinitas — pasangan PO bersama terbanyak diletakkan di bay yang berdampingan.</li>
                  <li><b>Gift ikut dislotting:</b> item gift (GWP) muncul di banyak kombinasi teratas; tempatkan di dekat produk induk promosinya, bukan di gudang terpisah.</li>
                  <li><b>Kelas B di zona tengah, kelas C di zona belakang/atas</b>, termasuk varian parfum 50–100 ml yang jarang dipesan.</li>
                  <li><b>Pertimbangkan batch/zone picking</b> untuk PO single-SKU: kelompokkan per SKU lalu ambil sekaligus.</li>
                </ol>
              </div>
              <div className="sk-card">
                <h2>Metode &amp; catatan data</h2>
                <ol className="sk-steps">
                  <li><b>PO</b> dihitung per AWB_CODE (1 AWB = 1 order, sudah dicek). ORDER_NUMBER TikTok di file tersimpan dalam format ilmiah (mis. 5.85E+17) sehingga tidak aman dipakai sebagai kunci.</li>
                  <li><b>Kombinasi</b> = set SKU unik dalam satu PO; qty dan baris SKU ganda di PO yang sama digabung.</li>
                  <li><b>Pareto 80%</b> = kombinasi diurutkan dari jumlah PO terbanyak, diambil sampai kumulatif pertama kali ≥ 80%.</li>
                  <li><b>Multi-brand</b>: bila file berisi beberapa brand (kolom BRAND_NAME), setiap brand dianalisa terpisah dengan hanya SKU brand itu; pilihan "Semua brand" menganalisa gabungan semua SKU.</li>
                  <li><b>Cakupan</b>: "Semua PO" memasukkan PO batal (mayoritas sudah sempat dipicking/sorted); "Tanpa PO batal" hanya PO dengan status marketplace bukan cancelled.</li>
                  <li>Periode data saat ini: <b>{kpi?.periode ?? '—'}</b>. Pola bisa bergeser saat kampanye/promo gift berganti — sebaiknya ulangi analisa dengan data 4–8 minggu sebelum mengubah layout permanen.</li>
                  <li>Data koordinat lokasi rak belum ada di file ini, jadi jarak tempuh aktual belum dihitung.</li>
                </ol>
              </div>
            </div>
          </section>}
        </>}
        <p className="sk-footer">Data tersimpan bersama di aplikasi. Gunakan tombol "Update data" untuk mengganti data dengan export CSV terbaru.</p>
      </div>
    </AppShell>
  );
}
