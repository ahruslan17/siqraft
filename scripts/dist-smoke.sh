#!/usr/bin/env bash
# P04 — install the Linux packages in clean Ubuntu containers and run the
# packaged app with `--smoke` under Xvfb (`.deb` and AppImage).
#
#   make dist-smoke
#   CONTAINER_RUNTIME=podman UBUNTU_IMAGES="22.04" scripts/dist-smoke.sh
#
# Artifacts (container logs, timings, summary) go to
# `${ARTIFACTS_DIR:-$HOME/personal/siqraft/Artifacts/P04}`.
set -euo pipefail

HERE=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
REPO_ROOT=$(CDPATH='' cd -- "$HERE/.." && pwd -P)
DIST_DIR=${DIST_DIR:-"$REPO_ROOT/dist"}
ARTIFACTS_DIR=${ARTIFACTS_DIR:-"$HOME/personal/siqraft/Artifacts/P04"}
UBUNTU_IMAGES=${UBUNTU_IMAGES:-"22.04 24.04"}
FIXTURE="$REPO_ROOT/fixtures/si/test.siq"
SMOKE_TIMEOUT_SECONDS=${SMOKE_TIMEOUT_SECONDS:-60}
APP_VERSION=$(sed -n 's/^  "version": "\([^"]*\)".*/\1/p' "$REPO_ROOT/package.json" | head -n 1)
if [ -z "$APP_VERSION" ]; then
  echo "dist-smoke: cannot read the version from package.json" >&2
  exit 1
fi
# Chromium's sandbox needs unprivileged user namespaces; Docker's default
# seccomp profile blocks them even when the host kernel allows userns.
CONTAINER_SECURITY_OPT=${CONTAINER_SECURITY_OPT:-"seccomp=unconfined"}

runtime=${CONTAINER_RUNTIME:-}
if [ -z "$runtime" ]; then
  if command -v docker >/dev/null 2>&1; then
    runtime=docker
  elif command -v podman >/dev/null 2>&1; then
    runtime=podman
  else
    echo "dist-smoke: docker or podman is required" >&2
    exit 1
  fi
fi
if ! command -v "$runtime" >/dev/null 2>&1; then
  echo "dist-smoke: $runtime is not installed" >&2
  exit 1
fi
if [ ! -f "$FIXTURE" ]; then
  echo "dist-smoke: missing fixture $FIXTURE" >&2
  exit 1
fi
if [ ! -d "$DIST_DIR" ]; then
  echo "dist-smoke: missing $DIST_DIR; run 'make dist-linux' first" >&2
  exit 1
fi

deb=$(find "$DIST_DIR" -maxdepth 1 -name 'siqraft_*_amd64.deb' -type f | sort | head -n 1)
appimage=$(find "$DIST_DIR" -maxdepth 1 -name 'Siqraft-*.AppImage' -type f | sort | head -n 1)
if [ -z "$deb" ] || [ -z "$appimage" ]; then
  echo "dist-smoke: dist/ must contain siqraft_*_amd64.deb and Siqraft-*.AppImage" >&2
  exit 1
fi
if [ ! -x "$appimage" ]; then
  echo "dist-smoke: $appimage is not executable" >&2
  exit 1
fi

mkdir -p "$ARTIFACTS_DIR"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/container.sh" <<'CONTAINER'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

step() {
  printf '\n== %s ==\n' "$*"
}

step "apt-get update"
apt-get update -qq

step "install xvfb and $DEB_NAME"
# Only the package: Electron runtime dependencies must come from deb.depends.
apt-get install -y --no-install-recommends xvfb xauth "/repo/dist/$DEB_NAME"

useradd --create-home --shell /bin/bash smoke
mkdir -p /work/fixtures/si
cp /repo/fixtures/si/test.siq /work/fixtures/si/test.siq
chown -R smoke:smoke /work
cd /work

appimage="/repo/dist/$APPIMAGE_NAME"
if [ "$UBUNTU_VERSION" = "24.04" ] && ! runuser -u smoke -- unshare --user true >/dev/null 2>&1; then
  # README, "AppImage": without unprivileged user namespaces the Chromium
  # sandbox needs the AppArmor profile. The container usually cannot load it;
  # AppRun then falls back to `--no-sandbox` exactly as documented.
  step "AppArmor profile (README)"
  mkdir -p /home/smoke/Applications
  cp "/repo/dist/$APPIMAGE_NAME" "/home/smoke/Applications/$APPIMAGE_NAME"
  chown smoke:smoke "/home/smoke/Applications/$APPIMAGE_NAME"
  chmod +x "/home/smoke/Applications/$APPIMAGE_NAME"
  if apt-get install -y --no-install-recommends apparmor >/dev/null 2>&1 &&
    install -Dm644 /repo/apps/desktop/build/linux/siqraft.apparmor /etc/apparmor.d/siqraft &&
    apparmor_parser -r /etc/apparmor.d/siqraft; then
    echo "AppArmor profile loaded for /home/smoke/Applications/$APPIMAGE_NAME"
    appimage="/home/smoke/Applications/$APPIMAGE_NAME"
  else
    echo "NOTE: cannot load the AppArmor profile inside this container;"
    echo "      AppRun enables --no-sandbox only when user namespaces are unavailable."
  fi
else
  step "sandbox: unprivileged user namespaces available"
fi

run_smoke() {
  local label=$1
  shift
  local output status=0
  output=$(runuser -u smoke -- env HOME=/home/smoke timeout "$SMOKE_TIMEOUT" \
    xvfb-run -a "$@" 2>&1) || status=$?
  printf '%s\n' "$output"
  if [ "$status" -ne 0 ]; then
    echo "FAIL $label: exit $status" >&2
    return 1
  fi
  if ! printf '%s\n' "$output" | grep -q '^SMOKE OK http://127\.0\.0\.1:[0-9]'; then
    echo "FAIL $label: no 'SMOKE OK <url>' line" >&2
    return 1
  fi
  echo "PASS $label"
}

step "CLI ($IMAGE_LABEL)"
cli_status=0
cli_output=$(runuser -u smoke -- env HOME=/home/smoke timeout 30 \
  /usr/bin/siqraft --version 2>&1) || cli_status=$?
printf '%s\n' "$cli_output"
if [ "$cli_status" -ne 0 ]; then
  echo "FAIL CLI $IMAGE_LABEL: exit $cli_status" >&2
  exit 1
fi
if [ "$cli_output" != "$APP_VERSION" ]; then
  echo "FAIL CLI $IMAGE_LABEL: expected '$APP_VERSION', got '$cli_output'" >&2
  exit 1
fi
echo "PASS CLI $IMAGE_LABEL: $cli_output"

step "deb smoke ($IMAGE_LABEL)"
run_smoke "deb $IMAGE_LABEL" /usr/bin/siqraft-desktop --smoke fixtures/si/test.siq

step "AppImage smoke ($IMAGE_LABEL)"
run_smoke "AppImage $IMAGE_LABEL" "$appimage" --appimage-extract-and-run --smoke fixtures/si/test.siq

step "done ($IMAGE_LABEL)"
CONTAINER
cp "$tmp/container.sh" "$ARTIFACTS_DIR/container-script.sh"

summary="$ARTIFACTS_DIR/summary.log"
: > "$summary"
timings="$ARTIFACTS_DIR/timings.txt"
: > "$timings"
{
  echo "P04 dist-smoke"
  echo "date: $(date -Is)"
  echo "host: $(uname -srm)"
  echo "runtime: $("$runtime" --version 2>/dev/null | head -n 1)"
  echo "images: $UBUNTU_IMAGES"
  echo "deb: $(basename "$deb")"
  echo "appimage: $(basename "$appimage")"
  echo "fixture: ${FIXTURE#"$REPO_ROOT"/}"
  echo "smoke timeout: ${SMOKE_TIMEOUT_SECONDS}s"
} | tee -a "$summary"

failed=0
for version in $UBUNTU_IMAGES; do
  image="ubuntu:$version"
  log="$ARTIFACTS_DIR/ubuntu-$version.log"
  echo "dist-smoke: $image" | tee -a "$summary"
  started=$(date +%s)

  set +e
  "$runtime" run --rm -i \
    --security-opt "$CONTAINER_SECURITY_OPT" \
    -v "$REPO_ROOT:/repo:ro" \
    -e "DEB_NAME=$(basename "$deb")" \
    -e "APPIMAGE_NAME=$(basename "$appimage")" \
    -e "IMAGE_LABEL=$image" \
    -e "UBUNTU_VERSION=$version" \
    -e "APP_VERSION=$APP_VERSION" \
    -e "SMOKE_TIMEOUT=$SMOKE_TIMEOUT_SECONDS" \
    "$image" bash -s < "$tmp/container.sh" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  set -e

  elapsed=$(( $(date +%s) - started ))
  printf '%s\t%d s\texit %d\n' "$image" "$elapsed" "$status" | tee -a "$timings"

  if [ "$status" -eq 0 ]; then
    echo "PASS $image ($elapsed s)" | tee -a "$summary"
  else
    echo "FAIL $image (exit $status, $elapsed s) — see $(basename "$log")" | tee -a "$summary"
    failed=1
  fi
done

if [ "$failed" -ne 0 ]; then
  echo "dist-smoke: FAILED (logs: $ARTIFACTS_DIR)" >&2
  exit 1
fi
echo "dist-smoke: OK (logs: $ARTIFACTS_DIR)"
