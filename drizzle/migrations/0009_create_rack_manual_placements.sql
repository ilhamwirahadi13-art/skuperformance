CREATE TABLE public.rack_manual_placements (
  origin_key text PRIMARY KEY,
  sku text NOT NULL,
  rack_type text NOT NULL CHECK (rack_type IN ('Non-Conveyor', 'Conveyor')),
  location_type text NOT NULL,
  aisle text NOT NULL,
  side text NOT NULL,
  rack integer NOT NULL,
  shelving integer NOT NULL CHECK (shelving > 0),
  area text CHECK (area IN ('Depan', 'Belakang')),
  item_position integer NOT NULL CHECK (item_position > 0),
  koli integer CHECK (koli >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rack_manual_placements TO anon, authenticated;
GRANT ALL ON public.rack_manual_placements TO service_role;
ALTER TABLE public.rack_manual_placements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read manual placements" ON public.rack_manual_placements FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert manual placements" ON public.rack_manual_placements FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update manual placements" ON public.rack_manual_placements FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "public delete manual placements" ON public.rack_manual_placements FOR DELETE TO anon, authenticated USING (true);