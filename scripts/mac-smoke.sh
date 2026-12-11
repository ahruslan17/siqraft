#!/usr/bin/env bash
# MAC02 — smoke test for the packaged macOS application.
#
#   scripts/mac-smoke.sh dist/mac-arm64/Siqraft.app fixtures/si/test.siq
#
# Verifies, in this order:
#   1. `codesign --verify --deep --strict` on the whole bundle, and that both the
#      bundle and the bundled OpenCode binary carry an ad-hoc signature;
#   2. the `.siq` document association in `Contents/Info.plist`;
#   3. `Contents/Resources/bin/siqraft --version` reports the package version;
#   4. `Contents/Resources/opencode/opencode --version` reports the pinned version;
#   5. the app renders its UI against the fixture (`--smoke`), leaving the
#      verdict in `SIQRAFT_SMOKE_OUT` (same contract as scripts/win-smoke.ps1).
#
# The run gets its own HOME, TMPDIR and `--user-data-dir`, so a runner's or a
# developer's OpenCode/Electron state cannot influence it.
#
# Usage: scripts/mac-smoke.sh <path/to/Siqraft.app> <file.siq>
# Env:   SMOKE_TIMEOUT_SECONDS (default 120)
set -euo pipefail

HERE=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
REPO_ROOT=$(CDPATH='' cd -- "$HERE/.." && pwd -P)
NODE=${NODE:-node}
TIMEOUT_SECONDS=${SMOKE_TIMEOUT_SECONDS:-120}

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <path/to/Siqraft.app> <file.siq>" >&2
  exit 2
fi

if ! command -v codesign >/dev/null 2>&1; then
  echo "mac-smoke: codesign is required (run this on macOS)" >&2
  exit 1
fi

app=$(CDPATH='' cd -- "$1" && pwd -P)
siq_dir=$(CDPATH='' cd -- "$(dirname -- "$2")" && pwd -P)
siq="$siq_dir/$(basename -- "$2")"
binary="$app/Contents/MacOS/Siqraft"
cli="$app/Contents/Resources/bin/siqraft"
opencode="$app/Contents/Resources/opencode/opencode"
info_plist="$app/Contents/Info.plist"

for entry in "$binary" "$cli" "$opencode" "$info_plist" "$siq"; do
  if [ ! -e "$entry" ]; then
    echo "mac-smoke: FAIL: missing $entry" >&2
    exit 1
  fi
done

app_version=$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' "$REPO_ROOT/package.json" | head -n 1)
if [ -z "$app_version" ]; then
  echo "mac-smoke: cannot read the version from $REPO_ROOT/package.json" >&2
  exit 1
fi
opencode_version=$("$NODE" -e \
  'const fs = require("node:fs"); process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1], "utf8")).version)' \
  "$REPO_ROOT/apps/desktop/opencode.lock.json")
if [ -z "$opencode_version" ]; then
  echo "mac-smoke: cannot read the pinned OpenCode version" >&2
  exit 1
fi

# Keep the temp root short: the app's data dir is
# `$HOME/Library/Application Support/siqraft`, and macOS allows unix socket
# paths of only ~104 bytes. The runner's TMPDIR (`/var/folders/<id>/T`) is long
# enough that the bridge socket path overflows and `bridge.start()` fails.
tmp=$(mktemp -d /private/tmp/macsmoke.XXXXXX)
pid=""
cleanup() {
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/home" "$tmp/scratch" "$tmp/user-data"

echo "mac-smoke: app: $app"
echo "mac-smoke: fixture: $siq"
echo "mac-smoke: expected app version: $app_version"
echo "mac-smoke: expected opencode version: $opencode_version"

step() {
  printf '\n== %s ==\n' "$*"
}

step "codesign verify (--deep --strict)"
codesign --verify --deep --strict --verbose=2 "$app"
echo "PASS codesign verify"

step "ad-hoc signature details"
# `codesign -dv` writes to stderr even on success.
bundle_details=$(codesign -dv --verbose=4 "$app" 2>&1)
printf '%s\n' "$bundle_details"
if ! printf '%s\n' "$bundle_details" | grep -q '^Signature=adhoc$'; then
  echo "mac-smoke: FAIL: the bundle is not ad-hoc signed" >&2
  exit 1
fi
echo "PASS bundle signature: adhoc"

opencode_details=$(codesign -dv --verbose=4 "$opencode" 2>&1)
printf '%s\n' "$opencode_details"
if ! printf '%s\n' "$opencode_details" | grep -q '^Signature=adhoc$'; then
  echo "mac-smoke: FAIL: the bundled OpenCode binary is not ad-hoc signed" >&2
  exit 1
fi
echo "PASS opencode signature: adhoc"

step "document association (.siq in CFBundleDocumentTypes)"
if ! plutil -extract CFBundleDocumentTypes xml1 -o - "$info_plist" | grep -q '<string>siq</string>'; then
  echo "mac-smoke: FAIL: .siq is not registered in Info.plist" >&2
  exit 1
fi
echo "PASS document association: siq"

step "CLI wrapper (Resources/bin/siqraft --version)"
cli_status=0
cli_output=$(env -i HOME="$tmp/home" TMPDIR="$tmp/scratch" PATH=/usr/bin:/bin \
  "$cli" --version 2>&1) || cli_status=$?
printf '%s\n' "$cli_output"
if [ "$cli_status" -ne 0 ]; then
  echo "mac-smoke: FAIL: siqraft --version exited with $cli_status" >&2
  exit 1
fi
if [ "$cli_output" != "$app_version" ]; then
  echo "mac-smoke: FAIL: expected '$app_version', got '$cli_output'" >&2
  exit 1
fi
echo "PASS CLI wrapper: $cli_output"

step "bundled OpenCode (Resources/opencode/opencode --version)"
oc_status=0
oc_output=$(env -i HOME="$tmp/home" TMPDIR="$tmp/scratch" PATH=/usr/bin:/bin \
  "$opencode" --version 2>&1) || oc_status=$?
printf '%s\n' "$oc_output"
if [ "$oc_status" -ne 0 ]; then
  echo "mac-smoke: FAIL: opencode --version exited with $oc_status" >&2
  exit 1
fi
oc_version=${oc_output#opencode }
oc_version=${oc_version#v}
if [ "$oc_version" != "$opencode_version" ]; then
  echo "mac-smoke: FAIL: expected '$opencode_version', got '$oc_output'" >&2
  exit 1
fi
echo "PASS opencode: $oc_output"

step "packaged smoke run (--smoke)"
out="$tmp/verdict.txt"
log="$tmp/app.log"
# HOME stays the real one: `safeStorage` on macOS talks to the login keychain,
# and pointing HOME at an empty tree makes the app block during startup (seen
# on the GitHub runners). The app data directory is then the runner/user one;
# on CI that is a fresh VM, and `--user-data-dir` still isolates the Chromium
# profile. TMPDIR points into the short temp root; `--disable-gpu` avoids the
# GPU process failing on the headless Intel runner.
SIQRAFT_SMOKE_OUT="$out" TMPDIR="$tmp/scratch" \
  "$binary" --user-data-dir="$tmp/user-data" --disable-gpu --smoke "$siq" >"$log" 2>&1 &
pid=$!

deadline=$(($(date +%s) + TIMEOUT_SECONDS))
ok=0
for ((;;)); do
  if [ -f "$out" ]; then
    if grep -qE '^SMOKE OK http://127\.0\.0\.1:[0-9]+' "$out"; then
      ok=1
      break
    fi
    if grep -q 'SMOKE FAIL' "$out"; then
      break
    fi
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    break
  fi
  sleep 1
done

# Print what the app has logged so far: this is the only diagnostic when the
# smoke run never reaches a verdict.
echo "mac-smoke: app log (before stop):"
cat "$log" || true

# A wedged main process leaves no log lines at all; a short `sample` shows where
# it is stuck. Diagnostic only: a runner without permission to sample must not
# change the verdict.
if [ "$ok" -eq 0 ] && command -v sample >/dev/null 2>&1; then
  echo "mac-smoke: process sample (diagnostic):"
  sample "$pid" 1 -file "$tmp/sample.txt" >/dev/null 2>&1 || true
  if [ -f "$tmp/sample.txt" ]; then
    sed -n '1,80p' "$tmp/sample.txt"
  fi
fi

# The app is a GUI process that exits after the verdict; give it a moment, then
# stop it. SIGKILL is deliberate: a wedged Electron main process can ignore
# SIGTERM, and an unbounded `wait` would then block the CI step forever.
if kill -0 "$pid" 2>/dev/null; then
  for _ in 1 2 3 4 5; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
fi
forced=0
if kill -0 "$pid" 2>/dev/null; then
  forced=1
  kill -KILL "$pid" 2>/dev/null || true
fi
status=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
if kill -0 "$pid" 2>/dev/null; then
  echo "mac-smoke: FAIL: cannot stop app process $pid" >&2
  pid=""
  exit 1
fi
wait "$pid" 2>/dev/null || status=$?
pid=""

if [ -f "$out" ]; then
  echo "mac-smoke: verdict file:"
  cat "$out"
fi

if [ "$ok" -eq 0 ] && grep -qE '^SMOKE OK http://127\.0\.0\.1:[0-9]+' "$log"; then
  ok=1
fi

if [ "$ok" -eq 1 ] && { [ "$forced" -eq 1 ] || [ "$status" -eq 0 ]; }; then
  echo "PASS smoke run"
  echo "mac-smoke: OK"
  exit 0
fi

if [ "$ok" -eq 1 ]; then
  echo "mac-smoke: FAIL: SMOKE OK but the app exited with $status" >&2
elif [ "$forced" -eq 1 ]; then
  echo "mac-smoke: FAIL: no SMOKE OK within $TIMEOUT_SECONDS s; the app was killed" >&2
else
  echo "mac-smoke: FAIL: the app exited with $status before writing a verdict" >&2
fi
exit 1
