CREATE TABLE public.sku_koli_sizes (
  sku text PRIMARY KEY,
  name text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '-',
  length_cm numeric NOT NULL CHECK (length_cm > 0),
  width_cm numeric NOT NULL CHECK (width_cm > 0),
  height_cm numeric NOT NULL CHECK (height_cm > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_koli_sizes TO anon, authenticated;
GRANT ALL ON public.sku_koli_sizes TO service_role;
ALTER TABLE public.sku_koli_sizes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read koli sizes" ON public.sku_koli_sizes FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert koli sizes" ON public.sku_koli_sizes FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update koli sizes" ON public.sku_koli_sizes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete koli sizes" ON public.sku_koli_sizes FOR DELETE TO anon, authenticated USING (true);