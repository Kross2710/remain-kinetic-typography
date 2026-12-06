# Studio Round 6 remediation status

The local `studio-cinema-final` branch started at `17eee101c5ecc89acb46c211d34f4a8b38fba31f`, the Round 6 independent review checkpoint. The review against integrated `dev` identified three remaining defects.

## Legacy selected-range audio — verified

`expectedExportAudio` was probing the legacy video even when its end-exclusive sequence finished before the export started. The probe now uses the same end frame as `Scene.tsx`, including the fallback to the project duration. Soundtracks and multi-clip audio keep their existing rules.

The real export fixture is a 30-frame legacy video with AAC on a 60-frame timeline. It has no soundtrack or other audible track.

| Selected range | Starting checkout | After fix |
|---|---|---|
| `[30,42)` | Silent native render rejected | Silent master, 12 frames, HTTP 200 |
| `[36,48)` | Silent native render rejected | Silent master, 12 frames, HTTP 200 |
| `[29,41)` | AAC master, HTTP 200 | AAC master, 12 frames, HTTP 200 |

From `remotion/`, `node --test --test-name-pattern='legacy selected range' studio/test/master.test.mjs` reproduced both silent-boundary failures before the fix. All seven test results passed afterward, including the one-frame overlap and soundtrack controls for both present and missing audio.

## Synchronous deadline acceptance — verified

The timer was the only code that could expire a job. Publication and cancellation now compare the same monotonic deadline before accepting, and share the watchdog's timeout transition. A prior cancel, publication claim, or failure finalization keeps its outcome.

`node --test --test-name-pattern='delayed budget timer' studio/test/deadline.test.mjs` reproduced both gaps before the fix. The late publication settled as `done` and the late cancellation returned HTTP 200. The tests make the recorded deadline overdue while leaving the watchdog callback pending. Both now settle as timeout failures, and the late cancel and attempted download return HTTP 409. A separate real event-loop delay crossed a four-second budget by about 42 ms before the publication claim and also resulted in a timeout with HTTP 409 for the download.

`node --test studio/test/deadline.test.mjs` passed all 23 tests, including both first-winner controls, timer cleanup, and immediate slot reuse.

## H.264 VUI validation — verified

The strict validator previously relied on ffprobe's merged stream fields. A BT.709 MP4 `nclx` box masked the conflicting H.264 transfer, matrix, or primaries. Before the fix, the original `nclx (1,1,1,0)` and VUI `(1,13,6,0)` candidate passed strict validation and was downloadable.

Strict validation now requests `avcC` in the existing frame-count probe, while retaining all existing ffprobe checks. The parser validates the configuration layout and reads the VUI of every configured SPS. It requires explicit limited range and BT.709 primaries, transfer, and matrix. The encoder writes an `avc1` sample entry with SPS/PPS in `avcC` and repeated headers disabled. A separate check of all video samples in two real masters found no in-band parameter sets. The validator rejects `avc3`, which allows in-band changes.

`node --test --test-name-pattern='strict AVC|conflicting AVC' studio/test/color-master.test.mjs` reproduced the masked transfer, matrix, and primaries failures, the accepted `avc3` candidate, and publication of the conflicting file. The pre-existing range check rejected the full-range fixture. After the fix, `node --test studio/test/color-master.test.mjs` passed all 27 tests. These cover the matching positive control, all four mismatches, missing and malformed configuration, and a second conflicting SPS behind a valid first SPS. The original conflict now fails before publication with HTTP 409 on download. The failure cleanup observed the existing `clip.mp4` byte-for-byte and the rejected candidate already removed.

The configuration is capped at 4 KiB and captured ffprobe output at 64 KiB. Extraction uses the same cancellable, deadline-bound ffprobe process and adds no media scan. A standalone configuration read from the 10-minute fixture took 39 ms and returned 413 JSON bytes with a 50-byte configuration. Parsing and validating it averaged 7.6 μs over 50,000 calls. Twelve alternating samples per mode on a short master measured 124.70 ms median for the original probe fields and 125.85 ms with AVC validation while other checks ran. The spread in process timings exceeded the difference between medians. A direct check passed phase timeout, abort-reason propagation, and both size limits.

## Final verification

Commands ran from `remotion/` on Debian 13 with Node 24.22.3, FFmpeg/ffprobe `n9.1-10-g918444b930-20261205`, and Remotion's pinned headless Chromium 158.0.8127.2.

```sh
npm run studio:build
npm run studio:check
node --test studio/test/master.test.mjs
node --test studio/test/deadline.test.mjs
node --test studio/test/p3-progress.test.mjs
node --test studio/test/strict-metadata.test.mjs
node --test studio/test/color-master.test.mjs
node studio/test/progress-live.mjs
node studio/test/video-source-parity-live.mjs
node studio/test/effects-bugbot-live.mjs
```

The production build and TypeScript passed, and the standard suite finished at 318/318 with no failures or skips. The five standalone suites passed at 37/37, 23/23, 14/14, 21/21, and 27/27 in the order above. They cover cancellation, immediate slot reuse, and atomic download ownership and retry.

All three representative live scripts passed. The progress script published a 50-frame master after 118 progress samples. Video source parity stayed within its original tolerance, and the two Bugbot comparisons measured 45.52 and 45.45 dB.

The normal Studio worker produced an 18-frame landscape HK97 master and an 18-frame portrait Indie R&B master. Both were 1920×1080, 30 fps H.264 with matching `nclx` and SPS values `(1,1,1,0)`, plus a decoded 660 Hz AAC tone. Their first GETs returned HTTP 200 and retries returned HTTP 404. The legacy ranges in the table passed again with the final validator, and the off-range legacy video with a soundtrack preserved AAC. The injected conflicting candidate failed before publication, and its GET returned HTTP 409.

## Non-blocking review observations

The Linux mixed-Flow ink mask differed by two horizontal pixels in one sample. The lyric and active-word geometry matched with Flow on and off. The shortest HK97 fade assertion also failed on the unchanged Round 4 baseline on the review host. The prior session-reset attachment issue remains a separate baseline follow-up.

## Deployment gates

The review host's FFmpeg 7.1.5 lacks `scale=reset_sar`, which normalizes uploaded video. Verification uses FFmpeg 9.1. Linux staging still needs to verify required filters, libx264 and AAC, pinned Chromium, watchdog calibration, process-tree memory, temporary-storage and tmpfs pressure, long jobs, cleanup after cancellation or restart, and rollback.
