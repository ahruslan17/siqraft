#!/bin/sh
# Records a demo scenario: N raw takes of the packaged app with a live DeepSeek
# agent, then the montage, the GIF and the acceptance artifacts.
#
# Usage: record.sh [scenario]        (default: readme)
#
# A scenario is `tools/demo/scenarios/<name>.mjs`; it declares the seed package,
# the prompt, the "agent finished" check, the final frame, the GIF path and the
# artifacts directory. See `tools/demo/README.md`.
#
# Requirements (host):
#   - packaged build in $SIQRAFT_REPO/dist/linux-unpacked (or an AppImage
#     extracted there), node 22+, ffmpeg, xdotool, Xvfb;
#   - SIQRAFT_DEMO_KEY_FILE points at a file holding the DeepSeek API key;
#   - SIQRAFT_DEMO_ARTIFACTS overrides the scenario artifacts directory.
#
# The key is read into the driver process only, passed to the app through its
# settings RPC, and never written to a file or shown on screen.
set -eu

scenario=${1:-readme}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
scenario_file=$here/scenarios/$scenario.mjs
[ -f "$scenario_file" ] || {
  echo "unknown scenario: $scenario (no $scenario_file)" >&2
  exit 1
}

field() {
  node "$here/scenario-info.mjs" "$scenario" "$1"
}

repo=${SIQRAFT_REPO:-/home/ruslan/personal/siqraft}
work=${SIQRAFT_DEMO_WORK:-/tmp/siqraft-demo/$scenario}
display=${SIQRAFT_DEMO_DISPLAY:-:99}
model=${SIQRAFT_DEMO_MODEL:-deepseek-v4-pro}
takes=${SIQRAFT_DEMO_TAKES:-3}
seed_json=$(field seed)
package_name=$(field packageName)
artifacts=${SIQRAFT_DEMO_ARTIFACTS:-$(field artifacts)}
gif=${SIQRAFT_DEMO_GIF:-$(field gif)}
speed=${SIQRAFT_DEMO_SPEED:-$(field speed)}
fps=${SIQRAFT_DEMO_FPS:-$(field fps)}
max_gif_bytes=$(field maxGifBytes)
max_gif_seconds=$(field maxGifSeconds)
video_name=$(field videoName)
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

# xdotool `type` temporarily rebinds a spare keycode for every character that
# the active layout does not have. Under Xvfb that race occasionally types a
# wrong letter in Cyrillic text. The demos are Russian, so loading the Russian
# layout gives each character a real key and the prompt matches the scenario.
if command -v setxkbmap >/dev/null 2>&1; then
  setxkbmap -display "$display" ru
fi

# Seed package built from scratch by the packaged CLI.
seed=$work/quiz-prague.siq
"$cli" new "$seed" --name "$package_name" --overwrite >/dev/null
"$cli" apply "$seed_json" --file "$seed" >/dev/null
"$cli" validate --file "$seed"

n=1
while [ "$n" -le "$takes" ]; do
  echo "== take $n/$takes ($scenario)"
  DISPLAY=$display node "$here/driver.mjs" \
    --repo "$repo" --scenario "$scenario_file" --out "$work/take-$n" --take "$n" \
    --pack "$seed" --model "$model"
  cp "$work/take-$n/raw-take-$n.mp4" "$artifacts/raw-take-$n.mp4"
  "$cli" validate --file "$work/take-$n/saved-package.siq"
  n=$((n + 1))
done

if [ "${SIQRAFT_DEMO_EDIT:-1}" = 0 ]; then
  echo "done: raw takes in $artifacts (montage skipped)"
  exit 0
fi

# Pick the take with SIQRAFT_DEMO_TAKE (default: the last), then montage.
take=${SIQRAFT_DEMO_TAKE:-$takes}
"$here/edit.sh" "$work/take-$take" "$artifacts" "$gif" "$video_name" \
  "$speed" "$fps" "$max_gif_bytes" "$max_gif_seconds"
echo "done: $artifacts/$video_name and $gif"
