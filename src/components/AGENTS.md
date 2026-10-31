# src/components rules

- Keep Pareto visualization in a dedicated chart component and hydrate it before rendering to provide stable dimensions in SSR.
- The koli rack drawing (`src/components/koli-rack-visual.tsx`) is presentation only: it renders the already-separated koli slots of one rack with gaps for missing item positions, so it never invents placement or writes data.
- The Kombinasi SKU relocation recommendation on Ringkasan (`combo-relocation.tsx` + `src/lib/combo-relocation.ts`) reads the shared combo dataset and Layout Gudang and only simulates swaps between existing slots of the same brand and location type, so it never writes inventory or combo data; its Before→After heatmap and result CSV cover every layout slot (moved, swapped, already grouped, not included) with capacity computed at the After coordinate via `capacityReport`.
