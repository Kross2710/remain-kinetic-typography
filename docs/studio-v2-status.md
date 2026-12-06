# REMAIN Studio V2 — Architecture Status & Phase 0 Baseline Report

> **Branch:** `studio-v2-opencut-ui` · **Baseline SHA:** `fd835e8239f93abf7d3676d7dd0793da0fd42026` (`origin/dev`) · **Last Updated:** 2026-12-06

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
| **Phase 1A** | Pure composable style registry, templates, font capabilities, and resolver | **Complete** — [studio-v2-phase-1a-plan.md](./studio-v2-phase-1a-plan.md) |
| **Phase 1B** | V2 schema (`version: 2`), one-way V1 import, Undo/Redo, `remain-studio-v2` isolation, server boundary audit | Pending |
| **Phase 2A** | Opt-in unified native composable renderer (`ComposableLyricLine`) alongside legacy verification hooks | Pending |
| **Phase 2B** | Legacy preset equivalence, font loading, preview-vs-export parity, and retired-V1 test replacement | Pending |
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
- **Notes & Decisions Recorded for Phase 1B:**
  1. `backgroundDefaults` and `stage` remain strictly project-level (`CueStyleOverride` rejects `stage`, `strategy`, and `backgroundDefaults`).
  2. Switching `strategy` to `'web-match'` retains customized native typography, appearance, layout, and effect slots for round-trip return to `'native'`, while emitting `WEB_MATCH_STRATEGY`.
  3. Changing a slot `id` in an override performs atomic replacement from `EFFECT_REGISTRY` defaults + valid override params rather than merging parameters across effect types; `hookEntrance: null` and `hookEntrance: { id: 'none' }` both disable `hookEntrance` cleanly.
  4. Phase 1B remains next to implement V2 project schema (`version: 2`), `remain-studio-v2` IndexedDB isolation, one-way V1 migration + backup preservation, Undo/Redo history integration, and the server export boundary audit.
