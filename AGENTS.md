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
- Subdirectories `src/lib` and `src/components` have their own `AGENTS.md`; read them before changing files there.
- Recommendation sell-out divisors are device-local and shared by Ringkasan and picking After through `buildComboPlan`; pass replenishments through slot and SKU regrouping classification; basket qty preserves the undivided source total and placed koli qty uses actual koli times pack size so exports match the heatmap without changing inventory.
- Recommendation packing uses a shared pure rack-first planner with centralized shelf eligibility and complete own-brand/aisle one-koli reservation passes and same-coordinate top-ups before basket passes so every koli SKU gets priority over extra quantities; product-series keys are inferred from normalized names without gift markers, numeric shades or pack sizes because the source has no explicit series field.
- Apply source-sell-out admission before basket series arrangement and rank koli reservations by source sell-out; use the shared ascending takeout sorter for the visible list and Excel so capacity overflow retains higher-selling SKUs.
- The app has no login: shared tables allow public read/write (anon + authenticated) because the user explicitly wants everyone to access the same shared data without signing in; do not re-add an auth gate without a new request.
