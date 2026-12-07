# REMAIN Studio V2 — Phase 4 Plan (OpenCut-Inspired Resizable Workspace)

> **Prerequisite:** Phase 3 Complete (`d84b7fb9bdf68c2cc7ea90625e2133b05f2d356e`, report in [studio-v2-status.md](./studio-v2-status.md) §9). Phase 4 requires explicit authorization before implementation begins. The engine stays feature-frozen; this phase is workspace chrome only.
>
> **Revision 2 (authorized scope):** the earlier draft placed the Timeline inside the center column (a nested `[Preview | Timeline]` vertical group). The authorization supersedes that: the Timeline moves **out** of the center column into a **full-width bottom panel**, and UI-only layout persistence becomes in-scope (Task 7). This document records the approved topology.

---

## 1. Phase 4 Objectives

1. Activate the Phase 3 `resizable` foundation in `App.tsx` as a **resizable desktop workspace shell** with a full-width Timeline, built from nested `ResizablePanelGroup`s (react-resizable-panels v4, added in Phase 3).
2. Replace the current CSS-grid workspace (`studio.css`: `"preview inspector" / "timeline inspector"`, inspector `minmax(296px,354px)`, `.stage` `calc(100dvh - 466px)`) with panel-group layout **without changing any zone content or behavior**.
3. Introduce the **compact TopBar** (~52px vs the current 76px min-height) and move export progress into the footer status area so export job state causes **no layout shift**.
4. Establish the Library zone as a collapsible shell slot — a slim rail when collapsed, empty placeholder until Phase 5 fills it.
5. Keep mobile (<781px) on the existing stacked single-column layout (44px touch targets, no overflow at 320px), untouched by panel groups.
6. Persist **UI-only** layout prefs (panel sizes, Library collapsed state) under `remain-studio:layout:v2` with validation, safe recovery, and a reset mechanism.
7. Verify keyboard/ARIA resize semantics, Space/T tap guards around separators, and playback/selection continuity across resizing and breakpoint transitions.

## 2. Target Layout & Zone Composition (approved topology)

```
┌──────────────────────────── TopBar (compact, ~52px) ─────────────────────────────┐
├───────────────────────────────────── VerticalResizableGroup ─────────────────────┤
│ ┌────────────────────────── UpperWorkspace (HorizontalResizableGroup) ─────────┐ │
│ │ Library (collapsible rail) │ Preview (stage + transport) │ Inspector (tabs)  │ │
│ └──────────────────────────────────────────────────────────────────────────────┘ │
│ ─────────────────────────── Timeline (FULL workspace width) ────────────────────  │
├──────────────────────────── footer status area (export progress lives here) ─────┤
└──────────────────────────────────────────────────────────────────────────────────┘
```

- **Outer** `Group orientation="vertical"`: `[UpperWorkspace | Timeline]`. The Timeline spans the **complete workspace width**, independent of Library/Inspector sizing.
- **UpperWorkspace** nested `Group orientation="horizontal"`: `[Library | Preview | Inspector]`.
- The existing `<section.viewer>`, `<aside.inspector>`, `<section.timeline>` JSX become panel children **unchanged** (extracted as zone nodes shared by both the desktop panel tree and the mobile stacked layout); no content moves between zones.
- Desktop shell: `.studio` becomes a `100dvh` flex column (TopBar / workspace / footer) so the vertical group receives a definite height; the old `calc(100dvh - 466px)` stage constant is replaced by fill-based sizing (`.stage{flex:1;min-height:0;container-type:size}` keeps the existing cqh aspect clamps).
- Panel-mode zones drop their own 1px borders (separators provide the hairlines); mobile keeps the bordered stacked look.

## 3. Layout Mechanics

- **Desktop-only activation (≥781px).** A `useSyncExternalStore`/`matchMedia('(min-width: 781px)')` hook switches between the panel-group tree (desktop) and the current stacked grid (mobile). Zones remount across the switch; App-level state (editor, media, selection, `frame`) survives, and the playhead is re-seeked to the retained frame after the swap so playback position is not lost. ResizeObserver/wheel/Player listener effects rebind on the switch.
- **Panel geometry (percentages, per authorization):**
  - Vertical: Upper default `62%` (bounds `35–78%`), Timeline default `38%` (bounds `22–65%`).
  - Horizontal: Library default `24%` (bounds `17–36%`), Preview default `48%` (bounds `32–70%`), Inspector default `28%` (bounds `20–40%`).
  - Bounds are satisfiable at every desktop viewport (mins sum ≤100 for each group); collapsed rails are exempt from expanded minimums (`collapsible` + `collapsedSize` 44px).
- **Responsive defaults:** ≥1024px full desktop; 781–1023px prefers the Library **collapsed** on first run (no stored prefs); ≤780px stacked layout with existing 44px targets. Breakpoint transitions preserve editor state, media, playback position, and selected cues.
- **Persistence (Task 7).** UI-only prefs live in `localStorage` under `remain-studio:layout:v2`, validated by the pure `studio/layout-prefs.mjs` module (version field, percentage bounds, sum-to-100 rebalancing, safe fallback to defaults on invalid/outdated data). Writes happen on `onLayoutChanged` (pointer release / keyboard only — never per drag frame); a collapsed drag persists `libraryCollapsed`, not a 0% size. A "Đặt lại bố cục" reset control (Project inspector tab) clears stored prefs and restores defaults via the imperative `setLayout` API without remounting zones. Desktop prefs never affect the mobile layout; no IndexedDB schema changes; V2 session migration is not activated.

## 4. Compact TopBar

- Reduce `.topbar` min-height `76px → ~52px`; single row: mark + product title, spacer, `Khung hình` select, `Project video mới`, export dialog trigger, `Huỷ render`.
- `Huỷ render` stays **always mounted** (disabled when idle) and the export trigger keeps a stable width, so toggling busy state shifts nothing; export progress + status move into the footer status area (single row inside the existing 43px footer) — the below-topbar progress bar is removed.
- Export CTA remains the white primary (`variant="default"` → `--primary: var(--ink)`).
- Undo/redo (timeline section bar), save indicator and missing-media indicators (Project/Media tabs) stay where they are; nothing is removed by the compaction.

## 5. App.tsx Boundaries (carried forward)

- **Layout-only changes.** New state is limited to: the breakpoint hook, Library collapsed flag, layout-prefs ref, and group/panel imperative refs. No runtime-state, persistence (session), or export-lifecycle edits beyond moving the progress element.
- Protected engine files remain untouched (same list as Phase 3 §9.8): Scene, ComposableLyricLine, motion algorithms, effect registry, style resolver, project schema/migration, editor V2 history, session V2/V1 persistence, Web Match runtime, export server, FFmpeg/BT.709 pipeline, AVC validation, cancellation/deadline semantics, atomic publication, download ownership.
- The transitional V1 renderer stays until the runtime-activation checkpoint; the canonical V2 runtime is NOT activated.
- Resize-performance work is limited to: rAF-coalescing the timeline ResizeObserver callback and debouncing `useWaveform` **sampling** (~220ms window stability) while geometry updates stay immediate — no stale geometry at rest, no timeline engine redesign (Phase 7).

## 6. Test Plan

| Suite | Expectation |
|---|---|
| `workspace-e2e`, `timeline-e2e`, `effects-e2e`, `session-e2e`, `session-edge-e2e`, `media-lifetime-e2e`, `lyric-ux-e2e`, `video-editor-e2e`, lane/waveform suites | Pass **unchanged** (behavior preservation gate) |
| `media-e2e` | One documented structural-assertion update: the `.workspace` two-column computed-grid assertion (~line 29–31) no longer applies to panel groups; replace with panel-group presence (`[data-group]` zones) + full-width-timeline geometry + the same overflow/bounds checks. Not a behavioral weakening. The ≤780px single-column assertion stays. |
| `preview-isolation-e2e` (verification vs `ref-warm`) | **Must stay 0-delta** (web-match ≤4) — proof that shell re-layout never alters composition rendering. |
| `perspective-studio-e2e` | The documented Linux failure (2.87px vs 2px) is accepted only if equivalent to baseline; tolerance is NOT loosened. |
| New `workspace-shell-e2e` | Pointer + keyboard resize per separator with `aria-valuenow` updates; min/max clamping; **full-width timeline geometry** (timeline spans the workspace regardless of Library/Inspector sizes); Library collapse/expand (44px rail); persistence after reload; invalid/outdated prefs recovery; reset control; breakpoint transitions (playback position + selection continuity during resize and across 781px); no horizontal overflow; Player never remounts on panel resize. |
| Screenshots | Matrix at 1920×1080, 1440×900, 1366×768, 1024×768, 820×1180, 375×812, 320×740 covering: default workspace, collapsed Library, expanded Timeline, portrait + landscape Preview, export dialog, focused resize handles. Stored under `.studio-isolation/` (gitignored), separate from real-project data. |
| `layout-prefs` unit tests | `studio/test/layout-prefs.test.mjs` via `node --test`: defaults round-trip, bounds clamping/rebalancing, version-mismatch and corrupt-input recovery, serialization stability. |
| `npm run studio:check`, `npm run studio:build` | Must pass with all 375 baseline standard tests preserved. |

## 7. Risks & Mitigations

- **Player reflow on drag:** stage keeps `container-type:size`; fill-based sizing is CSS-only, so no remount occurs during resize; `workspace-shell-e2e` asserts the Player instance and playhead survive a scripted drag.
- **Breakpoint remount:** zones re-mount when crossing 781px; mitigate by re-seeking the retained frame and rebinding listener effects on the layout-mode change.
- **Waveform re-analysis during resize:** sampling debounced (~220ms), geometry immediate; `waveform-e2e` (own dev server) gates bar counts, alignment, zoom/pan positions, and reload persistence.
- **Timeline pointer interactions near separators:** drag-to-pan/trim must not fight the 8px handle hit area; test trim/scrub immediately after a resize.
- **Layout-shift from export state:** always-mounted cancel button + footer-resident progress row keep TopBar/footer heights stable.
- **Viewport-height budget:** the old `calc(100dvh - 466px)` assumption disappears with fill-based sizing; verify 320×740 and 375×812 stacked layouts are structurally identical to today.

## 8. Out of Scope

- Library dock **content** (Media/Lyrics/Templates-FX/Project migration) — Phase 5.
- Contextual composable Inspector content & `collapsible` wiring — Phase 6.
- Timeline engine polish/redesign — Phase 7.
- V2 runtime activation; real-session migration; selection sync; new project-management or persistence features.

## 9. Acceptance Criteria

1. All §6 suites green; the only test edits are the documented `media-e2e` structural assertion.
2. Isolation verification vs `ref-warm` unchanged (0-delta, web-match ≤4).
3. Keyboard-only resize works on every separator (library-provided ARIA semantics intact); Space/T do not tap while a separator or panel chrome is focused.
4. Timeline spans the full workspace width at every desktop size and Library state.
5. No horizontal overflow at 1920×1080, 1440×900, 1366×768, 1024×768, 820×1180, 375×812, 320×740; mobile layout visually unchanged.
6. Layout prefs persist across reload, recover safely from invalid/outdated data, and reset on demand; mobile ignores desktop prefs.
7. Protected-engine diff: zero changes; App.tsx diff confined to layout/composition.

## 10. Rollback

Phase 4 is a single reversible commit range on `studio-v2-opencut-ui`; reverting it restores the Phase 3 grid workspace exactly (no data, storage, or engine surface is touched; the `remain-studio:layout:v2` localStorage key is ignored by earlier builds).