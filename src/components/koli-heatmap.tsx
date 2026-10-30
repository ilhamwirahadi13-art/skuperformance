import { useMemo } from 'react';
import { koliAisleKey, physicalShelfKey, shelfKind, type KoliSlot, type ShelfKind } from '@/lib/koli-plan';
import { locationLabel, number, zoneAisle, type LocationType } from '@/lib/warehouse';

type Cell = { key: string; kind: ShelfKind; koli: number; keranjang: number; slots: KoliSlot[] };

function level(value: number, max: number) {
  if (!max || value <= 0) return 1;
  return Math.min(3, Math.max(1, Math.ceil(value / max * 3)));
}

/** Heatmap per lorong: baris = sisi × ambalan (4 di atas, 1 di bawah), kolom = nomor rak; warna = jenis isi ambalan. */
export function KoliHeatmap({ slots, aisles, selected, onSelect }: { slots: KoliSlot[]; aisles: Set<string>; selected: string | null; onSelect: (key: string | null) => void }) {
  const groups = useMemo(() => {
    const byAisle = new Map<string, Map<string, KoliSlot[]>>();
    for (const slot of slots) {
      const aisle = koliAisleKey(slot);
      if (!aisles.has(aisle)) continue;
      const shelves = byAisle.get(aisle) ?? new Map<string, KoliSlot[]>();
      const key = physicalShelfKey(slot);
      shelves.set(key, [...(shelves.get(key) ?? []), slot]);
      byAisle.set(aisle, shelves);
    }
    return [...byAisle].sort(([a], [b]) => a.localeCompare(b)).map(([aisle, shelves]) => {
      const cells = new Map<string, Cell>();
      for (const [key, list] of shelves) cells.set(key, { key, kind: shelfKind(list), koli: list.reduce((s, x) => s + x.koli, 0), keranjang: list.reduce((s, x) => s + x.keranjang, 0), slots: list });
      const sample = [...shelves.values()][0]![0]!;
      const racks = [...new Set([...shelves.values()].map(list => list[0]!.rack))].sort((a, b) => a - b);
      const lines = [...new Set([...shelves.values()].map(list => `${list[0]!.side}|${list[0]!.shelving}`))]
        .map(line => { const [side, shelving] = line.split('|'); return { side: side!, shelving: Number(shelving) }; })
        .sort((a, b) => a.side.localeCompare(b.side) || b.shelving - a.shelving);
      const maxKoli = Math.max(0, ...[...cells.values()].map(cell => cell.koli));
      const maxKeranjang = Math.max(0, ...[...cells.values()].map(cell => cell.keranjang));
      const mixed = [...cells.values()].filter(cell => cell.kind === 'Campur').length;
      const active = [...cells.values()].some(cell => cell.kind !== 'Netral');
      return { active, aisle, title: `${locationLabel({ location_type: (sample.location_type ?? 'D') as LocationType })} · Zona ${zoneAisle(sample.zone)}`, cells, racks, lines, maxKoli, maxKeranjang, mixed };
    }).filter(group => group.active);
  }, [slots, aisles]);

  if (!groups.length) return <p className="py-6 text-sm text-muted-foreground">Belum ada SKU koli atau keranjang di lorong pilihan ini.</p>;
  return (
    <div className="space-y-6">
      {groups.map(group => (
        <div key={group.aisle}>
          <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">{group.title}{group.mixed > 0 && <span className="abc-badge b">{group.mixed} ambalan campur</span>}</h3>
          <div className="table-scroll">
            <table className="heatmap-table">
              <caption className="sr-only">Koli dan keranjang per ambalan, {group.title}</caption>
              <thead><tr><th>Sisi · Ambalan</th>{group.racks.map(rack => <th key={rack}>Rak {rack}</th>)}</tr></thead>
              <tbody>{group.lines.map(line => <tr key={`${line.side}-${line.shelving}`}>
                <th>Sisi {line.side} · A{line.shelving}</th>
                {group.racks.map(rack => {
                  const cell = [...group.cells.values()].find(item => item.slots[0]!.side === line.side && item.slots[0]!.shelving === line.shelving && item.slots[0]!.rack === rack);
                  if (!cell) return <td key={rack}><div className="kk-cell" aria-hidden /></td>;
                  const tone = cell.kind === 'Koli' ? `kk-koli-${level(cell.koli, group.maxKoli)}` : cell.kind === 'Keranjang' ? `kk-keranjang-${level(cell.keranjang, group.maxKeranjang)}` : cell.kind === 'Campur' ? 'kk-campur' : 'kk-netral';
                  const text = cell.kind === 'Koli' ? `${number(cell.koli)} koli` : cell.kind === 'Keranjang' ? `${number(cell.keranjang)} krj` : cell.kind === 'Campur' ? `${number(cell.koli)} koli · ${number(cell.keranjang)} krj` : '—';
                  return <td key={rack}><button type="button" className={`kk-cell ${tone}`} aria-pressed={selected === cell.key} title={`${cell.kind} · ${cell.slots.length} SKU`} aria-label={`Rak ${rack} sisi ${line.side} ambalan ${line.shelving}: ${cell.kind}, ${text}`} onClick={() => onSelect(selected === cell.key ? null : cell.key)}>{text}</button></td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      ))}
      <div className="heat-legend flex-wrap"><i className="kk-koli-2" /><span>Koli saja</span><i className="kk-keranjang-2" /><span>Keranjang saja</span><i className="kk-campur" /><span>Campur</span><i className="kk-netral" /><span>Tanpa koli/keranjang</span><span className="ml-auto">Warna lebih tua = jumlah lebih banyak</span></div>
    </div>
  );
}
