import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BarChart3, Boxes, Shuffle, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Info, Layers, LayoutDashboard, Search, Target, Trophy, ArrowUpRight, X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ParetoChart } from '@/components/pareto-chart';
import { RackReviewSection } from '@/components/rack-review';
import { BulkImport } from '@/components/bulk-import';
import { KoliShelfSection } from '@/components/koli-shelf';
import { ComboRelocationSection } from '@/components/combo-relocation';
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

export function WarehouseDashboard({ view = 'summary' }: { view?: 'summary' | 'layout' }) {
  const isLayout = view === 'layout';
  const config = inventoryConfig(view);
  const [rows, setRows] = useState(config.initialRows);
  const [fileName, setFileName] = useState(config.initialName);
  useEffect(() => {
    let cancelled = false;
    setRows(config.initialRows); setFileName(config.initialName);
    setBrand('all'); setZone('all'); setLocation('all'); setPage(1); setSelected(null);
    (async () => {
      try {
        const shared = await fetchSharedRows(view);
        if (!cancelled) { setRows(shared); setFileName(shared.length ? 'Database bersama' : 'Kosong'); }
        // Pemulihan satu arah: database bersama kosong tetapi perangkat ini masih menyimpan
        // salinan data (mis. data hilang karena kecelakaan) — tulis salinan itu kembali ke database.
        if (!cancelled && !shared.length) {
          try {
            const saved = JSON.parse(localStorage.getItem(config.cacheKey) ?? 'null');
            if (saved?.rows?.length) {
              if (!cancelled) { setRows(saved.rows); setFileName(saved.name); }
              const restored = await mergeIntoShared(saved.rows, view);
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
      const merged = await mergeIntoShared(data, view);
      persist(merged.rows, fileName === 'Kosong' ? name : `${fileName} + ${name}`);
      toast.info(`${config.label}: ${merged.added} lokasi baru, ${merged.accumulated} kuantitas diakumulasikan. Data tab lain tidak berubah.`);
    } catch { toast.error('Gagal menyimpan ke database bersama. Coba lagi.'); }
  }
  async function handleReset() {
    try {
      await resetShared(config.initialRows, view);
      localStorage.removeItem(config.cacheKey);
      setRows(config.initialRows); setFileName(config.initialName); setPage(1); setSelected(null);
    } catch { toast.error('Gagal mengatur ulang data tab ini.'); }
  }
  async function handleClear() {
    try {
      await clearShared(view);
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
    <AppShell
      active={view}
      sidebarExtra={view === 'summary' && <>
        <Button variant="ghost" className="nav-item" onClick={() => document.getElementById('kombinasi-rekomendasi')?.scrollIntoView({ behavior: 'smooth' })}><Shuffle />Rekomendasi kombinasi</Button>
      </>}
      sidebarBottom={<div className="dataset-mini"><div className="flex items-center gap-2 font-medium"><FileSpreadsheet size={15} />Data gudang Wardah</div><div className="mt-2 text-muted-foreground">{number(rows.length)} baris · {number(ranked.length)} SKU unik</div><div className="mt-3 source-label"><span className="status-dot" />Data tersedia</div></div>}
    >
          {!isLayout && <>
          <div className="page-heading"><div><h1>Ringkasan sell out</h1><p>Data sell out untuk rekomendasi perpindahan dari Kombinasi SKU.</p></div><div className="flex flex-wrap gap-2"><BulkImport onLoaded={handleLoaded} onReset={handleReset} onClear={handleClear} datasetLabel={config.label} /></div></div>
          <div className="filters"><span className="text-xs text-muted-foreground">{number(rows.length)} baris · {number(ranked.length)} SKU</span><span className="source-label"><FileSpreadsheet size={13} />{fileName}</span></div>
          <ComboRelocationSection summaryRows={rows} />
          </>}
          {isLayout && <>
          <div className="filters border-b border-border mb-6" aria-label="Filter gudang">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-2"><p className="text-xs font-medium">Lokasi</p><Select value={location} onValueChange={changeLocation}><SelectTrigger className="w-48 bg-card text-xs" aria-label="Lokasi gudang"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua lokasi</SelectItem><SelectItem value="D">Display</SelectItem><SelectItem value="S">Storage</SelectItem>{hasPromotionStorage && <SelectItem value="Y">Promotion Storage</SelectItem>}{hasPromotionDisplay && <SelectItem value="L">Promotion Display</SelectItem>}</SelectContent></Select></div>
              <div className="space-y-2"><p className="text-xs font-medium">Zona</p><Select value={zone} onValueChange={changeZone}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Zona gudang"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua zona</SelectItem>{zones.map(value => <SelectItem key={value} value={value}>Zona {value}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><p className="text-xs font-medium">Merek</p><Select value={brand} onValueChange={value => changeScope(setBrand, value)}><SelectTrigger className="w-44 bg-card text-xs" aria-label="Merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <span className="text-xs text-muted-foreground">{number(scopedRows.length)} baris · {number(ranked.length)} SKU</span>
          </div>
          <div className="page-heading"><div><h1>Layout Gudang</h1><p>Stok per lokasi, sisi, rak, dan ambalan.</p></div><div className="flex flex-wrap gap-2"><BulkImport onLoaded={handleLoaded} onReset={handleReset} onClear={handleClear} datasetLabel={config.label} /></div></div>
          <div className="filters"><div className="flex items-center gap-2"><span className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium">{brand === 'all' ? 'SEMUA MEREK' : brand}</span><span className="text-xs text-muted-foreground">{number(brands.length)} merek · {number(zones.length)} zona · {location === 'all' ? 'Semua lokasi' : locationLabel({ location_type: location === 'Y' ? 'Y' : location === 'S' ? 'S' : location === 'L' ? 'L' : 'D' })}</span></div><span className="source-label"><FileSpreadsheet size={13} />{fileName}</span></div>
          <div className="metrics">
            {[{ label: 'Total stok', value: number(stats.total), foot: 'Unit sesuai pilihan lokasi, zona & merek', icon: Boxes }, { label: 'SKU unik', value: number(ranked.length), foot: `${number(stats.active)} aktif · ${number(stats.zero)} stok nol`, icon: Layers }, { label: 'Lokasi rak', value: number(layoutRacks.length), foot: `${number(layoutRacks.filter(rack => rack.qty > 0).length)} rak dengan stok`, icon: LayoutDashboard }, { label: 'Lokasi ambalan', value: number(layoutRacks.reduce((total, rack) => total + rack.shelves.length, 0)), foot: `${number(new Set(scopedRows.map(row => row.location_type ?? 'D')).size)} jenis lokasi`, icon: FileSpreadsheet }].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
          </div>
          <RackReviewSection key={`${fileName}-${rows.length}-${zone}-${brand}-${location}`} rows={scopedRows} fullDataset={rows} layoutOnly />
          <KoliShelfSection rows={scopedRows} fullDataset={rows} />
          </>}
    </AppShell>
  );
}
