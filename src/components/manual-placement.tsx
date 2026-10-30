import { useMemo, useState } from 'react';
import { Hand, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { koliAisleKey, physicalShelfKey, type KoliSlot } from '@/lib/koli-plan';
import { CONVEYOR_FRONT_MAX_KOLI, formatCm, formatM2, RACK_LENGTH_CM, rackTypeOf, type ManualPlacement, type RackConfig, type ShelfCapacity, type SlotCapacity } from '@/lib/rack-capacity';
import { zoneAisle } from '@/lib/warehouse';
import { locationKey, number, shortName } from '@/lib/warehouse';

export type CapacityEval = (placements: ManualPlacement[]) => { slots: KoliSlot[]; slotCaps: Map<KoliSlot, SlotCapacity>; shelfCaps: Map<string, ShelfCapacity> };

const statusTone = (status: string) => status === 'Layak' ? 'a' : status === 'Tidak layak' || status === 'Melebihi kapasitas' || status === 'Tidak muat' ? 'c' : 'b';

export function ShelfCapacityLine({ cap }: { cap: ShelfCapacity }) {
  return <p className="text-xs">
    <span className={`abc-badge ${statusTone(cap.status)} mr-2`}>{cap.status}</span>
    {cap.rackType}{cap.rackType === 'Non-Conveyor' && cap.shelves ? ` ${cap.shelves} ambalan` : ''} · {cap.areas
      ? <>Depan (jarak bersih {cap.areas.depan.clearanceCm ? formatCm(cap.areas.depan.clearanceCm) : '—'}, maks {CONVEYOR_FRONT_MAX_KOLI} koli/SKU): terpakai <b>{formatCm(cap.areas.depan.usedCm)}</b>, sisa <b>{formatCm(cap.areas.depan.remainingCm)}</b> · Belakang (jarak bersih {cap.areas.belakang.clearanceCm ? formatCm(cap.areas.belakang.clearanceCm) : '—'}): terpakai <b>{formatCm(cap.areas.belakang.usedCm)}</b>, sisa <b>{formatCm(cap.areas.belakang.remainingCm)}</b> dari {formatCm(RACK_LENGTH_CM)}</>
      : <>jarak bersih {cap.clearanceCm ? formatCm(cap.clearanceCm) : 'belum diisi'} · terpakai <b>{formatCm(cap.usedCm)}</b> dari {formatCm(RACK_LENGTH_CM)} ({formatM2(cap.usedAreaM2)} dari {formatM2(cap.areaM2)}) · sisa <b>{formatCm(cap.remainingCm)}</b> ({formatM2(cap.remainingAreaM2)})</>}
    {cap.pending > 0 && ` · ${number(cap.pending)} SKU koli belum bisa dihitung`}
  </p>;
}

/** Penempatan SKU & koli manual (simulasi) dengan cek kapasitas ambalan tujuan sebelum diterapkan. */
export function ManualPlacementPanel({ slots, placements, config, onApply, onRemove, onClear, evaluate }: {
  slots: KoliSlot[]; placements: ManualPlacement[]; config: RackConfig; onApply: (placement: ManualPlacement) => void; onRemove: (originKey: string) => void; onClear: () => void; evaluate: CapacityEval;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<KoliSlot | null>(null);
  const [side, setSide] = useState('');
  const [rack, setRack] = useState('');
  const [shelving, setShelving] = useState('');
  const [position, setPosition] = useState('');
  const [koli, setKoli] = useState('');
  const [area, setArea] = useState<'auto' | 'Depan' | 'Belakang'>('auto');

  const origin = (slot: KoliSlot) => slot.originKey ?? locationKey(slot);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return slots.filter(slot => slot.sku.toLowerCase().includes(q) || slot.coordinate.toLowerCase().includes(q) || slot.name.toLowerCase().includes(q)).slice(0, 8);
  }, [slots, query]);
  const current = picked ? slots.find(slot => origin(slot) === origin(picked)) ?? picked : null;
  const aisleSlots = useMemo(() => current ? slots.filter(slot => koliAisleKey(slot) === koliAisleKey(current)) : [], [slots, current]);
  const sides = [...new Set(aisleSlots.map(slot => slot.side))].sort();
  const racks = [...new Set(aisleSlots.filter(slot => slot.side === side).map(slot => slot.rack))].sort((a, b) => a - b);
  const shelves = [...new Set(aisleSlots.filter(slot => slot.side === side && slot.rack === Number(rack)).map(slot => slot.shelving))].sort((a, b) => a - b);
  const maxPosition = Math.max(0, ...aisleSlots.filter(slot => slot.side === side && slot.rack === Number(rack) && slot.shelving === Number(shelving)).map(slot => slot.item_position ?? 0));

  const pick = (slot: KoliSlot) => {
    setPicked(slot); setQuery('');
    setSide(slot.side); setRack(String(slot.rack)); setShelving(String(slot.shelving)); setPosition(String(slot.item_position ?? 1)); setKoli(String(slot.koli)); setArea(slot.area ?? 'auto');
  };
  const koliValue = koli.trim() === '' ? null : Number(koli);
  const targetType = current && rack ? rackTypeOf({ location_type: current.location_type ?? 'D', zone: current.zone, side, rack: Number(rack) }, config) : 'Non-Conveyor';
  const split = targetType === 'Conveyor' && Number(shelving) === 2;
  const draft: ManualPlacement | null = current && side && rack && shelving && Number.isInteger(Number(position)) && Number(position) >= 1 && (koliValue == null || (Number.isInteger(koliValue) && koliValue >= 0))
    ? { originKey: origin(current), sku: current.sku, rackType: targetType, location_type: current.location_type ?? 'D', aisle: zoneAisle(current.zone), side, rack: Number(rack), shelving: Number(shelving), area: split && area !== 'auto' ? area : null, item_position: Number(position), koli: koliValue === current.koli && current.status === 'Koli' ? null : koliValue }
    : null;
  const preview = useMemo(() => {
    if (!draft) return null;
    const result = evaluate([...placements.filter(p => p.originKey !== draft.originKey), draft]);
    const moved = result.slots.find(slot => origin(slot) === draft.originKey);
    if (!moved) return null;
    return { slot: moved, slotCap: result.slotCaps.get(moved)!, shelfCap: result.shelfCaps.get(physicalShelfKey(moved))! };
  }, [draft?.originKey, draft?.side, draft?.rack, draft?.shelving, draft?.item_position, draft?.koli, draft?.area, draft?.rackType, placements, evaluate]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = () => { if (!draft) return; onApply(draft); setPicked(null); };
  const label = (p: ManualPlacement) => slots.find(slot => origin(slot) === p.originKey);

  return (
    <div className="mb-6 border border-border bg-card p-4">
      <p className="mb-1 flex items-center gap-2 text-sm font-semibold"><Hand size={16} className="text-primary" />Penempatan manual SKU & koli</p>
      <p className="mb-3 text-xs text-muted-foreground">Pilih SKU, tentukan rak, ambalan, area, urutan dan jumlah koli. SKU yang sudah ada di posisi tujuan bertukar tempat. Disimpan per tipe rak, rak, ambalan dan posisi untuk semua pengguna; stok dan data master SKU tidak berubah.</p>
      <label className="search-box mb-2"><Search size={15} className="shrink-0 text-muted-foreground" /><input aria-label="Cari SKU untuk penempatan manual" placeholder="Cari barcode, koordinat atau nama…" value={query} onChange={e => setQuery(e.target.value)} /></label>
      {matches.length > 0 && <div className="mb-3 max-h-56 overflow-y-auto border border-border">{matches.map(slot => (
        <button key={origin(slot)} type="button" className="flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-left text-xs hover:bg-secondary" onClick={() => pick(slot)}>
          <span><span className="font-medium">{shortName(slot.name)}</span> <span className="sku-code">{slot.sku}</span></span>
          <span className="whitespace-nowrap text-muted-foreground">{slot.coordinate} · {slot.koli ? `${number(slot.koli)} koli` : slot.status}</span>
        </button>))}</div>}

      {current && <div className="mb-3 space-y-3 bg-secondary p-3">
        <p className="text-xs"><b>{shortName(current.name)}</b> <span className="sku-code">{current.sku}</span> · sekarang di {current.coordinate} · {current.koli ? `${number(current.koli)} koli` : current.status}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">Sisi<Select value={side} onValueChange={value => { setSide(value); setRack(''); setShelving(''); }}><SelectTrigger className="h-8 w-20 bg-card text-xs" aria-label="Sisi tujuan"><SelectValue /></SelectTrigger><SelectContent>{sides.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></label>
          <label className="text-xs">Rak<Select value={rack} onValueChange={value => { setRack(value); setShelving(''); }}><SelectTrigger className="h-8 w-20 bg-card text-xs" aria-label="Rak tujuan"><SelectValue placeholder="—" /></SelectTrigger><SelectContent>{racks.map(value => <SelectItem key={value} value={String(value)}>{value}</SelectItem>)}</SelectContent></Select></label>
          <label className="text-xs">Ambalan<Select value={shelving} onValueChange={setShelving}><SelectTrigger className="h-8 w-20 bg-card text-xs" aria-label="Ambalan tujuan"><SelectValue placeholder="—" /></SelectTrigger><SelectContent>{shelves.map(value => <SelectItem key={value} value={String(value)}>{value}</SelectItem>)}</SelectContent></Select></label>
          {split && <label className="text-xs">Area<Select value={area} onValueChange={value => setArea(value as typeof area)}><SelectTrigger className="h-8 w-44 bg-card text-xs" aria-label="Area ambalan 2 Conveyor"><SelectValue /></SelectTrigger><SelectContent>
            <SelectItem value="auto">Otomatis (1 depan + sisa belakang)</SelectItem><SelectItem value="Depan">Depan (maks {CONVEYOR_FRONT_MAX_KOLI} koli)</SelectItem><SelectItem value="Belakang">Belakang</SelectItem>
          </SelectContent></Select></label>}
          <label className="text-xs">Urutan<Input className="h-8 w-20" type="number" min={1} max={maxPosition + 1} aria-label="Urutan tujuan" value={position} onChange={e => setPosition(e.target.value)} /></label>
          <label className="text-xs">Jumlah koli<Input className="h-8 w-24" type="number" min={0} aria-label="Jumlah koli" value={koli} onChange={e => setKoli(e.target.value)} /></label>
          <Button size="sm" disabled={!draft} onClick={apply}>Terapkan</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Batal</Button>
        </div>
        {preview && <div className="space-y-1 border-l-2 border-primary pl-3">
          <p className="text-xs font-semibold">Tujuan {preview.slot.coordinate}{preview.slot.area ? ` · ${preview.slot.area}` : ''} · {targetType}</p>
          <p className="text-xs"><span className={`abc-badge ${statusTone(preview.slotCap.status)} mr-2`}>{preview.slotCap.status}</span>
            {preview.slotCap.capacityKoli != null ? `Kapasitas SKU ini di ambalan tujuan: ${number(preview.slotCap.capacityKoli)} koli · dipakai ${formatCm(preview.slotCap.widthCm)} panjang rak` : preview.slotCap.note}
            {preview.slotCap.front && ` · depan ${preview.slotCap.front.koli} koli, belakang ${number(preview.slotCap.back?.koli ?? 0)} koli`}</p>
          <ShelfCapacityLine cap={preview.shelfCap} />
        </div>}
      </div>}

      {placements.length > 0 && <div>
        <div className="mb-1 flex items-center justify-between"><p className="text-xs font-semibold">{number(placements.length)} penempatan manual aktif</p><Button size="sm" variant="ghost" onClick={onClear}><Trash2 />Hapus semua</Button></div>
        <ul className="space-y-1 text-xs">{placements.map(p => { const slot = label(p); return <li key={p.originKey} className="flex items-center justify-between gap-2">
          <span>{slot ? <><b>{shortName(slot.name)}</b> <span className="sku-code">{slot.sku}</span> → {slot.coordinate}{slot.area ? ` (${slot.area})` : ''} · {p.rackType}{slot.koli ? ` · ${number(slot.koli)} koli` : ''}</> : 'SKU tidak ditemukan'}</span>
          <Button size="icon" variant="ghost" aria-label="Hapus penempatan manual" onClick={() => onRemove(p.originKey)}><Trash2 /></Button>
        </li>; })}</ul>
      </div>}
    </div>
  );
}
