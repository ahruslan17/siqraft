#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOTNET="${DOTNET:-dotnet}"
SI_REPO="${SI_REPO:-$HOME/.cache/siqraft/SI-r2}"
SI_SHA="${SI_SHA:-5bf9de66301c08d9a8bb35726d741bf15f2b4cbc}"
ARTIFACTS_DIR="${ARTIFACTS_DIR:-$HOME/personal/siqraft/Artifacts/T02b}"
FIXTURES="$SI_REPO/test/Common/SIPackages.Tests"

if [[ ! -f "$SI_REPO/src/Common/SIEngine/SIEngine.csproj" ]]; then
  echo "oracle-play-smoke: SI clone not found at $SI_REPO" >&2
  echo "oracle-play-smoke: expected a clone at SHA $SI_SHA (see tools/oracle/README.md)" >&2
  exit 1
fi

if [[ ! -d "$FIXTURES" ]]; then
  echo "oracle-play-smoke: fixtures not found: $FIXTURES" >&2
  exit 1
fi

mkdir -p "$ARTIFACTS_DIR"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

oracle() {
  "$DOTNET" run --project "$ROOT/tools/oracle" -c Release --no-build -- "$@"
}

# Runs play and keeps its JSON even when the command exits non-zero.
play() {
  local file="$1"
  local output="$2"

  if oracle play "$file" > "$output"; then
    return 0
  fi

  return 1
}

check_report() {
  python3 - "$@" <<'PY'
import json
import sys

path, mode = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as stream:
    report = json.load(stream)

problems = []
results = report.get("results", [])

if len(results) != 2 or [item.get("rules") for item in results] != ["simple", "classic"]:
    problems.append("expected simple and classic results")

if mode == "ok":
    if report.get("ok") is not True:
        problems.append("expected ok=true")
    for item in results:
        if item.get("unsupported") or item.get("missingMedia") or item.get("errors") or item.get("stepLimitHit"):
            problems.append(f"{item.get('rules')}: expected no problems")
elif mode == "unsupported":
    # Both SI fixtures contain a deliberately custom question type without a script.
    if report.get("ok") is not False:
        problems.append("expected ok=false")
    for item in results:
        if item.get("unsupported") != ["rounds[0].themes[0].questions[9]"]:
            problems.append(f"{item.get('rules')}: unexpected unsupported: {item.get('unsupported')}")
        if item.get("missingMedia") or item.get("errors") or item.get("stepLimitHit"):
            problems.append(f"{item.get('rules')}: unexpected missingMedia/errors/stepLimitHit")
        if item.get("finalPlayed") is not True:
            problems.append(f"{item.get('rules')}: final was not played")
elif mode == "missing-media":
    if report.get("ok") is not False:
        problems.append("expected ok=false")
    for item in results:
        if not item.get("missingMedia"):
            problems.append(f"{item.get('rules')}: expected missingMedia")
        if item.get("errors"):
            problems.append(f"{item.get('rules')}: unexpected errors")
else:
    problems.append(f"unknown mode {mode}")

if problems:
    print(f"FAIL {path}", file=sys.stderr)
    for problem in problems:
        print(f"  {problem}", file=sys.stderr)
    sys.exit(1)

print(f"OK   {path}")
PY
}

# Clean package from the SI clone: no unsupported questions, no missing media.
if ! play "$FIXTURES/test.siq" "$ARTIFACTS_DIR/test.play.json"; then
  echo "oracle-play-smoke: test.siq unexpectedly failed" >&2
fi
check_report "$ARTIFACTS_DIR/test.play.json" ok

# SIGameTest packages: both contain the same custom question type without a script.
for name in SIGameTestNew SIGameTest; do
  play "$FIXTURES/$name.siq" "$ARTIFACTS_DIR/$name.play.json" || true
  check_report "$ARTIFACTS_DIR/$name.play.json" unsupported
done

# Corrupted copy: remove one media file referenced from a question.
python3 - "$FIXTURES/SIGameTest.siq" "$work/corrupt.siq" <<'PY'
import re
import sys
import zipfile

source, target = sys.argv[1], sys.argv[2]

with zipfile.ZipFile(source) as archive:
    names = archive.namelist()
    content = archive.read("content.xml").decode("utf-8-sig", "replace")

    package_tag = re.search(r"<package\b[^>]*>", content)
    logo_match = re.search(r'\blogo="@?([^"]+)"', package_tag.group(0)) if package_tag else None
    logo = logo_match.group(1) if logo_match else ""

    media_dirs = ("Images/", "Audio/", "Video/", "Html/")
    candidates = []

    for name in names:
        if not name.startswith(media_dirs) or name.endswith("/"):
            continue

        base = name.rsplit("/", 1)[-1]

        if base == logo or base not in content:
            continue

        candidates.append(name)

    if not candidates:
        raise SystemExit("no question media found to remove")

    victim = candidates[0]

    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as output:
        for info in archive.infolist():
            if info.filename == victim:
                continue

            output.writestr(info, archive.read(info.filename))

    print(f"removed {victim}")
PY

play "$work/corrupt.siq" "$ARTIFACTS_DIR/corrupt.play.json" || true
check_report "$ARTIFACTS_DIR/corrupt.play.json" missing-media

echo "oracle-play-smoke: OK ($ARTIFACTS_DIR)"
