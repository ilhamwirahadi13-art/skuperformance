import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, PackageX, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { locationLabel, number, shortName, type WarehouseRow } from '@/lib/warehouse';
import { heatLevel } from '@/lib/racks';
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

/** Pengelompokan lorong sama seperti heatmap Ringkasan/Layout: huruf awal zona, Y zona N & P jadi satu. */
function relocationGroups(relocations: RackRelocation[]) {
  const map = new Map<string, RackRelocation[]>();
  for (const rack of relocations) {
    const zoneLetter = (rack.zone ?? '').charAt(0).toUpperCase();
    const key = rack.location_type === 'Y' && (zoneLetter === 'N' || zoneLetter === 'P') ? 'Y-NP' : `${rack.location_type}-${zoneLetter}`;
    const list = map.get(key);
    if (list) list.push(rack);
    else map.set(key, [rack]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, racks]) => {
      const zones = [...new Set(racks.map(rack => rack.zone))].sort((a, b) => a.localeCompare(b));
      const prefix = key.slice(key.indexOf('-') + 1);
      const label = key === 'Y-NP' ? 'N & P' : zones.length > 1 ? `${prefix} (${zones[0]}–${zones[zones.length - 1]})` : zones[0] ?? '';
      const location = locationLabel({ location_type: racks[0]?.location_type as 'D' });
      return { key, racks, zones, label, location };
    });
}

/** Heatmap rak per lorong: baris = zona × sisi, kolom = nomor rak, warna = total sell out SKU yang ditempatkan. */
function RelocationHeatmap({ racks, location, selectedKey, onSelect }: { racks: RackRelocation[]; location: string; selectedKey: string | undefined; onSelect: (key: string) => void }) {
  const rowKeys = [...new Set(racks.map(rack => `${rack.zone}-${rack.side}`))].sort((a, b) => a.localeCompare(b));
  const rackNumbers = [...new Set(racks.map(rack => rack.rack))].sort((a, b) => a - b);
  const sellOut = (rack: RackRelocation) => rack.slots.reduce((sum, slot) => sum + slot.sellOutQty, 0);
  const maxSellOut = Math.max(0, ...racks.map(sellOut));
  return <div className="rack-heatmap table-scroll"><table className="heatmap-table"><caption className="sr-only">Heatmap sell out rekomendasi per rak</caption><thead><tr><th>Zona / Sisi</th>{rackNumbers.map(rack => <th key={rack}>{rack}</th>)}</tr></thead><tbody>{rowKeys.map(rowKey => {
    const [zone, side] = rowKey.split('-');
    return <tr key={rowKey}><th>Zona {zone} · Sisi {side}</th>{rackNumbers.map(rackNumber => {
      const rack = racks.find(item => item.zone === zone && item.side === side && item.rack === rackNumber);
      if (!rack) return <td key={rackNumber}><span className="text-muted-foreground">—</span></td>;
      const value = sellOut(rack);
      return <td key={rackNumber}><Button variant="ghost" className={`heat-cell rack-map-cell heat-${heatLevel(value, maxSellOut)}`} aria-label={`Rekomendasi ${location} zona ${zone} sisi ${side} rak ${rackNumber}`} aria-pressed={selectedKey === rack.key} onClick={() => onSelect(rack.key)}><span>{number(value)}</span><span className="rack-map-brands">{rack.slots.length} SKU{rack.takeOut.length ? ` · ${rack.takeOut.length} take out` : ''}</span></Button></td>;
    })}</tr>;
  })}</tbody></table></div>;
}

function RackRecommendationTable({ rack, location, groupFilter, search }: { rack: RackRelocation; location: string; groupFilter: string; search: string }) {
  const [page, setPage] = useState(1);
  const slots = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rack.slots.filter(slot =>
      (groupFilter === 'all' || slot.group === groupFilter) &&
      (!query || `${slot.name} ${slot.sku}`.toLowerCase().includes(query)));
  }, [rack, groupFilter, search]);
  const pageCount = Math.max(1, Math.ceil(slots.length / 15));
  const currentPage = Math.min(page, pageCount);
  const visible = slots.slice((currentPage - 1) * 15, currentPage * 15);
  return <>
    <p className="mb-3 text-xs text-muted-foreground">{location} · Zona {rack.zone} · Sisi {rack.side} · Rak {rack.rack} — kapasitas {number(rack.capacity)} posisi item · {rack.slots.length} SKU ditempatkan · {rack.takeOut.length} take out</p>
    <div className="table-scroll"><table className="sku-table"><thead><tr><th>Ambalan</th><th>Urutan item</th><th>Produk / SKU</th><th>Kelompok</th><th className="number-cell">Sell out</th><th className="number-cell">Stok layout</th></tr></thead><tbody>
      {visible.map(slot => <tr key={`${slot.sku}-${slot.shelving}-${slot.itemPosition}`}><td className="whitespace-nowrap font-semibold">Ambalan {slot.shelving}</td><td className="whitespace-nowrap">{slot.itemPosition}</td><td className="product-cell"><div className="product-name" title={slot.name}>{shortName(slot.name)}</div><div className="sku-code">{slot.sku}</div></td><td><span className={`abc-badge ${GROUP_BADGE[slot.group]}`}>{slot.group}</span>{slot.noSellOut && <span className="ml-2 text-xs text-muted-foreground">tanpa sell out</span>}</td><td className="number-cell font-semibold">{number(slot.sellOutQty)}</td><td className="number-cell">{number(slot.layoutQty)}</td></tr>)}
      {!visible.length && <tr><td colSpan={6} className="py-8 text-center text-muted-foreground">Tidak ada SKU yang sesuai.</td></tr>}
    </tbody></table></div>
    <div className="table-footer"><span>{slots.length} SKU</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button><span>Halaman {currentPage} dari {pageCount}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button></div></div>
    {rack.takeOut.length > 0 && <div className="mt-5">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><PackageX size={16} className="text-primary" />Daftar take out — rak {rack.rack}</h3>
      <div className="table-scroll"><table className="sku-table"><thead><tr><th>Produk / SKU</th><th>Posisi saat ini</th><th className="number-cell">Stok layout</th><th>Alasan</th></tr></thead><tbody>
        {rack.takeOut.map(item => <tr key={item.sku}><td className="product-cell"><div className="product-name" title={item.name}>{shortName(item.name)}</div><div className="sku-code">{item.sku}</div></td><td className="whitespace-nowrap">Ambalan {item.shelving}{item.itemPosition != null ? ` · Item ${item.itemPosition}` : ''}</td><td className="number-cell font-semibold">{number(item.layoutQty)}</td><td className="text-xs text-muted-foreground">{item.reason}</td></tr>)}
      </tbody></table></div>
    </div>}
  </>;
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
  const groups = useMemo(() => relocationGroups(relocations), [relocations]);

  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  const [groupFilter, setGroupFilter] = useState('all');
  const [search, setSearch] = useState('');

  if (error) return <section className="rack-section"><p className="py-8 text-sm text-muted-foreground">Gagal memuat data Ringkasan dan Layout Gudang. Coba segarkan halaman.</p></section>;
  if (!summaryRows || !layoutRows) return <section className="rack-section"><p className="py-8 text-sm text-muted-foreground">Memuat data Ringkasan dan Layout Gudang…</p></section>;
  if (!layoutRows.length) return <section className="rack-section"><h2 className="section-title mb-3">Rekomendasi perpindahan SKU</h2><p className="py-8 text-sm text-muted-foreground">Layout Gudang masih kosong — unggah data layout terlebih dahulu di tab Layout Gudang.</p></section>;

  return <section className="rack-section" aria-label="Rekomendasi perpindahan SKU">
    <div className="ranking-toolbar"><div><h2 className="section-title">Rekomendasi perpindahan SKU</h2><p className="section-caption">Kelompok dari Pareto Ringkasan (Tertinggi &gt; Menengah &gt; Terendah) · ambalan 3 &gt; 4 &gt; 2, Terendah di ambalan 1 · satu posisi item satu SKU · klik rak di heatmap untuk melihat rekomendasinya</p></div><div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" aria-label="Unduh rekomendasi sebagai CSV" onClick={() => downloadRecommendations(relocations)}><Download />Unduh rekomendasi</Button>
      <Button variant="outline" size="sm" aria-label="Unduh daftar take out sebagai CSV" onClick={() => downloadTakeOut(relocations)}><PackageX />Unduh take out</Button>
    </div></div>
    <div className="metrics">
      <div className="metric"><div className="metric-label">Rak ditinjau</div><div className="metric-value">{number(stats.racks)}</div><div className="metric-foot">Mengikuti struktur Layout Gudang</div></div>
      <div className="metric"><div className="metric-label">SKU ditempatkan</div><div className="metric-value">{number(stats.placed)}</div><div className="metric-foot">Tertinggi {number(stats.byGroup.Tertinggi)} · Menengah {number(stats.byGroup.Menengah)} · Terendah {number(stats.byGroup.Terendah)}</div></div>
      <div className="metric"><div className="metric-label">SKU take out</div><div className="metric-value">{number(stats.takeOut)}</div><div className="metric-foot">{number(stats.takeOutQty)} unit tanpa sell out / rak penuh</div></div>
    </div>
    <div className="ranking-toolbar mt-5"><div className="flex flex-wrap items-center gap-2">
      <Select value={groupFilter} onValueChange={setGroupFilter}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Kelompok SKU"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua kelompok</SelectItem><SelectItem value="Tertinggi">Tertinggi</SelectItem><SelectItem value="Menengah">Menengah</SelectItem><SelectItem value="Terendah">Terendah</SelectItem></SelectContent></Select>
    </div><label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk atau SKU" placeholder="Cari produk atau SKU…" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
    {groups.map(group => {
      const selected = group.racks.find(rack => rack.key === selectedByGroup[group.key]) ?? group.racks[0];
      return <div key={group.key} className="rack-section mt-6" aria-label={`${group.location} zona ${group.label}`}>
        <div className="ranking-toolbar"><div><h3 className="section-title">{group.location} · Zona {group.label}</h3><p className="section-caption">Warna mengikuti total sell out SKU yang direkomendasikan di rak</p></div></div>
        <RelocationHeatmap racks={group.racks} location={group.location} selectedKey={selected?.key} onSelect={key => setSelectedByGroup(previous => ({ ...previous, [group.key]: key }))} />
        <div className="heat-legend"><span>Sell out rendah</span>{[0, 1, 2, 3, 4].map(level => <i key={level} className={`heat-${level}`} />)}<span>Tinggi</span><span className="ml-auto">{group.racks.length} lokasi rak</span></div>
        {selected && <div className="rack-detail"><RackRecommendationTable rack={selected} location={group.location} groupFilter={groupFilter} search={search} /></div>}
      </div>;
    })}
  </section>;
}
