import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Download, Search, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { comboGroups, comboResultRows, comboSkuQtyRows, downloadComboMovesCsv, downloadComboResultCsv, planComboRelocation, skuPickCounts, type GroupStatus } from '@/lib/combo-relocation';
import { ComboRelocationHeatmap } from '@/components/combo-relocation-heatmap';
import { koliAisleKey, planKoli } from '@/lib/koli-plan';
import type { KoliSize } from '@/lib/koli-sizes';
import { fetchKoliSizes } from '@/lib/koli-size-sync';
import type { PackSize } from '@/lib/pack-sizes';
import { fetchPackSizes } from '@/lib/pack-sync';
import { capacityReport, DEFAULT_RACK_CONFIG, layoutShelfCounts, type RackConfig } from '@/lib/rack-capacity';
import { fetchRackConfig } from '@/lib/rack-config-sync';
import { RackConfigPanel } from '@/components/rack-config-panel';
import { brandOptions, SCOPES, type ComboDataset } from '@/lib/sku-combo';
import { fetchComboDataset } from '@/lib/sku-combo-sync';
import { fetchSharedRows } from '@/lib/sync';
import { locationLabel, number, shortName, zoneAisle, type LocationType, type WarehouseRow } from '@/lib/warehouse';

const PAGE = 10;
const statusTone: Record<GroupStatus, string> = { 'Dipindah': 'a', 'Sudah satu ambalan': 'b', 'Sebagian': 'c', 'Bentrok': 'c', 'Kurang dari 2 SKU di layout': 'c' };

function Pager({ page, count, total, onPage }: { page: number; count: number; total: number; onPage: (page: number) => void }) {
  return <div className="table-footer"><span>{total ? `${number((page - 1) * PAGE + 1)}–${number(Math.min(page * PAGE, total))}` : '0'} dari {number(total)}</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button><span>Halaman {page} dari {count}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={page >= count} onClick={() => onPage(page + 1)}><ChevronRight /></Button></div></div>;
}

/** Rekomendasi perpindahan SKU di Ringkasan: kombinasi yang sering dipicking bersama disatukan dalam satu ambalan Layout Gudang (simulasi). */
export function ComboRelocationSection({ summaryRows = [] }: { summaryRows?: WarehouseRow[] }) {
  const [layout, setLayout] = useState<WarehouseRow[] | null>(null);
  const [data, setData] = useState<ComboDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [brand, setBrand] = useState('all');
  const [scope, setScope] = useState<string>('Semua PO');
  const [view, setView] = useState<'moves' | 'groups'>('moves');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [packs, setPacks] = useState<PackSize[]>([]);
  const [sizes, setSizes] = useState<KoliSize[]>([]);
  const [rackConfig, setRackConfig] = useState<RackConfig>(DEFAULT_RACK_CONFIG);
  const [aisle, setAisle] = useState('all');
  const [selectedShelf, setSelectedShelf] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Ditunda sedikit agar Ringkasan tampil dulu; dataset kombinasi cukup besar.
    const timer = setTimeout(() => {
      Promise.all([fetchSharedRows('layout'), fetchComboDataset()])
        .then(([rows, combo]) => { if (!cancelled) { setLayout(rows); setData(combo); } })
        .catch(() => { if (!cancelled) setFailed(true); });
      // Data kapasitas: gagal dimuat tidak menghentikan rekomendasi, kapasitas hanya tampil "belum diisi".
      Promise.all([fetchPackSizes().catch(() => [] as PackSize[]), fetchKoliSizes().catch(() => [] as KoliSize[]), fetchRackConfig()])
        .then(([p, z, c]) => { if (!cancelled) { setPacks(p); setSizes(z); setRackConfig(c); } });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, []);

  const brands = useMemo(() => data ? brandOptions(data).filter(b => b !== 'Semua brand') : [], [data]);
  const plan = useMemo(() => {
    if (!layout || !data) return null;
    const groups = comboGroups(data, scope, brand);
    // SKU aktif = ada qty di Kombinasi SKU (cakupan terpilih) atau ada sell out di Ringkasan; sisanya ke rak paling akhir.
    const active = new Set([...comboSkuQtyRows(data, scope), ...summaryRows].filter(row => row.qty > 0).map(row => row.sku));
    return planComboRelocation(layout, groups, skuPickCounts(data, scope), { active, brand });
  }, [layout, data, scope, brand, summaryRows]);

  const layoutShelves = useMemo(() => layoutShelfCounts(layout ?? []), [layout]);
  // Koli = qty Kombinasi SKU (cakupan terpilih) ÷ 30 hari ÷ pcs per koli; di bawah isi satu koli = keranjang.
  const koliSlots = useMemo(() => plan && data ? planKoli(plan.after, comboSkuQtyRows(data, scope), packs) : [], [plan, data, scope, packs]);
  const resultRows = useMemo(() => {
    if (!plan || !layout?.length || !koliSlots.length) return [];
    return comboResultRows(layout, plan, koliSlots, capacityReport(koliSlots, sizes, rackConfig, layoutShelves));
  }, [plan, layout, koliSlots, sizes, rackConfig, layoutShelves]);
  const overShelves = useMemo(() => new Set(resultRows.filter(r => r.shelfStatus === 'Tidak layak').map(r => r.shelfKey)).size, [resultRows]);
  const toBack = useMemo(() => (plan?.outcomes ?? []).filter(o => o.kind === 'Ke rak akhir').length, [plan]);
  const aisles = useMemo(() => [...new Set((layout ?? []).map(koliAisleKey))].sort(), [layout]);
  const shownResult = useMemo(() => aisle === 'all' ? resultRows : resultRows.filter(r => koliAisleKey(layout![r.slot]!) === aisle), [resultRows, aisle, layout]);
  const aisleLabel = (key: string) => { const [type, letter] = key.split('|'); return `${locationLabel({ location_type: type as LocationType })} · Zona ${zoneAisle(letter)}`; };

  const q = search.trim().toLowerCase();
  const moves = useMemo(() => (plan?.moves ?? []).filter(m => !q || m.sku.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.from.toLowerCase().includes(q) || m.to.toLowerCase().includes(q)), [plan, q]);
  const groups = useMemo(() => (plan?.results ?? []).filter(r => !q || r.group.label.toLowerCase().includes(q) || r.group.skus.some(s => s.toLowerCase().includes(q)) || r.shelf.toLowerCase().includes(q)).sort((a, b) => Number(a.status === 'Kurang dari 2 SKU di layout') - Number(b.status === 'Kurang dari 2 SKU di layout')), [plan, q]);
  const list = view === 'moves' ? moves : groups;
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE));
  const safePage = Math.min(page, pageCount);
  const counts = useMemo(() => {
    const out = { total: 0, done: 0, moved: 0, partial: 0 };
    for (const r of plan?.results ?? []) { if (r.status === 'Kurang dari 2 SKU di layout') continue; out.total++; if (r.status === 'Sudah satu ambalan') out.done++; else if (r.status === 'Dipindah') out.moved++; else out.partial++; }
    return out;
  }, [plan]);

  return (
    <section className="ranking-section" id="kombinasi-rekomendasi">
      <div className="ranking-toolbar">
        <div><h2 className="section-title">Rekomendasi perpindahan dari Kombinasi SKU</h2><p className="section-caption">SKU yang sering dipicking bersama disatukan dalam satu ambalan · SKU tanpa kombinasi/sell out ke rak paling akhir · posisi dari Layout Gudang · hanya dalam merek yang sama</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={brand} onValueChange={value => { setBrand(value); setPage(1); }}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Merek kombinasi"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>
          <Select value={scope} onValueChange={value => { setScope(value); setPage(1); }}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Cakupan PO"><SelectValue /></SelectTrigger><SelectContent>{SCOPES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          <Button variant="outline" size="sm" disabled={!plan?.moves.length} onClick={() => plan && downloadComboMovesCsv(plan.moves)}><Download />Unduh CSV</Button>
        </div>
      </div>

      {failed && <p className="py-8 text-center text-sm text-muted-foreground">Data Layout Gudang atau Kombinasi SKU gagal dimuat. Muat ulang halaman.</p>}
      {!failed && !plan && <p className="py-8 text-center text-sm text-muted-foreground">Memuat Kombinasi SKU dan Layout Gudang…</p>}
      {plan && !layout?.length && <p className="py-8 text-center text-sm text-muted-foreground">Layout Gudang masih kosong. Unggah data di tab Layout Gudang agar posisi rak bisa dibaca.</p>}

      {plan && !!layout?.length && <>
        <div className="metrics">
          {[
            { label: 'Kombinasi dianalisis', value: number(counts.total), foot: 'Pareto 80% + pasangan afinitas, ≥2 SKU ada di layout' },
            { label: 'Sudah satu ambalan', value: number(counts.done), foot: 'Tidak perlu dipindah' },
            { label: 'Perlu dipindah', value: number(counts.moved + counts.partial), foot: `${number(counts.partial)} hanya sebagian bisa disatukan` },
            { label: 'SKU berpindah', value: number(plan.moves.length), foot: `${number(toBack)} SKU tanpa kombinasi/sell out ke rak paling akhir` },
          ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><Shuffle size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
        </div>

        <RackConfigPanel config={rackConfig} slots={koliSlots} layoutShelves={layoutShelves} onSaved={setRackConfig} />

        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-sm font-semibold">Heatmap Before → After</h3><p className="text-xs text-muted-foreground">Before = Layout Gudang saat ini · After = hasil rekomendasi · semua ambalan ditampilkan, termasuk yang sudah satu ambalan dan yang tidak termasuk. Klik ambalan untuk detail per posisi.</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={aisle} onValueChange={value => { setAisle(value); setSelectedShelf(null); }}><SelectTrigger className="w-52 bg-card text-xs" aria-label="Lorong heatmap"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua lorong</SelectItem>{aisles.map(a => <SelectItem key={a} value={a}>{aisleLabel(a)}</SelectItem>)}</SelectContent></Select>
              <Button size="sm" disabled={!shownResult.length} onClick={() => downloadComboResultCsv(shownResult, aisle === 'all' ? 'hasil-perpindahan-kombinasi.csv' : `hasil-perpindahan-${aisle.replace('|', '')}.csv`)}><Download />Unduh hasil (koordinat + kapasitas)</Button>
            </div>
          </div>
          <ComboRelocationHeatmap layout={layout} rows={shownResult} aisle={aisle} selected={selectedShelf} onSelect={setSelectedShelf} />
          <p className="data-note">Koli = qty SKU di Kombinasi SKU ({scope}) ÷ 30 hari (rak diisi untuk 1 hari) ÷ pcs per koli, dibulatkan ke atas; jika di bawah isi satu koli dihitung 1 keranjang. Kapasitas dihitung di koordinat After menurut Master Rack Configuration; SKU tanpa ukuran koli memakai ukuran default 26 × 18 × 16 cm. SKU yang tidak ada di kombinasi maupun sell out ditukar ke rak paling akhir (nomor rak terbesar, ambalan 1 terakhir) dalam merek dan lorong yang sama.{overShelves > 0 && <> <strong>{number(overShelves)} ambalan</strong> melebihi kapasitas setelah rekomendasi (ditandai ⚠).</>}</p>
          {!packs.length && <p className="data-note">Pcs per koli belum diisi, jadi koli belum bisa dihitung. Isi di tab Pcs per Koli.</p>}
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button size="sm" variant={view === 'moves' ? 'default' : 'outline'} onClick={() => { setView('moves'); setPage(1); }}>Daftar perpindahan ({number(moves.length)})</Button>
            <Button size="sm" variant={view === 'groups' ? 'default' : 'outline'} onClick={() => { setView('groups'); setPage(1); }}>Per kombinasi ({number(groups.length)})</Button>
          </div>
          <label className="search-box"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari SKU, nama atau koordinat" placeholder="Cari SKU, nama, koordinat…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
        </div>

        {view === 'moves' ? (
          <div className="table-scroll"><table className="sku-table"><thead><tr><th>Produk / SKU</th><th>Merek</th><th>Dari</th><th /><th>Ke</th><th>Alasan</th></tr></thead><tbody>
            {moves.slice((safePage - 1) * PAGE, safePage * PAGE).map(m => <tr key={`${m.sku}-${m.from}`}>
              <td className="product-cell"><div className="product-name" title={m.name}>{shortName(m.name)}</div><div className="sku-code">{m.sku}</div></td>
              <td className="text-xs">{m.brand}</td><td className="font-mono text-xs">{m.from}</td><td><ArrowRight size={14} className="text-muted-foreground" /></td><td className="font-mono text-xs font-semibold text-primary">{m.to}</td>
              <td className="text-xs"><div>{m.reason}</div>{m.group && <div className="text-muted-foreground" title={m.group}>{shortName(m.group)}</div>}</td>
            </tr>)}
            {!moves.length && <tr><td colSpan={6} className="py-10 text-center text-muted-foreground">Tidak ada SKU yang perlu dipindah.</td></tr>}
          </tbody></table></div>
        ) : (
          <div className="table-scroll"><table className="sku-table"><thead><tr><th>Kombinasi</th><th className="number-cell">PO</th><th>Sumber</th><th>Ambalan tujuan</th><th>Status</th></tr></thead><tbody>
            {groups.slice((safePage - 1) * PAGE, safePage * PAGE).map(r => <tr key={`${r.group.key}-${r.location}`}>
              <td className="product-cell">
                <div className="product-name" title={r.group.label}>{shortName(r.group.label)}</div>
                <div className="mt-1 space-y-0.5 text-xs">{r.members.map(m => <div key={m.sku} className="text-muted-foreground"><span className="sku-code">{m.sku}</span> · {m.from}{m.to !== m.from && <> → <strong className="text-primary">{m.to}</strong></>}{m.note && <em> · {m.note}</em>}</div>)}</div>
              </td>
              <td className="number-cell font-semibold">{number(r.group.po)}</td>
              <td className="text-xs">{r.group.source}<div className="text-muted-foreground">{r.group.brand}</div></td>
              <td className="font-mono text-xs">{r.shelf || '—'}{r.location && <div className="font-sans text-muted-foreground">{locationLabel({ location_type: r.location as LocationType })}</div>}</td>
              <td><span className={`abc-badge ${statusTone[r.status]}`}>{r.status}</span></td>
            </tr>)}
            {!groups.length && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">Tidak ada kombinasi yang sesuai.</td></tr>}
          </tbody></table></div>
        )}
        <Pager page={safePage} count={pageCount} total={list.length} onPage={setPage} />
        <p className="data-note">Simulasi saja — data Layout Gudang tidak berubah. Kombinasi diproses dari PO terbesar; ambalan tujuan = ambalan yang sudah memuat anggota kombinasi terbanyak. SKU di ambalan tujuan yang ditukar adalah SKU merek sama yang paling jarang dipicking. Kombinasi yang sudah disatukan dikunci agar tidak tergeser kombinasi berikutnya. Display, Storage dan Promotion tidak dicampur.</p>
      </>}
    </section>
  );
}
