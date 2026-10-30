import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Download, FileDown, FileSpreadsheet, Info, Package, Plus, Search, Tags, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { mergePackSizes, packTemplateHeaders, parsePackRecords, type PackSize } from '@/lib/pack-sizes';
import { PACK_CACHE_KEY, clearPackSizes, deletePackSize, fetchPackSizes, savePackSizes } from '@/lib/pack-sync';
import { number } from '@/lib/warehouse';

const PAGE = 20;

function exportCsv(items: PackSize[]) {
  const lines = [['SKU', 'Nama produk', 'Merek', 'Pcs per koli'], ...items.map(row => [row.sku, row.name, row.brand, row.pcs_per_koli])];
  const csv = lines.map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'pcs-per-koli.csv'; link.click(); URL.revokeObjectURL(url);
}

export function PackSizePage() {
  const [rows, setRows] = useState<PackSize[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('all');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ sku: '', name: '', brand: '', pcs: '' });
  const input = useRef<HTMLInputElement>(null);

  function persist(data: PackSize[]) {
    setRows(data);
    try { localStorage.setItem(PACK_CACHE_KEY, JSON.stringify(data)); } catch { /* cache penuh */ }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const shared = await fetchPackSizes();
        if (!cancelled) setRows(shared);
      } catch {
        try { const saved = JSON.parse(localStorage.getItem(PACK_CACHE_KEY) ?? 'null'); if (!cancelled && Array.isArray(saved)) setRows(saved); } catch { /* ignore */ }
        toast.error('Data pcs per koli gagal dimuat dari database; menampilkan salinan di perangkat ini.');
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, []);

  async function save(incoming: PackSize[], source: string) {
    const result = await savePackSizes(incoming);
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
      const { rows: parsed, errors } = parsePackRecords(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }));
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
    const sheet = XLSX.utils.aoa_to_sheet([[...packTemplateHeaders], ['SKU-001', 'Contoh Produk A', 'WARDAH', 24], ['SKU-002', 'Contoh Produk B', 'EMINA', 48]]);
    sheet['!cols'] = [16, 40, 12, 14].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Pcs per koli');
    XLSX.writeFile(book, 'template-pcs-per-koli.xlsx');
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    const { rows: parsed, errors } = parsePackRecords([{ sku: form.sku, name: form.name, brand: form.brand, pcs_per_koli: form.pcs }]);
    if (!parsed.length) { toast.error(errors[0]?.replace('Baris 2: ', '') ?? 'Isi SKU dan pcs per koli.'); return; }
    setBusy(true);
    try { await save(parsed, 'Simpan manual'); setForm({ sku: '', name: '', brand: '', pcs: '' }); }
    catch { toast.error('Gagal menyimpan. Coba lagi.'); }
    finally { setBusy(false); }
  }

  async function remove(sku: string) {
    if (!window.confirm(`Hapus data pcs per koli untuk SKU ${sku}?`)) return;
    try { await deletePackSize(sku); persist(rows.filter(row => row.sku !== sku)); toast.success(`SKU ${sku} dihapus.`); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  async function clearAll() {
    if (!window.confirm('Hapus SEMUA data pcs per koli untuk semua pengunjung? Data Ringkasan dan Layout Gudang tidak berubah. Tindakan ini tidak bisa dibatalkan.')) return;
    try { await clearPackSizes(); persist([]); toast.success('Semua data pcs per koli dihapus.'); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  function edit(row: PackSize) {
    setForm({ sku: row.sku, name: row.name, brand: row.brand === '-' ? '' : row.brand, pcs: String(row.pcs_per_koli) });
    document.getElementById('koli-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const brands = useMemo(() => [...new Set(rows.map(row => row.brand))].sort(), [rows]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(row => (brand === 'all' || row.brand === brand) && (!q || row.sku.toLowerCase().includes(q) || row.name.toLowerCase().includes(q)));
  }, [rows, search, brand]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE, current * PAGE);
  const avg = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.pcs_per_koli, 0) / rows.length) : 0;

  return (
    <AppShell active="koli" sidebarBottom={<div className="dataset-mini"><div className="flex items-center gap-2 font-medium"><Package size={15} />Data pcs per koli</div><div className="mt-2 text-muted-foreground">{number(rows.length)} SKU</div><div className="mt-3 source-label"><span className="status-dot" />{loading ? 'Memuat…' : 'Data tersedia'}</div></div>}>
      <div className="page-heading">
        <div><h1>Pcs per Koli</h1><p>Isi satu koli (karton) untuk setiap SKU.</p></div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Pilih file pcs per koli" onChange={event => handleFile(event.target.files?.[0])} />
          <Button variant="outline" size="sm" onClick={downloadTemplate}><FileDown />Unduh template</Button>
          <Button size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Memproses…' : 'Upload massal'}</Button>
          <Button variant="outline" size="sm" disabled={!filtered.length} onClick={() => exportCsv(filtered)}><Download />Ekspor CSV</Button>
          <Button variant="ghost" size="sm" className="text-destructive" aria-label="Hapus semua data pcs per koli" disabled={!rows.length} onClick={clearAll}><Trash2 /></Button>
        </div>
      </div>

      <div className="metrics">
        {[
          { label: 'SKU terdata', value: number(rows.length), foot: 'SKU dengan isi koli', icon: Package },
          { label: 'Merek', value: number(brands.length), foot: 'Merek dalam data ini', icon: Tags },
          { label: 'Rata-rata isi koli', value: number(avg), foot: 'Pcs per koli', icon: FileSpreadsheet },
        ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
      </div>

      <section className="ranking-section">
        <form id="koli-form" onSubmit={submitForm} className="mb-6 flex flex-wrap items-end gap-3 border-b border-border pb-6" aria-label="Tambah atau ubah pcs per koli">
          <label className="space-y-2 text-xs font-medium">SKU / Barcode<Input className="w-40 bg-card" value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} required /></label>
          <label className="space-y-2 text-xs font-medium">Nama produk<Input className="w-64 bg-card" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label className="space-y-2 text-xs font-medium">Merek<Input className="w-36 bg-card" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} /></label>
          <label className="space-y-2 text-xs font-medium">Pcs per koli<Input className="w-28 bg-card" type="number" min={1} step={1} value={form.pcs} onChange={e => setForm({ ...form, pcs: e.target.value })} required /></label>
          <Button type="submit" size="sm" disabled={busy}><Plus />Simpan</Button>
        </form>

        <div className="ranking-toolbar">
          <div><h2 className="section-title">Daftar pcs per koli</h2><p className="section-caption">Upload ulang SKU yang sama akan mengganti isi kolinya; SKU lain tetap.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk atau SKU" placeholder="Cari produk atau SKU…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
            <Select value={brand} onValueChange={value => { setBrand(value); setPage(1); }}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select>
          </div>
        </div>
        <div className="table-scroll">
          <table className="sku-table">
            <thead><tr><th>Produk / SKU</th><th>Merek</th><th className="number-cell">Pcs per koli</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {visible.map(row => <tr key={row.sku}>
                <td className="product-cell"><div className="product-name" title={row.name}>{row.name}</div><div className="sku-code">{row.sku}</div></td>
                <td>{row.brand}</td>
                <td className="number-cell font-semibold">{number(row.pcs_per_koli)}</td>
                <td><div className="flex justify-end gap-1"><Button variant="ghost" size="sm" onClick={() => edit(row)}>Ubah</Button><Button variant="ghost" size="icon" className="text-destructive" aria-label={`Hapus SKU ${row.sku}`} onClick={() => remove(row.sku)}><Trash2 /></Button></div></td>
              </tr>)}
              {!visible.length && <tr><td colSpan={4} className="py-10 text-center text-muted-foreground">{loading ? 'Memuat data…' : rows.length ? 'Tidak ada SKU yang sesuai dengan pencarian.' : 'Belum ada data. Unduh template, isi pcs per koli, lalu upload massal.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{filtered.length ? `${number((current - 1) * PAGE + 1)}–${number(Math.min(current * PAGE, filtered.length))}` : '0'} dari {number(filtered.length)} SKU</span>
          <div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft /></Button><span>Halaman {current} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={current >= pageCount} onClick={() => setPage(current + 1)}><ChevronRight /></Button></div>
        </div>
      </section>
      <div className="data-note"><Info size={13} className="mt-0.5 shrink-0" /><p>Data ini terpisah dari Ringkasan dan Layout Gudang. Kolom template: sku, name, brand, pcs_per_koli (bilangan bulat lebih dari 0).</p></div>
    </AppShell>
  );
}

export { mergePackSizes };
