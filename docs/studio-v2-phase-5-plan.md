# REMAIN Studio V2 — Phase 5 Plan (Left Library Dock)

> **Prerequisite:** Phase 4 Complete (`2ebe1884064a788541af8d7a30ea1b8805dd7cf3`, report in [studio-v2-status.md](./studio-v2-status.md) §10). Phase 5 requires explicit authorization before implementation begins. The engine stays feature-frozen; this phase is Library dock content only — no renderer, schema, session, or export changes.

---

## 1. Phase 5 Objectives

1. Fill the activated Phase 4 `#workspace-library` panel with a real **left Library dock** composed of four internal sections, replacing the Phase 4 placeholder.
2. Re-home existing controls into the dock **without changing their handlers or state paths** — the dock is a new presentation host for functionality that already works in the topbar/Inspector.
3. Ship a **V1 backup export** affordance for migrated sessions (export the archived `legacy-v1-backup` as a project JSON file) with a destructive-action confirmation pattern.
4. Keep the collapsed 44px rail behavior, panel bounds, and `remain-studio:layout:v2` persistence exactly as Phase 4 shipped them; the dock inherits them for free.
5. Preserve mobile: below 781px the dock content must not regress the stacked layout (44px targets, no overflow at 320px).

## 2. Dock Composition (proposed sections)

| Section | Content | Source |
|---|---|---|
| **Media** | Audio/video import, media list with waveform thumbnails, missing-media relink affordance, tri-state media indicators | existing topbar import controls + media panel logic (`App.tsx` media handlers, `session-v2` tri-state semantics — read-only consumption) |
| **Lyrics** | Cue list / transcript overview, tap-to-seek, word-status summary | existing sync/lyric inspector content, moved not copied |
| **Templates & FX** | Style template badges (`classic`, `aurora`, `whisper`, `indie-rnb`, `hk97`, `web-match`), per-cue style slot summary via `resolveCueStyle` diagnostics | `style-templates.mjs` + `style-resolve.mjs` read-only; rendering untouched |
| **Project** | Project metadata, save/export state, V1 backup export, reset-layout control stays here | existing topbar project controls + `session.mjs` `legacy-v1-backup` read path |

Sections are internal collapsible groups (Radix `Collapsible`, already a dependency) or stacked panels with a section switcher — final choice at implementation time; the dock must not add a second tab system that competes with the Inspector's.

## 3. Tasks (draft)

1. **Library dock scaffold** — replace the Phase 4 placeholder inside the existing `libraryZone`; rail behavior, panel bounds, and prefs unchanged.
2. **Media section** — move import + media-list UI into the dock; keep all handlers, quota checks, and retry CAS semantics untouched; drag-to-timeline targets (if any) stay as-is.
3. **Lyrics section** — move/reuse cue navigation; ensure `data-selected`/cue-check semantics keep working with the Inspector's tab.
4. **Templates/FX section** — template badges + diagnostics summary only; no template application logic changes (rendering reads explicit config, never `templateId`).
5. **Project section** — metadata + V1 backup export (JSON download from the archived `legacy-v1-backup` record; never deletes V1 data; reuses existing download plumbing patterns) + existing reset-layout control.
6. **Mobile accommodation** — dock content in the stacked layout at ≤780px (likely collapsed-by-default accordion); 44px targets; no overflow at 320px.
7. **New `library-dock-e2e` suite** + updates to `media-e2e`/`session-e2e` only where controls moved (structural, documented); full matrix + screenshots re-run.

## 4. Protected Boundaries (carried forward)

Renderer (`Scene.tsx`, `ComposableLyricLine.tsx`, motion algorithms), effect registry, style resolver/templates (read-only consumption), project schema/migration, editor V2 history, session V2/V1 persistence (read-only; V1 backup export must never delete or migrate), server/export pipeline, `master-avc`, web-match runtime, `render-entry.tsx`. `App.tsx` changes are dock composition and control re-homing only. Do not activate the V2 runtime or build the Phase 6 Inspector.

## 5. Test Plan

- `npm run studio:check` (all unit tests green; new dock-logic unit tests if any pure helpers are added).
- `npm run studio:build` PASS.
- New `studio:e2e:library-dock`; regression matrix: workspace, workspace-shell, media, session, session-edge, timeline, primitives, isolation (6/6 vs HEAD refs), plus any suite whose structural assertions reference moved controls (documented updates only).
- V1 backup export verified against a synthetic V1-imported session (never a real user session).

## 6. Out of Scope

- Contextual composable Inspector content — Phase 6. Timeline engine polish, debounced waveform internals, final 1080p master verification — Phase 7. V2 runtime activation; new persistence features; cross-device pref sync.

## 7. Acceptance Criteria

1. All §5 suites green; test edits limited to documented structural recalibrations.
2. Rail collapse/expand, bounds, persistence, and reset behave exactly as in Phase 4 with the dock filled.
3. No handler duplication: every docked control drives the same state path it used before.
4. Isolation verification unchanged (6/6, web-match ≤4).
5. No horizontal overflow at the seven matrix viewports; mobile stacked layout functional.
6. Protected-engine diff: zero files; `App.tsx` diff confined to dock composition/control re-homing.

## 8. Rollback

Single reversible commit range on `studio-v2-opencut-ui`; reverting restores the Phase 4 placeholder dock (no data, storage, or engine surface touched).