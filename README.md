# lightbooth

A web view of a Slime Mold fleet: is it alive and well, what happened recently, and how many tokens the machine used.

## Scope and goal

Lightbooth opens on **Home**, one page with what waits for you and whether the fleet is healthy; each card links to the view behind it. The Fleet view shows a fleet of agents (the scheduler, or clock, is the callboard handle that wakes its agents): each **agent**'s binding and session, grouped as on the Status view, **other live sessions** on the machine, **health** checks, the last **clock wake** per steward and the latest **messages** in one callboard group chat. **Usage** shows how much of each subscription allowance is used and when it resets (when `[limits]` is on; Home shows it too), each subscription's weekly pace and how many points under or over its weekly share it is from `slimemold work --json` beside those limits on both Home and Usage, and the tokens used per day, by agent and by model (unless `[usage]` is off), with what could not be counted. The [Clock](#clock-view) view shows Slime Mold's own clock, [PRs](#prs-view) shows fleet pull requests, and **Standards** shows which projects follow the configured standards (when `[standards]` is on; Home summarises it too). **Models** shows, for each spore level and provider, the model with its effort, intelligence score and cost per benchmark task, and says when another model of the same provider is better and cheaper (when `[models]` is on). It is served on a tailnet behind `tailscale serve`, or in [local mode](#local-mode) only to the machine itself. Turn on [`[controls]`](#waiting-list-controls) to put an item off, show it again, answer an item marked for confirmation or refresh the waiting list. Slime Mold records the answer in the task and can close it or hand it back and notify the agent.

All data comes from the `--json` output of the fleet's own CLIs: bellhop, hooklinesinker, callboard, ringleader and Slime Mold (`slimemold`). Lightbooth never opens their SQLite files or private state.

**Long-term goal:** anyone can install lightbooth against their own fleet. Nothing in this repository is specific to one machine or person; the machine-specific parts (logins, group name, command paths) live in a config file.

**In this repo:** the server (Hono on Node), the web UI (React), the packaging and CI, and [`docs/architecture.md`](docs/architecture.md).

**Not in this repo:**

- **The fleet and its CLIs.** [Slime Mold](https://github.com/nielsmadan/slimemold), [bellhop](https://github.com/nielsmadan/bellhop), [callboard](https://github.com/nielsmadan/callboard), hooklinesinker and ringleader.
- **Tailscale and the machine setup.** Users, PATH, the LaunchAgent that keeps it running.
- **Anything private.** No hostnames, tailnet names, personal paths or agent names. Examples use made-up names (`alpha`, `beta`, `example-clock`, `crew`, `you@example.com`).

## Requirements

- Node 24 or newer. The release tarball contains one bundled server file, so nothing else is installed with it.
- The fleet CLIs, reachable on the server's `PATH` or by absolute path in `[commands]`:
  - bellhop with `agents --json` and `sessions --json`. Note that bellhop does its own housekeeping on these calls; see [Side effects of reading](#side-effects-of-reading).
  - hooklinesinker with `sessions --json` and `doctor --json` (protocol 1).
  - callboard 0.3.0 or newer, for `admin conversations --json` and `admin history --json`.
  - ringleader (`rl`) with `usage limits --json`, when `[limits]` is on.
  - Slime Mold 0.2.0 or newer, for `health`, `selfcheck`, `policy start-check`, `status`, `log` and `trace` with `--json`. Token usage also needs its `usage report --json` (schema version 1). Standards also needs `standards --json` (schema version 1) when `[standards]` is on, and Models needs a Slime Mold version that has `models --json` (schema version 1) when `[models]` is on. Waiting list controls use `waiting snooze`, `waiting unsnooze`, `waiting answer` and `waiting refresh`. The waiting groups, project counts and standards totals from Slime Mold need Slime Mold 0.7.0 or newer (until that is released, a build of its `main` from `2c504e56` on); with older versions, Lightbooth falls back to working them out itself.
- Tailscale on the machine, to serve the port to your tailnet (not needed in [local mode](#local-mode)).

A source whose CLI is missing or fails only degrades its own part of the page; the other panels keep working. Each CLI has its own small pool of runner slots, so a hung CLI delays only its own commands. Once a part has loaded, a request for an expired value waits at most 2 seconds for the refresh and otherwise gets the previous value (only the read right after a [waiting list control](#waiting-list-controls) waits for the new list), so a slow CLI does not hold up a page either.

## Install

Download `lightbooth-<version>.tar.gz` from the GitHub releases page, check it against `SHA256SUMS`, and unpack it somewhere permanent:

```sh
tar -xzf lightbooth-0.1.0.tar.gz -C /opt/example
ln -s /opt/example/lightbooth-0.1.0/bin/lightbooth /opt/example/bin/lightbooth
lightbooth --version
```

The launcher follows symlinks to find `lib/server.mjs`. It runs `node` from `PATH`; set `LIGHTBOOTH_NODE` to a node binary if the one on `PATH` is older than 24 or missing (as it often is under launchd). It refuses to start with a node older than 24.

## Configure

Copy `config.example.toml` to `$XDG_CONFIG_HOME/lightbooth/config.toml` (default `~/.config/lightbooth/config.toml`), or pass `--config FILE`. Restart Lightbooth after changing the config. A missing or invalid config is a fatal error with exit code 2; unknown keys are rejected. Two keys of 0.1.0 were renamed, and the error for an old one names its new name: `host` is now `bind`, and `[commands] rl` is now `[commands] ringleader`. `[usage] days` and `[[usage.homes]]` are accepted and ignored: Slime Mold decides what its report covers.

```toml
auth = "tailscale"
bind = "127.0.0.1"
port = 7480
allowed_logins = ["you@example.com"]
allowed_hosts = ["*.ts.net"]

[recent]
group = "crew"
clock_handle = "example-clock"

[usage]
enabled = true

[limits]
enabled = true

[standards]
enabled = false

[models]
enabled = false

[controls]
enabled = false

[commands]
bellhop = "bellhop"
```

| Key                     | Meaning                                                                                                                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`                  | `"tailscale"` (default) checks the Tailscale identity header; `"local"` serves only loopback connections, with no login check (see [Local mode](#local-mode)). Any other value is an error.                                         |
| `bind`                  | Address to bind. Only `127.0.0.1`, `::1` and `localhost` (which binds `127.0.0.1`) are accepted. Default `127.0.0.1`.                                                                                                               |
| `port`                  | TCP port; `0` picks a free one. Default `7480`.                                                                                                                                                                                     |
| `allowed_logins`        | Required in tailscale mode. Tailscale logins allowed to use Lightbooth, matched case-insensitively. Ignored in local mode.                                                                                                          |
| `allowed_hosts`         | Host header patterns accepted besides loopback. `*.` matches any subdomain. Default `["*.ts.net"]`. Ignored in local mode.                                                                                                          |
| `[recent] group`        | Optional. Name of the callboard group chat shown in Fleet. Omit (or omit `[recent]`) to hide group messages (`/api/recent` then sends `group: null`).                                                                               |
| `[recent] clock_handle` | Optional. The scheduler's callboard handle; its latest wake-up per steward is listed. Omit to hide wake-ups (`/api/recent` then sends `clockWakes: null`).                                                                          |
| `[usage] enabled`       | Set to `false` to turn off the tokens used per day, by agent and by model, which come from the report that Slime Mold saves (`slimemold usage report`). Default `true`.                                                             |
| `[limits] enabled`      | Set to `true` to show each subscription's used share, reset time and reading time, from `rl usage limits` (offline). Independent of `[usage]`. Default `false`.                                                                     |
| `[standards] enabled`   | Set to `true` to show which projects follow the configured standards, from `slimemold standards --json`. Default `false`.                                                                                                           |
| `[models] enabled`      | Set to `true` to show the model, effort, intelligence score and cost per task of each spore level, from `slimemold models --json`. Default `false`.                                                                                 |
| `[controls] enabled`    | Set to `true` to offer **Not now**, **Undo**, **Confirm**, **Error** and **Refresh** on what waits for you (see [Waiting list controls](#waiting-list-controls)). While it is off, no request can change anything. Default `false`. |
| `[commands]`            | Paths of `bellhop`, `hooklinesinker`, `callboard`, `ringleader` (default `rl`) and `slimemold`. A bare name is looked up on `PATH`; anything with a `/` is used as is. A leading `~/` is expanded.                                  |

## Run on the tailnet

```sh
lightbooth --config ~/.config/lightbooth/config.toml
tailscale serve --bg http://127.0.0.1:7480
```

The `tailscale serve` target must be the address lightbooth binds (`bind`; `localhost` binds `127.0.0.1`).

On macOS the `tailscale` CLI of the App Store and Standalone apps lives inside the app bundle, at `/Applications/Tailscale.app/Contents/MacOS/Tailscale`; those builds can serve local ports.

How access is decided in tailscale mode:

- Lightbooth binds only to loopback and refuses to start otherwise. Only `tailscale serve` can reach it from the network.
- `tailscale serve` removes any `Tailscale-User-Login` header the client sent and sets its own for untagged tailnet users. Lightbooth requires that header to match `allowed_logins`; otherwise it answers 403 with a JSON body such as `{"error": "forbidden: login not allowed"}`. There is no bypass flag.
- Tagged devices and a browser on the serving machine itself get no identity header, so they get 403. Open the tailnet URL from another machine, or use [local mode](#local-mode).
- The `Host` header must be loopback or match `allowed_hosts`, otherwise 403. This stops DNS-rebinding pages in a browser from reaching the loopback port.
- Local processes are trusted. Any process on the machine can reach the port and forge the header, but it could equally run the fleet CLIs directly.

## Local mode

Set `auth = "local"` when the machine has no Tailscale, or to view lightbooth without it. The smallest config for one machine needs nothing else:

```toml
auth = "local"
```

- **A browser on the machine itself** (at its console or over Screen Sharing): open <http://127.0.0.1:7480> or <http://localhost:7480>.
- **An SSH tunnel** from another machine: run `ssh -L 7480:127.0.0.1:7480 studio` (with your own host name) and open <http://localhost:7480> there.

In local mode lightbooth reads no identity header and ignores `allowed_logins` and `allowed_hosts`. It serves a request only when both of these hold, and otherwise answers 403 with a JSON error:

- The connection comes from a loopback address (`127.0.0.0/8`, `::1` or an IPv4-mapped `::ffff:127.x.x.x`). Connections through an SSH tunnel arrive from loopback too.
- The `Host` header names a loopback host (`127.0.0.1`, `[::1]` or `localhost`, with or without a port). This keeps out DNS-rebinding pages, and it refuses requests relayed by `tailscale serve`, whose `Host` is the tailnet name.

Local mode therefore trusts every process on the machine and anyone with an SSH tunnel to it: the same set that can already run the fleet CLIs directly. At startup it logs a `WARNING: auth = "local"` line saying so. Tailscale mode stays the default and is the way to reach lightbooth from the rest of a tailnet.

## Waiting list controls

Todo groups what waits for you into **PRs**, **Decisions**, **Actions** and **To confirm**. Pull requests that a bot opened fold into one closed line below the active groups (for example, "2 Dependabot updates"), while still counting in the PRs header total, the Todo total, the badge and Home; opening the line shows them as ordinary rows. Parked items sit under **On hold**. Todo hides **Decisions** when Slime Mold reports no `needs` marks and shows **To confirm** only while there is something to try. When a waiting item carries branches for you to push, Todo shows each branch's repository, name, short commit and push command with a copy button, with its commit subjects and changed files folded below.

Open a row under **To confirm** to read what to try. With controls on, you can add an optional note of up to 4096 UTF-8 bytes and press **Confirm** to close the task or **Error** to hand it back and notify the agent. Slime Mold records the answer and removes the item from the waiting list. Your note stays in the open page through polls, closing the row and failed attempts. The page clears it once Slime Mold records the answer. If nobody could be notified, Todo shows a notice. If your version lacks `waiting answer`, the page tells you it is too old and keeps your note.

With `[controls] enabled = true`, each item that waits for you on Todo and Home has a **Not now** button. **Not now** puts an item off until the next 09:00 in the server's time zone that is at least an hour away, so an item put off before 08:00 is back the same day. Todo lists what is put off in a closed **Snoozed** group, each with its return time and an **Undo** button. Slime Mold keeps the state and may bring an item back earlier. Older versions without snoozing omit the snooze buttons.

**Refresh** in the Todo header has Slime Mold rebuild the whole waiting list now, instead of at its next regular run, and then reads the list and the pull requests again. This usually takes 5 to 10 seconds. If a source could not be read, the list is still refreshed and a short note says so. If the refresh failed, a note says so and the old list stays. If your version lacks `waiting refresh`, the page tells you it is too old.

These are the only things Lightbooth can change. A request is refused with 403 unless it is a `POST`, passes the access check of the `auth` mode, comes from Lightbooth's own page (`Origin`), and carries a token that the server makes at each start and puts only into that page. After a restart, reload an open page before using the buttons. In tailscale mode the page must be served over HTTPS, which `tailscale serve` does by default. The Vite page of `just dev` has no token and so no buttons.

## PRs view

The PRs view (`#prs`) groups active fleet pull requests by who needs to act, with their waiting reason and repository read age. Closed and merged requests are collapsed by default. Closed and merged requests are shown for 14 days. An unread repository retains its last available rows and is marked unread. The view needs `slimemold pulls --json`; if the command is unavailable, its panel shows an error.

## Clock view

The Clock view reads Slime Mold's control-plane commands and has a card for each: the current start decision, each scheduled **job** (health, last run and success, errors, missed slots and history gaps), **recent runs** grouped by run id (older log pages load on request), the ticks and nudges held by a **pause**, each **agent**'s last trigger, the **recent triggers** (one opens its trace with every action and the linked session and message ids), the **self-check** and any **leftover sessions** Slime Mold found. Open it with the Clock link at the top, or at `/#clock`. A missing or failing `slimemold` turns only its cards into errors.

## Side effects of reading

Apart from the four commands of [`[controls]`](#waiting-list-controls), Lightbooth runs only the read commands listed in [`docs/architecture.md`](docs/architecture.md). Even so, every `bellhop agents` and `bellhop sessions` call does bellhop's own housekeeping, as it does for any caller: it may start bellhop's delivery drainer when work is due, and `agents` may persist refreshed bindings. Lightbooth accepts this for now and keeps it infrequent: the fleet data is cached for 15 seconds, and nothing runs while no browser is open. A side-effect-free read mode has been requested from bellhop.

## LaunchAgent

`deploy/lightbooth.plist.example` keeps lightbooth running under launchd. Copy it to `~/Library/LaunchAgents/`, edit it and load it with `launchctl bootstrap gui/$(id -u) PATH`. Use absolute paths everywhere: launchd does not expand `~` or inherit your shell's `PATH`. The `PATH` in the plist must include the directories of the fleet CLIs (or set absolute `[commands]` paths), and `LIGHTBOOTH_NODE` should point at a node 24 binary. Logs go to the two paths in the plist; the server writes one line per event to stderr and nothing per request.

## Development

```sh
just setup      # npm ci and lefthook hooks
just dev        # server on :7480 and Vite dev server, proxying /api
just check      # type-check, Biome, Vitest and Storybook build
just build      # lib/ and dist/lightbooth-<version>.tar.gz
just storybook  # local UI catalog on 127.0.0.1:6006
just check-dist # unpack the tarball and smoke-test it with stub CLIs
just release    # cut a signed release tag with curtains; GitHub Actions publishes it
```

Agent configuration lives in `loadout/` and is rendered by [Loadout](https://github.com/nielsmadan/loadout): the project instructions in `loadout/instructions/main.md` and the vendored `react-web` and `typescript` kits in `loadout/kits/`. `AGENTS.md`, `CLAUDE.md` and the harness folders it writes are generated and ignored by Git, so run `loadout sync` in a fresh checkout before starting an agent, and edit `loadout/`, not the generated files.

`just dev` needs a config like any run. The Vite dev server adds the identity header to proxied `/api` requests from `LIGHTBOOTH_DEV_LOGIN`, which must be one of `allowed_logins` (local mode needs none); `LIGHTBOOTH_DEV_PORT` overrides the server port and proxy target, and `PORT` overrides the Vite dev server port.

The [design workbench](docs/design/workbench.md) documents the local UI catalog and its coverage.

Tests use fixtures of real CLI output. Raw captures are made outside the repo and never committed; `scripts/scrub-fixture.mjs` rewrites them to placeholders, keeping only an allowlist of enum-like values, timestamps, day keys and numbers. `test/fixtures.guard.test.ts` fails if a fixture holds any other string. Fixtures named `hand-*` are written by hand for cases not seen live.

`just release --dry-run` previews the version and changelog entry. The tag push runs `.github/workflows/release.yml`, which checks the tagged source and publishes the tarball and `SHA256SUMS` as a GitHub release.

`.github/workflows/actions.lock` is generated by `gh actions-lock` and pins the actions the workflows use. After changing an action version, run `gh actions-lock`, and check that a Dependabot pull request for an action updated the lockfile too.

## License

[MIT](LICENSE)
