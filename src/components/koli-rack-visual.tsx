import { useMemo } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { koliAisleKey, physicalShelfKey, type KoliSlot } from '@/lib/koli-plan';
import { locationLabel, number, zoneAisle, type LocationType } from '@/lib/warehouse';

type Spot = { position: number | null; slot: KoliSlot | null };

/** Positions 1..max per shelf; missing numbers stay as empty gaps so items line up as on the real rack. */
function shelfSpots(list: KoliSlot[], maxPosition: number): Spot[] {
  const sorted = [...list].sort((a, b) => (a.item_position ?? 999) - (b.item_position ?? 999) || a.zone.localeCompare(b.zone) || a.sku.localeCompare(b.sku));
  const spots: Spot[] = [];
  for (let position = 1; position <= maxPosition; position++) {
    const here = sorted.filter(slot => slot.item_position === position);
    if (!here.length) spots.push({ position, slot: null });
    else for (const slot of here) spots.push({ position, slot });
  }
  for (const slot of sorted.filter(slot => slot.item_position == null)) spots.push({ position: null, slot });
  return spots;
}

function level(value: number, max: number) {
  if (!max || value <= 0) return 1;
  return Math.min(3, Math.max(1, Math.ceil(value / max * 3)));
}

function ItemPopover({ slot, children }: { slot: KoliSlot; children: React.ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent className="w-72" side="top" align="center">
      <p className="line-clamp-3 text-sm font-semibold leading-snug" title={slot.name}>{slot.name || slot.sku}</p>
      <p className="sku-code mb-2">{slot.sku} · {slot.coordinate}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Keterangan</dt><dd className="font-semibold">{slot.status}</dd>
        <dt className="text-muted-foreground">Qty</dt><dd className="font-semibold">{slot.koli ? `${number(slot.koli)} koli` : slot.keranjang ? '1 keranjang' : '—'}</dd>
        <dt className="text-muted-foreground">Sell out</dt><dd>{number(slot.sellOut)} pcs</dd>
        <dt className="text-muted-foreground">Pcs per koli</dt><dd>{slot.pcsPerKoli ? number(slot.pcsPerKoli) : '—'}</dd>
        {slot.from && slot.from !== slot.coordinate && <><dt className="text-muted-foreground">Dari</dt><dd>{slot.from}</dd></>}
      </dl>
    </PopoverContent>
  </Popover>;
}

/** Satu gambar rak: tiang, balok dan papan per ambalan (A1 di bawah) dengan koli/keranjang per urutan item. */
function RackDrawing({ rackSlots, label, compact, maxKoli, highlightShelf, selectedShelf, onSelectShelf }: {
  rackSlots: KoliSlot[]; label: string; compact?: boolean; maxKoli: number; highlightShelf?: number | undefined; selectedShelf?: string | null | undefined; onSelectShelf?: ((key: string | null) => void) | undefined;
}) {
  const maxPosition = Math.max(0, ...rackSlots.map(slot => slot.item_position ?? 0));
  const shelves = useMemo(() => [...new Set(rackSlots.map(slot => slot.shelving))].sort((a, b) => b - a)
    .map(shelving => { const list = rackSlots.filter(slot => slot.shelving === shelving); return { shelving, key: physicalShelfKey(list[0]!), spots: shelfSpots(list, maxPosition) }; }), [rackSlots, maxPosition]);

  return (
    <div className={`kr-rack${compact ? ' kr-compact' : ''}`} role="group" aria-label={label}>
      <div className="kr-post" aria-hidden />
      <div className="kr-levels">
        {shelves.map(shelf => (
          <div key={shelf.shelving} className="kr-level" data-active={highlightShelf === shelf.shelving || selectedShelf === shelf.key}>
            {onSelectShelf
              ? <button type="button" className="kr-level-label kr-level-button" aria-pressed={selectedShelf === shelf.key} aria-label={`${label}, ambalan ${shelf.shelving}: lihat isi`} onClick={() => onSelectShelf(selectedShelf === shelf.key ? null : shelf.key)}>A{shelf.shelving}</button>
              : <span className="kr-level-label">A{shelf.shelving}</span>}
            <div className="kr-items">
              {shelf.spots.map((spot, index) => {
                const key = `${shelf.shelving}-${spot.position ?? 'x'}-${spot.slot?.sku ?? 'empty'}-${index}`;
                if (!spot.slot) return <div key={key} className="kr-spot"><div className="kr-empty" aria-hidden /><span className="kr-pos">{spot.position}</span></div>;
                const slot = spot.slot;
                const kind = slot.status === 'Koli' ? 'koli' : slot.status === 'Keranjang' ? 'keranjang' : 'netral';
                const qty = slot.koli ? `${number(slot.koli)}` : slot.keranjang ? '1' : '';
                return <div key={key} className="kr-spot">
                  <ItemPopover slot={slot}>
                    <button type="button" className={`kr-item kr-${kind}`} data-level={kind === 'koli' ? level(slot.koli, maxKoli) : undefined} title={slot.name} aria-label={`${slot.name || slot.sku}, ${slot.status}, ${slot.koli ? `${slot.koli} koli` : slot.keranjang ? '1 keranjang' : 'tanpa qty'}`}>
                      {qty && <span className="kr-qty">{qty}</span>}
                    </button>
                  </ItemPopover>
                  <span className="kr-pos">{spot.position ?? '?'}</span>
                </div>;
              })}
            </div>
            <div className="kr-board" aria-hidden />
          </div>
        ))}
      </div>
      <div className="kr-post" aria-hidden />
    </div>
  );
}

function Legend() {
  return <div className="heat-legend flex-wrap"><i className="kr-legend-koli" /><span>Koli (angka = jumlah koli, lebih gelap = lebih banyak)</span><i className="kr-legend-keranjang" /><span>Keranjang</span><i className="kr-legend-netral" /><span>Tanpa sell out / isi koli</span><span className="ml-auto">Angka kecil di bawah = urutan item</span></div>;
}

/** Gambar satu rak (detail dari sel heatmap tabel). */
export function KoliRackVisual({ slots, aisle, side, rack, highlightShelf }: { slots: KoliSlot[]; aisle: string; side: string; rack: number; highlightShelf?: number }) {
  const rackSlots = useMemo(() => slots.filter(slot => koliAisleKey(slot) === aisle && slot.side === side && slot.rack === rack), [slots, aisle, side, rack]);
  if (!rackSlots.length) return null;
  const zone = zoneAisle(rackSlots[0]!.zone);
  const maxKoli = Math.max(0, ...rackSlots.map(slot => slot.koli));
  return (
    <div className="kr-wrap">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Visual rak · Zona {zone} · Sisi {side} · Rak {rack}</p>
        <p className="text-xs text-muted-foreground">Klik koli atau keranjang untuk melihat nama dan qty</p>
      </div>
      <div className="table-scroll"><RackDrawing rackSlots={rackSlots} label={`Rak ${rack} sisi ${side} zona ${zone}`} maxKoli={maxKoli} highlightShelf={highlightShelf} /></div>
      <Legend />
    </div>
  );
}

/** Heatmap berbentuk gambar rak: per lorong, tiap sisi menampilkan rak-raknya berjajar. */
export function KoliRackAisles({ slots, aisles, selected, onSelect }: { slots: KoliSlot[]; aisles: Set<string>; selected: string | null; onSelect: (key: string | null) => void }) {
  const groups = useMemo(() => {
    const byAisle = new Map<string, KoliSlot[]>();
    for (const slot of slots) {
      const aisle = koliAisleKey(slot);
      if (aisles.has(aisle)) byAisle.set(aisle, [...(byAisle.get(aisle) ?? []), slot]);
    }
    return [...byAisle].sort(([a], [b]) => a.localeCompare(b))
      .filter(([, list]) => list.some(slot => slot.status === 'Koli' || slot.status === 'Keranjang'))
      .map(([aisle, list]) => {
        const sample = list[0]!;
        const sides = [...new Set(list.map(slot => slot.side))].sort().map(side => {
          const sideSlots = list.filter(slot => slot.side === side);
          const racks = [...new Set(sideSlots.map(slot => slot.rack))].sort((a, b) => a - b).map(rack => ({ rack, slots: sideSlots.filter(slot => slot.rack === rack) }));
          return { side, racks };
        });
        return { aisle, zone: zoneAisle(sample.zone), title: `${locationLabel({ location_type: (sample.location_type ?? 'D') as LocationType })} · Zona ${zoneAisle(sample.zone)}`, sides, maxKoli: Math.max(0, ...list.map(slot => slot.koli)) };
      });
  }, [slots, aisles]);

  if (!groups.length) return <p className="py-6 text-sm text-muted-foreground">Belum ada SKU koli atau keranjang di lorong pilihan ini.</p>;
  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">Klik koli atau keranjang untuk melihat nama dan qty · klik label ambalan (A1–A4) untuk melihat isi ambalan.</p>
      {groups.map(group => (
        <div key={group.aisle}>
          <h3 className="mb-2 text-sm font-semibold">{group.title}</h3>
          <div className="space-y-4">
            {group.sides.map(side => (
              <div key={side.side}>
                <p className="mb-1 text-xs font-semibold text-muted-foreground">Sisi {side.side}</p>
                <div className="table-scroll">
                  <div className="kr-row">
                    {side.racks.map(rack => (
                      <div key={rack.rack} className="kr-rack-cell">
                        <p className="kr-rack-title">Rak {rack.rack}</p>
                        <RackDrawing compact rackSlots={rack.slots} label={`Rak ${rack.rack} sisi ${side.side} zona ${group.zone}`} maxKoli={group.maxKoli} selectedShelf={selected} onSelectShelf={onSelect} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <Legend />
    </div>
  );
}
