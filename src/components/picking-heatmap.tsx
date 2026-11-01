import { useEffect, useMemo, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RackReviewSection } from '@/components/rack-review';
import { comboSkuQtyRows } from '@/lib/combo-relocation';
import { pickingRows } from '@/lib/picking-heatmap';
import { SCOPES, type ComboDataset } from '@/lib/sku-combo';
import { fetchComboDataset } from '@/lib/sku-combo-sync';
import type { WarehouseRow } from '@/lib/warehouse';

/** Layout Gudang: heatmap yang sama persis dengan heatmap stok, tetapi isinya pcs yang dipicking dari Kombinasi SKU. Hanya baca. */
export function PickingHeatmapSection({ rows, fullDataset }: { rows: WarehouseRow[]; fullDataset: WarehouseRow[] }) {
  const [data, setData] = useState<ComboDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [scope, setScope] = useState<string>('Semua PO');
  useEffect(() => {
    let cancelled = false;
    fetchComboDataset().then(combo => { if (!cancelled) setData(combo); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  const picked = useMemo(() => new Map(data ? comboSkuQtyRows(data, scope).map(row => [row.sku, row.qty]) : []), [data, scope]);
  const fullPicking = useMemo(() => pickingRows(fullDataset, picked), [fullDataset, picked]);
  const scopedPicking = useMemo(() => pickingRows(rows, picked, fullDataset), [rows, picked, fullDataset]);

  return (
    <div className="mt-8 border-t border-border pt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-xs text-muted-foreground">Heatmap picking: posisi rak sama dengan Layout Gudang, angka = pcs yang dipicking per bulan dari Kombinasi SKU (SKU di beberapa lokasi dibagi rata).</p>
        <div className="space-y-2"><p className="text-xs font-medium">Cakupan PO</p><Select value={scope} onValueChange={setScope}><SelectTrigger className="w-40 bg-card text-xs" aria-label="Cakupan PO picking"><SelectValue /></SelectTrigger><SelectContent>{SCOPES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
      </div>
      {failed && <p className="py-6 text-sm text-destructive">Data Kombinasi SKU gagal dimuat. Muat ulang halaman.</p>}
      {!failed && !data && <p className="py-6 text-sm text-muted-foreground">Memuat data picking dari Kombinasi SKU…</p>}
      {data && <RackReviewSection key={`picking-${scope}-${rows.length}`} rows={scopedPicking} fullDataset={fullPicking} layoutOnly title="Heatmap picking" />}
    </div>
  );
}
