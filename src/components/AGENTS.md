# src/components rules

- Keep Pareto visualization in a dedicated chart component and hydrate it before rendering to provide stable dimensions in SSR.
- The koli rack drawing (`src/components/koli-rack-visual.tsx`) is presentation only: it renders the already-separated koli slots of one rack with gaps for missing item positions, so it never invents placement or writes data.
- The Kombinasi SKU relocation recommendation on Ringkasan (`combo-relocation.tsx` + `src/lib/combo-relocation.ts`) only simulates: it re-packs SKUs onto existing shelves of the same brand, aisle and location type by per-shift koli need and never writes inventory or combo data; its Before→After heatmap shows every layout shelf and the result CSV has one row per SKU with capacity from `capacityReport` at the After shelf.
- On Layout Gudang, `ComboRelocationSection heatmapOnly` shows only the read-only Kombinasi SKU Before→After heatmap (no rack config, manual placement or move list) and reads Ringkasan sell out itself, so the layout page never writes recommendation data.
