CREATE TABLE public.warehouse_layout_rows (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku text NOT NULL,
  name text NOT NULL,
  brand text NOT NULL DEFAULT '-',
  location_type text NOT NULL DEFAULT 'D' CHECK (location_type IN ('D', 'S', 'Y')),
  zone text NOT NULL,
  side text NOT NULL,
  rack integer NOT NULL,
  shelving integer NOT NULL,
  item_position integer,
  qty numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouse_layout_rows TO anon, authenticated;
GRANT ALL ON public.warehouse_layout_rows TO service_role;
ALTER TABLE public.warehouse_layout_rows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read layout" ON public.warehouse_layout_rows FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert layout" ON public.warehouse_layout_rows FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update layout" ON public.warehouse_layout_rows FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete layout" ON public.warehouse_layout_rows FOR DELETE TO anon, authenticated USING (true);