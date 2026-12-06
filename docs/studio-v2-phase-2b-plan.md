# REMAIN Studio V2 — Phase 2B Plan (Equivalence Sign-Off, Export Acceptance & V1 Renderer Retirement)

> **Prerequisite:** Phase 2A Complete (`503a039`..Phase 2A docs commit). Phase 2B requires explicit authorization before implementation begins.

---

## 1. Phase 2B Objectives

1. **Independently certify V1 -> V2 visual and motion equivalence** across all 5 native presets (`classic`, `aurora`, `whisper`, `indie-rnb`, `hk97`), `web-match`, portrait & landscape resolutions, Vietnamese diacritics, Flow pinning, perspective, attachments, `renderRange`, and all legacy shared-motion combinations.
2. **Validate strict production export parity** across full-length real worker MP4 renders (audio, silent, `videoTrack`, background effects, BT.709 `scale`/`lutrgb`/`setparams` color, H.264 `avcC` SPS/VUI, cancellation, and cleanup).
3. **Retire legacy V1 rendering code & obsolete V1 contract tests** (`SceneV1`, `LyricLine`, `WhisperLine`, `WhisperPast`, legacy `composeWebText`) cleanly once equivalence and export acceptance gates pass with zero waivers, replacing the **7 retired V1 test files** (`effects.test.mjs`, `shared-motion.test.mjs`, `effects-types.test.ts`, `timeline.test.mjs`, `editor.test.mjs`, `web-match.test.mjs`, `whisper.test.mjs`) with canonical V2 contract suites.

---

## 2. Explicit Acceptance Criteria & Thresholds

1. **Native Equivalence Threshold:**
   - Across the expanded reference corpus (minimum 40 stills spanning every preset, word animation, continuous drift, stage transition, perspective corner preset, attachment split, and Vietnamese italic glyph cluster):
     - Structural layout / bounding box delta: `<= 1px` on active glyph ink (`max(dx, dy, dw, dh) <= 1`).
     - Color & pixel fidelity: `maxChannelDelta <= 2` and `meanAbsDelta <= 0.05` against locked V1 baseline PNGs on identical hardware/Chromium/FFmpeg toolchain (targeting exact `0` pixel delta on native frames).
     - `WebMatch` variance characterization: run repeat determinism test on unmodified V1 `WebMatch` to quantify GPU gradient dithering (`<= 3` LSB in `.au` radial blur), proving V2 `WebMatch` dispatch introduces `0` incremental delta beyond V1 baseline determinism.
2. **Live Preview-vs-Export Parity:**
   - Half-resolution `v2-preview-fixture.tsx` Player glyph ink bounds vs native `renderStill` bounds normalized delta `<= 0.004` across all native templates and cross-template combinations.
3. **Real Export Acceptance Matrix (`POST /api/render` -> `assertIs1080Master(..., { strict: true })`):**
   - Portrait (`720x1280` -> `1920x1080`) and Landscape (`1280x720` -> `1920x1080`).
   - Audio track, multi-clip `videoTrack`, silent track (`expectedExportAudio === false`), `renderRange` slice, explicit `backgroundEffects` (`lyric-shade`, `whisper-atmosphere`, `[]`), and legacy V1 JSON -> `migrateV1ToV2` -> V2 render export.
4. **Legacy Test Retirement & Replacement Plan:**
   - Audit every assertion in the 7 retired V1 test files, migrate valid invariants into `effect-registry.test.mjs`, `style-templates.test.mjs`, `style-resolve.test.mjs`, `project-v2.test.mjs`, `migrate-v1-to-v2.test.mjs`, `editor-v2.test.mjs`, `composable-renderer.test.mjs`, and explicitly document obsolete V1 preset-lock assertions removed per ADR.

---

## 3. Rollback & Activation Guard

- **Do NOT activate V2 UI or V1->V2 IndexedDB auto-migration in `App.tsx` during Phase 2B.** Phase 2B certifies engine/export readiness and removes dead V1 renderer branches (`LyricLine` / `WhisperLine`) only after Phase 2B gates pass.
- Any protected export pipeline file (`master-avc.mjs`, FFmpeg filtergraph, `expectedExportAudio`, deadlines, atomic publication, download cleanup) must remain untouched throughout Phase 2B.
