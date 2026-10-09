import { useEffect, useState } from 'react';
import { Bar, Cell, ComposedChart, CartesianGrid, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { number, percent, shortName, type RankedSku } from '@/lib/warehouse';

export function ParetoChart({ data, paretoCount }: { data: RankedSku[]; paretoCount: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <div className="chart-frame" role="img" aria-label={`Grafik Pareto: ${paretoCount} SKU menyumbang sedikitnya 80% total kuantitas`}>
    {ready && <ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{ top: 16, right: 8, left: -14, bottom: 5 }}>
      <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
      <XAxis dataKey="rank" type="number" domain={[1, data.length]} allowDecimals={false} tickCount={data.length > 150 ? 7 : 6} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} label={{ value: 'Peringkat SKU', position: 'insideBottom', offset: -4, fill: 'var(--muted-foreground)', fontSize: 10 }} height={38} />
      <YAxis yAxisId="qty" tickFormatter={value => `${number(value / 1000)}rb`} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} tickLine={false} axisLine={false} width={60} />
      <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={value => `${value}%`} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={false} tickLine={false} width={40} />
      <Tooltip cursor={{ fill: 'var(--muted)' }} content={({ active, payload }) => {
        const item = payload?.[0]?.payload as RankedSku | undefined;
        if (!active || !item) return null;
        return <div className="chart-tooltip"><p className="font-semibold">#{item.rank} · {shortName(item.name)}</p><p className="mt-2">Kuantitas: {number(item.qty)}</p><p>Kontribusi: {percent(item.contribution)}</p><p className="text-primary">Kumulatif: {percent(item.cumulative)}</p></div>;
      }} />
      <Bar yAxisId="qty" dataKey="qty" name="Kuantitas" isAnimationActive={false} maxBarSize={20}>{data.map(item => <Cell key={item.sku} fill={item.rank <= paretoCount ? 'var(--primary)' : 'var(--chart-3)'} />)}</Bar>
      <ReferenceLine yAxisId="pct" y={80} stroke="var(--muted-foreground)" strokeDasharray="5 5" label={{ value: '80%', position: 'insideTopRight', fill: 'var(--muted-foreground)', fontSize: 10 }} />
      {data.length >= paretoCount && <ReferenceLine yAxisId="pct" x={paretoCount} stroke="var(--primary)" strokeDasharray="3 4" label={{ value: `SKU ${paretoCount}`, position: 'insideTopRight', fill: 'var(--primary)', fontSize: 10 }} />}
      <Line yAxisId="pct" type="monotone" dataKey="cumulative" name="Kumulatif" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
    </ComposedChart></ResponsiveContainer>}
  </div>;
}