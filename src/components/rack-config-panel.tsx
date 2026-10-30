import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Ruler, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { koliAisleKey, type KoliSlot } from '@/lib/koli-plan';
import { formatCm, formatM2, normalizeRackConfig, RACK_AREA_M2, RACK_DEPTH_CM, RACK_LENGTH_CM, RACK_TYPES, rackId, type RackConfig } from '@/lib/rack-capacity';
import { saveRackConfig } from '@/lib/rack-config-sync';
import { locationLabel, zoneAisle, type LocationType } from '@/lib/warehouse';

const cmValue = (value: string) => { const n = Number(value.replace(',', '.')); return value.trim() && Number.isFinite(n) && n > 0 ? n : null; };

/** Angka cm dengan teks sendiri, agar koma/titik desimal tidak hilang saat mengetik. */
function CmInput({ value, onChange, label, className = 'h-8 w-28' }: { value: number | null; onChange: (value: number | null) => void; label: string; className?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','));
  useEffect(() => { if (cmValue(text) !== value) setText(value == null ? '' : String(value).replace('.', ',')); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Input className={className} inputMode="decimal" aria-label={label} placeholder="cm" value={text} onChange={e => { setText(e.target.value); onChange(cmValue(e.target.value)); }} />;
}

/** Master Rack Configuration: dimensi dasar, jarak bersih per ambalan per tipe rak, Conveyor Ambalan 2 dan daftar rak Conveyor. */
export function RackConfigPanel({ config, slots, onSaved }: { config: RackConfig; slots: KoliSlot[]; onSaved: (config: RackConfig) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(config);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(config), [config]);
  const dirty = JSON.stringify(normalizeRackConfig(draft)) !== JSON.stringify(config);

  const shelvings = useMemo(() => [...new Set([1, 2, 3, 4, ...slots.map(slot => slot.shelving)])].sort((a, b) => a - b), [slots]);
  const aisles = useMemo(() => {
    const map = new Map<string, { label: string; sides: Map<string, Set<number>> }>();
    for (const slot of slots) {
      const key = koliAisleKey(slot);
      const entry = map.get(key) ?? { label: `${locationLabel({ location_type: (slot.location_type ?? 'D') as LocationType })} · Zona ${zoneAisle(slot.zone)}`, sides: new Map() };
      entry.sides.set(slot.side, (entry.sides.get(slot.side) ?? new Set()).add(slot.rack));
      map.set(key, entry);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [slots]);
  const [aisle, setAisle] = useState('');
  const activeAisle = aisles.find(([key]) => key === aisle) ?? aisles[0];
  const missing = RACK_TYPES.flatMap(type => shelvings.filter(shelf => !draft.clearance[type][String(shelf)]).map(shelf => `${type} A${shelf}`));

  const setClearance = (type: (typeof RACK_TYPES)[number], shelf: number, cm: number | null) =>
    setDraft(d => ({ ...d, clearance: { ...d.clearance, [type]: { ...d.clearance[type], [String(shelf)]: cm } } }));
  const frontInvalid = draft.conveyorFrontDepthCm != null && draft.conveyorFrontDepthCm >= RACK_DEPTH_CM;
  const toggleRack = (id: string, on: boolean) => setDraft(d => ({ ...d, conveyorRacks: on ? [...new Set([...d.conveyorRacks, id])].sort() : d.conveyorRacks.filter(key => key !== id) }));
  const save = async () => {
    setSaving(true);
    try { const saved = await saveRackConfig(draft); onSaved(saved); toast.success('Master Rack Configuration tersimpan'); }
    catch { toast.error('Konfigurasi rak gagal disimpan. Coba lagi.'); }
    finally { setSaving(false); }
  };

  return (
    <div className="mb-5 border border-border bg-card">
      <button type="button" className="flex w-full items-center justify-between gap-2 p-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="flex items-center gap-2 text-sm font-semibold"><Ruler size={16} className="text-primary" />Master Rack Configuration</span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {formatCm(RACK_LENGTH_CM)} × {formatCm(RACK_DEPTH_CM)} · {formatM2(RACK_AREA_M2)} · {config.conveyorRacks.length} rak Conveyor
          {missing.length > 0 && <span className="text-destructive">· jarak bersih belum lengkap</span>}
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
      </button>
      {open && <div className="space-y-5 border-t border-border p-4">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dimensi dasar rak picking</p>
          <dl className="grid grid-cols-3 gap-3 text-sm sm:max-w-md">
            <div><dt className="text-xs text-muted-foreground">Panjang</dt><dd className="font-semibold">{formatCm(RACK_LENGTH_CM)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Lebar</dt><dd className="font-semibold">{formatCm(RACK_DEPTH_CM)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Luas alas</dt><dd className="font-semibold">{formatM2(RACK_AREA_M2)}</dd></div>
          </dl>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jarak bersih ambalan (tinggi maksimum barang, cm)</p>
          <p className="mb-2 text-xs text-muted-foreground">Ambalan yang belum diisi tidak dihitung kapasitasnya.</p>
          <div className="table-scroll"><table className="sku-table w-auto">
            <thead><tr><th>Ambalan</th>{RACK_TYPES.map(type => <th key={type}>{type}</th>)}</tr></thead>
            <tbody>{[...shelvings].reverse().map(shelf => <tr key={shelf}>
              <td className="font-semibold">A{shelf}</td>
              {RACK_TYPES.map(type => <td key={type}><CmInput label={`Jarak bersih ${type} ambalan ${shelf} (cm)`} value={draft.clearance[type][String(shelf)] ?? null} onChange={cm => setClearance(type, shelf, cm)} /></td>)}
            </tr>)}</tbody>
          </table></div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Conveyor Ambalan 2</p>
            <label className="flex items-center gap-2 text-sm">Kedalaman depan
              <CmInput className="h-8 w-24" label="Kedalaman depan Conveyor Ambalan 2 (cm)" value={draft.conveyorFrontDepthCm} onChange={cm => setDraft(d => ({ ...d, conveyorFrontDepthCm: cm }))} />cm
            </label>
            <p className="mt-1 text-xs text-muted-foreground">{frontInvalid ? 'Kedalaman depan harus kurang dari 60 cm.' : draft.conveyorFrontDepthCm ? `Depan ${formatCm(draft.conveyorFrontDepthCm)} · maksimal 1 koli per SKU · Belakang ${formatCm(RACK_DEPTH_CM - draft.conveyorFrontDepthCm)} dihitung sesuai ruang` : 'Isi kedalaman depan (kurang dari 60 cm); belakang = 60 cm − depan.'}</p>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rotasi koli</p>
            <label className="flex items-center gap-2 text-sm"><Switch checked={draft.allowTipping} onCheckedChange={value => setDraft(d => ({ ...d, allowTipping: value }))} aria-label="Koli boleh dibalik" />Koli boleh dibalik (tinggi ikut berubah)</label>
            <p className="mt-1 text-xs text-muted-foreground">{draft.allowTipping ? 'Semua 6 orientasi P × L × T dicoba.' : 'Koli hanya diputar mendatar; tinggi tetap T.'}</p>
          </div>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tipe rak</p>
          <p className="mb-2 text-xs text-muted-foreground">Semua rak Non-Conveyor kecuali yang dipilih di sini sebagai Conveyor.</p>
          {activeAisle ? <>
            <Select value={activeAisle[0]} onValueChange={setAisle}>
              <SelectTrigger className="mb-2 w-60 bg-card text-xs" aria-label="Lorong"><SelectValue /></SelectTrigger>
              <SelectContent>{aisles.map(([key, entry]) => <SelectItem key={key} value={key}>{entry.label}</SelectItem>)}</SelectContent>
            </Select>
            <div className="space-y-2">{[...activeAisle[1].sides].sort(([a], [b]) => a.localeCompare(b)).map(([side, racks]) => {
              const [type, zone] = activeAisle[0].split('|');
              return <div key={side} className="flex flex-wrap items-center gap-1">
                <span className="w-14 text-xs font-semibold text-muted-foreground">Sisi {side}</span>
                {[...racks].sort((a, b) => a - b).map(rack => { const id = rackId({ location_type: type as LocationType, zone: zone!, side, rack }); const on = draft.conveyorRacks.includes(id);
                  return <Button key={rack} size="sm" variant={on ? 'default' : 'outline'} className="h-7 px-2 text-xs" aria-pressed={on} aria-label={`Rak ${rack} sisi ${side}: ${on ? 'Conveyor' : 'Non-Conveyor'}`} onClick={() => toggleRack(id, !on)}>{rack}</Button>; })}
              </div>;
            })}</div>
            <p className="mt-1 text-xs text-muted-foreground">Tombol terisi = Conveyor.</p>
          </> : <p className="text-xs text-muted-foreground">Belum ada rak di Layout Gudang.</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!dirty || saving || frontInvalid} onClick={save}><Save />{saving ? 'Menyimpan…' : 'Simpan konfigurasi'}</Button>
          <Button size="sm" variant="outline" disabled={!dirty || saving} onClick={() => setDraft(config)}>Batal</Button>
          {dirty && <span className="text-xs text-muted-foreground">Ada perubahan yang belum disimpan.</span>}
        </div>
      </div>}
    </div>
  );
}
