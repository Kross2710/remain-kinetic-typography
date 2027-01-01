# REMAIN Studio V2 — Phase 7 Plan (Timeline Polish, Debounced Waveform Verification, Legacy E2E Reconciliation & Final BT.709 1080p Master Verification)

> **Prerequisite:** Phase 6B complete and published — HEAD `d4033570c631763a4f904414b4c4197938900054` (tree `5f55bee92859aee7c453be534b43e6773e20f873`, branch `studio-v2-opencut-ui`, `origin/studio-v2-opencut-ui` matching), report [studio-v2-task-6b-report.md](./studio-v2-task-6b-report.md) (§32 of [studio-v2-status.md](./studio-v2-status.md)), evidence archive `/home/kross/6b3-evidence/`. Preview parity frozen at 12/12 App references vs `/home/kross/r1-evidence/refs` with `maxChannelDelta=0`. **Phase 7 requires explicit owner authorization before implementation begins.** This document is a plan-only artifact — it authorizes no runtime, test, or protected-path edits. The 139-path engine feature freeze (anchor `319bb659aabf08265b2be8b83cea744d618e8fc0`) holds for the entire phase.

---

## 1. Objectives

1. **Multi-track Timeline chrome/CSS polish & debounced-waveform verification (7.1):**
   - Polish editable timeline toolbar chrome (`App.tsx` `timelineZone`) and lane stylesheets (`studio.css`, `video-lane.css`, `lyric-block-lane.css`, `background-effect-lane.css`) for dark monochrome OpenCut alignment, visible keyboard focus rings, zero horizontal overflow across 320–1440px, and ≥44px mobile touch targets — **without touching** the frozen timeline/waveform logic or protected lane `.tsx` files.
   - Verify and cover `useWaveform.ts`'s existing 220ms debounced decode kickoff + `AbortController` disposal under rapid zoom/pan/resize bursts so rapid timeline manipulation never spawns overlapping decoders or leaks `AudioContext`s.
2. **Legacy E2E & Live-Script Reconciliation (7.2):**
   - Reconcile all **9 deferred legacy `Preset chữ` scripts** (`timeline-e2e.mjs`, `lyric-ux-e2e.mjs`, `perspective-studio-e2e.mjs`, `library-e2e.mjs`, `effects-e2e.mjs`, `whisper-live.mjs`, `drift-only-live.mjs`, `shared-motion-live.mjs`, `web-match-live.mjs`) to the finalized Phase 6B V2 Inspector controls (`Mẫu kiểu chữ`, composable effect slots, V2 project JSON `version: 2`) **without weakening** any underlying behavioral, motion, pixel, or MP4 contract assertion.
3. **Final Studio V2 Integration & Strict BT.709 1080p Master Verification (7.3):**
   - Execute the full sequential final acceptance matrix: build, `studio:check` (402+ unit tests), all V2 + reconciled E2E suites, 12/12 frozen preview parity (`maxChannelDelta=0`), real live App MP4 exports (`task6a3b2-exports-live.mjs` 4/4 + `task6a3b3-reload-live.mjs` + `export-v2-live.mjs` 3/3 + reconciled live scripts) verified against the strict 1920×1080 H.264 / `yuv420p` / BT.709 limited (`avcC` SPS VUI `full_range=0, p=1, t=1, m=1`) / SAR `1:1` / faststart (`moov < mdat`) / 608px portrait pillarbox / AAC contract, and final 139-path protected-engine sign-off.

---

## 2. Codebase & Protected-Path Audit

### 2.1 Protected vs. Editable Timeline & Waveform Files

Verified directly against `/home/kross/6a3b1-evidence/protected-paths.txt` (139 literal paths):

| Status | Files | Phase 7 Rule |
|---|---|---|
| **PROTECTED (frozen, read-only)** | `remotion/studio/components/TimelineTracks.tsx`, `VideoLane.tsx`, `LyricBlockLane.tsx`, `BackgroundEffectLane.tsx`, `remotion/studio/timeline.mjs`, `timeline.d.mts`, `remotion/studio/waveform.mjs`, `waveform.d.mts` | **Zero edits.** Scrub, snap, ripple/block cue drag, clip trim/split/reorder, and pure waveform window math stay byte-identical. |
| **EDITABLE (unprotected)** | `remotion/studio/components/useWaveform.ts`, `remotion/studio/studio.css`, `remotion/studio/theme.css`, `remotion/studio/components/video-lane.css`, `lyric-block-lane.css`, `background-effect-lane.css`, `remotion/studio/App.tsx` (`timelineZone` toolbar) | Surgical monochrome polish, 44px mobile touch targets, focus-ring contrast, and debounce hygiene only. |

### 2.2 `useWaveform.ts` Debounce Audit

Inspected `remotion/studio/components/useWaveform.ts` (139 lines):
- Lines 121–133 **already implement** a 220ms `setTimeout` debounce before invoking `sampleTile(src, start, end, controller.signal)`, immediate `setAnalysis(null)` clearing on window change, and `clearTimeout(timer); controller.abort();` cleanup that pauses/detaches the `Audio` element and closes `AudioContext` immediately (`release()`).
- **Phase 7.1 action:** Preserve this proven 220ms debounce + abort architecture (no risky decoder rewrite; only tighten if a real leak/race is reproduced) and add dedicated automated browser verification (`task7-timeline-waveform-e2e.mjs`) proving rapid zoom/pan/resize coalesces decode kickoffs cleanly, never leaks `AudioContext`s, and passes 7-viewport timeline overflow + 44px touch-target checks.

### 2.3 Complete Audit of the 9 Deferred Legacy `Preset chữ` Scripts

`ComposableLyricLine.tsx` (lines 57, 60, 131–132) already emits `data-lyric-preset`, `data-motion-drift`, `data-motion-wipe`, and `data-motion-ink`. All 9 deferred scripts under `remotion/studio/test/` were audited line by line:

| # | Script | Launch mode | Exact stale V1 selectors / assumptions | Non-weakening V2 reconciliation |
|---|---|---|---|---|
| 1 | `timeline-e2e.mjs` | Self-start | L20: `combobox /Preset chữ/` → `'web-match'` | Select `'web-match'` via `Mẫu kiểu chữ` (wait for `data-bootstrap="ready"`). All ruler/scrub/drag/trim/split/snap/undo/mobile assertions unchanged. |
| 2 | `lyric-ux-e2e.mjs` | Self-start | L70: `combobox /Preset chữ/` → `'classic'` | Select `'classic'` via `Mẫu kiểu chữ`. Direct canvas drag, independent trim, undo/redo, and exact-frame MP4 ink check unchanged. |
| 3 | `perspective-studio-e2e.mjs` | Self-start | L37: `combobox /Preset chữ/` → `'classic'` | Select `'classic'` via `Mẫu kiểu chữ`. Keep perspective handle/split/trim/undo checks; record Linux ink-shift baseline behavior transparently without weakening tolerance. |
| 4 | `library-e2e.mjs` | Self-start | L167: `getByLabel('Preset chữ')`; L239: asserts exported JSON `version === 1` | Reconcile L167 → `Mẫu kiểu chữ`, L239 → `version === 2` (canonical V2 project export). Keep all 5 Library categories, collapse, media relink, Web Match, timed background effects, Player stability, and mobile checks unchanged. |
| 5 | `effects-e2e.mjs` | `STUDIO_TEST_URL` (`:4317`) | L22: `effects.getByLabel('Preset chữ')` (plus verify section/reload/V2 JSON expectations) | Reconcile `Preset chữ` → `Mẫu kiểu chữ` (and V2 project JSON `version: 2` round-trip); keep real 120-frame MP4 section overlay verification unchanged. |
| 6 | `whisper-live.mjs` | Self-start | L105: `getByLabel('Preset chữ').inputValue() === 'whisper'` | Reconcile to `Mẫu kiểu chữ` (verify initial default template, hook `[data-whisper-letter]`, V2 JSON save/load, and real MP4 render assertions unchanged). |
| 7 | `drift-only-live.mjs` | Self-start (opt. `STUDIO_TEST_URL`) | L68: `Preset chữ` → `'aurora'`; L71: V1 checkbox `/Trôi nhẹ/` | Reconcile L68 → `Mẫu kiểu chữ` (`'aurora'`), L71 → V2 composable `Chuyển động giữ` (`continuous`) select → `'hold-drift'`. Keep 30-word hold-drift physics assertion and real render unchanged. |
| 8 | `shared-motion-live.mjs` | Self-start (opt. `STUDIO_TEST_URL`) | L48/60/63/66/73/105: `Preset chữ`; L71/77+: V1 `Trôi nhẹ` / `Chữ thấm mực` / `Karaoke` controls | Reconcile controls to V2 `Mẫu kiểu chữ` + V2 composable slot selects (`continuous`, `wordAnim`, `entrance`/`hookEntrance`, line scope `inherit`/`none`). Preserve all `data-motion-drift`, `data-motion-wipe`, `data-motion-ink`, and render assertions. |
| 9 | `web-match-live.mjs` | Self-start | L70–74: `Preset chữ` + old V1 assumption that `option[value="web-match"]` is disabled before audio is attached | Reconcile to `Mẫu kiểu chữ` / `Chiến lược dựng hình` (`web-match` selectable directly in V2; audio readiness gated cleanly in Export dialog). Preserve full iframe frame-by-frame motion parity vs reference web app and real MP4 export. |

---

## 3. Phased Sub-Tasks

### 7.1 — Multi-Track Timeline Polish & Debounced Waveform Verification
1. Audit `App.tsx` `timelineZone` toolbar + `studio.css` / `video-lane.css` / `lyric-block-lane.css` / `background-effect-lane.css` for dark monochrome token consistency, visible focus rings, mobile ≥44px touch targets (≤768px), and zero horizontal overflow across all 7 viewports (320×740 → 1440×900). Apply minimal CSS / toolbar polish only where gaps exist — **zero edits** to the 4 protected lane `.tsx` files or `timeline.mjs`/`waveform.mjs`.
2. Create `remotion/studio/test/task7-timeline-waveform-e2e.mjs` (self-start) verifying:
   - Rapid zoom/pan/panel-resize coalesces `useWaveform.ts` decode kickoffs (220ms debounce + `AbortController` cleanup, zero leaked `AudioContext`s, bars render cleanly after settling).
   - 7-viewport timeline responsiveness (zero document/timeline overflow, ≥44px mobile toolbar targets, Space/T tap guards intact, zero `Player` remount).
3. Gate: `studio:build`, `studio:check` (402/402), `waveform-e2e.mjs`, `task7-timeline-waveform-e2e.mjs`, `workspace-shell-e2e.mjs`, `video-editor-e2e.mjs`, `background-effects-studio-e2e.mjs`, 12/12 frozen preview parity (`maxChannelDelta=0`), and 0 protected drift (`a8396ce..HEAD`).
4. Local commit: `feat(studio): polish timeline chrome and verify debounced waveform (7.1)`.

### 7.2 — Legacy E2E & Live-Script Reconciliation (9 Files)
1. Reconcile the 5 E2E scripts (`timeline-e2e.mjs`, `lyric-ux-e2e.mjs`, `perspective-studio-e2e.mjs`, `library-e2e.mjs`, `effects-e2e.mjs`) and 4 live scripts (`whisper-live.mjs`, `drift-only-live.mjs`, `shared-motion-live.mjs`, `web-match-live.mjs`) per §2.3 without weakening any behavioral, physics, pixel, or MP4 contract assertion.
2. Run each reconciled suite **sequentially** (starting a built local server on a temporary port for `effects-e2e.mjs` via `STUDIO_TEST_URL`, stopping it cleanly afterward), logging every run to `/home/kross/7-2-evidence/`. Document `perspective-studio-e2e.mjs`'s Linux ink-shift result transparently.
3. Local commit: `test(studio): reconcile deferred legacy E2E and live scripts to V2 Inspector (7.2)`.

### 7.3 — Final Studio V2 Integration & Strict BT.709 1080p Master Acceptance
1. Run the complete sequential release-readiness matrix from `remotion/` (logs & MP4s in `/home/kross/7-3-evidence/`):
   - `npm run studio:build` + `npm run studio:check` (`tsc --noEmit` + 402/402 unit tests)
   - All V2 task suites: `export-snapshot.test.mjs` (8/8), `export-snapshot-e2e.mjs`, `task6a1-editor-e2e.mjs`, `task6a2-session-app-e2e.mjs` (11/11), `task6a2-r3-e2e.mjs` (8/8), `task6a2-r4-e2e.mjs`, `task6a3a-project-io-e2e.mjs` (24/24), `task6a3a-r6-e2e.mjs` (13/13), `task6a3b2-export-app-e2e.mjs` (18/18), `task6a3b3-restore-job-e2e.mjs` (14/14), `task6b-inspector-e2e.mjs` (6/6), `task7-timeline-waveform-e2e.mjs`
   - All workspace/timeline/reconciled E2E suites: `workspace-shell-e2e.mjs`, `waveform-e2e.mjs`, `timeline-e2e.mjs`, `lyric-ux-e2e.mjs`, `library-e2e.mjs`, `effects-e2e.mjs`, `background-effects-studio-e2e.mjs`, `media-lifetime-e2e.mjs`, `video-editor-e2e.mjs`
   - Real BT.709 1080p master MP4 exports: `task6a3b2-exports-live.mjs` (4/4), `task6a3b3-reload-live.mjs` (1/1), `export-v2-live.mjs` (3/3) — independently verified via `ffprobe` + H.264 `avcC` SPS VUI `trace_headers` (`full_range=0, p=1, t=1, m=1`) + faststart (`moov < mdat`) + SAR `1:1` + 608px portrait pillarbox + AAC audio + exact frame count
   - 12/12 frozen preview parity (`task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs`, `maxChannelDelta=0`, never regenerate refs)
2. Final 139-path protected-engine integrity audit (`PROTECTED_INTEGRITY.md`) + `SHA256SUMS` manifest.
3. Write `docs/studio-v2-phase-7-report.md` and update `docs/studio-v2-status.md` (§3 Phase 7 row → Complete + §33).
4. Local commit: `docs(studio): record Phase 7 completion and final BT.709 1080p master verification`.

---

## 4. Protected Boundaries (Strict Freeze Carried Forward)

- Canonical 139-path protected inventory: `/home/kross/6a3b1-evidence/protected-paths.txt` (read-only).
- Commit-range verification at every sub-task checkpoint:
  - `git diff a8396ce090186a9fe48e349e08bea9892f362b48..<head> -- $(cat /home/kross/6a3b1-evidence/protected-paths.txt)` must be **empty (0 bytes)**.
  - `git diff --numstat 319bb659aabf08265b2be8b83cea744d618e8fc0..<head> -- $(cat /home/kross/6a3b1-evidence/protected-paths.txt)` must remain strictly `session-v2.mjs` (`+93/−4`), `session-v2.d.mts` (`+15/−0`), and `session.d.mts` (`+1/−1`).
  - `remotion/studio/export-snapshot.mjs` and `.d.mts` remain byte-identical to `3b199e4`.
  - Prior evidence/acceptance/publication directories and `/home/kross/r1-evidence/refs` remain untouched.
- Confirmed-defect rule: if reconciling any legacy script uncovers a genuine defect in a protected module, stop and report reproducible evidence instead of patching a protected path in place.

---

## 5. Verification & Acceptance Criteria

1. All 7.1, 7.2, and 7.3 sequential gates pass with exit 0 (transparently carrying only the documented Linux `perspective-studio-e2e` ink-shift baseline if still reproduced).
2. Zero protected-path drift (`a8396ce..<head>` empty across all 139 paths) and exact cumulative freeze delta since `319bb65`.
3. All 8 real live MP4 exports (4 App exports + 1 live reload-mid-render + 3 `export-v2-live`) satisfy the strict 1920×1080 H.264 / `yuv420p` / BT.709 limited (`avcC` `0,1,1,1`) / SAR `1:1` / faststart / AAC / pillarbox contract.
4. 12/12 frozen preview parity holds (`maxChannelDelta=0`; Web Match tolerance 4 unchanged).
5. Zero horizontal overflow across 320–1440px, ≥44px mobile touch targets, zero `Player` remounts, and clean working tree (`?? node_modules/` only).

---

## 6. Out of Scope & Rollback

- **Out of scope:** New renderer/effect types, schema/storage/migration/export pipeline edits, production deployment, or merging `studio-v2-opencut-ui` into `dev`/`main` (requires separate release/PR authorization after Phase 7 acceptance).
- **Rollback:** Each sub-task (`7.1`, `7.2`, `7.3`) lands as isolated reversible local commits on `studio-v2-opencut-ui`; reverting never touches storage, protected modules, or frozen references.
