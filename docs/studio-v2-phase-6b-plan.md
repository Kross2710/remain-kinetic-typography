# REMAIN Studio V2 — Phase 6B Plan (Center Preview & Contextual Collapsible Composable Inspector)

> **Prerequisite:** Phase 6A.3-C final integration acceptance complete — docs close `b74b2a4fc1669525fc459dec063103a3244751a6` (tree clean except `?? node_modules/`, branch `studio-v2-opencut-ui`), published runtime `a8396ce090186a9fe48e349e08bea9892f362b48` (tree `70ecf170a71b617502e50bd7d5d47732e4d412f2`), acceptance report [studio-v2-task-6a3c-report.md](./studio-v2-task-6a3c-report.md) (§31 of [studio-v2-status.md](./studio-v2-status.md)), evidence archive `/home/kross/6a3c-evidence/`. Preview parity frozen at 12/12 App references vs `/home/kross/r1-evidence/refs` with `maxChannelDelta=0` (native zero-channel tolerance; Web Match four-channel tolerance). **Phase 6B requires explicit owner authorization before implementation begins.** This document is a plan-only artifact — it authorizes no runtime, test, or protected-path edits. The engine feature freeze (anchor `319bb659aabf08265b2be8b83cea744d618e8fc0`) holds for the entire phase.

---

## 1. Objectives

1. **Full composable-style surface in the Inspector.** Every field of the frozen V2 style contracts (`ProjectStyle` typography/appearance/layout/stage/effects, `CueStyleOverride` including `flowParticipation`, `backgroundDefaults`, `strategy`) becomes editable through the existing reducer actions — no new state source, no shadow fields, no second resolver.
2. **Contextual collapsible organization.** The `Hiệu ứng` tab content is reorganized into Phase 3 `CollapsibleSection` groups (`components/ui/collapsible.tsx:52`) whose visibility and values are derived from the current scope (`project` vs `line`) and the selected line, with focus-return behavior already built into the primitive.
3. **Center Preview untouched.** The center `Player` (`App.tsx:1832`) keeps its node with zero remounts across all inspector edits; `Scene.tsx` version dispatch, `ComposableLyricLine`, and the Web Match iframe strategy are read-only consumed.
4. **Single resolver discipline preserved.** All displayed values and diagnostics come from `resolveCueStyle` (`style-resolve.mjs:301`) — the same pure resolver the renderer consumes. Bounds come from the frozen modules (`STYLE_BOUNDS`, `paramBounds`, `DURATION_BOUNDS`, `STAGGER_BOUNDS`, `DRIFT_AMOUNT_BOUNDS`) — the UI imports them, never duplicates them.
5. **`templateId` stays strictly metadata-only.** Template selection continues to route through `applyTemplate` / `resetProjectToTemplate` + `isTemplateCustomized`; no rendering or validation branches on `templateId`.
6. **One new e2e suite.** `studio/test/task6b-inspector-e2e.mjs` (self-start pattern, like the 6A task suites) plus a 7-viewport responsive check (320px–1440px) and 44px touch-target verification.

---

## 2. Current Gap Audit

### 2.1 `EffectsPanelV2.tsx` (156 lines) vs the frozen V2 contracts

**Currently exposed** (verified against source): scope select (`project`/`line`, lines 75–77); template select + reset-to-template (project scope, lines 82–89); font select over `FONT_IDS` (line 92); size number input bounded by `STYLE_BOUNDS.size` (lines 93–94); position `center`/`bottom` (line 95); align `left`/`center`/`right` (line 96); color + accent (lines 97–99); stage select, project-only (lines 101–104); four slot selects entrance/exit/wordAnim/continuous with line-scope `inherit` (lines 105–110); entrance params **duration/stagger only** (lines 111–120); `hookEntrance` select with `inherit`/`fallback` line options (lines 121–128); word-emphasis toggle (lines 129–131); hook toggle (lines 137–139); sections block (lines 140–155); diagnostics list from `resolveCueStyle` (lines 134–136); Web Match hint (line 133).

**Gaps — contract fields with no control today:**

| # | Contract field | Frozen source | Bounds / values |
|---|---|---|---|
| G1 | `typography.fontStyle` | `style-templates.mjs:74` (typography keys), `font-capabilities.mjs:56–76` | `normal`/`italic`; `cormorant` + `times` are italic-only (`supportedStyles: ['italic']`, `defaultStyle: 'italic'`) → `FONT_ITALIC_ONLY` diagnostic (`style-resolve.mjs:28`, emitted via `resolveFontCapability` at line 358) |
| G2 | `typography.sizeBaseRatio` | `STYLE_BOUNDS` (`style-templates.mjs:43`) | `{min: 0.04, max: 0.25}` |
| G3 | `typography.letterSpacingEm` | `STYLE_BOUNDS:44` | `{-0.15, 0.5}` |
| G4 | `typography.lineHeight` | `STYLE_BOUNDS:45` | `{0.8, 2.2}` |
| G5 | `appearance.opacity` | `STYLE_BOUNDS:46` | `{0, 1}` |
| G6 | `appearance.shadow` | `SHADOW_PRESETS` (`style-templates.mjs:39`) | `['none','subtle','whisper']` |
| G7 | `layout.maxWidthPct` | `STYLE_BOUNDS:47` | `{30, 100}` |
| G8 | `layout.bottomInsetPct` | `STYLE_BOUNDS:48` | `{0, 35}` |
| G9 | `backgroundDefaults` | `DEFAULT_BACKGROUND_CONFIG` + `validateBackgroundDefaults` (`effect-registry.mjs`); in `PATCH_STYLE_KEYS` (`editor-v2.mjs:74–83`) | `{implicitShade: boolean, implicitWhisperAtmosphere: boolean}`; separate from timed `backgroundEffects` |
| G10 | `strategy` | `RENDER_STRATEGIES` (`effect-registry.mjs:14`); in `PATCH_STYLE_KEYS` | `['native','web-match']`; currently only reachable by applying the `web-match` template |
| G11 | `flowParticipation` | `FLOW_PARTICIPATION_MODES` (`effect-registry.mjs:16`); override-only key (`PATCH_OVERRIDE_KEYS`, `editor-v2.mjs:86`) | `['auto','pinned']`; line scope only — absent from `PATCH_STYLE_KEYS`; `FLOW_AUTO_PINNED` diagnostic (`style-resolve.mjs:29`) |
| G12 | exit/wordAnim/continuous params | `paramBounds` per effect def (`effect-registry.mjs:217–318`) | fade-out/aurora-trail `duration` (`DURATION_BOUNDS {0.05, 2}`); karaoke-wipe `emphasisTiming` (`KARAOKE_EMPHASIS_TIMINGS ['active','always']`, `effect-registry.mjs:18`); hold-drift `amountEm` (default −0.18) / whisper-drift `amountEm` (default −0.16) within `DRIFT_AMOUNT_BOUNDS {-0.35, 0.35}` (`effect-registry.mjs:79–81`) |

All seven diagnostic codes (`DIAGNOSTIC_CODES`, `style-resolve.mjs:26–34`) already render through the existing diagnostics list; the panel must keep consuming them unchanged.

### 2.2 `editorReducerV2` action-gap confirmation

The complete action set (`editor-v2.mjs:379–466`) is exactly: `undo`, `redo`, `reset`, `commit`, `applyTemplate`, `resetProjectToTemplate`, `setProjectStyle`, `updateProjectStyle`, `setCueStyleOverride`, `updateCueStyleOverride`, `resetCueOverridePath`, `resetCueStyle`.

- **There is no dedicated action for any G1–G12 gap, and none is needed.** `PATCH_STYLE_KEYS` (`editor-v2.mjs:74–83`) = `strategy, templateId, backgroundDefaults, typography, appearance, layout, stage, effects` covers G1–G10 at project scope via `updateProjectStyle`; `PATCH_OVERRIDE_KEYS` (line 86) = `flowParticipation, typography, appearance, layout, effects` covers G1–G8, G11, G12 at line scope via `updateCueStyleOverride`; `PATCH_EFFECT_SLOTS` (line 85) = `entrance, hookEntrance, exit, wordAnim, continuous` carries slot params.
- **Flow participation specifically:** there is no `setCueFlowParticipation` action; the only mutation path is `updateCueStyleOverride` with `patch.flowParticipation` (line scope). The panel must not invent a project-scope flow control.
- **Consequence:** Phase 6B is a pure UI-integration phase over the frozen reducers and resolver. If implementation reveals a contract the reducers genuinely cannot express, that is a confirmed defect to report with evidence — never patch in place.

### 2.3 Current wiring facts (must be preserved)

- `EffectsPanelV2` is mounted at `App.tsx:1887` inside the `effects` tab; `onStyle`/`onEntranceParams` dispatch `updateProjectStyle` / `updateCueStyleOverride` (lines 1890–1893); `changeSlot` (line 808) maps line+`inherit` → `resetCueOverridePath(['effects', key])`, `fallback` → `null`, otherwise `validateSlotOverride` — atomic same-`id`/different-`id` semantics unchanged. In 6B.2, `App.tsx` will minimally widen the `EffectsPanelV2` callback props (project-scope `backgroundDefaults`/`strategy`, line-scope `flowParticipation`, and generic per-slot param updates for `exit`/`wordAnim`/`continuous`) while still dispatching exclusively through the existing frozen `updateProjectStyle` / `updateCueStyleOverride` actions.
- `resolvedCue` (`App.tsx:805`) calls `resolveCueStyle(style, cueV2, {explicitSongTiming, cueHasAttachment, hasVideo})` — the inspector's only style-truth source.
- Space/T keyboard tap guards (`tapFromKeyboard`, `App.tsx:1471–1472`) remain gated on `inspectorTab==='sync'`; the five inspector tabs (`sync/media/lyrics/effects/project`, lines 1844–1850) are unchanged.
- Workspace shell: vertical/horizontal `ResizablePanelGroup` (`App.tsx:2072–2096`) with `PANEL_BOUNDS` min/max and persisted layout prefs; stacked fallback below the desktop breakpoint. The inspector panel width bounds are owned by Phase 4 — 6B does not change them.

---

## 3. Target Architecture

```
┌─────────────── inspectorZone (5 tabs, unchanged) ───────────────┐
│ Effects tab                                                     │
│  [scope: project | line]  [template badge/reset — metadata]     │
│  ┌ CollapsibleSection "Kiểu chữ"   → typography G1–G4           │
│  ├ CollapsibleSection "Hiện diện"  → appearance G5–G6           │
│  ├ CollapsibleSection "Bố cục"     → layout G7–G8               │
│  ├ CollapsibleSection "Sân khấu & hiệu ứng" → stage + 5 slots    │
│  │    + per-slot param inputs G12 (registry paramBounds)         │
│  ├ CollapsibleSection "Nền & chiến lược" → G9 + G10 (+ flow G11 │
│  │    visible only at line scope)                                │
│  └ diagnostics list (resolveCueStyle, unchanged)                 │
└──────────────────────────────────────────────────────────────────┘
        │ existing actions only (updateProjectStyle /
        │  updateCueStyleOverride / changeSlot / resetCue*)
        ▼
  editorReducerV2 (frozen) ──► ProjectV2 ──► resolveCueStyle ──►
  Player/Scene (frozen, zero-remount)
```

- **Grouping, not restructuring:** the panel keeps its existing props/callback contract; `CollapsibleSection` replaces the flat control stack inside the `effects` tab. Default open/closed state is UI-local (`useState`), never persisted into project JSON or layout prefs (layout prefs stay Phase 4/6A-owned and UI-only).
- **Contextual behavior:** line scope shows override-aware controls with `inherit`/`fallback` options exactly as today; project scope hides line-only controls (stage is project-only; `flowParticipation` is line-only). Web Match scope keeps the existing hint (`App.tsx:133` equivalent) and disables native-only controls without unmounting the `Player`.
- **Vietnamese copy** for all new controls, reusing `EFFECT_CATEGORY_LABELS` / `EFFECT_GROUP_LABELS` (`library-catalog.mjs:13–29`), `TEMPLATE_LABELS`, `SECTION_LABELS`. New labels: Kiểu chữ (Đứng/Nghiêng), Tỉ lệ cỡ theo khung, Giãn chữ, Chiều dòng, Độ mờ, Đổ bóng (Tắt/Nhẹ/Thì thầm), Chiều rộng tối đa, Cách lề dưới, Nền (Bóng nền mặc định / Khí quyển thì thầm), Chiến lược dựng hình (Native/Web Match), Tham gia dòng lời (Tự động/Cố định).
- **Accessibility:** visible focus rings, 44px minimum targets on every new control, no Tailwind Preflight assumptions, theme tokens only (`--panel`, `--control`, `--ink`, …).
- **No new modules:** 6B adds no runtime `.mjs` files; all logic stays in `components/EffectsPanelV2.tsx` (plus any extracted presentational component under `components/`).

---

## 4. Phased Sub-Tasks

### 6B.1 — Collapsible reorganization (structure only)

1. Wrap the existing control groups of `EffectsPanelV2` in `CollapsibleSection`s per §3; keep every existing control, callback, aria attribute, and the diagnostics list intact.
2. Preserve focus-return on close (built into the primitive) and keyboard reachability of every control; no `display:none` on focused content without the primitive's focus handling.
3. Gate: `npm run studio:check`, `task6a1-editor-e2e.mjs` (self-start), `workspace-shell-e2e.mjs` (self-start; plus `workspace-e2e.mjs` against a running `STUDIO_TEST_URL` if exercised), preview parity harness (`task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs`, `maxChannelDelta=0`) — all must pass with zero behavioral diff beyond grouping.

### 6B.2 — Full contract surface (G1–G12)

1. Add the twelve gap controls, each bounded strictly by the frozen module constants (no hardcoded numbers in the panel): fontStyle constrained by `FONT_CAPABILITIES` supported styles (italic-only fonts disable `normal` and surface the `FONT_ITALIC_ONLY` diagnostic), shadow/align/position selects from `SHADOW_PRESETS`/`TEXT_ALIGNS`/`POSITION_MODES`, numeric inputs from `STYLE_BOUNDS`, `backgroundDefaults` two-checkbox group, strategy select (`native`/`web-match`), flowParticipation select (line scope only).
2. Dispatch exclusively through the existing action surface: project-scope edits → `updateProjectStyle` (keys within `PATCH_STYLE_KEYS`); line-scope edits → `updateCueStyleOverride` (keys within `PATCH_OVERRIDE_KEYS`); slot id changes keep going through `changeSlot` so atomic replacement (new `id` → registry defaults, no parameter carry-over) and `hookEntrance` three-way semantics (`undefined` inherit / `null` fallback / `{id:'none'}` disable) are untouched.
3. Per-slot param inputs (G12) render only for params present in the effective slot's `paramBounds` (entrance today; exit/wordAnim/continuous added), using the same blur-to-commit numeric pattern as the existing duration/stagger inputs.
4. Gate: extend `task6b-inspector-e2e.mjs` (introduced in 6B.3 skeleton, filled here) with atomic-replacement, same-id inheritance, `none` vs `undefined` vs `hookEntrance:null`, `flowParticipation` round-trip, and diagnostic-rendering cases; `studio:check` green.

### 6B.3 — Contextual verification, e2e, and acceptance

1. Create `studio/test/task6b-inspector-e2e.mjs` following the 6A self-start pattern (`startStudioServer` + `v2-session-fixture.mjs` helpers, synthetic profile, isolated loopback port).
2. 7-viewport responsive check — 320×740, 375×812, 768×1024, 1024×768, 1280×800, 1366×768, 1440×900: no horizontal overflow of the inspector panel, all interactive targets ≥ 44px, stacked layout below the desktop breakpoint behaves as today.
3. Zero-remount assertion: the `Player` DOM node identity is unchanged across style edits, scope switches, and strategy toggles.
4. Re-run the full acceptance battery: `studio:build`; `studio:check`; parity 12/12 `maxChannelDelta=0` (Web Match four-channel tolerance unchanged); the V2-active e2e suites from the 6A.3-C gate list that remain green today; protected-path commit-range diff empty (§5).
5. Docs: status doc §3 Phase 6B row → Complete with commit SHA; report doc `docs/studio-v2-task-6b-report.md`; local commit only, report exact HEAD + tree SHA; no push/merge/PR.

---

## 5. Protected Boundaries

- **The 139-path protected inventory** (`/home/kross/6a3b1-evidence/protected-paths.txt`, verified identical to `/home/kross/6a3a-r6-evidence/protected/protected-paths.txt`) is read-only throughout 6B. Explicitly included frozen modules: `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, V1 `project.mjs` validators, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `export-snapshot.mjs`, `web-match.ts`, `WebMatch.tsx`, `assets/web-match/public-player.txt`, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, and the entire `export/` pipeline.
- **Verification is by commit-range diff, not working-tree diff:** `git diff a8396ce090186a9fe48e349e08bea9892f362b48..<head> -- $(cat /home/kross/6a3b1-evidence/protected-paths.txt)` (and `3b199e4..<head>`) must be **empty** at every sub-task checkpoint, and the cumulative delta since engine freeze `git diff --numstat 319bb659aabf08265b2be8b83cea744d618e8fc0..<head> -- $(cat /home/kross/6a3b1-evidence/protected-paths.txt)` must remain strictly `session-v2.mjs` (`+93/−4`), `session-v2.d.mts` (`+15/−0`), and `session.d.mts` (`+1/−1`), with `export-snapshot.mjs`/`.d.mts` byte-identical to `3b199e4`.
- **No edits to:** `remotion/studio/test/` beyond the single new `task6b-inspector-e2e.mjs`; any evidence/acceptance/publication directory; `/home/kross/r1-evidence/refs`; production services, deployment releases, or other worktrees.
- **Confirmed-defect rule:** if a frozen contract cannot express a needed UI behavior (e.g., a reducer gap beyond §2.2), report reproducible evidence and stop — never fix in place, never weaken an assertion or tolerance.
- Phase 4/5/6A guarantees are preserved: resizable shell + persisted layout prefs, Library dock five categories, gated one-way V1→V2 migration, CAS `writeId` checks, media tri-state (`undefined`/`null`/`string`), autosave-after-bootstrap ordering.

---

## 6. Verification & Acceptance

| Gate | Command (from `remotion/`) | Expected |
|---|---|---|
| Types + unit | `npm run studio:check` (`tsc --noEmit && node --test studio/test/*.test.mjs`) | All pass, count ≥ 6A.3-C baseline (402/402) |
| Build | `npm run studio:build` | Success |
| New suite | `node studio/test/task6b-inspector-e2e.mjs` (self-start) | All cases pass; 7 viewports 320–1440px; 44px targets |
| Editor regression | `node studio/test/task6a1-editor-e2e.mjs` (self-start) | Pass |
| Workspace | `node studio/test/workspace-shell-e2e.mjs` (self-start) | Pass |
| Preview parity | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs <out>` | 12/12, `maxChannelDelta=0`; Web Match tolerance 4 unchanged |
| Protected drift | `git diff a8396ce..<head> -- <139 paths>` & `git diff --numstat 319bb65..<head> -- <139 paths>` | 0 new drift; cumulative delta strictly `session-v2.mjs` +93/−4, `session-v2.d.mts` +15/−0, `session.d.mts` +1/−1; `export-snapshot.*` byte-identical to `3b199e4` |
| Baseline failures | accepted `perspective-studio-e2e` Linux ink-shift failure per [studio-v2-status.md](./studio-v2-status.md) | Unchanged, not treated as regression |

Acceptance additionally requires: Vietnamese copy on all new controls; `templateId` still metadata-only (badge/dirty/reset only); no rendering branch on `templateId`; the center `Player` never remounts; and the final docs commit reported with exact HEAD + tree SHAs.

---

## 7. Out of Scope & Rollback

**Out of scope (deferred):**
- The nine legacy `Preset chữ` E2E scripts — `drift-only-live.mjs`, `effects-e2e.mjs`, `library-e2e.mjs`, `lyric-ux-e2e.mjs`, `perspective-studio-e2e.mjs`, `shared-motion-live.mjs`, `timeline-e2e.mjs`, `web-match-live.mjs`, `whisper-live.mjs` — stay deferred to Phase 7 (per the 6A.3-C handoff); they are not rewritten, skipped silently, or touched here.
- Phase 7 items: multi-track timeline polish, debounced waveform, E2E label updates, final BT.709 1080p master verification.
- New effect categories/ids, schema changes, migration changes, session changes, server changes, export-pipeline changes — all frozen.
- V1 runtime/legacy UI (`V1_LEGACY_UI_ENABLED` path) and any V2→V1 downgrade.

**Rollback:**
- This plan document + the §3 status row are reverted with a single local `git revert` (docs-only commit).
- Future 6B implementation rolls back per sub-task commit (6B.1/6B.2/6B.3 each land as isolated local commits); reverts never rewrite history, never force-push, and preserve the engine-freeze ancestry. No push, merge, PR, or deployment is authorized by this plan.
