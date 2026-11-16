import { supabase } from '@/integrations/supabase/client';

/** Semua data memakai database bersama (Lovable Cloud); tidak ada mode lokal. */
export const db = {
  from: ((table: string) => supabase.from(table)) as typeof supabase.from,
};
