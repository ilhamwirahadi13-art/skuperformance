import { supabase } from '@/integrations/supabase/client';

/** Semua data memakai database bersama (Lovable Cloud); tidak ada mode lokal. */
export const db = {
  from: supabase.from,
};
