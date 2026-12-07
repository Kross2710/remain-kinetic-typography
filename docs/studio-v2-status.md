# REMAIN Studio V2 — Architecture Status & Phase 0 Baseline Report

> **Branch:** `studio-v2-opencut-ui` · **Baseline SHA:** `fd835e8239f93abf7d3676d7dd0793da0fd42026` (`origin/dev`) · **Last Updated:** 2026-12-07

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
| **Phase 3** | Dark monochrome tokens (`theme.css`, No-Preflight), `react-resizable-panels`, collapsible primitives | Pending |
| **Phase 4** | OpenCut-inspired 4-zone resizable shell & compact TopBar | Pending |
| **Phase 5** | Left Library dock (Media, Lyrics, Templates/FX, Project + V1 backup export) | Pending |
| **Phase 6** | Center Preview & Contextual Collapsible Composable Inspector | Pending |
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
