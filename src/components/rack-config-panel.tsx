import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Ruler, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { koliAisleKey, type KoliSlot } from '@/lib/koli-plan';
import { CONVEYOR_FRONT_MAX_KOLI, CONVEYOR_SHELVES, formatCm, formatM2, NON_CONVEYOR_SHELF_COUNTS, normalizeRackConfig, RACK_AREA_M2, RACK_DEPTH_CM, RACK_LENGTH_CM, rackId, type ConveyorShelf, type RackConfig, type RackSetting } from '@/lib/rack-capacity';
import { saveRackConfig } from '@/lib/rack-config-sync';
import { locationLabel, zoneAisle, type LocationType } from '@/lib/warehouse';

const cmValue = (value: string) => { const n = Number(value.replace(',', '.')); return value.trim() && Number.isFinite(n) && n > 0 ? n : null; };
const conveyorLabel: Record<ConveyorShelf, string> = { '1': 'Ambalan 1', '2-depan': `Ambalan 2 Depan (maks ${CONVEYOR_FRONT_MAX_KOLI} koli)`, '2-belakang': 'Ambalan 2 Belakang (sesuai dimensi koli)', '3': 'Ambalan 3', '4': 'Ambalan 4' };

/** Angka cm dengan teks sendiri, agar koma/titik desimal tidak hilang saat mengetik. */
function CmInput({ value, onChange, label, className = 'h-8 w-24' }: { value: number | null; onChange: (value: number | null) => void; label: string; className?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','));
  useEffect(() => { if (cmValue(text) !== value) setText(value == null ? '' : String(value).replace('.', ',')); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Input className={className} inputMode="decimal" aria-label={label} placeholder="cm" value={text} onChange={e => { setText(e.target.value); onChange(cmValue(e.target.value)); }} />;
}

const settingValue = (setting?: RackSetting) => !setting ? 'auto' : setting.type === 'Conveyor' ? 'conveyor' : setting.shelves ? `nc-${setting.shelves}` : 'auto';
const settingFrom = (value: string): RackSetting | null => value === 'conveyor' ? { type: 'Conveyor' } : value.startsWith('nc-') ? { type: 'Non-Conveyor', shelves: Number(value.slice(3)) } : null;

/** Master Rack Configuration: dimensi dasar, jarak bersih per tipe rak, dan tipe/jumlah ambalan per rak. */
export function RackConfigPanel({ config, slots, layoutShelves, onSaved }: { config: RackConfig; slots: KoliSlot[]; layoutShelves: Map<string, number>; onSaved: (config: RackConfig) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(config);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(config), [config]);
  const dirty = JSON.stringify(normalizeRackConfig(draft)) !== JSON.stringify(config);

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
  const conveyorCount = Object.values(config.racks).filter(setting => setting.type === 'Conveyor').length;
  const frontInvalid = draft.conveyorFrontDepthCm != null && draft.conveyorFrontDepthCm >= RACK_DEPTH_CM;

  const setRack = (id: string, value: string) => setDraft(d => {
    const racks = { ...d.racks }; const setting = settingFrom(value);
    if (setting) racks[id] = setting; else delete racks[id];
    return { ...d, racks };
  });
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
          {formatCm(RACK_LENGTH_CM)} × {formatCm(RACK_DEPTH_CM)} · {formatM2(RACK_AREA_M2)} · {conveyorCount} rak Conveyor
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

        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">A. Non-Conveyor · jarak bersih per ambalan</p>
            <p className="mb-2 text-xs text-muted-foreground">Ditentukan oleh jumlah ambalan rak.</p>
            <table className="sku-table w-auto"><thead><tr><th>Jumlah ambalan</th><th>Jarak bersih</th></tr></thead>
              <tbody>{NON_CONVEYOR_SHELF_COUNTS.map(count => <tr key={count}><td className="font-semibold">{count} ambalan</td>
                <td><CmInput label={`Jarak bersih Non-Conveyor ${count} ambalan (cm)`} value={draft.nonConveyorClearance[String(count)] ?? null} onChange={cm => setDraft(d => ({ ...d, nonConveyorClearance: { ...d.nonConveyorClearance, [String(count)]: cm } }))} /></td></tr>)}</tbody>
            </table>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">B. Conveyor · jarak bersih per ambalan</p>
            <p className="mb-2 text-xs text-muted-foreground">Ambalan 2 punya area Depan dan Belakang terpisah.</p>
            <table className="sku-table w-auto"><thead><tr><th>Ambalan</th><th>Jarak bersih</th></tr></thead>
              <tbody>{CONVEYOR_SHELVES.map(shelf => <tr key={shelf}><td className="font-semibold">{conveyorLabel[shelf]}</td>
                <td><CmInput label={`Jarak bersih Conveyor ${conveyorLabel[shelf]} (cm)`} value={draft.conveyorClearance[shelf]} onChange={cm => setDraft(d => ({ ...d, conveyorClearance: { ...d.conveyorClearance, [shelf]: cm } }))} /></td></tr>)}</tbody>
            </table>
            <label className="mt-3 flex items-center gap-2 text-sm">Kedalaman area Depan (opsional)
              <CmInput label="Kedalaman area Depan Conveyor Ambalan 2 (cm)" value={draft.conveyorFrontDepthCm} onChange={cm => setDraft(d => ({ ...d, conveyorFrontDepthCm: cm }))} />cm
            </label>
            <p className="mt-1 text-xs text-muted-foreground">{frontInvalid ? 'Kedalaman Depan harus kurang dari 60 cm.' : draft.conveyorFrontDepthCm ? `Belakang = ${formatCm(RACK_DEPTH_CM - draft.conveyorFrontDepthCm)}.` : 'Kosong: area Depan sedalam koli yang ditaruh di depan, Belakang = 60 cm − kedalaman itu.'}</p>
          </div>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rotasi koli</p>
          <label className="flex items-center gap-2 text-sm"><Switch checked={draft.allowTipping} onCheckedChange={value => setDraft(d => ({ ...d, allowTipping: value }))} aria-label="Koli boleh dibalik" />Koli boleh dibalik (tinggi ikut berubah)</label>
          <p className="mt-1 text-xs text-muted-foreground">{draft.allowTipping ? 'Semua 6 orientasi P × L × T dicoba.' : 'Panjang rak 190 cm ÷ L koli, lebar rak 60 cm ÷ P koli, tinggi tetap T.'}</p>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tipe rak per rak</p>
          <p className="mb-2 text-xs text-muted-foreground">Rak yang tidak diatur dianggap Non-Conveyor dengan jumlah ambalan sesuai Layout Gudang. Struktur layout tidak diubah.</p>
          {activeAisle ? <>
            <Select value={activeAisle[0]} onValueChange={setAisle}>
              <SelectTrigger className="mb-3 w-60 bg-card text-xs" aria-label="Lorong"><SelectValue /></SelectTrigger>
              <SelectContent>{aisles.map(([key, entry]) => <SelectItem key={key} value={key}>{entry.label}</SelectItem>)}</SelectContent>
            </Select>
            <div className="space-y-3">{[...activeAisle[1].sides].sort(([a], [b]) => a.localeCompare(b)).map(([side, racks]) => {
              const [type, zone] = activeAisle[0].split('|');
              const ids = [...racks].sort((a, b) => a - b).map(rack => ({ rack, id: rackId({ location_type: type as LocationType, zone: zone!, side, rack }) }));
              return <div key={side}>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold">Sisi {side}</span>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => ids.forEach(({ id }) => setRack(id, 'conveyor'))}>Semua Conveyor</Button>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => ids.forEach(({ id }) => setRack(id, 'auto'))}>Semua sesuai layout</Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{ids.map(({ rack, id }) => {
                  const layout = layoutShelves.get(id);
                  return <label key={rack} className="text-xs"><span className="font-semibold">Rak {rack}</span>
                    <Select value={settingValue(draft.racks[id])} onValueChange={value => setRack(id, value)}>
                      <SelectTrigger className="h-8 bg-card text-xs" aria-label={`Tipe rak ${rack} sisi ${side}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Sesuai layout · NC {layout ?? '?'} amb.</SelectItem>
                        {NON_CONVEYOR_SHELF_COUNTS.map(count => <SelectItem key={count} value={`nc-${count}`}>Non-Conveyor · {count} amb.</SelectItem>)}
                        <SelectItem value="conveyor">Conveyor</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>;
                })}</div>
              </div>;
            })}</div>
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
