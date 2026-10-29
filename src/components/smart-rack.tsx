import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, CheckCircle2, CircleDashed, ClipboardCheck, Download, MapPin, Play, RotateCcw, Save, Settings2, Sparkles, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RackLocationReview } from '@/components/rack-review';
import { fetchSharedRows } from '@/lib/sync';
import { downloadRowsCsv, number, shortName, type WarehouseRow } from '@/lib/warehouse';
import { afterRows, applyStructure, beforeRows, buildSlots, classifySkus, rackStructure, relayoutScope, structureRows, structureUnitKey, type ClassRackPlan, optimizeAisle, CLASS_LABEL, type AisleResult, type SkuClass, type SkuPins, type StructureOverrides } from '@/lib/optimize';
import { rackReviewGroups } from '@/lib/racks';

type Status = 'draft' | 'review' | 'approved' | 'rejected';
const STATUS_LABEL: Record<Status, string> = { draft: 'Draft', review: 'Menunggu Review', approved: 'Disetujui', rejected: 'Ditolak' };
const CLASSES: SkuClass[] = ['fast', 'medium', 'slow', 'nostock'];
const aisleName = (key: string, label: string) => `${key.startsWith('Y') ? 'Promotion Storage' : key.startsWith('S') ? 'Storage' : 'Display'} · Zona ${label}`;

/** Panel Smart Rack Optimization: simulasi penataan ulang SKU untuk semua lorong tanpa mengubah data aktual. */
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

  // Zona yang tidak ada di Ringkasan tidak ikut relayout After.
  const scope = useMemo(() => relayoutScope(layoutRows, summaryRows), [layoutRows, summaryRows]);
  const groups = useMemo(() => rackReviewGroups(scope.included), [scope]);
  const [aisleKey, setAisleKey] = useState<string>('all');
  const group = aisleKey === 'all' ? undefined : groups.find(item => item.key === aisleKey);

  // Rencana rak per kelas per merek (berlaku di semua lorong). Default sesuai aturan Wardah dari pengguna.
  const [plans, setPlans] = useState<Record<string, ClassRackPlan>>({ Wardah: { fast: [4, 5, 6], medium: [3, 2, 1], slow: [7, 8, 9, 10] } });
  const [pickBrand, setPickBrand] = useState('Wardah');
  const [results, setResults] = useState<AisleResult[] | null>(null);
  const [status, setStatus] = useState<Status>('draft');
  const [brandFilter, setBrandFilter] = useState('all');
  const [rackFilter, setRackFilter] = useState('all');
  const [shelfFilter, setShelfFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');

  const scopeBrands = useMemo(() => [...new Set(scope.included.map(row => row.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [scope]);
  const activeBrand = scopeBrands.includes(pickBrand) ? pickBrand : scopeBrands[0] ?? '';
  const plan: ClassRackPlan = plans[activeBrand] ?? { fast: [], medium: [], slow: [] };
  const rackOptions = useMemo(() => [...new Set((group?.rows ?? scope.included).map(row => row.rack))].sort((a, b) => a - b), [group, scope]);
  const brandRacks = useMemo(() => new Set((group?.rows ?? scope.included).filter(row => row.brand === activeBrand).map(row => row.rack)), [group, scope, activeBrand]);
  // Klik menambah rak sesuai urutan klik (urutan = urutan pengisian); satu rak hanya untuk satu kelas.
  const toggleRack = (tier: keyof ClassRackPlan, rack: number) => {
    const has = plan[tier].includes(rack);
    const next: ClassRackPlan = { fast: plan.fast.filter(item => item !== rack), medium: plan.medium.filter(item => item !== rack), slow: plan.slow.filter(item => item !== rack) };
    if (!has) next[tier] = [...next[tier], rack];
    setPlans({ ...plans, [activeBrand]: next });
  };
  const TIERS: [keyof ClassRackPlan, string][] = [['fast', 'Fast Moving'], ['medium', 'Medium Moving'], ['slow', 'Slow & No Stock']];

  // Setting manual struktur rak (simulasi): ubah jumlah ambalan dan urutan item per ambalan untuk rak tertentu.
  const [structure, setStructure] = useState<StructureOverrides>({});
  const [unit, setUnit] = useState('');
  const [draft, setDraft] = useState<number[]>([]);
  const units = useMemo(() => {
    const map = new Map<string, WarehouseRow>();
    for (const row of group?.rows ?? []) if (!map.has(structureUnitKey(row))) map.set(structureUnitKey(row), row);
    return [...map.entries()].sort(([, a], [, b]) => a.zone.localeCompare(b.zone) || a.side.localeCompare(b.side) || a.rack - b.rack);
  }, [group]);
  const unitLabel = (key: string) => { const [, zone, side, rack] = key.split('|'); return `Zona ${zone} · Sisi ${side} · Rak ${rack}`; };
  const currentStructure = unit ? rackStructure(layoutRows, unit) : [];
  const pickUnit = (key: string) => { setUnit(key); setDraft(structure[key] ?? rackStructure(layoutRows, key)); };
  const setShelfCount = (count: number) => {
    const safe = Math.max(1, Math.min(10, Math.round(count) || 1));
    setDraft(Array.from({ length: safe }, (_, index) => draft[index] ?? draft[draft.length - 1] ?? 1));
  };
  const setPositions = (index: number, count: number) => setDraft(draft.map((value, i) => (i === index ? Math.max(1, Math.min(60, Math.round(count) || 1)) : value)));
  const saveStructure = () => {
    if (!unit || !draft.length) return;
    const next = { ...structure, [unit]: draft };
    setStructure(next);
    toast.success(`Setting ${unitLabel(unit)} disimpan: ${draft.length} ambalan.`);
    if (results) run({ structure: next });
  };
  const removeStructure = (key: string) => {
    const next = { ...structure };
    delete next[key];
    setStructure(next);
    if (key === unit) setDraft(rackStructure(layoutRows, key));
    if (results) run({ structure: next });
  };

  // Penempatan manual SKU (simulasi): pilih SKU lalu rak, ambalan dan urutan tujuannya.
  const [pins, setPins] = useState<SkuPins>({});
  const [pinSku, setPinSku] = useState('');
  const [pinUnit, setPinUnit] = useState('');
  const [pinShelf, setPinShelf] = useState('');
  const [pinPos, setPinPos] = useState('');
  const groupSkus = useMemo(() => {
    const map = new Map<string, WarehouseRow>();
    for (const row of group?.rows ?? []) if (!map.has(row.sku)) map.set(row.sku, row);
    return map;
  }, [group]);
  const pinRow = groupSkus.get(pinSku.trim());
  // Slot tujuan mengikuti struktur After (Layout Gudang + setting manual ambalan & urutan).
  const pinSlots = useMemo(() => (group && pinUnit ? applyStructure(buildSlots(group.rows), structure).filter(slot => structureUnitKey(slot) === pinUnit) : []), [group, pinUnit, structure]);
  const pinShelves = [...new Set(pinSlots.map(slot => slot.shelving))].sort((a, b) => b - a);
  const pinPositions = pinSlots.filter(slot => String(slot.shelving) === pinShelf).map(slot => slot.item_position).sort((a, b) => (a ?? 999) - (b ?? 999));
  const posValue = (position: number | null) => (position === null ? 'x' : String(position));
  const addPin = () => {
    if (!pinRow || !pinUnit || !pinShelf || !pinPos) return;
    const next: SkuPins = { ...pins, [pinRow.sku]: { unit: pinUnit, shelving: Number(pinShelf), position: pinPos === 'x' ? null : Number(pinPos) } };
    setPins(next);
    toast.success(`${pinRow.sku} ditempatkan manual di ${unitLabel(pinUnit)} · Ambalan ${pinShelf} · Urutan ${pinPos === 'x' ? '-' : pinPos}.`);
    setPinSku(''); setPinPos('');
    run({ pins: next });
  };
  const removePin = (sku: string) => {
    const next = { ...pins };
    delete next[sku];
    setPins(next);
    if (results) run({ pins: next });
  };

  function run(overrides: { structure?: StructureOverrides; pins?: SkuPins } = {}) {
    if (!summaryRows.length) { toast.error('Data Ringkasan kosong — unggah data penjualan di tab Ringkasan dulu.'); return; }
    // Klasifikasi dihitung dari data Ringkasan penuh (Pareto ABC yang sudah ada); semua lorong dioptimasi sekaligus.
    const classes = classifySkus(summaryRows, layoutRows);
    const structureOverride = overrides.structure ?? structure;
    const pinOverride = overrides.pins ?? pins;
    setResults(groups.map(item => {
      return optimizeAisle({ key: item.key, label: item.label, rows: item.rows, classes, brandClassRacks: plans, structure: structureOverride, pins: pinOverride });
    }));
    setStatus('draft');
    setBrandFilter('all'); setRackFilter('all'); setShelfFilter('all'); setClassFilter('all');
  }

  const shown = useMemo(() => (results ?? []).filter(result => aisleKey === 'all' || result.key === aisleKey), [results, aisleKey]);
  const soldDataset = useMemo(() => (results ?? []).flatMap(result => beforeRows(result)), [results]);
  const allMoves = useMemo(() => shown.flatMap(result => result.moves.map(move => ({ ...move, aisle: result.key }))), [shown]);
  const brandOptions = useMemo(() => [...new Set(shown.flatMap(result => result.brands))].sort((a, b) => a.localeCompare(b)), [shown]);
  const rackFilterOptions = useMemo(() => [...new Set(shown.flatMap(result => result.rackOptions))].sort((a, b) => a - b), [shown]);
  const filteredMoves = useMemo(() => allMoves.filter(move =>
    (brandFilter === 'all' || move.brand === brandFilter) &&
    (rackFilter === 'all' || move.toRack === Number(rackFilter)) &&
    (shelfFilter === 'all' || move.toShelving === Number(shelfFilter)) &&
    (classFilter === 'all' || move.skuClass === classFilter)
  ), [allMoves, brandFilter, rackFilter, shelfFilter, classFilter]);

  if (!layoutRows.length) return null;
  const counts = CLASSES.reduce((acc, skuClass) => ({ ...acc, [skuClass]: shown.reduce((sum, result) => sum + result.counts[skuClass], 0) }), {} as Record<SkuClass, number>);
  const usedSlots = shown.reduce((sum, result) => sum + result.usedSlots, 0);
  const totalSlots = shown.reduce((sum, result) => sum + result.slots.length, 0);
  const movedCount = allMoves.filter(move => move.moved).length;
  const unassigned = shown.flatMap(result => result.unassigned);
  const summarySkuCount = new Set(summaryRows.map(row => row.sku)).size;
  const shortages = shown.filter(result => result.shortage > 0);

  return (
    <section className="ranking-section" id="smart-rack" aria-label="Smart Rack Optimization">
      <div className="ranking-toolbar">
        <div>
          <h2 className="section-title flex items-center gap-2"><Sparkles size={18} className="text-primary" />Smart Rack Optimization</h2>
          <p className="section-caption">Simulasi semua lorong dari stok terjual Ringkasan · merek berkelompok di rak bersebelahan, kelompok Fast antarbrand berdekatan, Slow & No Stock paling akhir · tidak mengubah data aktual</p>
        </div>
        {results && <span className={`abc-badge ${status === 'approved' ? 'a' : status === 'rejected' ? 'c' : 'b'}`}>{STATUS_LABEL[status]}</span>}
      </div>

      <div className="filters border-b border-border mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <p className="text-xs font-medium">Lorong</p>
            <Select value={aisleKey} onValueChange={value => { setAisleKey(value); setUnit(''); setDraft([]); setPinUnit(''); setPinShelf(''); setPinPos(''); setPinSku(''); }}>
              <SelectTrigger className="w-56 bg-card text-xs" aria-label="Pilih lorong"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua lorong ({groups.length})</SelectItem>
                {groups.map(item => <SelectItem key={item.key} value={item.key}>{aisleName(item.key, item.label)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {scopeBrands.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium">Merek</p>
              <Select value={activeBrand} onValueChange={setPickBrand}>
                <SelectTrigger className="w-44 bg-card text-xs" aria-label="Pilih merek untuk rencana rak"><SelectValue /></SelectTrigger>
                <SelectContent>{scopeBrands.map(brand => <SelectItem key={brand} value={brand}>{brand}{plans[brand] && (plans[brand]!.fast.length || plans[brand]!.medium.length || plans[brand]!.slow.length) ? ' · ada rencana' : ''}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <Button size="sm" onClick={() => run()} disabled={!summaryReady}><Play />Jalankan optimasi</Button>
        </div>
        {activeBrand && (
          <div className="mt-3 space-y-2" aria-label={`Rencana rak ${activeBrand}`}>
            <p className="text-xs text-muted-foreground">Rencana rak {activeBrand} per kelas — klik sesuai urutan pengisian (angka kecil = diisi dulu); kosong = otomatis. • = rak tempat {activeBrand} saat ini.</p>
            {TIERS.map(([tier, tierLabel]) => (
              <div key={tier} className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Rak ${tierLabel}`}>
                <span className="w-32 text-xs font-medium">{tierLabel}</span>
                {rackOptions.map(rack => {
                  const order = plan[tier].indexOf(rack);
                  return (
                    <Button key={rack} size="sm" variant={order >= 0 ? 'secondary' : 'outline'} className="h-7 px-2 text-xs" onClick={() => toggleRack(tier, rack)}>
                      Rak {rack}{brandRacks.has(rack) ? ' •' : ''}{order >= 0 ? ` (${order + 1})` : ''}
                    </Button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 space-y-2 border-t border-border pt-3" aria-label="Setting manual ambalan dan urutan">
          <p className="text-xs font-medium flex items-center gap-1.5"><Settings2 size={14} className="text-primary" />Setting manual ambalan & urutan (simulasi)</p>
          {!group ? (
            <p className="text-xs text-muted-foreground">Pilih satu lorong di atas untuk mengubah jumlah ambalan atau urutan item suatu rak — misalnya rak 3 dari 3 ambalan menjadi 4 ambalan.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Rak</p>
                  <Select value={unit} onValueChange={pickUnit}>
                    <SelectTrigger className="w-56 bg-card text-xs" aria-label="Pilih rak untuk setting manual"><SelectValue placeholder="Pilih rak" /></SelectTrigger>
                    <SelectContent>{units.map(([key]) => <SelectItem key={key} value={key}>{unitLabel(key)}{structure[key] ? ' · diatur' : ''}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {unit && (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground" htmlFor="shelf-count">Jumlah ambalan</label>
                    <Input id="shelf-count" type="number" min={1} max={10} className="h-9 w-24 bg-card text-xs" value={draft.length} onChange={event => setShelfCount(Number(event.target.value))} />
                  </div>
                )}
                {unit && <Button size="sm" variant="secondary" onClick={saveStructure}><Save />Simpan setting</Button>}
                {unit && structure[unit] && <Button size="sm" variant="outline" onClick={() => removeStructure(unit)}><RotateCcw />Kembalikan seperti layout</Button>}
              </div>
              {unit && (
                <>
                  <p className="text-xs text-muted-foreground">Layout Gudang saat ini: {currentStructure.length} ambalan ({currentStructure.map((count, index) => `A${index + 1}: ${count}`).join(' · ')}). Isi jumlah urutan item per ambalan:</p>
                  <div className="flex flex-wrap gap-2">
                    {[...draft.keys()].reverse().map(index => (
                      <label key={index} className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs">
                        Ambalan {index + 1}
                        <Input type="number" min={1} max={60} aria-label={`Jumlah urutan ambalan ${index + 1}`} className="h-7 w-16 text-xs" value={draft[index]} onChange={event => setPositions(index, Number(event.target.value))} />
                        urutan
                      </label>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          {Object.keys(structure).length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Tersimpan:</span>
              {Object.entries(structure).map(([key, counts]) => (
                <span key={key} className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs">
                  {key.startsWith('S') ? 'Storage' : key.startsWith('Y') ? 'Promotion Storage' : 'Display'} · {unitLabel(key)} — {counts.length} ambalan ({counts.join('/')} urutan)
                  <button type="button" aria-label={`Hapus setting ${unitLabel(key)}`} className="text-muted-foreground hover:text-destructive" onClick={() => removeStructure(key)}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 space-y-2 border-t border-border pt-3" aria-label="Penempatan manual SKU">
          <p className="text-xs font-medium flex items-center gap-1.5"><MapPin size={14} className="text-primary" />Penempatan manual SKU (simulasi)</p>
          {!group ? (
            <p className="text-xs text-muted-foreground">Pilih satu lorong di atas, lalu tentukan sendiri SKU mana ditaruh di rak, ambalan dan urutan berapa. SKU yang semula di slot itu otomatis bertukar tempat.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="pin-sku">SKU / Barcode</label>
                <Input id="pin-sku" list="pin-sku-options" placeholder="Ketik SKU" className="h-9 w-48 bg-card text-xs" value={pinSku} onChange={event => setPinSku(event.target.value)} />
                <datalist id="pin-sku-options">{[...groupSkus.values()].map(row => <option key={row.sku} value={row.sku}>{shortName(row.name)} · {row.brand}</option>)}</datalist>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Rak tujuan</p>
                <Select value={pinUnit} onValueChange={value => { setPinUnit(value); setPinShelf(''); setPinPos(''); }}>
                  <SelectTrigger className="w-56 bg-card text-xs" aria-label="Pilih rak tujuan"><SelectValue placeholder="Pilih rak" /></SelectTrigger>
                  <SelectContent>{units.map(([key]) => <SelectItem key={key} value={key}>{unitLabel(key)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Ambalan</p>
                <Select value={pinShelf} onValueChange={value => { setPinShelf(value); setPinPos(''); }} disabled={!pinUnit}>
                  <SelectTrigger className="w-32 bg-card text-xs" aria-label="Pilih ambalan tujuan"><SelectValue placeholder="Ambalan" /></SelectTrigger>
                  <SelectContent>{pinShelves.map(level => <SelectItem key={level} value={String(level)}>Ambalan {level}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Urutan</p>
                <Select value={pinPos} onValueChange={setPinPos} disabled={!pinShelf}>
                  <SelectTrigger className="w-28 bg-card text-xs" aria-label="Pilih urutan tujuan"><SelectValue placeholder="Urutan" /></SelectTrigger>
                  <SelectContent>{pinPositions.map(position => <SelectItem key={posValue(position)} value={posValue(position)}>{position === null ? 'Tanpa urutan' : `Urutan ${position}`}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button size="sm" variant="secondary" onClick={addPin} disabled={!pinRow || !pinUnit || !pinShelf || !pinPos || !summaryReady}><MapPin />Tempatkan</Button>
              {pinSku.trim() && !pinRow && <p className="text-xs text-destructive">SKU tidak ada di lorong ini.</p>}
              {pinRow && <p className="text-xs text-muted-foreground">{shortName(pinRow.name)} · {pinRow.brand}</p>}
            </div>
          )}
          {Object.keys(pins).length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Ditempatkan manual:</span>
              {Object.entries(pins).map(([sku, pin]) => (
                <span key={sku} className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs">
                  {sku} → {unitLabel(pin.unit)} · Ambalan {pin.shelving} · Urutan {pin.position ?? '-'}
                  <button type="button" aria-label={`Hapus penempatan manual ${sku}`} className="text-muted-foreground hover:text-destructive" onClick={() => removePin(sku)}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {results && (
        <>
          <div className="metrics mb-4">
            {CLASSES.map(skuClass => (
              <div className="metric" key={skuClass}>
                <div className="metric-label">{CLASS_LABEL[skuClass]}</div>
                <div className="metric-value">{number(counts[skuClass])}</div>
                <div className="metric-foot">SKU di {aisleKey === 'all' ? 'semua lorong' : 'lorong ini'}</div>
              </div>
            ))}
            <div className="metric">
              <div className="metric-label">Slot terpakai</div>
              <div className="metric-value">{number(usedSlots)}<span className="text-base font-normal text-muted-foreground"> / {number(totalSlots)}</span></div>
              <div className="metric-foot">{number(movedCount)} SKU berpindah · {shown.length} lorong</div>
            </div>
          </div>

          {shown.filter(result => result.conflicts.length).map(result => (
            <details className="data-note mb-4" key={`c-${result.key}`}>
              <summary className="cursor-pointer text-xs font-medium">{aisleName(result.key, result.label)}: {result.conflicts.length} konflik kapasitas — klik untuk detail & alternatif</summary>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{result.conflicts.map(text => <li key={text}>{text}</li>)}</ul>
            </details>
          ))}
          <div className="data-note mb-4"><CircleDashed size={13} className="mt-0.5 shrink-0" /><p>Sumber data — <strong>Kelas & nilai heatmap:</strong> stok terjual (sell out) tab Ringkasan, {number(summarySkuCount)} SKU · <strong>Posisi & slot:</strong> Layout Gudang, {number(totalSlots)} slot. SKU di layout tanpa sell out di Ringkasan = No Stock (nilai 0). Unduh CSV memakai stok fisik Layout Gudang di koordinat baru.</p></div>
          {scope.excludedZones.length > 0 && <div className="data-note mb-4"><XCircle size={13} className="mt-0.5 shrink-0" /><p>Zona tidak ada di Ringkasan sehingga tidak ikut relayout After (tetap seperti Layout Gudang): {scope.excludedZones.join(', ')}.</p></div>}
          {shortages.map(result => (
            <div className="data-note mb-4" key={result.key}><XCircle size={13} className="mt-0.5 shrink-0" /><p>{aisleName(result.key, result.label)}: {result.shortageSuggestion}</p></div>
          ))}

          {shown.map(result => {
            const source = groups.find(item => item.key === result.key);
            if (!source) return null;
            return (
              <div key={result.key} className="mb-6">
                <h3 className="section-title text-sm mb-2">{aisleName(result.key, result.label)} <span className="font-normal text-muted-foreground">· rak Fast: {result.fastRacks.map(rack => `Rak ${rack}`).join(', ')}</span></h3>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium mb-1">Before — posisi Layout Gudang saat ini · nilai sell out Ringkasan</p>
                    <RackLocationReview rows={beforeRows(result)} zoneLabel={result.label} fullDataset={soldDataset} layoutOnly />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium mb-1">After — rekomendasi (simulasi) · sell out Ringkasan diterapkan ke slot Layout Gudang</p>
                    <RackLocationReview rows={afterRows(result, layoutRows)} zoneLabel={result.label} fullDataset={soldDataset} layoutOnly structureRows={structureRows(result)} />
                  </div>
                </div>
              </div>
            );
          })}

          <div className="ranking-toolbar">
            <div>
              <h3 className="section-title text-sm">Perpindahan SKU</h3>
              <p className="section-caption">{number(movedCount)} SKU berpindah · {number(allMoves.length - movedCount)} tetap</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={brandFilter} onValueChange={setBrandFilter}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Filter merek"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua merek</SelectItem>{brandOptions.map(brand => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}</SelectContent></Select>
              <Select value={rackFilter} onValueChange={setRackFilter}><SelectTrigger className="w-28 bg-card text-xs" aria-label="Filter rak"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua rak</SelectItem>{rackFilterOptions.map(rack => <SelectItem key={rack} value={String(rack)}>Rak {rack}</SelectItem>)}</SelectContent></Select>
              <Select value={shelfFilter} onValueChange={setShelfFilter}><SelectTrigger className="w-32 bg-card text-xs" aria-label="Filter ambalan"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua ambalan</SelectItem>{[3, 2, 4, 1].map(level => <SelectItem key={level} value={String(level)}>Ambalan {level}</SelectItem>)}</SelectContent></Select>
              <Select value={classFilter} onValueChange={setClassFilter}><SelectTrigger className="w-36 bg-card text-xs" aria-label="Filter kelas SKU"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua kelas</SelectItem>{CLASSES.map(skuClass => <SelectItem key={skuClass} value={skuClass}>{CLASS_LABEL[skuClass]}</SelectItem>)}</SelectContent></Select>
              <Button variant="outline" size="sm" onClick={() => downloadRowsCsv(shown.flatMap(result => afterRows(result, layoutRows, 'stock')), `smart-rack-${aisleKey}.csv`)}><Download />Unduh CSV</Button>
            </div>
          </div>

          <div className="table-scroll">
            <table className="sku-table">
              <thead><tr><th>Produk / SKU</th><th>Merek</th><th>Kelas</th><th>Lokasi awal</th><th></th><th>Lokasi tujuan</th><th>Alasan</th></tr></thead>
              <tbody>
                {filteredMoves.map(move => (
                  <tr key={`${move.aisle}-${move.sku}`} data-moved={move.moved || undefined}>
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

          {unassigned.length > 0 && (
            <div className="mt-4 border-l-2 border-destructive bg-secondary p-4">
              <p className="text-sm font-semibold">Unassigned — No Stock ({number(unassigned.length)} SKU)</p>
              <p className="mt-1 text-xs text-muted-foreground">SKU ini tetap di database dan layout fisik — perpindahan aktual memerlukan proses & persetujuan terpisah.</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {unassigned.map(info => <span key={info.sku} className="rounded-md border border-border bg-card px-2 py-1 text-xs" title={info.name}>{info.sku}</span>)}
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
