DO $$
DECLARE t text; p record;
BEGIN
  FOREACH t IN ARRAY ARRAY['rack_config','rack_manual_placements','sku_bundles','sku_combo_dataset','sku_koli_sizes','sku_pack_sizes','warehouse_layout_rows','warehouse_rows'] LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY "public read" ON public.%I FOR SELECT TO anon, authenticated USING (true)', t);
    EXECUTE format('CREATE POLICY "public insert" ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY "public update" ON public.%I FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true)', t);
    IF t <> 'rack_config' THEN
      EXECUTE format('CREATE POLICY "public delete" ON public.%I FOR DELETE TO anon, authenticated USING (true)', t);
    END IF;
  END LOOP;
END $$;