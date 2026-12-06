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

## H.264 VUI validation — pending

## Non-blocking review observations

The Linux mixed-Flow ink mask differed by two horizontal pixels in one sample. The lyric and active-word geometry matched with Flow on and off. The shortest HK97 fade assertion also failed on the unchanged Round 4 baseline on the review host. The prior session-reset attachment issue remains a separate baseline follow-up.

## Deployment gates

The review host's FFmpeg 7.1.5 lacks `scale=reset_sar`, which normalizes uploaded video. Verification uses FFmpeg 9.1. Linux staging still needs to verify required filters, libx264 and AAC, pinned Chromium, watchdog calibration, process-tree memory, temporary-storage and tmpfs pressure, long jobs, cleanup after cancellation or restart, and rollback.
