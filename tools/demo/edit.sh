#!/bin/sh
# Cuts one raw take into the scenario montage: the model wait is played faster,
# while the start, typing, the moment the result appears and the final editor
# frame stay at normal speed. Writes the mp4, the GIF, a contact sheet, the key
# frames and the evidence files from the take.
#
# Usage: edit.sh <take-dir> <artifacts-dir> <gif-path> <video-name>
#                <speed> <fps> <max-gif-bytes> <max-gif-seconds>
set -eu

take=$1
artifacts=$2
gif=$3
video_name=${4:-demo.mp4}
speed=${5:-3}
fps=${6:-13}
max_bytes=${7:-6000000}
max_seconds=${8:-20}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

mkdir -p "$artifacts" "$(dirname -- "$gif")"

source=$take/raw-take-$(python3 -c "import json;print(json.load(open('$take/take.json'))['take'])").mp4
video=$artifacts/$video_name

# Cut points and the filter graph, with monotonic guards so a late result or a
# short take still produces a valid montage. Normal speed: start + typing, the
# result appearing, and the final frame. Faster: the rest of the agent wait.
plan() {
  python3 - "$take/take.json" "$1" <<'PY'
import json, sys
t = json.load(open(sys.argv[1]))
speed = float(sys.argv[2])
typed = float(t.get('02-typed', 0.0))
progress = float(t.get('04-progress', t.get('doneAt', typed + 1.0)))
finale = float(t.get('finaleStart', t.get('doneAt', progress)))
tail = max(float(t.get('endedAt', finale + 3.0)) - 0.1, finale + 0.2)

a_end = min(max(typed + 0.9, 0.8), max(progress - 0.6, 0.8))
b_end = max(progress - 0.4, a_end + 0.2)
c_end = min(progress + 2.2, finale - 0.3)
if c_end <= b_end:
    c_end = b_end + 0.2
d_end = min(max(finale - 0.3, c_end + 0.2), tail)

cuts = [0.0, a_end, b_end, c_end, d_end, tail]
for i in range(1, len(cuts)):
    cuts[i] = max(cuts[i], cuts[i - 1])
rates = [1, speed, 1, speed, 1]

parts = []
n = 0
for (start, end), rate in zip(zip(cuts, cuts[1:]), rates):
    if end - start < 0.1:
        continue
    if rate == 1:
        parts.append(f'[0:v]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{n}]')
    else:
        parts.append(
            f'[0:v]trim=start={start:.3f}:end={end:.3f},setpts=(PTS-STARTPTS)/{rate}[v{n}]'
        )
    n += 1
labels = ''.join(f'[v{i}]' for i in range(n))
print(';'.join(parts) + f';{labels}concat=n={n}:v=1:a=0,fps=15[v]')
PY
}

make_gif() {
  ffmpeg -loglevel error -y -i "$video" \
    -vf "fps=$fps,scale=960:-1:flags=lanczos,palettegen=stats_mode=diff" "$take/palette.png"
  ffmpeg -loglevel error -y -i "$video" -i "$take/palette.png" -lavfi \
    "fps=$fps,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
    -loop 0 "$gif"
}

attempt=1
while :; do
  filter=$(plan "$speed")
  ffmpeg -loglevel error -y -i "$source" -filter_complex "$filter" \
    -map '[v]' -an -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p "$video"
  make_gif
  duration=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$gif")
  size=$(stat -c %s "$gif")
  over_duration=$(python3 -c "print(1 if $duration > $max_seconds else 0)")
  if [ "$over_duration" = 0 ] && [ "$size" -le "$max_bytes" ]; then
    break
  fi
  if [ "$attempt" -ge 4 ]; then
    echo "GIF still too large or too long: $size bytes, $duration s" >&2
    exit 1
  fi
  if [ "$over_duration" = 1 ] || [ "$fps" -le 12 ]; then
    speed=$(python3 -c "print(round($speed * 1.4, 2))")
    echo "GIF is $duration s / $size bytes; retrying with speed x$speed" >&2
  else
    fps=12
    echo "GIF is $size bytes; retrying at $fps fps" >&2
  fi
  attempt=$((attempt + 1))
done

rm -f "$take/palette.png"
ffmpeg -loglevel error -y -i "$gif" \
  -vf "fps=0.5,scale=320:-1:flags=lanczos,tile=4x4:padding=6:margin=6:color=white" \
  -frames:v 1 "$artifacts/contact-sheet.png"

rm -rf "$artifacts/frames"
mkdir -p "$artifacts/frames"
for name in 01-start 02-typed 04-progress 05-final-answer 06-final 07-saved; do
  if [ -f "$take/frames/$name.png" ]; then
    cp "$take/frames/$name.png" "$artifacts/frames/$name.png"
  fi
done

cp "$take/saved-package.siq" "$artifacts/saved-package.siq"
cp "$take/chat.txt" "$artifacts/chat.txt"
cp "$take/take.json" "$artifacts/take.json"

duration=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$gif")
width=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$gif")
size=$(stat -c %s "$gif")
printf 'gif: %s bytes, %s s, %s px, %s fps\n' "$size" "$duration" "$width" "$fps"
