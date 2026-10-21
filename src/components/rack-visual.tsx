import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { rackShelfItems, type RackReview } from '@/lib/racks';
import { number, shortName } from '@/lib/warehouse';

export function RackVisual({ rack, location }: { rack: RackReview; location: string }) {
  const shelves = rackShelfItems(rack.rows);
  return <div className="rack-visual-scroll"><div className="rack-visual" aria-label={`Susunan item rak ${rack.rack}`}>
    {shelves.map(shelf => <div key={shelf.level} className="rack-shelf-row">
      <div className="rack-tier-label">Tingkat {shelf.level}<span>{number(shelf.qty)} unit</span></div>
      <div className="rack-item-row">
        {shelf.items.map(item => <Popover key={item.position ?? 'unknown'}>
          <PopoverTrigger asChild><Button variant="ghost" className="rack-item-bin" style={{ gridColumn: item.column, gridRow: 1 }} aria-label={`Tingkat ${shelf.level}, ${item.position === null ? 'posisi belum tercatat' : `item ${item.position}`}: ${number(item.qty)} unit`}>
            <span className="rack-bin-handle" aria-hidden="true" />
            <span className="rack-bin-number">{item.position === null ? '—' : String(item.position).padStart(2, '0')}</span>
            <span className="rack-bin-brand">{item.brands.join(' · ') || '—'}</span>
            <span className="rack-bin-qty">{number(item.qty)} unit</span>
          </Button></PopoverTrigger>
          <PopoverContent className="w-80 max-w-[90vw] p-0">
            <div className="border-b border-border px-3 py-2"><p className="text-xs font-semibold">{location} · Zona {rack.zone} · Sisi {rack.side} · Rak {rack.rack}</p><p className="text-xs text-muted-foreground">Tingkat {shelf.level} · {item.position === null ? 'Posisi belum tercatat' : `Item ${item.position}`} · {number(item.qty)} unit</p></div>
            <ul className="max-h-56 overflow-y-auto p-2">{item.products.map(product => <li key={product.sku} className="flex justify-between gap-3 py-2 text-xs"><span className="min-w-0"><span className="block break-words">{shortName(product.name)}</span><span className="sku-code">{product.sku}</span></span><strong className="shrink-0 text-primary">{number(product.qty)}</strong></li>)}</ul>
          </PopoverContent>
        </Popover>)}
      </div>
      <div className="rack-shelf-deck" /><div className="rack-shelf-beam" />
    </div>)}
  </div></div>;
}