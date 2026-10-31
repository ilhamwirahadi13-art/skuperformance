import { useMemo } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadComboResultCsv, koliStatusLabel, type ComboResultRow, type SlotOutcomeKind } from '@/lib/combo-relocation';
import { koliAisleKey, physicalShelfKey } from '@/lib/koli-plan';
import { formatCm, formatM2 } from '@/lib/rack-capacity';
import { locationLabel, number, shortName, zoneAisle, type LocationType, type WarehouseRow } from '@/lib/warehouse';

type Shelf = { key: string; label: string; side: string; rack: number; shelving: number; rows: ComboResultRow[]; moved: number; swapped: number; forward: number; back: number; over: boolean; done: number; before: number; after: number };

const kindTone: Record<SlotOutcomeKind, string> = { 'Dipindah': 'a', 'Maju ke depan': 'a', 'Tukar posisi': 'b', 'Ke rak akhir': 'c', 'Sudah satu ambalan': 'b', 'Tidak termasuk': 'c' };

/** Satu heatmap Before (Layout Gudang) → After (rekomendasi kombinasi) untuk semua ambalan, termasuk yang tidak berubah. */
export function ComboRelocationHeatmap({ layout, rows, aisle, selected, onSelect }: { layout: WarehouseRow[]; rows: ComboResultRow[]; aisle: string; selected: string | null; onSelect: (key: string | null) => void }) {
  const groups = useMemo(() => {
    const byAisle = new Map<string, Map<string, Shelf>>();
    for (const row of rows) {
      const place = layout[row.slot]!;
      const aisleKey = koliAisleKey(place);
      if (aisle !== 'all' && aisleKey !== aisle) continue;
      const shelves = byAisle.get(aisleKey) ?? new Map<string, Shelf>();
      const key = physicalShelfKey(place);
      const shelf = shelves.get(key) ?? { key, label: `${place.location_type ?? 'D'}${zoneAisle(place.zone)}${place.side}-${place.rack}.${place.shelving}`, side: place.side, rack: place.rack, shelving: place.shelving, rows: [], moved: 0, swapped: 0, forward: 0, back: 0, over: false, done: 0, before: 0, after: 0 };
      shelf.rows.push(row);
      if (row.kind === 'Dipindah') shelf.moved++; else if (row.kind === 'Tukar posisi') shelf.swapped++; else if (row.kind === 'Maju ke depan') shelf.forward++; else if (row.kind === 'Ke rak akhir') shelf.back++; else if (row.kind === 'Sudah satu ambalan') shelf.done++;
      if (row.shelfStatus === 'Tidak layak') shelf.over = true;
      shelf.before += place.qty; shelf.after += row.qty;
      shelves.set(key, shelf);
      byAisle.set(aisleKey, shelves);
    }
    return [...byAisle].sort(([a], [b]) => a.localeCompare(b)).map(([key, shelves]) => {
      const [type, letter] = key.split('|');
      const list = [...shelves.values()];
      const racks = [...new Set(list.map(s => s.rack))].sort((a, b) => a - b);
      const lines = [...new Set(list.map(s => `${s.side}|${s.shelving}`))].map(l => { const [side, shelving] = l.split('|'); return { side: side!, shelving: Number(shelving) }; })
        .sort((a, b) => a.side.localeCompare(b.side) || b.shelving - a.shelving);
      const cell = new Map(list.map(s => [`${s.side}|${s.shelving}|${s.rack}`, s]));
      const changed = list.filter(s => s.moved + s.swapped + s.forward + s.back > 0).length;
      return { key, title: `${locationLabel({ location_type: type as LocationType })} · Zona ${letter}`, racks, lines, cell, changed, total: list.length, shelves };
    });
  }, [layout, rows, aisle]);

  const detail = useMemo(() => {
    if (!selected) return null;
    for (const g of groups) { const shelf = g.shelves.get(selected); if (shelf) return shelf; }
    return null;
  }, [groups, selected]);

  if (!groups.length) return <p className="py-6 text-sm text-muted-foreground">Tidak ada ambalan di lorong ini.</p>;
  return (
    <div className="space-y-6">
      {groups.map(group => (
        <div key={group.key}>
          <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">{group.title}<span className="text-xs font-normal text-muted-foreground">{number(group.changed)} dari {number(group.total)} ambalan berubah</span></h3>
          <div className="table-scroll">
            <table className="heatmap-table">
              <caption className="sr-only">Perpindahan SKU Before dan After per ambalan, {group.title}</caption>
              <thead><tr><th>Sisi · Ambalan</th>{group.racks.map(rack => <th key={rack}>Rak {rack}</th>)}</tr></thead>
              <tbody>{group.lines.map(line => <tr key={`${line.side}-${line.shelving}`}>
                <th>Sisi {line.side} · A{line.shelving}</th>
                {group.racks.map(rack => {
                  const shelf = group.cell.get(`${line.side}|${line.shelving}|${rack}`);
                  if (!shelf) return <td key={rack}><div className="kk-cell" aria-hidden /></td>;
                  const changed = shelf.moved + shelf.swapped + shelf.forward + shelf.back;
                  const tone = shelf.moved ? 'cr-moved' : shelf.forward ? 'cr-forward' : shelf.swapped ? 'cr-swap' : shelf.back ? 'cr-back' : shelf.done ? 'cr-done' : 'cr-none';
                  const head = `${shelf.over ? '⚠ ' : ''}${changed ? `⇄ ${number(changed)} SKU` : shelf.done ? `✓ ${number(shelf.done)} kombinasi` : `${number(shelf.rows.length)} SKU`}`;
                  const status = (changed ? `${number(shelf.moved)} kombinasi masuk, ${number(shelf.forward)} maju ke depan, ${number(shelf.back)} ke rak akhir, ${number(shelf.swapped)} tukar posisi` : shelf.done ? 'kombinasi sudah satu ambalan' : 'tidak termasuk kombinasi') + (shelf.over ? ' · melebihi kapasitas' : '');
                  return <td key={rack}><button type="button" className={`kk-cell ${tone}`} aria-pressed={selected === shelf.key} title={`${shelf.label}: ${status} · qty ${number(shelf.before)} → ${number(shelf.after)}`} aria-label={`Rak ${rack} sisi ${line.side} ambalan ${line.shelving}: ${status}`} onClick={() => onSelect(selected === shelf.key ? null : shelf.key)}>
                    <span className="block">{head}</span><span className="block font-normal opacity-80">{number(shelf.before)} → {number(shelf.after)}</span>
                  </button></td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
          {detail && group.shelves.has(detail.key) && <ShelfDetail shelf={detail} layout={layout} onClose={() => onSelect(null)} />}
        </div>
      ))}
      <div className="heat-legend flex-wrap"><i className="cr-moved" /><span>SKU kombinasi masuk</span><i className="cr-forward" /><span>SKU aktif maju ke depan</span><i className="cr-swap" /><span>Tukar posisi kombinasi</span><i className="cr-back" /><span>SKU tanpa kombinasi/sell out ke rak akhir</span><i className="cr-done" /><span>Kombinasi sudah satu ambalan</span><i className="cr-none" /><span>Tidak termasuk kombinasi</span><span className="ml-auto">⚠ = melebihi kapasitas · angka bawah = qty Before → After</span></div>
    </div>
  );
}

function ShelfDetail({ shelf, layout, onClose }: { shelf: Shelf; layout: WarehouseRow[]; onClose: () => void }) {
  const list = [...shelf.rows].sort((a, b) => (layout[a.slot]!.item_position ?? 999) - (layout[b.slot]!.item_position ?? 999));
  const cap = list.find(r => r.shelfUsedCm != null);
  const first = list[0];
  const clearance = first?.clearanceCm ?? null;
  return (
    <div className="mt-3 rounded-md border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">Ambalan {shelf.label} · Before → After</div>
          <div className="text-xs text-muted-foreground">
            {first?.rackType} · jarak bersih {clearance != null ? formatCm(clearance) : 'belum diisi'}
            {cap ? <> · terpakai {formatCm(cap.shelfUsedCm!)} · sisa {formatCm(cap.shelfRemainingCm!)} ({formatM2(cap.shelfRemainingM2!)}) · {cap.shelfStatus}</> : ' · kapasitas belum bisa dihitung (perlu qty kombinasi, pcs per koli dan ukuran koli)'}
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => downloadComboResultCsv(list, `perpindahan-${shelf.label}.csv`)}><Download />Unduh ambalan</Button>
          <Button size="icon" variant="ghost" aria-label="Tutup detail ambalan" onClick={onClose}><X /></Button>
        </div>
      </div>
      <div className="table-scroll"><table className="sku-table"><thead><tr><th>Posisi</th><th>Before (Layout Gudang)</th><th>After (rekomendasi)</th><th>Status</th><th className="number-cell">Qty</th><th className="number-cell">Koli</th><th>Kapasitas</th></tr></thead><tbody>
        {list.map(r => { const before = layout[r.slot]!; return <tr key={r.slot}>
          <td className="font-mono text-xs">{r.after}</td>
          <td className="product-cell"><div className="product-name" title={before.name}>{shortName(before.name)}</div><div className="sku-code">{before.sku} · {before.qty.toLocaleString('id-ID')} pcs</div></td>
          <td className="product-cell"><div className="product-name" title={r.name}>{shortName(r.name)}</div><div className="sku-code">{r.sku}{r.before !== r.after && <> · dari {r.before}</>}</div>{r.group && <div className="text-xs text-muted-foreground" title={r.group}>{shortName(r.group)}</div>}</td>
          <td><span className={`abc-badge ${kindTone[r.kind]}`}>{r.kind}</span></td>
          <td className="number-cell">{number(r.qty)}</td>
          <td className="number-cell">{r.koliStatus === 'Koli' ? `${number(r.koli)} koli` : r.koliStatus === 'Keranjang' ? '1 krj' : <span className="text-xs text-muted-foreground">{koliStatusLabel(r.koliStatus)}</span>}</td>
          <td className="text-xs">{r.capacityKoli != null ? <>maks {number(r.capacityKoli)} koli · {formatCm(r.usedCm)}<div className="text-muted-foreground">{r.capacityStatus}</div></> : <span className="text-muted-foreground">{r.capacityStatus}</span>}</td>
        </tr>; })}
      </tbody></table></div>
    </div>
  );
}
