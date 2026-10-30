import { useMemo } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { koliAisleKey, type KoliSlot } from '@/lib/koli-plan';
import { number, zoneAisle } from '@/lib/warehouse';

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

/** Gambar rak: tiang, balok dan papan per ambalan (A1 di bawah) dengan kotak koli dan keranjang per urutan item. */
export function KoliRackVisual({ slots, aisle, side, rack, highlightShelf }: { slots: KoliSlot[]; aisle: string; side: string; rack: number; highlightShelf?: number }) {
  const rackSlots = useMemo(() => slots.filter(slot => koliAisleKey(slot) === aisle && slot.side === side && slot.rack === rack), [slots, aisle, side, rack]);
  const maxPosition = Math.max(0, ...rackSlots.map(slot => slot.item_position ?? 0));
  const shelves = useMemo(() => [...new Set(rackSlots.map(slot => slot.shelving))].sort((a, b) => b - a)
    .map(shelving => ({ shelving, spots: shelfSpots(rackSlots.filter(slot => slot.shelving === shelving), maxPosition) })), [rackSlots, maxPosition]);
  if (!rackSlots.length) return null;
  const zone = zoneAisle(rackSlots[0]!.zone);

  return (
    <div className="kr-wrap">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Visual rak · Zona {zone} · Sisi {side} · Rak {rack}</p>
        <p className="text-xs text-muted-foreground">Klik koli atau keranjang untuk melihat nama dan qty</p>
      </div>
      <div className="table-scroll">
        <div className="kr-rack" role="group" aria-label={`Rak ${rack} sisi ${side} zona ${zone}`}>
          <div className="kr-post" aria-hidden />
          <div className="kr-levels">
            {shelves.map(shelf => (
              <div key={shelf.shelving} className="kr-level" data-active={highlightShelf === shelf.shelving}>
                <span className="kr-level-label">A{shelf.shelving}</span>
                <div className="kr-items">
                  {shelf.spots.map((spot, index) => {
                    const key = `${shelf.shelving}-${spot.position ?? 'x'}-${spot.slot?.sku ?? 'empty'}-${index}`;
                    if (!spot.slot) return <div key={key} className="kr-spot"><div className="kr-empty" aria-hidden /><span className="kr-pos">{spot.position}</span></div>;
                    const slot = spot.slot;
                    const kind = slot.status === 'Koli' ? 'koli' : slot.status === 'Keranjang' ? 'keranjang' : 'netral';
                    const label = slot.koli ? `${number(slot.koli)}` : slot.keranjang ? '1' : '';
                    return <div key={key} className="kr-spot">
                      <ItemPopover slot={slot}>
                        <button type="button" className={`kr-item kr-${kind}`} title={slot.name} aria-label={`${slot.name || slot.sku}, ${slot.status}, ${slot.koli ? `${slot.koli} koli` : slot.keranjang ? '1 keranjang' : 'tanpa qty'}`}>
                          {label && <span className="kr-qty">{label}</span>}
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
      </div>
      <div className="heat-legend flex-wrap"><i className="kr-legend-koli" /><span>Koli (angka = jumlah koli)</span><i className="kr-legend-keranjang" /><span>Keranjang</span><i className="kr-legend-netral" /><span>Tanpa sell out / isi koli</span><span className="ml-auto">Angka kecil di bawah = urutan item</span></div>
    </div>
  );
}
