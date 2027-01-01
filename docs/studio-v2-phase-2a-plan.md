# REMAIN Studio V2 — Phase 2A Implementation Plan (Unified Native Composable Renderer & Server V2 Boundary)

> **Scope:** Phase 2A ONLY. Implement `ComposableLyricLine` and opt-in V2 rendering inside `Scene.tsx` alongside version-dispatched server upload validation (`server.mjs`) without removing V1 rendering hooks (so Phase 2B can verify frame-by-frame equivalence against V1 fixtures before retiring `LyricLine`/`WhisperLine`).

---

## 1. Objectives & Strict Invariants

1. **Zero `templateId` rendering checks:** All visual rendering, atmosphere layers, stacked history, word emphasis, and animations read strictly from `resolveCueStyle(project.style, cue, context)` and `project.style.backgroundDefaults` — never `templateId`.
2. **Preserve `WebMatch` strategy intact:** When `project.style.strategy === 'web-match'`, `Scene.tsx` renders the existing `WebMatch` sandboxed iframe layer using geometry, timing, sections, video track, and background clips identically to V1.
3. **Preserve strict export & AVC pipeline guarantees:** Never weaken `master-avc.mjs`, `expectedExportAudio`, BT.709 `scale` filter / SPS / `nclx` validation, cancellation, monotonic deadlines, or atomic `clip.mp4` publication.

---

## 2. Planned Modules & Changes

1. **`remotion/studio/components/ComposableLyricLine.tsx`:**
   - Consumes `ResolveCueResult` (`resolved`, `effective`, `diagnostics`) directly from `style-resolve.mjs`.
   - Implements unified rendering for:
     - Typography & capability-safe fonts (`effective.font.stack`, `effective.font.fontStyle`, `effective.font.fontWeight`, `sizeBaseRatio * typography.size`, `letterSpacingEm`, `lineHeight`).
     - Appearance & shadows (`color`, `accent`, `opacity`, `'none' | 'subtle' | 'whisper'` text-shadow scaled with `hasVideo`).
     - Layout (`maxWidthPct`, `position: 'center' | 'bottom'`, `bottomInsetPct`, `align: 'left' | 'center' | 'right'`).
     - Composable entrance (`classic-rise`, `aurora-rise`, `whisper-rise`, `whisper-grapheme`, `web-entry`, `ink-reveal`, `fade-in`, `none`), exit (`none`, `fade-out`, `aurora-trail`), word animation (`none`, `classic-snap`, `aurora-smooth`, `whisper-soft`, `karaoke-wipe`), and continuous drift (`none`, `hold-drift`, `whisper-drift`).
     - Preserves zero channel conflict between `ink-reveal` / `whisper-grapheme` (`grapheme-opacity`, `grapheme-blur`) and `karaoke-wipe` (`grapheme-color`).
2. **`remotion/studio/Scene.tsx` & `remotion/studio/render-entry.tsx` (version-aware dispatch):**
   - Accept `Project | ProjectV2` (`isProjectV2(project)` checks `project.version === 2`).
   - V1 (`version !== 2`): routes through untouched V1 `LyricLine` / `WhisperLine` path for baseline preservation during Phase 2A/2B verification.
   - V2 (`project.version === 2`):
     - Preloads only bundled fonts actually used by `resolveCueStyle` via `FONT_CAPABILITIES[font].bundled.descriptor` (`cormorant`, `times`).
     - Routes `project.style.strategy === 'web-match'` directly to `WebMatch`.
     - Renders background defaults explicitly from `project.style.backgroundDefaults` (`implicitShade` and `implicitWhisperAtmosphere`) whenever `project.backgroundEffects === undefined`.
     - Drives `SharedLyricFlow` when `project.style.stage.id === 'lyric-flow'`, pinning lines when `effective.pinnedOutsideFlow === true`.
     - Drives `whisperStack` + `WhisperPast` when `effective.stage === 'whisper-stack'` and outgoing `aurora-trail` when `effective.exit.id === 'aurora-trail'`.
3. **Server Schema Boundary Integration (`remotion/studio/server.mjs`):**
   - Dispatch versioned validation at upload (`server.mjs:138`):
     - `raw.version === 2` -> `validateProjectV2(raw)`.
     - Otherwise -> baseline `validateProject(raw)` (rejecting malformed V1 or unsupported versions loudly with `400`).
   - Update `videoTrackFrames` cue clamping (`server.mjs:166`):
     - Check `(project.version === 2 ? project.style.strategy === 'web-match' : project.effect?.preset === 'web-match')`.
   - Keep `expectedExportAudio`, `mediaEndSeconds`, `videoTrack` asset prep, `renderRange`, `runRenderer`, `upscaleClip`, and `master-avc.mjs` invariant checks completely intact.

---

## 3. Phase 2A Verification Plan

1. New unit/render fixture tests verifying `ComposableLyricLine` output for all 6 templates + custom cross-preset compositions (`Indie R&B + Hold Drift`, `HK97 + Karaoke Wipe`, `Classic + all 5 shared motions`, `hookEntrance: null` vs `{ id: 'none' }`) and explicit `backgroundDefaults` independence from `templateId`.
2. Server integration tests (`server-v2.test.mjs`) proving `POST /api/render` validates V2 payloads strictly, rejects tampered V2 payloads (`styleOverride.stage`, invalid `version: 3`, invalid `duration`), preserves `renderRange` + `videoTrack` clipping, and passes strict BT.709 1080p master checks on exported V2 renders.
3. Full `npm run studio:check && npm run studio:build` + baseline `server.test.mjs`, `master.test.mjs`, `color-master.test.mjs`, and E2E regression runs before entering Phase 2B pixel parity & UI work.
