# Studio Round 5A Renderer Verification

Branch `studio-r4-renderer` starts at `84a0d23187e244abc0396ca798e52cb5bf72e95f`. It contains three renderer fixes and their tests.

| Finding | Commit | Behavior |
| --- | --- | --- |
| R4.1 | `c6f9bdd2a96ddfa7803dda9e5e8bb9df5cb12789` | HK97 and Indie R&B line overrides render in the full-canvas grid. Adjacent Classic lines still use Flow, and cinematic lines stay out of its history. Preset changes preserve saved motion. |
| R4.4 | `8d21eb6bf7e239f9f07b5f29a4cebc1780ba1861` | Export waits for bundled fonts selected by the current frame's lyric, attachment and visible history paths. Preview still loads fonts across the full project so it can seek beyond a configured export range. |
| R4.7 | `b1fa531bbbbb1713e6469a119ffe98256da7006f` | The type accepts `fade: true` and omission. The existing runtime contract and serialized projects are unchanged. |

## Cinematic glyph position

The test measured the top of the painted glyphs at frames 70 and 75 in a Classic project with a cinematic second line. Each arrow shows the change between those frames in native-resolution pixels.

| Cinematic override | Canvas | Flow enabled before | Flow enabled after | Flow disabled before and after |
| --- | --- | --- | --- | --- |
| HK97 | 1280×720 | 418 → 400 | 624 → 624 | 624 → 624 |
| HK97 | 720×1280 | 730 → 708 | 1140 → 1140 | 1140 → 1140 |
| Indie R&B | 1280×720 | 433 → 418 | 340 → 340 | 340 → 340 |
| Indie R&B | 720×1280 | 758 → 743 | 620 → 620 | 620 → 620 |

After the fix all 16 native stills and 32 preview samples passed. Picking changed zero bounds, and preview agreed with the real still within four native pixels. The browser checks covered keyboard and pointer picking, perspective, adjacent timed and untimed cues, and switching presets with Flow saved. The existing Classic motion control still moved eight pixels.

## Corrupt font evidence

The segment test corrupts only the HK97 font in a disposable bundle and runs the real Remotion renderer. On the starting commit, nine cases failed because an unused font blocked the export. The candidate passed all 16 cases. Six segments with a required corrupt font failed with the explicit HK97 Serif diagnostic, as expected.

| Segment case | Result with corrupt HK97 font |
| --- | --- |
| Classic frames `[14,16)` with a future HK97 cue starting at frame 60 | Rendered. The starting commit failed with `Could not load bundled font "HK97 Serif"`. |
| Out-of-range attached cue or hidden overlapping cue | Rendered. |
| Attached cue during its projected interval or HK97 cue exposed when the overlap ends | Failed with the named HK97 Serif font error. |
| Classic Flow disabled, cinematic cue omitted from Flow history, or expired Aurora trail | Rendered. |
| A visible legacy row using HK97 Serif in Classic Flow, Whisper history, or an Aurora trail | Failed with the named HK97 Serif font error. |

## Verification commands and results

Run from `remotion/`. Verification used macOS arm64, Node 24.14.0, FFmpeg 9.1, and the Chromium build resolved by the lockfile's Remotion version. In this run, `$RUN` was `/tmp/remain-round5a-evidence`. `FONTTOOLS_PYTHON` pointed to the review virtual environment with FontTools installed. Browser runs used temporary evidence and job directories.

| Command | Result |
| --- | --- |
| `npm run studio:build` | Passed. Vite reported a chunk-size advisory. |
| `npm run studio:check` | TypeScript passed, including the compile-time fade contract check. Standard suite **216 passed, 0 failed**. |
| `node studio/test/p1-font-failures-live.mjs "$RUN/font-failures"` | **12 passed, 0 failed** for missing and corrupt fonts. |
| `node studio/test/p1-font-lifecycle-live.mjs "$RUN/font-lifecycle"` | **12 passed, 0 failed**, including generation-specific cleanup and full-preview font loading with a segment selected. |
| `P1_EVIDENCE_DIR="$RUN/glyphs" node studio/test/verify-glyphs.mjs` | **10 Chromium font resolutions and 10 cmap/outline checks passed**. Two bundled font hashes matched and no tested glyph used system fallback. |
| `P1_EVIDENCE_DIR="$RUN/placement-default" node studio/test/verify-preview.mjs` | **4 cases passed** across 8 preview-to-export comparisons and 4 picking comparisons. |
| `P1_EVIDENCE_DIR="$RUN/placement-review" node studio/test/verify-preview.mjs --review-fixture` | **4 cases passed** across 8 preview-to-export comparisons and 4 picking comparisons. The largest normalized difference was 0.139%. |
| `P1_EVIDENCE_DIR="$RUN/placement-negative" node studio/test/verify-preview.mjs --baseline` | Expected nonzero exit. The deliberate unstretched wrapper reproduced the HK97 placement defect in both orientations. |
| `node studio/test/p1-fades-live.mjs "$RUN/fades"` | **14 browser cases and 10 decoded MP4 profiles passed**. Both worker exports contained 145 frames. |
| `node studio/test/p2-motion-live.mjs "$RUN/motion-p2"` | Passed, including seven native stills, opacity-only cinematic effects, and restoration of legacy motion. |
| `node studio/test/mixed-flow-live.mjs "$RUN/motion-final"` | **16 native stills and 32 preview samples passed**. The same test exited nonzero against the starting commit. |
| `node studio/test/segment-fonts-live.mjs "$RUN/font-after"` | **16 passed, 0 failed**. The starting commit passed 7 and failed 9. |
| `node studio/test/preview-lyric-e2e.mjs` and `node studio/test/shared-motion-live.mjs` | Both passed, covering preview interaction and the legacy motion presets. |
| `node "$RUN/real-mixed-exports.mjs"` | **4 of 4 real API exports completed**. Both cinematic overrides rendered in both orientations as 60-frame segments with Vietnamese lyrics and AAC. The probe posted a 120-frame Classic project with Flow enabled, a synthetic four-second WAV, and the half-open export range `[60,120)`. FFprobe confirmed H.264, 1920×1080, 30 fps, limited-range yuv420p, SAR 1:1 and BT.709 matrix. |

## Remaining limitations

Two initial live-script attempts encountered Vite's shared WebSocket port. Sequential repeats of glyph verification and default placement passed. Linux validation and the separately assigned server/export findings remain outside this branch. On macOS FFmpeg 9.1, the four API masters still signaled the existing sRGB transfer characteristic in the server-generated MP4. The server implementation and server test files match the starting commit.
