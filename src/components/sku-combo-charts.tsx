import { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import { MIN_PAIR_PO, pairStrength, type ComboKpi, type CoverageRow, type CurveRow, type DistRow, type PairRow, type SkuRow } from '@/lib/sku-combo';

export const F = { int: d3.format(','), pct: d3.format('.1%'), pct0: d3.format('.0%'), dec: d3.format('.2f'), lift: d3.format('.2f') };
const COLORS = ['var(--sk-c1)', 'var(--sk-c2)'];
const abcColor = (c: string) => (c === 'A' ? COLORS[0] : c === 'B' ? COLORS[1] : 'var(--sk-chart-muted)');
export const ABC_LEGEND: [string, string, string][] = [['A', 'Kelas A', abcColor('A')!], ['B', 'Kelas B', abcColor('B')!], ['C', 'Kelas C', abcColor('C')!]];

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const styleAxis = (g: d3.Selection<SVGGElement, unknown, null, undefined>) => { g.attr('font-size', null).attr('font-family', null).attr('class', 'sk-tick'); };

function tipFor(box: HTMLElement) {
  let t = box.querySelector<HTMLDivElement>('.sk-tip');
  if (!t) { t = document.createElement('div'); t.className = 'sk-tip'; t.hidden = true; box.appendChild(t); }
  return t;
}
function placeTip(box: HTMLElement, tip: HTMLDivElement, x: number, y: number) {
  tip.hidden = false;
  const W = box.clientWidth, w = tip.offsetWidth, h = tip.offsetHeight;
  let left = x + 12; if (left + w > W) left = Math.max(0, x - w - 12);
  let top = y - h - 8; if (top < 0) top = y + 12;
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
}
function tipLines(tip: HTMLDivElement, head: string, lines: string[]) {
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 't1'; h.textContent = head; tip.appendChild(h);
  lines.forEach(l => { const d = document.createElement('div'); d.textContent = l; tip.appendChild(d); });
}

/** Gambar ulang grafik d3 setiap data berubah atau lebar kotak berubah. */
function useChart(draw: (box: HTMLDivElement) => void, deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const box = ref.current; if (!box) return;
    let width = -1;
    const run = () => { if (box.clientWidth === width) return; width = box.clientWidth; box.replaceChildren(); drawRef.current(box); };
    width = -1; run();
    const ro = new ResizeObserver(() => run());
    ro.observe(box);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

export function CurveChart({ rows, kpi }: { rows: CurveRow[]; kpi?: ComboKpi | undefined }) {
  const ref = useChart(box => {
    const data = rows.map(d => ({ rank: +d.rank, cum: +d.kumulatif }));
    if (!data.length || !kpi) return;
    const W = box.clientWidth || 400, Hh = 260, m = { t: 14, r: 16, b: 32, l: 44 };
    const x = d3.scaleLinear([1, d3.max(data, d => d.rank)!], [m.l, W - m.r]);
    const y = d3.scaleLinear([0, 1], [Hh - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${Hh}`).attr('height', Hh);
    svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(W / 90))).tickFormat(v => F.int(+v)).tickSizeOuter(0)).call(styleAxis);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => F.pct0(+v)).tickSize(-(W - m.l - m.r))).call(styleAxis).call(g => g.select('.domain').remove());
    svg.append('text').attr('x', W - m.r).attr('y', Hh - 4).attr('text-anchor', 'end').attr('fill', 'var(--sk-fg-muted)').attr('font-size', 11).text('Ranking kombinasi');
    const k80 = +kpi.kombinasi_pareto80;
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', Math.max(0, x(k80) - m.l)).attr('height', Hh - m.b - m.t).attr('fill', COLORS[0]!).attr('opacity', 0.08);
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0.8)).attr('y2', y(0.8)).attr('stroke', 'var(--sk-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('line').attr('x1', x(k80)).attr('x2', x(k80)).attr('y1', m.t).attr('y2', Hh - m.b).attr('stroke', 'var(--sk-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('path').datum(data).attr('fill', 'none').attr('stroke', COLORS[0]!).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round').attr('d', d3.line<{ rank: number; cum: number }>(d => x(d.rank), d => y(d.cum)));
    const lab = svg.append('text').attr('x', x(k80) + 6).attr('y', y(0.8) + 16).attr('fill', 'var(--sk-fg)').attr('font-size', 12).text(`${F.int(k80)} kombinasi → ${F.pct(+kpi.pct_po_pareto80)} PO`);
    const lw = lab.node()!.getComputedTextLength();
    if (x(k80) + 6 + lw > W - m.r) lab.attr('x', W - m.r).attr('text-anchor', 'end');
    const dot = svg.append('circle').attr('r', 4).attr('fill', COLORS[0]!).attr('opacity', 0);
    const tip = tipFor(box);
    const bis = d3.bisector<{ rank: number }, number>(d => d.rank).center;
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', Hh - m.b - m.t).attr('fill', 'transparent')
      .on('mousemove', (e: MouseEvent) => { const [px] = d3.pointer(e); const d = data[bis(data, x.invert(px))]!; dot.attr('cx', x(d.rank)).attr('cy', y(d.cum)).attr('opacity', 1); tipLines(tip, 'Top ' + F.int(d.rank) + ' kombinasi', ['Kumulatif PO: ' + F.pct(d.cum)]); const [bx, by] = d3.pointer(e, box); placeTip(box, tip, bx, by); })
      .on('mouseleave', () => { tip.hidden = true; dot.attr('opacity', 0); });
  }, [rows, kpi]);
  return <div className="sk-chart" ref={ref} />;
}

export function DistChart({ rows }: { rows: DistRow[] }) {
  const ref = useChart(box => {
    const data = rows.map(d => ({ k: d.jumlah_sku, po: +d.po, pct: +d.pct, qty: +d.qty }));
    if (!data.length) return;
    const W = box.clientWidth || 400, Hh = 260, m = { t: 22, r: 8, b: 32, l: 40 };
    const x = d3.scaleBand(data.map(d => d.k), [m.l, W - m.r]).padding(0.28);
    const y = d3.scaleLinear([0, d3.max(data, d => d.pct)! * 1.12], [Hh - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${Hh}`).attr('height', Hh);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(v => F.pct0(+v)).tickSize(-(W - m.l - m.r))).call(styleAxis).call(g => g.select('.domain').remove());
    svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).tickSizeOuter(0)).call(styleAxis);
    svg.append('text').attr('x', W - m.r).attr('y', Hh - 4).attr('text-anchor', 'end').attr('fill', 'var(--sk-fg-muted)').attr('font-size', 11).text('Jumlah SKU per PO');
    const tip = tipFor(box);
    svg.append('g').selectAll('rect').data(data).join('rect')
      .attr('x', d => x(d.k)! + Math.max(0, (x.bandwidth() - 32) / 2)).attr('width', Math.min(32, x.bandwidth()))
      .attr('y', d => y(d.pct)).attr('height', d => y(0) - y(d.pct)).attr('rx', 4)
      .attr('fill', (_d, i) => (i === 0 ? COLORS[0]! : 'var(--sk-chart-muted)'))
      .on('mousemove', (e: MouseEvent, d) => { tipLines(tip, d.k + ' SKU per PO', [F.int(d.po) + ' PO', F.pct(d.pct) + ' dari total', F.int(d.qty) + ' pcs']); const [px, py] = d3.pointer(e, box); placeTip(box, tip, px, py); })
      .on('mouseleave', () => { tip.hidden = true; });
    svg.append('g').selectAll('text').data(data).join('text').attr('x', d => x(d.k)! + x.bandwidth() / 2).attr('y', d => y(d.pct) - 5).attr('text-anchor', 'middle').attr('font-size', 11).attr('fill', 'var(--sk-fg)').text(d => F.pct0(d.pct));
  }, [rows]);
  return <div className="sk-chart" ref={ref} />;
}

export function SkuBarChart({ rows }: { rows: SkuRow[] }) {
  const ref = useChart(box => {
    const data = rows.slice().sort((a, b) => a.rank - b.rank).slice(0, 25);
    if (!data.length) return;
    const W = box.clientWidth || 400, bh = 18, gap = 5, m = { t: 4, r: 52, b: 4 };
    const maxChars = W < 480 ? 22 : 34;
    const Hh = m.t + m.b + data.length * (bh + gap);
    box.style.minHeight = Hh + 'px';
    const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${Hh}`).attr('height', Hh);
    const labs = svg.append('g').selectAll('text').data(data).join('text').attr('font-size', 11).attr('fill', 'var(--sk-fg)').attr('dominant-baseline', 'middle').text(d => d.rank + '. ' + trunc(d.nama, maxChars));
    let lw = 0; labs.each(function () { lw = Math.max(lw, (this as SVGTextElement).getComputedTextLength()); });
    const l = Math.min(lw + 10, W * 0.55);
    labs.attr('x', 0).attr('y', (_d, i) => m.t + i * (bh + gap) + bh / 2);
    const x = d3.scaleLinear([0, d3.max(data, d => d.po)!], [l, W - m.r]);
    const tip = tipFor(box);
    svg.append('g').selectAll('rect').data(data).join('rect').attr('x', l).attr('y', (_d, i) => m.t + i * (bh + gap)).attr('height', bh).attr('rx', 4)
      .attr('width', d => Math.max(2, x(d.po) - l)).attr('fill', d => abcColor(d.kelas_abc)!)
      .on('mousemove', (e: MouseEvent, d) => { tipLines(tip, d.nama, ['Kode: ' + d.sku, 'Hit: ' + F.int(d.po) + ' PO (' + F.pct(+d.pct_po) + ')', 'Qty: ' + F.int(+d.qty), 'Kelas ' + d.kelas_abc + ' · kumulatif ' + F.pct(+d.kumulatif)]); const [px, py] = d3.pointer(e, box); placeTip(box, tip, px, py); })
      .on('mouseleave', () => { tip.hidden = true; });
    svg.append('g').selectAll('text').data(data).join('text').attr('x', d => x(d.po) + 4).attr('y', (_d, i) => m.t + i * (bh + gap) + bh / 2).attr('dominant-baseline', 'middle').attr('font-size', 11).attr('fill', 'var(--sk-fg-muted)').text(d => F.int(d.po));
  }, [rows]);
  return <div className="sk-chart" ref={ref} />;
}

export function CoverageChart({ rows, kpi }: { rows: CoverageRow[]; kpi?: ComboKpi | undefined }) {
  const ref = useChart(box => {
    const data = rows.map(d => ({ n: +d.top_n, p: +d.pct_po_full, po: +d.po_full }));
    if (!data.length || !kpi) return;
    const W = box.clientWidth || 400, Hh = 280, m = { t: 14, r: 16, b: 32, l: 44 };
    const x = d3.scaleLinear([1, d3.max(data, d => d.n)!], [m.l, W - m.r]);
    const y = d3.scaleLinear([0, 1], [Hh - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${Hh}`).attr('height', Hh);
    svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(W / 80))).tickSizeOuter(0)).call(styleAxis);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => F.pct0(+v)).tickSize(-(W - m.l - m.r))).call(styleAxis).call(g => g.select('.domain').remove());
    svg.append('text').attr('x', W - m.r).attr('y', Hh - 4).attr('text-anchor', 'end').attr('fill', 'var(--sk-fg-muted)').attr('font-size', 11).text('Jumlah SKU teratas di zona cepat');
    const n80 = +kpi.top_n_cover80, na = +kpi.sku_kelas_a;
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0.8)).attr('y2', y(0.8)).attr('stroke', 'var(--sk-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('line').attr('x1', x(n80)).attr('x2', x(n80)).attr('y1', m.t).attr('y2', Hh - m.b).attr('stroke', 'var(--sk-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('path').datum(data).attr('fill', 'none').attr('stroke', COLORS[0]!).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round').attr('d', d3.line<{ n: number; p: number }>(d => x(d.n), d => y(d.p)));
    const pa = data.find(d => d.n === na);
    if (pa) svg.append('circle').attr('cx', x(pa.n)).attr('cy', y(pa.p)).attr('r', 4).attr('fill', COLORS[1]!);
    const lab = svg.append('text').attr('x', x(n80) + 6).attr('y', y(0.8) + 16).attr('font-size', 12).attr('fill', 'var(--sk-fg)').text(`${F.int(n80)} SKU → ≥80% PO komplit`);
    if (x(n80) + 6 + lab.node()!.getComputedTextLength() > W - m.r) lab.attr('x', W - m.r).attr('text-anchor', 'end');
    if (pa) {
      const la = svg.append('text').attr('x', x(pa.n) + 8).attr('y', y(pa.p) + 18).attr('font-size', 11).attr('fill', 'var(--sk-fg-muted)').text(`kelas A (${F.int(na)} SKU): ${F.pct(pa.p)}`);
      if (x(pa.n) + 8 + la.node()!.getComputedTextLength() > W - m.r) la.attr('x', W - m.r).attr('text-anchor', 'end');
    }
    const dot = svg.append('circle').attr('r', 4).attr('fill', COLORS[0]!).attr('opacity', 0);
    const tip = tipFor(box);
    const bis = d3.bisector<{ n: number }, number>(d => d.n).center;
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', Hh - m.b - m.t).attr('fill', 'transparent')
      .on('mousemove', (e: MouseEvent) => { const [px] = d3.pointer(e); const d = data[bis(data, x.invert(px))]!; dot.attr('cx', x(d.n)).attr('cy', y(d.p)).attr('opacity', 1); tipLines(tip, 'Top ' + d.n + ' SKU', [F.pct(d.p) + ' PO komplit', F.int(d.po) + ' PO']); const [bx, by] = d3.pointer(e, box); placeTip(box, tip, bx, by); })
      .on('mouseleave', () => { tip.hidden = true; dot.attr('opacity', 0); });
  }, [rows, kpi]);
  return <div className="sk-chart" ref={ref} />;
}

export function AffinityHeatmap({ skus, pairs }: { skus: SkuRow[]; pairs: PairRow[] }) {
  const ref = useChart(box => {
    const top = skus.slice().sort((a, b) => a.rank - b.rank).slice(0, 15);
    if (!top.length) return;
    const map = new Map<string, PairRow>();
    pairs.forEach(p => { map.set(p.sku_a + '|' + p.sku_b, p); map.set(p.sku_b + '|' + p.sku_a, p); });
    const n = top.length, W = box.clientWidth || 600;
    const maxChars = W < 560 ? 20 : 36;
    const svg = d3.select(box).append('svg').attr('width', '100%');
    const labs = svg.append('g').selectAll('text').data(top).join('text').attr('font-size', 11).attr('fill', 'var(--sk-fg)').attr('dominant-baseline', 'middle').text((d, i) => i + 1 + '. ' + trunc(d.nama, maxChars));
    let lw = 0; labs.each(function () { lw = Math.max(lw, (this as SVGTextElement).getComputedTextLength()); });
    const l = lw + 10, t = 22;
    const cell = Math.max(16, Math.min(40, (W - l - 4) / n));
    const Hh = t + n * cell + 4;
    svg.attr('viewBox', `0 0 ${W} ${Hh}`).attr('height', Hh);
    box.style.minHeight = Hh + 'px';
    labs.attr('x', 0).attr('y', (_d, i) => t + i * cell + cell / 2);
    svg.append('g').selectAll('text').data(top).join('text').attr('x', (_d, i) => l + i * cell + cell / 2).attr('y', 12).attr('text-anchor', 'middle').attr('font-size', 11).attr('fill', 'var(--sk-fg-muted)').text((_d, i) => i + 1);
    type Cell = { i: number; j: number; a: SkuRow; b: SkuRow; p?: PairRow | undefined; v: number };
    const cells: Cell[] = [];
    top.forEach((a, i) => top.forEach((b, j) => { if (i !== j) { const p = map.get(a.sku + '|' + b.sku); cells.push({ i, j, a, b, p, v: p ? pairStrength(p) : 0 }); } }));
    const mx = d3.max(cells, c => c.v) || 1;
    const op = d3.scaleSqrt([0, mx], [0.05, 1]);
    const tip = tipFor(box);
    svg.append('g').selectAll('rect').data(cells).join('rect').attr('x', c => l + c.j * cell + 1).attr('y', c => t + c.i * cell + 1).attr('width', cell - 2).attr('height', cell - 2).attr('rx', 3)
      .attr('fill', c => (c.v ? COLORS[0]! : 'var(--sk-chart-grid)')).attr('fill-opacity', c => (c.v ? op(c.v) : 0.5))
      .on('mousemove', (e: MouseEvent, c) => { tipLines(tip, c.i + 1 + ' × ' + (c.j + 1), [c.a.nama, '+ ' + c.b.nama, c.p ? (c.p.qty_bersama != null ? F.int(c.p.qty_bersama) + ' pcs dibeli bersama · ' : '') + F.int(c.p.po_bersama) + ' PO bersama · lift ' + F.lift(+c.p.lift) : `< ${MIN_PAIR_PO} PO bersama`]); const [px, py] = d3.pointer(e, box); placeTip(box, tip, px, py); })
      .on('mouseleave', () => { tip.hidden = true; });
    if (cell >= 30) svg.append('g').selectAll('text').data(cells.filter(c => c.v)).join('text').attr('x', c => l + c.j * cell + cell / 2).attr('y', c => t + c.i * cell + cell / 2).attr('text-anchor', 'middle').attr('dominant-baseline', 'middle').attr('font-size', 10).attr('pointer-events', 'none')
      .attr('fill', c => (op(c.v) > 0.55 ? 'var(--sk-bg)' : 'var(--sk-fg)')).text(c => (c.v >= 1000 ? d3.format('.1s')(c.v) : String(c.v)));
    svg.append('g').selectAll('rect').data(top).join('rect').attr('x', (_d, i) => l + i * cell + 1).attr('y', (_d, i) => t + i * cell + 1).attr('width', cell - 2).attr('height', cell - 2).attr('rx', 3).attr('fill', 'none').attr('stroke', 'var(--sk-chart-grid)');
  }, [skus, pairs]);
  return <div className="sk-chart" ref={ref} />;
}
