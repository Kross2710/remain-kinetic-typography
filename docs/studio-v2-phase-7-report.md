# REMAIN Studio V2 — Phase 7 Completion Report (Timeline Polish, Debounced Waveform, Legacy E2E Reconciliation & Final BT.709 1080p Master Verification)

> **Branch:** `studio-v2-opencut-ui` · **Date:** 2027-01-01 · **Engine feature freeze:** in force for the whole phase (139 protected paths, anchor `319bb659aabf08265b2be8b83cea744d618e8fc0`); Phase 7 made zero protected edits.

---

## 1. Phase 7 Lineage

| Step | Commit | Content |
|---|---|---|
| Plan | `91a4369` — `docs(studio): add Phase 7 Timeline, E2E and final master verification plan` | [studio-v2-phase-7-plan.md](./studio-v2-phase-7-plan.md) (plan-only artifact; owner authorization required before implementation). |
| 7.1 | `9933325` — `feat(studio): polish timeline chrome and verify debounced waveform (7.1)` | Timeline toolbar/lane CSS polish (`studio.css` +7/−2, `video-lane.css` +3) + new `task7-timeline-waveform-e2e.mjs` (244 lines, 2/2). Independently reviewed and accepted. |
| 7.2 | `201a379` — `test(studio): reconcile deferred legacy E2E and live scripts to V2 Inspector (7.2)` | All 9 deferred legacy `Preset chữ` scripts reconciled to V2 Inspector controls (159 insertions / 71 deletions across 9 test files; no assertion weakened). Independently reviewed and accepted. |
| 7.3 | this docs commit — `docs(studio): record Phase 7 completion and final BT.709 1080p master verification` | Docs/evidence-only checkpoint: full 27-gate sequential matrix, strict 8-MP4 BT.709 verification, protected-integrity sign-off, this report + status §33. Zero `remotion/**` edits. |

Start HEAD for 7.3: `201a379f59b2ae25e4f7b9fec2ef4a6590d0075e` (tree `6f46d9bc3172644d2811745edbffda9e21680277`), clean tree (`?? node_modules/` only). Host: isolated Linux worktree `/home/kross/remain-studio-v2-opencut`, Node v26.15.0, ffmpeg/ffprobe n9.1. All suites run strictly sequentially from `remotion/`; the only URL-based suite (`effects-e2e`) ran against a temporary built server on isolated port 4331, terminated cleanly with the port confirmed free. Evidence archive: `/home/kross/7-3-evidence/` (+ `SHA256SUMS`).

## 2. 7.1 — Timeline Chrome Polish & Debounced Waveform Verification (accepted, `9933325`)

- **Polish:** editable `timelineZone` toolbar chrome and lane stylesheets (`studio.css`, `video-lane.css`) aligned to the dark monochrome OpenCut palette with visible focus rings and ≥44px mobile touch targets; zero horizontal overflow across the 7 verification viewports (320×740 → 1440×900). The 4 protected lane `.tsx` files and frozen `timeline.mjs`/`waveform.mjs` untouched.
- **Debounce audit:** `useWaveform.ts` already implements the 220ms decode debounce + `AbortController` disposal + immediate `AudioContext` release; preserved as-is (no risky rewrite) and covered by the new automated suite.
- **New suite:** `task7-timeline-waveform-e2e.mjs` — case 01: rapid zoom/pan/panel-resize bursts coalesce decode kickoffs with zero leaked `AudioContext`s and clean bar rendering after settling; case 02: 7-viewport timeline responsiveness, ≥44px mobile targets, Space/T tap guards, zero `Player` remount. Result: **2/2 PASS**.
- **7.1 gates (sequential from `remotion/`):** `studio:build` ✓; `studio:check` tsc clean + **402/402** unit tests ✓; `waveform-e2e` ✓; `task7-timeline-waveform-e2e` 2/2 ✓; `workspace-shell-e2e` ✓; `video-editor-e2e` (incl. real 85-frame H.264/AAC export) ✓; `background-effects-studio-e2e` ✓; `task6b-inspector-e2e` 6/6 ✓; preview parity **12/12 `maxChannelDelta=0`** ✓; protected drift **0** (`a8396ce..HEAD` empty). Logs `/home/kross/7-1-evidence/logs/01..10*.log`.

## 3. 7.2 — Legacy E2E & Live-Script Reconciliation (accepted, `201a379`)

All 9 deferred legacy scripts reconciled to the finalized Phase 6B V2 Inspector (`Mẫu kiểu chữ` combobox, composable effect slot selects, `version: 2` project JSON) with **zero weakened behavioral, motion, pixel, or MP4 assertions**:

| Script | Reconciliation | Result (logs `/home/kross/7-2-evidence/`) |
|---|---|---|
| `timeline-e2e.mjs` | `Preset chữ` → `'web-match'` via `Mẫu kiểu chữ` (bootstrap-gated) | PASS — click/drag + keyboard seek, shared pan, offscreen cues, fit, mobile layout |
| `lyric-ux-e2e.mjs` | `Preset chữ` → `'classic'` via `Mẫu kiểu chữ` | PASS — single-gesture drag, Undo/Redo, independent trim, exact-cut MP4 ink |
| `perspective-studio-e2e.mjs` | `Preset chữ` → `'classic'` via `Mẫu kiểu chữ` | **Accepted Linux baseline reproduced:** frame-29 preview-vs-MP4 ink centroid distance **2.19px** vs the 2px tolerance (assertion `perspective-studio-e2e.mjs:120`, tolerance untouched; matches status-doc L316/L347/L360 baseline — 2.19px this host, 2.87px on clean `319bb65`). Not a regression. |
| `library-e2e.mjs` | `Preset chữ` → `Mẫu kiểu chữ`; exported JSON `version === 2` | PASS — 5 categories, collapse, media relink, Web Match, timed bg effects, Player stability, mobile |
| `effects-e2e.mjs` | `Preset chữ` → `Mẫu kiểu chữ`; V2 JSON `version: 2` round-trip | PASS — presets, line override, word emphasis, section seek/toggle, reload, mobile, 120-frame section overlay |
| `whisper-live.mjs` | `Mẫu kiểu chữ` initial default + hook `[data-whisper-letter]` | PASS — real MP4 render, frame-1920 preview/MP4 42.89 dB |
| `drift-only-live.mjs` | `Mẫu kiểu chữ` `'aurora'` + V2 `Chuyển động giữ` → `hold-drift` | PASS — 30-word hold-drift physics, frame 115 at 41.27 dB |
| `shared-motion-live.mjs` | V2 `Mẫu kiểu chữ` + composable slot selects (`continuous`, `wordAnim`, entrance, line scope) | PASS — drift/wipe/ink on Classic, Aurora, Whisper; frame 143 at 41.02 dB |
| `web-match-live.mjs` | `Mẫu kiểu chữ` / `Chiến lược dựng hình` (`web-match` selectable in V2; audio gating in Export dialog) | PASS — iframe frame-by-frame parity, real export 113 frames H.264 + AAC |

## 4. 7.3 — Final Sequential Release-Readiness Matrix (27 gates)

Ran strictly sequentially from `/home/kross/remain-studio-v2-opencut/remotion` on 2027-01-01 (Node v26.15.0); logs `/home/kross/7-3-evidence/logs/01..27*.log`. Three sequential abort-on-first-failure runner invocations covered the matrix: `run-matrix.sh` (gate 01; gate 02 first attempt failed — see below), `run-matrix-resume.sh` (gate 02 retry → gate 18; gate 19 failed — see below), `run-matrix-resume2.sh` (gate 19 retry → gate 27). **All 27 gates PASS exit 0**; the three failed attempts are preserved as evidence and disclosed below. No assertion, selector, or tolerance was edited at any point.

| # | Gate | Result | Evidence / notes |
|---|---|---|---|
| 01 | `npm run studio:build` | PASS | vite build ✓ 7.36s |
| 02 | `npm run studio:check` | PASS **402/402** | First attempt scored 398/402 (4 timing-sensitive render/deadline readiness tests) under host load 7.45/4 CPUs — suite duration 223s vs the accepted 91s baseline, HEAD identical to the accepted 7.1 run; kept as `02-studio-check.first-attempt-failed.log`; retry PASS 402/402 |
| 03 | `export-snapshot.test.mjs` | PASS 8/8 | pass 8, fail 0 |
| 04 | `export-snapshot-e2e.mjs` | PASS | browser file survival, bootstrap/save/reload/reattach, zero POST render requests |
| 05 | `task6a1-editor-e2e.mjs` | PASS | canonical history, cross-template effects, V2 session store only |
| 06 | `task6a2-session-app-e2e.mjs` | PASS 11/11 | |
| 07 | `task6a2-r3-e2e.mjs` | PASS 8/8 | incl. S10 stale-job |
| 08 | `task6a2-r4-e2e.mjs` | PASS | debounced persistence, conflict |
| 09 | `task6a3a-project-io-e2e.mjs` | PASS 24/24 | |
| 10 | `task6a3a-r6-e2e.mjs` | PASS 13/13 | f2-* early-flush family |
| 11 | `task6a3b2-export-app-e2e.mjs` | PASS 18/18 | case-00-activation … case-18 |
| 12 | `task6a3b3-restore-job-e2e.mjs` | PASS 14/14 | |
| 13 | `task6b-inspector-e2e.mjs` | PASS 6/6 | |
| 14 | `task7-timeline-waveform-e2e.mjs` | PASS 2/2 | |
| 15 | `workspace-shell-e2e.mjs` | PASS | panel defaults/geometry, resize ARIA, persistence/recovery |
| 16 | `waveform-e2e.mjs` | PASS | audio-only display, strip alignment, zoom/pan, reload |
| 17 | `timeline-e2e.mjs` | PASS | seek, shared pan, offscreen cues, fit, mobile |
| 18 | `lyric-ux-e2e.mjs` | PASS | single-gesture drag, Undo/Redo, exact-cut MP4 ink |
| 19 | `library-e2e.mjs` | PASS (retry) | Two attempts failed with identical `4 !== 3` at `library-e2e.mjs:130` under heavy host load (7.45, then ~4 on 4 CPUs). Root cause: the demo project has 4 cues (`App.tsx:46`), so the post-import `.library-cue` snapshot read the pre-import demo state — the documented `:128` cue-count race (6A.3-A R2b report: "passes with the change on re-run"); the assertion predates and is untouched by 7.2. Retry at load 0.29 PASS; failed log kept as `19-library.attempt-2-failed.log` (attempt-1 log overwritten by the attempt-2 tee; identical failure signature) |
| 20 | `effects-e2e.mjs` | PASS | temporary built server `PORT=4331` via `STUDIO_TEST_URL`; server terminated cleanly, port confirmed free |
| 21 | `background-effects-studio-e2e.mjs` | PASS | playhead, exclusive range, Undo/Redo, JSON, autosave |
| 22 | `media-lifetime-e2e.mjs` | PASS | blob removal, URL revocation, isolation, quota/relink |
| 23 | `video-editor-e2e.mjs` | PASS | incl. real 85-frame H.264/AAC export, exact cuts, mixed audio |
| 24 | `task6a3b2-exports-live.mjs` | PASS 4/4 | real Remotion+FFmpeg MP4s A–D (§5) |
| 25 | `task6a3b3-reload-live.mjs` | PASS 1/1 | real reload-mid-render, same-job reattach, real MP4 |
| 26 | `export-v2-live.mjs` | PASS 3/3 | real V2 masters (§5) |
| 27 | `task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs` | PASS **12/12** | all `maxChannelDelta=0` (Web Match tolerance 4 unchanged); frozen refs never regenerated |

## 5. 7.3 — Strict BT.709 1080p Master Verification (All 8 Live MP4s)

`/home/kross/7-3-evidence/verify-all-8-mp4s.mjs` (modeled on the independently accepted `6a3b3-independent-acceptance/verify-b3-mp4s.mjs`); log `logs/28-strict-mp4-verify.log`. Every master verified for: faststart top-level atom order (`moov` strictly before `mdat`), `ffprobe -count_frames` (h264, 1920×1080, `yuv420p`, `tv` range, `bt709/bt709/bt709`, SAR 1:1, exact frame count & duration, AAC audio present where expected / absent where silent), H.264 `trace_headers` SPS VUI (`video_full_range_flag=0`, `colour_primaries=1`, `transfer_characteristics=1`, `matrix_coefficients=1`), decoded-RGB 608px portrait pillarbox (activeX ⊆ [656..1263], width exactly 608, outside-bar maxRGB ≤ 4), and byte-for-byte SHA-256 identity of the 5 App MP4s vs `/home/kross/6a3b2-r1-evidence/exports/`.

| Master | Source | Frames / duration | Audio | Orientation | SHA-256 | Byte-identical to 6a3b2 |
|---|---|---|---|---|---|---|
| A-portrait-cinema | gate 24 | 60 / 2.0s | AAC 2ch 48kHz | portrait, pillarbox 608px, bars maxRGB 0 | `f853eb52…53d2e` (188974 B) | ✓ |
| B-landscape-selected-range | gate 24 | 45 / 1.5s | none | landscape | `df889e00…af37f4db` (246715 B) | ✓ |
| C-web-match | gate 24 | 45 / 1.5s | AAC 2ch 48kHz | portrait, pillarbox 608px, bars maxRGB 0 | `952e990d…bea6c` (141321 B) | ✓ |
| D-video-track-perspective | gate 24 | 90 / 3.0s | none | landscape | `327f43d7…509df1` (121944 B) | ✓ |
| reload-live | gate 25 | 60 / 2.0s | AAC 2ch 48kHz | portrait, pillarbox 608px, bars maxRGB 0 | `f853eb52…53d2e` (188974 B) | ✓ (= A) |
| export-01-portrait-native-audio | gate 26 | 45 / 1.5s | AAC 2ch 48kHz | portrait, pillarbox 608px, bars maxRGB 2 ≤ 4 | `a9462cd6…aaef87` (157280 B) | — |
| export-02-landscape-silent-renderrange-attached | gate 26 | 30 / 1.0s | none | landscape | `c8976a23…5507f5` (107940 B) | — |
| export-03-portrait-webmatch-silent | gate 26 | 30 / 1.0s | none | portrait, pillarbox 608px, bars maxRGB 0 | `6b3bad27…8566a` (39269 B) | — |

The four A–D SHA-256s match the independently accepted `6a3b3` reference values exactly (`f853eb52…53d2e`, `df889e00…af37f4db`, `952e990d…bea6c`, `327f43d7…509df1`). **ALL 8/8 PHASE 7.3 LIVE MP4s STRICTLY VERIFIED OK.**

## 6. Protected-Engine Integrity & Roadmap Completion

Final 139-path protected audit (`check-protected-integrity.sh`; sign-off [PROTECTED_INTEGRITY.md](/home/kross/7-3-evidence/PROTECTED_INTEGRITY.md)):

- **`a8396ce..HEAD` across all 139 protected paths: empty (0 bytes)** — verified at start HEAD `201a379`; this 7.3 commit touches only `docs/**`, outside the protected inventory, and the audit re-runs at the final HEAD with identical results (recorded in `PROTECTED_INTEGRITY.md`).
- **Cumulative freeze delta `319bb65..HEAD` exactly the three authorized session-type deltas:** `session-v2.mjs` +93/−4, `session-v2.d.mts` +15/−0, `session.d.mts` +1/−1 — nothing else.
- **`export-snapshot.mjs` / `.d.mts` byte-identical to `3b199e4`** (0-byte diff). Working-tree diff vs protected paths: empty.
- **Prior evidence manifests re-verify:** `/home/kross/6a3c-evidence/SHA256SUMS` 52/52 OK; `/home/kross/6b3-evidence/SHA256SUMS` 36/36 OK.
- **7.3 zero-edit guarantee:** `git diff 201a379..HEAD -- remotion/` empty after the docs commit; working tree clean (`?? node_modules/` only).

**REMAIN Studio V2 roadmap: Phases 0–7 all Complete.** The canonical V2 stack (schema, migration, sessions, editor, library, Inspector, export pipeline), the OpenCut-inspired monochrome workspace, and the frozen preview parity + strict BT.709 1080p master contract are verified end-to-end with the 139-path protected engine byte-stable since `319bb65` (only the three authorized session-type deltas). No push, merge, PR, or deployment was performed; merging `studio-v2-opencut-ui` into `dev`/`main` remains a separate, explicitly authorized release step.
