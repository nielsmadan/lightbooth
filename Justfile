[private]
default:
    @just --list

setup:
    @npm ci
    @npx lefthook install

check:
    @npm run check

storybook:
    @npm run storybook

test:
    @npm test

format:
    @npm run format

dev:
    #!/usr/bin/env bash
    set -euo pipefail
    trap 'trap - INT TERM EXIT; kill 0' INT TERM EXIT
    npm run dev:server &
    npm run dev:web &
    wait

build:
    @npm run build

check-dist:
    @{{quote(justfile_directory() / "scripts" / "check-dist.sh")}}

# Cut a release with curtains: --dry-run, patch|minor|major or X.Y.Z, --yes.
[positional-arguments]
release *args:
    @LEFTHOOK=0 curtains "$@"
