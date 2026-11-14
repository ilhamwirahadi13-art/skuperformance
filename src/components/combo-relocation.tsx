import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Download, Search, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SellOutControls } from '@/components/sell-out-controls';
import { useSellOutSettings } from '@/hooks/use-sell-out-settings';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { buildComboPlan, comboResultRows, downloadComboMovesCsv, downloadComboResultCsv, downloadMissingExcel, missingRows, type GroupStatus } from '@/lib/combo-relocation';
import { ComboRelocationHeatmap } from '@/components/combo-relocation-heatmap';
import { koliAisleKey } from '@/lib/koli-plan';
import type { ComboResultRow } from '@/lib/combo-relocation';
import type { KoliSize } from '@/lib/koli-sizes';
import { fetchKoliSizes } from '@/lib/koli-size-sync';
import type { PackSize } from '@/lib/pack-sizes';
import { fetchPackSizes } from '@/lib/pack-sync';
import { DEFAULT_RACK_CONFIG, type RackConfig } from '@/lib/rack-capacity';
import { fetchRackConfig } from '@/lib/rack-config-sync';
import { RackConfigPanel } from '@/components/rack-config-panel';
import { brandOptions, SCOPES, type ComboDataset } from '@/lib/sku-combo';
import { fetchComboDataset } from '@/lib/sku-combo-sync';
import { fetchSharedRows } from '@/lib/sync';
import { physicalLocationLabel, number, shortName, zoneAisle, type WarehouseRow } from '@/lib/warehouse';

const PAGE = 10;
const statusTone: Record<GroupStatus, string> = { 'Satu ambalan': 'a', 'Sebagian': 'b', 'Kurang dari 2 SKU di layout': 'c' };

function Pager({ page, count, total, onPage }: { page: number; count: number; total: number; onPage: (page: number) => void }) {
  return <div className="table-footer"><span>{total ? `${number((page - 1) * PAGE + 1)}–${number(Math.min(page * PAGE, total))}` : '0'} dari {number(total)}</span><div className="flex items-center gap-3"><Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button><span>Halaman {page} dari {count}</span><Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={page >= count} onClick={() => onPage(page + 1)}><ChevronRight /></Button></div></div>;
}

/** Rekomendasi perpindahan SKU di Ringkasan: kombinasi yang sering dipicking bersama disatukan dalam satu ambalan Layout Gudang (simulasi). */
export function ComboRelocationSection({ summaryRows: givenSummary, heatmapOnly = false }: { summaryRows?: WarehouseRow[]; heatmapOnly?: boolean }) {
  const { settings, save } = useSellOutSettings();
  // Di Layout Gudang hanya heatmap hasil yang tampil; sell out Ringkasan dibaca sendiri (hanya baca).
  const [ownSummary, setOwnSummary] = useState<WarehouseRow[]>([]);
  const summaryRows = givenSummary ?? ownSummary;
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
      if (!givenSummary) fetchSharedRows('summary').then(rows => { if (!cancelled) setOwnSummary(rows); }).catch(() => {});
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
  const built = useMemo(() => layout && data ? buildComboPlan({ layout, data, scope, brand, summaryRows, packs, sizes, config: rackConfig, sellOutSettings: settings }) : null, [layout, data, scope, brand, summaryRows, packs, sizes, rackConfig, settings]);
  const plan = built?.plan ?? null;
  const koliSlots = built?.koliSlots ?? [];
  const layoutShelves = built?.layoutShelves ?? new Map<string, number>();
  const resultRows = useMemo(() => plan ? comboResultRows(plan) : [], [plan]);
  const overShelves = useMemo(() => new Set(resultRows.filter(r => r.shelfStatus === 'Tidak layak').map(r => r.shelfKey)).size, [resultRows]);
  const toBack = useMemo(() => (plan?.units ?? []).filter(u => u.outcome === 'Ke rak akhir').length, [plan]);
  const unplaced = useMemo(() => resultRows.filter(r => r.kind === 'Tidak mendapat ambalan'), [resultRows]);
  const aisles = useMemo(() => [...new Set((layout ?? []).map(koliAisleKey))].sort(), [layout]);
  const shownResult = useMemo(() => aisle === 'all' ? resultRows : resultRows.filter(r => r.aisleKey === aisle), [resultRows, aisle]);
  const missing = useMemo(() => missingRows(shownResult), [shownResult]);
  const sapBySku = useMemo(() => new Map((data?.sku ?? []).filter(r => r.kode_sap).map(r => [r.sku, r.kode_sap])), [data]);
  const aisleLabel = (key: string) => { const [type, letter] = key.split('|'); return `${physicalLocationLabel(type)} · Zona ${zoneAisle(letter)}`; };

  // Hanya SKU yang ada di tab Kombinasi SKU yang ditampilkan sebagai perpindahan.
  const comboSkus = useMemo(() => new Set((data?.sku ?? []).map(r => r.sku)), [data]);
  const comboMoves = useMemo(() => (plan?.moves ?? []).filter(m => comboSkus.has(m.sku)), [plan, comboSkus]);
  const q = search.trim().toLowerCase();
  const moves = useMemo(() => comboMoves.filter(m => !q || m.sku.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.from.toLowerCase().includes(q) || m.to.toLowerCase().includes(q)), [comboMoves, q]);
  const groups = useMemo(() => (plan?.results ?? []).filter(r => !q || r.group.label.toLowerCase().includes(q) || r.group.skus.some(s => s.toLowerCase().includes(q)) || r.shelf.toLowerCase().includes(q)).sort((a, b) => Number(a.status === 'Kurang dari 2 SKU di layout') - Number(b.status === 'Kurang dari 2 SKU di layout')), [plan, q]);
  const list = view === 'moves' ? moves : groups;
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE));
  const safePage = Math.min(page, pageCount);
  const counts = useMemo(() => {
    const out = { total: 0, done: 0, partial: 0 };
    for (const r of plan?.results ?? []) { if (r.status === 'Kurang dari 2 SKU di layout') continue; out.total++; if (r.status === 'Satu ambalan') out.done++; else out.partial++; }
    return out;
  }, [plan]);

  return (
    <section className="ranking-section" id="kombinasi-rekomendasi">
      <div className="ranking-toolbar">
        <div><h2 className="section-title">{heatmapOnly ? 'Heatmap hasil Kombinasi SKU' : 'Rekomendasi perpindahan dari Kombinasi SKU'}</h2><p className="section-caption">{heatmapOnly ? 'Before = Layout Gudang saat ini · After = susunan hasil rekomendasi Kombinasi SKU · simulasi, data gudang tidak berubah' : <>1 SKU = 1 koordinat per zona · maks 6 koordinat per ambalan (keranjang maks 10) · kolian dahulu: 3 → 2 → 4 (bukan ambalan 1), satu rak penuh sebelum rak berikutnya · sell out rendah dan GWP / NJ / NFS: keranjang di semua ambalan yang masih kosong · kombinasi berdampingan · SKU tanpa kombinasi/sell out sebagai keranjang di rak paling akhir · Layout Gudang hanya untuk Before dan posisi rak/merek</>}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={brand} onValueChange={value => { setBrand(value); setPage(1); }}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Merek kombinasi"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brands.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>
          <Select value={scope} onValueChange={value => { setScope(value); setPage(1); }}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Cakupan PO"><SelectValue /></SelectTrigger><SelectContent>{SCOPES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          {!heatmapOnly && <Button variant="outline" size="sm" disabled={!plan?.moves.length} onClick={() => plan && downloadComboMovesCsv(plan.moves)}><Download />Unduh CSV</Button>}
        </div>
      </div>

      <SellOutControls settings={settings} onApply={value => { save(value); setSelectedShelf(null); setPage(1); }} />
      {failed && <p className="py-8 text-center text-sm text-muted-foreground">Data Layout Gudang atau Kombinasi SKU gagal dimuat. Muat ulang halaman.</p>}
      {!failed && !plan && <p className="py-8 text-center text-sm text-muted-foreground">Memuat Kombinasi SKU dan Layout Gudang…</p>}
      {plan && !layout?.length && <p className="py-8 text-center text-sm text-muted-foreground">Layout Gudang masih kosong. Unggah data di tab Layout Gudang agar posisi rak bisa dibaca.</p>}

      {plan && !!layout?.length && <>
        {!heatmapOnly && <div className="metrics">
          {[
            { label: 'Kombinasi dianalisis', value: number(counts.total), foot: 'Pareto 80% + pasangan afinitas, ≥2 SKU ada di layout' },
            { label: 'Kombinasi satu ambalan', value: number(counts.done), foot: `${number(counts.partial)} hanya sebagian bisa disatukan` },
            { label: 'SKU berpindah', value: number(plan.moves.length), foot: `${number(toBack)} SKU tanpa kombinasi/sell out ke rak paling akhir` },
            { label: 'Tidak mendapat ambalan', value: number(unplaced.length), foot: 'Semua ambalan sudah penuh (6 barang / 10 keranjang)' },
          ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}<span className="metric-icon"><Shuffle size={16} /></span></div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
        </div>}

        {!heatmapOnly && <RackConfigPanel config={rackConfig} slots={koliSlots} layoutShelves={layoutShelves} onSaved={setRackConfig} />}

        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-sm font-semibold">Heatmap Before → After</h3><p className="text-xs text-muted-foreground">Before = isi ambalan di Layout Gudang saat ini · After = susunan baru menurut kebutuhan koli (urutan item disusun ulang). Klik ambalan untuk detail Before dan After.</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={aisle} onValueChange={value => { setAisle(value); setSelectedShelf(null); }}><SelectTrigger className="w-52 bg-card text-xs" aria-label="Lorong heatmap"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua lorong</SelectItem>{aisles.map(a => <SelectItem key={a} value={a}>{aisleLabel(a)}</SelectItem>)}</SelectContent></Select>
              <Button size="sm" disabled={!shownResult.length} onClick={() => downloadComboResultCsv(shownResult, aisle === 'all' ? 'hasil-perpindahan-kombinasi.csv' : `hasil-perpindahan-${aisle.replace('|', '')}.csv`, sapBySku)}><Download />Unduh hasil</Button>
              <Button size="sm" variant="outline" disabled={!missing.noShelf.length && !missing.noSellOut.length} title="Excel: SKU yang tidak mendapat ambalan dan SKU tanpa sell out" onClick={() => void downloadMissingExcel(shownResult, aisle === 'all' ? 'sku-tanpa-ambalan-sell-out.xlsx' : `sku-tanpa-ambalan-sell-out-${aisle.replace('|', '')}.xlsx`, sapBySku)}><Download />Unduh Excel tanpa ambalan / sell out ({number(missing.noShelf.length + missing.noSellOut.length)})</Button>
            </div>
          </div>
          <ComboRelocationHeatmap layout={layout} rows={shownResult} aisle={aisle} selected={selectedShelf} onSelect={setSelectedShelf} />
          {unplaced.length > 0 && <UnplacedList rows={aisle === 'all' ? unplaced : unplaced.filter(r => r.aisleKey === aisle)} />}
          {!heatmapOnly && <p className="data-note">Sell out per hari = qty SKU di Kombinasi SKU ({scope}) ÷ {settings.days} hari. Di bawah 80% isi satu koli = 1 keranjang (qty sumber utuh, tidak dibagi hari maupun replenishment); 80–120% isi koli = 1 koli; sampai 2 koli = 2 koli; lebih dari 2 koli per hari ÷ {settings.replenishments} kali replenishment lalu ÷ pcs per koli, dibulatkan ke atas, minimal 2 koli (pembagi hari dan replenishment mengikuti isian di atas). Satu SKU hanya satu koordinat per zona: semua SKU kolian diberi tempat untuk 1 koli dahulu, kemudian jumlah koli ditambah di koordinat yang sama selama masih muat. Qty kolian = koli yang masuk × pcs per koli; boleh kurang dari kebutuhan sell out agar semua SKU kebagian. Qty keranjang termasuk NFS/GWP tetap utuh tanpa pembagi hari maupun replenishment. Maksimal 6 koordinat per ambalan koli dan 10 keranjang per ambalan keranjang; ambalan koli juga dibatasi panjang 190 cm. Kapasitas: panjang rak 190 cm ÷ L koli, lebar 60 cm ÷ P koli, jarak bersih ÷ T koli (Master Rack Configuration); SKU tanpa ukuran koli memakai 26 × 18 × 16 cm. Kolian tidak boleh di ambalan 1. Semua kolian diisi dahulu dengan urutan ambalan 3 → 2 → 4 di sisi R &amp; L, satu rak dipenuhkan sebelum rak berikutnya. Setelah kolian selesai, sell out rendah, SKU tanpa sell out dan GWP / NJ / NFS menggunakan keranjang pada semua ambalan yang masih tersedia, dengan preferensi 4 → 1 → 2 → 3 dan pengelompokan seri dari nama produk. Ambalan 1 hanya keranjang; semua SKU ikut ditempatkan selama kapasitas fisik masih cukup. Ambalan hadiah berisi GWP/NFS saja selama masih ada; setelah habis, sisa ruang boleh diisi SKU sell out rendah dengan jenis kemasan yang sama. Di lorong berisi beberapa merek, Fast Moving tiap merek dimulai dari rak yang berbatasan dengan merek lain (berdampingan) lalu menjauh ke belakang; koli dan keranjang tidak dicampur. SKU tanpa kombinasi maupun sell out dihitung keranjang dan diisi paling akhir; SKU yang ambalan mereknya penuh mendapat posisi kosong terdekat di zona yang sama, bila zona juga penuh tercantum di daftar Tidak mendapat ambalan.{overShelves > 0 && <> <strong>{number(overShelves)} ambalan</strong> melebihi kapasitas (ditandai ⚠).</>}</p>}
          {!packs.length && <p className="data-note">Pcs per koli belum diisi, jadi koli belum bisa dihitung. Isi di tab Pcs per Koli.</p>}
        </div>

        {!heatmapOnly && <>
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
              <td className="font-mono text-xs">{r.shelf || '—'}{r.location && <div className="font-sans text-muted-foreground">{physicalLocationLabel(r.location)}</div>}</td>
              <td><span className={`abc-badge ${statusTone[r.status]}`}>{r.status}</span></td>
            </tr>)}
            {!groups.length && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">Tidak ada kombinasi yang sesuai.</td></tr>}
          </tbody></table></div>
        )}
        <Pager page={safePage} count={pageCount} total={list.length} onPage={setPage} />
        <p className="data-note">Simulasi saja — data Layout Gudang tidak berubah. Kombinasi diproses dari PO terbesar dan anggotanya diisi berdampingan; SKU lain diurutkan dari yang paling sering dipicking. Display, Storage dan Promotion tidak dicampur.</p>
        </>}
      </>}
    </section>
  );
}

function UnplacedList({ rows }: { rows: ComboResultRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-4 rounded-md border bg-card p-3">
      <div className="mb-2 text-sm font-semibold">Tidak mendapat ambalan ({number(rows.length)} SKU)</div>
      <div className="table-scroll"><table className="sku-table"><thead><tr><th>Produk / SKU</th><th>Before</th><th className="number-cell">Kebutuhan (pcs)</th><th>Alasan</th></tr></thead><tbody>
        {rows.slice(0, 50).map(r => <tr key={`${r.sku}-${r.aisleKey}`}>
          <td className="product-cell"><div className="product-name" title={r.name}>{shortName(r.name)}</div><div className="sku-code">{r.sku}</div></td>
          <td className="font-mono text-xs">{r.before}</td>
          <td className="number-cell">{r.koliStatus === 'Koli' ? `${number(r.koli)} koli` : r.koliStatus === 'Keranjang' ? '1 krj' : '—'}<div className="text-xs text-muted-foreground">{number(r.comboQty)} pcs</div></td>
          <td className="text-xs">{r.reason}</td>
        </tr>)}
      </tbody></table></div>
      {rows.length > 50 && <p className="mt-2 text-xs text-muted-foreground">50 pertama ditampilkan; semuanya ada di Excel “Unduh Excel tanpa ambalan / sell out”.</p>}
    </div>
  );
}
