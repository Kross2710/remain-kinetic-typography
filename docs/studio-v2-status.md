# REMAIN Studio V2 — Architecture Status & Phase 0 Baseline Report

> **Branch:** `studio-v2-opencut-ui` · **Baseline SHA:** `fd835e8239f93abf7d3676d7dd0793da0fd42026` (`origin/dev`) · **Last Updated:** 2026-12-22

---

## 1. Approved V2-First Architecture Decisions & Mandatory Clarifications

The V2-first Architecture Decision Record is approved under the following canonical product decisions and clarifications:

1. **Canonical Schema (`PROJECT_FILE_VERSION = 2`) & One-Way Migration:**
   - V2 adopts an explicitly versioned `version: 2` project format with **no synchronized legacy `effect` / `cue.effect` / `cue.motion` fallback** and **no V2-to-V1 downgrade requirement**.
   - Existing `version: 1` `.json` files and IndexedDB sessions import cleanly via a pure, one-way `migrateV1ToV2` transform.
2. **Metadata-Only `templateId` (No Template-Name Rendering Logic):**
   - Presets become editable style templates (`classic`, `aurora`, `whisper`, `indie-rnb`, `hk97`, `web-match`).
   - `templateId` is **strictly metadata** for template badge / dirty tracking / reset-to-template.
   - All rendering decisions—including implicit background atmosphere previously gated on `project.effect?.preset === 'whisper'`—must read explicit configuration fields (`backgroundDefaults: { implicitShade: boolean; implicitWhisperAtmosphere: boolean }`), never `templateId`.
   - Applying a template initializes typography, appearance, layout, stage/effect slots, and `backgroundDefaults`, while subsequent edits remain completely independent.
3. **Rendering Strategies & Unified Composable Renderer:**
   - `strategy: 'native' | 'web-match'` preserves the existing `WebMatch` sandboxed iframe strategy separately from the native Remotion renderer.
   - All native rendering converges on one unified `ComposableLyricLine` + stage container pipeline, retiring the `LyricLine` vs. `WhisperLine` split and removing `opacityOnlyPreset()` / preset-name restrictions once Phase 2 equivalence is independently verified.
   - Existing cinematic fonts (`cormorant`, `times`), Vietnamese font support, perspective, and clip attachments are preserved.
4. **Effect Slot & Inheritance Semantics (Renderer = Inspector):**
   - Project defaults (`project.style`) and sparse per-line overrides (`cue.styleOverride`) are supported across independent typography, appearance, layout, and animation modules (`stage`, `entrance`, `hookEntrance`, `exit`, `wordAnim`, `continuous`).
   - Effect slots are atomic discriminated unions. **Complete slot definitions** in `ProjectStyle` are distinct from **slot override types** in `CueStyleOverride`:
     - Different effect `id`s replace the entire slot atomically using registry defaults for the new `id` (never inheriting incompatible parameters from the previous `id`).
     - Same-`id` overrides inherit omitted parameters from the project slot.
     - Explicit disable (`{ id: 'none' }` or `hookEntrance: null`) is strictly distinct from inherited (`undefined`).
   - Both `ComposableLyricLine` and the Inspector UI consume the exact same pure resolver (`resolveCueStyle`) and compatibility evaluator (`evaluateStyleDiagnostics`).
5. **Protected Export Pipeline & Minimal Phase 1B Server Boundary Audit:**
   - The export server, FFmpeg BT.709 1080p master pipeline, strict metadata & H.264 `avcC` SPS/VUI validation, expected audio validation, cancellation, monotonic deadlines, atomic publication, and single-use download ownership remain protected and unchanged in scope.
   - Phase 1B will explicitly audit `server.mjs:166` (`project.effect?.preset === 'web-match'`) alongside `validateProject` so server invariants do not rely solely on client normalization.
6. **Isolated `remain-studio-v2` IndexedDB Storage:**
   - V2 uses an isolated `remain-studio-v2` (`DB_VERSION = 1`) IndexedDB database, leaving legacy `remain-studio` untouched so V1 rollback opens, edits, autosaves, and orphan pruning cannot destroy V2 data.
   - First-run V1-to-V2 IndexedDB migration must be: **read-only** against `remain-studio`, **retry-safe**, **idempotent**, **safe across interruption and reload**, **safe under `QuotaExceededError`**, **explicit about missing media and relinking**, **non-destructive** (archiving a raw `legacy-v1-backup` snapshot), and must **never** delete V1 data automatically.
7. **OpenCut-Inspired Monochrome UI:**
   - 4-zone resizable desktop workspace (`Library`, `Preview`, contextual collapsible `Inspector`, `Timeline`), dark monochrome surface system, white (`#F4F4F5`) primary CTAs, native `system-ui` and `ui-monospace`, preserving the lyric-sync workflow.
8. **Verification Standards:**
   - Visual equivalence of all 5 native templates + `WebMatch`, preservation of all valid legacy shared-motion combinations, and rollback/storage isolation are **acceptance targets** that remain unproven until verified by Phase 1B/2A/2B automated tests.
   - All **7 retired V1 test files** whose assertions test obsolete V1 schema/blacklist contracts (`effects.test.mjs`, `shared-motion.test.mjs`, `effects-types.test.ts`, `timeline.test.mjs`, `editor.test.mjs`, `web-match.test.mjs`, `whisper.test.mjs`) will be explicitly tracked and replaced with equivalent V2 contract assertions without weakening unrelated coverage.

---

## 2. Phase 0 Baseline Verification Report

### 2.1 Git & Worktree Verification

- **Origin (`refs/heads/dev`):** `fd835e8239f93abf7d3676d7dd0793da0fd42026`
- **Local Branch:** `studio-v2-opencut-ui` at baseline `fd835e8239f93abf7d3676d7dd0793da0fd42026`
- **Isolated Worktree:** `/Users/hungvu/.t3/worktrees/remain-kinetic-typography/studio-v2-opencut-ui-7a13dccd0e531362`
- **Existing Worktrees Preserved Untouched:** `studio-1080p-master` (`e63d7fc`), `studio-r4-renderer` (`4fbe7bd`), `studio-cinema-final` (`17eee10`), `studio-cinema-integration` (`84a0d23`).

### 2.2 Host Environment & Toolchain

- **OS / Architecture:** `macOS 27.2.1` (`BuildVersion: 26B131`), `arm64`
- **Node / npm:** `v24.14.0` / `11.9.0`
- **FFmpeg / ffprobe:** `ffmpeg version 9.1` / `ffprobe version 9.1` (Apple clang 21.0.0; `scale` filter supports `reset_sar`)
- **Remotion Headless Chromium:** `Chromium 158.0.8127.2` (`node_modules/.remotion/chrome-headless-shell/mac-arm64/chrome-headless-shell-mac-arm64/chrome-headless-shell`)
- **Python / FontTools:** `/opt/homebrew/bin/python3` present **without** `fontTools` installed (`ModuleNotFoundError: No module named 'fontTools'`).

### 2.3 Baseline Build & Standard Test Suite

Run from `remotion/` after clean `npm ci` (`380` packages added):

| Command | Result | Details |
|---|---|---|
| `npm run studio:build` | **PASS** | Vite `7.3.8` built `2326` modules in `1.10s` (`dist/assets/index-D9vZObMB.js` `824.70 kB`; expected Vite >500 kB chunk-size advisory). |
| `npm run studio:check` | **PASS** | `tsc --noEmit` exited `0`; `node --test studio/test/*.test.mjs` passed **318 / 318** (`0` failed, `0` skipped, `0` cancelled, `0` todo) in `26.21s`. |

### 2.4 Complete Inventory of `remotion/studio/test/` (80 Files)

1. **Standard Node & Type Tests (27 files — executed by `npm run studio:check`):**
   - Pure unit/model suites (21): `attached-cue-edits.test.mjs`, `background-effects.test.mjs`, `beat.test.mjs`, `cue-fade.test.mjs`, `editor.test.mjs`, `effects.test.mjs`, `eta.test.mjs`, `lyric-attachment.test.mjs`, `lyric-blocks.test.mjs`, `media-progress.test.mjs`, `perspective.test.mjs`, `project.test.mjs`, `session.test.mjs`, `shared-motion.test.mjs`, `strict-metadata.test.mjs` (`[ffmpeg]`), `timeline.test.mjs`, `video-editor-model.test.mjs`, `video-track.test.mjs`, `waveform.test.mjs`, `web-match.test.mjs`, `whisper.test.mjs`.
   - Server/master integration suites (5): `color-master.test.mjs`, `deadline.test.mjs`, `master.test.mjs`, `p3-progress.test.mjs`, `server.test.mjs` (all self-start `startStudioServer` + `[ffmpeg]`; `server.test.mjs` also supports `STUDIO_TEST_URL` and invokes `@remotion/bundler`).
   - Type contract test (1): `effects-types.test.ts` (verified via `tsc --noEmit`).
2. **Studio Browser E2E Suites (15 files — `playwright-core` + Chromium):**
   - **Require running server (`STUDIO_TEST_URL`, default `http://127.0.0.1:4317`):** `e2e.mjs`, `effects-e2e.mjs`, `media-e2e.mjs`, `progress-ui.mjs`, `session-e2e.mjs`, `workspace-e2e.mjs` (`STUDIO_WORKSPACE_SHOTS` optional).
   - **Self-starting (`startStudioServer`):** `background-effects-studio-e2e.mjs`, `legacy-media-e2e.mjs` (also reads `STUDIO_TEST_URL`), `lyric-ux-e2e.mjs`, `media-lifetime-e2e.mjs`, `perspective-studio-e2e.mjs`, `session-edge-e2e.mjs`, `timeline-e2e.mjs`, `video-editor-e2e.mjs`, `waveform-e2e.mjs`.
3. **Isolated Component Fixture Browser Tests (5 files + 8 `.jsx`/`.tsx` fixtures):**
   - `background-effect-lane-e2e.mjs`, `lyric-lane-e2e.mjs`, `perspective-e2e.mjs`, `preview-lyric-e2e.mjs`, `video-lane-e2e.mjs`.
4. **Live Remotion Render, Parity, Font & Diagnostic Scripts (23 files + 2 `.md` evidence logs):**
   - Live render/parity (18 `*-live.mjs`): `drift-only-live.mjs`*, `drift-transition-live.mjs`*, `edited-scene-live.mjs`, `effects-bugbot-live.mjs`, `gpu-live.mjs`, `lyric-plane-live.mjs`, `mixed-flow-live.mjs`, `p1-fades-live.mjs`, `p1-font-failures-live.mjs`, `p1-font-lifecycle-live.mjs`, `p2-motion-live.mjs`, `progress-live.mjs`, `segment-fonts-live.mjs`, `shared-motion-live.mjs`*, `video-source-parity-live.mjs`, `video-track-live.mjs`, `web-match-live.mjs`, `whisper-live.mjs`. (* = optionally honors `STUDIO_TEST_URL`, otherwise self-starts `startStudioServer`.)
   - Diagnostic helpers (5): `verify-glyphs.mjs` (requires `FONTTOOLS_PYTHON` with `fontTools` + `p1-font-cmap.py`), `verify-preview.mjs`, `p1-analyze-attachment.mjs`, `p1-browser.mjs`, `p1-font-cmap.py`.
   - Evidence records (2): `p1-evidence.md`, `t07-color-evidence.md`.

### 2.5 Environment-Dependent Baseline Observations & Limitations

- **`verify-glyphs.mjs` prerequisite:** Requires `FONTTOOLS_PYTHON` pointing to a Python environment with `fontTools` installed; the default macOS Homebrew Python on this host lacks `fontTools`.
- **macOS vs. Linux FFmpeg behavior (recorded in `docs/studio-round-5a-renderer-verification.md` & `docs/studio-round-6-remediation-status.md`):**
  - Local macOS `ffmpeg 9.1` supports `scale=reset_sar`, whereas older Linux FFmpeg builds (e.g. `7.1.5`) do not.
  - Round 5A previously observed macOS FFmpeg signaling `sRGB` transfer characteristics on some direct probe exports, whereas Round 6 Linux verification with FFmpeg `9.1` passed strict BT.709/AVC `(1,1,1,0)` validation.
  - Round 6 also noted minor platform variance (`2px` mixed-Flow ink mask shift and shortest HK97 fade threshold on Debian vs macOS) plus a known pre-existing session-reset attachment follow-up.
- **Shared Vite Dev WebSocket port:** Parallel execution of dev-mode browser scripts can collide on Vite's HMR port; run dev-mode scripts sequentially or against a built `node studio/server.mjs` instance.

### 2.6 Baseline Browser Verification & Screenshots Captured

Executed against a temporary built server (`PORT=4319 node studio/server.mjs`, cleanly stopped afterward):

- `workspace-e2e.mjs`: **PASS** (5 inspector tabs, focus/Space/Enter tap guarding, 1366×768 & 1440×900 single-viewport bounds + 9:16/16:9 aspect ratio, tap sync, Undo/Redo).
- `timeline-e2e.mjs`: **PASS** (click/drag/keyboard scrubbing, shared pan, offscreen cues, fit, mobile layout).
- `effects-e2e.mjs`: **PASS** (presets, line override, word emphasis, section seek/toggle, project reload, mobile 320px layout, and real 120-frame MP4 section overlay verification).

Captured baseline PNGs (stored outside git in the conversation scratch directory `.../scratch/phase0-screenshots/`):
- `1366-tall.png`, `1366-wide.png`, `1440-tall.png`, `1440-wide.png` (from `workspace-e2e.mjs`)
- `desktop-1440x900-sync.png` (1440×900, 9:16 default `Canh từ` tab)
- `desktop-1440x900-effects-wide.png` (1440×900, 16:9 `Hiệu ứng` tab)
- `desktop-1440x900-export-dialog.png` (1440×900, Export dialog)
- `mobile-375x812-main.png` (375×812 full-page stacked mobile view)
- `mobile-320x740-export-dialog.png` (320×740 mobile export dialog)

### 2.7 Structural Extraction Conclusion & Protected-File Audit

- **No source files extracted or modified in Phase 0:** Existing domain panels (`LyricSyncPanel`, `EffectsPanel`, `TimelineTracks`, `VideoLane`, `LyricBlockLane`, `BackgroundEffectLane`, `PerspectiveEditor`, `PreviewLyric`, and `components/ui/*`) are already cleanly separated. Render-job and IndexedDB session lifecycles remain untouched, and extracting inline JSX from `App.tsx` ahead of Phase 1B state changes and Phase 4–5 OpenCut dock components would introduce unused abstractions without benefit.
- **Protected files diff (`git diff fd835e8239f93abf7d3676d7dd0793da0fd42026 -- remotion/`):** Empty (`0` changes across `Scene.tsx`, `effects.mjs`, `project.mjs`, `session.mjs`, `server.mjs`, `master-avc.mjs`, fonts, and all 318 baseline tests).

---

## 3. V2 Roadmap Tracker

| Phase | Description | Status |
|---|---|---|
| **Phase 0** | Baseline verification, test inventory, screenshots, and Phase 1A plan | **Complete** |
| **Phase 1A** | Pure composable style registry, templates, font capabilities, and resolver | **Complete** (amended in `8585b93`) — [studio-v2-phase-1a-plan.md](./studio-v2-phase-1a-plan.md) |
| **Phase 1B.1** | Canonical `version: 2` schema, serialization, one-way V1 migration, server audit | **Complete** |
| **Phase 1B.2** | Isolated `remain-studio-v2` IndexedDB, crash/quota-safe V1 import, V2 Undo/Redo | **Complete** (`51bb4f2` + Commit 2) — [studio-v2-phase-1b2-plan.md](./studio-v2-phase-1b2-plan.md) |
| **Phase 2A** | Unified native composable renderer (`ComposableLyricLine`), V1/V2 `Scene` dispatch, V2 `server.mjs` boundary | **Complete** (`503a039`, `f921170`, `3459177`, `5e0adc7`) — [studio-v2-phase-2a-plan.md](./studio-v2-phase-2a-plan.md) |
| **Phase 2B** | Independent renderer acceptance review (`472e222` -> conditional approval for Phase 3) | **Complete** — [studio-v2-phase-2b-plan.md](./studio-v2-phase-2b-plan.md) |
| **Phase 2C** | Targeted remediation of Phase 2B findings F1–F5 (`2867847`, `687ac27`, `786b379`) | **Complete** |
| **Phase 3** | Dark monochrome tokens (`theme.css`, No-Preflight), `react-resizable-panels`, collapsible primitives | **Complete** (`d84b7fb`) |
| **Phase 4** | OpenCut-inspired 4-zone resizable shell & compact TopBar | **Complete** (`2ebe188`) — [studio-v2-phase-4-report.md](./studio-v2-phase-4-report.md) · [studio-v2-phase-4-plan.md](./studio-v2-phase-4-plan.md) |
| **Phase 5** | Left Library dock — Media, Lyrics, Templates, Effects, Project (five categories; V1 backup export withheld per authorization) | **Complete** (`771f460`) — [studio-v2-phase-5-report.md](./studio-v2-phase-5-report.md) · [studio-v2-phase-5-plan.md](./studio-v2-phase-5-plan.md) |
| **Phase 6A.1** | Canonical V2 editor + preview behind an isolated dev path | **Complete** (`7a55be3`) — [studio-v2-task-6a1-report.md](./studio-v2-task-6a1-report.md) |
| **Phase 6A.2** | Ordinary-runtime V2 activation, gated V1→V2 migration consent, isolated session persistence | **Complete** (`b9e141f`) — [studio-v2-task-6a2-report.md](./studio-v2-task-6a2-report.md) · R1–R4 in §§14–17; independent acceptance pending |
| **Phase 6A.3** | Project-file import/export and MP4 integration in the ordinary runtime | **Blocked pending targeted R4 acceptance** — [studio-v2-phase-6a-plan.md](./studio-v2-phase-6a-plan.md) |
| **Phase 6B** | Center Preview & Contextual Collapsible Composable Inspector | Pending |
| **Phase 7** | Multi-track Timeline polish, debounced waveform, E2E updates, and final BT.709 1080p master verification | Pending |

---

## 4. Phase 1A Completion Report (Pure Style Registry & Resolution)

Phase 1A implemented the pure ESM runtime modules, matching `.d.mts` TypeScript contracts, and automated tests without altering any active runtime code path or legacy behavior:

- **Runtime & Type Modules (`remotion/studio/`):**
  - `font-capabilities.mjs` + `font-capabilities.d.mts`: Canonical font capability registry (`serif`, `sans`, `mono`, `cormorant`, `times`), bundled italic-only descriptors matching `Scene.tsx`, and `resolveFontCapability`.
  - `effect-registry.mjs` + `effect-registry.d.mts`: Discriminated `StageSlot`, `EntranceSlot`, `ExitSlot`, `WordAnimSlot`, `ContinuousSlot`, strict partial `SlotOverride<T>`, bounds-validated slot builders (`createCompleteSlot`, `buildCompleteSlot`, `validateCompleteSlot`, `validateSlotOverride`), `DEFAULT_BACKGROUND_CONFIG`, and `validateBackgroundDefaults`.
  - `style-templates.mjs` + `style-templates.d.mts`: Deeply frozen `STYLE_TEMPLATES` (`classic`, `aurora`, `whisper`, `indie-rnb`, `hk97`, `web-match`) with explicit `backgroundDefaults`, `cloneStyle`, `cloneTemplateStyle`, `validateProjectStyle`, and `isTemplateCustomized`.
  - `style-resolve.mjs` + `style-resolve.d.mts`: Pure `resolveSlot`, `resolveHookEntrance`, `resolveCueStyle`, `validateCueStyleOverride`, `diffStyleToOverride`, and `resetOverridePath`, emitting shared compatibility flags and diagnostics (`WEB_MATCH_STRATEGY`, `FONT_ITALIC_ONLY`, `FLOW_AUTO_PINNED`, `TIMING_OVERRIDES_STAGE_HISTORY`, `STAGE_SUPERSEDES_TRAIL`, `INK_REQUIRES_HOOK`, `WORD_EMPHASIS_INACTIVE`) without branching on `templateId`.
- **Unit & Compile-Time Type Tests (`remotion/studio/test/`):**
  - `style-templates.test.mjs`, `effect-registry.test.mjs`, `style-resolve.test.mjs`, and `style-types.test.ts` (with `@ts-expect-error` assertions on `SlotOverride` and `CueStyleOverride`).
- **Step 0 Contract Discrepancies Resolved in Commit `8585b93`:**
  1. `hold-drift` default `amountEm` corrected from `0.12` to `-0.18` (matching `shared-motion.mjs:10`, upward float over 6s smoothstep).
  2. `karaoke-wipe` `ownedChannels` narrowed to `['grapheme-color']` and `ink-reveal` / `whisper-grapheme` `ownedChannels` narrowed to `['grapheme-opacity', 'grapheme-blur']` so `karaoke-wipe` composes cleanly on top of grapheme entrances without channel ownership conflict (`SharedTextMotion.tsx:31-33`, `Whisper.tsx:53`).
  3. Three-way `hookEntrance` contract enforced across `resolveHookEntrance`, `resolveCueStyle`, `diffStyleToOverride`, and `isTemplateCustomized`: `undefined` inherits project hook entrance; `null` removes inherited hook entrance so hook cues fall back to normal `entrance`; `{ id: 'none' }` explicitly plays no entrance on hook cues (`hookEntranceApplied: true`, `effective.entrance = { id: 'none' }`).

---

## 5. Phase 1B.1 Completion Report & Server Schema-Boundary Audit

Phase 1B.1 added canonical `version: 2` validation/serialization (`remotion/studio/project-v2.mjs` + `.d.mts`) and pure one-way V1-to-V2 migration (`remotion/studio/migrate-v1-to-v2.mjs` + `.d.mts`), keeping V1 runtime and storage completely untouched and unactivated:

- **Canonical V2 Contract & Serialization (`project-v2.mjs`):**
  - Requires `version: 2` and validated `style: ProjectStyle`; rejects legacy `effect`/`motion` shadow fields on both project and cue objects, unknown properties, project-only keys inside `cue.styleOverride`, and unsupported versions (`version !== 2`).
  - Preserves all non-style domains (`width`, `height`, `durationInFrames`, `videoTrack`, `videoDurationInFrames`, `backgroundEffects` omission vs `[]` vs clips, `renderRange`, `sections`, `showSections`, `hook`, `words` with `confirmed`/`emphasis`, `perspective`, `attachment`, `timing`) and tri-state `media` (`undefined` omitted, `null` removed, `string` filename).
- **Deterministic One-Way V1->V2 Migration (`migrate-v1-to-v2.mjs`):**
  - Validates V1 input via baseline `validateProject` before migrating, returns `{ project, v1Snapshot, warnings }`, and leaves caller objects untouched.
  - Preserves intentional ownership: full legacy `cue.effect` snapshots become complete per-line `styleOverride` objects (with `flowParticipation: 'pinned'` on `indie-rnb`/`hk97`), whereas `cue.motion`-only overrides stay sparse (`effects.*` only) so unrelated project edits propagate cleanly.
  - Maps stale cinematic `motion` flags, `web-match` motion flags, `whisper` drift ignore semantics, and pixel `letterSpacing > 0` conversions with explicit warning codes (`MIGRATION_WARNING_CODES`).
- **Server & Renderer Schema-Boundary Audit (Phase 2A Integration Prerequisites):**
  - `remotion/studio/server.mjs:138` currently calls `validateProject(JSON.parse(rawProject))` directly (`POST /api/render`), which is V1-only and would ignore/strip V2 `style` and `cue.styleOverride`.
  - `remotion/studio/server.mjs:166` checks `project.effect?.preset === 'web-match'` when trimming cues after `videoTrackFrames(project.videoTrack) < project.durationInFrames`; under V2 this boundary must check `project.style.strategy === 'web-match'` on server-validated `ProjectV2`.
  - `expectedExportAudio` (`server.mjs:361-382`), `mediaEndSeconds` (`server.mjs:742-745`), video-track clip asset prep (`server.mjs:155-198`, `752-780`, `955-962`), `renderRange` worker slicing (`server.mjs:977-983`, `1421-1442`), `master-avc.mjs` (zero project references), and `WebMatch.tsx` / `web-match.ts` read only canonical timing/track/media/cue geometry and remain unchanged in V2, provided the server dispatches strict V1/V2 validation at upload rather than trusting client normalization.
  - `remotion/studio/Scene.tsx` (`139-141`, `151-160`, `169-170`, `188-200`, `217-232`, `247`) and `render-entry.tsx` currently read `project.effect` and `cue.effect`; Phase 2A will route V2 projects through `resolveCueStyle` and `backgroundDefaults` while keeping V1 render parity verified first.

---

## 6. Phase 1B.2 Completion Report (V2 Editor History & Isolated Storage)

Phase 1B.2 delivered independently tested V2 Undo/Redo history (`editor-v2.mjs`), version-aware file loading (`parseAnyProjectFile`), and isolated `remain-studio-v2` IndexedDB persistence with read-only V1 session import (`session-v2.mjs`), without activating V2 in `App.tsx`, `Scene.tsx`, or `server.mjs`:

- **V2 Editor History & Version-Aware Loading (`editor-v2.mjs` + `.d.mts`):**
  - Stores deeply frozen `ProjectV2` snapshots (`HISTORY_LIMIT = 100`) preserving styles, sparse `styleOverride` maps, explicit `{ id: 'none' }` vs `hookEntrance: null`, dimensions, lyrics, `videoTrack`, `backgroundEffects`, `renderRange`, `sections`, `perspective`, `attachment`, and `timing`, with zero media `Blob` duplication.
  - Supports template application (`preserveLineOverrides`), `resetProjectToTemplate`, atomic cross-ID slot replacement (`updateProjectStyle`, `updateCueStyleOverride`), `resetCueOverridePath`, `resetCueStyle`, no-op reference equality, redo invalidation, and `parseAnyProjectFile` (`v1 -> migrateV1ToV2`, `v2 -> parseProjectFileV2`, unsupported versions rejected).
- **Isolated `remain-studio-v2` Session Persistence (`session-v2.mjs` + `.d.mts`):**
  - Keeps `remain-studio` untouched: absent V1 discovery uses `indexedDB.databases()` with an `onupgradeneeded` (`oldVersion === 0`) transaction-abort fallback so no blank V1 DB is ever created; V1 sessions and Blobs are read strictly via `'readonly'` transactions.
  - Persists `legacy-v1-backup` and explicit `migration-state` (`completed`, `completed-metadata-only`, `no-legacy-session`, `reset-cleared`) in `remain-studio-v2`, verifying post-commit loadability before returning success.
  - Serializes multi-tab races via in-transaction IndexedDB CAS rechecks, preserves filenames and V1 data on `QuotaExceededError` (supporting `allowMediaRetry`), reports missing media explicitly, prevents stale V1 re-import after `clearSessionV2`, and keeps V1/V2 orphan pruning completely isolated.

---

## 7. Phase 2A Completion Report (Unified Native Composable Renderer & Server Boundary)

Phase 2A implemented the unified native composable renderer, isolated V2 Remotion preview harness, and strict `version: 2` server upload validation while keeping the active `App.tsx` V1 UI runtime and all protected export/color/media modules untouched:

- **Step 0 — Metadata-Only Migration Retry Guards (`503a039`, `remotion/studio/session-v2.mjs`, `remotion/studio/test/session-v2.test.mjs`):**
  - Updated `isRetryFlow` in `migrateV1SessionToV2` to inspect active `targetProject.media` filenames, `targetClipNames`, and existing IndexedDB media/clip blobs before copying legacy V1 bytes, preventing stale V1 media from overwriting user-replaced audio, explicitly removed (`null`) audio/video, relinked/renamed clips, or deleted clips.
  - Preserved concurrent-winner rejection (`skipped-concurrent-winner`) via CAS `writeId` checking across retry transactions.
- **Task 1 — Pre-Edit Baseline V1 Reference Capture (`remotion/studio/test/phase2a-capture-baseline.mjs`):**
  - Captured **27** synthetic V1 PNG reference frames (`classic`, `aurora`, `whisper`, `indie-rnb`, `hk97`, `web-match`, portrait `720x1280` & landscape `1280x720`, Vietnamese italics, mixed Flow + pinned lines, shared motions, perspective + attached cue, short compressed fade, clipped `renderRange`) via unmodified `Scene.tsx` + `@remotion/renderer@4.0.540` (`Chromium 158.0.8127.2`, `Node v24.14.0`, `ffmpeg 9.1`) prior to modifying `Scene.tsx`.
- **Tasks 2–6 & 8 — Unified Composable Renderer, Scene Dispatch & Preview Harness (`f921170` + `3459177`):**
  - `remotion/studio/composable-motion.mjs` + `.d.mts` & `remotion/studio/components/ComposableLyricLine.tsx`: Evaluates typography, appearance, layout, `fade-in`/`fade-out` (`cueFade`), entrance (`classic-rise`, `aurora-rise`, `whisper-rise`, `whisper-grapheme`, `web-entry`, `ink-reveal`, `none`), `aurora-trail` outgoing exit composition, word animations (`classic-snap`, `aurora-smooth`, `whisper-soft`, `karaoke-wipe`, `none`), and continuous drift (`hold-drift`, `whisper-drift`, `none`) strictly from `resolveCueStyle` with **zero `templateId` rendering reads** and single-weight bundled font faux-bold protection (`cormorant` `500`, `times` `400`).
  - `remotion/studio/Scene.tsx` (+ `web-match.ts`): Dispatches `isProjectV2(project)` cleanly between untouched `SceneV1` and `SceneV2`, loading bundled fonts via `FONT_CAPABILITIES`, gating `RequireLyricFont` on visibility + `renderRange`, rendering explicit `backgroundDefaults`, passing `WebMatch` strategy through unmodified, and preserving stage history (`SharedLyricFlow`, `WhisperPast`, `aurora-trail`, `pinned`, `perspective`, and attached `sceneCues`).
  - `remotion/studio/test/v2-preview-fixture.tsx`, `v2-browser.mjs`, `composable-renderer.test.mjs`: Added isolated V2 Player browser harness and unit suite (fixed `wordColor` suppression on grapheme entrances without `karaoke-wipe` in `3459177`).
- **Task 7 — Server Schema Boundary (`5e0adc7`, `remotion/studio/server.mjs`, `remotion/studio/test/server-v2.test.mjs`):**
  - Updated `POST /api/render` upload validation to dispatch strictly by explicit `version` (`version === 2 -> validateProjectV2` with zero V1 fallback; `undefined | 1 -> validateProject`; others -> HTTP `400`) and check `project.style.strategy === 'web-match'` on `videoTrack` cue clipping.
- **Verification Summary (all run after final code edit):**
  - `npm run studio:check`: `tsc --noEmit` + **368 / 368** Node tests passed (`0` failed, `0` skipped).
  - `npm run studio:build`: Vite `7.3.8` built `2332` modules in `1.24s`.
  - `composable-renderer-live.mjs`: **17 / 17** live DOM/pixel assertions passed across all 15 cross-template matrix scenarios; preliminary V1-vs-V2 `renderStill` comparison achieved **26 / 27** exact `0`-pixel RGB matches (`diffPx = 0`, `maxDelta = 0` across all 25 native frames + portrait `web-match`, and `maxDelta = 3`, `meanAbsDelta = 0.0614` on `web-match-landscape` from untouched `WebMatch` filter/grain gradient dithering).
  - `export-v2-live.mjs`: **3 / 3** real worker `POST /api/render` V2 MP4 exports passed strict `assertIs1080Master({ strict: true })` (`1920x1080`, `h264`, `yuv420p`, `bt709/bt709/bt709`, audio/silent stream verification, `renderRange` clipping, single-use download `404` cleanup).
  - Baseline V1 regressions (`p1-fades-live`, `mixed-flow-live`, `drift-transition-live`, `segment-fonts-live`, `p2-motion-live`, `session-v2-browser-e2e`, `timeline-e2e`): all **PASS**.
  - Protected files (`master-avc.mjs`, `App.tsx`, `session.mjs`, `project.mjs`, `effects.mjs`, `EffectsPanel.tsx`, `package.json`): **0** modifications.

---

## 8. Phase 2C Completion Report (Targeted Renderer Remediation F1–F5)

Phase 2C resolved all five confirmed findings (`F1`–`F5`) from the independent Phase 2B acceptance review starting from `472e2224827d456a73a6404b213f951ce6841660`, leaving `App.tsx` V1 runtime, `SceneV1`, and all protected export/color/media modules untouched:

- **F1 & F2 — Stage History Participation & Mixed Trail Durations (`2867847`, `Scene.tsx`, `style-resolve.mjs`, `style-resolve.d.mts`, `composable-motion.mjs`, `composable-motion.d.mts`):**
  - Added `effective.participatesInStageHistory` to `resolveCueStyle` so Flow exclusion remains strictly scoped to `lyric-flow` (`bottom`, `pinned`), while `whisper-stack` supports `layout.position: 'bottom'` and treats explicit `flowParticipation: 'pinned'` and `exit: 'fade-out'` as explicit stage-history opt-outs. Added `alignWhisperPastCue` in `SceneV2` so bottom and mixed-position `WhisperPast` history rows align cleanly above the active cue without clipping, overlap, or perturbing perspective/centered Whisper parity.
  - Replaced the inline early-`break` outgoing scan in `SceneV2` with `collectAuroraTrailOutgoing` backed by `EFFECT_REGISTRY.exit['aurora-trail'].paramBounds.duration.max` (`2s`), ensuring short per-line `aurora-trail` durations never truncate longer still-active predecessor trails.
- **F3 & F4 — Generalized `whisper-grapheme` & `karaoke-wipe.emphasisTiming` (`687ac27`, `effect-registry.mjs`, `effect-registry.d.mts`, `composable-motion.mjs`, `migrate-v1-to-v2.mjs`):**
  - Removed the `requiresHook` restriction on `whisper-grapheme` so selecting `whisper-grapheme` directly in `effects.entrance` animates ordinary non-hook cues cleanly, while keeping Whisper's `hookEntrance` conditional on `cue.hook === true` (`hookEntrance: null` -> fallback to `entrance`; `{ id: 'none' }` -> disabled) and keeping `ink-reveal` hook-gated with `INK_REQUIRES_HOOK`.
  - Added `emphasisTiming: 'active' | 'always'` (`KARAOKE_EMPHASIS_TIMINGS`) to `karaoke-wipe` (`WordAnimSlot`) with documented V2 default `'active'` and pre-release `defaultNormalizedParams: ['emphasisTiming']` hydration in `validateCompleteSlot` (keeping `validateSlotOverride` sparse so same-ID overrides inherit project `emphasisTiming`). Updated `migrate-v1-to-v2.mjs` (both `buildWordAnimFromV1` and `buildMotionOnlyOverride`) to migrate legacy `aurora+wipe` and `whisper+wipe` to `'always'` and `classic+wipe` to `'active'`, with zero `templateId` rendering reads and full single-weight bundled font faux-bold protection.
- **F5 — Eligible Missing Media Pre-Flight Quota Estimation (`786b379`, `session-v2.mjs`):**
  - Extracted shared `isRetryCandidateEligible` across both pre-flight `estimateQuota` filtering (`canRetryMetadata`) and authoritative Phase 4 in-transaction loops, ensuring deleted clips, explicit `null` removals, filename replacements, and existing V2 blobs are excluded from pre-flight quota checks without relaxing any CAS `writeId` or isolation guarantees.
- **Verification Summary (run after final code edit):**
  - `npm run studio:check`: `tsc --noEmit` + **374 / 374** Node tests passed (`0` failed, `0` skipped).
  - `npm run studio:build`: Vite `7.3.8` built `2332` modules in `1.30s`.
  - `composable-renderer-live.mjs`: **19 / 19** live DOM/rect/pixel assertions passed + **25 / 25** native reference frames `0px` diff (`web-match-portrait` & `web-match-landscape` within known pre-existing WebMatch `<=3` LSB dark aurora dithering).
  - Independent F1–F5 re-verification (`verify-f1-f5.mjs`): F1 bottom Whisper history (`2` rows above active `alignSelf: end`) & corrupt-font segment gating passed; F2 3-cue mixed Aurora Trail (`1` outgoing at `f=39`) & corrupt-font segment gating passed; F3 direct non-hook `whisper-grapheme` (`21` animated letters) passed; F4 `fd835e8` V1-vs-V2 `extra-aurora-wipe-upcoming-emphasis`, `extra-whisper-wipe-upcoming-emphasis`, and `classic+wipe` matched **`0` differing pixels** (`maxDelta = 0`); F5 Chromium IndexedDB retry saw `seenKeys = ['clip:c1']` and restored `c1` under tight quota while leaving deleted `c2`, `video: null`, and `remain-studio` untouched.
  - Regression & live export suites: `mixed-flow-live.mjs`, `drift-transition-live.mjs`, `segment-fonts-live.mjs` (**16/16**), `p1-fades-live.mjs`, `session-v2-browser-e2e.mjs`, and `export-v2-live.mjs` (**3/3** strict `1920x1080` BT.709 MP4s) all **PASS**.
  - Protected files (`fd835e8..HEAD`): `master-avc.mjs`, `App.tsx`, `session.mjs`, `project.mjs`, `effects.mjs`, `EffectsPanel.tsx`, `WebMatch.tsx`, `render-entry.tsx`, `package.json`, `package-lock.json` (**0** changes); `server.mjs` & `web-match.ts` unchanged since `472e222`.
- **F5a Final Storage Hotfix (`session-v2.mjs`, `session-v2.test.mjs`, `session-v2-browser-e2e.mjs`):**
  - **Root cause:** When `estimateQuota` legitimately returned `{ sufficient: false }` during a metadata-only media retry (`allowMediaRetry: true`), `commitMigration(true)` executed directly before `capturedRetryBaseWriteId` had been populated, causing `(existingSession?.writeId ?? null) !== undefined` to return a false `skipped-concurrent-winner` and leaving stale `failedKinds` / `failedClipIds` behind.
  - **Fix:** Guarded `capturedRetryBaseWriteId` fallback in `session-v2.mjs` (`metadataOnly && capturedRetryBaseWriteId !== undefined ? capturedRetryBaseWriteId : expectedRetryWriteId !== undefined ? expectedRetryWriteId : initialPhase1WriteId`), preserving all CAS `writeId` checks for both pre-flight and commit-time `QuotaExceededError` fallbacks.
  - **Verification:** `11 / 11` tests in `session-v2.test.mjs` (`F5a` unit suite covering genuine insufficient quota, updated `failedKinds`/`failedClipIds`, intact V2/V1 data, subsequent sufficient-quota recovery, concurrent writers during `estimateQuota`, and commit-time `QuotaExceededError` fallback with & without race), Chromium `session-v2-browser-e2e.mjs`, `npm run studio:check` (`tsc --noEmit` + **375 / 375** Node tests), and `npm run studio:build` (`2332` modules in `1.26s`) all **PASS**. All renderer, schema, and export pipeline files remain untouched since `0fee640c468f2d6dc736e7e7ce0f0462a6df811c`.

---

## 9. Phase 3 Completion Report (Dark Monochrome Design System & Workspace Primitives)

**Scope:** design-system checkpoint only, per the Phase 2B independent acceptance verdict ("APPROVE FOR PHASE 3 — ENGINE FEATURE FREEZE"). No V2 runtime activation, no real-session migration, no engine features, no protected-pipeline changes. Production baseline remains `fd835e8`.

- **Start SHA:** `319bb659aabf08265b2be8b83cea744d618e8fc0`
- **Phase 3 commit:** `d84b7fb9bdf68c2cc7ea90625e2133b05f2d356e` — `feat(studio): establish monochrome V2 design system and workspace primitives` (25 files, +1078/−56)

### 9.1 Semantic Token Set (Task 1)

Foundation primitives live unlayered in `studio.css :root`; semantic aliases live unlayered in `theme.css :root` (unlayered beats `@layer`ed rules in the cascade, so tokens win over any later foundation rules) and are exposed to Tailwind v4 utilities via `@theme inline`:

| Foundation token | Value | Role |
|---|---|---|
| `--workspace` | `#09090b` | App/page background |
| `--panel` | `#121214` | Panel/card/popover surface |
| `--control` | `#1a1a1e` | Buttons, inputs, media clips |
| `--hover` | `#232329` | Hover/pressed surface |
| `--well` | `#060608` | Recessed wells (canvas core, handle insets) |
| `--line` | `#222226` | Structural borders/dividers |
| `--input-line` | `#2e2e34` | Control borders |
| `--ink` | `#f4f4f5` | Primary text; the monochrome accent |
| `--muted` | `#a1a1aa` | Secondary text |
| `--subtle` | `#71717a` | Tertiary text, icon hints, hover borders |
| `--accent` | `#f4f4f5` | Timeline indicator (playhead, waveform, trim handles) |
| `--text-font` | `system-ui,-apple-system,'Segoe UI',sans-serif` | Chrome typography |
| `--mono` | `ui-monospace,'DejaVu Sans Mono',Consolas,monospace` | Timestamps, tabular numerics |

Semantic aliases (`theme.css`): `--background`→workspace, `--foreground`/`--card`/`--popover`→panel family, `--primary`→`--ink` with `--primary-foreground`→workspace (white CTA with dark text per approved architecture decision #7), `--secondary`→control, `--muted-foreground`→muted, `--destructive` `#f87171` with `--destructive-foreground`→workspace (dark-on-red keeps AA contrast), `--success` `#6ee7b7` (completed cues, karaoke/live state), `--border`→line, `--input`→input-line, `--ring` `#e4e4e7`, `--radius` 6px with `sm/md/lg/xl` derived scale. One deliberate dual mapping is documented in `theme.css`: the Tailwind `accent` utility maps to `--hover` (shadcn hover semantics), while `studio.css --accent` remains the monochrome timeline indicator. No warm-palette values remain on any chrome surface.

### 9.2 Typography & Density (Task 2)

- Chrome uses `--text-font` (system-ui) for identity, section bars, tabs, and controls; `--mono` for timestamps and tabular numerics. Bundled cinematic font files are untouched and remain exclusive to lyric rendering (`Scene.tsx` / `ComposableLyricLine.tsx`: zero diff, verified).
- Density: base layer enforces `min-height:36px` on desktop `button,select` and 44px at `max-width:780px`; compact controls land at ~31.5px via `min-h-9` against the 14px root baseline; compact inputs ~28–32px. Mobile touch targets use arbitrary `min-h-[44px]`, which escapes rem scaling by design (see §9.10).
- `--radius:6px` across all primitives; visible focus everywhere: base `:focus-visible{outline:2px solid var(--ring)}` plus 3px rings on primitive focus-visible states.

### 9.3 Primitive Inventory (Task 3)

| Primitive | File (`remotion/studio/components/ui/`) | Phase 3 state |
|---|---|---|
| `button` | `button.tsx` | Refined: outline `border-input bg-control hover:bg-hover`; ghost `hover:bg-accent`; destructive dark-on-red `text-destructive-foreground`; `dark:` variants removed |
| `checkbox` | `checkbox.tsx` | Unchanged (already monochrome-compatible) |
| `collapsible` | `collapsible.tsx` | **NEW** (Task 4) |
| `dialog` | `dialog.tsx` | Unchanged |
| `input` | `input.tsx` | Refined: `bg-control`, `dark:bg-input/30` removed |
| `native-select` | `native-select.tsx` | Refined: 44px mobile / `min-h-9` desktop, `bg-secondary`, focus + `aria-invalid` rings, disabled opacity |
| `progress` | `progress.tsx` | Unchanged |
| `resizable` | `resizable.tsx` | **NEW** (Task 5) |
| `tabs` | `tabs.tsx` | Refined: active tab `data-[state=active]:bg-background text-foreground` |
| `textarea` | `textarea.tsx` | Refined: `bg-control` |
| `LICENSE.shadcn` | `LICENSE.shadcn` | Pre-existing; covers shadcn-derived primitives |

All states are now consistent across primitives: default/hover (`--hover`), focus-visible (ring), disabled (`opacity:50`), destructive, success. `LyricSyncPanel`, `PerspectiveEditor`, lane CSS (`video-lane`, `lyric-block-lane`, `background-effect-lane`), and `preview-lyric` focus outlines were converted to the same tokens; perspective handles/ink use `--ink` (invalid state `--destructive`) — no decorative cyan remains.

### 9.4 Collapsible Inspector Primitives (Task 4)

`@radix-ui/react-collapsible@1.2.3`. `CollapsibleTrigger` carries `aria-expanded`/`aria-controls`; closed content is `[hidden]` with zero children (Radix 1.2 keeps the wrapper mounted); `CollapsibleSection` (chevron + title) has independent per-section state, instant chevron rotation (native `rotate` property, no animation), and a focus-return guard: closing a section while focus is inside its content moves focus back to the trigger so keyboard users never land on `<body>`. Not wired into `App.tsx` — the contextual inspector in Phase 6 consumes it.

### 9.5 Resizable Panel Foundation (Task 5)

`react-resizable-panels@4.27.1` (v4 API, verified before adoption): library owns layout (`data-group`/`data-panel`), WAI-ARIA separator semantics (`role`, `aria-valuenow/min/max/controls`, `aria-orientation` opposite the group), pointer + keyboard resizing (ArrowLeft/Right in horizontal groups, ArrowUp/Down in vertical), and `data-separator` interaction states (`inactive|active|focus|disabled`) consumed by the wrapper handle styling (1px visible line, 8px `::before` hit area, `bg-ring` on active/focus). v4 nuance recorded in the wrapper comments: `Panel` applies `className` to its nested content div, so the `min-w-0` guard protects inner content. No OpenCut source was adapted. Not activated in `App.tsx`; no persistence; the 4-zone layout lands in Phase 4.

### 9.6 CSS Isolation — No Preflight (Task 6)

Tailwind CSS 4.3.5 via `@tailwindcss/vite` with **Preflight disabled**: `@layer theme, base, components, utilities` order is preserved and the base layer only resets what the design system explicitly needs. `@source` scans `App.tsx` + `components` only (test harness is not scanned; harness layout uses inline styles). Pixel evidence: `preview-isolation-e2e` in verification mode against `ref-warm` (captured pre-Phase-3): **"Isolation verified: 6 fixtures + app stage match … (web-match tolerance <=4)"** — 0-delta on five native presets + app stage; `web-match` within the pre-existing gradient-dithering tolerance. Chrome restyling does not touch Player composition rendering.

### 9.7 Visual Verification (Task 7)

12 screenshots captured (gitignored under `.studio-isolation/`, regenerable): harness gallery at 1366×768 (default / focus / collapsible / resizable) and 375×812; app main at 1366×768, 1440×900, 375×812, 320×740; app effects tab 1366×768; app keyboard-focus ring 1366×768; app export dialog 1366×768. The dev-only gallery (`studio/test/primitives-harness.tsx`, 7 `data-harness` sections) is served by the hermetic primitives suite and is never imported by `App.tsx` or bundled.

### 9.8 Verification Results

- `npm run studio:check`: **375 / 375 pass** (90.3s, exit 0) — every baseline test preserved.
- `npm run studio:build`: **PASS** (final sanity rebuild 3.37s; `tsc --noEmit` clean).
- E2E matrix (21 runs): **20 PASS** — e2e, workspace-e2e, effects-e2e, media-e2e, timeline-e2e, video-editor-e2e, session-e2e, session-edge-e2e, preview-isolation-e2e (verification mode vs `ref-warm`), video-lane-e2e, lyric-lane-e2e, lyric-ux-e2e, preview-lyric-e2e, background-effect-lane-e2e, background-effects-studio-e2e, waveform-e2e, media-lifetime-e2e, legacy-media-e2e, session-v2-browser-e2e, primitives-e2e. New suites: `studio:e2e:primitives` (hermetic, 5 blocks incl. collapsible semantics/keyboard/focus-return and resizable ARIA/keyboard/pointer/disabled/overflow) and `studio:e2e:isolation` (capture-only or pixel-verification via `STUDIO_ISOLATION_REF` + `STUDIO_APP_URL`).
- **1 pre-existing FAIL:** `perspective-studio-e2e` — frame-29 preview-vs-MP4 ink centroid distance 2.87px vs the 2px tolerance. Proven pre-existing, not a Phase 3 regression: a tagged-stash experiment (`git stash push -m phase3-perspective-baseline-check-20261207`, entry SHA `037aff8e0c587e2ceb5c15cf505092503b870835`) restored clean baseline `319bb65` and the suite failed **identically and deterministically** there. This belongs to the platform-variance class already recorded in §2.5 (Debian-vs-macOS ink mask shifts); retained as a known Linux-host limitation.
- Single test-expectation update (visual-only, permitted): `media-e2e.mjs` export-button computed background `rgb(240, 177, 92)` → `rgb(244, 244, 245)` (retired warm amber → `--primary` white CTA). No behavioral assertion was weakened anywhere.
- A11y/keyboard: tab order and visible focus verified on harness + app (`app-focus` screenshot); collapsible Enter/Space + focus-return; separator keyboard resize with live `aria-valuenow`; 44px mobile targets and zero horizontal overflow confirmed at 375×812 and 320×740.
- **Protected-engine diff: zero changes** across `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, project schema/migration (`project.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`), editor/session (`editor-v2.mjs`, `session-v2.mjs`, `session.mjs`), server/export (`server.mjs`, `master-avc.mjs`), web-match runtime (`web-match.ts`, `WebMatch.tsx`), `render-entry.tsx`, and font capability/asset files.
- `App.tsx`: exactly one visual change (the "Thiếu media" badge background warm `#140f12` → `var(--control)`); no runtime-state, persistence, or export-lifecycle edits. The transitional V1 renderer remains.

### 9.9 Dependency & License Changes

- Added (both MIT): `@radix-ui/react-collapsible@1.2.3`, `react-resizable-panels@4.27.1`. Lockfile is additions-only — 0 removals, 0 existing-package changes — including nested Radix sub-deps (`react-slot`, `react-presence`, `react-use-controllable-state`, etc.). No font or asset files added.
- New scripts: `studio:e2e:isolation`, `studio:e2e:primitives`.
- Root `.gitignore`: rule widened to `.studio-isolation/` (matches at any depth; covers both `remotion/.studio-isolation/` and `remotion/studio/.studio-isolation/`).

### 9.10 Known Limitations & Deferred Items

- `perspective-studio-e2e` fails on this Linux host at baseline (proven above); tracked as environment/platform variance, not addressed in Phase 3.
- Resizable and collapsible primitives are verified but **not activated** in the App workspace; the 4-zone shell is Phase 4 and the contextual inspector is Phase 6.
- No panel-size persistence (deliberately out of scope for the Phase 3 foundation).
- The Inspector remains the current 5-tab panel; there is no Library dock yet (Phase 5).
- The 14px root baseline means Tailwind numeric spacing utilities resolve at 14px units (`min-h-9` = 31.5px); arbitrary `px` values intentionally escape this (mobile targets). Phase 4 density work should keep this in mind.
- V2 runtime remains unactivated; production deployment untouched.

---

## 10. Phase 4 Completion Report (OpenCut-Inspired Resizable Workspace)

Full evidence, inventories, and deliverables: [studio-v2-phase-4-report.md](./studio-v2-phase-4-report.md).

- **Start SHA** `78259fd` → **implementation commit** `2ebe1884064a788541af8d7a30ea1b8805dd7cf3` (`feat(studio): implement resizable OpenCut-inspired workspace`). The plan doc received one authorized architectural correction mid-flight: the Timeline moved out of the center column into a **full-width bottom panel** (`VerticalResizableGroup` → upper row of `Library | Preview | Inspector` → `Timeline`), matching OpenCut's dock topology.
- **Shell:** at ≥781px the app is a `100dvh` flex column — compact ~52px TopBar over a filling `.workspace`; nested `react-resizable-panels` groups (`#workspace-rows` vertical, `#workspace-cols` horizontal) with panels `#workspace-upper` (62%, 35–78%), `#workspace-timeline` (38%, 22–65%), `#workspace-library` (24%, 17–36%), `#workspace-preview` (48%, 32–70%), `#workspace-inspector` (28%, 20–40%). The Phase 3 primitives (`ResizableGroup`/`ResizableHandle`) are now **activated** in `App.tsx` with zone variables shared by the panel tree and the ≤780px stacked fallback — no duplicated zone content, no editor/session/export logic changes.
- **Fill sizing:** `calc(100dvh - 466px)` stage constant removed; `.stage` is `flex:1;min-height:0;container-type:size` with `cqh` clamps, so Preview keeps its aspect ratio at any panel geometry. The Timeline panel scrolls internally with sticky `.section-bar`/`.video-edit-controls` chrome; `useWaveform` recompute is coalesced (width-keyed rebind + ~220ms settle) so drags never recompute mid-gesture or leave stale peaks.
- **Rail & persistence:** Library collapses to a 44px rail (desktop default-expanded ≥1024px, collapsed 781–1023px first-run). UI-only prefs under `remain-studio:layout:v2` (version 1; sizes + collapsed state only) via new pure `layout-prefs.mjs` — debounced writes, safe recovery from corrupt/foreign payloads, "Đặt lại bố cục" reset in the Inspector Project tab. No IndexedDB schema changes; V2 session migration untouched.
- **Verification:** `npm run studio:check` **385/385** (375 baseline + 10 new `layout-prefs` unit tests) + `tsc` clean; `npm run studio:build` PASS; new `studio:e2e:workspace-shell` suite PASS (geometry/defaults, pointer + keyboard resize with ARIA lockstep, bounds clamping at both ends, rail 44px, persistence/reload/recovery/reset, breakpoint continuity with playback position and cue selection preserved, Player node stability, Space/T guards, 37-screenshot matrix at 1920×1080…320×740). Full e2e matrix PASS (22 suites); `preview-isolation-e2e` verification mode **6/6 fixtures identical vs HEAD-CSS refs** (lyric rendering byte-stable); only `perspective-studio-e2e` fails — the recorded Linux ink-shift baseline (2.19px vs 2px tolerance; same assertion failed at 2.87px on clean baseline `319bb65`, tolerance untouched). Two documented structural test recalibrations (`media-e2e` grid→panel-group, `timeline-e2e` snap-drag px/sec); no behavioral assertion weakened.
- **Protected-engine diff: zero files** (renderer, resolvers, schema/migration, editor/session, server/export, web-match, `render-entry.tsx`, fonts/`public-player.txt`). V2 runtime remains unactivated; no session migration; production untouched.
- **Deferred:** Library rail content (Phase 5 — plan written, see [studio-v2-phase-5-plan.md](./studio-v2-phase-5-plan.md)); contextual Inspector (Phase 6); timeline engine polish + waveform internals (Phase 7). Keyboard separator step is the library default (100 layout units, clamp-safe); layout prefs are per-browser and desktop-only.

---

## 11. Phase 5 Completion Report (Media, Lyrics, Templates & Effects Library)

Full evidence, inventories, and deliverables: [studio-v2-phase-5-report.md](./studio-v2-phase-5-report.md).

- **Start SHA** `6d73d6a` → **implementation commit** `771f460acececb47771277502c02f946da6250a6` (`feat(studio): implement workspace media and effects library`). The final authorization superseded the draft plan: **five categories** (Templates/Effects split) and **no V1 backup export** (no migration backup exists; a misleading backup action is forbidden). The draft `studio-v2-phase-5-plan.md` is retained as the pre-authorization record.
- **Library dock:** the Phase 4 `#workspace-library` panel now hosts `LibraryDock.tsx` — five accessible Radix categories (Media, Lyrics, Templates, Effects, Project) with keyboard navigation, sticky category header, independently scrolling content, and full unmount of inactive categories (no media leaks, no simultaneous animated previews). Collapse/expand, panel bounds, and `remain-studio:layout:v2` persistence are exactly as Phase 4 shipped; mobile renders the dock stacked (the rail preference never hides it). The dock owns **zero** project state — every control forwards an existing App handler, and the selected category is in-memory only.
- **Read-only V2 catalog:** `library-catalog.mjs` imports `effect-registry.mjs`, `style-templates.mjs`, `background-effects.mjs`, `effects.mjs` for presentation only (7 ordered effect groups, compatibility chips, template cards with bundled-font previews). Native template cards apply the authorized **V1 preset semantics**; Web Match is presented as the separate rendering strategy; the six non-background effect groups are **preview-only** (no functional-looking Apply button exists where canonical V2 state is required). Timed background-effect insertion ("Tối nền", "Không khí Whisper") + timeline seek/remove and drag/drop remain functional.
- **Verification:** `npm run studio:check` **394/394** (385 baseline + 9 new `library-catalog` unit tests) + `tsc` clean; `npm run studio:build` PASS; new `studio:e2e:library` PASS with 10 screenshots (desktop 1440×900 + mobile 375×812, all five categories, synthetic data). Full required matrix PASS on isolated ports (`PORT=4391` for URL-based suites; ephemeral `port:0` for self-starting): e2e, media, session, effects, workspace, workspace-shell, preview-isolation (6 fixtures + app stage), timeline, waveform, lyric-ux, background-effects-studio, session-edge, media-lifetime, video-editor (real 85-frame H.264/AAC export). Only `perspective-studio-e2e` fails — the recorded Linux ink-shift baseline (2.19px vs unchanged 2px tolerance). 20 test files received selector-scoping recalibrations only (`.inspector-tabs`/`.inspector`); no behavioral assertion or tolerance weakened.
- **Protected-engine diff: zero files** over `6d73d6a..771f460` (29 files) and over the cumulative `319bb65..771f460` range — the only name-pattern hit is the `web-match-live.mjs` test harness (selector scoping); the Web Match runtime itself is untouched. V2 runtime remains unactivated; no session migration ran; V1 persistence untouched.
- **6A.1 complete:** Canonical editor and preview are verified in the isolated V2 dev path at `7a55be39e33490a8af594df67cd44ee76848b1b0`. The ordinary application remains V1. See the [verification and handoff](./studio-v2-task-6a1-report.md).
- **6A.2 complete** at `b9e141f8de7ab53cf2550558054e59d5b0e0c80d` — see [§12](#12-task-6a2-completion-report-ordinary-v2-runtime--session-persistence) and [studio-v2-task-6a2-report.md](./studio-v2-task-6a2-report.md). The [runtime activation plan](./studio-v2-phase-6a-plan.md) keeps session activation and gated migration (6A.2) separate from file and MP4 integration acceptance (6A.3), which remains pending.
- **F5b remediation:** [Media replacement provenance and verification](./studio-v2-f5b-report.md). V2 session storage excludes superseded sources from legacy retry even if quota prevented storing their replacement blobs. Independent F5b acceptance completed at [studio-v2-f5b-independent-acceptance.md](./studio-v2-f5b-independent-acceptance.md) (**APPROVE — RESUME TASK 6A.2**); `session-v2.mjs` is protected from the accepted starting checkpoint `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` onward.

---

## 12. Task 6A.2 Completion Report (Ordinary V2 Runtime & Session Persistence)

Full evidence, inventories, the bootstrap/migration decision matrices, and the rollback + 6A.3 handoff: [studio-v2-task-6a2-report.md](./studio-v2-task-6a2-report.md).

- **Start SHA** `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` (the F5b-accepted checkpoint) → **implementation commit** `b9e141f8de7ab53cf2550558054e59d5b0e0c80d` (`feat(studio): activate isolated V2 session persistence and migration`) → **closing HEAD** is the follow-up docs commit that carries this section ([§13](#13-final-state)), exactly as 6A.1 used `7a55be3` then `e283bb4`. 11 files changed, 1607 insertions, 94 deletions: `App.tsx`, `components/LibraryDock.tsx`, `main.tsx`, `v2-bootstrap.mjs` (+ `.d.mts`), `test/task6a2-session-app-e2e.mjs`, `test/v2-session-fixture.mjs`, the two 6A.1 test files, and the two new docs.
- **Runtime activation:** the temporary 6A.1 boundary is gone — no `?task6a1=1`, no `window.__task6a1Seed`, no dev-only V1/V2 selection in `main.tsx`. The ordinary app runs one authoritative `ProjectV2` editor history through `editor-v2.mjs`. `App.tsx` keeps only a `storedLengthFrames`/type import from `session.mjs`; it never opens, saves, loads or clears `remain-studio`. Legacy schema, migration modules and the transitional renderer stay for compatibility and rollback; fixture injection lives only under `test/`.
- **Bootstrap:** new ordering-only `v2-bootstrap.mjs` exposes `loading | consent | migrating | ready | failed`. It loads the V2 snapshot **first** (authoritative, never overwritten by V1), records a terminal marker, and probes `remain-studio` read-only only to decide whether to ask. A V1-only session requires explicit Vietnamese consent before `migrateV1SessionToV2` runs; declining writes neither database, keeps autosave disabled, and stays revisitable ("Suy nghĩ lại" and reload both return to `consent`); a deliberate fresh start needs an explicit confirm. No existing session initializes a valid fresh V2 project and enables persistence only after a successful bootstrap. Every autosave path — immediate media saves, the debounced save, delayed callbacks and the `pagehide`/`visibilitychange` flush — is gated on `persistEnabled` (`App.tsx:237`), so nothing can persist over a pending migration.
- **Persistence:** one funnel writes the **canonical** `ProjectV2` document (`toProjectV2`), never the playback-only projection. Transient perspective drafts, playable-range clamps, preview-duration adjustments, uncommitted UI values, object URLs and `File` objects are excluded, and the editable lyric clock, document duration and `renderRange` survive bound media shorter than the document (scenario 9). Writes carry CAS `expectedWriteId`, re-check the session generation before committing, and advance the baseline only from `outcome.writeId`; a rejected stale write is marked superseded and is **never** retried with a newer `writeId` over a concurrent winner. Quota fallback preserves the tri-state filename metadata; reset honours terminal markers and cannot resurrect legacy data.
- **F5b contracts at App level:** changed bytes require a fresh attachment version or none (scenario 8 asserts the stored hash equals the *new* file); filename equality never establishes source identity; `supersededLegacyMedia` has **zero** references in `App.tsx`, `v2-bootstrap.mjs` or `LibraryDock.tsx` (it stays owned by the session transaction); migration completion is not media completeness — the UI reads `missingMedia`; autosaves never falsely supersede untouched missing legacy media (retry uses `allowMediaRetry` + `expectedRetryWriteId`); and same-filename replacement, quota fallback, reload, retry and manual relink are all exercised through the real App.
- **Legacy backup:** "Tải bản sao lưu V1" renders only when an actual `legacy-v1-backup` record exists and downloads the archived JSON **unchanged**, labelled as the old project JSON without music or video. No V2→V1 downgrade path exists.
- **Verification:** `npm run studio:check` — `tsc` clean, **394 tests / 394 pass / 0 fail**; `npm run studio:build` PASS; `session-v2.test.mjs` **11/11**; `session-v2-browser-e2e` PASS; `session-v2-f5b-browser-e2e` PASS (8 isolated Chromium scenarios); new `task6a2-session-app-e2e` **11/11** against the ordinary runtime with isolated profiles, synthetic ffmpeg media, injected (never physical) quota failures and real persisted-IndexedDB assertions; `task6a1-editor-e2e` PASS; `task6a1-app-references --compare` **12/12 at `maxChannelDelta=0`** against the genuine pre-change references in `.studio-isolation/task6a1-v1-b74845a/` (not regenerated from the candidate).
- **Deferred to 6A.3, not passed:** `session-edge-e2e`, `workspace-shell-e2e` (`:142`), `media-lifetime-e2e`, `library-e2e` (`:167`, `:244`), `perspective-studio-e2e` (`:37`), plus `session-e2e.mjs` and 15 further suites that need file import/export or MP4. Each was left **byte-identical**; no assertion, selector or tolerance was edited to obtain a pass. The recorded Linux `perspective-studio-e2e` ink-shift baseline failure was **not reproduced, because it was not reached** — the suite now fails earlier on the removed V1 `Preset chữ` combobox, leaving the `:118` ink assertion untouched but unreachable.
- **Protected engine: zero drift.** Working tree vs `fcb0174` is empty over the protected paths; cumulative `319bb65..fcb0174` shows only `remotion/studio/session-v2.mjs` (+44/−1), the already-accepted F5b remediation. The diff was run with literal paths plus a positive control (`App.tsx` → 254 insertions / 68 deletions) after an unquoted path list produced a vacuously empty result.

---

## 13. Final State

- **Branch** `studio-v2-opencut-ui`; **HEAD** = the docs commit following `b9e141f8de7ab53cf2550558054e59d5b0e0c80d`; working tree clean; nothing pushed, merged or deployed.
- **Rollback:** `git revert` the two 6A.2 commits, or check out `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb`. No storage migration is destructive in the reverse direction — the V1 database `remain-studio` is only ever read read-only, and V2 keeps its own `legacy-v1-backup` archive, so rolling back the code leaves both databases intact. Do **not** roll back `session-v2.mjs` below `fcb0174`; it carries the accepted F5b remediation.
- **6A.3 handoff:** ordinary-runtime project-file import/export and MP4 rendering are still explicitly unavailable and gated by the single compile-time flag `V1_LEGACY_UI_ENABLED = false` (`App.tsx:127`, referenced at 736, 741, 809, 820, 887, 1352, 1445, 1490) plus `LibraryDock`'s `fileIOUnavailable` prop. 6A.3 must flip those gates, restore the project-file and render controls, and re-open the seven deferred suites listed in §12 — none of them were weakened. **Independent storage acceptance is mandatory before 6A.3.**

---

## 14. Task 6A.2-R1 Persistence Ordering & Ownership (REQUEST CHANGES remediation)

- **Scope:** S01 idle write churn, S02 overlapping saves / lost latest state / reset ordering, S07-A CAS conflict visibility and safe recovery. R2, R3, migration consent/retry semantics, 6A.3, file import/export and MP4 jobs untouched.
- **Start SHA** `c6299659b6606838333a12e93dd7f337113ec8b0` → **remediation commit** on `studio-v2-opencut-ui` (this commit). Changed: `App.tsx` (+84/−37), new `test/task6a2-r1-e2e.mjs` (11 scenarios), new [studio-v2-task-6a2-r1-report.md](./studio-v2-task-6a2-r1-report.md).
- **Fixes:** stable `EMPTY_SECTIONS` and canonical `sessionContent` dependencies end the save→re-render→save feedback loop; a durable `persistenceKey` (canonical JSON, persisted view, attachment/clip versions) replaces envelope-timestamp and preview-identity comparisons, so a restored project edited back to identical contents writes nothing; one serialized writer (`running/pending/conflict`) coalesces wake-ups and drains the newest revision in order with at most one ordinary save in flight; reset settles the queue and discards pre-reset timestamps/tokens/warnings while still advancing durable `writeId`/`key`; a foreign CAS conflict stops ordinary autosave, keeps local edits in memory, suppresses the misleading saved-time message and shows a Vietnamese confirm-to-reload recovery; a failed save surfaces without deadlocking later work.
- **Evidence:** baseline RED replay reproduced 9 of 11 cases (idle churn: 7 starts with identical JSON `349ba297…`; same-name replacement stored file A `33e872d0…` instead of B `cba7c1c0…`; overlap lost latest width 1280→720; reset resurrected cues; conflict invisible); `quota` and `delayedProbe` passed at baseline and are retained as controls, not claimed as reproduced defects. GREEN: R1 suite **11/11**; `studio:check` **394/394**; `session-v2.test.mjs` **11/11**; build PASS; V2 browser, F5b (8 scenarios), 6A.2 App (**11/11**) and 6A.1 editor suites exit 0; visual parity **12/12** `maxChannelDelta=0` against references reconstructed from `b74845a`. Original failure evidence preserved outside the worktree under `/home/kross/r1-evidence/`.
- **Protected engine:** zero drift vs `fcb0174`; cumulative `319bb65..HEAD` shows only `session-v2.mjs` (+44/−1), the already-accepted F5b remediation.
- **Not claimed:** independent storage acceptance re-run (remaining findings are R2/R3 scope); the original independent 6A.2 storage report was unrecoverable, so RED/GREEN were reconstructed from the brief and existing harnesses. Nothing pushed, merged or deployed; **independent storage acceptance is still mandatory before 6A.3.**

---

## 15. Task 6A.2-R2 — Migration Lifecycle, Session Replacement & Storage Recovery

- **Local checkpoint:** `74ad7c00cb9a0420a46897bbfdad5433e7b63a83` → implementation `6041c976648e76d784d36d159931f920c2c8a1a3`. This follow-up commit records the [R2 report](./studio-v2-task-6a2-r2-report.md). No push, merge or deployment.
- **Scope:** S03/S04 migrate against the R1 writer and locally owned CAS ID; dirty or in-flight edits settle before retry, and a foreign winner requires explicit recovery. S05 replaces project and media coherently, invalidating older file callbacks. S06 ordinary initialization has no legacy import capability; a raced terminal marker is not migration success. S07-B failed opens/readbacks keep autosave disabled, with an explicit storage retry that safely restores either the durable snapshot or an empty editor.
- **Verification:** expanded real-App R2 suite **11/11** (exact baseline **1/11**, including one readback control); R1 **11/11**; standard **394/394**; F5b **8/8**; actual-App preview **12/12** with zero channel delta. All required gates exited zero. The media lifetime run used the V2-adapted harness, not the original V1 test. Evidence is outside the worktree at `/home/kross/r2-evidence/`.
- **Protected engine:** no drift vs F5b, which remains the sole protected change since the engine anchor. R3 (S08/S09/S10), 6A.3, 6B and Phase 7 were not started; file I/O and MP4 remain disabled. **Formal independent storage acceptance remains mandatory.**

---

## 16. Task 6A.2-R3 — Media Identity, Metadata Semantics and Render-Job Gating

- **Local checkpoint:** implementation `2f91406f17202ee4356de9e6d95c8e86616ceb4f` on start `c5fc17f0add77f66e3ba85f506013224d7c842d7`. This follow-up commit records the [R3 report](./studio-v2-task-6a2-r3-report.md). No push, merge or deployment; R1/R2 commits and their evidence remain untouched.
- **Scope:** S08 Library relink passed clip identity where source media identity is required; S09 the application layer normalized omitted attachment metadata into explicit removals above an already-correct engine; S10 bootstrap restored a persisted render job ungated while MP4 export is disabled. R1/R2 were not re-audited.
- **Fixes:** the Library relink path now carries `clip.mediaId` (App projection + `LibraryClipRow`), mirroring the timeline path, so `chooseClips` keys the source by source identity and the silent no-op is gone; attachment metadata keeps its tri-state above the engine (absent stays absent, `null` stays an explicit removal, a string stays the persisted filename) via optional `MediaSnapshot` keys, no `videoMode ? null` coercion and no `?? null` in `applySession` — engine, portable ProjectV2 schema and `supersededLegacyMedia` ownership unchanged; render-job restoration is gated by the same `V1_LEGACY_UI_ENABLED` flag as `exportClip`, so a stale job id cannot reach the render API until 6A.3.
- **Verification:** new R3 suite **8/8** (RED on untouched baseline: exactly the two controls pass, 6/8 fail with the intended assertions); `studio:check` **394/394**; `session-v2.test.mjs` **11/11**; build PASS; V2 browser, F5b **8/8**, 6A.1 editor, 6A.2 App **11/11**, R1, R2 **11/11**, V2-adapted media lifetime, preview isolation (6 shots) and app references **12/12** within tolerance — all twelve official gates exit zero. IndexedDB assertions read persisted records with SHA-256 blob hashes: relink changes only the relinked source's bytes/version, unrelated media and the record JSON stay identical across undo/redo and reload; omitted metadata is never republished or superseded. Evidence is outside the worktree at `/home/kross/r3-evidence/`; five non-gated suites that fail at baseline (`library-e2e`, `session-edge-e2e`, `media-e2e`, `session-e2e`, `legacy-media-e2e`) were attributed by baseline re-runs, left byte-identical and are not claimed as regressions or passes.
- **Protected engine:** zero drift vs `fcb0174` over the literal protected paths; cumulative `319bb65..HEAD` shows only `session-v2.mjs` (+44/−1), the already-accepted F5b remediation. `session.d.mts` (type-only, outside the protected list) aligns with the engine's existing tri-state.
- **Not claimed:** formal independent storage acceptance (pending; the original 6A.2 acceptance report is unrecoverable — reconstructed evidence only); the deferred suites remain deferred to 6A.3; file I/O and MP4 remain disabled. **Independent storage acceptance is still mandatory before 6A.3.**

## 17. Task 6A.2-R4 — Dormant background-video ownership

- **RA-01 (S09/S05):** independent re-acceptance requested changes at `ba181aabc2570c393486928e04d0051e90372694`. Local fix `4050360c82ed500a1c4ddf67d672a1917ab4c678` preserves bound video bytes and versions during track-mode autosaves without activating background playback. Named missing backgrounds now have explicit relink/removal controls.
- **Verification:** R4 3/9 RED → 9/9 GREEN; durable 2/2, mixed 4/4, final independent harness 10/10, idle 2/2, preview 12/12 with zero channel delta. Check 394/394, build and required R1–R3 gates passed. Historical draft `cross.mjs` still fails its documented null-vs-omitted assertion (7/8); no engine change. [Report, evidence and handoff](./studio-v2-task-6a2-r4-report.md).
- **Stop:** targeted independent acceptance remains mandatory. 6A.3 is blocked; project-file I/O and MP4 remain unavailable. No later phase authorized.

## 18. Task 6A.3-A — Canonical Project-file Import and Export

- **Accepted storage checkpoint recorded here:** the independent re-acceptance of the 6A.2 storage work returned **APPROVE FOR TASK 6A.3** with RA-01 closed at `/home/kross/r4-independent-acceptance/studio-v2-task-6a2-final-storage-acceptance.md` (394/394 unit; R1 11/11, R2 11/11, R3 8/8, R4 9/9; cross-remediation 10/10; parity 12/12). That audit was **not** repeated by this task; §17's "6A.3 is blocked" is superseded.
- **Scope:** canonical V2 project-file import and export only. MP4 export, the export dialog, render-job restoration and render-API integration stay disabled and are handed to Task 6A.3-B.
- **Start SHA** `9f13d07c2f5bd78f33b7acd5b17055511b5d303c` → **implementation commit** `51c9a59e09f55ce7bf0451ffe5df10db786e9f8f` (`feat(studio): enable canonical V2 project file import and export`) → **closing HEAD** is the docs commit carrying this section. 6 files in the implementation commit (`App.tsx` +76/−10, `LibraryDock.tsx` +3/−3, new `test/task6a3a-project-io-e2e.mjs` 705 lines, and three historical test adaptations).
- **Capability boundary:** `V1_LEGACY_UI_ENABLED` stays `false` (`App.tsx:134`, still gating MP4/export dialog/`resumeRenderJob`/V1 effect editor). A narrower `V2_PROJECT_FILE_IO_ENABLED = true` (`App.tsx:141`) gates only the project-file controls, so the V1 flag was **not** simply flipped.
- **Import** (`loadProjectV2`, `App.tsx:916-949`): `parseAnyProjectFile` is the single version-aware loader (V2 strict parse, V1 through the existing one-way migration, everything else rejected with the engine's own message); the whole candidate is validated before any state write, and a rejection changes only the error — project, media, sources, history and the durable session stay byte-identical with no persistence write. Success replaces the document through the R2 coherent boundary (`invalidateSessionWork()` → tri-state `setExpectedMedia` → `edit reset` with `sources:{}` → draft/range/playhead → `forgetJobIdV2()` → `requestSave()`), so outstanding probes, queued file reads and delayed callbacks cannot republish media from the replaced document. No `writeId` is read out of a file and the CAS baseline is never re-seeded; the history boundary is a fresh `createEditorV2`, so Undo/Redo does not cross an import.
- **Export** (`saveProjectV2`, `App.tsx:896-907`): `serializeProjectV2({project: canonicalProject, media: persistedMedia})` of the **canonical** editor snapshot — never the playback projection — downloaded as `remain-studio-project-v2.json` through the existing safe download lifecycle, with attachment metadata kept tri-state and the transient export-range inputs left to the serializer's fallback. Binary media, object URLs, `writeId`, `savedAt`, view/persistence bookkeeping, legacy shadow fields and `supersededLegacyMedia` are excluded and asserted absent.
- **Media ownership:** a project JSON file is portable metadata, never a media archive. Import adopts no source (registry cleared, local `File`s detached) so the existing missing-media controls report honestly until an explicit relink writes back into the **same** `mediaId`; filename equality is not an identity, and dormant background-video attachments keep their filename metadata with no bytes invented — RA-01/F5b guarantees untouched because no engine file changed.
- **Verification (all from `remotion/`, sequential):** `studio:check` `tsc` clean + **394/394**; build PASS; `session-v2.test.mjs` **11/11**; V2 browser and F5b browser (8 scenarios) PASS; **6A.1 editor**, **6A.2 App 11/11**, R1 **11/11**, R2 **11/11**, R3 **8/8**, R4 **9/9**; new **`task6a3a-project-io-e2e` 24/24** covering all twenty required items plus five extras; V2 media-lifetime PASS; RA-01 durable **2/2** and mixed **4/4**; App preview parity **12/12** at `maxChannelDelta=0` against the frozen pre-activation references (never regenerated). No `deadline.test.mjs` transient recurred. Evidence outside the worktree at `/home/kross/6a3a-evidence/`.
- **Historical assertions re-opened, not weakened:** three suites encoded "file I/O unavailable" and were adapted to "file I/O live, MP4 absent" — `task6a1-editor-e2e.mjs:39-41`, `task6a2-session-app-e2e.mjs:80-86` (DOM-text counts, because the Inspector keeps tab panels mounted but un-laid-out until activated), `task6a1-app-references.mjs:157-163` (the parity reference must still come from the seeded restore, not a file import). No behavioral assertion, tolerance or timeout budget changed; MP4-dependent suites remain deferred to 6A.3-B and byte-identical.
- **Protected engine: zero drift.** `verify.sh` over 22 literal protected paths with a positive control: `fcb0174..HEAD`, `9f13d07..HEAD` and the working tree are empty; cumulative `319bb65..HEAD` shows only `session-v2.mjs` (+44/−1), the already-accepted F5b remediation. No protected defect blocked file I/O, so nothing was fixed in place.
- **Limitations:** a genuinely outstanding probe at import time is not deterministically reachable from Playwright (the scenario covers the reachable window; the generation guards are the product-side guarantee), and attachment "absent" is not representable in the live App record (`editor-v2.mjs` never writes `project.media`; `applySession` normalizes `?? null`) — documented, not changed, because both are protected.
- **Stop:** local commits only; nothing pushed, merged or deployed; no real user session, production service, unrelated worktree or T3/inference configuration touched. Full detail, gate table and the 6A.3-B handoff: [studio-v2-task-6a3a-report.md](./studio-v2-task-6a3a-report.md).

## 19. Task 6A.3-A-R1 — App-level File I/O Corrections (REQUEST CHANGES remediation)

- **Verdict:** `TASK_6A3A_R1_COMPLETE_AWAITING_OWNER_REVIEW`. The 6A.3-A independent acceptance returned REQUEST CHANGES at `/home/kross/6a3a-independent-acceptance/`; this task remediates exactly **IA-01, IA-03, IA-06**. **IA-02, IA-04 and the remainder of IA-05 remain explicitly unresolved** (out of scope; assertions and evidence untouched; IA-02/IA-04 fixes would cross protected engine boundaries and need separate authorization).
- **Start SHA** `78756e8f762d4121ecafc87b79c1f707f42829d8` → **implementation commit** `76cd2499abe5e69ffa312555cc5930f90fcc5315` (`fix(studio): guard project import ownership and export size compatibility`; `App.tsx` +22/−2, `task6a2-session-app-e2e.mjs` +29/−4, new `task6a3a-r1-e2e.mjs` 600 lines/15 scenarios) → **closing HEAD** is the docs commit carrying this section and [studio-v2-task-6a3a-r1-report.md](./studio-v2-task-6a3a-r1-report.md). Nothing pushed, merged or deployed.
- **IA-01:** `loadProjectV2` captures `projectGeneration` before the asynchronous `file.text()` read; a release landing after a reset, restart, session apply or newer import is stale — it neither applies the obsolete document nor publishes an obsolete error. Reuses the established generation/sequence pattern (`invalidateSessionWork()` bump; same shape as the lyric-read guard); no storage CAS change, no second session lifecycle.
- **IA-03:** `saveProjectV2` accounts actual UTF-8 bytes via `Blob.size` (never string length); a pretty canonical export over the App's own unchanged 1 MiB import limit falls back to the **canonically equal compact form** of the same document (no fields dropped, no lyrics truncated); if even that exceeds the limit the export fails honestly before downloading. Canonical serializer and schema untouched.
- **IA-06:** the tracked 6A.2 suite's role-based assertions are restored (Project tab activated first, inspector-scoped role queries, positive save-control check, negative MP4 role guard retained, download operability via the strict parser) plus a **test-local** aria-label-only sensitivity control proving role queries see what DOM-text counting cannot. No production UI change; no tolerance/timeout/assertion weakened.
- **RED→GREEN:** delivered suite RED **11 FAIL + 4 PASS** (exit 1) against the pre-fix baseline, GREEN **15/15** (exit 0); the independent reviewer's own `review.mjs` replayed both sides: `FAIL overlap / FAIL large` → `PASS overlap / PASS large` (roles PASS throughout). An initial RED run was kernel-OOM-killed (exit 137) and classified **NOT RUN**; three bounded diagnostic runs (heap-cap, `process.memoryUsage()` checkpoints, TRACE ticker) plus kernel evidence localized harness-originated unbounded native growth in node 26's assert-failure machinery on a live Playwright `Download` object; fixed with a bounded scalar assertion preserving the behavioral assertion, fixture, ordering and timeout. Diagnostic runs are documented as **not equivalent** to the normal gate; final RED/GREEN runs were uncapped and normal. Evidence at `/home/kross/6a3a-r1-evidence/` (`red/`, `green/`, `preserved/`).
- **Verification (all from `remotion/`, sequential):** `studio:check` `tsc` clean + **394/394**; build PASS; `session-v2.test.mjs` **11/11**; V2 browser + F5b **8 scenarios**; 6A.1 editor; 6A.2 App **11/11**; R1 **11/11**, R2 **11/11**, R3 **8/8**, R4 **9/9**; 6A.3-A project I/O **24/24**; new R1 suite **15/15**; media lifetime PASS; RA-01 durable **2/2**, mixed **4/4**; preview parity **12/12** at `maxChannelDelta=0` against the frozen references (never regenerated).
- **Protected engine: zero drift.** `78756e8..76cd249` empty over the 22 literal protected paths; cumulative `319bb65..HEAD` shows only `session-v2.mjs` (+44/−1), the already-accepted F5b remediation. No protected defect blocked remediation; nothing was fixed in place.
- **Stop:** local commits only; MP4 export and render-job restoration remain disabled; R2/R3/R4 and 6A.3-B not begun; no real user session, production service, unrelated worktree or T3/inference configuration touched. Full detail, gate table, the OOM investigation record and the unresolved-findings classifications: [studio-v2-task-6a3a-r1-report.md](./studio-v2-task-6a3a-r1-report.md).

## 20. Task 6A.3-A-R2-B — Atomic Migration Ownership Boundary (IA-02)

- **Verdict:** `TASK_6A3A_R2B_COMPLETE_AWAITING_OWNER_REVIEW`. This task remediates exactly **IA-02** (Migration Ownership Boundary) from `/home/kross/6a3a-independent-acceptance/findings.md` via the approved **Option B** — replacement-boundary supersession on the existing engine-owned `supersededLegacyMedia` provenance mechanism. **IA-04 and the remainder of IA-05 remain explicitly unresolved** (out of scope; their assertions and evidence untouched; canonical duration expansion not attempted). No new persistent field, no IndexedDB version upgrade, no envelope migration, no second ownership registry, no project-file provenance field, no UI-only workaround.
- **Start SHA** `d7c775f974908c8112f4f1820715f67e03ff4e48` → **implementation commit** `3053e9ebce1e32b7244fda6b49f1659c88a4bc96` (`fix(studio): isolate legacy media recovery across project replacements`; `session-v2.mjs` +45/−1, `session-v2.d.mts` +15/−0, `App.tsx` +23/−5, `task6a3a-project-io-e2e.mjs` +7/−1, new `test/task6a3a-r2b-e2e.mjs` 816 lines/21 scenarios) → **closing HEAD** is the docs commit carrying this section and [studio-v2-task-6a3a-r2b-report.md](./studio-v2-task-6a3a-r2b-report.md). Nothing pushed, merged or deployed.
- **IA-02 root cause:** `isRetryCandidateEligible` (`session-v2.mjs:81-131`) decides legacy recovery from filename/clip-name equality against the durable record while `commitMigration` copies into the **current** project JSON, which `loadProjectV2` replaces — so an unchanged filename across two different projects reads as "continuity within one migration" and a pending V1 Blob copy is restored into the replacement project. F5b's supersession was gated on `migration.status === 'completed-metadata-only'`, leaving the set empty across a replacement.
- **IA-02 transaction-level fix (the authorized protected exception, `session-v2.mjs`):** one additive `projectReplacement = false` option on `saveSessionV2` plus the dedicated `replaceProjectDocumentV2` entry point (`saveSessionV2(db, {…options, projectReplacement: true})` — same CAS, same quota fallback, same orphan pruning, same atomic publication, one transaction). The boundary block sits inside `attemptWrite`'s single readwrite transaction **after** the CAS return (a rejected replacement mutates nothing, C03), **after** the in-transaction `previous`/`migration` reads (the set is derived from authoritative transaction state, never client input, C01) and **before** the Blob loop and record put (the transition commits atomically with the new document, on the primary attempt and on the metadata-only quota fallback, C03). Set = unconditional `audio`/`video` (design §2.3: the set only gates legacy retry restoration, deletes no Blob and blocks no manual relink) + `clip:<id>` for every id in `previous.json` + the migration's own `failedClipIds` and `missingMedia.clipIds`, so legacy candidates absent from the current document are still retired (C01). Placed after the F5b block, which keeps its gate and semantics; `previous.supersededLegacyMedia` still seeds, so provenance accumulates. `isRetryCandidateEligible`, the retry algorithm, the V1 database, the canonical schema/serializer and orphan pruning are unchanged — the additive branch satisfied the invariant on its own, so no further authorization was requested.
- **App integration (`App.tsx`, +23/−5):** the replacement intent lives on the **existing** serialized write queue (`writer.current.replacement`), so it survives pending-write coalescing and an in-flight ordinary save with no second writer; `loadProjectV2` sets it immediately before `requestSave()` — reached only after strict parse, the 1 MiB limit and the IA-01 generation check, so a rejected/over-limit/stale file never marks the boundary; `writeLatest` skips **both** dedup guards while the intent is pending (an identical canonical import still performs the provenance transition, C02), routes through `replaceProjectDocumentV2`, spends the intent once an outcome exists, and keeps it pending on a throw so a later drain never silently downgrades a replacement to an ordinary save; `invalidateSessionWork()` clears it (a takeover is not a project-file import). No new durable-replacement notice: the pre-existing "Đã nạp \<file\>." footer notice keeps its in-session meaning, a refused import publishes nothing, and an uncommitted write still surfaces through the untouched `latchSessionConflict()` branch.
- **RED→GREEN:** the original independent IA-02 cases replayed unmodified — RED `FAIL migration` / `FAIL migration-audio` / `PASS migration-different` (verbatim `['audio','clip:shared','video']` and `['audio']` against `[]`) → GREEN **3/3, exit 0**, with `supersededLegacyMedia` `[]` → `['audio','video','clip:shared']` and `['audio','video']`, and `legacyJsonUnchanged: true` in all three. Delivered 21-case suite — complete RED **14 FAIL + 7 PASS, exit 1** against the pre-fix implementation (the 7 passing are exactly the "must not fire" controls: legitimate retry, invalid import, refused import, foreign writer, reset takeover, aborted transaction, ordinary dedup) → GREEN **21/21, exit 0**. One initial RED attempt died on a missing evidence directory and was classified **NOT RUN**, never as an intended RED failure. Evidence outside the worktree at `/home/kross/6a3a-r2b-evidence/` (`red-baseline/`, `red-new-suite/`, `green/`, `protected/`).
- **Verification (all from `remotion/`, sequential):** `studio:check` `tsc` clean + **394/394**; build PASS; `session-v2.test.mjs` **11/11**; V2 browser + F5b **8 scenarios**; 6A.1 editor; 6A.2 App **11/11**; R1 **11/11**, R2 **11/11**, R3 **8/8**, R4 **9/9**; 6A.3-A project I/O **24/24** (first pass 23/24 on a stale `supersededLegacyMedia === []` expectation that Option B supersedes — replaced with exact-set equality at equal strength, disclosed in report §11c); 6A.3-A-R1 **15/15**; new R2-B suite **21/21**; V2 media lifetime PASS; RA-01 durable **2/2**, mixed **4/4**; preview parity **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) against the frozen references, never regenerated. No assertion, tolerance or timeout weakened.
- **Protected engine: zero drift outside the authorized exception.** `verify-r2b.sh` over 22 literal protected paths (no shell-expanded path list) with a positive control; ancestry `319bb65 → fcb0174 → 9f13d07 → d7c775f → 3053e9e` verified. `d7c775f..HEAD` is empty over the 20 protected paths outside the exception (and likewise `fcb0174..HEAD`, `9f13d07..HEAD`); the exact authorized delta is `session-v2.mjs` +45/−1 and `session-v2.d.mts` +15/−0 and nothing else. Cumulative `319bb65..HEAD` shows `session-v2.mjs` +89/−2 and `session-v2.d.mts` +15/−0, decomposing into the already-accepted F5b remediation (+44/−1) and this task's boundary delta. No protected defect blocked remediation, so nothing was fixed in place and no broader exception was requested.
- **Stop:** local commits only; MP4 export and render-job restoration remain disabled; R3, R4 and Task 6A.3-B not begun; no real user session, production service, unrelated worktree or T3/inference configuration touched. Full detail, the C01–C03 acceptance matrix, gate table, deviations and the unresolved-findings classifications: [studio-v2-task-6a3a-r2b-report.md](./studio-v2-task-6a3a-r2b-report.md).

## 21. Task 6A.3-A-R3 — Canonical V2 Duration Preservation (IA-04)

- **Verdict:** `TASK_6A3A_R3_COMPLETE_AWAITING_OWNER_REVIEW`. This task remediates exactly **IA-04** (canonical duration mutated merely by being persisted and reloaded) from `/home/kross/6a3a-independent-acceptance/findings.md`, under the narrowly scoped authorized protected exception in `session-v2.mjs`. **The remainder of IA-05 remains explicitly unresolved** (out of scope; its assertions, claims and evidence untouched and uncorrected here), and IA-06 was not examined. No new persistent field, no parallel canonical representation, no IndexedDB schema/version change, no envelope migration, no renderer/export change, no UI-only workaround; legacy V1 normalization retained, canonical schema/serializer/validator unchanged, no lyric truncated, shifted, re-timed or re-framed.
- **Start SHA** `ebe3ffa337bf307eb0a60bfd5a31306544e70fe7` → **implementation commit** `477739043da3cbb99a583a9f4b73cffed144f842` (`fix(studio): preserve canonical V2 duration across session persistence`; `session-v2.mjs` +4/−2 and new `test/task6a3a-r3-e2e.mjs` 583 lines/20 scenarios — 2 files, +587/−2) → **closing HEAD** is the docs commit carrying this section and [studio-v2-task-6a3a-r3-report.md](./studio-v2-task-6a3a-r3-report.md). Nothing pushed, merged or deployed.
- **IA-04 root cause:** `buildSessionRecordV2` (`session-v2.mjs:177`) computed `effectiveLength = storedLengthFrames({ length, cues })`, so the legacy V1 rule `ceil(lastWordStart·FPS)+1` rewrote the canonical `durationInFrames` of any validated V2 document whose last lyric word starts past the declared duration — purely as a side effect of persistence. Source audit (§4 of the report) separates the five duration paths: expansion is **legitimate** only for legacy V1 document normalization (`session.mjs:59`, callers `session.mjs:73` and the V1-only `App.tsx:85/727/853/1018`, two of them behind `if (!V1_LEGACY_UI_ENABLED) return;`) and for explicit canonical editor operations; the playback slider bound (`TimelineTracks.tsx:135` `max={length-1}`) is a view-only projection; session restoration recomputes nothing and `migrateV1SessionToV2` bypasses `buildSessionRecordV2`. Canonical persistence was the **sole** violator and the only place changed. Caller audit is complete: one production caller (`App.tsx:1134`, already passing `length: canonicalProject.durationInFrames`, feeding `saveSessionV2` or `replaceProjectDocumentV2` at `App.tsx:1147`) and 27 test call sites, of which only `session-v2.test.mjs:609`/`:624` pass an inconsistent literal `length: 300` against a 900-frame canonical project — both assert replacement/CAS atomicity and **pass unchanged**, so no historical expectation was edited and no caller depends on the silent expansion.
- **IA-04 fix (the authorized protected exception):** `buildSessionRecordV2` now sets `effectiveLength = project.durationInFrames` — the already-validated canonical value — and the now-unused `storedLengthFrames` binding was dropped from the `./session.mjs` import. Everything else in the function is untouched (`effectiveCues`, `mediaTriState`, the `serializeProjectV2` call which re-validates the strict schema, the render range, the envelope), and `serializeProjectV2` preserves `durationInFrames` as-is, so the record carries the canonical duration exactly. `length` stays in the destructure and in `session-v2.d.mts:105-113` (not changed — no separately approved contract change), now unused; `tsc --noEmit` clean. `session.mjs`, its legacy contract, the canonical schema/serializer, the V1 migration, both editor reducers, the App playback projection, the renderer/effects/fonts/Web Match, the render server/worker/FFmpeg pipeline and the IndexedDB schema are byte-identical.
- **RED→GREEN:** the two **original independent** IA-04 cases replayed unmodified at the start SHA — fractional boundary immediate 60 → committed/durable/reloaded **61** (`boundary.mjs:317`), separate lyric clock immediate 60 → durable/reloaded **241** (`review.mjs:281`); both complete runs with exit 1, neither killed nor partial. New 20-case tracked suite — complete RED **13 FAIL + 7 PASS, exit 1** (the 7 passing are exactly the must-not-fire controls: omitted videoTrack, short bound audio/video, explicit duration-changing track edit, its undo/redo, and the two V1 normalization cases) → GREEN **20/20, exit 0**, zero uncaught page errors. Observed expansion arithmetic 1.99 s→61, 4 s→121, 6 s→181, 8 s→241. GREEN replays: both original independent cases **PASS** with **60 at every canonical checkpoint** and `errors: []`; the three original IA-02 cases re-run as an R2-B regression check **3/3, exit 0**; preview parity **12/12** at `maxChannelDelta=0` against the frozen references. Evidence outside the worktree at `/home/kross/6a3a-r3-evidence/` (`red-baseline/`, `red-suite{,-smoke,-final}/`, `green-suite{,-final}/`, `green/{fractional,offclock,ia02-replay,parity}/`, `gates/01…19`, `protected/verify-r3.{sh,log}`); superseded intermediate runs are preserved, not deleted, and both of their failures are harness defects disclosed in report §15c.
- **Duration preservation matrix (canonical / RED / GREEN):** 1 fractional boundary 60/**61**/60 · 2 off-clock separate lyric clock 60/**241**/60 · 3 fractional + unrelated aspect edit 60/**61**/60 before and after · 4 off-clock + unrelated style edit 60/**241**/60 before and after · 5 three round trips 60/**61**/60×3 · 6 defined empty `videoTrack` 60/**121**/60 · 7 non-empty track with off-clock lyrics 60/**181**/60 · 8 omitted `videoTrack` control 60/60/60 · 9 short bound audio 120/120/120 · 10 short bound video 120/120/120 · 11 committed render range preserved byte-identical 60/**241**/60 · 12 explicit duration-changing track edit (`Lấy mốc đầu`) 60→raised/60→raised · 13 its undo/redo 60/60/60 · 14 metadata-only quota fallback 60/**61**/60 · 15 replacement then immediate edit 60/**61**/60 · 16 lifecycle flush before debounce 60/**61**/60 · 17 foreign writer conflict (durable writeId == foreign winner, local CAS rejected) 60/**241**/60 · 18 V1 file import retains legacy normalization (footer `File V1 đã được chuyển sang định dạng V2.`, duration 120) 120/120/120 · 19 V1 DB migration retains legacy normalization 120/120/120 · 20 pending legacy recovery + R2-B replacement supersession (`superseded` `['audio','video']`) 60/**241**/60. Invariants A–N are each mapped to specific scenarios in report §10; real App controls, real IndexedDB, deterministic transaction barriers, bounded scalar assertions only.
- **Verification (all from `remotion/`, sequential):** `studio:check` `tsc` clean + **394/394**; build ✓; `session-v2.test.mjs` **11/11**; V2 browser + F5b **8 scenarios**; 6A.1 editor; 6A.2 App **11/11**; R1 **11/11**, R2 **11/11**, R3 **8/8**, R4 **9/9**; 6A.3-A project I/O **24/24**; 6A.3-A-R1 **15/15**; 6A.3-A-R2-B **21/21**; new R3 suite **20/20**; V2 media lifetime PASS; RA-01 durable **2/2**, mixed **4/4**; preview parity **12/12**. No assertion, tolerance or timeout weakened; V1 legacy expectations untouched. Disclosed timing: the 19 gates ran on the fixed working tree at 21:37–21:58, **before** the 22:00:34+07:00 commit — the tree is identical post-commit and protected verification was re-run at HEAD `4777390`, so the parity report legitimately records `gitHead ebe3ffa`.
- **Protected engine: zero drift outside the authorized exception.** `verify-r3.sh` over **22 literal protected paths** with a positive control (`task6a3a-r3-e2e.mjs` → `583 0`), exit 0 at HEAD `4777390` and re-run at the closing docs commit (`verify-r3-final.log`, identical results); ancestry `319bb65 → fcb0174 → 3053e9e → ebe3ffa → HEAD` verified. `ebe3ffa..HEAD` is `4 2 session-v2.mjs` and `git diff --exit-code` over the other 21 paths prints **EMPTY**; cumulative `fcb0174..HEAD` is `session-v2.d.mts` +15/−0 and `session-v2.mjs` +49/−3; cumulative `319bb65..HEAD` is +93/−4, decomposing **exactly** into F5b (+44/−1), R2-B (+45/−1) and this task's IA-04 delta (+4/−2) — 44+45+4 = 93 and 1+1+2 = 4. The IA-04 correction is reported as its own incremental diff and is not conflated with the earlier accepted exceptions; `git diff --check` clean; no protected defect blocked remediation, so nothing was fixed in place and no broader exception was requested.
- **Stop:** local commits only; MP4 export and render-job restoration remain disabled; R4 and Task 6A.3-B not begun; IA-05 and IA-06 remain open; no real user session, production service, unrelated worktree, PolyStrata/model configuration, T3 Code setting, swap, kernel or memory limit touched. Full detail, the five-path source audit, caller audit, legacy-versus-canonical contract, matrix, invariant mapping, gate table, deviations and the unresolved-findings classifications: [studio-v2-task-6a3a-r3-report.md](./studio-v2-task-6a3a-r3-report.md).
