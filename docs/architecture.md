# Architecture

Lightbooth is one Node process that answers three JSON routes and serves a static React page. It holds no state of its own: every value is read from a fleet CLI, cached for seconds or minutes, and joined in memory.

## Stack

- **TypeScript (strict) on Node 24.** One language across server and UI, and the shared response types in `src/shared/api.ts` are checked on both sides.
- **Hono with `@hono/node-server`** for the routes. It is small, has no native parts, and uses only Node APIs.
- **React 19 with Vite** for the UI. Vite builds it to `lib/web/`.
- **esbuild** bundles the server and every npm dependency into the single file `lib/server.mjs`, with the version injected at build time. The release tarball therefore needs only `node` on the target; no `npm install` runs there.
- **zod** validates CLI output and config, **smol-toml** parses the config, **Vitest** and **Biome** test and lint. Dependencies are pinned to exact versions.

`just check` runs `tsc --noEmit` over server, web and tests, `biome ci` and `vitest run`.

## Data sources

Data comes only from the `--json` output of the fleet's CLIs. Lightbooth never opens a SQLite file or a private state file, and it runs only the commands in this table:

| Command                                                        | Feeds                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `bellhop agents --json`                                        | stewards: name, harness, configured, binding state, cause, detail, session id    |
| `bellhop sessions --json`                                      | session phase and title as a fallback, `reachable`, `pending`                    |
| `hooklinesinker sessions --json`                               | session detail: event, model, effort, turns, subagents, repo, branch, start time |
| `hooklinesinker doctor --json`                                 | health checks (exit codes 0 and 1 both carry a result)                           |
| `callboard admin conversations --json`                         | group lookup, member list, DM list for wake-ups                                  |
| `callboard admin history ID --limit 30 --json --messages-only` | group messages; newest clock message in a DM                                     |
| `rl usage --since DAY --by source --json`                      | token and cost totals, per day and per source                                    |
| `rl usage windows --json`                                      | rate-limit windows per provider                                                  |

An envelope is refused as a source error unless its `schema_version` (bellhop, callboard), `version` (rl usage) or `protocol` (hooklinesinker) is 1. A hooklinesinker session record whose own `protocol` is not 1 is skipped. Records that fail validation are skipped and counted in a warning; CLI `warnings` and hooklinesinker `problems` are carried into the part's `warnings`. A hooklinesinker (hls) `sessions` result that is empty while `problems` is non-empty is an error.

A failed command's message is the JSON error's `error.message` if stdout parses as an error payload, otherwise the last non-empty stderr line cut to 200 characters. The server user's home directory is replaced by `~`, and environment values are never included. A missing executable reports `command not found: <cmd>; set [commands] in the config or PATH in the LaunchAgent`.

### Side effects of reading

`bellhop agents` and `bellhop sessions` do bellhop's own housekeeping on every call by any caller: they may start its delivery drainer when work is due, and `agents` may persist refreshed bindings. This is accepted for now. Lightbooth limits how often it happens (fleet TTL 15 s, nothing runs while no browser polls) and a side-effect-free read mode has been requested from bellhop. Nothing that sends, launches, binds, joins, archives, installs, resets or applies is ever run.

## Routes and joins

Each response part is a `Sourced<T>`: either `ok: true` with `data`, `fetchedAt`, `warnings` and `stale`, or `ok: false` with an `error` naming the source, the command and a message. Each part declares which sources it requires and which are optional.

| Route         | Part            | Requires                                                      | Optional                         |
| ------------- | --------------- | ------------------------------------------------------------- | -------------------------------- |
| `/api/fleet`  | `stewards`      | bellhop agents                                                | hls sessions, bellhop sessions   |
| `/api/fleet`  | `otherSessions` | hls sessions                                                  | bellhop agents, bellhop sessions |
| `/api/fleet`  | `health`        | hls doctor                                                    | none                             |
| `/api/recent` | `group`         | callboard conversations, history of the group                 | none                             |
| `/api/recent` | `clock`         | conversations and bellhop agents (when `clock_handle` is set) | history of each DM               |
| `/api/usage`  | `totals`        | `rl usage` for the default homes and every extra home         | none                             |
| `/api/usage`  | `quotas`        | `rl usage windows`                                            | none                             |

A required source failing with no earlier good value makes the part `ok: false`. An optional source failing adds a warning (`<source> unavailable: ...`) and the part is built without it. When a required source is serving its last good value after a failed refresh, the part is `ok: true` with `stale` set to the error.

Join rules, in `src/server/model.ts`:

- **Stewards** come from bellhop agents, sorted by name. A steward's session is found by its bound session id, preferring the hooklinesinker record, then the bellhop record. `reachable` and `pending` come from the bellhop session.
- **Other sessions** are every hooklinesinker session whose id is not a steward's bound session, plus bellhop sessions that hooklinesinker does not know, newest first.
- **Health** checks are sorted failing first, then by name.
- **Group** is the callboard group named by `[recent] group`; an unarchived one wins if several share the name. If it has no messages the view is empty without a history call.
- **Clock wakes**: for every two-member DM between `clock_handle` and a known steward, if the last message was sent by the clock handle it is the wake-up (from the conversation's `last` preview); otherwise the history is read and the newest clock message is used. Wakes are sorted newest first.
- **Usage totals** add the per-day tokens, tokens, cost and per-source rows of all runs. Days with no data show as zero. `costPartial` is set when any run or row says so, or when some rows are priced and others are not.

## Caching and failure isolation

Data is fetched lazily: a route runs a CLI only when a request needs it and its cache is expired. The UI polls at 10 s (fleet), 30 s (recent) and 5 minutes (usage), and pauses while the tab is hidden, so an unwatched server runs no commands.

| Cache                                                | TTL                                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| bellhop agents and sessions, hls sessions and doctor | 15 s                                                                         |
| callboard conversations                              | 25 s                                                                         |
| callboard history                                    | 5 minutes, but a new `last.seq` in the conversation starts a new cache entry |
| `rl usage` and `rl usage windows`                    | 270 s                                                                        |

- **Stale on error.** Each cache keeps its last good value. If a refresh fails, the value is served again with the error attached as `stale`.
- **Negative TTL.** A failure is itself cached for 10 s before the command is retried, so a broken CLI is not run on every poll. With no good value yet, the part is `ok: false` for those 10 s.
- **One in-flight load** per cache: concurrent requests share the same child process.
- **History keyed on `last.seq`.** The conversation list is cheap and refreshed often; the history of a conversation is re-read only when its newest sequence number changes, or after the TTL. A conversation that leaves the list drops its cached history.
- **Isolation.** A route fetches its sources in parallel and builds each part separately, so one failing CLI turns only the parts that require it into errors. All sources share the runner's slot pool, so a CLI that hangs while holding every slot can delay other sources' commands by up to the timeout, and those commands then fail with a "waiting for a runner slot" timeout.
- **Logging.** One stderr line per event: listening, each source's ok-to-failed and failed-to-ok transition (command, exit code, message), and a `found` or `missing` preflight line per configured command. There is no request log.

## Usage windows

`rl usage` reports a window that ends on the last day that has data, not on today. Every run therefore passes one explicit `--since` computed from the current UTC day and `[usage] days`, and the server fills missing days with zero so all runs share the same days.

Harness homes are chosen by environment variables of the harnesses. For each `rl` run the server removes `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`, `SESSION_TRACKER_PROJECTS_DIR`, `CODEX_SESSIONS_DIR` and `PI_SESSIONS_DIR`, so the default run counts only the default homes. An extra home runs `rl usage ... --source <source>` with exactly one of `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `PI_CODING_AGENT_DIR` set to its directory.

## Process limits

All CLIs run through one runner (`src/server/run.ts`):

- `spawn` with an argument array and no shell; stdin is ignored.
- Each child is its own process group, and a timeout (15 s per command) or output overflow kills the whole group with `SIGKILL`, so a CLI's own children cannot linger.
- Output is capped at 16 MiB per stream; exceeding it fails the command.
- At most 4 children run at once; further requests queue. The 15 s timeout counts from when a command is requested, so time spent queued counts against it and a hung CLI holding every slot cannot stall other sources past their own deadline.
- On `SIGTERM` or `SIGINT` the runner kills every live group and the server closes, with a 5 s deadline.

## Auth model

Every route, static files included, passes two checks in order, and either failing returns a plain-text 403:

1. **Host.** The `Host` header's hostname must be loopback or match `allowed_hosts` (`*.` matches any subdomain). This stops DNS rebinding: a web page cannot make a browser send `evil.example` requests to the loopback port and read the answer.
2. **Login.** `Tailscale-User-Login`, lower-cased, must equal an entry of `allowed_logins`.

The server refuses to start unless `host` is loopback, so the only network path in is `tailscale serve`. Serve strips identity headers a client supplies and sets them itself for untagged tailnet users. It sends none for tagged devices or for requests from the serving machine itself, and those get 403 here. There is no bypass flag.

Local processes are trusted. Any local process can reach the port and send the header, but it can already run the same CLIs directly.

## Why the UI talks only to `/api`

The page is served by the same server and calls `/api/fleet`, `/api/recent` and `/api/usage` with relative URLs. Same origin means the identity header from Serve arrives on API calls too and no CORS is needed. The API client takes a base URL (default: the same origin) so a bundled UI remains possible later.

## Electron

A planned Electron app will `loadURL` the served tailnet page instead of bundling the UI. The origin stays the same, so the identity header is sent, and the UI and API cannot drift apart. No CORS support is built for it.

## Fixtures

Tests run against fixtures of real CLI output, captured outside the repo into a directory the author controls and passed through `scripts/scrub-fixture.mjs`. The scrubber replaces every string value by a placeholder unless its key is an allowlisted enum-like key (such as `phase`, `state`, `harness`, `kind`, `event`, `status`, `source`, `provider`) or the value is an ISO timestamp or a day key; numbers are kept. Names are mapped consistently, so joins still match (the first steward seen becomes `alpha`). Fixtures with a `hand-` prefix are written by hand for cases not seen live, and most tests using them say so.

`test/fixtures.guard.test.ts` walks every fixture and fails if a string is not an allowlisted value, a timestamp, a day key or one of the placeholders (`alpha`, `beta`, `gamma`, `delta`, `example-*`, `sess-NNNN`, `cb_example_NNNN`, `text-NNNN`, `/opt/example/...`, `~/example/...`, `you@example.com`, `crew`). This repository is public.

## Waiting for the Slime Mold control plane

The fleet has no control-plane CLI with `status`, `health` and `log` in `--json` yet. When it does, health can come from it instead of the hooklinesinker doctor, and a log panel becomes possible. Until then the only health source is `hooklinesinker doctor --json`.
