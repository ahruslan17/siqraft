#!/bin/sh
# Records the README demo: three raw takes of the packaged app with a live
# DeepSeek agent, then the montage, the GIF and the acceptance artifacts.
#
# Requirements (host):
#   - packaged build in $SIQRAFT_REPO/dist/linux-unpacked (or an AppImage
#     extracted there), node 22+, ffmpeg, xdotool, Xvfb;
#   - SIQRAFT_DEMO_KEY_FILE points at a file holding the DeepSeek API key;
#   - SIQRAFT_DEMO_ARTIFACTS (default: <repo>/Artifacts/DEMO).
#
# The key is read into the driver process only, passed to the app through its
# settings RPC, and never written to a file or shown on screen.
set -eu

repo=${SIQRAFT_REPO:-/home/ruslan/personal/siqraft}
work=${SIQRAFT_DEMO_WORK:-/tmp/siqraft-demo}
display=${SIQRAFT_DEMO_DISPLAY:-:99}
model=${SIQRAFT_DEMO_MODEL:-deepseek-v4-pro}
takes=${SIQRAFT_DEMO_TAKES:-3}
artifacts=${SIQRAFT_DEMO_ARTIFACTS:-$repo/Artifacts/DEMO}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
cli=$repo/dist/linux-unpacked/resources/bin/siqraft

: "${SIQRAFT_DEMO_KEY_FILE:?set SIQRAFT_DEMO_KEY_FILE to the DeepSeek key file}"
[ -x "$cli" ] || { echo "packaged CLI not found: $cli" >&2; exit 1; }

mkdir -p "$work" "$artifacts"
if ! xdpyinfo -display "$display" >/dev/null 2>&1; then
  echo "starting Xvfb on $display"
  setsid Xvfb "$display" -screen 0 1280x800x24 -nolisten tcp -dpi 96 -noreset \
    >"$work/xvfb.log" 2>&1 &
  for _ in $(seq 1 30); do
    xdpyinfo -display "$display" >/dev/null 2>&1 && break
    sleep 0.2
  done
fi
DISPLAY=$display xdpyinfo >/dev/null 2>&1 || { echo "no X display $display" >&2; exit 1; }

# Seed package: one round, one filled theme «Достопримечательности».
seed=$work/quiz-prague.siq
"$cli" new "$seed" --name "Квиз про Прагу" --overwrite >/dev/null
"$cli" apply "$here/seed-prague.json" --file "$seed" >/dev/null
"$cli" validate --file "$seed"

n=1
while [ "$n" -le "$takes" ]; do
  echo "== take $n/$takes"
  DISPLAY=$display node "$here/driver.mjs" \
    --repo "$repo" --out "$work/take-$n" --take "$n" \
    --pack "$seed" --model "$model"
  cp "$work/take-$n/raw-take-$n.mp4" "$artifacts/raw-take-$n.mp4"
  n=$((n + 1))
done

# Pick the take with SIQRAFT_DEMO_TAKE (default: the third), then montage.
take=${SIQRAFT_DEMO_TAKE:-$takes}
"$here/edit.sh" "$work/take-$take" "$artifacts" "$here/../../docs/media/demo.gif"
echo "done: $artifacts/demo.mp4 and docs/media/demo.gif"
