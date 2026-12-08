#!/usr/bin/env bash
# Fixture sources and oracle checks for docs/tickets/T03.md.
#
# Layout of fixture roots (manifest `path` is relative to the root selected by
# the entry's `origin`):
#   repo     -> repository root
#   external -> $FIXTURES_EXTERNAL, mirrors paths relative to the SI clone
#   built    -> $FIXTURES_BUILT, flat file names
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SI_REPO="${SI_REPO:-$HOME/.cache/siqraft/SI-r2}"
SI_SHA="${SI_SHA:-5bf9de66301c08d9a8bb35726d741bf15f2b4cbc}"
SI_URL="${SI_URL:-https://github.com/VladimirKhil/SI.git}"
CACHE_DIR="${FIXTURES_CACHE:-$HOME/.cache/siqraft}"
EXTERNAL_DIR="${FIXTURES_EXTERNAL:-$CACHE_DIR/fixtures-external}"
BUILT_DIR="${FIXTURES_BUILT:-$CACHE_DIR/fixtures-built}"
DOTNET="${DOTNET:-$(command -v dotnet || true)}"
if [[ -z "$DOTNET" && -x "$HOME/.dotnet/dotnet" ]]; then
  DOTNET="$HOME/.dotnet/dotnet"
fi
ORACLE_DLL="${ORACLE_DLL:-}"
ARTIFACTS_DIR="${ARTIFACTS_DIR:-$HOME/personal/siqraft/Artifacts/T03}"

EXTERNAL_PATTERNS=(
  "test/Common/SIPackages.Tests/SIGameTest*.siq"
  "test/SIGame/SIGame.Tests/*.siq"
  "test/SImulator/SImulator.ViewModel.Tests/Resources/1.siq"
  "src/SIGame/SIGame/Data/*.siq"
)

die() {
  echo "fixtures: $*" >&2
  exit 1
}

ensure_si_repo() {
  if [[ -d "$SI_REPO/.git" ]]; then
    local actual
    actual="$(git -C "$SI_REPO" rev-parse HEAD)"
    if [[ "$actual" != "$SI_SHA" ]]; then
      die "SI clone at $SI_REPO is at $actual, expected $SI_SHA (see docs/format/container.md §10 item 11)"
    fi
    return
  fi

  if [[ -e "$SI_REPO" ]]; then
    die "$SI_REPO exists but is not a git clone"
  fi

  echo "fixtures: cloning SI at $SI_SHA into $SI_REPO"
  mkdir -p "$(dirname "$SI_REPO")"
  git clone --filter=blob:none --no-checkout "$SI_URL" "$SI_REPO"
  git -C "$SI_REPO" fetch --depth 1 origin "$SI_SHA"
  git -C "$SI_REPO" checkout --detach FETCH_HEAD
}

copy_external() {
  ensure_si_repo

  local pattern relative source copied=0
  for pattern in "${EXTERNAL_PATTERNS[@]}"; do
    while IFS= read -r relative; do
      source="$SI_REPO/$relative"
      mkdir -p "$EXTERNAL_DIR/$(dirname "$relative")"
      cp "$source" "$EXTERNAL_DIR/$relative"
      copied=$((copied + 1))
    done < <(cd "$SI_REPO" && compgen -G "$pattern" || true)
  done

  if [[ "$copied" -eq 0 ]]; then
    die "no external packages matched in $SI_REPO"
  fi
  echo "fixtures: copied $copied external packages to $EXTERNAL_DIR"
}

build_xml() {
  local xml found=0
  mkdir -p "$BUILT_DIR"
  for xml in "$ROOT"/fixtures/si/*.xml; do
    [[ -e "$xml" ]] || die "no XML fixtures in $ROOT/fixtures/si"
    python3 -I - "$xml" "$BUILT_DIR/$(basename "${xml%.xml}").siq" <<'PY'
import sys
import zipfile

source, target = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
    archive.write(source, "content.xml")
PY
    found=$((found + 1))
  done
  echo "fixtures: built $found packages from fixtures/si/*.xml in $BUILT_DIR"
}

resolve_oracle() {
  if [[ -z "$ORACLE_DLL" ]]; then
    ORACLE_DLL="$(find "$ROOT/tools/oracle/bin/Release" -name oracle.dll -print -quit 2>/dev/null || true)"
  fi
  [[ -n "$ORACLE_DLL" && -f "$ORACLE_DLL" ]] ||
    die "oracle is not built (run 'make oracle')"
  [[ -n "$DOTNET" ]] || die "dotnet not found (see tools/oracle/README.md)"
  export DOTNET ORACLE_DLL
}

check_manifest() {
  resolve_oracle
  mkdir -p "$ARTIFACTS_DIR"
  python3 -I - "$ROOT" "$EXTERNAL_DIR" "$BUILT_DIR" "$ARTIFACTS_DIR" <<'PY'
import datetime
import json
import os
import subprocess
import sys
import tempfile
import zipfile

root, external_dir, built_dir, artifacts_dir = sys.argv[1:5]
dotnet = os.environ["DOTNET"]
oracle_dll = os.environ["ORACLE_DLL"]
manifest_path = os.path.join(root, "fixtures", "manifest.json")

ALLOWED_FEATURES = {
    "v3", "v4", "v5", "media", "escapedNames", "cyrillicNames", "allTypes",
    "script", "global", "placement", "final", "quality", "oldOpc",
}
ORIGIN_ROOTS = {"repo": root, "external": external_dir, "built": built_dir}

with open(manifest_path, encoding="utf-8") as source:
    manifest = json.load(source)

failures = []
results = []


def package_path(base, entry):
    return os.path.join(base, entry["path"])


def checkable_path(path):
    if not path.lower().endswith(".xml"):
        return path, None
    handle, temp_path = tempfile.mkstemp(suffix=".siq")
    os.close(handle)
    with zipfile.ZipFile(temp_path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(path, "content.xml")
    return temp_path, temp_path


def run_check(path):
    process = subprocess.run(
        [dotnet, oracle_dll, "check", path],
        capture_output=True,
        text=True,
    )
    try:
        payload = json.loads(process.stdout)
    except json.JSONDecodeError:
        return process.returncode, None, process.stderr
    return process.returncode, payload, process.stderr


for entry in manifest:
    origin = entry.get("origin")
    base = ORIGIN_ROOTS.get(origin)
    path = package_path(base, entry) if base is not None else None
    problems = []
    unknown = sorted(set(entry.get("features", [])) - ALLOWED_FEATURES)
    if unknown:
        problems.append(f"unknown features: {', '.join(unknown)}")
    if base is None:
        problems.append(f"unknown origin: {origin!r}")

    result = {
        "path": entry.get("path"),
        "origin": entry.get("origin"),
        "version": entry.get("version"),
        "resolved": path,
        "expected": entry.get("expect", {}).get("oracleCheck"),
        "actual": None,
        "status": "fail",
    }

    if path is None or not os.path.isfile(path):
        problems.append("file not found")
    else:
        check_path, cleanup = checkable_path(path)
        try:
            code, payload, stderr = run_check(check_path)
        finally:
            if cleanup:
                os.unlink(cleanup)
        result["exitCode"] = code
        if payload is None:
            problems.append("oracle did not return JSON")
            result["stdout"] = None
            result["stderr"] = stderr
        else:
            actual = "ok" if payload.get("ok") else "fail"
            result["actual"] = actual
            result["errors"] = payload.get("errors", [])
            if actual != result["expected"]:
                problems.append(
                    f"oracleCheck expected {result['expected']!r}, got {actual!r}"
                )
            if code not in (0, 1):
                problems.append(f"oracle exited with {code}")

    if problems:
        result["problems"] = problems
        failures.append(result)
    else:
        result["status"] = "pass"
    results.append(result)

summary = {
    "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(
        timespec="seconds"
    ),
    "manifest": os.path.relpath(manifest_path, root),
    "total": len(results),
    "passed": len(results) - len(failures),
    "failed": len(failures),
    "results": results,
}

json_path = os.path.join(artifacts_dir, "fixtures-check.json")
with open(json_path, "w", encoding="utf-8") as target:
    json.dump(summary, target, ensure_ascii=False, indent=2)
    target.write("\n")

lines = [
    f"fixtures-check: {summary['passed']}/{summary['total']} passed "
    f"({summary['generatedAt']})",
]
for result in results:
    marker = "ok  " if result["status"] == "pass" else "FAIL"
    lines.append(
        f"{marker} {result['origin']:<8} {result['path']} "
        f"(oracleCheck={result['actual']})"
    )
    for problem in result.get("problems", []):
        lines.append(f"     {problem}")
text_path = os.path.join(artifacts_dir, "fixtures-check.txt")
with open(text_path, "w", encoding="utf-8") as target:
    target.write("\n".join(lines) + "\n")

print("\n".join(lines))
print(f"fixtures-check: report written to {artifacts_dir}")

sys.exit(1 if failures else 0)
PY
}

command="${1:-}"
case "$command" in
  external) copy_external ;;
  build-xml) build_xml ;;
  check) check_manifest ;;
  *)
    cat >&2 <<EOF
usage: scripts/fixtures.sh <command>

commands:
  external    copy the large SI packages to $EXTERNAL_DIR
  build-xml   wrap fixtures/si/*.xml into .siq archives in $BUILT_DIR
  check       run oracle check for every manifest entry and write a report

environment:
  SI_REPO     SI clone (default: \$HOME/.cache/siqraft/SI-r2)
  SI_SHA      pinned SI commit (default: $SI_SHA)
  FIXTURES_CACHE / FIXTURES_EXTERNAL / FIXTURES_BUILT  cache locations
  DOTNET      dotnet executable
  ORACLE_DLL  built oracle.dll (default: searched under tools/oracle/bin/Release)
  ARTIFACTS_DIR  report directory (default: $HOME/personal/siqraft/Artifacts/T03)
EOF
    exit 2
    ;;
esac
