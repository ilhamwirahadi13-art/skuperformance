import { useMemo } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { koliAisleKey, physicalShelfKey, SHIFT_SPLIT_FROM_KOLI, type KoliSlot } from '@/lib/koli-plan';
import { physicalLocationLabel, number, zoneAisle } from '@/lib/warehouse';
import { formatCm, orientationLabel, RACK_LENGTH_CM, type ShelfCapacity, type SlotCapacity } from '@/lib/rack-capacity';

export type RackCapacity = { slotCaps: Map<KoliSlot, SlotCapacity>; shelfCaps: Map<string, ShelfCapacity> };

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

function ItemPopover({ slot, cap, children }: { slot: KoliSlot; cap?: SlotCapacity | undefined; children: React.ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent className="w-72" side="top" align="center">
      <p className="line-clamp-3 text-sm font-semibold leading-snug" title={slot.name}>{slot.name || slot.sku}</p>
      <p className="sku-code mb-2">{slot.sku} · {slot.coordinate}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Keterangan</dt><dd className="font-semibold">{slot.status}</dd>
        <dt className="text-muted-foreground">Qty</dt><dd className="font-semibold">{slot.koli ? `${number(slot.koli)} koli` : slot.keranjang ? '1 keranjang' : '—'}</dd>
        <dt className="text-muted-foreground">Sell out</dt><dd>{number(slot.sellOutMonth ?? slot.sellOut)} pcs/bulan · {number(slot.sellOut)} pcs {slot.pcsPerKoli && (slot.sellOutDay ?? 0) > SHIFT_SPLIT_FROM_KOLI * slot.pcsPerKoli ? 'per shift' : 'per hari'}</dd>
        <dt className="text-muted-foreground">Pcs per koli</dt><dd>{slot.pcsPerKoli ? number(slot.pcsPerKoli) : '—'}</dd>
        {slot.from && slot.from !== slot.coordinate && <><dt className="text-muted-foreground">Dari</dt><dd>{slot.from}</dd></>}
        {slot.manual && <><dt className="text-muted-foreground">Penempatan</dt><dd>Manual{slot.area ? ` · ${slot.area}` : ''}</dd></>}
      </dl>
      {cap && cap.status !== 'Tidak dihitung' && <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-2 text-xs">
        <dt className="text-muted-foreground">Kapasitas</dt><dd className="font-semibold">{cap.status}</dd>
        <dt className="text-muted-foreground">Tipe rak</dt><dd>{cap.rackType}</dd>
        <dt className="text-muted-foreground">Jarak bersih</dt><dd>{cap.clearanceCm ? formatCm(cap.clearanceCm) : 'belum diisi'}</dd>
        {cap.capacityKoli != null && <><dt className="text-muted-foreground">Maks di ambalan</dt><dd>{number(cap.capacityKoli)} koli</dd>
          <dt className="text-muted-foreground">Panjang dipakai</dt><dd>{formatCm(cap.widthCm)} / {formatCm(RACK_LENGTH_CM)}</dd></>}
        {cap.front && <><dt className="text-muted-foreground">Depan</dt><dd>{cap.front.koli} koli · {formatCm(cap.front.clearanceCm)} tinggi · {formatCm(cap.front.depthCm)} dalam</dd></>}
        {cap.back && <><dt className="text-muted-foreground">Belakang</dt><dd>{number(cap.back.koli)} koli · {formatCm(cap.back.clearanceCm)} tinggi · {formatCm(cap.back.depthCm)} dalam</dd></>}
        {cap.orientation && <><dt className="text-muted-foreground">Orientasi</dt><dd>{orientationLabel(cap.orientation)}</dd></>}
        {cap.note && <dd className="col-span-2 text-muted-foreground">{cap.note}</dd>}
      </dl>}
    </PopoverContent>
  </Popover>;
}

/** Satu gambar rak: tiang, balok dan papan per ambalan (A1 di bawah) dengan koli/keranjang per urutan item. */
function CapacityBar({ cap, compact }: { cap: ShelfCapacity | undefined; compact?: boolean | undefined }) {
  if (!cap || cap.status === 'Tidak dihitung') return null;
  const text = cap.areas
    ? `${cap.status} · Depan ${formatCm(cap.areas.depan.usedCm)} · Belakang ${formatCm(cap.areas.belakang.usedCm)} / ${formatCm(cap.lengthCm)}`
    : `${cap.status} · terpakai ${formatCm(cap.usedCm)} / ${formatCm(cap.lengthCm)} · sisa ${formatCm(cap.remainingCm)}`;
  return <div className="kr-cap" data-status={cap.status} title={text}>
    <div className="kr-cap-track"><div className="kr-cap-fill" style={{ width: `${Math.min(100, cap.usedCm / cap.lengthCm * 100)}%` }} /></div>
    {!compact && <span className="kr-cap-text">{text}</span>}
  </div>;
}

function RackDrawing({ rackSlots, label, compact, maxKoli, highlightShelf, selectedShelf, onSelectShelf, capacity }: {
  rackSlots: KoliSlot[]; label: string; compact?: boolean; maxKoli: number; highlightShelf?: number | undefined; selectedShelf?: string | null | undefined; onSelectShelf?: ((key: string | null) => void) | undefined; capacity?: RackCapacity | undefined;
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
                  <ItemPopover slot={slot} cap={capacity?.slotCaps.get(slot)}>
                    <button type="button" className={`kr-item kr-${kind}`} data-level={kind === 'koli' ? level(slot.koli, maxKoli) : undefined} title={slot.name} aria-label={`${slot.name || slot.sku}, ${slot.status}, ${slot.koli ? `${slot.koli} koli` : slot.keranjang ? '1 keranjang' : 'tanpa qty'}`}>
                      {qty && <span className="kr-qty">{qty}</span>}
                    </button>
                  </ItemPopover>
                  <span className="kr-pos">{spot.position ?? '?'}</span>
                </div>;
              })}
            </div>
            <div className="kr-board" aria-hidden />
            <CapacityBar cap={capacity?.shelfCaps.get(shelf.key)} compact={compact} />
          </div>
        ))}
      </div>
      <div className="kr-post" aria-hidden />
    </div>
  );
}

function Legend() {
  return <div className="heat-legend flex-wrap"><i className="kr-legend-koli" /><span>Koli (angka = jumlah koli, lebih gelap = lebih banyak)</span><i className="kr-legend-keranjang" /><span>Keranjang</span><i className="kr-legend-netral" /><span>Tanpa sell out / isi koli</span><i className="kr-legend-cap" /><span>Garis di bawah ambalan = panjang rak terpakai (hijau layak, merah melebihi, kuning belum lengkap)</span><span className="kr-conveyor">C</span><span>Conveyor</span><span className="ml-auto">Angka kecil di bawah = urutan item</span></div>;
}

/** Gambar satu rak (detail dari sel heatmap tabel). */
export function KoliRackVisual({ slots, aisle, side, rack, highlightShelf, capacity, rackType }: { slots: KoliSlot[]; aisle: string; side: string; rack: number; highlightShelf?: number; capacity?: RackCapacity; rackType?: string }) {
  const rackSlots = useMemo(() => slots.filter(slot => koliAisleKey(slot) === aisle && slot.side === side && slot.rack === rack), [slots, aisle, side, rack]);
  if (!rackSlots.length) return null;
  const zone = zoneAisle(rackSlots[0]!.zone);
  const maxKoli = Math.max(0, ...rackSlots.map(slot => slot.koli));
  return (
    <div className="kr-wrap">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Visual rak · Zona {zone} · Sisi {side} · Rak {rack}{rackType && <span className="abc-badge ml-2">{rackType}</span>}</p>
        <p className="text-xs text-muted-foreground">Klik koli atau keranjang untuk melihat nama dan qty</p>
      </div>
      <div className="table-scroll"><RackDrawing rackSlots={rackSlots} label={`Rak ${rack} sisi ${side} zona ${zone}`} maxKoli={maxKoli} highlightShelf={highlightShelf} capacity={capacity} /></div>
      <Legend />
    </div>
  );
}

/** Heatmap berbentuk gambar rak: per lorong, tiap sisi menampilkan rak-raknya berjajar. */
export function KoliRackAisles({ slots, aisles, selected, onSelect, capacity, conveyorRacks }: { slots: KoliSlot[]; aisles: Set<string>; selected: string | null; onSelect: (key: string | null) => void; capacity?: RackCapacity; conveyorRacks?: Set<string> }) {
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
        return { aisle, zone: zoneAisle(sample.zone), title: `${physicalLocationLabel(sample.location_type)} · Zona ${zoneAisle(sample.zone)}`, sides, maxKoli: Math.max(0, ...list.map(slot => slot.koli)) };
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
                        <p className="kr-rack-title">Rak {rack.rack}{conveyorRacks?.has([group.aisle, side.side, rack.rack].join('|')) && <span className="kr-conveyor" title="Conveyor">C</span>}</p>
                        <RackDrawing compact rackSlots={rack.slots} label={`Rak ${rack.rack} sisi ${side.side} zona ${group.zone}`} maxKoli={group.maxKoli} selectedShelf={selected} onSelectShelf={onSelect} capacity={capacity} />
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
