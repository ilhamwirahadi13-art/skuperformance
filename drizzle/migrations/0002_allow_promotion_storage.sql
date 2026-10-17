ALTER TABLE public.warehouse_rows DROP CONSTRAINT warehouse_rows_location_type_check;
ALTER TABLE public.warehouse_rows ADD CONSTRAINT warehouse_rows_location_type_check CHECK (location_type IN ('D', 'S', 'Y'));
COMMENT ON COLUMN public.warehouse_rows.location_type IS 'Coordinate prefix: D for Display, S for Storage, Y for Promotion Storage. Legacy rows default to Display.';