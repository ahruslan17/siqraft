# Preview parity fixtures (PV09)

Hand-written `content.xml` packages for
`packages/core/src/preview/scenes.oracle.test.ts`. They are not third-party
files (unlike `fixtures/si/`); each one feeds both the TS preview walk and the
SIGame engine via `oracle play --trace --rules classic`.

- `regular.xml` — one regular round: text/image/audio/video/html content with
  `replic` and `background` placements and `waitForFinish` splits, every
  supported question type, an `answer` content param plus a right-answer
  fallback, a `price="-1"` cell, an unsupported (`custom`) question and an
  empty theme.
- `final.xml` — a warm-up round plus a final round with two playable themes,
  an unnamed theme and a theme without questions.
- `empty-answer.xml` — two questions in one round: the first has an existing but
  empty `answer` content param (`<param ...></param>`), so the engine shows no
  right answer and no answer content at all (PV10); the second has a
  self-closing param, which the reader drops on both sides, so the `right[0]`
  fallback stays.

Media references are intentionally not backed by files: the parity test only
compares the trace, which reports content items without reading media. The
files are not listed in `fixtures/manifest.json`; that manifest drives
`oracle check`, which would reject the missing media.
