# P3 — Export progress and long-job reliability

Branch: `studio-p3-reliability` · Worktree: `/home/kross/remain-studio-p3`
Starting commit: `1ff921f2e5e85a60e6aeec68b80cc72a5905f05c` (P2 Group A/B checkpoint)
PR: https://github.com/Kross2710/remain-kinetic-typography/pull/22
Coordinate with: Agent A (P2 Group C — browser/live regression, media duration/save
consistency, shared test expectation updates). Do not touch Agent A's areas.

## Checkpoints

### P3.1 — Accurate export progress  [DONE]
- Findings: after the render finished the job showed phase `muxing`, progress 100%,
  ETA 0, while upscale + validation + publication were still running.
- Fix:
  - Phase model: render/encoding/muxing now own 25-85%, upscale 85-95%, validate
    95-99%, publish 99-100%. 100% is reserved for validated + published output.
    The phase report for a stage happens before the stage's cancellation hook,
    so `phase` and `progress` are consistent when the stage starts.
  - FFmpeg `-progress pipe:1` on the upscale encodes `frame=N` lines every ~0.5s;
    the bar tracks the encode and the ETA is derived from observed throughput
    (delta between two consecutive lines — the frame counter includes frames
    encoded before the first line, so a total/elapsed fps overestimates rate).
    `renderedFrames`/`totalFrames` are reported so the UI frame counter matches.
  - `etaMs` is set to null during validate/publish instead of a stale render ETA
    (honest indeterminate finalization, no fabricated progress).
- Tests: `studio/test/p3-progress.test.mjs` (12 tests, all passing):
  native render completion before upscale; slow upscale (real frame progress,
  finite ETA, monotonic, no premature 100%); validation phase (indeterminate);
  successful atomic publication (downloadable validated 1080p master, served once);
  upscale failure; validation failure (wrong frame count, native file kept);
  cancellation during upscale; cancellation during validation; cancellation after
  the publication claim (rejected 409, master stays done); deadlines scale with
  frame count; stall detection (silence after progress => JOB_TIMEOUT;
  progressing subprocess survives).

### P3.2 — Long-job timeout and stall handling  [DONE]
- Finding: the upscale stage (and ffprobe validation) had a fixed 4-minute
  deadline (`masterTimeoutMs`). A 2h project (216,000 frames) would need ~900 fps to
  fit; healthy long exports were rejected.
- Fix:
  - Duration-aware deadlines: `upscaleTimeMs(frames) = min(12h, 4min + 10s/frame)`,
    `validateTimeMs(frames) = min(12h, 1min + 30s/frame)` — same 12h cap as the
    render timeout. A 2h project (216,000 frames @ 30fps) gets the 12h cap.
  - Progress-based stall detection in `runProcess` (`stallMs`, `lastProgressAt`):
    once a subprocess has reported progress, 60s of silence kills it
    (JOB_TIMEOUT). Slow-but-progressing encodes are not killed; processes that
    never make progress are still bounded by the deadline.
  - Graceful/bounded termination: existing SIGKILL-to-process-group path; the
    timeout/stall timers are cleared on close, and the stall timer is unref'd.
  - `assertIs1080Master`'s probe fallback now uses `validateTimeMs(expected.frames ?? 0)`
    instead of the removed `masterTimeoutMs`.
- Tests: timeout scaling + stall detection in `studio/test/p3-progress.test.mjs`
  (see P3.1 list, last five tests).

### P3.3 — Resource measurement and optional HTTP 404 investigation  [OUT OF SCOPE]
- Not part of the P3 mandate (P3.1 + P3.2 only); left pending.

## Known pre-existing failures (verified on baseline `1ff921f` via
`/home/kross/remain-studio-pristine` worktree — NOT caused by P3, left untouched)

1. ffmpeg n9.1 color_range tagging in test fixtures:
   - `server.test.mjs` — "upscale probes read a resolved {stdout} so ffprobe output
     parses (execFile regression)": `The upscaled video is not limited-range yuv420p.`
   - `master.test.mjs` — "master validation rejects a bad file and accepts
     limited-range H.264" and "full-range video is converted to limited yuv420p and
     AAC is preserved": same root cause (fixture encode not tagged `color_range: tv`
     by this ffmpeg version).
   - The server's own upscale command produces `color_range: tv` and passes
     validation; only the fixtures' separate encodes are affected.
2. Portrait SAR regression (Agent A, P2 Group C):
   - `progress-live.mjs` (project 720x1280 portrait): fails validation with
     `The upscaled video does not have square pixels.` (SAR 1215:1216 after
     FFmpeg scale+pad). Agent A's `setsar=1` fix is in P2 Group C and is not on
     this branch. Per coordination rules: do not duplicate the fix, do not
     weaken SAR validation. This live script is expected to fail here until
     Group C lands.
   - Verified on baseline `1ff921f` (pristine worktree, 2026-12-04):
     `progress-live.mjs` fails identically with the same "does not have square
     pixels" error; `server.test.mjs` fails only "upscale probes" (+ "scoped
     listeners" because `dist` is not built in the pristine worktree);
     `master.test.mjs` fails both fixture-range tests.

## Test results on this branch (2026-12-04)

- `studio/test/p3-progress.test.mjs`: 12/12 passing.
- `studio/test/server.test.mjs`: 37/38 passing (1 pre-existing failure, above).
- `studio/test/master.test.mjs`: 6/8 passing (2 pre-existing failures, above).
- `studio/test/progress-live.mjs`: failing with the portrait SAR regression (Group C).
- `node --check studio/server.mjs`: OK. `tsc --noEmit`: OK (exit 0, no errors).

## Behavioral contract changes (for Agent A integration)

1. `server.test.mjs` — "reports render progress while a render is running":
   - OLD: render stage span 75 (25-100); `report({phase:'render', progress:0.4})`
     => 0.55; `report({phase:'muxing', progress:1})` => 1.0 (\"The last stage must
     close the bar at 100%\").
   - NEW: render stage span 60 (25-85); render@0.4 => 0.49; muxing@1 => 0.85;
     publish@1 => 1.0. The bar only reaches 100% after the master is validated
     and published. No assertion is weakened: exact values are still pinned.
2. `progress-live.mjs`: expected to pass unchanged once the Group C portrait
   fix lands (bundle slice 5-25 and the encoding bounds [0.25, 1] still hold;
   the new phases sit inside the 85-100 range and are monotonic).
3. `App.tsx` — `PHASE_LABEL` gains `upscale`, `validate`, `publish` (additive).
4. `server.mjs` — new exports: `upscaleTimeMs`, `validateTimeMs`, `runProcess`
   (additive). `masterTimeoutMs` removed (replaced by the two duration-aware
   functions).
5. Stage hooks now fire after the phase report for `upscale` and `validate`
   (hook = start-of-stage gate; the reported phase is already current when the
   hook runs).

## Commands

```bash
cd /home/kross/remain-studio-p3/remotion
npm run studio:build        # vite build studio
npm run studio:check        # tsc --noEmit && node --test studio/test/*.test.mjs
node studio/test/p3-progress.test.mjs
node studio/test/master.test.mjs
node studio/test/server.test.mjs
node studio/test/progress-live.mjs   # live render, single preset (portrait regression)
```

## Measurements

- Host: Intel N100, 4 cores, 7.5 GiB RAM, /tmp = 3.8G tmpfs, ffmpeg n9.1
- Upscale throughput (1080p, veryfast): ~160 fps (1200 frames in 7.4s)
- ffprobe `-count_frames` on 1080p H.264: ~523 fps (1800 frames in 3.438s)
  => 216,000-frame project: ~22 min upscale, ~7 min validation (well under 12h cap)
- FFmpeg `-progress pipe:1` cadence: ~0.5s per block (`frame=N`, `fps=`,
  `out_time=`, `progress=continue|end`)
