# P1 placement and bundled Vietnamese font regression checks

Run from `remotion/`. These are explicit browser/render tests, like the other `*-e2e.mjs` checks; they are intentionally not part of the fast `studio:check` glob. Requirements: installed npm dependencies, Remotion's installed browser, `ffmpeg`, Python with `fontTools`.

```sh
node studio/test/verify-preview.mjs
# Original review text at frame 15, in 1280x720 and 720x1280:
node studio/test/verify-preview.mjs --review-fixture
FONTTOOLS_PYTHON=/path/to/python-with-fontTools node studio/test/verify-glyphs.mjs
# Deliberately RED: exit code must be 1 (HK97 picking moves vertically).
node studio/test/verify-preview.mjs --baseline
```

Default evidence directory: `/home/kross/.hermes/cache/scratch/fonts/p1-evidence/`; override with `P1_EVIDENCE_DIR`. Font verification never modifies font bytes and checks before/after SHA-256 plus each served font's body hash. It requires the full 469436-byte Cormorant font. If necessary, install fontTools only in a scratch venv, not the application's dependencies:

```sh
python -m venv /home/kross/.hermes/cache/scratch/fonts/p1-evidence/fonttools-venv
/home/kross/.hermes/cache/scratch/fonts/p1-evidence/fonttools-venv/bin/pip install fonttools
FONTTOOLS_PYTHON=/home/kross/.hermes/cache/scratch/fonts/p1-evidence/fonttools-venv/bin/python node studio/test/verify-glyphs.mjs
```

## Placement acceptance

- Real `Scene` + Remotion Player, HK97 and Indie R&B, 1920x1080 and 1080x1920, frame 57, text `Ừ ờ ệ ừ Ơ`.
- Four sequential `renderStill` calls through production `render-entry.tsx` / `StudioClip`, at full composition resolution. No concurrent video encoding, no production server, no API render jobs, no user media.
- Preview at half composition resolution, picking OFF/ON. Assert foreground **painted glyph-ink** normalized left/top/right/bottom against exported PNGs (tolerance .004). The detector uses RGB R>170, G>140, B>30, above this fixture's dark Scene background, not the full-width lyric wrapper. DOM text Range bounds for each glyph are also recorded.
- Four preset/aspect cases, eight preview/export comparisons, four OFF/ON comparisons, four fixture-local baseline controls. Default run checks that removing stretch reproduces HK97 drift >.1 normalized but does not move centered Indie R&B.
- `--baseline` applies `align-self:center !important` ONLY in the fixture browser. It must exit 1 on the exact parity assertions that are green with production CSS. Shared CSS is never changed.
- Outputs: `placement.json`, `placement-baseline.json`, per-case export/preview/negative-control PNGs. Failures produce exit 1 and retain JSON with actual measured bounds.

## Font acceptance

- Each of `Ừ`, `ờ`, `ệ`, `ừ`, `Ơ` is mounted **alone** in the real Scene lyric word span for both presets: ten separate CDP samples. No injected synthetic probe spans.
- `CSS.getPlatformFontsForNode` must return exactly one font, `isCustomFont:true`, positive `glyphCount`, PostScript identity matching that exact bundled file's name table; system fallback fails.
- `document.fonts` confirms the face is loaded; HTTP font status 200, resource type font, and body SHA-256 must match the local file. These support the CDP evidence, not replace it.
- Read-only fontTools parses both TTFs; all ten cmap entries must be mapped to nonzero glyph IDs and nonempty outlines (negative contour count is a compound glyph).
- Outputs: `font-platform.json`, `font-cmap.json`, ten isolated-glyph screenshots; font logs are captured separately by the caller.
- Cormorant's current name-table subfamily is `Medium Italic`, but its retained PostScript name is `CormorantGaramond-LightItalic`. CDP reports that same embedded name. The test compares identities with the file, not a guessed name from its filename; this is not system fallback.

## Media and temporal-render checks

```sh
npm run studio:build
npm run studio:check
STUDIO_MEDIA_EVIDENCE="$E/legacy-media" node --test studio/test/legacy-media-e2e.mjs
node studio/test/web-match-live.mjs "$E/web-match"
node studio/test/whisper-live.mjs "$E/whisper" baseline
node studio/test/whisper-live.mjs "$E/whisper" verify
node studio/test/p1-fades-live.mjs "$E/fades"
node studio/test/p1-font-failures-live.mjs "$E/font-failures"
node studio/test/p1-font-lifecycle-live.mjs "$E" font-lifecycle
# Analyze an existing 720x1280, 90-frame HK97 attached-cue fixture:
node studio/test/p1-analyze-attachment.mjs /path/to/verify-attach.mp4 "$E/attachment.json"
```

Set `E` to a disposable evidence directory outside the checkout. Tests create isolated loopback servers and empty browser contexts, generate their own media, and do not use production. The font-failure suite mutates only disposable emitted bundle assets, never source TTFs. It covers missing and corrupt fonts, required/unused cases and projects whose default font is fully overridden by every cue (12 cases). The fade suite checks .17/.3/.5/.8/2-second attached cues in both cinematic presets, explicit song timing/gaps/last cue, a trimmed timing window, and legacy Classic/Aurora behavior; it decodes every frame of two MP4s from the real Studio worker. At 30 fps, short-cue sampled peaks need not hit the mathematical peak exactly. Raw glyph-image signal is not opacity.

The lifecycle suite mounts the real Scene/Player once and updates its project in place, deferring only the FontFaceSet.load scheduling seam. It inspects real Remotion handles and checks stale resolve/reject, unmount, multi-font disposal, recovery to bundled/system presets and release idempotence (11 cases); remounting the Scene between cases alone cannot reveal this race.

Do not treat the paired Whisper `baseline` command as an untouched-Git baseline: it captures Classic/Aurora on the current source, and `verify` asserts their images remain unchanged. The separate archived-9fed1de reproduction is used for the existing `preview-lyric-e2e.mjs:76` failure. Keep that failure and the missing-audio/short-saved-timeline/long-retained-video serialization edge documented separately; do not relax their assertions.

Limitations: static placement/font checks use controlled dark text/no-media fixtures at settled frames. They are not general-purpose text detectors. MP4 temporal behavior is covered by the separate fade and existing preset export suites above.
