# Lightbooth

Web view of a Slime Mold fleet: a Hono server on Node 24 that reads the fleet CLIs'
`--json` output, and a React page served by the same process. Users and configuration: `README.md`.

## Commands

| Command                    | Description                                                                                                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `just setup`               | `npm ci` and install the Lefthook hooks.                                                                                                                                    |
| `just dev`                 | Server on :7480 plus the Vite dev server proxying `/api`. Needs a config; set `LIGHTBOOTH_DEV_LOGIN` to one of `allowed_logins`.                                            |
| `just check`               | `tsc --noEmit`, `biome ci` and `vitest run` (`npm run check`). Pre-push runs it through `curtains run`, so pushing needs `curtains` on `PATH`.                              |
| `just test`                | Vitest only.                                                                                                                                                                |
| `just format`              | Biome format with writes.                                                                                                                                                   |
| `just build`               | Bundle `lib/server.mjs`, build `lib/web/` and pack `dist/lightbooth-<version>.tar.gz`.                                                                                      |
| `just check-dist`          | Build, unpack the tarball and smoke-test it against stub CLIs and `test/fixtures/`. CI runs it on every push.                                                               |
| `just release [--dry-run]` | Cut a signed release with `curtains`; the tag push runs `release.yml`, which publishes the tarball and `SHA256SUMS`. A push that passed pre-push lets it skip `just check`. |

## Layout

- `src/server/`: config, CLI runner (`run.ts`), caches, per-CLI parsers in `sources/`, joins in `model.ts`, read routes in `app.ts`, the four write routes and their request checks in `controls.ts`.
- `src/web/`: the React UI. `src/shared/api.ts` holds the response types both sides check against and the names of the page token.
- `test/server/`, `test/web/`: Vitest suites. `test/fixtures/`: scrubbed real CLI output; `hand-*` files are written by hand.
- `scripts/`: `build.mjs` (esbuild + Vite + pack), `check-dist.sh`, `scrub-fixture.mjs`, and the curtains policy `release.json`.
- `bin/lightbooth`: POSIX launcher shipped in the tarball. `deploy/`: LaunchAgent example.
- `lib/` and `dist/` are build output and ignored.

## Gotchas

- The repository is public. Fixtures, docs and examples use only the placeholder names (`alpha`, `example-*`, `you@example.com`, `crew`, ...). Capture new fixtures outside the repo and pass them through `scripts/scrub-fixture.mjs`; `test/fixtures.guard.test.ts` fails on any other string.
- Lightbooth may put an item off, show it again, answer an item marked for confirmation or refresh the waiting list. Slime Mold records the answer and closes the task or hands it back and notifies the agent. Its only write commands are the four in `docs/architecture.md`; never add another without the maintainer's decision, and update that table when a command changes.
- Every source is optional for the parts that do not require it: a failing CLI must only turn its own parts into errors. Keep new sources inside the shared runner and cache.
- `scripts/check-dist.sh` treats the working directory as the project root, so the release job can run the workflow checkout's recipe against the tagged `release-source` tree.
- Dependencies are pinned to exact versions.
- `CHANGELOG.md` is written by `curtains` at release time; never edit it by hand.

## Agent configuration

- This file is the source of `AGENTS.md` and `CLAUDE.md`; edit `loadout/`, never the generated files, and run `loadout sync` after a change and in every fresh checkout or worktree.
- `loadout/kits/` holds the vendored `react-web` and `typescript` kits. Biome skips it so their hashes stay clean; don't edit them by hand.

## Docs

- `docs/overview.md`: map of the docs.
- `docs/architecture.md`: data sources, joins, caching, process limits and the auth model.
