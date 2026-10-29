import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, CheckCircle2, CircleDashed, ClipboardCheck, Download, Play, Sparkles, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RackLocationReview } from '@/components/rack-review';
import { fetchSharedRows } from '@/lib/sync';
import { downloadRowsCsv, number, percent, shortName, type WarehouseRow } from '@/lib/warehouse';
import { afterRows, optimizeAisle, CLASS_LABEL, type AisleResult, type SkuClass } from '@/lib/optimize';
import { rackReviewGroups } from '@/lib/racks';

type Status = 'draft' | 'review' | 'approved' | 'rejected';
const STATUS_LABEL: Record<Status, string> = { draft: 'Draft', review: 'Menunggu Review', approved: 'Disetujui', rejected: 'Ditolak' };

/** Panel Smart Rack Optimization: simulasi penataan ulang SKU per lorong tanpa mengubah data aktual. */
export function SmartRackPanel({ layoutRows }: { layoutRows: WarehouseRow[] }) {
  const [summaryRows, setSummaryRows] = useState<WarehouseRow[]>([]);
  const [summaryReady, setSummaryReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const shared = await fetchSharedRows('summary');
        if (!cancelled) { setSummaryRows(shared); setSummaryReady(true); }
      } catch {
        if (!cancelled) setSummaryReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const groups = useMemo(() => rackReviewGroups(layoutRows), [layoutRows]);
  const [aisleKey, setAisleKey] = useState<string>('');
  const group = groups.find(item => item.key === aisleKey) ?? groups[0];
  useEffect(() => { setPicked([]); setResult(null); setStatus('draft'); }, [group?.key]);

  const [picked, setPicked] = useState<number[]>([]);
  const [result, setResult] = useState<AisleResult | null>(null);
  const [status, setStatus] = useState<Status>('draft');
  const [brandFilter, setBrandFilter] = useState('all');
  const [rackFilter, setRackFilter] = useState('all');
  const [shelfFilter, setShelfFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');

  const singleBrand = (group ? new Set(group.rows.map(row => row.brand).filter(Boolean)).size : 0) <= 1;
  const rackOptions = useMemo(() => group ? [...new Set(group.rows.map(row => row.rack))].sort((a, b) => a - b) : [], [group]);

  function run() {
    if (!group) return;
    if (!summaryRows.length) { toast.error('Data Ringkasan kosong — unggah data penjualan di tab Ringkasan dulu.'); return; }
    const classes = new Map<string, import('@/lib/optimize').SkuInfo>();
    // Klasifikasi dihitung sekali dari data Ringkasan penuh.
    import('@/lib/optimize').then(() => {});
    const { classifySkus } = require('@/lib/optimize') as typeof import('@/lib/optimize');
    const classMap = classifySkus(summaryRows, layoutRows);
    classMap.forEach((value, key) => classes.set(key, value));
    const next = optimizeAisle({ key: group.key, label: group.label, rows: group.rows, classes, manualFastRacks: singleBrand ? picked : undefined });
    setResult(next);
    setStatus('draft');
    setBrandFilter('all'); setRackFilter('all'); setShelfFilter('all'); setClassFilter('all');
  }

  const filteredMoves = useMemo(() => {
    if (!result) return [];
    return result.moves.filter(move =>
      (brandFilter === 'all' || move.brand === brandFilter) &&
      (rackFilter === 'all' || move.toRack === Number(rackFilter)) &&
      (shelfFilter === 'all' || move.toShelving === Number(shelfFilter)) &&
      (classFilter === 'all' || move.skuClass === classFilter)
    );
  }, [result, brandFilter, rackFilter, shelfFilter, classFilter]);

  if (!layoutRows.length) return null;
  const movedCount = result?.moves.filter(move => move.moved).length ?? 0;
  const distanceDelta = result ? result.distanceBefore - result.distanceAfter : 0;

  return (
    <section className="ranking-section" id="smart-rack" aria-label="Smart Rack Optimization">
      <div className="ranking-toolbar">
        <div>
          <h2 className="section-title flex items-center gap-2"><Sparkles size={18} className="text-primary" />Smart Rack Optimization</h2>
          <p className="section-caption">Simulasi penataan SKU per lorong berdasarkan stok terjual dari Ringkasan · tidak mengubah data aktual</p>
        </div>
        {result && <span className={`abc-badge ${status === 'approved' ? 'a' : status === 'rejected' ? 'c' : 'b'}`}>{STATUS_LABEL[status]}</span>}
      </div>

      <div className="filters border-b border-border mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <p className="text-xs font-medium">Lorong</p>
            <Select value={group?.key ?? ''} onValueChange={setAisleKey}>
              <SelectTrigger className="w-56 bg-card text-xs" aria-label="Pilih lorong"><SelectValue /></SelectTrigger>
              <SelectContent>{groups.map(item => <SelectItem key={item.key} value={item.key}>{item.key.startsWith('Y') ? 'Promotion Storage' : item.key.startsWith('S') ? 'Storage' : 'Display'} · Zona {item.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {group && singleBrand && (
            <div className="space-y-2">
              <p className="text-xs font-medium">Rak Fast Moving (satu brand — pilih manual)</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilihan rak Fast Moving">
                {rackOptions.map(rack => (
                  <Button key={rack} size="sm" variant={picked.includes(rack) ? 'secondary' : 'outline'} className="h-8 px-2.5 text-xs"
                    onClick={() => setPicked(picked.includes(rack) ? picked.filter(item => item !== rack) : [...picked, rack].sort((a, b) => a - b))}>
                    Rak {rack}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {group && !singleBrand && <p className="pb-2 text-xs text-muted-foreground">Lorong multi-brand — rak Fast Moving ditentukan otomatis agar kelompok Fast antarbrand berdekatan.</p>}
          <Button size="sm" onClick={run} disabled={!summaryReady}><Play />Jalankan optimasi</Button>
        </div>
      </div>

      {result && (
        <>
          <div className="metrics mb-4">
            {(['fast', 'medium', 'slow', 'nostock'] as SkuClass[]).map(skuClass => (
              <div className="metric" key={skuClass}>
                <div className="metric-label">{CLASS_LABEL[skuClass]}</div>
                <div className="metric-value">{number(result.counts[skuClass])}</div>
                <div className="metric-foot">SKU di lorong ini</div>
              </div>
            ))}
            <div className="metric">
              <div className="metric-label">Slot terpakai</div>
              <div className="metric-value">{number(result.usedSlots)}<span className="text-base font-normal text-muted-foreground"> / {number(result.slots.length)}</span></div>
              <div className="metric-foot">{number(result.slots.length - result.usedSlots)} slot tersisa · rak Fast: {result.fastRacks.map(rack => `Rak ${rack}`).join(', ')}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Estimasi jarak picking</div>
              <div className="metric-value">{distanceDelta > 0 ? `−${number(distanceDelta)}` : number(distanceDelta)}</div>
              <div className="metric-foot">Estimasi (nomor rak) — sebelum {number(result.distanceBefore)} → sesudah {number(result.distanceAfter)}</div>
            </div>
          </div>

          {result.shortage > 0 && (
            <div className="data-note mb-4"><XCircle size={13} className="mt-0.5 shrink-0" /><p>{result.shortageSuggestion} Penempatan tidak dipaksakan — kelebihan SKU Fast ditempatkan di rak terdekat berikutnya.</p></div>
          )}

          <div className="grid gap-4 lg:grid-cols-2 mb-4">
            <div className="min-w-0">
              <h3 className="section-title text-sm mb-2">Before — susunan saat ini</h3>
              <RackLocationReview rows={group!.rows} zoneLabel={result.label} fullDataset={layoutRows} layoutOnly />
            </div>
            <div className="min-w-0">
              <h3 className="section-title text-sm mb-2">After — rekomendasi (simulasi)</h3>
              <RackLocationReview rows={afterRows(result, layoutRows)} zoneLabel={result.label} fullDataset={layoutRows} layoutOnly structureRows={group!.rows} />
            </div>
          </div>

          <div className="ranking-toolbar">
            <div>
              <h3 className="section-title text-sm">Perpindahan SKU</h3>
              <p className="section-caption">{number(movedCount)} SKU berpindah · {number(result.moves.length - movedCount)} tetap</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={brandFilter} onValueChange={setBrandFilter}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Filter merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{result.brands.map(brand => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}</SelectContent></Select>
              <Select value={rackFilter} onValueChange={setRackFilter}><SelectTrigger className="w-28 bg-card text-xs" aria-label="Filter rak"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua rak</SelectItem>{result.rackOptions.map(rack => <SelectItem key={rack} value={String(rack)}>Rak {rack}</SelectItem>)}</SelectContent></Select>
              <Select value={shelfFilter} onValueChange={setShelfFilter}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Filter ambalan"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua ambalan</SelectItem>{[3, 2, 4, 1].map(level => <SelectItem key={level} value={String(level)}>Ambalan {level}</SelectItem>)}</SelectContent></Select>
              <Select value={classFilter} onValueChange={setClassFilter}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Filter kelas SKU"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua kelas</SelectItem>{(['fast', 'medium', 'slow', 'nostock'] as SkuClass[]).map(skuClass => <SelectItem key={skuClass} value={skuClass}>{CLASS_LABEL[skuClass]}</SelectItem>)}</SelectContent></Select>
              <Button variant="outline" size="sm" onClick={() => downloadRowsCsv(afterRows(result, layoutRows), `smart-rack-${result.key}.csv`)}><Download />Unduh CSV</Button>
            </div>
          </div>

          <div className="table-scroll">
            <table className="sku-table">
              <thead><tr><th>Produk / SKU</th><th>Merek</th><th>Kelas</th><th>Lokasi awal</th><th></th><th>Lokasi tujuan</th><th>Alasan</th></tr></thead>
              <tbody>
                {filteredMoves.map(move => (
                  <tr key={move.sku} data-moved={move.moved || undefined}>
                    <td className="product-cell"><div className="product-name" title={move.name}>{shortName(move.name)}</div><div className="sku-code">{move.sku}</div></td>
                    <td className="text-xs">{move.brand}</td>
                    <td><span className={`abc-badge ${move.skuClass === 'fast' ? 'a' : move.skuClass === 'medium' ? 'b' : 'c'}`}>{CLASS_LABEL[move.skuClass]}</span></td>
                    <td className="text-xs">{move.from}</td>
                    <td>{move.moved ? <ArrowRight size={14} className="text-primary" /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                    <td className="text-xs font-medium">{move.to}</td>
                    <td className="text-xs text-muted-foreground">{move.reason}</td>
                  </tr>
                ))}
                {!filteredMoves.length && <tr><td colSpan={7} className="py-10 text-center text-muted-foreground">Tidak ada SKU yang sesuai filter.</td></tr>}
              </tbody>
            </table>
          </div>

          {result.unassigned.length > 0 && (
            <div className="mt-4 border-l-2 border-destructive bg-secondary p-4">
              <p className="text-sm font-semibold">Unassigned — No Stock ({number(result.unassigned.length)} SKU)</p>
              <p className="mt-1 text-xs text-muted-foreground">Slot diperlukan untuk Fast/Medium Moving. SKU ini tetap di database dan layout fisik — perpindahan aktual memerlukan proses & persetujuan terpisah.</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {result.unassigned.map(info => <span key={info.sku} className="rounded-md border border-border bg-card px-2 py-1 text-xs" title={info.name}>{info.sku}</span>)}
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <span className="text-xs font-medium text-muted-foreground">Status simulasi:</span>
            <Button size="sm" variant="outline" disabled={status !== 'draft'} onClick={() => setStatus('review')}><ClipboardCheck />Ajukan review</Button>
            <Button size="sm" variant="outline" disabled={status !== 'review'} onClick={() => { setStatus('approved'); toast.success('Rekomendasi disetujui. Penerapan aktual ke layout memerlukan proses terpisah — data gudang tidak diubah otomatis.'); }}><CheckCircle2 />Setujui</Button>
            <Button size="sm" variant="outline" disabled={status !== 'review'} onClick={() => setStatus('rejected')}><XCircle />Tolak</Button>
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CircleDashed size={13} />Simulasi — data aktual tidak berubah</span>
          </div>
        </>
      )}
    </section>
  );
}
