import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, PackageX, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { locationLabel, number, shortName, type WarehouseRow } from '@/lib/warehouse';
import { buildRelocations, relocationStats, type RackRelocation } from '@/lib/relocation';
import { fetchSharedRows } from '@/lib/sync';

const GROUP_BADGE: Record<string, string> = { Tertinggi: 'a', Menengah: 'b', Terendah: 'c' };

function downloadRecommendations(relocations: RackRelocation[]) {
  const header = ['Rak', 'Ambalan', 'Urutan Item', 'Barcode', 'Nama Produk', 'Kelompok', 'Sell Out (Ringkasan)', 'Stok Layout'];
  const lines = relocations.flatMap(rack => rack.slots.map(slot => [
    `${rack.location_type}${rack.zone}${rack.side}-${rack.rack}`, slot.shelving, slot.itemPosition,
    slot.sku, slot.name, slot.group, slot.sellOutQty, slot.layoutQty,
  ]));
  const csv = [header, ...lines].map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'rekomendasi-perpindahan-sku.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function downloadTakeOut(relocations: RackRelocation[]) {
  const header = ['Rak', 'Ambalan Saat Ini', 'Urutan Item Saat Ini', 'Barcode', 'Nama Produk', 'Stok Layout', 'Alasan'];
  const lines = relocations.flatMap(rack => rack.takeOut.map(item => [
    `${rack.location_type}${rack.zone}${rack.side}-${rack.rack}`, item.shelving, item.itemPosition ?? '',
    item.sku, item.name, item.layoutQty, item.reason,
  ]));
  const csv = [header, ...lines].map(line => line.map(value => `"${String(value).replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = 'take-out-sku.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function RelocationSection() {
  const [summaryRows, setSummaryRows] = useState<WarehouseRow[] | null>(null);
  const [layoutRows, setLayoutRows] = useState<WarehouseRow[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [summaryData, layoutData] = await Promise.all([fetchSharedRows('summary'), fetchSharedRows('layout')]);
        if (!cancelled) { setSummaryRows(summaryData); setLayoutRows(layoutData); }
      } catch { if (!cancelled) setError(true); }
    })();
    return () => { cancelled = true; };
  }, []);

  const relocations = useMemo(() => summaryRows && layoutRows ? buildRelocations(summaryRows, layoutRows) : [], [summaryRows, layoutRows]);
  const stats = useMemo(() => relocationStats(relocations), [relocations]);

  const [rackKey, setRackKey] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const selected = relocations.find(rack => rack.key === rackKey) ?? relocations[0];
  const slots = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (selected?.slots ?? []).filter(slot =>
      (groupFilter === 'all' || slot.group === groupFilter) &&
      (!query || `${slot.name} ${slot.sku}`.toLowerCase().includes(query)));
  }, [selected, groupFilter, search]);
  const pageCount = Math.max(1, Math.ceil(slots.length / 15));
  const currentPage = Math.min(page, pageCount);
  const visible = slots.slice((currentPage - 1) * 15, currentPage * 15);

  if (error) return <section className="rack-section"><p className="py-8 text-sm text-muted-foreground">Gagal memuat data Ringkasan dan Layout Gudang. Coba segarkan halaman.</p></section>;
  if (!summaryRows || !layoutRows) return <section className="rack-section"><p className="py-8 text-sm text-muted-foreground">Memuat data Ringkasan dan Layout Gudang…</p></section>;
  if (!layoutRows.length) return <section className="rack-section"><h2 className="section-title mb-3">Rekomendasi perpindahan SKU</h2><p className="py-8 text-sm text-muted-foreground">Layout Gudang masih kosong — unggah data layout terlebih dahulu di tab Layout Gudang.</p></section>;

  return <section className="rack-section" aria-label="Rekomendasi perpindahan SKU">
    <div className="ranking-toolbar"><div><h2 className="section-title">Rekomendasi perpindahan SKU</h2><p className="section-caption">Kelompok dari Pareto Ringkasan (Tertinggi &gt; Menengah &gt; Terendah) · ambalan 3 &gt; 4 &gt; 2, Terendah di ambalan 1 · satu posisi item satu SKU</p></div><div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" aria-label="Unduh rekomendasi sebagai CSV" onClick={() => downloadRecommendations(relocations)}><Download />Unduh rekomendasi</Button>
      <Button variant="outline" size="sm" aria-label="Unduh daftar take out sebagai CSV" onClick={() => downloadTakeOut(relocations)}><PackageX />Unduh take out</Button>
    </div></div>
    <div className="metrics">
      <div className="metric"><div className="metric-label">Rak ditinjau</div><div className="metric-value">{number(stats.racks)}</div><div className="metric-foot">Mengikuti struktur Layout Gudang</div></div>
      <div className="metric"><div className="metric-label">SKU ditempatkan</div><div className="metric-value">{number(stats.placed)}</div><div className="metric-foot">Tertinggi {number(stats.byGroup.Tertinggi)} · Menengah {number(stats.byGroup.Menengah)} · Terendah {number(stats.byGroup.Terendah)}</div></div>
      <div className="metric"><div className="metric-label">SKU take out</div><div className="metric-value">{number(stats.takeOut)}</div><div className="metric-foot">{number(stats.takeOutQty)} unit tanpa sell out / rak penuh</div></div>
    </div>
    <div className="ranking-toolbar mt-5"><div className="flex flex-wrap items-center gap-2">
      <Select value={selected?.key ?? ''} onValueChange={value => { setRackKey(value); setPage(1); }}><SelectTrigger className="w-56 bg-card text-xs" aria-label="Pilih rak"><SelectValue /></SelectTrigger><SelectContent>{relocations.map(rack => <SelectItem key={rack.key} value={rack.key}>{locationLabel({ location_type: rack.location_type as 'D' })} · Zona {rack.zone} · Sisi {rack.side} · Rak {rack.rack}</SelectItem>)}</SelectContent></Select>
      <Select value={groupFilter} onValueChange={value => { setGroupFilter(value); setPage(1); }}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Kelompok SKU"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua kelompok</SelectItem><SelectItem value="Tertinggi">Tertinggi</SelectItem><SelectItem value="Menengah">Menengah</SelectItem><SelectItem value="Terendah">Terendah</SelectItem></SelectContent></Select>
    </div><label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk atau SKU" placeholder="Cari produk atau SKU…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label></div>
    {selected && <>
      <p className="mb-3 text-xs text-muted-foreground">{locationLabel({ location_type: selected.location_type as 'D' })} · Zona {selected.zone} · Sisi {selected.side} · Rak {selected.rack} — kapasitas {number(selected.capacity)} posisi item · {selected.slots.length} SKU ditempatkan · {selected.takeOut.length} take out</p>
      <div className="table-scroll"><table className="sku-table"><thead><tr><th>Ambalan</th><th>Urutan item</th><th>Produk / SKU</th><th>Kelompok</th><th className="number-cell">Sell out</th><th className="number-cell">Stok layout</th></tr></thead><tbody>
        {visible.map(slot => <tr key={`${slot.sku}-${slot.shelving}-${slot.itemPosition}`}><td className="whitespace-nowrap font-semibold">Ambalan {slot.shelving}</td><td className="whitespace-nowrap">{slot.itemPosition}</td><td className="product-cell"><div className="product-name" title={slot.name}>{shortName(slot.name)}</div><div className="sku-code">{slot.sku}</div></td><td><span className={`abc-badge ${GROUP_BADGE[slot.group]}`}>{slot.group}</span>{slot.noSellOut && <span className="ml-2 text-xs text-muted-foreground">tanpa sell out</span>}</td><td className="number-cell font-semibold">{number(slot.sellOutQty)}</td><td className="number-cell">{number(slot.layoutQty)}</td></tr>)}
        {!visible.length && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">Tidak ada SKU yang sesuai.</td></tr>}
      </tbody></table></div>
      <div className="table-footer"><span>{slots.length} SKU</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button><span>Halaman {currentPage} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button></div></div>
      {selected.takeOut.length > 0 && <div className="mt-5">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><PackageX size={16} className="text-primary" />Daftar take out — rak {selected.rack}</h3>
        <div className="table-scroll"><table className="sku-table"><thead><tr><th>Produk / SKU</th><th>Posisi saat ini</th><th className="number-cell">Stok layout</th><th>Alasan</th></tr></thead><tbody>
          {selected.takeOut.map(item => <tr key={item.sku}><td className="product-cell"><div className="product-name" title={item.name}>{shortName(item.name)}</div><div className="sku-code">{item.sku}</div></td><td className="whitespace-nowrap">Ambalan {item.shelving}{item.itemPosition != null ? ` · Item ${item.itemPosition}` : ''}</td><td className="number-cell font-semibold">{number(item.layoutQty)}</td><td className="text-xs text-muted-foreground">{item.reason}</td></tr>)}
        </tbody></table></div>
      </div>}
    </>}
  </section>;
}
