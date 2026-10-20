import { describe, expect, it } from 'vitest';
import { movementLayout, movementRackKey, movementSegments, parseMovements } from '@/lib/movements';
import type { WarehouseRow } from '@/lib/warehouse';

const base: WarehouseRow = { sku: 'SKU1', name: 'Produk', brand: 'Wardah', location_type: 'D', zone: 'D', side: 'R', rack: 1, shelving: 1, qty: 10 };
const warehouse: WarehouseRow[] = [1, 2, 3].map(rack => ({ ...base, sku: `SKU${rack}`, rack }));
const records = [3, 1, 2].map(order => ({ perjalanan: 'ACTUAL', urutan: order, koordinat: `DDR-${order}.1.1` }));

describe('Actual movement logs', () => {
  it('orders actual visits by their recorded sequence, not SKU or rack quantity', () => {
    const parsed = parseMovements(records, warehouse);
    expect(parsed.errors).toEqual([]);
    expect(parsed.movements.map(row => row.order)).toEqual([1, 2, 3]);
  });
  it('rejects duplicate sequence numbers within one journey', () => {
    const duplicate = { perjalanan: 'A', urutan: 1, koordinat: 'DDR-1.1.1' };
    expect(parseMovements([duplicate, duplicate], warehouse).errors).toHaveLength(1);
  });
  it('rejects visits to a different physical location even with the same rack number', () => {
    expect(parseMovements([{ perjalanan: 'A', urutan: 1, koordinat: 'SDR-1.1.1' }], warehouse).movements).toHaveLength(0);
  });
  it('does not invent a connection when the intermediate visit is filtered out', () => {
    const parsed = parseMovements(records, warehouse);
    const visible = new Set(['D-D-R-1', 'D-D-R-3']);
    expect(movementSegments(parsed.movements, visible)).toEqual([]);
  });
  it('keeps repeat visits to the same rack as recorded movements', () => {
    const parsed = parseMovements([1, 2].map(order => ({ perjalanan: 'A', urutan: order, koordinat: 'DDR-1.1.1' })), warehouse);
    expect(movementSegments(parsed.movements, new Set(warehouse.map(movementRackKey)))).toHaveLength(1);
  });
  it('follows the Storage S snake layout with rack 1 at the right', () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ ...base, location_type: 'S' as const, zone: 'S', rack: i + 1 }));
    const nodes = movementLayout(rows).nodes;
    expect(nodes.find(row => row.key === 'S-S-R-1')?.x).toBe(606);
    expect(nodes.find(row => row.key === 'S-S-R-8')?.x).toBe(54);
  });
});