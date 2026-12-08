#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOTNET="${DOTNET:-dotnet}"
SI_REPO="${SI_REPO:-$HOME/.cache/siqraft/SI-r2}"
SI_SHA="${SI_SHA:-5bf9de66301c08d9a8bb35726d741bf15f2b4cbc}"
TEST_SIQ="${ORACLE_SMOKE_FILE:-$SI_REPO/test/Common/SIPackages.Tests/SIGameTestNew.siq}"

if [[ ! -f "$SI_REPO/src/Common/SIPackages/SIPackages.csproj" ]]; then
  echo "oracle-smoke: SI clone not found at $SI_REPO" >&2
  echo "oracle-smoke: expected a clone at SHA $SI_SHA (see tools/oracle/README.md)" >&2
  exit 1
fi

if [[ ! -f "$TEST_SIQ" ]]; then
  echo "oracle-smoke: fixture not found: $TEST_SIQ" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

oracle() {
  "$DOTNET" run --project "$ROOT/tools/oracle" -c Release --no-build -- "$@"
}

oracle dump "$TEST_SIQ" > "$work/original.json"
oracle check "$TEST_SIQ"
oracle reemit "$TEST_SIQ" "$work/reemitted.siq"
oracle dump "$work/reemitted.siq" > "$work/reemitted.json"

if ! cmp -s "$work/original.json" "$work/reemitted.json"; then
  echo "oracle-smoke: dump after reemit differs from the original dump" >&2
  diff -u "$work/original.json" "$work/reemitted.json" >&2 || true
  exit 1
fi

echo "oracle-smoke: OK ($TEST_SIQ)"
