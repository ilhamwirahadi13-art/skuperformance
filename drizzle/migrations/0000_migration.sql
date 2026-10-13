CREATE TABLE public.warehouse_rows (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku text NOT NULL,
  name text NOT NULL,
  brand text NOT NULL DEFAULT '-',
  zone text NOT NULL,
  side text NOT NULL,
  rack integer NOT NULL,
  shelving integer NOT NULL,
  qty numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouse_rows TO anon, authenticated;
GRANT ALL ON public.warehouse_rows TO service_role;
ALTER TABLE public.warehouse_rows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read" ON public.warehouse_rows FOR SELECT USING (true);
CREATE POLICY "public insert" ON public.warehouse_rows FOR INSERT WITH CHECK (true);
CREATE POLICY "public update" ON public.warehouse_rows FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY "public delete" ON public.warehouse_rows FOR DELETE USING (true);