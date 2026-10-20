import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Route, Trash2, Play, Pause } from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { movementHeaders, movementLayout, movementRackKey, movementSegments, parseMovements, type Movement } from '@/lib/movements';
import { type WarehouseRow } from '@/lib/warehouse';

const CACHE_KEY = 'warehouse-actual-movements-v1';

function saveWorkbook(records: Record<string, unknown>[], name: string) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(records, { header: movementHeaders }), 'Pergerakan');
  XLSX.writeFile(workbook, name);
}

export function SpaghettiDiagram({ rows, fullDataset }: { rows: WarehouseRow[]; fullDataset: WarehouseRow[] }) {
  const [movements, setMovements] = useState<Movement[]>([]);
  const [trip, setTrip] = useState('all');
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [source, setSource] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
      if (Array.isArray(saved?.records)) {
        const parsed = parseMovements(saved.records, fullDataset);
        // Never render a partial log: dropping invalid visits would invent adjacency.
        setMovements(parsed.errors.length ? [] : parsed.movements); setErrors(parsed.errors); setSource(String(saved.name ?? 'Catatan tersimpan'));
      }
    } catch { /* Invalid browser cache is ignored. */ }
  }, [fullDataset]);
  const layout = useMemo(() => movementLayout(fullDataset), [fullDataset]);
  const visibleKeys = useMemo(() => new Set(rows.map(movementRackKey)), [rows]);
  const trips = useMemo(() => [...new Set(movements.map(row => row.trip))], [movements]);
  const selectedMovements = movements.filter(row => trip === 'all' || row.trip === trip);
  const tripVisits = selectedMovements.filter(row => visibleKeys.has(movementRackKey(row)));
  const activeTrip = trip === 'all' ? selectedMovements : selectedMovements.slice(0, progress);
  const shownVisits = activeTrip.filter(row => visibleKeys.has(movementRackKey(row)));
  const segments = trips.filter(value => trip === 'all' || value === trip).flatMap(value => movementSegments(activeTrip.filter(row => row.trip === value), visibleKeys));
  const current = trip === 'all' ? undefined : selectedMovements[progress - 1];
  const nodeMap = new Map(layout.nodes.map(node => [node.key, node]));
  useEffect(() => {
    if (!playing || trip === 'all') return;
    const timer = window.setInterval(() => setProgress(value => {
      if (value >= selectedMovements.length) { setPlaying(false); return value; }
      return value + 1;
    }), 700);
    return () => window.clearInterval(timer);
  }, [playing, trip, selectedMovements.length]);

  function downloadTemplate() {
    const unique = [...new Map(fullDataset.map(row => [movementRackKey(row), row])).values()].slice(0, 3);
    const examples = unique.length ? unique : [{ location_type: 'D', zone: 'D', side: 'R', rack: 1, shelving: 1, sku: '' }];
    saveWorkbook(examples.map((row, i) => ({ perjalanan: 'CONTOH-001', urutan: i + 1, koordinat: `${row.location_type ?? 'D'}${row.zone}${row.side}-${row.rack}.${row.shelving}.1`, waktu: '', petugas: '', sku: row.sku })), 'template-pergerakan-aktual.xlsx');
  }
  async function upload(file: File) {
    setBusy(true); setPlaying(false); setErrors([]);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
      if (!sheet) throw new Error('File tidak memiliki lembar data.');
      const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
      const parsed = parseMovements(records, fullDataset);
      if (parsed.errors.length) { setErrors(parsed.errors); toast.error('Unggahan belum disimpan. Perbaiki baris yang bermasalah.'); return; }
      if (!parsed.movements.length) throw new Error('Tidak ada catatan pergerakan dalam file.');
      setMovements(parsed.movements); setSource(file.name); setTrip('all'); setProgress(0);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ records, name: file.name })); }
      catch { toast.warning('Diagram tampil, tetapi catatan tidak dapat disimpan di browser.'); }
      toast.success(`${parsed.movements.length} kunjungan dimuat. Data stok tidak berubah.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'File tidak dapat dibaca.'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  function exportDiagram() {
    if (!svg.current) return;
    const clone = svg.current.cloneNode(true) as SVGSVGElement;
    const originals = [svg.current, ...svg.current.querySelectorAll('*')];
    const copies = [clone, ...clone.querySelectorAll('*')];
    originals.forEach((element, i) => {
      const style = getComputedStyle(element);
      for (const property of ['fill', 'stroke', 'stroke-width', 'font-family', 'font-size', 'font-weight', 'opacity']) copies[i]?.setAttribute(property, style.getPropertyValue(property));
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    const link = document.createElement('a'); link.href = url; link.download = 'diagram-spaghetti.svg'; link.click(); URL.revokeObjectURL(url);
  }
  return <section id="spaghetti" className="rack-section" aria-label="Diagram spaghetti">
    <div className="ranking-toolbar"><div><h2 className="section-title flex items-center gap-2"><Route size={18} className="text-primary" />Diagram spaghetti</h2><p className="section-caption">Pergerakan aktual · Catatan tersimpan di browser ini</p></div><div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={downloadTemplate}><Download />Template pergerakan</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Membaca…' : 'Unggah pergerakan'}</Button>
      <input ref={input} type="file" className="hidden" aria-label="File pergerakan aktual" accept=".xlsx,.xls,.csv" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
    </div></div>
    {errors.length > 0 && <div role="alert" className="mb-4 border border-destructive bg-card p-3 text-xs text-destructive"><p className="font-semibold">Catatan bermasalah ({errors.length})</p><ul className="max-h-40 overflow-auto mt-2 space-y-1">{errors.map((error, i) => <li key={i}>{error}</li>)}</ul></div>}
    {!movements.length ? <div className="spaghetti-empty"><Route size={30} className="text-primary" /><h3 className="text-sm font-semibold">Belum ada catatan pergerakan</h3><p className="text-xs text-muted-foreground">Data stok tersedia; urutan kunjungan belum tersedia.</p></div> : <>
      <div className="ranking-toolbar"><div className="flex flex-wrap items-center gap-3"><Select value={trip} onValueChange={value => { setTrip(value); setPlaying(false); setProgress(movements.filter(row => row.trip === value).length); }}><SelectTrigger className="w-52 bg-card text-xs" aria-label="Perjalanan"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Semua perjalanan</SelectItem>{trips.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select><span className="text-xs text-muted-foreground">{tripVisits.length} kunjungan · {new Set(tripVisits.map(movementRackKey)).size} rak · {segments.length} perpindahan terlihat</span></div><div className="flex gap-2">
        <Button variant="outline" size="icon" title="Unduh diagram" aria-label="Unduh diagram" onClick={exportDiagram}><Download /></Button>
        <Button variant="outline" size="icon" title="Hapus catatan pergerakan" aria-label="Hapus catatan pergerakan" onClick={() => { if (!window.confirm('Hapus catatan pergerakan di browser ini? Data stok tidak dihapus.')) return; localStorage.removeItem(CACHE_KEY); setMovements([]); setSource(''); setErrors([]); setPlaying(false); }}><Trash2 /></Button>
      </div></div>
      {trip !== 'all' && <div className="spaghetti-playback"><Button variant="outline" size="icon" aria-label={playing ? 'Jeda perjalanan' : 'Putar perjalanan'} onClick={() => { if (progress >= selectedMovements.length) setProgress(0); setPlaying(!playing); }}>{playing ? <Pause /> : <Play />}</Button><Slider aria-label="Urutan kunjungan" min={0} max={selectedMovements.length} step={1} value={[progress]} onValueChange={value => { setProgress(value[0] ?? 0); setPlaying(false); }} /><span className="text-xs whitespace-nowrap">{progress} / {selectedMovements.length}</span></div>}
      <p className="mb-3 text-xs text-muted-foreground">Denah skematis, bukan skala meter · Garis mengikuti urutan catatan · {source}</p>
      {!tripVisits.length && <p className="mb-3 text-sm text-muted-foreground">Tidak ada kunjungan untuk pilihan lokasi, zona, dan merek ini.</p>}
      <div className="spaghetti-canvas"><svg ref={svg} viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} role="img" aria-label="Denah pergerakan aktual antar rak">
        <defs>{trips.map((value, i) => <marker key={value} id={`movement-arrow-${i}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className={`movement-color-${i % 5}`} /></marker>)}</defs>
        {layout.labels.map((label, i) => <text key={i} x="16" y={label.y} className="movement-zone-label">{label.text}</text>)}
        {layout.nodes.map(node => <g key={node.key} opacity={visibleKeys.has(node.key) ? 1 : 0.25}><rect x={node.x - 38} y={node.y - 16} width="76" height="32" rx="4" className="movement-rack" /><text x={node.x} y={node.y + 4} textAnchor="middle" className="movement-rack-label">{node.label}</text></g>)}
        {segments.map(({ from, to }, i) => {
          const a = nodeMap.get(movementRackKey(from)), b = nodeMap.get(movementRackKey(to));
          if (!a || !b) return null;
          const colorIndex = trips.indexOf(from.trip);
          const bend = 24 + (i % 4) * 12;
          const path = a.key === b.key ? `M ${a.x} ${a.y - 20} c -36 -44 36 -44 0 0` : `M ${a.x} ${a.y - 20} Q ${(a.x + b.x) / 2} ${Math.min(a.y, b.y) - bend - 22} ${b.x} ${b.y - 20}`;
          return <path key={`${from.trip}-${from.order}`} d={path} className={`movement-line movement-color-${colorIndex % 5}`} markerEnd={`url(#movement-arrow-${colorIndex})`}><title>{from.trip}: {from.order}. {from.coordinate} → {to.order}. {to.coordinate}</title></path>;
        })}
        {shownVisits.map(visit => { const node = nodeMap.get(movementRackKey(visit)); return node ? <g key={`${visit.trip}-${visit.order}`}><circle cx={node.x + 30} cy={node.y - 14} r="10" className={`movement-color-${trips.indexOf(visit.trip) % 5}`} /><text x={node.x + 30} y={node.y - 10} textAnchor="middle" className="movement-step-label">{visit.order}</text><title>{visit.trip} · {visit.order} · {visit.coordinate}</title></g> : null; })}
        {current && nodeMap.has(movementRackKey(current)) && <circle cx={nodeMap.get(movementRackKey(current))?.x} cy={nodeMap.get(movementRackKey(current))?.y} r="23" className="movement-current" />}
      </svg></div>
      <div className="flex flex-wrap gap-4 my-3 text-xs" aria-label="Legenda perjalanan">{trips.filter(value => trip === 'all' || value === trip).map(value => <span key={value} className="flex items-center gap-2"><svg width="20" height="4" aria-hidden="true"><rect width="20" height="4" className={`movement-color-${trips.indexOf(value) % 5}`} /></svg>{value}</span>)}</div>
      <div className="table-scroll max-h-72 overflow-y-auto"><table className="sku-table"><thead><tr><th>Perjalanan</th><th>Urutan</th><th>Koordinat</th><th>Waktu</th><th>Petugas</th><th>SKU</th></tr></thead><tbody>{shownVisits.map(visit => <tr key={`${visit.trip}-${visit.order}`} data-selected={current === visit}><td>{visit.trip}</td><td>{visit.order}</td><td>{visit.coordinate}</td><td>{visit.time || '—'}</td><td>{visit.operator || '—'}</td><td>{visit.sku || '—'}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}