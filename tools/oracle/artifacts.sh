#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOTNET="${DOTNET:-dotnet}"
SI_REPO="${SI_REPO:-$HOME/.cache/siqraft/SI-r2}"
ARTIFACTS_DIR="${ARTIFACTS_DIR:-$HOME/personal/siqraft/Artifacts/T02}"
FIXTURES="$SI_REPO/test/Common/SIPackages.Tests"

if [[ ! -d "$FIXTURES" ]]; then
  echo "oracle-artifacts: fixtures not found: $FIXTURES" >&2
  exit 1
fi

mkdir -p "$ARTIFACTS_DIR"

oracle() {
  "$DOTNET" run --project "$ROOT/tools/oracle" -c Release --no-build -- "$@"
}

oracle dump "$FIXTURES/SIGameTestNew.siq" > "$ARTIFACTS_DIR/SIGameTestNew.dump.json"
oracle dump "$FIXTURES/test.siq" > "$ARTIFACTS_DIR/test.dump.json"
oracle dump "$FIXTURES/SIGameTest.siq" > "$ARTIFACTS_DIR/SIGameTest.dump.json"

echo "oracle-artifacts: dumps written to $ARTIFACTS_DIR"
