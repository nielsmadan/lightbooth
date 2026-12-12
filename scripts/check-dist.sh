#!/usr/bin/env bash
set -euo pipefail

root=$PWD
version=$(cd "$root" && node -p 'require("./package.json").version')
node_abs=$(command -v node)
fixtures=$root/test/fixtures

tmp=$(mktemp -d)
server_pid=
cleanup() {
  trap - EXIT INT TERM
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  echo "check-dist: $*" >&2
  exit 1
}

(cd "$root" && npm run build >/dev/null)
tar -xzf "$root/dist/lightbooth-$version.tar.gz" -C "$tmp"
dist=$tmp/lightbooth-$version
for f in bin/lightbooth lib/server.mjs lib/web/index.html config.example.toml deploy/lightbooth.plist.example LICENSE README.md CHANGELOG.md; do
  [ -e "$dist/$f" ] || fail "missing $f in tarball"
done

mkdir -p "$tmp/home" "$tmp/stubs"
(cd / && env -i HOME="$tmp/home" PATH=/usr/bin:/bin LIGHTBOOTH_NODE="$node_abs" "$dist/bin/lightbooth" --version) >"$tmp/version.out"
[ "$(cat "$tmp/version.out")" = "lightbooth $version" ] || fail "unexpected --version: $(cat "$tmp/version.out")"

write_stub() {
  name=$1
  shift
  {
    echo '#!/bin/sh'
    echo 'case "$*" in'
    for line in "$@"; do echo "  $line"; done
    echo '  *) echo "stub: unexpected arguments: $*" >&2; exit 1 ;;'
    echo 'esac'
  } >"$tmp/stubs/$name"
  chmod +x "$tmp/stubs/$name"
}
write_stub bellhop \
  "'agents --json') cat '$fixtures/bellhop-agents.json' ;;" \
  "'sessions --json') cat '$fixtures/bellhop-sessions.json' ;;"
write_stub hooklinesinker \
  "'sessions --json') cat '$fixtures/hls-sessions.json' ;;" \
  "'doctor --json') cat '$fixtures/hls-doctor.json' ;;"
write_stub callboard \
  "'admin conversations --json') cat '$fixtures/cb-conversations.json' ;;" \
  "'admin history example-id-0009 '*) cat '$fixtures/cb-history-group.json' ;;" \
  "'admin history '*) cat '$fixtures/cb-history-clock.json' ;;"
write_stub rl \
  "'usage windows --json') cat '$fixtures/rl-windows.json' ;;" \
  "'usage --since '*) cat '$fixtures/rl-usage.json' ;;"
write_stub slimemold \
  "'health --json') cat '$fixtures/sm-health.json' ;;" \
  "'selfcheck --json') cat '$fixtures/sm-selfcheck.json' ;;" \
  "'policy start-check --json') cat '$fixtures/sm-start-check.json' ;;" \
  "'log --json --limit 200') cat '$fixtures/sm-log-page1.json' ;;"

login=you@example.com
cat >"$tmp/config.toml" <<TOML
port = 0
allowed_logins = ["$login"]

[recent]
group = "crew"
clock_handle = "example-clock"

[commands]
bellhop = "$tmp/stubs/bellhop"
hooklinesinker = "$tmp/stubs/hooklinesinker"
callboard = "$tmp/stubs/callboard"
ringleader = "$tmp/stubs/rl"
slimemold = "$tmp/stubs/slimemold"
TOML

cd /
env -i HOME="$tmp/home" PATH=/usr/bin:/bin LIGHTBOOTH_NODE="$node_abs" \
  "$dist/bin/lightbooth" --config "$tmp/config.toml" >"$tmp/server.out" 2>"$tmp/server.err" &
server_pid=$!

port=
deadline=$((SECONDS + 10))
while [ -z "$port" ]; do
  port=$(sed -n 's|.*lightbooth listening on http://[^ ]*:\([0-9][0-9]*\)$|\1|p' "$tmp/server.err" | head -n 1)
  [ -n "$port" ] && break
  kill -0 "$server_pid" 2>/dev/null || fail "server exited early: $(cat "$tmp/server.err")"
  [ "$SECONDS" -lt "$deadline" ] || fail "server did not report listening within 10s: $(cat "$tmp/server.err")"
  sleep 0.1
done
base=http://127.0.0.1:$port

status() {
  curl -sS -o "$tmp/body" -w '%{http_code}' --max-time 20 "$@"
}

[ "$(status -H "Tailscale-User-Login: $login" "$base/api/fleet")" = 200 ] || fail "/api/fleet with login not 200"
node -e 'const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(b.stewards && b.stewards.ok === true ? 0 : 1)' "$tmp/body" \
  || fail "stewards.ok is not true"
[ "$(status "$base/api/fleet")" = 403 ] || fail "/api/fleet without login not 403"
[ "$(status -H "Tailscale-User-Login: $login" "$base/api/clock")" = 200 ] || fail "/api/clock with login not 200"
node -e 'const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(["health", "selfcheck", "pause", "log"].every((p) => b[p] && b[p].ok === true) ? 0 : 1)' "$tmp/body" \
  || fail "a /api/clock part is not ok"
[ "$(status -H "Tailscale-User-Login: $login" "$base/")" = 200 ] || fail "/ not 200"
grep -qi '<!doctype html' "$tmp/body" || fail "/ is not HTML"
asset=$(sed -n 's|.*src="\(/[^"]*\.js\)".*|\1|p' "$tmp/body" | head -n 1)
[ -n "$asset" ] || fail "no script asset referenced by /"
[ "$(status -H "Tailscale-User-Login: $login" "$base$asset")" = 200 ] || fail "asset $asset not 200"

kill -TERM "$server_pid"
code=0
wait "$server_pid" || code=$?
server_pid=
[ "$code" = 0 ] || fail "server exited $code on SIGTERM"
echo "check-dist: ok (lightbooth $version)"
