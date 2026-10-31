# src/components rules

- Keep Pareto visualization in a dedicated chart component and hydrate it before rendering to provide stable dimensions in SSR.
- The koli rack drawing (`src/components/koli-rack-visual.tsx`) is presentation only: it renders the already-separated koli slots of one rack with gaps for missing item positions, so it never invents placement or writes data.
