# Documentation

Lightbooth is a read-only web view of a Slime Mold fleet, served on a tailnet behind
`tailscale serve`. It is one Node process: a Hono server that runs the fleet CLIs' `--json`
commands and a React page that polls its `/api` routes.

The [README](../README.md) is the user manual: install, configuration keys, running on the
tailnet, the LaunchAgent and the development commands. `AGENTS.md` holds contributor and agent
guidance.

- [architecture.md](architecture.md): stack, the exact CLI commands and what they feed, routes
  and joins, caching and failure isolation, process limits, the auth model and fixtures.

Open work: cadet project `lightbooth`.

- [Design workbench](design/workbench.md): local UI catalog and coverage.
