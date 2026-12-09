#!/bin/sh
# Cuts one raw take into the demo montage: the model wait is played ×3, while
# the start, typing, the first tool cards, the moment the theme appears in the
# tree and the save stay at normal speed. Writes demo.mp4, the GIF, a contact
# sheet and the key frames.
#
# Usage: edit.sh <take-dir> <artifacts-dir> <gif-path>
set -eu

take=$1
artifacts=$2
gif=$3
speed=${SIQRAFT_DEMO_SPEED:-3}
fps=${SIQRAFT_DEMO_FPS:-13}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

mkdir -p "$artifacts" "$(dirname -- "$gif")"

# Cut points and the filter graph, with monotonic guards so a late theme or a
# short take still produces a valid montage.
plan=$(python3 - "$take/take.json" "$speed" <<'PY'
import json, sys
t = json.load(open(sys.argv[1]))
speed = float(sys.argv[2])
cards = float(t['03-cards'])
theme = float(t['04-theme-in-tree'])
done = float(t['doneAt'])
tail = float(t['endedAt']) - 0.1

a_end = min(cards + 1.0, theme - 1.0)
b_end = max(theme - 0.4, a_end + 0.2)
c_end = min(theme + 2.8, tail - 1.5)
d_end = min(done + 0.6, tail - 0.8)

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
filter = ';'.join(parts) + f';{labels}concat=n={n}:v=1:a=0,fps=15[v]'
print(filter)
PY
)

source=$take/raw-take-$(python3 -c "import json;print(json.load(open('$take/take.json'))['take'])").mp4
demo=$artifacts/demo.mp4
ffmpeg -loglevel error -y -i "$source" -filter_complex "$plan" \
  -map "[v]" -an -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p "$demo"

palette=$artifacts/palette.png
ffmpeg -loglevel error -y -i "$demo" \
  -vf "fps=$fps,scale=960:-1:flags=lanczos,palettegen=stats_mode=diff" "$palette"
ffmpeg -loglevel error -y -i "$demo" -i "$palette" -lavfi \
  "fps=$fps,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
  -loop 0 "$gif"

size=$(stat -c %s "$gif")
if [ "$size" -gt 6000000 ]; then
  echo "GIF is $size bytes; retrying at 12 fps" >&2
  fps=12
  ffmpeg -loglevel error -y -i "$demo" \
    -vf "fps=$fps,scale=960:-1:flags=lanczos,palettegen=stats_mode=diff" "$palette"
  ffmpeg -loglevel error -y -i "$demo" -i "$palette" -lavfi \
    "fps=$fps,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
    -loop 0 "$gif"
fi

ffmpeg -loglevel error -y -i "$gif" \
  -vf "fps=0.5,scale=320:-1:flags=lanczos,tile=4x4:padding=6:margin=6:color=white" \
  -frames:v 1 "$artifacts/contact-sheet.png"

mkdir -p "$artifacts/frames"
cp "$take/frames/01-start.png" "$artifacts/frames/01-start.png"
cp "$take/frames/02-typed.png" "$artifacts/frames/02-typed.png"
cp "$take/frames/03-cards.png" "$artifacts/frames/03-cards.png"
cp "$take/frames/04-theme-in-tree.png" "$artifacts/frames/04-theme-in-tree.png"
cp "$take/frames/06-editor-question.png" "$artifacts/frames/05-editor-question.png"
cp "$take/frames/07-saved.png" "$artifacts/frames/06-saved.png"

duration=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$gif")
width=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$gif")
size=$(stat -c %s "$gif")
printf 'gif: %s bytes, %s s, %s px, %s fps\n' "$size" "$duration" "$width" "$fps"
