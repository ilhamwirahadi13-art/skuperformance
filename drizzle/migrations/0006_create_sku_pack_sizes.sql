CREATE TABLE public.sku_pack_sizes (
  sku text PRIMARY KEY,
  name text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '-',
  pcs_per_koli integer NOT NULL CHECK (pcs_per_koli > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_pack_sizes TO anon, authenticated;
GRANT ALL ON public.sku_pack_sizes TO service_role;
ALTER TABLE public.sku_pack_sizes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read pack sizes" ON public.sku_pack_sizes FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert pack sizes" ON public.sku_pack_sizes FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update pack sizes" ON public.sku_pack_sizes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete pack sizes" ON public.sku_pack_sizes FOR DELETE TO anon, authenticated USING (true);