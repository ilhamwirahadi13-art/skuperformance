DO $$
DECLARE t text; p record;
BEGIN
  FOREACH t IN ARRAY ARRAY['rack_config','rack_manual_placements','sku_bundles','sku_combo_dataset','sku_koli_sizes','sku_pack_sizes','warehouse_layout_rows','warehouse_rows'] LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY "signed in read" ON public.%I FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL)', t);
    EXECUTE format('CREATE POLICY "signed in insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL)', t);
    EXECUTE format('CREATE POLICY "signed in update" ON public.%I FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)', t);
    IF t <> 'rack_config' THEN
      EXECUTE format('CREATE POLICY "signed in delete" ON public.%I FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL)', t);
    END IF;
  END LOOP;
END $$;