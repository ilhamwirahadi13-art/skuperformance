import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Box, ChevronLeft, ChevronRight, Download, FileDown, Info, Plus, Ruler, Search, Tags, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { koliVolume, parseSizeRecords, sizeClasses, sizeTemplateHeaders, type KoliSize } from '@/lib/koli-sizes';
import { SIZE_CACHE_KEY, clearKoliSizes, deleteKoliSize, fetchKoliSizes, saveKoliSizes } from '@/lib/koli-size-sync';
import { number } from '@/lib/warehouse';

const PAGE = 20;
const decimal = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 2 });
const classTone = { Besar: 'a', Sedang: 'b', Kecil: 'c' } as const;

function exportCsv(items: KoliSize[], classes: Map<string, string>) {
  const lines = [['SKU', 'Nama produk', 'Merek', 'Panjang (cm)', 'Lebar (cm)', 'Tinggi (cm)', 'Volume (liter)', 'Ukuran'],
    ...items.map(row => [row.sku, row.name, row.brand, decimal(row.length_cm), decimal(row.width_cm), decimal(row.height_cm), decimal(koliVolume(row)), classes.get(row.sku) ?? ''])];
  const csv = lines.map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'ukuran-koli.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const emptyForm = { sku: '', name: '', brand: '', length: '', width: '', height: '' };

export function KoliSizePage() {
  const [rows, setRows] = useState<KoliSize[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('all');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(emptyForm);
  const input = useRef<HTMLInputElement>(null);

  function persist(data: KoliSize[]) {
    setRows(data);
    try { localStorage.setItem(SIZE_CACHE_KEY, JSON.stringify(data)); } catch { /* cache penuh */ }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const shared = await fetchKoliSizes();
        if (!cancelled) setRows(shared);
      } catch {
        try { const saved = JSON.parse(localStorage.getItem(SIZE_CACHE_KEY) ?? 'null'); if (!cancelled && Array.isArray(saved)) setRows(saved); } catch { /* ignore */ }
        toast.error('Data ukuran koli gagal dimuat dari database; menampilkan salinan di perangkat ini.');
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, []);

  async function save(incoming: KoliSize[], source: string) {
    const result = await saveKoliSizes(incoming);
    persist(result.rows);
    toast.success(`${source}: ${result.added} SKU baru, ${result.updated} SKU diperbarui.`);
  }

  async function handleFile(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer());
      const sheet = book.Sheets[book.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('no sheet');
      const { rows: parsed, errors } = parseSizeRecords(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }));
      if (!parsed.length) toast.error('Tidak ada baris valid. Gunakan template yang tersedia.', { description: errors.slice(0, 3).join(' · ') });
      else {
        await save(parsed, file.name);
        if (errors.length) toast.warning(`${errors.length} baris dilewati`, { description: errors.slice(0, 3).join(' · ') });
      }
    } catch { toast.error('File tidak dapat dibaca atau gagal disimpan. Pastikan formatnya .xlsx, .xls, atau .csv.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }

  async function downloadTemplate() {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([[...sizeTemplateHeaders], ['SKU-001', 'Contoh Produk A', 'WARDAH', 40, 30, 25], ['SKU-002', 'Contoh Produk B', 'EMINA', 30, 20, 15]]);
    sheet['!cols'] = [16, 40, 12, 12, 12, 12].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Ukuran koli');
    XLSX.writeFile(book, 'template-ukuran-koli.xlsx');
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    const { rows: parsed, errors } = parseSizeRecords([{ sku: form.sku, name: form.name, brand: form.brand, panjang_cm: form.length, lebar_cm: form.width, tinggi_cm: form.height }]);
    if (!parsed.length) { toast.error(errors[0]?.replace('Baris 2: ', '') ?? 'Isi SKU dan ukuran koli.'); return; }
    setBusy(true);
    try { await save(parsed, 'Simpan manual'); setForm(emptyForm); }
    catch { toast.error('Gagal menyimpan. Coba lagi.'); }
    finally { setBusy(false); }
  }

  async function remove(sku: string) {
    if (!window.confirm(`Hapus ukuran koli untuk SKU ${sku}?`)) return;
    try { await deleteKoliSize(sku); persist(rows.filter(row => row.sku !== sku)); toast.success(`SKU ${sku} dihapus.`); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  async function clearAll() {
    if (!window.confirm('Hapus SEMUA data ukuran koli untuk semua pengunjung? Data lain tidak berubah. Tindakan ini tidak bisa dibatalkan.')) return;
    try { await clearKoliSizes(); persist([]); toast.success('Semua data ukuran koli dihapus.'); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  function edit(row: KoliSize) {
    setForm({ sku: row.sku, name: row.name, brand: row.brand === '-' ? '' : row.brand, length: String(row.length_cm), width: String(row.width_cm), height: String(row.height_cm) });
    document.getElementById('size-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const classes = useMemo(() => sizeClasses(rows), [rows]);
  const brands = useMemo(() => [...new Set(rows.map(row => row.brand))].sort(), [rows]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => (brand === 'all' || row.brand === brand) && (!q || row.sku.toLowerCase().includes(q) || row.name.toLowerCase().includes(q)));
  }, [rows, search, brand]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE, current * PAGE);
  const avg = rows.length ? rows.reduce((sum, row) => sum + koliVolume(row), 0) / rows.length : 0;

  return (
    <AppShell active="ukuran" sidebarBottom={<div className="dataset-mini"><div className="flex items-center gap-2 font-medium"><Ruler size={15} />Data ukuran koli</div><div className="mt-2 text-muted-foreground">{number(rows.length)} SKU</div><div className="mt-3 source-label"><span className="status-dot" />{loading ? 'Memuat…' : 'Data tersedia'}</div></div>}>
      <div className="page-heading">
        <div><h1>Ukuran Koli</h1><p>Panjang × lebar × tinggi satu koli untuk menentukan ambalan SKU di Layout Gudang.</p></div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Pilih file ukuran koli" onChange={event => handleFile(event.target.files?.[0])} />
          <Button variant="outline" size="sm" onClick={downloadTemplate}><FileDown />Unduh template</Button>
          <Button size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Memproses…' : 'Upload massal'}</Button>
          <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => exportCsv(filtered, classes)}><Download />Ekspor CSV</Button>
          <Button variant="ghost" size="sm" className="text-destructive" aria-label="Hapus semua data ukuran koli" disabled={!rows.length} onClick={clearAll}><Trash2 /></Button>
        </div>
      </div>

      <div className="metrics">
        {[
          { label: 'SKU terdata', value: number(rows.length), foot: 'SKU dengan ukuran koli', icon: Ruler },
          { label: 'Merek', value: number(brands.length), foot: 'Merek dalam data ini', icon: Tags },
          { label: 'Rata-rata volume', value: `${decimal(avg)} L`, foot: 'Liter per koli', icon: Box },
        ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
      </div>

      <section className="ranking-section">
        <form id="size-form" onSubmit={submitForm} className="mb-6 flex flex-wrap items-end gap-3 border-b border-border pb-6" aria-label="Tambah atau ubah ukuran koli">
          <label className="space-y-2 text-xs font-medium">SKU / Barcode<Input className="w-40 bg-card" value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} required /></label>
          <label className="space-y-2 text-xs font-medium">Nama produk<Input className="w-56 bg-card" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label className="space-y-2 text-xs font-medium">Merek<Input className="w-32 bg-card" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} /></label>
          <label className="space-y-2 text-xs font-medium">Panjang (cm)<Input className="w-24 bg-card" type="number" min={0.1} step="any" value={form.length} onChange={e => setForm({ ...form, length: e.target.value })} required /></label>
          <label className="space-y-2 text-xs font-medium">Lebar (cm)<Input className="w-24 bg-card" type="number" min={0.1} step="any" value={form.width} onChange={e => setForm({ ...form, width: e.target.value })} required /></label>
          <label className="space-y-2 text-xs font-medium">Tinggi (cm)<Input className="w-24 bg-card" type="number" min={0.1} step="any" value={form.height} onChange={e => setForm({ ...form, height: e.target.value })} required /></label>
          <Button type="submit" size="sm" disabled={busy}><Plus />Simpan</Button>
        </form>

        <div className="ranking-toolbar">
          <div><h2 className="section-title">Daftar ukuran koli</h2><p className="section-caption">Ukuran dibagi tiga dari volume: sepertiga terbesar Besar, tengah Sedang, terkecil Kecil.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk atau SKU" placeholder="Cari produk atau SKU…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
            <Select value={brand} onValueChange={value => { setBrand(value); setPage(1); }}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select>
          </div>
        </div>
        <div className="table-scroll">
          <table className="sku-table">
            <thead><tr><th>Produk / SKU</th><th>Merek</th><th className="number-cell">P × L × T (cm)</th><th className="number-cell">Volume (L)</th><th>Ukuran</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {visible.map(row => { const size = classes.get(row.sku); return <tr key={row.sku}>
                <td className="product-cell"><div className="product-name" title={row.name}>{row.name}</div><div className="sku-code">{row.sku}</div></td>
                <td>{row.brand}</td>
                <td className="number-cell">{decimal(row.length_cm)} × {decimal(row.width_cm)} × {decimal(row.height_cm)}</td>
                <td className="number-cell font-semibold">{decimal(koliVolume(row))}</td>
                <td>{size && <span className={`abc-badge ${classTone[size]}`}>{size}</span>}</td>
                <td><div className="flex justify-end gap-1"><Button variant="ghost" size="sm" onClick={() => edit(row)}>Ubah</Button><Button variant="ghost" size="icon" className="text-destructive" aria-label={`Hapus SKU ${row.sku}`} onClick={() => remove(row.sku)}><Trash2 /></Button></div></td>
              </tr>; })}
              {!visible.length && <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">{loading ? 'Memuat data…' : rows.length ? 'Tidak ada SKU yang sesuai dengan pencarian.' : 'Belum ada data. Unduh template, isi panjang, lebar dan tinggi koli, lalu upload massal.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{filtered.length ? `${number((current - 1) * PAGE + 1)}–${number(Math.min(current * PAGE, filtered.length))}` : '0'} dari {number(filtered.length)} SKU</span>
          <div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft /></Button><span>Halaman {current} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={current >= pageCount} onClick={() => setPage(current + 1)}><ChevronRight /></Button></div>
        </div>
      </section>
      <div className="data-note"><Info size={13} className="mt-0.5 shrink-0" /><p>Data ini terpisah dari Ringkasan, Layout Gudang dan Pcs per Koli. Di Layout Gudang (bagian Koli per ambalan), SKU koli dengan ukuran terbesar disimulasikan di ambalan 3, lalu 2, 4, dan 1 terakhir. Kolom template: sku, name, brand, panjang_cm, lebar_cm, tinggi_cm.</p></div>
    </AppShell>
  );
}
