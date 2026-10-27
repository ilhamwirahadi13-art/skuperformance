ALTER TABLE public.warehouse_rows DROP CONSTRAINT warehouse_rows_location_type_check;
ALTER TABLE public.warehouse_rows ADD CONSTRAINT warehouse_rows_location_type_check CHECK (location_type IN ('D', 'S', 'Y', 'L'));
ALTER TABLE public.warehouse_layout_rows DROP CONSTRAINT warehouse_layout_rows_location_type_check;
ALTER TABLE public.warehouse_layout_rows ADD CONSTRAINT warehouse_layout_rows_location_type_check CHECK (location_type IN ('D', 'S', 'Y', 'L'));
COMMENT ON CONSTRAINT warehouse_rows_location_type_check ON public.warehouse_rows IS 'L = Promotion Display; D = Display; S = Storage; Y = Promotion Storage';
COMMENT ON CONSTRAINT warehouse_layout_rows_location_type_check ON public.warehouse_layout_rows IS 'L = Promotion Display; D = Display; S = Storage; Y = Promotion Storage';