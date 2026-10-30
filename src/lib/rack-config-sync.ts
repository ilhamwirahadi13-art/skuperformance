import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { normalizeRackConfig, type ManualPlacement, type RackConfig } from '@/lib/rack-capacity';

const CACHE_KEY = 'master-rack-config';

/** Master Rack Configuration bersama (satu baris); cache perangkat hanya cadangan. */
export async function fetchRackConfig(): Promise<RackConfig> {
  try {
    const { data, error } = await supabase.from('rack_config').select('config').eq('id', 'default').maybeSingle();
    if (error) throw error;
    const config = normalizeRackConfig(data?.config);
    localStorage.setItem(CACHE_KEY, JSON.stringify(config));
    return config;
  } catch {
    try { return normalizeRackConfig(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')); } catch { return normalizeRackConfig({}); }
  }
}

export async function saveRackConfig(config: RackConfig) {
  const clean = normalizeRackConfig(config);
  const { error } = await supabase.from('rack_config').upsert({ id: 'default', config: clean as unknown as Json, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
  localStorage.setItem(CACHE_KEY, JSON.stringify(clean));
  return clean;
}

/** Penempatan manual bersama: satu baris per slot asal, disimpan dengan tipe rak, rak, ambalan, area dan posisi. */
export async function fetchManualPlacements(): Promise<ManualPlacement[]> {
  const { data, error } = await supabase.from('rack_manual_placements').select('*').order('updated_at');
  if (error) throw error;
  return (data ?? []).map(row => ({
    originKey: row.origin_key, sku: row.sku, rackType: row.rack_type === 'Conveyor' ? 'Conveyor' : 'Non-Conveyor', location_type: row.location_type, aisle: row.aisle,
    side: row.side, rack: row.rack, shelving: row.shelving, area: row.area === 'Depan' || row.area === 'Belakang' ? row.area : null, item_position: row.item_position, koli: row.koli,
  }));
}

export async function saveManualPlacement(p: ManualPlacement) {
  const { error } = await supabase.from('rack_manual_placements').upsert({
    origin_key: p.originKey, sku: p.sku, rack_type: p.rackType, location_type: p.location_type, aisle: p.aisle, side: p.side, rack: p.rack,
    shelving: p.shelving, area: p.area, item_position: p.item_position, koli: p.koli, updated_at: new Date().toISOString(),
  }, { onConflict: 'origin_key' });
  if (error) throw error;
}

export async function deleteManualPlacement(originKey: string) {
  const { error } = await supabase.from('rack_manual_placements').delete().eq('origin_key', originKey);
  if (error) throw error;
}

export async function clearManualPlacements(originKeys: string[]) {
  for (let i = 0; i < originKeys.length; i += 200) {
    const { error } = await supabase.from('rack_manual_placements').delete().in('origin_key', originKeys.slice(i, i + 200));
    if (error) throw error;
  }
}
