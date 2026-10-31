<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- The shared warehouse dataset lives in the `warehouse_rows` table (Lovable Cloud); `src/lib/sync.ts` fetches, merges (key SKU+location_type+zone+side+rack+shelving+item_position, qty accumulated, nothing removed), and resets it. localStorage is only a fallback cache.
- Preserve nullable item positions through import, shared persistence, and browser-safe shelf aggregation; legacy unknown positions remain distinct so visuals never invent historical placement.
- Shelf aggregation exposes physical grid columns for rack visuals; sparse positions preserve empty gaps and unknown positions follow the rack's highest recorded position so levels stay aligned without fabricated inventory.
- Consolidate quantities by SKU before ranking and calculate all contributions against the complete dataset; search and class filters only narrow the displayed ranking.
- Keep Pareto visualization in a dedicated chart component and hydrate it before rendering to provide stable dimensions in SSR.
- Group rack reviews by location type and the zone's leading letter (zones sharing the same first letter are one physical aisle, so their racks 1–10 appear together), then side and rack; calculate rack shares against the full dataset and product/shelf shares against the selected rack so location filters do not change denominators.
- Keep rack aggregation browser-safe and the rack heatmap/review in a dedicated component so the global SKU ranking remains independent.
- Summary and layout share presentation only: inventoryConfig selects separate tables, fallback caches and reset baselines for every read/write; layout starts empty and never copies summary stock, preventing cross-tab uploads or deletes.

- Preserve coordinate prefixes as `location_type` (legacy rows default to Display); never merge Display and Storage locations, because their physical inventory is separate. Prefixes: D = Display, S = Storage, Y = Promotion Storage, L = Promotion Display; every new prefix widens the `location_type` CHECK on both tables and gets a location dropdown option shown only when its rows exist.
- When previewing, never run destructive actions (clear/reset) against the user's shared datasets; test uploads with throwaway `QA-`-prefixed rows and remove them with a targeted delete afterwards. If a shared table is ever found empty while the user's localStorage cache holds rows, the dashboard auto-restores the cache into the database (one-way recovery).
- Use the shared location type and label helper across coordinate parsing, persistence and views so each physical inventory stays separate when new location types are added.
- Derive rack brand lists from full-dataset rack membership so a display filter does not hide which brands physically occupy a rack.
- Keep location, zone and brand selection in the index route and pass scoped rows to every analysis; preserve full-dataset contribution denominators to keep percentages comparable.
- An upload rewrites only the locations it touches (`mergeIntoShared` deletes the touched ids, then inserts them); never clear the whole table during an upload, because a partial or failed read would then wipe unrelated rows.
- Pack sizes (pcs per koli) live in their own `sku_pack_sizes` table keyed by SKU; uploads upsert only the uploaded SKUs (replace, not accumulate) and never touch inventory tables, so master data stays independent of stock.
- Pages share navigation through `AppShell`; add new tabs to its tab list so the sidebar and top tabs stay in sync.
- Koli-per-shelf planning and the koli/keranjang separation simulation are pure browser-safe functions (`src/lib/koli-plan.ts`) that read Ringkasan, pack sizes and Layout Gudang without writing to any of them; shares and swaps are computed on the full layout before filters, and separation only swaps SKUs between existing slots of the same aisle and location type so slot structure and physical inventories stay intact.
- Koli dimensions live in their own `sku_koli_sizes` table keyed by SKU (upload replaces per SKU, never touches inventory or pack sizes); `arrangeBySize` runs after the koli/keranjang separation and only swaps Koli SKUs among Koli slots of the same aisle, so shelves never become mixed.
- The koli rack drawing (`src/components/koli-rack-visual.tsx`) is presentation only: it renders the already-separated koli slots of one rack with gaps for missing item positions, so it never invents placement or writes data.
- Master Rack Configuration is one shared row in `rack_config` (JSON: Non-Conveyor clearance by shelf count, Conveyor clearance per shelf with separate shelf-2 front/back, per-rack type/shelf-count overrides); `src/lib/rack-capacity.ts` keeps separate capacity functions per rack type, reads unset shelf counts from the layout, and never assumes capacity without a koli size or clearance, so the two rule sets never mix.
- Manual koli placements live in `rack_manual_placements` (one row per origin slot, with rack type, rack, shelf, area, position) and are applied after `arrangeBySize`; they swap occupants within the same aisle and never write inventory, pack or size tables.
- Kombinasi SKU (`/kombinasi-sku`) is a self-contained port of the external PO-combination dashboard: `src/lib/sku-combo.ts` stays output-identical to the original computeAll, one shared row in `sku_combo_dataset` holds the computed result (upload replaces, never merges), and the bundled default JSON is lazy-loaded so other tabs stay light.
