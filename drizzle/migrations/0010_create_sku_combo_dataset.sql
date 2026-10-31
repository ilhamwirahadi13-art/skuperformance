CREATE TABLE public.sku_combo_dataset (
  id text PRIMARY KEY DEFAULT 'default',
  file_name text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_combo_dataset TO anon, authenticated;
GRANT ALL ON public.sku_combo_dataset TO service_role;
ALTER TABLE public.sku_combo_dataset ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read sku combo dataset" ON public.sku_combo_dataset FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert sku combo dataset" ON public.sku_combo_dataset FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update sku combo dataset" ON public.sku_combo_dataset FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete sku combo dataset" ON public.sku_combo_dataset FOR DELETE TO anon, authenticated USING (true);