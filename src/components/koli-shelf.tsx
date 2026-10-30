import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Download, Layers, Package, Search, ShoppingBasket } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { KoliHeatmap } from '@/components/koli-heatmap';
import { KoliRackAisles, KoliRackVisual } from '@/components/koli-rack-visual';
import { arrangeBySize, koliAisleKey, koliPerShelf, physicalShelfKey, planKoli, separateKoli, shelfKind, type KoliSlot } from '@/lib/koli-plan';
import { fetchPackSizes } from '@/lib/pack-sync';
import { fetchKoliSizes } from '@/lib/koli-size-sync';
import type { KoliSize } from '@/lib/koli-sizes';
import type { PackSize } from '@/lib/pack-sizes';
import { fetchSharedRows } from '@/lib/sync';
import { locationKey, number, shortName, type WarehouseRow } from '@/lib/warehouse';

const PAGE = 15;
const statusClass: Record<KoliSlot['status'], string> = { Koli: 'a', Keranjang: 'b', 'Tanpa isi koli': 'c', 'Tanpa sell out': 'c' };

function exportMovesCsv(slots: KoliSlot[]) {
  const lines = [['Barcode', 'Nama produk', 'Koordinat lama', 'Koordinat baru', 'Keterangan'], ...slots.map(slot => [slot.sku, slot.name, slot.from ?? '', slot.coordinate, slot.status])];
  const csv = lines.map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'perpindahan-koli-keranjang.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function exportCsv(slots: KoliSlot[]) {
  const lines = [['Barcode', 'Nama produk', 'Koordinat', 'Sell out (pcs)', 'Pcs per koli', 'Jumlah', 'Keterangan'],
    ...slots.map(slot => [slot.sku, slot.name, slot.coordinate, slot.sellOut, slot.pcsPerKoli ?? '', slot.koli || slot.keranjang || '', slot.status])];
  const csv = lines.map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'koli-per-ambalan.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Layout Gudang: sell-out Ringkasan ÷ pcs per koli per ambalan, dengan keterangan Koli / Keranjang. */
export function KoliShelfSection({ rows, fullDataset }: { rows: WarehouseRow[]; fullDataset: WarehouseRow[] }) {
  const [summaryRows, setSummaryRows] = useState<WarehouseRow[]>([]);
  const [packs, setPacks] = useState<PackSize[]>([]);
  const [sizes, setSizes] = useState<KoliSize[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [cell, setCell] = useState<string | null>(null);
  const [view, setView] = useState<'gambar' | 'tabel'>('gambar');

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchSharedRows('summary'), fetchPackSizes(), fetchKoliSizes().catch(() => [] as KoliSize[])])
      .then(([summary, packSizes, koliSizes]) => { if (!cancelled) { setSummaryRows(summary); setPacks(packSizes); setSizes(koliSizes); setState('ready'); } })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
  }, []);

  // Pembagian per slot dihitung dari seluruh layout, lalu dipersempit ke filter yang aktif.
  const allSlots = useMemo(() => planKoli(fullDataset, summaryRows, packs), [fullDataset, summaryRows, packs]);
  // Simulasi pemisahan dihitung dari seluruh layout; tidak menulis data apa pun.
  const separation = useMemo(() => separateKoli(allSlots), [allSlots]);
  // Selalu tampilkan penempatan yang sudah dipisah: tidak ada ambalan campur koli & keranjang.
  // Lalu SKU koli dengan ukuran koli terbesar ditaruh di ambalan 3 > 2 > 4 > 1 (hanya antar slot koli).
  const shownSlots = useMemo(() => arrangeBySize(separation.after, sizes), [separation, sizes]);
  const scopeKeys = useMemo(() => new Set(rows.map(locationKey)), [rows]);
  const scopedSlots = useMemo(() => shownSlots.filter(slot => scopeKeys.has(slot.originKey ?? locationKey(slot))), [shownSlots, scopeKeys]);
  const scopedAisles = useMemo(() => new Set(scopedSlots.map(koliAisleKey)), [scopedSlots]);
  const aisleSlots = useMemo(() => shownSlots.filter(slot => scopedAisles.has(koliAisleKey(slot))), [shownSlots, scopedAisles]);
  const mixedCount = useMemo(() => {
    const shelves = new Map<string, KoliSlot[]>();
    for (const slot of aisleSlots) shelves.set(physicalShelfKey(slot), [...(shelves.get(physicalShelfKey(slot)) ?? []), slot]);
    return [...shelves.values()].filter(list => shelfKind(list) === 'Campur').length;
  }, [aisleSlots]);
  const moves = useMemo(() => aisleSlots.filter(slot => slot.from && slot.from !== slot.coordinate), [aisleSlots]);
  const unplaced = useMemo(() => separation.unplaced.filter(slot => scopeKeys.has(slot.originKey ?? '')), [separation, scopeKeys]);
  const beforeMixed = useMemo(() => {
    const shelves = new Map<string, KoliSlot[]>();
    for (const slot of allSlots) if (scopedAisles.has(koliAisleKey(slot))) shelves.set(physicalShelfKey(slot), [...(shelves.get(physicalShelfKey(slot)) ?? []), slot]);
    return [...shelves.values()].filter(list => shelfKind(list) === 'Campur').length;
  }, [allSlots, scopedAisles]);
  const conflicts = useMemo(() => separation.conflicts.filter(text => [...scopedAisles].some(aisle => text.startsWith(aisle.replace('|', ' · Zona ') + ':'))), [separation, scopedAisles]);
  const cellSlots = useMemo(() => cell ? aisleSlots.filter(slot => physicalShelfKey(slot) === cell).sort((a, b) => a.zone.localeCompare(b.zone) || (a.item_position ?? 999) - (b.item_position ?? 999)) : [], [aisleSlots, cell]);
  const shelves = useMemo(() => koliPerShelf(scopedSlots), [scopedSlots]);
  const filteredShelves = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shelves
      .map(shelf => ({ ...shelf, slots: shelf.slots.filter(slot => (status === 'all' ? slot.status === 'Koli' || slot.status === 'Keranjang' : slot.status === status) && (!q || shelf.label.toLowerCase().includes(q) || slot.sku.toLowerCase().includes(q) || slot.name.toLowerCase().includes(q))) }))
      .filter(shelf => shelf.slots.length);
  }, [shelves, search, status]);

  const totals = useMemo(() => ({
    koli: scopedSlots.reduce((sum, slot) => sum + slot.koli, 0),
    keranjang: scopedSlots.reduce((sum, slot) => sum + slot.keranjang, 0),
    missing: new Set(scopedSlots.filter(slot => slot.status === 'Tanpa isi koli').map(slot => slot.sku)).size,
    noSize: new Set(scopedSlots.filter(slot => slot.status === 'Koli' && slot.volume == null).map(slot => slot.sku)).size,
    shelves: new Set(scopedSlots.filter(slot => slot.koli || slot.keranjang).map(slot => [slot.location_type, slot.zone, slot.side, slot.rack, slot.shelving].join('|'))).size,
  }), [scopedSlots]);

  const pageCount = Math.max(1, Math.ceil(filteredShelves.length / PAGE));
  const current = Math.min(page, pageCount);
  const visible = filteredShelves.slice((current - 1) * PAGE, current * PAGE);

  return (
    <section className="ranking-section" id="koli" aria-label="Koli per ambalan">
      <div className="ranking-toolbar">
        <div>
          <h2 className="section-title flex items-center gap-2"><Package size={18} className="text-primary" />Koli per ambalan</h2>
          <p className="section-caption">Sell out Ringkasan ÷ pcs per koli · kurang dari 1 koli masuk keranjang · sisa pcs dibulatkan ke atas</p>
        </div>
        <Button variant="outline" size="sm" disabled={!filteredShelves.length} onClick={() => exportCsv(filteredShelves.flatMap(shelf => shelf.slots))}><Download />Unduh CSV</Button>
      </div>

      {state === 'error' && <p className="py-6 text-sm text-destructive">Data Ringkasan atau pcs per koli gagal dimuat. Muat ulang halaman.</p>}
      {state === 'loading' && <p className="py-6 text-sm text-muted-foreground">Memuat sell out Ringkasan dan pcs per koli…</p>}
      {state === 'ready' && <>
        <div className="metrics">
          {[
            { label: 'Total koli', value: number(totals.koli), foot: 'Sesuai filter lokasi, zona & merek', icon: Package },
            { label: 'Total keranjang', value: number(totals.keranjang), foot: 'SKU di bawah 1 koli', icon: ShoppingBasket },
            { label: 'Ambalan campur', value: number(mixedCount), foot: `Sebelumnya ${number(beforeMixed)} ambalan campur`, icon: Layers },
            { label: 'SKU tanpa isi koli', value: number(totals.missing), foot: 'Ada sell out, belum ada pcs per koli', icon: Package },
          ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><metric.icon size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
        </div>
        {totals.missing > 0 && <p className="mb-4 text-xs text-muted-foreground">{number(totals.missing)} SKU belum punya pcs per koli — lengkapi di tab <Link to="/pcs-per-koli" className="font-medium text-primary underline">Pcs per Koli</Link>.</p>}
        <p className="mb-4 text-xs text-muted-foreground">Ukuran koli: koli terbesar ditaruh di ambalan 3, lalu 2, 4, dan 1 terakhir (hanya antar ambalan koli).{sizes.length ? ` ${number(totals.noSize)} SKU koli belum punya ukuran dan tetap di tempatnya` : ' Belum ada data ukuran koli'} — lengkapi di tab <Link to="/ukuran-koli" className="font-medium text-primary underline">Ukuran Koli</Link>.</p>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="abc-badge">Koli & keranjang terpisah · koli besar di ambalan 3 &gt; 2 &gt; 4 &gt; 1</span>
          <p className="text-xs text-muted-foreground">{`Simulasi: satu ambalan hanya koli atau hanya keranjang · ${number(moves.length)} SKU pindah · data aktual tidak berubah`}</p>
        </div>
        {conflicts.length > 0 && <div className="mb-3 space-y-1 text-xs text-destructive">{conflicts.map(text => <p key={text}>{text}</p>)}{unplaced.length > 0 && <p>SKU dikeluarkan: {unplaced.map(slot => `${slot.sku} (${slot.status}, dari ${slot.from})`).join(', ')}</p>}</div>}
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Tampilan heatmap koli">
          <Button size="sm" variant={view === 'gambar' ? 'default' : 'outline'} aria-pressed={view === 'gambar'} onClick={() => setView('gambar')}><Package />Gambar rak</Button>
          <Button size="sm" variant={view === 'tabel' ? 'default' : 'outline'} aria-pressed={view === 'tabel'} onClick={() => setView('tabel')}><Layers />Tabel</Button>
        </div>
        {view === 'gambar'
          ? <KoliRackAisles slots={aisleSlots} aisles={scopedAisles} selected={cell} onSelect={setCell} />
          : <>
            <p className="mb-2 text-xs text-muted-foreground">Klik kotak heatmap untuk melihat gambar rak beserta koli dan keranjangnya.</p>
            <KoliHeatmap slots={aisleSlots} aisles={scopedAisles} selected={cell} onSelect={setCell} />
            {cell && (() => { const [type, aisle, side, rack, shelving] = cell.split('|'); return <KoliRackVisual slots={aisleSlots} aisle={`${type}|${aisle}`} side={side!} rack={Number(rack)} highlightShelf={Number(shelving)} />; })()}
          </>}
        {cell && <div className="mb-6 mt-2 border-l-2 border-primary bg-secondary p-4">
          <p className="mb-2 text-sm font-semibold">Isi ambalan terpilih · {cellSlots.length} SKU</p>
          <div className="table-scroll"><table className="sku-table">
            <thead><tr><th>Koordinat</th><th>Dari</th><th>Produk / SKU</th><th className="number-cell">Jumlah</th><th>Keterangan</th></tr></thead>
            <tbody>{cellSlots.map(slot => <tr key={`${slot.coordinate}-${slot.sku}`}>
              <td className="font-medium">{slot.coordinate}</td>
              {<td className="text-xs text-muted-foreground">{slot.from !== slot.coordinate ? slot.from : 'tetap'}</td>}
              <td className="product-cell"><div className="product-name" title={slot.name}>{shortName(slot.name)}</div><div className="sku-code">{slot.sku}</div></td>
              <td className="number-cell font-semibold">{slot.koli ? `${number(slot.koli)} koli` : slot.keranjang ? '1 keranjang' : '—'}</td>
              <td className="whitespace-nowrap"><span className={`abc-badge ${statusClass[slot.status]}`}>{slot.status}</span>{slot.sizeClass && <span className="ml-1 text-xs text-muted-foreground">Koli {slot.sizeClass.toLowerCase()}</span>}</td>
            </tr>)}</tbody>
          </table></div>
        </div>}
        {<div className="mb-6 mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Perpindahan SKU ({number(moves.length)})</h3><Button variant="outline" size="sm" disabled={!moves.length} onClick={() => exportMovesCsv(moves)}><Download />Unduh perpindahan</Button></div>
          {moves.length ? <div className="table-scroll max-h-80 overflow-y-auto"><table className="sku-table">
            <thead><tr><th>Produk / SKU</th><th>Pindah</th><th>Keterangan</th></tr></thead>
            <tbody>{moves.map(slot => <tr key={`${slot.from}-${slot.sku}`}>
              <td className="product-cell"><div className="product-name" title={slot.name}>{shortName(slot.name)}</div><div className="sku-code">{slot.sku}</div></td>
              <td className="whitespace-nowrap text-xs"><span className="text-muted-foreground">{slot.from}</span> <ArrowRight size={12} className="inline" /> <span className="font-semibold">{slot.coordinate}</span></td>
              <td className="whitespace-nowrap"><span className={`abc-badge ${statusClass[slot.status]}`}>{slot.status}</span>{slot.sizeClass && <span className="ml-1 text-xs text-muted-foreground">Koli {slot.sizeClass.toLowerCase()}</span>}</td>
            </tr>)}</tbody>
          </table></div> : <p className="text-xs text-muted-foreground">Tidak ada SKU yang perlu dipindah.</p>}
        </div>}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari ambalan, SKU atau produk" placeholder="Cari ambalan (mis. DAL-8.2), SKU…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
          <Select value={status} onValueChange={value => { setStatus(value); setPage(1); }}>
            <SelectTrigger className="w-44 bg-card text-xs" aria-label="Keterangan"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Koli & keranjang</SelectItem><SelectItem value="Koli">Koli saja</SelectItem><SelectItem value="Keranjang">Keranjang saja</SelectItem><SelectItem value="Tanpa isi koli">Tanpa isi koli</SelectItem><SelectItem value="Tanpa sell out">Tanpa sell out</SelectItem></SelectContent>
          </Select>
        </div>

        <div className="table-scroll">
          <table className="sku-table">
            <thead><tr><th>Ambalan</th><th className="number-cell">SKU</th><th className="number-cell">Sell out (pcs)</th><th className="number-cell">Koli</th><th className="number-cell">Keranjang</th><th><span className="sr-only">Rincian</span></th></tr></thead>
            <tbody>
              {visible.map(shelf => <Fragment key={shelf.key}>
                <tr data-selected={open === shelf.key} className="cursor-pointer" onClick={() => setOpen(open === shelf.key ? null : shelf.key)}>
                  <td><div className="font-semibold">{shelf.label}</div><div className="sku-code">Zona {shelf.zone} · Sisi {shelf.side} · Rak {shelf.rack} · Ambalan {shelf.shelving}</div></td>
                  <td className="number-cell">{number(shelf.slots.length)}</td>
                  <td className="number-cell">{number(shelf.slots.reduce((sum, slot) => sum + slot.sellOut, 0))}</td>
                  <td className="number-cell font-semibold">{number(shelf.slots.reduce((sum, slot) => sum + slot.koli, 0))}</td>
                  <td className="number-cell font-semibold">{number(shelf.slots.reduce((sum, slot) => sum + slot.keranjang, 0))}</td>
                  <td><Button variant="ghost" size="icon" aria-label={`Rincian ambalan ${shelf.label}`} aria-expanded={open === shelf.key}>{open === shelf.key ? <ChevronDown /> : <ChevronRight />}</Button></td>
                </tr>
                {open === shelf.key && <tr><td colSpan={6} className="bg-secondary">
                  <table className="sku-table">
                    <thead><tr><th>Koordinat</th><th>Produk / SKU</th><th className="number-cell">Sell out</th><th className="number-cell">Pcs/koli</th><th className="number-cell">Jumlah</th><th>Keterangan</th></tr></thead>
                    <tbody>{shelf.slots.map(slot => <tr key={`${slot.coordinate}-${slot.sku}`}>
                      <td className="font-medium">{slot.coordinate}</td>
                      <td className="product-cell"><div className="product-name" title={slot.name}>{shortName(slot.name)}</div><div className="sku-code">{slot.sku}</div></td>
                      <td className="number-cell">{number(slot.sellOut)}</td>
                      <td className="number-cell">{slot.pcsPerKoli ? number(slot.pcsPerKoli) : '—'}</td>
                      <td className="number-cell font-semibold">{slot.koli ? `${number(slot.koli)} koli` : slot.keranjang ? '1 keranjang' : '—'}</td>
                      <td className="whitespace-nowrap"><span className={`abc-badge ${statusClass[slot.status]}`}>{slot.status}</span>{slot.sizeClass && <span className="ml-1 text-xs text-muted-foreground">Koli {slot.sizeClass.toLowerCase()}</span>}</td>
                    </tr>)}</tbody>
                  </table>
                </td></tr>}
              </Fragment>)}
              {!visible.length && <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">{!packs.length ? 'Belum ada data pcs per koli. Isi dulu di tab Pcs per Koli.' : 'Tidak ada ambalan yang sesuai.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{filteredShelves.length ? `${number((current - 1) * PAGE + 1)}–${number(Math.min(current * PAGE, filteredShelves.length))}` : '0'} dari {number(filteredShelves.length)} ambalan</span>
          <div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman ambalan sebelumnya" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft /></Button><span>Halaman {current} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman ambalan berikutnya" disabled={current >= pageCount} onClick={() => setPage(current + 1)}><ChevronRight /></Button></div>
        </div>
      </>}
    </section>
  );
}
