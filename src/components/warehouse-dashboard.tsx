import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRightLeft, BarChart3, Boxes, ChartNoAxesCombined, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Info, Layers, LayoutDashboard, Search, Target, Trophy, ArrowUpRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ParetoChart } from '@/components/pareto-chart';
import { RackReviewSection } from '@/components/rack-review';
import { RelocationSection } from '@/components/relocation';
import { BulkImport } from '@/components/bulk-import';
import { rankSkus, summary, number, percent, shortName, uniqueBrands, uniqueZoneAisles, locationLabel, filterWarehouse, filterRanked, type RankedSku, type WarehouseRow } from '@/lib/warehouse';
import { reviewRacks } from '@/lib/racks';
import { clearShared, fetchSharedRows, mergeIntoShared, resetShared } from '@/lib/sync';
import { inventoryConfig } from '@/lib/inventory-scope';

function downloadCsv(items: RankedSku[]) {
  const header = ['Peringkat', 'SKU', 'Nama produk', 'Kuantitas', 'Kontribusi (%)', 'Kumulatif (%)', 'Kelompok'];
  const lines = items.map(row => [row.rank, row.sku, row.name, row.qty, row.contribution.toFixed(4), row.cumulative.toFixed(4), row.group]);
  const csv = [header, ...lines].map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'peringkat-sku-wardah.csv'; link.click(); URL.revokeObjectURL(url);
}

export function WarehouseDashboard({ view = 'summary' }: { view?: 'summary' | 'layout' | 'relocation' }) {
  const isLayout = view === 'layout';
  const isRelocation = view === 'relocation';
  const scope = isRelocation ? 'summary' : view;
  const config = inventoryConfig(scope);
  const [rows, setRows] = useState(config.initialRows);
  const [fileName, setFileName] = useState(config.initialName);
  useEffect(() => {
    let cancelled = false;
    setRows(config.initialRows); setFileName(config.initialName);
    setBrand('all'); setZone('all'); setLocation('all'); setPage(1); setSelected(null);
    if (isRelocation) return () => { cancelled = true; };
    (async () => {
      try {
        const shared = await fetchSharedRows(scope);
        if (!cancelled) { setRows(shared); setFileName(shared.length ? 'Database bersama' : 'Kosong'); }
        // Pemulihan satu arah: database bersama kosong tetapi perangkat ini masih menyimpan
        // salinan data (mis. data hilang karena kecelakaan) — tulis salinan itu kembali ke database.
        if (!cancelled && !shared.length) {
          try {
            const saved = JSON.parse(localStorage.getItem(config.cacheKey) ?? 'null');
            if (saved?.rows?.length) {
              if (!cancelled) { setRows(saved.rows); setFileName(saved.name); }
              const restored = await mergeIntoShared(saved.rows, scope);
              if (!cancelled && restored.rows.length) {
                persist(restored.rows, saved.name);
                toast.info(`${config.label}: data dipulihkan otomatis dari perangkat ini (${restored.added + restored.accumulated} baris).`);
              }
            }
          } catch { /* pemulihan tidak memungkin — tampilan tetap seperti biasa */ }
        }
      } catch {
        try {
          const saved = JSON.parse(localStorage.getItem(config.cacheKey) ?? 'null');
          if (!cancelled && saved?.rows?.length) { setRows(saved.rows); setFileName(saved.name); }
        } catch { /* ignore corrupt storage */ }
      }
    })();
    return () => { cancelled = true; };
  }, [view]);
  function persist(data: WarehouseRow[], name: string) {
    setRows(data); setFileName(name); setPage(1); setSelected(null);
    try { localStorage.setItem(config.cacheKey, JSON.stringify({ rows: data, name })); } catch { /* cache penuh, data utama tetap di database */ }
  }
  async function handleLoaded(data: WarehouseRow[], name: string) {
    try {
      const merged = await mergeIntoShared(data, scope);
      persist(merged.rows, fileName === 'Kosong' ? name : `${fileName} + ${name}`);
      toast.info(`${config.label}: ${merged.added} lokasi baru, ${merged.accumulated} kuantitas diakumulasikan. Data tab lain tidak berubah.`);
    } catch { toast.error('Gagal menyimpan ke database bersama. Coba lagi.'); }
  }
  async function handleReset() {
    try {
      await resetShared(config.initialRows, scope);
      localStorage.removeItem(config.cacheKey);
      setRows(config.initialRows); setFileName(config.initialName); setPage(1); setSelected(null);
    } catch { toast.error('Gagal mengatur ulang data tab ini.'); }
  }
  async function handleClear() {
    try {
      await clearShared(scope);
      localStorage.removeItem(config.cacheKey);
      setRows([]); setFileName('Kosong'); setPage(1); setSelected(null);
      toast.success(`Semua data ${config.label} dihapus. Data tab lain tidak berubah.`);
    } catch { toast.error('Gagal menghapus data bersama. Coba lagi.'); }
  }
  const [brand, setBrand] = useState('all');
  const [zone, setZone] = useState('all');
  const [location, setLocation] = useState('all');
  const scopedRows = useMemo(() => filterWarehouse(rows, { brand, zone, location }), [rows, brand, zone, location]);
  const fullTotal = useMemo(() => rows.reduce((sum, row) => sum + row.qty, 0), [rows]);
  const ranked = useMemo(() => rankSkus(scopedRows, fullTotal), [scopedRows, fullTotal]);
  const stats = useMemo(() => summary(ranked), [ranked]);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('all');
  const [range, setRange] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<RankedSku | null>(null);
  const locationRows = useMemo(() => filterWarehouse(rows, { location }), [rows, location]);
  const brands = useMemo(() => uniqueBrands(filterWarehouse(locationRows, { zone })), [locationRows, zone]);
  const zones = useMemo(() => uniqueZoneAisles(locationRows), [locationRows]);
  const hasPromotionStorage = rows.some(row => row.location_type === 'Y');
  const hasPromotionDisplay = rows.some(row => row.location_type === 'L');
  function changeScope(setter: (value: string) => void, value: string) { setter(value); setPage(1); setSelected(null); }
  function changeLocation(value: string) {
    const next = filterWarehouse(rows, { location: value });
    const nextZones = new Set(next.map(row => row.zone));
    if (zone !== 'all' && !nextZones.has(zone)) setZone('all');
    const nextBrands = new Set(next.filter(row => zone === 'all' || row.zone === zone).map(row => row.brand));
    if (brand !== 'all' && !nextBrands.has(brand)) setBrand('all');
    changeScope(setLocation, value);
  }
  function changeZone(value: string) {
    const nextBrands = new Set(filterWarehouse(locationRows, { zone: value }).map(row => row.brand));
    if (brand !== 'all' && !nextBrands.has(brand)) setBrand('all');
    changeScope(setZone, value);
  }
  const filtered = useMemo(() => filterRanked(ranked, { search, group }), [search, group, ranked]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 10));
  const visible = filtered.slice((page - 1) * 10, page * 10);
  const chartData = range === 'all' ? ranked : ranked.slice(0, Number(range));
  const leader = ranked[0];
  const layoutRacks = useMemo(() => reviewRacks(scopedRows, rows), [scopedRows, rows]);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="#" className="brand"><span className="brand-mark"><ChartNoAxesCombined size={22} /></span>sku<span className="text-primary">scope</span></a>
        <div className="nav-label">RUANG ANALISIS</div>
        <Button variant="ghost" className={`nav-item ${view === 'summary' ? 'active' : ''}`} asChild><Link to="/"><LayoutDashboard />Ringkasan</Link></Button>
        <Button variant="ghost" className={`nav-item ${isLayout ? 'active' : ''}`} asChild><Link to="/layout-gudang"><Boxes />Layout Gudang</Link></Button>
        <Button variant="ghost" className={`nav-item ${isRelocation ? 'active' : ''}`} asChild><Link to="/rekomendasi-perpindahan"><ArrowRightLeft />Rekomendasi</Link></Button>
        {view === 'summary' && <>
        <Button variant="ghost" className="nav-item" onClick={() => document.getElementById('pareto')?.scrollIntoView({ behavior: 'smooth' })}><BarChart3 />Analisis Pareto</Button>
        <Button variant="ghost" className="nav-item" onClick={() => document.getElementById('racks')?.scrollIntoView({ behavior: 'smooth' })}><Boxes />Review per rak</Button>
        <Button variant="ghost" className="nav-item" onClick={() => document.getElementById('ranking')?.scrollIntoView({ behavior: 'smooth' })}><Layers />Peringkat SKU</Button>
        </>}
        <div className="sidebar-bottom"><div className="dataset-mini"><div className="flex items-center gap-2 font-medium"><FileSpreadsheet size={15} />Data gudang Wardah</div><div className="mt-2 text-muted-foreground">{number(rows.length)} baris · {number(ranked.length)} SKU unik</div><div className="mt-3 source-label"><span className="status-dot" />Data tersedia</div></div><div className="flex items-center gap-3 px-2"><span className="avatar">WA</span><div className="text-xs"><div className="font-medium">Wardah Analytics</div><div className="mt-1 text-muted-foreground">Analisis kuantitas</div></div></div></div>
      </aside>
      <div className="workspace">
        <header className="topbar"><div className="breadcrumb"><span className="text-muted-foreground">Workspace</span><ChevronRight size={12} /><span>{isLayout ? 'Layout Gudang' : isRelocation ? 'Rekomendasi perpindahan' : 'Dasbor kuantitas'}</span></div><div className="flex items-center gap-3"><span className="source-label hidden sm:inline-flex"><span className="status-dot" />Dataset Excel</span><span className="avatar">WA</span></div></header>
        <main className="main-content">
          <nav aria-label="Tab gudang" className="mb-6 flex gap-2 border-b border-border pb-3">
            <Button variant={view === 'summary' ? 'secondary' : 'ghost'} size="sm" asChild><Link to="/" aria-current={view === 'summary' ? 'page' : undefined}><LayoutDashboard />Ringkasan</Link></Button>
            <Button variant={isLayout ? 'secondary' : 'ghost'} size="sm" asChild><Link to="/layout-gudang" aria-current={isLayout ? 'page' : undefined}><Boxes />Layout Gudang</Link></Button>
            <Button variant={isRelocation ? 'secondary' : 'ghost'} size="sm" asChild><Link to="/rekomendasi-perpindahan" aria-current={isRelocation ? 'page' : undefined}><ArrowRightLeft />Rekomendasi</Link></Button>
          </nav>
          {isRelocation && <RelocationSection />}
          {!isRelocation && <>
          <div className="filters border-b border-border mb-6" aria-label="Filter gudang">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-2"><p className="text-xs font-medium">Lokasi</p><Select value={location} onValueChange={changeLocation}><SelectTrigger className="w-48 bg-card text-xs" aria-label="Lokasi gudang"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua lokasi</SelectItem><SelectItem value="D">Display</SelectItem><SelectItem value="S">Storage</SelectItem>{hasPromotionStorage && <SelectItem value="Y">Promotion Storage</SelectItem>}{hasPromotionDisplay && <SelectItem value="L">Promotion Display</SelectItem>}</SelectContent></Select></div>
              <div className="space-y-2"><p className="text-xs font-medium">Zona</p><Select value={zone} onValueChange={changeZone}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Zona gudang"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua zona</SelectItem>{zones.map(value => <SelectItem key={value} value={value}>Zona {value}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><p className="text-xs font-medium">Merek</p><Select value={brand} onValueChange={value => changeScope(setBrand, value)}><SelectTrigger className="w-44 bg-card text-xs" aria-label="Merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <span className="text-xs text-muted-foreground">{number(scopedRows.length)} baris · {number(ranked.length)} SKU</span>
          </div>
          <div className="page-heading"><div><h1>{isLayout ? 'Layout Gudang' : 'Kontribusi produk'}</h1><p>{isLayout ? 'Stok per lokasi, sisi, rak, dan ambalan.' : 'Produk utama di balik total kuantitas Wardah.'}</p></div><div className="flex flex-wrap gap-2"><BulkImport onLoaded={handleLoaded} onReset={handleReset} onClear={handleClear} datasetLabel={config.label} />{!isLayout && <Button variant="outline" size="sm" onClick={() => downloadCsv(filtered)}><Download />Ekspor CSV</Button>}</div></div>
          <div className="filters"><div className="flex items-center gap-2"><span className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium">{brand === 'all' ? 'SEMUA MEREK' : brand}</span><span className="text-xs text-muted-foreground">{number(brands.length)} merek · {number(zones.length)} zona · {location === 'all' ? 'Semua lokasi' : locationLabel({ location_type: location === 'Y' ? 'Y' : location === 'S' ? 'S' : location === 'L' ? 'L' : 'D' })}</span></div><span className="source-label"><FileSpreadsheet size={13} />{fileName}</span></div>
          <div className="metrics">
            {(isLayout ? [{ label: 'Total stok', value: number(stats.total), foot: 'Unit sesuai pilihan lokasi, zona & merek', icon: Boxes }, { label: 'SKU unik', value: number(ranked.length), foot: `${number(stats.active)} aktif · ${number(stats.zero)} stok nol`, icon: Layers }, { label: 'Lokasi rak', value: number(layoutRacks.length), foot: `${number(layoutRacks.filter(rack => rack.qty > 0).length)} rak dengan stok`, icon: LayoutDashboard }, { label: 'Lokasi ambalan', value: number(layoutRacks.reduce((total, rack) => total + rack.shelves.length, 0)), foot: `${number(new Set(scopedRows.map(row => row.location_type ?? 'D')).size)} jenis lokasi`, icon: FileSpreadsheet }] : [{ label: 'Total kuantitas', value: number(stats.total), foot: 'Unit sesuai pilihan lokasi, zona & merek', icon: Boxes }, { label: 'SKU unik', value: number(ranked.length), foot: `${number(stats.active)} aktif · ${number(stats.zero)} kuantitas nol`, icon: Layers }, { label: 'Kontribusi 10 SKU teratas', value: percent(stats.top10), foot: `${number(ranked.slice(0, 10).reduce((s, row) => s + row.qty, 0))} unit dari total kuantitas`, icon: Trophy }, { label: 'SKU pembentuk 80% gudang', value: number(stats.paretoCount), foot: `${percent((ranked.length ? stats.paretoCount / ranked.length * 100 : 0))} dari seluruh SKU`, icon: Target }]).map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
          </div>
          {!isLayout && <section className="analysis-layout" id="pareto">
            <div className="min-w-0"><div className="flex items-start justify-between gap-3"><div><h2 className="section-title">Analisis Pareto</h2><p className="section-caption">Kuantitas per SKU dan kontribusi kumulatif terhadap total.</p></div><Select value={range} onValueChange={setRange}><SelectTrigger className="w-32 shrink-0 bg-card text-xs" aria-label="Rentang grafik"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua SKU</SelectItem><SelectItem value="20">20 teratas</SelectItem><SelectItem value="50">50 teratas</SelectItem><SelectItem value="150">150 teratas</SelectItem></SelectContent></Select></div><ParetoChart data={chartData} paretoCount={stats.paretoCount} /><div className="chart-legend"><span><i className="legend-bar" />Kuantitas</span><span><i className="legend-line" />Kumulatif (%)</span><span className="text-muted-foreground">— Ambang 80%</span></div></div>
            <aside className="insights"><div className="flex items-center gap-2 text-primary"><Target size={16} /><span className="insight-label">TITIK PARETO</span></div><div className="insight-figure">{stats.paretoCount || '—'}<span className="ml-2 text-base font-normal text-muted-foreground">SKU</span></div><p className="insight-copy">{!stats.paretoCount ? <>Pilihan ini menyumbang <strong>{percent(ranked.at(-1)?.cumulative ?? 0)}</strong> total kuantitas gudang.</> : <><strong>{percent((ranked.length ? stats.paretoCount / ranked.length * 100 : 0))}</strong> produk menyumbang <strong>{percent(ranked[stats.paretoCount - 1]?.cumulative ?? 0)}</strong> total kuantitas.</>}</p><div className="insight-divider" /><div className="insight-label">KONTRIBUTOR TERBESAR</div>{leader && <><div className="product-feature">{shortName(leader.name)}</div><div className="flex items-center justify-between text-xs"><span className="font-semibold text-primary">{number(leader.qty)} unit</span><span>{percent(leader.contribution)}</span></div></>}<div className="insight-divider" /><p className="text-xs leading-relaxed text-muted-foreground">Kuantitas terkonsentrasi pada sebagian kecil SKU yang membentuk 80% total.</p></aside>
          </section>}
          <RackReviewSection key={`${fileName}-${rows.length}-${zone}-${brand}-${location}`} rows={scopedRows} fullDataset={rows} layoutOnly={isLayout} />
          {!isLayout && <section className="ranking-section" id="ranking"><div className="ranking-toolbar"><div><h2 className="section-title">Peringkat SKU</h2><p className="section-caption">Urutan kontribusi terbesar · persentase dari seluruh dataset</p></div><div className="flex flex-wrap items-center gap-2"><label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk atau SKU" placeholder="Cari produk atau SKU…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label><Select value={group} onValueChange={value => { setGroup(value); setPage(1); }}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Kelompok SKU"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua kelas</SelectItem><SelectItem value="A">Kelas A</SelectItem><SelectItem value="B">Kelas B</SelectItem><SelectItem value="C">Kelas C</SelectItem></SelectContent></Select></div></div>
          <div className="table-scroll"><table className="sku-table"><thead><tr><th>No.</th><th>Produk / SKU</th><th className="number-cell">Kuantitas ↓</th><th className="number-cell">Kontribusi</th><th className="number-cell">Kumulatif</th><th>Kelas</th><th><span className="sr-only">Detail</span></th></tr></thead><tbody>{visible.map(row => <tr key={row.sku} data-selected={selected?.sku === row.sku}><td><span className={`rank-label ${row.rank <= 3 ? 'top' : ''}`}>{row.rank}</span></td><td className="product-cell"><div className="product-name" title={row.name}>{shortName(row.name)}</div><div className="sku-code">{row.sku}</div></td><td className="number-cell font-semibold">{number(row.qty)}</td><td className="number-cell text-primary">{percent(row.contribution)}</td><td className="number-cell">{percent(row.cumulative)}</td><td><span className={`abc-badge ${row.group.toLowerCase()}`} title={row.group === 'A' ? 'SKU hingga melewati 80% kumulatif' : row.group === 'B' ? 'SKU berikutnya hingga melewati 95%' : 'SKU setelah 95%'}>{row.group}</span></td><td><Button variant="ghost" size="icon" aria-label={`Detail SKU ${row.sku}`} onClick={() => setSelected(selected?.sku === row.sku ? null : row)}><ArrowUpRight /></Button></td></tr>)}{!visible.length && <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">Tidak ada SKU yang sesuai dengan pencarian.</td></tr>}</tbody></table></div>
          {selected && <div className="mt-4 border-l-2 border-primary bg-secondary p-4"><div className="flex items-start justify-between gap-4"><div><p className="text-sm font-semibold leading-relaxed">{selected.name}</p><p className="mt-2 text-xs text-muted-foreground">SKU {selected.sku} · {number(selected.qty)} unit · {percent(selected.contribution)} kontribusi</p><div className="mt-3 space-y-1 text-xs">{selected.locations.map((location, index) => <p key={`${location}-${index}`}>{location}</p>)}</div></div><Button size="icon" variant="ghost" aria-label="Tutup detail" onClick={() => setSelected(null)}><X /></Button></div></div>}
          <div className="table-footer"><span>{filtered.length ? `${number((page - 1) * 10 + 1)}–${number(Math.min(page * 10, filtered.length))}` : '0'} dari {number(filtered.length)} SKU</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft /></Button><span>Halaman {page} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={page >= pageCount} onClick={() => { setPage(page + 1); setSelected(null); }}><ChevronRight /></Button></div></div>
          </section>}
          {!isLayout && <div className="data-note"><Info size={13} className="mt-0.5 shrink-0" /><p>Sumber: {fileName}. Kuantitas mengikuti kolom qty; SKU berulang dijumlahkan antar lokasi. Kelas A hingga melewati 80% kumulatif, B hingga melewati 95%, C sisanya. Tidak tersedia periode, harga, atau omzet.</p></div>}
          </>}
        </main>
      </div>
    </div>
  );
}
