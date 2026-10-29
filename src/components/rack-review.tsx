import { useMemo, useState } from 'react';
import { Boxes, ChevronLeft, ChevronRight, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { type WarehouseRow, locationLabel, number, percent, shortName } from '@/lib/warehouse';
import { type PromotionAisleRow, type RackReview, heatLevel, promotionAisleGrid, rackReviewGroups, rackShelfItems, reviewRacks, storageRackGrid } from '@/lib/racks';

// Popup daftar SKU di sebuah rak — muncul langsung di kotak rak yang diklik.
function RackSkuPopover({ rack, location, children }: { rack: RackReview; location: string; children: React.ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent className="w-72 p-0" align="center" side="top">
      <div className="border-b border-border px-3 py-2">
        <p className="text-xs font-semibold">{location} · Zona {rack.zone} · Sisi {rack.side} · Rak {rack.rack}</p>
        <p className="text-xs text-muted-foreground">{number(rack.qty)} unit · {rack.products.length} SKU</p>
      </div>
      <ul className="max-h-56 overflow-y-auto p-1">
        {rack.products.map(product => <li key={product.sku} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-secondary">
          <span className="min-w-0">
            <span className="block truncate" title={product.name}>{shortName(product.name)}</span>
            <span className="sku-code">{product.sku}</span>
          </span>
          <span className="shrink-0 text-right font-semibold text-primary">{number(product.qty)}</span>
        </li>)}
        {!rack.products.length && <li className="px-2 py-3 text-center text-xs text-muted-foreground">Belum ada SKU di rak ini.</li>}
      </ul>
    </PopoverContent>
  </Popover>;
}

// Heatmap urutan item: baris = tingkatan rak (shelving), kolom = urutan item (angka terakhir koordinat).
// Klik sel memunculkan SKU yang menempati posisi itu; nomor posisi yang kosong tetap tampil sebagai celah.
function ItemSequenceHeatmap({ rack, location }: { rack: RackReview; location: string }) {
  const shelves = useMemo(() => rackShelfItems(rack.rows), [rack.rows]);
  const maxColumn = Math.max(0, ...shelves.flatMap(shelf => shelf.items.map(item => item.column)));
  const maxCell = Math.max(0, ...shelves.flatMap(shelf => shelf.items.map(item => item.qty)));
  if (!maxColumn) return null;
  return <div className="table-scroll"><table className="heatmap-table"><caption className="sr-only">Heatmap urutan item per tingkatan rak</caption><thead><tr><th>Tingkat / Urutan item</th>{Array.from({ length: maxColumn }, (_, i) => <th key={i}>{i + 1}</th>)}</tr></thead><tbody>{shelves.map(shelf => <tr key={shelf.level}><th>Tingkat {shelf.level}</th>{Array.from({ length: maxColumn }, (_, i) => {
    const column = i + 1;
    const cell = shelf.items.find(item => item.column === column);
    const label = cell?.position === null ? 'posisi tidak diketahui' : `urutan item ${cell?.position ?? column}`;
    return <td key={column}>{cell ? <Popover>
      <PopoverTrigger asChild><Button variant="ghost" className={`heat-cell heat-${heatLevel(cell.qty, maxCell)}`} aria-label={`Tingkat ${shelf.level} ${label}: ${number(cell.qty)} unit`}>{number(cell.qty)}</Button></PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="center" side="top">
        <div className="border-b border-border px-3 py-2">
          <p className="text-xs font-semibold">{location} · Zona {rack.zone} · Sisi {rack.side} · Rak {rack.rack} · Tingkat {shelf.level} · {cell.position === null ? 'Posisi tidak diketahui' : `Item ${cell.position}`}</p>
          <p className="text-xs text-muted-foreground">{number(cell.qty)} unit · {cell.products.length} SKU</p>
        </div>
        <ul className="max-h-56 overflow-y-auto p-1">
          {cell.products.map(product => <li key={product.sku} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-secondary">
            <span className="min-w-0"><span className="block truncate" title={product.name}>{shortName(product.name)}</span><span className="sku-code">{product.sku}</span></span>
            <span className="shrink-0 text-right font-semibold text-primary">{number(product.qty)}</span>
          </li>)}
          {!cell.products.length && <li className="px-2 py-3 text-center text-xs text-muted-foreground">Belum ada SKU di posisi ini.</li>}
        </ul>
      </PopoverContent>
    </Popover> : <span className="text-muted-foreground">—</span>}</td>;
  })}</tr>)}</tbody></table></div>;
}

// Tata letak Promotion Storage: zona N & P dalam satu lorong, tiap baris 7 rak dipecah 3 (kiri) + 4 (kanan), mengular.
function PromotionAisleMap({ rows, racks, side, location, maxRack, selectedKey, onSelect }: {
  rows: PromotionAisleRow[]; racks: RackReview[]; side: string; location: string; maxRack: number; selectedKey: string | undefined; onSelect: (key: string) => void;
}) {
  const cell = (zone: string, rackNumber: number | null, j: number) => {
    if (!rackNumber) return <td key={j} />;
    const rack = racks.find(item => item.side === side && item.zone.toUpperCase() === zone && item.rack === rackNumber);
    return <td key={j}><div className="flex flex-col items-center gap-0.5"><span className="text-[10px] text-muted-foreground">{zone}{side}-{rackNumber}</span>{rack ? <RackSkuPopover rack={rack} location={location}><Button variant="ghost" className={`heat-cell rack-map-cell heat-${heatLevel(rack.qty, maxRack)}`} aria-label={`Review ${location} zona ${rack.zone} sisi ${side} rak ${rackNumber}`} aria-pressed={selectedKey === rack.key} onClick={() => onSelect(rack.key)}><span>{number(rack.qty)}</span><span className="rack-map-brands">{rack.brands.length ? rack.brands.join(' · ') : 'Belum ada merek'}</span></Button></RackSkuPopover> : <span className="text-muted-foreground">—</span>}</div></td>;
  };
  return <table className="heatmap-table"><caption className="sr-only">Tata letak rak Promotion Storage sisi {side}</caption><tbody>{rows.map((line, i) => {
    const firstOfZone = i === 0 || rows[i - 1]?.zone !== line.zone;
    const zoneSpan = rows.filter(item => item.zone === line.zone).length;
    return <tr key={i}>{firstOfZone && <th rowSpan={zoneSpan} className="align-middle">Zona {line.zone}</th>}{line.left.map((num, j) => cell(line.zone, num, j))}<td className="rack-map-gap" />{line.right.map((num, j) => cell(line.zone, num, j + 3))}</tr>;
  })}</tbody></table>;
}

export function RackReviewSection({ rows, fullDataset = rows, layoutOnly = false }: { rows: WarehouseRow[]; fullDataset?: WarehouseRow[]; layoutOnly?: boolean }) {
  const groups = useMemo(() => rackReviewGroups(rows), [rows]);
  return <section id="racks" className="rack-section"><h2 className="section-title mb-5">{layoutOnly ? 'Heatmap stok gudang' : 'Review per rak'}</h2>{groups.length ? groups.map(group => <RackLocationReview key={group.key} rows={group.rows} zoneLabel={group.label} fullDataset={fullDataset} layoutOnly={layoutOnly} />) : <p className="py-8 text-sm text-muted-foreground">Tidak ada data rak untuk pilihan ini.</p>}</section>;
}

function RackLocationReview({ rows, zoneLabel, fullDataset, layoutOnly }: { rows: WarehouseRow[]; zoneLabel: string; fullDataset: WarehouseRow[]; layoutOnly: boolean }) {
  const { racks, levels, maxRack, maxShelf } = useMemo(() => {
    const racks = reviewRacks(rows, fullDataset);
    return { racks, levels: [...new Set(rows.map(row => row.shelving))].sort((a, b) => b - a), maxRack: Math.max(0, ...racks.map(rack => rack.qty)), maxShelf: Math.max(0, ...racks.flatMap(rack => rack.shelves.map(shelf => shelf.qty))) };
  }, [rows, fullDataset]);
  const zone = rows[0]?.zone ?? '';
  // Kelompok heatmap bisa berisi Display (D) dan Promotion Display (L) — satu heatmap berlabel Display.
  const types = new Set(rows.map(row => row.location_type ?? 'D'));
  const location = types.size === 1 ? locationLabel({ location_type: [...types][0] ?? 'D' }) : 'Display';
  const [side, setSide] = useState('all');
  const [selectedKey, setSelectedKey] = useState(racks[0]?.key ?? '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  // Tiga tingkat review dalam satu grup bertab agar halaman tidak memanjang ke bawah.
  const [view, setView] = useState<'rak' | 'ambalan' | 'urutan'>('rak');
  const shown = racks.filter(rack => side === 'all' || rack.side === side);
  const selected = shown.find(rack => rack.key === selectedKey) ?? shown[0];
  const rackNumbers = [...new Set(shown.map(rack => rack.rack))].sort((a, b) => a - b);
  const sides = ['R', 'L'].filter(value => shown.some(rack => rack.side === value));
  const promoGrid = useMemo(() => promotionAisleGrid(rows), [rows]);
  const grid = promoGrid ? null : storageRackGrid(rows[0]?.location_type === 'L' ? 'D' : rows[0]?.location_type, zone, Math.max(0, ...rackNumbers));
  const products = selected?.products.filter(product => `${product.name} ${product.sku}`.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const pageCount = Math.max(1, Math.ceil(products.length / 10));
  const currentPage = Math.min(page, pageCount);
  const pickRack = (key: string) => { setSelectedKey(key); setSearch(''); setPage(1); };
  const topShelf = selected ? [...selected.shelves].sort((a, b) => b.qty - a.qty)[0] : undefined;
  return <section className="rack-section" aria-label={`${location} zona ${zoneLabel}`}>
    <div className="ranking-toolbar"><div><h2 className="section-title">{location} · Zona {zoneLabel}</h2><p className="section-caption">Kuantitas per sisi, rak, dan ambalan · Zona {zoneLabel}</p></div><div className="flex flex-wrap gap-2">
      <Select value={side} onValueChange={value => { setSide(value); setSearch(''); setPage(1); }}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Sisi rak"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua sisi</SelectItem><SelectItem value="R">Sisi R</SelectItem><SelectItem value="L">Sisi L</SelectItem></SelectContent></Select>
    </div></div>
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Tingkat review heatmap">
      <Button variant={view === 'rak' ? 'secondary' : 'ghost'} size="sm" role="tab" aria-selected={view === 'rak'} onClick={() => setView('rak')}>Review rak</Button>
      <Button variant={view === 'ambalan' ? 'secondary' : 'ghost'} size="sm" role="tab" aria-selected={view === 'ambalan'} onClick={() => setView('ambalan')}>Review ambalan</Button>
      <Button variant={view === 'urutan' ? 'secondary' : 'ghost'} size="sm" role="tab" aria-selected={view === 'urutan'} onClick={() => setView('urutan')}>Review urutan item</Button>
    </div>
    {view === 'rak' && (promoGrid ? <div className="rack-heatmap table-scroll space-y-4">{sides.map(value => <div key={value}><h3 className="mb-2 text-sm font-semibold">Sisi {value} · Tata letak rak</h3><PromotionAisleMap rows={promoGrid} racks={shown} side={value} location={location} maxRack={maxRack} selectedKey={selected?.key} onSelect={pickRack} /></div>)}</div> : grid ? <div className="rack-heatmap table-scroll space-y-4">{sides.map(value => <div key={value}><h3 className="mb-2 text-sm font-semibold">Sisi {value} · Tata letak rak</h3><table className="heatmap-table"><caption className="sr-only">Tata letak rak sisi {value}</caption><tbody>{grid.map((line, i) => <tr key={i}><th>Baris {i + 1}</th>{line.map((rackNumber, j) => {
      const rack = rackNumber ? shown.find(item => item.side === value && item.rack === rackNumber) : undefined;
      return <td key={j}>{rackNumber ? <div className="flex flex-col items-center gap-0.5"><span className="text-[10px] text-muted-foreground">Rak {rackNumber}</span>{rack ? <RackSkuPopover rack={rack} location={location}><Button variant="ghost" className={`heat-cell rack-map-cell heat-${heatLevel(rack.qty, maxRack)}`} aria-label={`Review ${location} zona ${rack.zone} sisi ${value} rak ${rackNumber}`} aria-pressed={selected?.key === rack.key} onClick={() => pickRack(rack.key)}><span>{number(rack.qty)}</span><span className="rack-map-brands">{rack.brands.length ? rack.brands.join(' · ') : 'Belum ada merek'}</span></Button></RackSkuPopover> : <span className="text-muted-foreground">—</span>}</div> : null}</td>;
    })}</tr>)}</tbody></table></div>)}</div> : <div className="rack-heatmap table-scroll"><table className="heatmap-table"><caption className="sr-only">Total kuantitas setiap rak</caption><thead><tr><th>Sisi / Rak</th>{rackNumbers.map(rack => <th key={rack}>{rack}</th>)}</tr></thead><tbody>{sides.map(value => <tr key={value}><th>Sisi {value}</th>{rackNumbers.map(rackNumber => {
      const rack = shown.find(item => item.side === value && item.rack === rackNumber);
      return <td key={rackNumber}>{rack ? <RackSkuPopover rack={rack} location={location}><Button variant="ghost" className={`heat-cell rack-map-cell heat-${heatLevel(rack.qty, maxRack)}`} aria-label={`Review ${location} zona ${rack.zone} sisi ${value} rak ${rackNumber}`} aria-pressed={selected?.key === rack.key} onClick={() => pickRack(rack.key)}><span>{number(rack.qty)}</span><span className="rack-map-brands">{rack.brands.length ? rack.brands.join(' · ') : 'Belum ada merek'}</span></Button></RackSkuPopover> : <span className="text-muted-foreground">—</span>}</td>;
    })}</tr>)}</tbody></table></div>)}
    <div className="heat-legend"><span>Kuantitas rendah</span>{[0, 1, 2, 3, 4].map(level => <i key={level} className={`heat-${level}`} />)}<span>Tinggi</span><span className="ml-auto">{shown.length} lokasi rak</span></div>
    {selected && !layoutOnly && <div className="rack-detail">
      <div className="rack-detail-heading"><div><div className="flex items-center gap-2 text-primary"><Boxes size={18} /><h3 className="section-title">{location} · Zona {selected.zone} · Sisi {selected.side} · Rak {selected.rack}</h3></div><p className="section-caption">{percent(selected.contribution)} dari total kuantitas seluruh gudang</p></div><Select value={selected.key} onValueChange={pickRack}><SelectTrigger className="w-44 bg-card text-xs" aria-label="Pilih rak untuk review"><SelectValue /></SelectTrigger><SelectContent>{[...shown].sort((a, b) => a.side.localeCompare(b.side) || a.rack - b.rack).map(rack => <SelectItem key={rack.key} value={rack.key}>Sisi {rack.side} · Rak {rack.rack}</SelectItem>)}</SelectContent></Select></div>
      <div className="rack-stats"><div><span>Total kuantitas</span><strong>{number(selected.qty)} <small>unit</small></strong></div><div><span>SKU unik di rak</span><strong>{selected.products.length} <small>SKU</small></strong></div><div><span>SKU aktif / nol</span><strong>{selected.active} <small>/ {selected.zero}</small></strong></div><div><span>Ambalan terbesar</span><strong>{topShelf?.level ?? '—'} <small>· {percent(topShelf?.contribution ?? 0)}</small></strong></div></div>
      <div className="my-4 flex flex-wrap items-center gap-2 text-xs" aria-label="Merek di rak"><span className="font-semibold">Merek di rak:</span>{selected.brands.length ? selected.brands.map(brand => <span key={brand} className="rounded border border-border bg-secondary px-2 py-1 text-secondary-foreground">{brand}</span>) : <span className="text-muted-foreground">Belum ada merek</span>}</div>
      <div className="rack-review-copy"><p>{selected.products[0] && <><strong>{shortName(selected.products[0].name)}</strong> menjadi kontributor terbesar di rak ini: <strong>{number(selected.products[0].qty)} unit</strong> ({percent(selected.products[0].contribution)} dari kuantitas rak).</>}</p></div>
      <div className="ranking-toolbar mt-5"><h4 className="text-sm font-semibold">Produk di rak</h4><label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari produk di rak" placeholder="Cari produk di rak…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label></div>
      <div className="table-scroll"><table className="sku-table"><thead><tr><th>Produk / SKU</th><th>Ambalan</th><th className="number-cell">Kuantitas ↓</th><th className="number-cell">% dari rak</th></tr></thead><tbody>{products.slice((currentPage - 1) * 10, currentPage * 10).map(product => <tr key={product.sku}><td className="product-cell"><div className="product-name" title={product.name}>{shortName(product.name)}</div><div className="sku-code">{product.sku}</div></td><td className="whitespace-nowrap">{[...new Set(selected.rows.filter(row => row.sku === product.sku).map(row => row.shelving))].sort((a, b) => a - b).join(', ')}</td><td className="number-cell font-semibold">{number(product.qty)}</td><td className="number-cell text-primary">{percent(product.contribution)}</td></tr>)}{!products.length && <tr><td colSpan={4} className="py-8 text-center text-muted-foreground">Tidak ada produk yang sesuai.</td></tr>}</tbody></table></div>
      <div className="table-footer"><span>{products.length} SKU di rak</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Produk rak sebelumnya" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button><span>{currentPage} / {pageCount}</span><Button variant="outline" size="icon" aria-label="Produk rak berikutnya" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button></div></div>
    </div>}
    {view === 'urutan' && (selected ? <div className="rack-detail">
      <div className="rack-detail-heading"><div><div className="flex items-center gap-2 text-primary"><Boxes size={18} /><h3 className="section-title">{location} · Zona {selected.zone} · Sisi {selected.side} · Rak {selected.rack}</h3></div><p className="section-caption">Tingkatan rak × urutan item dari angka terakhir koordinat · klik kotak untuk melihat SKU di posisi itu</p></div><Select value={selected.key} onValueChange={pickRack}><SelectTrigger className="w-44 bg-card text-xs" aria-label="Pilih rak untuk review urutan item"><SelectValue /></SelectTrigger><SelectContent>{[...shown].sort((a, b) => a.side.localeCompare(b.side) || a.rack - b.rack).map(rack => <SelectItem key={rack.key} value={rack.key}>Sisi {rack.side} · Rak {rack.rack}</SelectItem>)}</SelectContent></Select></div>
      <ItemSequenceHeatmap rack={selected} location={location} />
    </div> : <p className="py-8 text-sm text-muted-foreground">Tidak ada rak untuk pilihan ini.</p>)}
    {view === 'ambalan' && <div className="rack-level-grids">{sides.map(value => <div key={value}><h3 className="mb-3 text-sm font-semibold">Sisi {value} · Rincian ambalan</h3>{grid ? <div className="space-y-4">{grid.map((line, i) => <div key={i} className="table-scroll"><table className="heatmap-table"><caption className="sr-only">Rincian ambalan sisi {value} baris {i + 1}</caption><thead><tr><th>Ambalan / Rak · Baris {i + 1}</th>{line.map((rackNumber, j) => <th key={j}>{rackNumber ?? ''}</th>)}</tr></thead><tbody>{levels.map(level => <tr key={level}><th>Ambalan {level}</th>{line.map((rackNumber, j) => {
      const rack = rackNumber ? shown.find(item => item.side === value && item.rack === rackNumber) : undefined;
      const qty = rack?.shelves.find(shelf => shelf.level === level)?.qty ?? 0;
      return <td key={j}>{rackNumber ? (rack ? <RackSkuPopover rack={rack} location={location}><Button variant="ghost" className={`heat-cell heat-${heatLevel(qty, maxShelf)}`} aria-label={`Review sisi ${value} rak ${rackNumber} ambalan ${level}: ${number(qty)} unit`} onClick={() => pickRack(rack.key)}>{number(qty)}</Button></RackSkuPopover> : <Button variant="ghost" className={`heat-cell heat-${heatLevel(qty, maxShelf)}`} disabled aria-label={`Rak ${rackNumber} kosong`}>{number(qty)}</Button>) : null}</td>;
    })}</tr>)}</tbody></table></div>)}</div> : <div className="table-scroll"><table className="heatmap-table"><thead><tr><th>Ambalan / Rak</th>{rackNumbers.map(rack => <th key={rack}>{rack}</th>)}</tr></thead><tbody>{levels.map(level => <tr key={level}><th>Ambalan {level}</th>{rackNumbers.map(rackNumber => {
      const rack = shown.find(item => item.side === value && item.rack === rackNumber);
      const qty = rack?.shelves.find(shelf => shelf.level === level)?.qty ?? 0;
      return <td key={rackNumber}>{rack ? <RackSkuPopover rack={rack} location={location}><Button variant="ghost" className={`heat-cell heat-${heatLevel(qty, maxShelf)}`} aria-label={`Review sisi ${value} rak ${rackNumber} ambalan ${level}: ${number(qty)} unit`} onClick={() => pickRack(rack.key)}>{number(qty)}</Button></RackSkuPopover> : <Button variant="ghost" className={`heat-cell heat-${heatLevel(qty, maxShelf)}`} disabled aria-label={`Rak ${rackNumber} kosong`}>{number(qty)}</Button>}</td>;
    })}</tr>)}</tbody></table></div>}</div>)}</div>}
  </section>;
}