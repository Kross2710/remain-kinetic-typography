# REMAIN Studio V2 — Phase 5 Completion Report (Media, Lyrics, Templates & Effects Library)

> **Branch:** `studio-v2-opencut-ui` · **Date:** 2026-12-08 · **Engine feature freeze:** in force (no V2 runtime activation, no session migration, no export-pipeline changes).

---

## 1. Start & Final SHAs

- **Start SHA:** `6d73d6a794a788e5a76bdc9312dd62abb22987c2` (`docs(studio): record Phase 4 completion and Phase 5 plan`), clean tree; ancestry to the accepted engine checkpoint `319bb659aabf08265b2be8b83cea744d618e8fc0` verified.
- **Phase 5 implementation commit:** `771f460acececb47771277502c02f946da6250a6` — `feat(studio): implement workspace media and effects library`.
- **Final SHA:** the documentation commit immediately following this report (read with `git rev-parse HEAD` after the docs commit lands).
- Host: isolated Linux worktree `/home/kross/remain-studio-v2-opencut`. Isolated development ports only: the new `library-e2e` suite and all self-starting suites use `startStudioServer({port: 0})`; URL-based suites ran against a dedicated `PORT=4391` server that was stopped after the matrix. Production services and other worktrees untouched.

**Authorization delta vs the draft plan:** `studio-v2-phase-5-plan.md` predates the final authorization and proposed four sections plus a V1 backup export. The authorization superseded both: **five categories** (Templates and Effects split) and **no V1 backup export** ("Do not activate V1-to-V2 session migration or expose a misleading V1 backup action when no migration backup exists" — no migration backup exists in V1-runtime sessions). The Project category ships import/export/restart/layout-reset only; V1 export is the standard project JSON, unchanged.

## 2. Changed-File Inventory (29 files, implementation commit `771f460`)

**New:**

| File | Purpose |
|---|---|
| `remotion/studio/components/LibraryDock.tsx` | The dock: five Radix Tabs categories (Media, Lyrics, Templates, Effects, Project), sticky category header, all controls delegated to App handlers via props. No internal editor state; the only local state is the Lyrics section's `sectionKind` select (a transient UI value matching the Inspector's default). |
| `remotion/studio/components/library-dock.css` | Scoped dock styles on the existing dark-monochrome tokens: independently scrolling `[role=tabpanel]` (`overscroll-behavior: contain`), sticky `.library-header`, 36px desktop / 44px mobile nav triggers, template card and effect chip layouts. No global selectors; Tailwind Preflight remains disabled. |
| `remotion/studio/library-catalog.mjs` + `.d.mts` | Pure read-only catalog over the authoritative sources: `STYLE_TEMPLATES` + `FONT_CAPABILITIES` → template cards (name/description/strategy/preview), `effect-registry.mjs` → seven ordered effect groups (`stage, entrance, hook, exit, wordAnim, continuous, background`) with behavior descriptions and compatibility chips (`Chỉ chạy trên câu Hook`, `Chỉ chạy khi câu không chỉnh timing`), `background-effects.mjs`/`effects.mjs` labels. Imports only — the registry is never modified, and no catalog data is persisted. |
| `remotion/studio/test/library-catalog.test.mjs` | 9 unit tests (group order/labels, card metadata, strategy classification, chip derivation, preview-only flags). |
| `remotion/studio/test/library-e2e.mjs` | New focused suite (`npm run studio:e2e:library`), self-starting on an ephemeral port: navigation/keyboard/collapse, media lifecycle, lyrics + sections, V1 template semantics, Web Match strategy, read-only catalog correctness, background-effect insert/seek/remove, project import/export, Player stability, mobile 375/320 overflow + 44px targets, 10 screenshots. |

**Modified (implementation commit `771f460`):**

| File | Change |
|---|---|
| `remotion/studio/App.tsx` | Library composition only: `libraryZone` renders `<LibraryDock>` when expanded (desktop) or always (mobile stacked), with the Phase 4 rail retained for the collapsed desktop state. Every dock prop forwards an **existing** handler (`chooseMedia`, `chooseClips`, `removeMedia`, `removeClip`, `chooseLrc`, `applyLyrics`, `pickLine`, `addSection`, `toggleAttachment`, `restartSession`, project save/load, `toggleLibraryRail`). New state: one UI-only `libraryCategory` (`useState`, not persisted — layout prefs remain project-data-free). No editor/session/export logic changes; V1 runtime untouched. |
| `remotion/studio/studio.css` | Removed the Phase 4 `.library-placeholder` rule; added the dock host sizing only. |
| `remotion/package.json` | New script `studio:e2e:library`. |
| 20 test files (`test/*.mjs`) | **Selector scoping only** — the dock introduces a second tablist, so bare `getByRole('tab')` helpers are scoped to `.inspector-tabs`, and `.filename`/button lookups that collided with dock rows are scoped to `.inspector` (e.g. `e2e.mjs`, `media-e2e.mjs`, `session-e2e.mjs`, `video-editor-e2e.mjs`, `web-match-live.mjs`, `whisper-live.mjs`, `effects-bugbot-live.mjs`, …). No behavioral assertion, value, or visual tolerance changed anywhere. |

**Docs (follow-up docs commit):** `docs/studio-v2-status.md` (Phase 5 row + §11), `docs/studio-v2-phase-5-report.md` (this file), `docs/studio-v2-phase-6a-plan.md`.

## 3. Library Architecture

```
#workspace-library (Phase 4 panel, bounds/persistence unchanged)
└── .library.library-panel[data-library-category]
    ├── .library-header (sticky) — category title + live count (.subtle)
    ├── Tabs[role=tablist][aria-label="Danh mục thư viện"] (automatic activation)
    │   └── 5 icon+label triggers: Media · Lyrics · Templates · Effects · Project
    │       (selected state via aria-selected; ArrowLeft/Right/Home/End keyboard nav)
    └── TabsContent.library-content (role=tabpanel, overflow-y:auto, overscroll contained)
        └── active category only — inactive categories fully unmount (no forceMount)
```

- **No duplicate state:** the dock owns zero project/media/lyric data. All content is props from the existing App state; all actions are the existing handlers. The Inspector keeps its five-tab structure (Phase 6B will revisit it) — where a control appears in both places it drives the same state path, and hidden Inspector panels are excluded from accessibility queries so no ambiguous duplicates surface.
- **Collapse/expand:** desktop collapse renders the Phase 4 44px rail (existing `toggleLibraryRail` + `remain-studio:layout:v2` persistence); mobile always renders the dock as a stacked block (the collapsed-by-default rail preference must not hide it from phone users).
- **Read-only registry imports:** `library-catalog.mjs` consumes `effect-registry.mjs`, `style-templates.mjs`, `background-effects.mjs`, `effects.mjs` at module load; nothing in the dock writes to them, and no catalog output is persisted or fed to the V1 project model.
- **Canvas-free previews:** template cards and effect chips are CSS/typographic previews using the self-hosted bundled fonts — no Remotion Player is mounted per card, and no animated previews run simultaneously (inactive categories unmount).

## 4. Capability Matrix — functional vs preview-only

| Category | Item | State | Notes |
|---|---|---|---|
| Media | Audio import / replacement / removal | **Functional** | Existing upload handlers; object-URL lifetime and tri-state media semantics unchanged. |
| Media | Video (background) import / replacement / removal | **Functional** | Existing legacy-video path; audio-source hint reflects video-audio behavior. |
| Media | Video-track clips import / relink ("Chọn lại") / remove | **Functional** | Existing `chooseClips`/`removeClip`; attachment identity preserved. |
| Media | Missing-media indicator + removal ("Bỏ nhạc thiếu") | **Functional** | Reads the existing missing-media state; never claims relink for formats the app cannot probe. |
| Media | Lyric attachment toggle ("Gắn vào clip" / "Đưa về lời theo nhạc") | **Functional** | Existing `toggleAttachment`, shown only when a cue, clips, and a native preset exist. |
| Lyrics | LRC import (≤32 KB, immediate apply) | **Functional** | Existing `chooseLrc` — draft + cues update together; Inspector textarea mirrors it (one lyric state). |
| Lyrics | Plain-text input + "Áp dụng lời" | **Functional** | Existing `applyLyrics` path. |
| Lyrics | Cue list, selection, tap-to-seek | **Functional** | `aria-current` selection survives category switches; existing `pickLine`. |
| Lyrics | Section bar toggle, add-at-playhead, seek, remove | **Functional** | Existing `addSection`/sections workflow; default kind `verse`. |
| Templates | Classic / Aurora / Whisper / Indie R&B / HK97 cards | **Functional (V1 semantics)** | Apply sets the existing V1 `effect.preset` — the authorized V1 preset application path; badges show "Native". Canonical V2 style composition is **not** simulated through V1 effect/motion fields; it wires at the Phase 6A activation checkpoint. |
| Templates | Web Match card | **Functional, distinguished** | Badge "Web Match"; applying selects the `web-match` rendering strategy (sandboxed iframe) — visually and semantically separate from native presets; native background effects are disabled in this mode with an explicit notice. |
| Effects | Stage / Entrance / Hook / Exit / Word animation / Continuous motion groups | **Preview-only** | Registry name, category, description, behavior preview, and real compatibility chips ("Chỉ chạy trên câu Hook" etc.). **No Apply button** — applying requires canonical V2 state, so the UI never presents a functional-looking action that does nothing. |
| Effects | Background effects (Tối nền, Không khí Whisper) | **Functional** | Existing timed background-effect insertion at the playhead, timeline rows with "Tua tới"/"Gỡ", drag/drop lane unchanged; disabled with a notice under Web Match. |
| Project | JSON export ("Lưu project"), import ("Nạp project") | **Functional** | Existing V1 project-file behavior; export is the unchanged V1 JSON (clearly the V1 file format). |
| Project | "Bắt đầu lại" (restart), "Đặt lại bố cục" (layout reset) | **Functional** | Existing restart (confirm dialog for dirty video projects) and Phase 4 layout reset. |
| Project | Missing-media status line | **Functional** | `role=status`, reads existing indicators. |
| Project | V1 backup export | **Intentionally absent** | No migration backup exists in V1-runtime sessions; exposing one would be the misleading action the authorization forbids. |

## 5. Screenshots

`node studio/test/library-e2e.mjs` writes 10 PNGs to `remotion/studio/.studio-isolation/shots-phase5/` (gitignored, regenerable; synthetic project data only):

- Desktop 1440×900: `library-desktop-{media,lyrics,templates,effects,project}.png`
- Mobile 375×812 (stacked layout): `library-mobile-{media,lyrics,templates,effects,project}.png`

## 6. Responsive & Accessibility Evidence

- **Desktop:** expanded/collapsed modes both verified; collapse → ≤60px rail, expand restores the previous panel width ±4px; workspace dimensions and `remain-studio:layout:v2` persistence untouched.
- **Compact (781–1023px):** the Phase 4 rail default applies; opening the Library resizes within the existing panel bounds — Preview/Inspector keep usable geometry (asserted via panel bounds in `workspace-shell-e2e` + dock resize in `library-e2e`).
- **Mobile (≤780px):** dock renders stacked and expanded (rail preference does not hide it); all five categories reachable via the tablist; nav triggers ≥44px; `scrollWidth ≤ innerWidth` at 375×812 **and** 320×740 (zero horizontal document overflow).
- **Keyboard/ARIA:** full tablist keyboard model (ArrowRight/End/Home verified); selected state via `aria-selected`; cue selection via `aria-current`; status/alert roles on missing-media and notices; every interaction in the suite is driven through accessible roles/names. Selected category is in-memory only (not persisted) — the authorization allows persistence "only as validated UI preference if needed"; it was not needed, and layout prefs stay free of project/media data.
- **Player stability:** across all five category switches the Player node keeps identity (`isConnected` + dataset mark), the playhead never regresses, and playback continues — no unexpected resets, no remounts. Space/T guards (`workspace-shell-e2e`) unchanged; the dock adds no global key handlers.
- **No leaks between categories:** inactive categories unmount completely; object URLs are owned solely by the existing media handlers (unchanged), and waveform recomputation stays coalesced (Phase 4) — no new recompute paths.

## 7. Media Lifecycle & Playback Verification

- `library-e2e.mjs` **PASS**: audio import → named row + type meta; replacement swaps the named asset (old row detached) and the timeline length follows the re-linked source; video import shows the audio-source hint; removal detaches; clips import (2 rows), relink control present, removal leaves the sibling; missing-project import surfaces "Thiếu media: nhạc (missing-song.mp3)" and the dock hint + removal clear it; restart returns to the demo state (no clips input, demo lyrics).
- `media-lifetime-e2e.mjs` **PASS**: playable undo/redo, orphan blob removal, safe URL revocation, reload, same-origin tab isolation, quota/relink — the Phase 5 dock adds no new blob or URL paths.
- `media-e2e.mjs`, `video-editor-e2e.mjs` (real 85-frame H.264/AAC export), `session-e2e.mjs` **PASS**: upload, replacement, session restore, and export contracts unchanged.
- Playback: category switches during playback preserve node identity, playhead position, and the playing state (asserted in `library-e2e`); `e2e.mjs` re-verifies full playback + MP4 download end-to-end.

## 8. Test Commands & Results (run from `remotion/`)

| Command | Result |
|---|---|
| `npm run studio:check` | **PASS** — `tsc --noEmit` clean; `node --test studio/test/*.test.mjs` **394/394** (385 baseline + 9 new `library-catalog`), 0 failed/skipped. |
| `npm run studio:build` | **PASS** (3.60s; expected >500 kB chunk advisory). |
| `node studio/test/library-e2e.mjs` | **PASS** — full suite + 10 screenshots (self-started on an ephemeral port). |
| URL-based suites vs isolated `PORT=4391` server (`STUDIO_TEST_URL=http://127.0.0.1:4391`) | **PASS**: `e2e`, `media-e2e`, `session-e2e`, `effects-e2e`, `workspace-e2e`, `preview-isolation-e2e` (6 fixtures + app-stage shot; the first run tripped on a stale `app-stage.png` from an earlier `STUDIO_APP_URL` run — resolved by re-running with `STUDIO_APP_URL` set, regenerating the shot; no regression). |
| Self-starting suites | **PASS**: `workspace-shell-e2e`, `timeline-e2e`, `waveform-e2e`, `lyric-ux-e2e`, `background-effects-studio-e2e`, `session-edge-e2e`, `media-lifetime-e2e`, `video-editor-e2e`. |
| `node studio/test/perspective-studio-e2e.mjs` | **Pre-existing Linux failure, baseline-equivalent**: frame-29 ink-centroid 2.19px against the unchanged 2px tolerance (same assertion, same frame, same magnitude as the recorded platform-variance class; failed at 2.87px on clean baseline `319bb65`, status doc §9.8). Tolerance untouched; not addressed. |

Test-file edits were limited to documented selector scoping (20 files, second table in §2). No behavioral assertion or visual tolerance was weakened.

## 9. Protected-Engine Diff Verification

- **Phase 5 range `6d73d6a..771f460`** (29 files) filtered against the protected set — `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `server.mjs`, `master-avc.mjs`, `web-match.ts`, `WebMatch.tsx`, `render-entry.tsx`, fonts/`public-player.txt`, export/FFmpeg pipeline — returns **zero files**.
- **Cumulative range `319bb65..771f460`** (engine checkpoint → Phase 5 head, includes the accepted Phase 3/4 commits): the only name-pattern hit is `studio/test/web-match-live.mjs`, a **test harness** whose sole diff is the Phase 5 `.inspector-tabs` selector scoping — the protected Web Match runtime itself is untouched. Zero protected runtime files across the entire range.
- `App.tsx` changes are Library composition and existing-handler integration only. V2 runtime remains unactivated; no session migration ran; V1 persistence untouched.

## 10. Remaining Limitations & Deferred Items

- `perspective-studio-e2e` fails on this Linux host at baseline (platform ink-shift class); tracked, not addressed.
- The five native template cards apply **V1 presets** (the authorized semantics). Canonical V2 style composition through the typed slots waits for Phase 6A runtime activation; the catalog already presents the V2 truth read-only.
- Effects catalog is discovery + background insertion only; stage/entrance/hook/exit/word-animation/continuous actions are preview-only by design until canonical V2 state exists in the running app.
- Selected Library category is not persisted across reloads (in-memory only); persisting it as a validated UI preference is optional and can ride with Phase 6B if desired.
- The Inspector still duplicates a few relocated controls (project row, media row) pending the Phase 6B contextual Inspector; both copies drive the same state, and hidden panels are excluded from a11y queries.
- Timeline engine polish, debounced waveform internals, and final 1080p master verification remain Phase 7.

## 11. Status Document & Phase 6A

`docs/studio-v2-status.md` updated: roadmap row for Phase 5 marked complete with the implementation SHA; §11 records this phase's scope, verification, and limitations. The runtime activation plan lives in `docs/studio-v2-phase-6a-plan.md` (canonical editor state, session migration gating, persistence, missing-media recovery, undo/redo, preview props, import/export, strict render-request construction). Phase 6A/6B have **not** begun.