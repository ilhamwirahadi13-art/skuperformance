CREATE TABLE public.sku_bundles (
  bundle_barcode text NOT NULL,
  bom_barcode text NOT NULL,
  sku_name text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bundle_barcode, bom_barcode)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sku_bundles TO anon, authenticated;
GRANT ALL ON public.sku_bundles TO service_role;
ALTER TABLE public.sku_bundles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read sku bundles" ON public.sku_bundles FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert sku bundles" ON public.sku_bundles FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update sku bundles" ON public.sku_bundles FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete sku bundles" ON public.sku_bundles FOR DELETE TO anon, authenticated USING (true);