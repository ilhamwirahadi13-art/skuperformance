CREATE TABLE public.rack_config (
  id text PRIMARY KEY DEFAULT 'default',
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.rack_config TO anon, authenticated;
GRANT ALL ON public.rack_config TO service_role;
ALTER TABLE public.rack_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public read rack config" ON public.rack_config FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "public insert rack config" ON public.rack_config FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "public update rack config" ON public.rack_config FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);