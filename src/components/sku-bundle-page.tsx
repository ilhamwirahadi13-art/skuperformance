import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Barcode, ChevronLeft, ChevronRight, Combine, FileDown, Info, Layers, Search, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { bundleTemplateHeaders, parseBundleRecords, type BundleRow } from '@/lib/sku-bundles';
import { BUNDLE_CACHE_KEY, clearBundles, deleteBundleRow, fetchBundles, saveBundles } from '@/lib/sku-bundle-sync';
import { number } from '@/lib/warehouse';

const PAGE = 20;

export function SkuBundlePage() {
  const [rows, setRows] = useState<BundleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const input = useRef<HTMLInputElement>(null);

  function persist(data: BundleRow[]) {
    setRows(data);
    try { localStorage.setItem(BUNDLE_CACHE_KEY, JSON.stringify(data)); } catch { /* cache penuh */ }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try { const shared = await fetchBundles(); if (!cancelled) setRows(shared); }
      catch {
        try { const saved = JSON.parse(localStorage.getItem(BUNDLE_CACHE_KEY) ?? 'null'); if (!cancelled && Array.isArray(saved)) setRows(saved); } catch { /* abaikan */ }
        toast.error('Database kombinasi SKU gagal dimuat; menampilkan salinan di perangkat ini.');
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, []);

  async function handleFile(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer());
      const sheet = book.Sheets[book.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('no sheet');
      const { rows: parsed, errors } = parseBundleRecords(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }));
      if (!parsed.length) toast.error('Tidak ada baris valid. Gunakan template yang tersedia.', { description: errors.slice(0, 3).join(' · ') });
      else {
        const result = await saveBundles(parsed);
        persist(result.rows);
        toast.success(`${file.name}: ${result.added} bundle baru, ${result.updated} bundle diperbarui (${number(parsed.length)} baris BOM).`);
        if (errors.length) toast.warning(`${errors.length} baris dilewati`, { description: errors.slice(0, 3).join(' · ') });
      }
    } catch { toast.error('File tidak dapat dibaca atau gagal disimpan. Pastikan formatnya .xlsx, .xls, atau .csv.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }

  async function downloadTemplate() {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([[...bundleTemplateHeaders], ['BDL-0001', '8993137000011', 'Contoh Produk A'], ['BDL-0001', '8993137000028', 'Contoh Produk B'], ['BDL-0002', '8993137000035', 'Contoh Produk C']]);
    sheet['!cols'] = [18, 18, 44].map(wch => ({ wch }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Kombinasi SKU');
    XLSX.writeFile(book, 'template-database-kombinasi-sku.xlsx');
  }

  async function remove(row: BundleRow) {
    if (!window.confirm(`Hapus BOM ${row.bom_barcode} dari bundle ${row.bundle_barcode}?`)) return;
    try { await deleteBundleRow(row); persist(rows.filter(r => !(r.bundle_barcode === row.bundle_barcode && r.bom_barcode === row.bom_barcode))); toast.success('Baris dihapus.'); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  async function clearAll() {
    if (!window.confirm('Hapus SEMUA database kombinasi SKU untuk semua pengguna? Tab lain tidak berubah. Tindakan ini tidak bisa dibatalkan.')) return;
    try { await clearBundles(); persist([]); toast.success('Semua database kombinasi SKU dihapus.'); }
    catch { toast.error('Gagal menghapus. Coba lagi.'); }
  }

  const bundleCount = useMemo(() => new Set(rows.map(r => r.bundle_barcode)).size, [rows]);
  const bomCount = useMemo(() => new Set(rows.map(r => r.bom_barcode)).size, [rows]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? rows.filter(r => r.bundle_barcode.toLowerCase().includes(q) || r.bom_barcode.toLowerCase().includes(q) || r.sku_name.toLowerCase().includes(q)) : rows;
  }, [rows, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE, current * PAGE);

  return (
    <AppShell active="bundle" sidebarBottom={<div className="dataset-mini"><div className="flex items-center gap-2 font-medium"><Combine size={15} />Database kombinasi</div><div className="mt-2 text-muted-foreground">{number(bundleCount)} bundle</div><div className="mt-3 source-label"><span className="status-dot" />{loading ? 'Memuat…' : 'Data tersedia'}</div></div>}>
      <div className="page-heading">
        <div><h1>Database Kombinasi SKU</h1><p>Isi setiap bundle: barcode bundle, barcode BOM dan nama SKU.</p></div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Pilih file database kombinasi SKU" onChange={event => handleFile(event.target.files?.[0])} />
          <Button variant="outline" size="sm" onClick={downloadTemplate}><FileDown />Unduh template</Button>
          <Button size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Memproses…' : 'Upload massal'}</Button>
          <Button variant="ghost" size="sm" className="text-destructive" aria-label="Hapus semua database kombinasi SKU" disabled={!rows.length} onClick={clearAll}><Trash2 /></Button>
        </div>
      </div>

      <div className="metrics">
        {[
          { label: 'Bundle', value: number(bundleCount), foot: 'Barcode bundle unik', icon: Combine },
          { label: 'Baris BOM', value: number(rows.length), foot: 'Isi seluruh bundle', icon: Layers },
          { label: 'Barcode BOM', value: number(bomCount), foot: 'SKU penyusun unik', icon: Barcode },
        ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
      </div>

      <section className="ranking-section">
        <div className="ranking-toolbar">
          <div><h2 className="section-title">Daftar kombinasi SKU</h2><p className="section-caption">Upload ulang bundle yang sama akan mengganti seluruh isi BOM-nya; bundle lain tetap.</p></div>
          <label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari barcode atau nama SKU" placeholder="Cari barcode atau nama SKU…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
        </div>
        <div className="table-scroll">
          <table className="sku-table">
            <thead><tr><th>Barcode Bundle</th><th>Barcode BOM</th><th>Nama SKU</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {visible.map(row => <tr key={row.bundle_barcode + '|' + row.bom_barcode}>
                <td className="sku-code">{row.bundle_barcode}</td>
                <td className="sku-code">{row.bom_barcode}</td>
                <td className="product-cell"><div className="product-name" title={row.sku_name}>{row.sku_name || '—'}</div></td>
                <td><div className="flex justify-end"><Button variant="ghost" size="icon" className="text-destructive" aria-label={`Hapus BOM ${row.bom_barcode} dari bundle ${row.bundle_barcode}`} onClick={() => remove(row)}><Trash2 /></Button></div></td>
              </tr>)}
              {!visible.length && <tr><td colSpan={4} className="py-10 text-center text-muted-foreground">{loading ? 'Memuat data…' : rows.length ? 'Tidak ada data yang sesuai dengan pencarian.' : 'Belum ada data. Unduh template, isi kombinasinya, lalu upload massal.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{filtered.length ? `${number((current - 1) * PAGE + 1)}–${number(Math.min(current * PAGE, filtered.length))}` : '0'} dari {number(filtered.length)} baris</span>
          <div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft /></Button><span>Halaman {current} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={current >= pageCount} onClick={() => setPage(current + 1)}><ChevronRight /></Button></div>
        </div>
      </section>
      <div className="data-note"><Info size={13} className="mt-0.5 shrink-0" /><p>Kolom template: Barcode Bundle, Barcode BOM, Nama SKU — satu baris untuk setiap barcode BOM di dalam bundle. Data ini terpisah dari tab lain.</p></div>
    </AppShell>
  );
}
