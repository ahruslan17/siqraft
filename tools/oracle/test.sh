#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [[ -z "${DOTNET:-}" ]]; then
  if [[ -x "$HOME/.dotnet/dotnet" ]]; then
    DOTNET="$HOME/.dotnet/dotnet"
  else
    DOTNET="dotnet"
  fi
fi
SI_REPO="${SI_REPO:-$HOME/.cache/siqraft/SI-r2}"

if [[ ! -f "$SI_REPO/src/Common/SIEngine/SIEngine.csproj" ]]; then
  echo "oracle-test: SI clone not found at $SI_REPO" >&2
  echo "oracle-test: see tools/oracle/README.md" >&2
  exit 1
fi

exec "$DOTNET" test "$ROOT/tools/oracle/Oracle.Tests/Oracle.Tests.csproj" \
  -c Release -p:SiRepoPath="$SI_REPO"
