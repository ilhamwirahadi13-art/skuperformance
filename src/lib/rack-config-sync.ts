import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { normalizeRackConfig, type RackConfig } from '@/lib/rack-capacity';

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
