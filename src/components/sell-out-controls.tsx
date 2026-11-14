import { useEffect, useState } from 'react';
import { Calculator } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { validSellOutDivisor, type SellOutSettings } from '@/lib/sell-out-settings';

export function SellOutControls({ settings, onApply }: { settings: SellOutSettings; onApply: (settings: SellOutSettings) => void }) {
  const [days, setDays] = useState(String(settings.days));
  const [replenishments, setReplenishments] = useState(String(settings.replenishments));
  useEffect(() => { setDays(String(settings.days)); setReplenishments(String(settings.replenishments)); }, [settings]);
  const valid = validSellOutDivisor(Number(days)) && validSellOutDivisor(Number(replenishments));
  return <form className="mb-6 flex flex-wrap items-end gap-3 border-b border-border pb-4" onSubmit={event => { event.preventDefault(); if (valid) onApply({ days: Number(days), replenishments: Number(replenishments) }); }}>
    <label className="w-40 space-y-2 text-xs font-medium">Jumlah hari<Input aria-label="Jumlah hari sell out" type="number" min={1} step={1} required value={days} onChange={event => setDays(event.target.value)} /></label>
    <label className="w-52 space-y-2 text-xs font-medium">Replenishment per hari<Input aria-label="Replenishment per hari" type="number" min={1} step={1} required value={replenishments} onChange={event => setReplenishments(event.target.value)} /></label>
    <Button type="submit" size="sm" disabled={!valid}><Calculator />Hitung ulang</Button>
    <p className="basis-full text-xs text-muted-foreground">Pembagi aktif: {settings.days} hari · {settings.replenishments} kali replenishment per hari</p>
  </form>;
}