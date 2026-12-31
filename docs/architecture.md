# Architecture

Lightbooth is one Node process that answers a few JSON routes under `/api` and serves a static React page. It holds no state of its own: every value is read from a fleet CLI, cached for seconds or minutes, and joined in memory. The optional [controls](#controls) let you put an item off, show it again, answer a request for confirmation or refresh the waiting list. Slime Mold records the answer, closes the task on Confirm and hands it back and notifies the agent on Error.

## Stack

- **TypeScript (strict) on Node 24.** One language across server and UI, and the shared response types in `src/shared/api.ts` are checked on both sides.
- **Hono with `@hono/node-server`** for the routes. It is small, has no native parts, and uses only Node APIs.
- **React 19 with Vite** for the UI. Vite builds it to `lib/web/`.
- **esbuild** bundles the server and every npm dependency into the single file `lib/server.mjs`, with the version injected at build time. The release tarball therefore needs only `node` on the target; no `npm install` runs there.
- **zod** validates CLI output and config, **smol-toml** parses the config, **Vitest** and **Biome** test and lint. Dependencies are pinned to exact versions.

`just check` runs `tsc --noEmit` over server, web and tests, `biome ci`, `vitest run` and the Storybook build and catalog validation.

## Data sources

Data comes only from the `--json` output of the fleet's CLIs. Lightbooth never opens a SQLite file or a private state file, and it runs only the commands in this table and the four of [Controls](#controls):

| Command                                                        | Feeds                                                                                                 |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `bellhop agents --json`                                        | stewards: name, harness, configured, binding state, cause, detail, session id                         |
| `bellhop sessions --json`                                      | session phase and title as a fallback, `reachable`, `pending`                                         |
| `hooklinesinker sessions --json`                               | session detail: event, model, effort, turns, subagents, repo, branch, start time                      |
| `hooklinesinker doctor --json`                                 | health checks (exit codes 0 and 1 both carry a result)                                                |
| `callboard admin conversations --json`                         | group lookup, member list, DM list for wake-ups                                                       |
| `callboard admin history ID --limit 30 --json --messages-only` | group messages; newest clock message in a DM                                                          |
| `rl usage limits --json`                                       | subscription allowances per account, from saved reports (offline)                                     |
| `slimemold work --json`                                        | open work, source status, owner summaries, subscription weekly pace and what waits for the maintainer |
| `slimemold pulls --json`                                       | pull request snapshot and repository read status                                                      |
| `slimemold usage report --json`                                | saved daily token report: rows per day, agent, project, harness and model, and coverage               |
| `slimemold standards --json`                                   | standards matrix: standards, projects, per-standard results, staleness threshold and problems         |
| `slimemold models --json`                                      | worker levels: model, effort, score, cost per task and any better, cheaper model; source and date     |
| `slimemold health --json`                                      | clock jobs: health, last run and success, errors, missed and unobserved slots                         |
| `slimemold selfcheck --json`                                   | self-check results (exit codes 0 and 1 both carry a result, as for health)                            |
| `slimemold policy start-check --json`                          | the start decision: exit 0 allowed, 75 paused, 69 unavailable                                         |
| `slimemold status --json --limit 50`                           | agents with their last trigger, and the recent triggers                                               |
| `slimemold log --json --limit 200 [--before=CURSOR]`           | log pages, newest first, with the cursor of the next older page                                       |
| `slimemold trace --json -- ID`                                 | one trigger's actions, oldest first, and its linked session and message ids                           |

An envelope is refused as a source error unless its `schema_version` (bellhop, callboard, slimemold), `version` (rl usage limits) or `protocol` (hooklinesinker) is 1; for slimemold the error reads `unsupported schema_version N`. A hooklinesinker session record whose own `protocol` is not 1 is skipped. Records that fail validation are skipped and counted in a warning, except in the usage report: there one invalid row refuses the report, because skipping it would make the totals too low without saying so; CLI `warnings` and hooklinesinker `problems` are carried into the part's `warnings`. A hooklinesinker (hls) `sessions` result that is empty while `problems` is non-empty is an error.

Each adapter in `src/server/sources/` describes each of its commands once, as an invocation (source, args, environment, accepted exit codes, parser); the command shown in errors and logs is derived from those args. Adapters return their own record types, shaped like the CLI output with keys in camelCase, and `src/server/model.ts` maps them to the response types.

In this document and the code, a **source** is one of the five fleet CLIs, and a **harness** is `claude`, `codex` or `pi` (the agent a session runs in); the usage report also names `antigravity`.

A failed command's message is the JSON error's `error.message` if stdout parses as an error payload, otherwise the last non-empty stderr line cut to 200 characters. A slimemold error document (`status: "error"`, exit 2) fails the command with the message `<code>: <message>`, and its `error.code` is kept as `code` in the part's `SourceError`, so the UI can recognise `invalid_cursor`. The server user's home directory is replaced by `~`, and environment values are never included. A missing executable reports `command not found: <cmd>; set [commands] in the config or PATH in the LaunchAgent`.

### Side effects of reading

`bellhop agents` and `bellhop sessions` do bellhop's own housekeeping on every call by any caller: they may start its delivery drainer when work is due, and `agents` may persist refreshed bindings. This is accepted for now. Lightbooth limits how often it happens (fleet TTL 15 s, nothing runs while no browser polls) and a side-effect-free read mode has been requested from bellhop. Only the four commands in [Controls](#controls) request changes to fleet state.

## Server modules

| Module                           | Role                                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `main.ts`, `startup.ts`          | arguments, config loading, preflight lines, the runner pools, listening and shutdown     |
| `app.ts`                         | `createApp`: wires the middleware, the routes, static files and the error handlers       |
| `auth.ts`                        | the access checks of both auth modes as middleware                                       |
| `static.ts`                      | serving the built UI from the web root; a path or symlink that leads outside it is 404   |
| `controls.ts`, `morning.ts`      | the four write routes with their request checks, and the time an item comes back         |
| `feeds.ts`                       | `createFeeds`: one cache per command, the keyed caches, known triggers                   |
| `routes.ts`                      | one function per route: read the feeds it needs and assemble the response                |
| `parts.ts`                       | one builder per response part, from fetched feeds; group and clock take a history getter |
| `sourced.ts`                     | the rules for turning required and optional feeds into a `Sourced<T>` part               |
| `model.ts`                       | the join rules from CLI records to response types                                        |
| `cache.ts`                       | the refreshing and versioned caches                                                      |
| `run.ts`, `child.ts`, `pool.ts`  | runner pools, child supervision and slots                                                |
| `sources/*.ts`                   | one adapter per CLI                                                                      |
| `config.ts`, `schema.ts`, others | config schema and helpers                                                                |

The response types live in `src/shared/api.ts` and are shared with the UI. `src/shared/clock.ts` groups log entries into runs and pause holds; it is pure, so the UI can run it over every log page it has loaded.

## Routes and joins

Each response part is a `Sourced<T>`: either `ok: true` with `data`, `fetchedAt`, `warnings` and `stale`, or `ok: false` with an `error` naming the source, the command and a message. Each part declares which sources it requires and which are optional.

| Route                          | Part            | Requires                                                         | Optional                         |
| ------------------------------ | --------------- | ---------------------------------------------------------------- | -------------------------------- |
| `/api/fleet`                   | `stewards`      | bellhop agents                                                   | hls sessions, bellhop sessions   |
| `/api/fleet`                   | `otherSessions` | hls sessions                                                     | bellhop agents, bellhop sessions |
| `/api/fleet`                   | `health`        | hls doctor                                                       | none                             |
| `/api/recent`                  | `group`         | callboard conversations, history of the group                    | none                             |
| `/api/recent`                  | `clockWakes`    | conversations and bellhop agents (`null` without `clock_handle`) | history of each DM               |
| `/api/usage`                   | `report`        | `slimemold usage report`                                         | none                             |
| `/api/limits`                  | `limits`        | `rl usage limits`                                                | none                             |
| `/api/standards`               | `standards`     | `slimemold standards`                                            | none                             |
| `/api/models`                  | `models`        | `slimemold models`                                               | none                             |
| `/api/work`                    | `work`          | `slimemold work`                                                 | none                             |
| `/api/pulls`                   | `pulls`         | `slimemold pulls`                                                | none                             |
| `/api/clock`                   | `health`        | `slimemold health`                                               | none                             |
| `/api/clock`                   | `selfcheck`     | `slimemold selfcheck`                                            | none                             |
| `/api/clock`                   | `pause`         | `slimemold policy start-check`                                   | none                             |
| `/api/clock`                   | `log`           | `slimemold log`, first page                                      | none                             |
| `/api/clock/log?before=CURSOR` | `log`           | `slimemold log --before=CURSOR`                                  | none                             |
| `/api/clock/triggers`          | `triggers`      | `slimemold status`                                               | none                             |
| `/api/clock/trace/:id`         | `trace`         | `slimemold trace -- ID`                                          | none                             |

Every read route answers `{ serverTime, ...parts }`. Times inside the clock parts are Unix seconds, as the CLI prints them; the UI formats them. Trigger lists are sorted newest first by `at`; log entries stay newest first and trace actions oldest first, as the CLI orders them. Unknown enum strings (kind, source, action, outcome, outcome class, decision) are passed through. Warnings of a successful slimemold document are the part's `warnings`.

Two clock routes check their input before anything runs:

- **`before`** must appear exactly once and be `event:` followed by a positive decimal without a leading zero, at most 9223372036854775807. Anything else is a 400 `{ "error": ... }` and runs nothing; a valid cursor is passed unchanged as `--before=CURSOR`. A cursor the CLI rejects (`invalid_cursor`, also when pruning removed that row) is an ordinary error part with `code: "invalid_cursor"`, and the UI starts again from the first page.
- **The trace id** must be a trigger lightbooth has already seen: an id in `triggers[].id` or `agents[].last_trigger_id` of a status result, or a `trigger_id` of a loaded log page. `feeds.ts` keeps the 2000 most recently seen ids, so a trigger stays traceable after it leaves the latest status. Any other id is a 404 and runs nothing. A known id goes into argv after `--`. When the CLI answers `trigger_not_found` the route is a 404 as well; any other failure is an error part.

A required source failing with no earlier good value makes the part `ok: false`. An optional source failing adds a warning (`<source> unavailable: ...`) and the part is built without it. When a required source is serving its last good value after a failed refresh, the part is `ok: true` with `stale` set to the error.

Every response that is not a 2xx is JSON `{ "error": string }` (`ErrorBody` in `src/shared/api.ts`): the 403s of the auth checks, the answers of the [write routes](#controls), 400 for a bad `before` cursor, 404 for an unknown `/api` path or trace id, a missing static file or an unrouted method, and 500 for an unexpected error, which is also logged as one `request failed` line.

Closed vocabularies are string-literal unions in `src/shared/api.ts`. A value that lightbooth derives itself, such as `SourceError.source`, is a strict union. A value passed through from a CLI (harness, session phase, binding state) is `Open<Known>`: the known literals plus any other string, so a new upstream value does not break a client, and the UI shows an unknown value as plain text with neutral styling.

Join rules, in `src/server/model.ts` (which histories to read is decided in `parts.ts`):

- **Stewards** come from bellhop agents, sorted by name. A steward's session is found by its bound session id, preferring the hooklinesinker record, then the bellhop record. `reachable` and `pending` come from the bellhop session.
- **Agent binding**: bellhop marks a binding `failed` whenever its session ends (`process exited`, `thread no longer listed`, `app server exited`); only a detail starting `start failed` is a failed launch. The Fleet view shows an ended session as "Not running".
- **Agent groups**: `/api/fleet` carries no group, so the Fleet view groups agents in the browser by `owners[].group` from `/api/work`, and lists them in one card while work is unavailable.
- **Other sessions** are every hooklinesinker session whose id is not a steward's bound session, plus bellhop sessions that hooklinesinker does not know, newest first.
- **Health** checks are sorted failing first, then by name.
- **Group** is the callboard group named by `[recent] group`; an unarchived one wins if several share the name. If it has no messages the view is empty without a history call.
- **Clock wakes**: for every two-member DM between `clock_handle` and a known steward, if the last message was sent by the clock handle it is the wake-up (from the conversation's `last` preview); otherwise the history is read and the newest clock message is used. Wakes are sorted newest first.
- **Usage report** is passed through without the cost fields; its `warnings` codes become `notes`, which the browser puts into words (`src/web/TokenReport.tsx`). The browser does the sums (`src/web/usageReport.ts`), so changing the period needs no request. A period is counted in calendar days back from the newest saved day; a day that is not in `days` shows as "no report", and a day without rows whose coverage is incomplete as "no figures". Only `ok` and `stale` reports show numbers. `excluded_sessions` is a count per day and a session can be left out on several days, so a longer period shows the largest daily count, not a sum.
- **Models** are passed through in the order of the command. A profile must have both a level and a provider or neither; one with neither is left out of the table. The browser builds the table (`src/web/modelsData.ts`): levels stand in the order they first appear, providers by how many levels they serve, most first and ties by first appearance, and a missing score or cost reads "no value". Slime Mold decides which model is beaten, and the browser puts it into words. An unknown `status` is shown as plain text.
- **Subscription limits** are passed through per account: `account.label`, `provider`, `status`, `stale`, `fetched_at` and the windows. Account ids and result diagnostics are not sent to the browser. A top-level `diagnostic` makes the part an error naming only its code. The browser decides what is expired (`resets_at` in the past), sorts Home's rows and colours by used share (`src/web/limitRows.ts`).
- **Subscription weekly pace** comes from the optional top-level `subscriptions` array in `slimemold work --json` (`subscription`, `level`, `known`, `used`, `room`, `resets_at`, `fetched_at`, `full_until`, `pinned_until`). It is shown as its own "Weekly pace" subsection in Home's Subscriptions card and Usage's Subscription limits card without guessing a name match against `rl usage limits`. Room is shown in words (`N pts under share` for positive room, `N pts over share` for negative, `on share` for zero after rounding). `full_until` and `pinned_until` chips appear only while their timestamp is in the future; `pinned_until` names the pinned level even when `known` is `false`. It stays independent of `[limits]`: pace still renders when limits are off or failed, and limits still render when `/api/work` fails. An older Slime Mold that omits `subscriptions` shows nothing for it; an unreadable record is skipped with a warning. `known: false` always renders as Unknown, and unknown `level` values render as plain text with neutral styling.

## Caching and failure isolation

When `[usage] enabled` is false, `/api/usage` answers `{ off: true }` without running `slimemold usage report`; when `[limits] enabled` is false (the default), `/api/limits` answers `{ off: true }` without running `rl usage limits`; when `[standards] enabled` is false (the default), `/api/standards` answers `{ off: true }` without running `slimemold standards --json`; `[models] enabled` (default false) does the same for `/api/models` and `slimemold models --json`. The switches are independent. Data is fetched lazily: a route runs a CLI only when a request needs it and its cache is expired. The UI polls at 10 s (fleet, 30 s from Home), 30 s (recent and the clock routes), 60 s (limits) and 5 minutes (usage), and pauses while the tab is hidden, so an unwatched server runs no commands. The Fleet view polls `/api/fleet` and `/api/recent`, and the Clock view (`#clock`) polls `/api/clock`, `/api/clock/triggers` and an open trace while shown. The Models view (`#models`) polls `/api/models` every 5 minutes while shown. `/api/usage` and `/api/limits` continue polling across views, so tab changes do not restart their intervals; their panels appear on Usage (`#usage`) and Home. Older log pages and traces are only fetched on demand.

| Cache                                                | TTL                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------- |
| bellhop agents and sessions, hls sessions and doctor | 15 s                                                                |
| callboard conversations                              | 25 s                                                                |
| callboard history                                    | 5 minutes, but a new `last.seq` in the conversation forces a reload |
| `slimemold usage report`                             | 270 s                                                               |
| `rl usage limits`                                    | 60 s                                                                |
| `slimemold standards`                                | 5 minutes                                                           |
| `slimemold models`                                   | 5 minutes                                                           |
| `slimemold policy start-check`                       | 15 s                                                                |
| `slimemold status` and the first log page            | 30 s                                                                |
| `slimemold health`                                   | 60 s                                                                |
| `slimemold selfcheck`                                | 5 minutes                                                           |
| older log pages and traces                           | 30 s per cursor or id; the 50 latest cursors and 100 latest ids     |

- **Bounded revalidation.** Until a cache has a good value, a request waits for its load, limited only by the command timeout. Once a good value exists, a request after the TTL starts one refresh and waits for it for at most 2 s (`REVALIDATE_WAIT_MS` in `feeds.ts`). If the refresh settles in time, the request gets its result, so a poll sees what the CLI says now rather than what it said at the previous poll; otherwise the request gets the old value at once and the refresh carries on for the next request. A slow CLI therefore delays a response by at most 2 s once its part has loaded, except for the first read of `slimemold work` after a [control](#controls) ran, which waits for the reload.
- **Stale on error.** Each cache keeps its last good value. If a refresh fails, the value is served again with the error attached as `stale`.
- **Negative TTL.** A failure is itself cached for 10 s before the command is retried, so a broken CLI is not run on every poll. With no good value yet, the part is `ok: false` for those 10 s.
- **One load at a time** per cache: concurrent requests share the same child process.
- **History versioned on `last.seq`.** The conversation list is cheap and refreshed often; the history of a conversation is re-read when its newest sequence number changes, or after the TTL. A new `last.seq` makes the request wait for the reload without the 2 s limit, but the cache keeps the last good history: if that reload fails, the old messages are served marked `stale`. If `last.seq` changes while a load for the old one is still running, the reload for the new one starts when that load ends, and the request waits for the new one; the old load's result, or its failure, never counts as current. A conversation that leaves the list drops its cached history. Both caches live in `src/server/cache.ts` (`refreshingCache` and `versionedCache`), so stale-on-error is implemented once.
- **Isolation.** A route fetches its sources in parallel and builds each part separately, so one failing CLI turns only the parts that require it into errors. Each source has its own runner pool (see [Process limits](#process-limits)), so a CLI that hangs while holding all of its slots delays only its own commands, which then fail with a "waiting for a runner slot" timeout.
- **Logging.** One stderr line per event: listening, each source's ok-to-failed and failed-to-ok transition (command, exit code, message), a `found` or `missing` preflight line per configured command, a `request failed` line for each 500, and one line per [control](#controls) command with its key, if it takes one, and outcome. There is no request log.

## Controls

`[controls] enabled` (default false) adds the four write routes. While it is off they do not exist (404), the page carries no token and shows no button, and `slimemold waiting` is never run.

| Route                        | Body                   | Command                                                                     |
| ---------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `POST /api/waiting/snooze`   | `{key}`                | `slimemold waiting snooze KEY --until TIME`                                 |
| `POST /api/waiting/unsnooze` | `{key}`                | `slimemold waiting unsnooze KEY`                                            |
| `POST /api/waiting/answer`   | `{key, outcome, text}` | `slimemold waiting answer KEY --confirm --as-clock` or `--error --as-clock` |
| `POST /api/waiting/refresh`  | empty                  | `slimemold waiting refresh`                                                 |

**Request checks.** After the access check of the auth mode, which covers `Host`, a request is refused with 403 before anything is read or run unless:

1. the method is `POST`;
2. `Origin` equals the page's own origin: `http://` and the `Host` header for a loopback host, `https://` and the `Host` header otherwise, because `tailscale serve` ends TLS in front of the server;
3. `X-Lightbooth-Token` equals the page token, compared in constant time. `main.ts` makes 32 random bytes at each start, and `static.ts` puts them into a `<meta>` tag of the served `index.html`, their only way out.

The page with the token is sent with `no-store`, and with `frame-ancestors 'none'` and `X-Frame-Options: DENY`, so another site cannot frame it and lure a click. Another site cannot read the token either, since no CORS header is ever sent. A local process can fetch the page and use the token, as it can run the CLI itself; local mode accepts that for this control only.

**The key** is 1 to 200 characters without control characters and does not start with `-`. Extra fields give a 400. For snooze it must be in `items` and for unsnooze in `snoozed` of the last good `slimemold work`, otherwise 410; the command itself refuses a key that has left since. The check does not wait for a reload, so a second press is not held up by the first. Both require a readable list with `snoozed`, otherwise 409. None of these runs a write.

**Confirm and Error** check the same last good `work` list. Slime Mold checks again when it records the answer. A missing list gives 409. Only a non-pull item marked `needs: "confirm"` in `items` can be answered. Other keys give 410. The body takes the key, an outcome of `"confirm"` or `"error"` and a string `text` of up to 4096 UTF-8 bytes, empty for no note. JSON escaping can expand the request body to 32 KiB. The runner sends the text as UTF-8 on standard input and closes the pipe. Logs include the key and result only, even when the command echoes the note on error. The `--as-clock` flag makes Slime Mold use its installed configuration and send the Error notification at once.

The `waiting-answer` event reports `answered` on exit 0 and `refused` or `error` on exit 1. Lightbooth returns the outcome and any `notification` for recorded answers. On Error, `sent` means the agent was told, `no-recipient` leaves a notice on Todo until dismissed or the page is reloaded and the remaining known values mean delivery will follow. All three clear the note. A command error gives 502 with its `error` code and any `id`. The page keeps the note and allows a retry with either button and edited text.

**Refresh** takes no key and does not check the list; a body that is not empty gives a 400. The `waiting-refresh` event reports `refreshed` on exit 0, with `complete: false` and `problems` when a source could not be read, and `pending`, `refused` or `error` on exit 1. Requests that arrive while one runs share its process and its result.

**The time** is computed by the server (`morning.ts`): the next 09:00 in its own time zone that is at least one hour away, with the offset of that day. The hour makes a press shortly before 09:00 last past the next digest at 08:00.

**The answer.** `answered`, `snoozed`, `unsnoozed`, `not-snoozed`, `refreshed`, and `pending` and `refused` with their `reason` are 200s. On `answer` and `refresh`, exit code 2 (an older Slime Mold without the subcommand) is a 501 with its stderr text. An `error` document, another exit code, unreadable output or a timeout is a 502 with the text. After every command, whatever its outcome, the `slimemold work` cache is outdated, so the next read waits for a fresh list. After `refresh`, so is the `slimemold pulls` cache. `feeds.ts` keeps the four commands apart from the read feeds (`WaitingCommands`), and only `controls.ts` receives them.

**In the page,** a row press marks its row as busy, shows the answer there until 1.2 s after the latest answer and then reads `/api/work`. The row moves only when the list says so, so counts are never guessed. A failed press leaves its note on the row for as long as the item stays in the list it was pressed in. Rows are keyed by item, so when one leaves, the focus goes to the page and never to the button of the next item. For confirmation, the page keeps the draft by key in memory across polls, row changes and failed saves. Both buttons lock while the answer is pending. A recorded answer clears the draft. If a stale read still shows the item, the page keeps the buttons locked until a fresh list arrives. **Refresh** has its own state, so it never changes a busy row or a typed note. Its button is disabled while it runs and keeps its size. Whatever the outcome, the page then reads `/api/work` and `/api/pulls`. An incomplete, pending, refused or failed refresh leaves a note under the header for 60 seconds, with raw text folded away. A 403 or a 404 means that the page is older than the running server, and it asks for a reload.

## Environment of `rl`

For the `rl` run the server removes `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`, `SESSION_TRACKER_PROJECTS_DIR`, `CODEX_SESSIONS_DIR` and `PI_SESSIONS_DIR`, so a variable inherited from the service cannot redirect it.

## Process limits

Every CLI runs through a runner from `src/server/run.ts`, one pool per source:

- `spawn` with an argument array and no shell; stdin is ignored except for the note sent to `waiting answer`.
- Each child is its own process group, and a timeout or output overflow kills the whole group with `SIGKILL`, so a CLI's own children cannot linger.
- Output is capped at 16 MiB per stream; exceeding it fails the command.
- Each source has its own number of slots (`SOURCE_SLOTS` in `run.ts`): 2 for bellhop and hooklinesinker, 3 for slimemold, 4 for callboard because `/api/recent` reads one history per clock DM, and 1 for ringleader. Further requests for a source queue. The 15 s timeout (35 s for `slimemold work` and other `slimemold waiting` calls, 45 s for `waiting answer`) counts from when a command is requested, so time spent queued counts against it. The page allows 90 s for an answer, including a possible first read of the waiting list.
- On `SIGTERM` or `SIGINT` every pool's live groups are killed, queued requests are refused, and the server closes, with a 5 s deadline. A group is killed even when its first process has already exited, so a grandchild that still holds the output pipes does not survive.

## Auth model

Every route, static files included, passes the checks of the configured `auth` mode (`src/server/auth.ts`), and a failed check returns a 403 with a JSON error body. In both modes the server refuses to start unless `bind` is loopback, so nothing off the machine reaches the port except through something running on it (`tailscale serve`, an SSH tunnel).

### Tailscale mode (default)

Two checks, in order:

1. **Host.** The `Host` header's hostname must be loopback or match `allowed_hosts` (`*.` matches any subdomain). This stops DNS rebinding: a web page cannot make a browser send `evil.example` requests to the loopback port and read the answer.
2. **Login.** `Tailscale-User-Login`, lower-cased, must equal an entry of `allowed_logins`.

The only network path in is `tailscale serve`. Serve strips identity headers a client supplies and sets them itself for untagged tailnet users. It sends none for tagged devices or for requests from the serving machine itself, and those get 403 here. There is no bypass flag.

Local processes are trusted. Any local process can reach the port and send the header, but it can already run the same CLIs directly.

### Local mode

`auth = "local"` is for a machine without Tailscale: a browser on the machine itself at `http://127.0.0.1:7480` or `http://localhost:7480`, or one elsewhere through an SSH tunnel to the port. No identity header is read, and `allowed_logins` and `allowed_hosts` are ignored. Two checks, in order:

1. **Peer.** The TCP peer address must be loopback: `127.0.0.0/8`, `::1` or `::ffff:127.x.x.x`. `main.ts` reads it with `getConnInfo` from `@hono/node-server/conninfo` and passes the lookup to `createApp` as `peerAddress`, so tests supply their own. A request without a peer address is refused.
2. **Host.** The `Host` header's hostname must be `127.0.0.1`, `::1` or `localhost`. This is the DNS-rebinding guard, and since `allowed_hosts` is not consulted it also refuses requests relayed by `tailscale serve`, whose `Host` is the tailnet name.

Local mode trusts every process on the machine and anyone who can open an SSH tunnel to it, the same set that can already run the fleet CLIs. The server logs one `WARNING: auth = "local"` line at startup.

## Why the UI talks only to `/api`

The page is served by the same server and calls `/api/fleet`, `/api/recent`, `/api/usage`, `/api/limits` and the `/api/clock` routes with relative URLs. Same origin means the identity header from Serve arrives on API calls too and no CORS is needed. The API client takes a base URL (default: the same origin) so a bundled UI remains possible later.

## Fixtures

Tests run against fixtures of real CLI output, captured outside the repo into a directory the author controls and passed through `scripts/scrub-fixture.mjs`. The scrubber replaces every string value by a placeholder unless its key is an allowlisted enum-like key (such as `phase`, `state`, `harness`, `kind`, `event`, `status`, `source`, `provider`) or the value is an ISO timestamp or a day key; numbers are kept. Names are mapped consistently, so joins still match (the first steward seen becomes `alpha`). Fixtures with a `hand-` prefix are written by hand for cases not seen live, and most tests using them say so.

Slime Mold output embeds agent handles in trigger ids (`slot:<handle>__20261212-0440`, `nudge:<handle>__1797054569-c767edd2`). The scrubber replaces only the handle part, with the same placeholder the handle gets under `agent` or `target`, so status, log and trace fixtures captured together still join. Event ids (`event:N`) and versions under `version` are kept, run ids become `example-run-NNNN` and bellhop message ids `bh_example_NNNN`. Job and self-check names are kept like doctor check names.

`test/fixtures.guard.test.ts` walks every fixture and fails if a string is not an allowlisted value, a timestamp, a day key or one of the placeholders (`alpha`, `beta`, `gamma`, `delta`, `example-*`, `sess-NNNN`, `cb_example_NNNN`, `bh_example_NNNN`, `event:N`, `text-NNNN`, `/opt/example/...`, `~/example/...`, `you@example.com`, `crew`, and slot or nudge trigger ids whose handle is a placeholder). This repository is public.

## Slime Mold and the fleet health

The `/api/clock` routes read Slime Mold's own control-plane commands. The health checks in the Fleet view still come from `hooklinesinker doctor --json`. Lightbooth passes neither `--state-dir` nor `--launchd-label`, so the commands read the installed clock's default state and LaunchAgent. `selfcheck` opens the job-run store read-only and writes nothing.

`health --json` can carry an optional `leftover_sessions` inventory, which Lightbooth shows in its own card and never mixes into job health. Only an `ok` inventory with no issues, no findings and none skipped as malformed reads as "No leftovers observed". A `partial`, `unavailable` or unknown status, any issue code (unknown codes are shown with underscores as spaces) or a skipped finding shows as a coverage gap, and a partial inventory still lists its verified findings. Findings are deduplicated by `id`, keeping the first. An older Slime Mold that omits the object shows "Not reported", and a malformed object shows as a gap with a warning while the jobs still render.

The Home view (`#home`) is the default: an empty or unknown hash opens it, and the Fleet view is at `#fleet`. It summarises the other views from their own endpoints. It polls `/api/fleet` and `/api/clock` every 30 seconds while it is open, and uses the shell's polls of `/api/pulls`, `/api/work`, `/api/usage` and `/api/limits`. The selection and counting is in `src/web/homeData.ts`; what waits for the maintainer comes from `selectList`, or from `selectTodo` without a waiting list, so Home and the Todo badge show the same number. Every count follows the same rule: a partly read source gives a lower bound ("3+"), and the card names what was not read. The session counts cover the configured agents and all other live sessions; an agent without a live binding is "not running".

The PRs view (`#prs`) polls `/api/pulls` every 30 seconds. The feed caches for 30 seconds; closed and merged entries are filtered to the last 14 days using server time. Incomplete repositories retain their last good entries and are marked unread with their read age.

The Todo view (`#todo`) lists what waits for the maintainer. When `slimemold work --json` carries `waiting_for_maintainer`, that list is the only source of Todo, its badge, Home's "Waiting for you" numbers and card, and the pull request card's "Waiting for you" number. Lightbooth neither adds to it, drops from it nor reorders it:

```
waiting_for_maintainer: {
  complete: boolean, problems: string[],
  items: [{ kind, key, title, url, owner, since, reason, needs, asked_by, detail, bot, pull_state }], // oldest first
  snoozed?: [{ ...item, until }]                                                                     // put off, not in items
}
```

The values of `needs` are `"decision"`, `"action"`, `"confirm"`, `"parked"` or `null` (an older Slime Mold that omits `needs` is treated as `null`). `kind: "pull"` always goes to **PRs**, whatever `needs` says. A `kind: "pull"` item with a non-empty `bot` login (missing or `null` means no bot; non-pull items are never folded) folds on Todo into one closed line after the active groups and above **On hold** and **Snoozed**, naming the bot(s) from the login and opening to the ordinary rows with their open state kept across polls. Bot pull requests still count in the PRs header stat, the Todo total, the badge and Home (where they stay in the normal list and order); the PRs card count matches the rows it shows, and when only bot updates wait it notes that they sit below instead of saying nothing waits. Everything else — including an unknown `kind` — goes by `needs`: `"decision"` to **Decisions**, `"confirm"` to **To confirm** after **Actions**, `"parked"` to one folded **On hold** group after the active groups, and `"action"`, `null`, omitted or an unknown value to **Actions**; no item is dropped. When `needs` is set, only `"parked"` is on hold (a blocked task marked `"decision"`, `"action"` or `"confirm"` stays active); when `needs` is `null` or omitted, a `task` whose tasks in the same document are all blocked is folded under **On hold**. On-hold items are excluded from the group counts, the Todo total, the badge, Home's number and Status's waiting total, and named apart in the summary. When no item in `items` or `snoozed` carries a non-null `needs`, the **Decisions** group and its count are omitted. `since` is an ISO time, shown as "waiting 3 d", with no age when it is null. A `url` becomes a link only when it starts with `https://`, and a `proposals/` path in `url` or `reason` gets a copy button. `complete: false` makes every count a lower bound and folds `problems` into a note. A malformed item is skipped with a warning and also makes the list incomplete. A malformed list is ignored with a warning, and the view falls back as for an older Slime Mold.

Todo shows **To confirm** and its count only when it has an active item. The row opens to `detail`, or to `reason` when there is no `detail`, in full as plain text with its line breaks. A `reason` that differs from `detail` stands above it, cut to two lines that open. With controls enabled it also offers an optional note, Confirm, Error and, when supported, Not now. The Error explanation names `asked_by` or says "whoever looks after it". Slime Mold supplies up to 1000 characters of `reason` and of `detail`. `reason`, `asked_by` and `detail` default to null in active and snoozed items. Home lists the same items with the usual row controls.

`snoozed` holds the items that are put off. They do not count in Todo, its badge, Home or Status, and appear in the closed Snoozed group at the end of Todo with the time they come back. On Status a snoozed task keeps its row with a "Snoozed" pill. The PRs view shows the review state of every pull request, so a snoozed one still says there whom it waits for. A Slime Mold without snoozing omits it and the page hides Not now and Undo. A malformed entry is skipped with a warning and makes the list incomplete.

Without the key, Todo assembles the list itself: the pull requests that the PRs view counts as "Waiting for you", and every task that `slimemold work` marks `for_maintainer`, owned or not. The app shell polls `/api/pulls` and `/api/work` every 30 seconds on every tab, because the Todo badge needs both. `selectTodo` in `src/web/todo.ts` selects and counts these items, and `selectList` beside it reads the waiting list. When one source is unread, the total is shown as a lower bound ("3+"), or as "—" without a badge when nothing is known. A task's `link` becomes a link only when it starts with `https://`; a path in `proposals/` is shown with a copy button, because Lightbooth does not serve those files.

The Status view (`#status`) polls `/api/work` every 30 seconds; its feed caches for 30 seconds. Missing or unreadable sources remain unknown and are displayed with their status.

Tasks in `owners`, `unowned`, `waiting_for_maintainer.items` (with `kind: "task"`) and `waiting_for_maintainer.snoozed` may carry an optional `pull_state` (`"draft"`, `"open"`, `"merged"`, `"closed"` or `null`). Known values render a quiet `PR Draft`, `PR Open`, `PR Merged` or `PR Closed` chip in the task row's meta line on Todo, Status and full Plan cards. `null`, omitted and unknown values render no label, and `kind: "pull"` rows never show a second label.

Items in `waiting_for_maintainer.items` and `waiting_for_maintainer.snoozed` may also carry an optional `pushes` array of branches waiting for the maintainer to push (`repository`, `branch`, `commit`, `command`, nullable `subjects` and `files`, and optional `cut`). On Todo (in every active group, expanded **To confirm** rows, **On hold** and **Snoozed**, but not Home), each entry shows its repository, branch, short commit and the verbatim `command` with a copy button, and folds its commit subjects and changed files (marking binary files and shortened lists, or noting when changes could not be read). A malformed `pushes` field or entry emits a warning without dropping the item or other valid entries.
