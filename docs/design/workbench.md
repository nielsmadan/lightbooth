# Design workbench

Lightbooth is a read-only desktop utility for inspecting fleet activity, clock health, pull requests and usage. The existing interface uses compact cards, tables, muted status text and responsive grids; `src/web/styles.css` is the source of visual conventions.

Run `just storybook` and open http://127.0.0.1:6006, including through an SSH local forward. `npm run storybook:build` builds the catalog and validates `design/catalog.json` against its generated index in `lib/storybook/`. A production build clears `lib/`, so rerun the Storybook build to regenerate it. `just check` includes that build. The catalog is local only; it is not published and there is no commit-linked preview history. Its baseline is revision `cec5a97`.

The full-screen stories mount the real shell and view components with synthetic `example-*` and `alpha` data. They replace the API client and clock, fix the fixture time at 2026-01-01 12:00 UTC, and format dates in en-US/UTC. They do not connect to a fleet. Use browser responsive and light/dark settings to inspect sizes and themes. Production network, authentication, polling timing and deployment require application-level checks.

Storybook warns that TypeScript 7 cannot supply its component docgen API; docgen and editable controls are disabled for these fixed stories.

The inventory lists source paths, story IDs and coverage gaps. Source and story ID validation does not establish visual fidelity. The catalog does not reproduce live fleet data, all Clock interactions, every source combination or every unknown pull request state. Compare with the running application when visual fidelity matters.
