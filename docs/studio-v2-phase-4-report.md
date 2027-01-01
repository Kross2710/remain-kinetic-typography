# REMAIN Studio V2 — Phase 4 Completion Report (OpenCut-Inspired Resizable Workspace)

> **Branch:** `studio-v2-opencut-ui` · **Date:** 2026-12-07 · **Engine feature freeze:** in force (no V2 runtime activation, no session migration, no export-pipeline changes).

---

## 1. Start & Final SHAs

- **Start SHA:** `78259fd535418fc17718bf51ff69d31d3e898ba4` (`docs(studio): record Phase 3 completion and Phase 4 workspace plan`)
- **Phase 4 implementation commit:** `2ebe1884064a788541af8d7a30ea1b8805dd7cf3` — `feat(studio): implement resizable OpenCut-inspired workspace`
- **Final SHA:** the docs commit immediately following this report (the last commit on `studio-v2-opencut-ui` after Phase 4; read with `git rev-parse HEAD` after that commit lands).
- Host: isolated Linux worktree `/home/kross/remain-studio-v2-opencut`; the Phase 3 dev server on port 4317 was left running and untouched; suites that need a server self-start on an ephemeral port (`startStudioServer({port: 0, dev: true})`).

## 2. Changed-File Inventory

**Modified (implementation commit `2ebe188`):**

| File | Change |
|---|---|
| `remotion/studio/App.tsx` | Workspace composition only: zone variables (`libraryZone`/`previewZone`/`inspectorZone`/`timelineZone`) rendered through the nested panel tree at ≥781px and the previous stacked order below it; compact topbar; collapsible Library rail toggle; reset-layout control; layout-pref wiring; cancel-render button contract preserved (mounted only while a job runs). No editor/session/export logic edits. |
| `remotion/studio/studio.css` | `@media(min-width:781px)` shell: `.studio` becomes a `100dvh` flex column, `.topbar` ~52px, `.workspace` fills the remainder; `[data-layout=panels]` flex rules give zones `flex:1 1 0%;min-height:0`; sticky timeline `.section-bar`/`.video-edit-controls` inside the internally-scrolling panel; collapsible rail styles; container-query clamps (`cqh`) replace the retired `calc(100dvh - 466px)` stage constant. |
| `remotion/studio/components/useWaveform.ts` | ResizeObserver recompute coalesced: width-keyed rebind + ~220ms settle debounce so panel drags cannot recompute waveform geometry mid-gesture or leave stale peaks. |
| `remotion/package.json` | New script `studio:e2e:workspace-shell`. |
| `remotion/studio/test/media-e2e.mjs` | One documented structural assertion update: the old two-column grid check is replaced by panel-group presence (`[data-group]` × 2) plus full-width Timeline geometry. Behavioral assertions (overflow, ≤780px stacking) unchanged. |
| `remotion/studio/test/timeline-e2e.mjs` | Snap-drag assertion recalibrated: px/sec derived from adjacent cue positions instead of a hardcoded +29px, because the full-width panel strip changed fit-zoom scale. Behavioral assertion (snap to the 6.00s grid) unchanged. |

**New (implementation commit `2ebe188`):**

| File | Purpose |
|---|---|
| `remotion/studio/layout-prefs.mjs` + `.d.mts` | Pure UI-only layout preference module: `LAYOUT_STORAGE_KEY = 'remain-studio:layout:v2'`, version 1, panel bounds, defaults, `parseLayoutPrefs` (safe recovery), `readStoredLayoutPrefs`/`serializeLayoutPrefs`/`writeStoredLayoutPrefs` (storage failures non-fatal), `balanceGroup` (clamp + rebalance to 100). |
| `remotion/studio/test/layout-prefs.test.mjs` | 10 unit tests (defaults, bounds clamping, version-mismatch recovery, corrupt JSON recovery, serialization round-trip, storage-failure tolerance). |
| `remotion/studio/test/workspace-shell-e2e.mjs` | New focused suite (Task 9): geometry/defaults, pointer + keyboard resize with ARIA lockstep, bounds clamping, collapsible rail, persistence/recovery/reset, breakpoint continuity, Player stability, Space/T guards, and the env-gated screenshot matrix (`STUDIO_WORKSPACE_SHOTS`). |

**Docs (follow-up docs commit):** `docs/studio-v2-status.md` (Phase 4 row + §10), `docs/studio-v2-phase-4-plan.md` (architecture correction: Timeline as full-width bottom panel), `docs/studio-v2-phase-3-report.md` (created during Phase 3, committed here), `docs/studio-v2-phase-4-report.md` (this file), `docs/studio-v2-phase-5-plan.md`.

## 3. Workspace Architecture

```
StudioWorkspace (.studio, 100dvh flex column at ≥781px)
├── TopBar (compact, ~52px: identity, project controls, import/export, save + missing-media, undo/redo, export progress)
└── main.workspace[data-layout=panels] (flex:1, min-height:0)
    └── VerticalResizableGroup  #workspace-rows
        ├── Panel #workspace-upper (62% default, 35–78%)
        │   └── HorizontalResizableGroup  #workspace-cols
        │       ├── Panel #workspace-library  (24%, 17–36%, collapsible → 44px rail)
        │       ├── Panel #workspace-preview  (48%, 32–70%)
        │       └── Panel #workspace-inspector (28%, 20–40%)
        ├── Separator #workspace-sep-rows (role=separator, keyboard resize)
        └── Panel #workspace-timeline (38% default, 22–65%, full workspace width)
```

- Below 781px the same zone variables render in the previous stacked order (`data-layout=stacked`); no zone content is duplicated.
- Fill strategy: `.stage{flex:1;min-height:0;container-type:size}` plus `cqh` clamps keep the Preview aspect-correct inside whatever panel height remains; the old `calc(100dvh - 466px)` stage height is gone.
- The Timeline panel scrolls internally (lanes + clip controls exceed 38% height); its `.section-bar` and `.video-edit-controls` rows are sticky so pointer targets never slide under the scroll.
- Separators expose `role=separator`, `aria-valuenow/min/max`, `aria-orientation`, `tabIndex=0`, `data-separator` states (react-resizable-panels v4); keyboard resize is Arrow keys with a 100-unit step, clamped by the same bounds as pointer resize.
- Layout prefs are UI-only (`layout-prefs.mjs`): panel sizes + Library collapsed state, nothing about project data, media, or sessions.

## 4. Responsive Behavior & Constraints

- **Bounds (expanded):** upper 35–78%, timeline 22–65%, library 17–36%, preview 32–70%, inspector 20–40%; collapsed rails are exempt from expanded minimums (44px). Defaults: upper/timeline 62/38, library/preview/inspector 24/48/28.
- **≥1024px:** full desktop shell, Library expanded by default.
- **781–1023px:** panel shell with Library collapsed by default (first-run only; stored prefs win).
- **≤780px:** stacked layout, 44px touch targets, zero horizontal overflow verified down to 320px.
- **Breakpoint continuity:** crossing 781px preserves editor state, media, playback position (±30-frame window across the swap, never reset), and selected cue — asserted in `workspace-shell-e2e.mjs`; the Player is never remounted by panel resizes (node identity + `isConnected` asserted).

## 5. Screenshots

Matrix written by `STUDIO_WORKSPACE_SHOTS=<dir> node studio/test/workspace-shell-e2e.mjs` to
`remotion/studio/.studio-isolation/shots-phase4/` (gitignored, regenerable; 37 PNGs):

- Viewports 1920×1080, 1440×900, 1366×768, 1024×768, 820×1180 × scenes `default`, `resize-handle` (focused separator), `library-collapsed`, `timeline-expanded`, `preview-landscape`, `preview-portrait`, `export-dialog`.
- Viewports 375×812, 320×740 × scene `default` (stacked mobile).
- Synthetic session only; no real-project data enters the captures.

## 6. Layout Persistence & Recovery Evidence

- Storage key `remain-studio:layout:v2`, version 1, UI-only fields; writes are debounced so drags do not thrash storage.
- Recovery: corrupt JSON or a foreign version falls back to defaults (panels still render, workspace usable); `source: 'recovered'` is surfaced by `readStoredLayoutPrefs`. Storage failures are non-fatal.
- Evidence: 10 unit tests in `layout-prefs.test.mjs`; e2e asserts (a) sizes survive reload within ±2%, (b) two poisoned payloads (truncated JSON, version 0) recover to defaults on fresh pages, (c) the "Đặt lại bố cục" control (Inspector → Project tab, desktop only) restores defaults, (d) desktop prefs never affect the stacked mobile layout.

## 7. Playback & Timeline Verification

- `timeline-e2e.mjs` **PASS**: click/drag/keyboard seek, shared pan, offscreen-cue mounting, fit, snap-to-grid (recalibrated drag), trim handles, split, mobile touch tap/drag and vertical-swipe page scroll.
- `video-editor-e2e.mjs` **PASS** (sticky chrome rows keep clip controls clickable inside the scrolling panel).
- `waveform-e2e.mjs`, `video-lane-e2e.mjs`, `lyric-lane-e2e.mjs`, `background-effect-lane-e2e.mjs` **PASS**.
- `workspace-shell-e2e.mjs` **PASS**: breakpoint continuity (position + selection), Player node stability across pointer and keyboard resizes, timeline full-width geometry, internal scroll without lost pointer targets.

## 8. CSS Isolation Evidence

- `preview-isolation-e2e.mjs` verification mode: **"Isolation verified: 6 fixtures match …shots-head (web-match tolerance <=4)"** — the reference set was captured under HEAD CSS (identical to Phase 3 CSS), so the 6 fixture renders (classic/aurora/whisper/indie-rnb/hk97/web-match) are pixel-identical under the Phase 4 stylesheet.
- An earlier HEAD-CSS swap capture (`shots-head/`) was byte-compared against the Phase 4 capture: 6/6 identical files.
- The app stage intentionally has no pre-Phase-4 reference: the panel layout changes stage geometry by design. The current app-stage capture lives in `shots/` as visual evidence; lyric-rendering CSS rules are untouched (the diff adds layout-wrapper rules only).

## 9. Test Commands & Results (run from `remotion/`)

| Command | Result |
|---|---|
| `npm run studio:check` | **PASS** — `tsc --noEmit` clean; `node --test studio/test/*.test.mjs` **385/385** (375 baseline + 10 new layout-prefs), 0 failed/skipped. |
| `npm run studio:build` | **PASS** (3.52s; expected >500 kB chunk advisory). |
| `node studio/test/workspace-shell-e2e.mjs` | **PASS** (functional) and **PASS** with `STUDIO_WORKSPACE_SHOTS` (37 screenshots). |
| `node studio/test/preview-isolation-e2e.mjs` (verification mode vs `shots-head`) | **PASS** (6/6 fixtures). |
| E2E matrix this phase | **PASS**: e2e, workspace, workspace-shell, timeline, effects, media, video-editor, session, session-edge, session-v2-browser, primitives, waveform, video-lane, lyric-lane, lyric-ux, legacy-media, media-lifetime, preview-lyric, background-effect-lane, background-effects-studio, perspective-e2e, progress-ui. |
| `node studio/test/perspective-studio-e2e.mjs` | **Pre-existing Linux failure, baseline-equivalent**: frame-29 preview-vs-MP4 ink-centroid distance 2.19px against the unchanged 2px tolerance. The same assertion failed at 2.87px on clean baseline `319bb65` (proven by the Phase 3 tagged-stash experiment, status doc §9.8); same assertion, same frame, tolerance untouched. Accepted as the recorded platform-variance class (§2.5). |

Structural-assertion updates (documented per authorization): `media-e2e.mjs` grid → panel-group geometry; `timeline-e2e.mjs` snap drag recalibrated to derived px/sec. No behavioral assertion was weakened or removed.

## 10. Protected-Engine Diff Verification

`git diff --name-only` (and the untracked list) filtered against the protected set — `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `server.mjs`, `master-avc.mjs`, `web-match.ts`, `WebMatch.tsx`, `render-entry.tsx`, fonts/`public-player.txt` — returns **zero files**. `App.tsx` changes are workspace composition and layout only. V2 runtime remains unactivated; no session migration ran.

## 11. Remaining Limitations & Deferred Items

- `perspective-studio-e2e` fails on this Linux host at baseline (platform ink-shift class); tracked, not addressed.
- The Library rail is a reserved placeholder (44px collapsed rail + panel header); real Library dock content is Phase 5.
- Timeline engine redesign (multi-track polish, debounced waveform internals) remains Phase 7; Phase 4 only made the host panel safe (sticky chrome, coalesced recompute).
- Keyboard separator step is 100 layout units per press (react-resizable-panels default); coarse but always clamped to the same bounds as pointer resize.
- Layout prefs are per-browser, desktop-oriented: the stacked mobile layout ignores stored panel sizes, and prefs are not synced across devices.
- Waveform settle debounce (~220ms) trades immediate feedback for drag stability; a ResizeObserver-driven recompute arrives in Phase 7.

## 12. Status Document

`docs/studio-v2-status.md` updated: roadmap row for Phase 4 marked complete with the implementation SHA, and §10 records this phase's scope, verification, and limitations.

## 13. Phase 5 Plan

See `docs/studio-v2-phase-5-plan.md` — left Library dock (Media, Lyrics, Templates/FX, Project + V1 backup export) built on the activated resizable shell, with the engine still feature-frozen.