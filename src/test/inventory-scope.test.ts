import { describe, expect, it, vi } from 'vitest';
import { inventoryConfig } from '@/lib/inventory-scope';

const calls = vi.hoisted(() => [] as string[]);
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  calls.push(table);
  const query = { select: () => query, order: () => query, range: async () => ({ data: [], error: null }), delete: () => query, gte: async () => ({ error: null }), in: async () => ({ error: null }), insert: async () => ({ error: null }) };
  return query;
} } }));
import { clearShared, fetchSharedRows, mergeIntoShared, resetShared } from '@/lib/sync';

describe('Independent tab inventory', () => {
  it('keeps layout empty initially with a separate cache and table', () => {
    const summary = inventoryConfig('summary');
    const layout = inventoryConfig('layout');
    expect(layout.initialRows).toEqual([]);
    expect(summary.initialRows.length).toBeGreaterThan(0);
    expect(layout.cacheKey).not.toBe(summary.cacheKey);
    expect(layout.table).toBe('warehouse_layout_rows');
    expect(summary.table).toBe('warehouse_rows');
  });
  it.each(['layout', 'summary'] as const)('limits reads, uploads, resets and deletes to %s', async scope => {
    // Mode lokal (IndexedDB) tidak tersedia di jsdom; tes ini memeriksa tabel cloud, jadi buka mode pemilik.
    localStorage.setItem('provio-owner', '1');
    localStorage.removeItem('provio-storage-mode');
    calls.length = 0;
    const row = { sku: 'ONE', name: 'One', brand: '-', zone: 'A', side: 'L', rack: 1, shelving: 1, qty: 12 };
    await fetchSharedRows(scope);
    await mergeIntoShared([row], scope);
    await resetShared([row], scope);
    await clearShared(scope);
    expect(calls.length).toBe(6);
    expect(new Set(calls)).toEqual(new Set([scope === 'layout' ? 'warehouse_layout_rows' : 'warehouse_rows']));
  });
});