# Phase 3 Complete — Dark Monochrome Design System & Workspace Primitives

All work is committed locally on `studio-v2-opencut-ui`. Per the authorization's stop conditions, I'm stopping here: no Phase 4 implementation, no push/merge/deploy, no V2 runtime activation.

---

## 1. SHAs

| | SHA |
|---|---|
| Start (baseline) | `319bb659aabf08265b2be8b83cea744d618e8fc0` |
| **Phase 3 feat commit** | `d84b7fb9bdf68c2cc7ea90625e2133b05f2d356e` — 25 files, +1078/−56 |
| Docs commit | `78259fd` — status §9 + roadmap + Phase 4 plan |

Production baseline `fd835e8` untouched; working tree clean.

## 2. Changed-file inventory (commit `d84b7fb`)

- **Tokens/theme:** `theme.css` (+36 semantic aliases, `@theme inline`), `studio.css` (foundation `:root` + monochrome control/lane conversion), `index.html` (theme-color `#09090B`)
- **New primitives:** `components/ui/collapsible.tsx` (75 L), `components/ui/resizable.tsx` (45 L)
- **Refined primitives (color-only):** `button.tsx`, `input.tsx`, `native-select.tsx`, `tabs.tsx`, `textarea.tsx`
- **Token conversion:** `LyricSyncPanel.tsx`, `PerspectiveEditor.tsx`, `video-lane.css`, `lyric-block-lane.css`, `background-effect-lane.css`, `preview-lyric.css`
- **App.tsx:** exactly 1 line — "Thiếu media" badge `#140f12` → `var(--control)`; no runtime-state/persistence/export changes
- **Tests (new):** `test/preview-isolation-e2e.mjs` (142 L), `test/preview-isolation-fixture.tsx`, `test/primitives-e2e.mjs` (278 L), `test/primitives-harness.tsx` (185 L)
- **Tests (updated):** `test/media-e2e.mjs` — the only expectation change (warm amber `rgb(240,177,92)` → `rgb(244,244,245)`)
- **Infra:** `package.json` (+2 deps, +2 scripts), `package-lock.json` (+240, additions-only), root `.gitignore` (`.studio-isolation/` at any depth)

## 3. Semantic token reference (full table in status doc §9.1)

Foundation (`studio.css :root`, unlayered): `--workspace #09090b`, `--panel #121214`, `--control #1a1a1e`, `--hover #232329`, `--well #060608`, `--line #222226`, `--input-line #2e2e34`, `--ink #f4f4f5`, `--muted #a1a1aa`, `--subtle #71717a`, `--accent #f4f4f5` (timeline indicator), `--text-font` (system-ui), `--mono` (ui-monospace).
Semantic (`theme.css`, unlayered → wins cascade): `--primary`→ink / `--primary-foreground`→workspace (white CTA, dark text per architecture decision #7), `--destructive #f87171` + dark foreground (AA), `--success #6ee7b7`, `--ring #e4e4e7`, `--radius 6px` + scale, `--border/--input/--card/--popover/--secondary/--muted-foreground` aliases. Documented dual mapping: Tailwind `accent` utility → `--hover` (shadcn hover semantics) while `studio.css --accent` stays the monochrome playhead/waveform/trim color.

## 4. Primitive inventory

| Primitive | State |
|---|---|
| button, input, textarea, native-select, tabs | Refined to consistent states (hover `--hover`, focus-visible ring, disabled opacity-50, destructive dark-on-red) |
| **collapsible** (Radix 1.2.3) | NEW — `CollapsibleSection` w/ aria-expanded/controls, instant chevron, focus-return guard; not yet wired into Inspector (Phase 6) |
| **resizable** (react-resizable-panels 4.27.1) | NEW — v4 API verified; library-owned ARIA/keyboard; styled handle (1px line, 8px hit area); **not activated in App.tsx** (Phase 4) |
| checkbox, dialog, progress | Unchanged (already compatible) |

## 5. Dependencies & licenses

+`@radix-ui/react-collapsible@1.2.3`, +`react-resizable-panels@4.27.1` — both **MIT**. Lockfile additions-only: 0 removals, 0 existing-package changes. No font/asset files touched. New scripts: `studio:e2e:isolation`, `studio:e2e:primitives`.

## 6. Screenshots (12, gitignored under `.studio-isolation/`, re-captured against final build)

Harness gallery 1366×768 (default/focus/collapsible/resizable) + 375×812; app main at 1366×768, 1440×900, 375×812, 320×740; app effects tab, focus ring, and export dialog at 1366×768.

## 7. A11y / keyboard verification

Tab order + visible focus rings confirmed on harness and app; collapsible Enter/Space with focus-return-to-trigger; separator keyboard resize with live `aria-valuenow` (ArrowLeft/Right horizontal, ArrowUp/Down vertical); 44px mobile targets verified at 375×812 and 320×740 with zero horizontal overflow at all four viewports.

## 8. CSS isolation evidence

Tailwind v4.3.5, **Preflight disabled** (`@layer theme, base, components, utilities`; base layer resets only what the design system needs). Pixel proof, verification mode vs pre-Phase-3 `ref-warm`:

> **"Isolation verified: 6 fixtures + app stage match /home/kross/remain-studio-v2-opencut/remotion/.studio-isolation/ref-warm (web-match tolerance <=4)."**

0-delta on five native presets + app stage; web-match within its pre-existing dithering tolerance. Lyric rendering unchanged (protected files zero-diff).

## 9. Test commands & results

- `npm run studio:check` — **375/375 pass**, 0 fail (90.3s, exit 0). All baseline tests preserved.
- `npm run studio:build` — **PASS** (final sanity rebuild 3.37s; `tsc --noEmit` clean).
- E2E matrix, 21 runs: **20 PASS** (e2e, workspace-e2e, effects-e2e, media-e2e, timeline-e2e, video-editor-e2e, session-e2e, session-edge-e2e, preview-isolation-e2e, video-lane, lyric-lane, lyric-ux, preview-lyric, background-effect-lane, background-effects-studio, waveform, media-lifetime, legacy-media, session-v2-browser, primitives) + **1 FAIL: `perspective-studio-e2e`** — frame-29 ink centroid 2.87px vs 2px tolerance. **Proven pre-existing:** tagged-stash experiment (`phase3-perspective-baseline-check-20261207`, SHA `037aff8e…`) restored clean baseline `319bb65` and it failed identically and deterministically there — the Debian-vs-macOS ink-shift platform-variance class already recorded in status §2.5. Not a Phase 3 regression; not fixed (out of scope).

## 10. Protected-engine diff verification

Zero changes across `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, project schema/migration, `editor-v2.mjs`, `session-v2.mjs`, `session.mjs`, `server.mjs`, `master-avc.mjs`, web-match runtime, `render-entry.tsx`, and font assets. V1 transitional renderer retained.

## 11. Limitations

`perspective-studio-e2e` Linux-host failure (pre-existing, baseline-proven); resizable/collapsible verified but not activated in the app; no panel-size persistence; Inspector still the 5-tab panel, no Library dock; 14px-root rem scaling documented (`min-h-9`=31.5px; arbitrary `px` escapes by design); V2 runtime unactivated.

## 12–13. Durable docs (commit `78259fd`)

- `docs/studio-v2-status.md` — §9 Phase 3 Completion Report (all of the above) + roadmap Phase 3 → **Complete** (`d84b7fb`), Phase 4 row links the plan.
- `docs/studio-v2-phase-4-plan.md` — 4-zone resizable shell: nested `ResizablePanelGroup`s mapped 1:1 onto the current grid areas (outer horizontal `[Library | Center | Inspector]`, center vertical `[Preview | Timeline]`), desktop-only activation ≥781px with mobile keeping the stacked layout, Library as a collapsed rail until Phase 5, compact ~52px TopBar, fill-based stage sizing replacing the `calc(100dvh − 466px)` constant, one documented `media-e2e` structural-assertion update, new `workspace-shell-e2e`, isolation must stay 0-delta, risks/acceptance/rollback. Awaiting your authorization.

**Operational note:** the Phase 3 dev server on port 4317 (background task, `node studio/server.mjs`) is still running for your review — say the word and I'll stop it. Nothing was pushed, merged, or deployed; no production service or other worktree was touched.