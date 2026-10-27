import { rows, type WarehouseRow } from '@/lib/warehouse';

export type InventoryScope = 'summary' | 'layout';
export function inventoryConfig(scope: InventoryScope) {
  return scope === 'layout'
    ? { table: 'warehouse_layout_rows' as const, cacheKey: 'warehouse-layout-dataset', initialRows: [] as WarehouseRow[], initialName: 'Kosong', label: 'Layout Gudang' }
    : { table: 'warehouse_rows' as const, cacheKey: 'wardah-warehouse-dataset', initialRows: rows, initialName: 'Warehouse_Heatmap_Data_1.xlsx', label: 'Ringkasan' };
}