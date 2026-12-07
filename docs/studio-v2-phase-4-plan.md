# REMAIN Studio V2 — Phase 4 Plan (OpenCut-Inspired 4-Zone Resizable Shell & Compact TopBar)

> **Prerequisite:** Phase 3 Complete (`d84b7fb9bdf68c2cc7ea90625e2133b05f2d356e`, report in [studio-v2-status.md](./studio-v2-status.md) §9). Phase 4 requires explicit authorization before implementation begins. The engine stays feature-frozen; this phase is workspace chrome only.

---

## 1. Phase 4 Objectives

1. Activate the Phase 3 `resizable` foundation in `App.tsx` as a **4-zone desktop workspace shell**: Library (left) / Preview (center-top) / Inspector (right) / Timeline (center-bottom), built with `ResizablePanelGroup` nesting.
2. Replace the current CSS-grid workspace (`studio.css`: `"preview inspector" / "timeline inspector"`, inspector `minmax(296px,354px)`) with panel-group layout **without changing any zone content or behavior**.
3. Introduce the **compact TopBar** (~52px vs the current 76px min-height), recovering vertical budget for the stage.
4. Establish the Library zone as a shell slot only — collapsed by default, empty until Phase 5 fills it.
5. Keep mobile (<781px) on the existing stacked single-column layout, untouched.

## 2. Target Layout & Zone Composition

```
┌──────────────────────── TopBar (compact, ~52px: mark | title+status | Khung hình | Project video mới) ───┐
├────────┬───────────────────────────────────────────────────────────┬──────────────────────────────────────┤
│Library │  Preview (Player stage + transport)                      │ Inspector (5 tabs, unchanged)         │
│(rail,  ├───────────────────────────────────────────────────────────┤  contain:size, own scroll)           │
│collap- │  Timeline (tracks, snap, waveform)                       │                                      │
│sible)  │                                                           │                                      │
└────────┴───────────────────────────────────────────────────────────┴──────────────────────────────────────┘
```

Nesting maps 1:1 onto the current grid areas (inspector spans both rows today, so it stays the outer-right sibling):

- **Outer** `ResizablePanelGroup orientation="horizontal"`: `[Library | Center | Inspector]`
- **Center** nested `ResizablePanelGroup orientation="vertical"`: `[Preview | Timeline]`
- The existing `<section.viewer>`, `<section.timeline>`, `<aside.inspector>` JSX become panel children **unchanged**; no content moves between zones in this phase.

## 3. Layout Mechanics

- **Desktop-only activation (≥781px).** A `useSyncExternalStore`/`matchMedia('(min-width: 781px)')` hook switches between the panel-group tree (desktop) and the current stacked grid (mobile). Orientation is fixed per group, so the breakpoint re-render is the clean switch; panel sizes persist across the switch via library-controlled defaults.
- **Proposed bounds** (defaults chosen so the initial desktop render matches today's visual proportions):
  - Library: collapsed 0 (slim rail with expand control); expanded `240–380px`, default `280px`.
  - Center: `min 420px` (protects stage aspect at 1366px width).
  - Inspector: `296–420px`, default `328px` (today's 296–354 band widened slightly for the Phase 6 contextual inspector).
  - Vertical: Preview `min 320px`; Timeline `min 180px`, `max 45%` of the vertical group.
- **Stage sizing.** Today `.stage` is `height:clamp(190px, calc(100dvh - 466px), 500px)` — a viewport-math constant tied to the old chrome heights. Phase 4 replaces it with fill-based sizing (stage fills its Preview panel via `height:100%` + the existing `container-type:size` cqh aspect clamps), so resizes reflow smoothly and the compact TopBar's recovered ~24px is absorbed instead of hardcoded.
- **No persistence.** Panel sizes are UI-local `defaultLayout`s in this phase; durable size persistence is explicitly deferred (see §8) to keep App.tsx free of storage concerns.

## 4. Compact TopBar

- Reduce `.topbar` min-height `76px → ~52px`; single row: mark + product title, autosave/session status (moved from the Project panel hint **only if** it renders without touching persistence logic — otherwise it stays put), spacer, `Khung hình` select, `Project video mới` button.
- Controls keep Phase 3 sizes (`min-h-9` desktop / 44px mobile). Transport and `Xuất MP4` stay inside the Preview zone — they are preview chrome, not app chrome.

## 5. App.tsx Boundaries (carried forward)

- **Layout-only changes.** No runtime-state, persistence, or export-lifecycle edits. New state is limited to: the breakpoint hook and the Library collapsed/expanded UI-local flag.
- Protected engine files remain untouched (same list as Phase 3 §9.8).
- The transitional V1 renderer stays until the runtime-activation checkpoint.

## 6. Test Plan

| Suite | Expectation |
|---|---|
| `workspace-e2e`, `timeline-e2e`, `effects-e2e`, `session-e2e`, lane/lyric/preview suites | Pass **unchanged** (behavior preservation gate) |
| `media-e2e` | One documented structural-assertion update: the `.workspace` two-column computed-grid assertion (~line 31) no longer applies to panel groups; replace with panel-group presence (`[data-group]` zones) + same overflow/bounds checks. Not a behavioral weakening. |
| `preview-isolation-e2e` (verification vs `ref-warm`) | **Must stay 0-delta** (web-match ≤4) — proof that shell re-layout never alters composition rendering |
| New `workspace-shell-e2e` | Pointer + keyboard resize per separator; `aria-valuenow` live updates; min/max clamping; Library collapse/expand; compact TopBar height; single-viewport bounds at 1366×768 and 1440×900; zero horizontal overflow at 1366/1440/375/320; mobile stacked layout regression |
| Screenshots | Re-capture matrix: 1366×768, 1440×900, 375×812, 320px |
| `npm run studio:check`, `npm run studio:build` | Must pass with all baseline tests preserved |

## 7. Risks & Mitigations

- **Player reflow on drag:** continuous `ResizeObserver` work inside the Remotion Player; mitigate by keeping the stage `container-type:size` (already present) and verifying no black-frame/flicker during a scripted drag in `workspace-shell-e2e`.
- **Timeline pointer interactions near separators:** drag-to-pan/trim must not fight the 8px handle hit area; test trim/scrub immediately after a resize.
- **`contain:size` inspector + flex interplay:** inspector keeps its own scroll; assert scroll containment with an overflowing tab (Project) at minimum height.
- **Dual render paths (desktop panel tree vs mobile grid):** shared section components minimize duplication; the breakpoint hook must not remount the Player (key stability + isolation suite catch regressions).
- **Viewport-height budget:** the old `calc(100dvh - 466px)` assumption disappears with fill-based sizing; verify the 320×740 and 375×812 stacked layouts are byte-identical in structure to today.

## 8. Out of Scope

- Library dock **content** (Media/Lyrics/Templates-FX/Project migration) — Phase 5.
- Contextual composable Inspector content & `collapsible` wiring — Phase 6.
- Timeline polish, debounced waveform — Phase 7.
- Panel-size persistence; V2 runtime activation; real-session migration; selection sync.

## 9. Acceptance Criteria

1. All §6 suites green; the only test edits are the documented `media-e2e` structural assertion.
2. Isolation verification vs `ref-warm` unchanged (0-delta, web-match ≤4).
3. Keyboard-only resize works on every separator (library-provided ARIA semantics intact).
4. No horizontal overflow at 1366×768, 1440×900, 375×812, 320×740; mobile layout visually unchanged.
5. Protected-engine diff: zero changes; App.tsx diff confined to layout.

## 10. Rollback

Phase 4 is a single reversible commit range on `studio-v2-opencut-ui`; reverting it restores the Phase 3 grid workspace exactly (no data, storage, or engine surface is touched).