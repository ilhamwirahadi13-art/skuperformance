import { parseCoordinate } from '@/lib/import';
import { promotionAisleGrid, rackReviewGroups, storageRackGrid } from '@/lib/racks';
import { locationLabel, type WarehouseRow } from '@/lib/warehouse';

export type Movement = NonNullable<ReturnType<typeof parseCoordinate>> & { trip: string; order: number; coordinate: string; time: string; operator: string; sku: string };
export const movementHeaders = ['perjalanan', 'urutan', 'koordinat', 'waktu', 'petugas', 'sku'];
export const movementRackKey = (row: Pick<WarehouseRow, 'location_type' | 'zone' | 'side' | 'rack'>) => `${row.location_type ?? 'D'}-${row.zone.toUpperCase()}-${row.side}-${row.rack}`;

export function parseMovements(records: Record<string, unknown>[], warehouse: WarehouseRow[]) {
  const movements: Movement[] = [], errors: string[] = [], orders = new Set<string>();
  const racks = new Set(warehouse.map(movementRackKey));
  records.forEach((raw, index) => {
    const record = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key.trim().toLowerCase(), String(value ?? '').trim()]));
    if (Object.values(record).every(value => !value)) return;
    const trip = record['perjalanan'] || record['trip'] || '';
    const order = Number(record['urutan'] || record['order']);
    const coordinate = (record['koordinat'] || record['coordinate'] || '').toUpperCase();
    const parsed = parseCoordinate(coordinate);
    const prefix = `Baris ${index + 2}: `;
    if (!trip) { errors.push(prefix + 'perjalanan kosong.'); return; }
    if (!Number.isSafeInteger(order) || order < 1) { errors.push(prefix + 'urutan harus bilangan bulat positif.'); return; }
    if (!parsed || parsed.rack < 1 || parsed.shelving < 1) { errors.push(prefix + 'koordinat tidak valid.'); return; }
    if (!racks.has(movementRackKey(parsed))) { errors.push(prefix + `rak ${coordinate} tidak ada di data gudang.`); return; }
    const key = JSON.stringify([trip, order]);
    if (orders.has(key)) { errors.push(prefix + `urutan ${order} pada perjalanan ${trip} berulang.`); return; }
    orders.add(key);
    movements.push({ ...parsed, trip, order, coordinate, time: record['waktu'] || record['time'] || '', operator: record['petugas'] || record['operator'] || '', sku: record['sku'] || '' });
  });
  return { movements: movements.sort((a, b) => a.trip.localeCompare(b.trip) || a.order - b.order), errors };
}

/** Filtering hides original edges; it never joins visits that were not consecutive. */
export function movementSegments(trip: Movement[], visibleRacks: Set<string>) {
  const sorted = [...trip].sort((a, b) => a.order - b.order);
  return sorted.slice(1).flatMap((to, i) => {
    const from = sorted[i];
    return from && visibleRacks.has(movementRackKey(from)) && visibleRacks.has(movementRackKey(to)) ? [{ from, to }] : [];
  });
}

export function movementLayout(warehouse: WarehouseRow[]) {
  const nodes: { key: string; x: number; y: number; label: string }[] = [];
  const labels: { text: string; y: number }[] = [];
  let offset = 42, width = 800;
  for (const group of rackReviewGroups(warehouse)) {
    const first = group.rows[0];
    if (!first) continue;
    labels.push({ text: `${locationLabel(first)} · Zona ${group.label}`, y: offset });
    offset += 28;
    const promo = promotionAisleGrid(group.rows);
    const maxRack = Math.max(...group.rows.map(row => row.rack));
    const storage = storageRackGrid(first.location_type, first.zone, maxRack);
    const lines = promo ? promo.map(line => ({ zone: line.zone, numbers: [...line.left, null, ...line.right] })) : (storage ?? [Array.from({ length: maxRack }, (_, i) => i + 1)]).map(numbers => ({ zone: '', numbers }));
    for (const side of ['R', 'L']) {
      if (!group.rows.some(row => row.side === side)) continue;
      for (const line of lines) {
        width = Math.max(width, line.numbers.length * 92 + 70);
        line.numbers.forEach((rack, i) => {
          if (!rack) return;
          const members = group.rows.filter(row => row.side === side && row.rack === rack && (!line.zone || row.zone.toUpperCase() === line.zone));
          for (const row of members) {
            const key = movementRackKey(row);
            if (!nodes.some(node => node.key === key)) nodes.push({ key, x: 54 + i * 92, y: offset, label: `${row.zone}${side} · ${rack}` });
          }
        });
        offset += 68;
      }
      offset += 24;
    }
    offset += 30;
  }
  return { nodes, labels, width, height: Math.max(220, offset) };
}