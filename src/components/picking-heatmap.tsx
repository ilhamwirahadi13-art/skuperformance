import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SellOutControls } from '@/components/sell-out-controls';
import { useSellOutSettings } from '@/hooks/use-sell-out-settings';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RackReviewSection } from '@/components/rack-review';
import { buildComboPlan, comboSkuQtyRows } from '@/lib/combo-relocation';
import type { KoliSize } from '@/lib/koli-sizes';
import { fetchKoliSizes } from '@/lib/koli-size-sync';
import type { PackSize } from '@/lib/pack-sizes';
import { fetchPackSizes } from '@/lib/pack-sync';
import { pickingAfterRows, pickingRows, primePickingShare } from '@/lib/picking-heatmap';
import { DEFAULT_RACK_CONFIG, type RackConfig } from '@/lib/rack-capacity';
import { fetchRackConfig } from '@/lib/rack-config-sync';
import { SCOPES, type ComboDataset } from '@/lib/sku-combo';
import { fetchComboDataset } from '@/lib/sku-combo-sync';
import { fetchSharedRows } from '@/lib/sync';
import { number, percent, type WarehouseRow } from '@/lib/warehouse';

type View = 'before' | 'after';

/**
 * Layout Gudang: heatmap picking yang sama persis dengan heatmap stok.
 * Before = posisi Layout Gudang saat ini, After = posisi hasil rekomendasi Kombinasi SKU; angka = pcs dipicking. Hanya baca.
 */
export function PickingHeatmapSection({ rows, fullDataset }: { rows: WarehouseRow[]; fullDataset: WarehouseRow[] }) {
  const { settings, save } = useSellOutSettings();
  const [data, setData] = useState<ComboDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [scope, setScope] = useState<string>('Semua PO');
  const [view, setView] = useState<View>('before');
  const [summary, setSummary] = useState<WarehouseRow[]>([]);
  const [packs, setPacks] = useState<PackSize[]>([]);
  const [sizes, setSizes] = useState<KoliSize[]>([]);
  const [rackConfig, setRackConfig] = useState<RackConfig>(DEFAULT_RACK_CONFIG);
  useEffect(() => {
    let cancelled = false;
    fetchComboDataset().then(combo => { if (!cancelled) setData(combo); }).catch(() => { if (!cancelled) setFailed(true); });
    // Data pendukung rekomendasi; gagal dimuat tidak menghentikan heatmap Before.
    Promise.all([fetchSharedRows('summary').catch(() => [] as WarehouseRow[]), fetchPackSizes().catch(() => [] as PackSize[]), fetchKoliSizes().catch(() => [] as KoliSize[]), fetchRackConfig().catch(() => DEFAULT_RACK_CONFIG)])
      .then(([s, p, z, c]) => { if (!cancelled) { setSummary(s); setPacks(p); setSizes(z); setRackConfig(c); } });
    return () => { cancelled = true; };
  }, []);

  const picked = useMemo(() => new Map(data ? comboSkuQtyRows(data, scope).map(row => [row.sku, row.qty]) : []), [data, scope]);
  const before = useMemo(() => ({ full: pickingRows(fullDataset, picked), shown: pickingRows(rows, picked, fullDataset) }), [fullDataset, rows, picked]);
  const plan = useMemo(() => data && fullDataset.length ? buildComboPlan({ layout: fullDataset, data, scope, summaryRows: summary, packs, sizes, config: rackConfig, sellOutSettings: settings }).plan : null, [data, fullDataset, scope, summary, packs, sizes, rackConfig, settings]);
  const after = useMemo(() => plan ? pickingAfterRows(plan.after, rows, picked) : null, [plan, rows, picked]);
  const diff = useMemo(() => {
    if (!plan || !after) return null;
    const skus = new Set(rows.map(row => row.sku));
    return {
      moved: plan.moves.filter(move => skus.has(move.sku)).length,
      unplaced: plan.units.filter(unit => !unit.slots.length && skus.has(unit.sku)).length,
      primeBefore: primePickingShare(before.shown),
      primeAfter: primePickingShare(after.shown),
    };
  }, [plan, after, rows, before]);

  const shown = view === 'after' && after ? after : before;
  const title = view === 'after' ? 'Heatmap picking · After (rekomendasi SKU)' : 'Heatmap picking · Before (Layout Gudang)';

  return (
    <div className="mt-8 border-t border-border pt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-xl text-xs text-muted-foreground">Before = posisi SKU di Layout Gudang sekarang · After = posisi hasil rekomendasi Kombinasi SKU. Angka = pcs yang dipicking per bulan (SKU di beberapa lokasi dibagi rata). Simulasi, data gudang tidak berubah.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2"><p className="text-xs font-medium">Tampilan</p><div className="flex gap-1" role="group" aria-label="Before atau After">
            <Button size="sm" variant={view === 'before' ? 'default' : 'outline'} aria-pressed={view === 'before'} onClick={() => setView('before')}>Before</Button>
            <Button size="sm" variant={view === 'after' ? 'default' : 'outline'} aria-pressed={view === 'after'} disabled={!after} onClick={() => setView('after')}>After</Button>
          </div></div>
          <div className="space-y-2"><p className="text-xs font-medium">Cakupan PO</p><Select value={scope} onValueChange={setScope}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Cakupan PO picking"><SelectValue /></SelectTrigger><SelectContent>{SCOPES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
        </div>
      </div>
      <SellOutControls settings={settings} onApply={save} />
      {diff && <div className="metrics mb-6">
        {[
          { label: 'SKU berpindah', value: number(diff.moved), foot: 'Posisi After berbeda dari Layout Gudang' },
          { label: 'Picking di ambalan 3 & 2', value: `${percent(diff.primeBefore * 100)} → ${percent(diff.primeAfter * 100)}`, foot: 'Before → After, dari total pcs dipicking' },
          { label: 'Tidak mendapat ambalan', value: number(diff.unplaced), foot: 'SKU yang tidak muat di After' },
        ].map(metric => <div className="metric" key={metric.label}><div className="metric-label">{metric.label}</div><div className="metric-value">{metric.value}</div><div className="metric-foot">{metric.foot}</div></div>)}
      </div>}
      {failed && <p className="py-6 text-sm text-destructive">Data Kombinasi SKU gagal dimuat. Muat ulang halaman.</p>}
      {!failed && !data && <p className="py-6 text-sm text-muted-foreground">Memuat data picking dari Kombinasi SKU…</p>}
      {data && <RackReviewSection key={`picking-${view}-${scope}-${rows.length}`} rows={shown.shown} fullDataset={shown.full} layoutOnly title={title} />}
    </div>
  );
}
