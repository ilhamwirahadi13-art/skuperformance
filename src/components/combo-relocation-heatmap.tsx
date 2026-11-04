import { useMemo } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadComboResultCsv, koliStatusLabel, type ComboResultRow, type PackOutcome } from '@/lib/combo-relocation';
import { koliAisleKey, physicalShelfKey } from '@/lib/koli-plan';
import { formatCm, formatM2 } from '@/lib/rack-capacity';
import { physicalLocationLabel, coordinateLabel, number, shortName, zoneAisle, type WarehouseRow } from '@/lib/warehouse';

type Shelf = { key: string; label: string; side: string; rack: number; shelving: number; before: WarehouseRow[]; after: ComboResultRow[]; koli: number; keranjang: number; combos: number; over: boolean; changed: boolean };

const outcomeTone: Record<PackOutcome, string> = { 'Satu ambalan kombinasi': 'a', 'Dipindah': 'a', 'Tetap': 'b', 'Ke rak akhir': 'c', 'Mengisi sisa ambalan': 'b', 'Tidak mendapat ambalan': 'c', 'Tidak dihitung ulang': 'c' };
const position = (coordinate: string) => Number(coordinate.split('.').at(-1)) || 999;

/**
 * Satu heatmap per lorong: Before = isi ambalan di Layout Gudang, After = susunan baru menurut kebutuhan koli.
 * Semua ambalan Layout Gudang ditampilkan, termasuk yang kosong setelah rekomendasi.
 */
export function ComboRelocationHeatmap({ layout, rows, aisle, selected, onSelect }: { layout: WarehouseRow[]; rows: ComboResultRow[]; aisle: string; selected: string | null; onSelect: (key: string | null) => void }) {
  const groups = useMemo(() => {
    const byAisle = new Map<string, Map<string, Shelf>>();
    const shelfFor = (row: WarehouseRow) => {
      const aisleKey = koliAisleKey(row);
      const shelves = byAisle.get(aisleKey) ?? new Map<string, Shelf>();
      byAisle.set(aisleKey, shelves);
      const key = physicalShelfKey(row);
      const shelf = shelves.get(key) ?? { key, label: `${row.location_type ?? 'D'}${zoneAisle(row.zone)}${row.side}-${row.rack}.${row.shelving}`, side: row.side, rack: row.rack, shelving: row.shelving, before: [], after: [], koli: 0, keranjang: 0, combos: 0, over: false, changed: false };
      shelves.set(key, shelf);
      return shelf;
    };
    for (const row of layout) { if (aisle !== 'all' && koliAisleKey(row) !== aisle) continue; shelfFor(row).before.push(row); }
    const all = new Map([...byAisle.values()].flatMap(m => [...m]));
    for (const row of rows) {
      if (!row.shelfKey) continue;
      const shelf = all.get(row.shelfKey);
      if (!shelf) continue;
      shelf.after.push(row);
      if (row.koliStatus === 'Koli') shelf.koli += row.koli; else if (row.koliStatus === 'Keranjang' || (row.koliStatus === 'Tanpa sell out' && row.after !== '—')) shelf.keranjang += 1;
      if (row.kind === 'Satu ambalan kombinasi') shelf.combos++;
      if (row.shelfStatus === 'Tidak layak') shelf.over = true;
    }
    for (const shelf of all.values()) {
      const before = new Set(shelf.before.map(r => r.sku)), after = new Set(shelf.after.map(r => r.sku));
      shelf.changed = before.size !== after.size || [...after].some(sku => !before.has(sku));
    }
    return [...byAisle].sort(([a], [b]) => a.localeCompare(b)).map(([key, shelves]) => {
      const [type, letter] = key.split('|');
      const list = [...shelves.values()];
      const racks = [...new Set(list.map(s => s.rack))].sort((a, b) => a - b);
      const lines = [...new Set(list.map(s => `${s.side}|${s.shelving}`))].map(l => { const [side, shelving] = l.split('|'); return { side: side!, shelving: Number(shelving) }; })
        .sort((a, b) => a.side.localeCompare(b.side) || b.shelving - a.shelving);
      const cell = new Map(list.map(s => [`${s.side}|${s.shelving}|${s.rack}`, s]));
      return { key, title: `${physicalLocationLabel(type)} · Zona ${letter}`, racks, lines, cell, changed: list.filter(s => s.changed).length, total: list.length, shelves };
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
              <caption className="sr-only">Isi ambalan Before dan After, {group.title}</caption>
              <thead><tr><th>Sisi · Ambalan</th>{group.racks.map(rack => <th key={rack}>Rak {rack}</th>)}</tr></thead>
              <tbody>{group.lines.map(line => <tr key={`${line.side}-${line.shelving}`}>
                <th>Sisi {line.side} · A{line.shelving}</th>
                {group.racks.map(rack => {
                  const shelf = group.cell.get(`${line.side}|${line.shelving}|${rack}`);
                  if (!shelf) return <td key={rack}><div className="kk-cell" aria-hidden /></td>;
                  const tone = !shelf.after.length ? 'cr-none' : shelf.koli ? 'cr-done' : shelf.after.some(r => r.koliStatus === 'Keranjang') ? 'cr-swap' : 'cr-back';
                  const head = `${shelf.over ? '⚠ ' : ''}${shelf.combos ? '◆ ' : ''}${number(shelf.before.length)} → ${number(shelf.after.length)} SKU`;
                  const load = shelf.koli ? `${number(shelf.koli)} koli` : shelf.keranjang ? `${number(shelf.keranjang)} krj` : shelf.after.length ? 'tanpa kebutuhan' : 'kosong';
                  const status = `${shelf.before.length} SKU sekarang, ${shelf.after.length} SKU setelah rekomendasi, ${load}${shelf.combos ? `, ${shelf.combos} SKU kombinasi` : ''}${shelf.over ? ', melebihi kapasitas' : ''}`;
                  return <td key={rack}><button type="button" className={`kk-cell ${tone}`} aria-pressed={selected === shelf.key} title={`${shelf.label}: ${status}`} aria-label={`Rak ${rack} sisi ${line.side} ambalan ${line.shelving}: ${status}`} onClick={() => onSelect(selected === shelf.key ? null : shelf.key)}>
                    <span className="block">{head}</span><span className="block font-normal opacity-80">{load}</span>
                  </button></td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
          {detail && group.shelves.has(detail.key) && <ShelfDetail shelf={detail} onClose={() => onSelect(null)} />}
        </div>
      ))}
      <div className="heat-legend flex-wrap"><i className="cr-done" /><span>Ambalan koli</span><i className="cr-swap" /><span>Ambalan keranjang</span><i className="cr-back" /><span>Keranjang SKU tanpa sell out (rak akhir)</span><i className="cr-none" /><span>Kosong setelah rekomendasi</span><span>◆ ada kombinasi satu ambalan · ⚠ melebihi kapasitas · angka = SKU Before → After</span></div>
    </div>
  );
}

function ShelfDetail({ shelf, onClose }: { shelf: Shelf; onClose: () => void }) {
  const before = [...shelf.before].sort((a, b) => (a.item_position ?? 999) - (b.item_position ?? 999));
  const after = [...shelf.after].sort((a, b) => position(a.after) - position(b.after));
  const cap = after.find(r => r.shelfUsedCm != null);
  const first = after[0];
  return (
    <div className="mt-3 rounded-md border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">Ambalan {shelf.label} · Before → After</div>
          <div className="text-xs text-muted-foreground">
            {first ? <>{first.rackType} · jarak bersih {first.clearanceCm != null ? formatCm(first.clearanceCm) : 'belum diisi'}</> : 'Kosong setelah rekomendasi'}
            {cap && <> · terpakai {formatCm(cap.shelfUsedCm!)} · sisa {formatCm(cap.shelfRemainingCm!)} ({formatM2(cap.shelfRemainingM2!)}) · {cap.shelfStatus}</>}
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={!after.length} onClick={() => downloadComboResultCsv(after, `perpindahan-${shelf.label}.csv`)}><Download />Unduh ambalan</Button>
          <Button size="icon" variant="ghost" aria-label="Tutup detail ambalan" onClick={onClose}><X /></Button>
        </div>
      </div>
      <div className="space-y-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Before · Layout Gudang ({number(before.length)} SKU)</p>
          <div className="table-scroll"><table className="sku-table"><thead><tr><th>Posisi</th><th>Produk / SKU</th><th className="number-cell">Stok</th></tr></thead><tbody>
            {before.map(r => <tr key={coordinateLabel(r) + r.sku}><td className="font-mono text-xs">{coordinateLabel(r)}</td><td className="product-cell"><div className="product-name" title={r.name}>{shortName(r.name)}</div><div className="sku-code">{r.sku}</div></td><td className="number-cell">{number(r.qty)}</td></tr>)}
            {!before.length && <tr><td colSpan={3} className="py-4 text-center text-xs text-muted-foreground">Kosong</td></tr>}
          </tbody></table></div>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">After · rekomendasi ({number(after.length)} SKU)</p>
          <div className="table-scroll"><table className="sku-table"><thead><tr><th>Posisi</th><th>Produk / SKU</th><th>Status</th><th className="number-cell">Per shift</th><th>Kapasitas</th></tr></thead><tbody>
            {after.map(r => <tr key={r.after + r.sku}>
              <td className="font-mono text-xs">{r.after}</td>
              <td className="product-cell"><div className="product-name" title={r.name}>{shortName(r.name)}</div><div className="sku-code">{r.sku}{r.before !== r.after && <> · dari {r.before}</>}</div>{r.group && <div className="text-xs text-muted-foreground" title={r.group}>{shortName(r.group)}</div>}</td>
              <td><span className={`abc-badge ${outcomeTone[r.kind]}`}>{r.kind}</span></td>
              <td className="number-cell">{r.koliStatus === 'Koli' ? `${number(r.koli)} koli` : r.koliStatus === 'Keranjang' || r.koliStatus === 'Tanpa sell out' ? '1 krj' : <span className="text-xs text-muted-foreground">{koliStatusLabel(r.koliStatus)}</span>}<div className="text-xs text-muted-foreground">{number(r.comboQty)} pcs</div></td>
              <td className="text-xs">{r.capacityKoli != null ? <>maks {number(r.capacityKoli)} koli · {formatCm(r.usedCm)}<div className="text-muted-foreground">{r.capacityStatus}</div></> : <span className="text-muted-foreground">{r.capacityStatus}</span>}</td>
            </tr>)}
            {!after.length && <tr><td colSpan={5} className="py-4 text-center text-xs text-muted-foreground">Kosong setelah rekomendasi</td></tr>}
          </tbody></table></div>
        </div>
      </div>
    </div>
  );
}
