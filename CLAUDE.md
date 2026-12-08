# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository overview

Kinetic-typography lyric player for the song "Remain" (Christian Kuria), with three parallel implementations that must NOT be confused with each other:

1. **Vanilla web player** (repo root: `index.html`, `editor.html`, `src/`, `assets/`) — zero-dependency static app (GSAP bundled locally, lyrics embedded). Deployed to GitHub Pages; opens via `file://` or a static server. `editor.html` is the manual word-timestamp tool (Space = tap).
2. **Remotion demo composition** (`remotion/src/`) — React port of the vanilla player used for deterministic frame rendering. `src/data/` is auto-generated from `src/js/*.data.js`; the root `src/js/` files are the source of truth — regenerate, don't hand-edit.
3. **Remain Studio** (`remotion/studio/`) — the main app under active development: an Express + Vite + React (Tailwind v4 + shadcn/ui) workspace for lyric sync, effects, video editing, and MP4 export. All studio commands run **from `remotion/`**, not the repo root.

The root `package.json` is a stub with no real scripts; `remotion/package.json` holds every command. UI copy is Vietnamese — keep it Vietnamese when editing studio UI.

## Commands (run from `remotion/`)

```bash
npm ci                          # first install (also downloads headless Chromium)
npx remotion browser ensure    # ensure Remotion's browser is available
npm run studio:build           # vite build studio -> studio/dist
PORT=14317 npm run studio      # serve built UI + API on an isolated loopback port
PORT=14317 npm run studio:dev  # alternative: Vite dev mode (HMR, no build needed)
```

Checks and tests:

```bash
npm run studio:check           # tsc --noEmit && node --test studio/test/*.test.mjs
node --test studio/test/server.test.mjs   # single unit test file
STUDIO_TEST_URL=http://127.0.0.1:14317 npm run studio:e2e  # start the isolated server first; needs ffmpeg/ffprobe
node studio/test/<name>-live.mjs          # "live" scripts render real MP4s and compare (e.g. whisper-live, gpu-live)
```

Targeted e2e npm scripts (one suite each): `studio:e2e:video`, `studio:e2e:perspective`, `studio:e2e:timeline`, `studio:e2e:workspace`, `studio:e2e:workspace-shell`, `studio:e2e:media`, `studio:e2e:session`, `studio:e2e:session:edge`, `studio:e2e:isolation`, `studio:e2e:primitives`, `studio:e2e:library`.

- E2E tests use `playwright-core` with Remotion's bundled browser (`@remotion/renderer` `ensureBrowser`).
- Suites differ in server handling: those calling `startStudioServer` self-start on an ephemeral port (`video`, `perspective`, `timeline`, `session:edge`, `workspace-shell`, `library`, plus the `waveform`/`lyric-ux`/`media-lifetime`/`background-effects-studio`/`legacy-media` files); those reading `STUDIO_TEST_URL` need a server running first (`studio:e2e`, `media`, `session`, `workspace`, `effects-e2e`, `progress-ui`). Set it explicitly to the isolated server rather than relying on the default `http://127.0.0.1:4317`. `studio:e2e:isolation` serves hermetic fixtures itself and can verify app pixels against `STUDIO_ISOLATION_REF` (optionally via `STUDIO_APP_URL`). The status doc keeps the full inventory.
- Run dev-mode (`studio:dev`) browser tests sequentially — parallel dev-mode runs collide on Vite's shared HMR WebSocket port; or run them against a built `node studio/server.mjs` instance instead.
- Demo compositions: `npm run dev` (Remotion Studio), `npm run render` (16:9), `npm run render:vertical` (9:16).
- Standalone export pipeline (frame-by-frame Chrome capture, GPU flags) lives in `export/` — see `export/README.md`.
- Static preview of the root player: `python3 -m http.server 8123` from the repo root (the `.claude/launch.json` config uses this).

## Studio architecture (`remotion/studio/`)

**Data flow:** browser UI (`App.tsx`) → Express server (`server.mjs`) → Remotion `bundle()` + `renderMedia()` of `render-entry.tsx` (composition `StudioClip`) → H.264 MP4. Preview and export share the exact same `Scene.tsx` composition.

**Server invariants** (`server.mjs`) — these are deliberate and must be preserved:
- Single render slot, claimed synchronously before any await; a second render gets 409. Same-origin check rejects renders not from a Studio page.
- Whole-job monotonic deadline (12h cap) with per-phase budgets (`upscaleTimeMs`, `validateTimeMs`, startup/stall timeouts); the watchdog stands down once publication is claimed.
- Upload limits: audio 25 MiB, video 100 MiB, combined normalized sources 512 MiB; timeline max 2 hours (`project.mjs` `MAX_SECONDS`).
- Job outputs live in a temp dir with TTLs (output 30 min, record 60 s); finished jobs must be downloadable exactly once (`downloadClaimed`).
- `POST /api/render` accepts multipart-ish raw bodies (`express.raw`), `/api/render/jobs/:id` polls, `/api/render/jobs/:id/file` downloads, `/api/internal/:kind/:id` serves media to the render worker.
- Optional `gpu=1` upload flag passes `chromiumOptions: {gl: 'vulkan'}` down to the render worker (frame drawing only; encoding stays libx264).

**Project model — two versions coexist:**
- V1: `project.mjs` (`version: 1`) — cues with per-word timings, video track, background effects, perspective. Legacy schema, retained for migration and rollback.
- V2: `project-v2.mjs` (`PROJECT_FILE_VERSION_V2 = 2`) — the canonical schema: typed effect slots, `backgroundDefaults`, style templates. One-way migration `migrate-v1-to-v2.mjs`; never downgrade, never fall back to V1 fields inside V2.
- V2 is one authoritative `ProjectV2` state: there are no synchronized legacy `effect`/`cue.effect`/`cue.motion` shadow fields, and strict validation rejects them.
- `validateProjectV2` is a strict server boundary — the server does not rely on client normalization. Load project files through the version-aware parser (`parseAnyProjectFile`, `editor-v2.mjs`) and the strict schema validators.

**Style/effect resolution (V2):**
- `effect-registry.mjs` defines categories and complete slot definitions; slots are atomic discriminated unions:
  - a different effect `id` replaces the whole slot atomically (new-`id` registry defaults; never inherit parameters from the previous `id`);
  - same-`id` overrides inherit omitted parameters from the project slot;
  - `undefined` means inheritance where supported; `{ id: 'none' }` explicitly disables that slot's animation;
  - `hookEntrance: null` removes the inherited hook-specific entrance so hook cues fall back to the normal `entrance` (there, `{ id: 'none' }` means no entrance on hook cues).
- `style-resolve.mjs` `resolveCueStyle()` is the single pure resolver consumed by BOTH the renderer (`ComposableLyricLine`) and the Inspector UI — never re-implement resolution logic in either place. `evaluateStyleDiagnostics`/`DIAGNOSTIC_CODES` surface compatibility errors.
- `style-templates.mjs` applies templates by initializing explicit configuration fields; later edits are independent. Only `templateId` is metadata-only (badges, dirty-tracking, reset-to-template). Rendering reads explicit configuration and never branches on `templateId`.
- Timed `backgroundEffects` (timeline windows) and `backgroundDefaults` (project-level defaults, including atmosphere flags) are separate; neither substitutes for the other.
- `strategy: 'native' | 'web-match'` — web-match is a separate rendering strategy: the original vanilla player CSS/GSAP inside a sandboxed iframe. The vanilla assets are snapshotted (base64) into `assets/web-match/public-player.txt` by `node studio/update-web-match-assets.mjs`; after editing anything in root `src/` or `src/styles/`, re-run that updater or `studio:check` fails on byte mismatches.

**Persistence & serialization:**
- Two isolated IndexedDB databases: `remain-studio` (V1, `session.mjs`) and `remain-studio-v2` (V2, `session-v2.mjs`). The V1→V2 first-run import is one-way and read-only against V1: retry-safe, idempotent, quota-safe, archives a `legacy-v1-backup`, and never deletes legacy data automatically.
- Do not autosave until session bootstrap and migration decisions are complete; even a demo save can clobber the migration gate.
- Preserve CAS `writeId` checks and null-vs-undefined semantics; never overwrite concurrent edits by silently retrying a stale write with a newer `writeId` (concurrent-winner rejection is deliberate).
- Media keeps stable identities and tri-state filename metadata: `undefined` = omitted, `null` = removed, `string` = relinked filename. Preserve this when touching session code.
- Project JSON preserves media filename metadata but never includes binary media. Browser sessions store media blobs separately, subject to quota. Render-request project JSON must exclude the top-level `media` field — binary media is supplied through the existing multipart contract on `POST /api/render`.

**Editor state:** `editor.mjs` (V1) / `editor-v2.mjs` (V2) are pure history reducers (`HISTORY_LIMIT = 100`) storing deeply frozen snapshots; the reducer is the only mutation path. `App.tsx` wires it via `useReducer`. `parseAnyProjectFile` (`editor-v2.mjs`) is the version-aware file loader (v1 → in-memory migration, v2 → strict parse).

**UI stack:** Tailwind v4 via `@tailwindcss/vite`; `theme.css` holds semantic tokens over `studio.css` foundation primitives (dark monochrome OpenCut-inspired palette: `--workspace #09090b`, `--panel`, `--control`, `--ink #f4f4f5`, etc.; the primary CTA is white — `--primary` maps to `--ink` with a dark foreground). No Preflight is enabled on purpose — it would change native controls and the Remotion preview. `@/` alias → `studio/`. shadcn/ui (new-york) components in `components/ui/`; timeline/dropdown stay native for keyboard behavior. Root font baseline is 14px, so Tailwind numeric spacing = 14px units.

UI rules to preserve: OpenCut-inspired dark monochrome design; white primary CTA; semantic design tokens; full-width bottom Timeline; responsive, keyboard-accessible workspace (visible focus rings, 44px mobile targets); Vietnamese UI copy; no Tailwind Preflight; no workspace CSS leakage into the Remotion composition (`@source` scans app + components only); bundled cinematic fonts stay exclusive to lyric rendering.

**Renderer:** `Scene.tsx` dispatches by schema version to `SceneV1` or `SceneV2`. V2 uses one composable native renderer (`ComposableLyricLine` driven by `resolveCueStyle`) rather than per-preset renderers. Web Match is a separate iframe strategy selected by `strategy`. The composition handles video, perspective, clip-attached lyrics, karaoke wipe, and the SongChrome section bar. Self-hosted fonts in `assets/fonts/` are registered before frame 0.

## Engine feature freeze (protected modules)

Independently accepted checkpoint: `319bb659aabf08265b2be8b83cea744d618e8fc0`. Do not modify these without explicit authorization:

- Renderer and composable motion (`Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`)
- Effect registry and style resolver (`effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`)
- Canonical schema and migration algorithms (`project-v2.mjs`, `migrate-v1-to-v2.mjs`, V1 `project.mjs` validators)
- Editor history algorithms (`editor.mjs`, `editor-v2.mjs`)
- Session persistence algorithms (`session.mjs`, `session-v2.mjs`)
- Web Match runtime and asset snapshot (`web-match.ts`, `WebMatch.tsx`, `assets/web-match/public-player.txt`)
- Complete export pipeline: request validation and media prep, render entry and worker, FFmpeg processing, strict BT.709 AVC/SPS and expected-audio validation, cancellation/deadlines, atomic publication, single-use download ownership, and cleanup. This includes `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, and the standalone `export/` pipeline.

Activation and UI integration may **use** these modules through their existing APIs. If integration reveals a confirmed defect in a protected module, report reproducible evidence and stop — do not fix in place.

## Verification rules

- Verify command names against `remotion/package.json` before running them.
- Know which e2e suites self-start their server vs. require `STUDIO_TEST_URL` (see Commands); run dev-mode browser tests sequentially to avoid HMR port conflicts.
- Preserve existing behavioral assertions and visual tolerances; never weaken an assertion merely to achieve passing results.
- Consult `docs/studio-v2-status.md` for accepted platform-specific baseline failures (e.g. the recorded Linux `perspective-studio-e2e` ink-shift failure) before treating a failure as a regression.
- For visual parity, use genuine pre-change references (captured from the unmodified baseline), not post-change output.
- Verify protected files with explicit commit-range diffs (`git diff <base>..<head> -- <protected-paths>`), not merely an empty working-tree diff. Use the accepted engine checkpoint as the base when checking cumulative drift.

## Host, Git & task discipline

- Work only in the assigned development worktree; verify branch, HEAD, ancestry, and working-tree status before implementing.
- Use isolated development ports and synthetic browser profiles; never access real user sessions or browser storage.
- Do not modify production services, deployment releases, or other worktrees.
- Do not use destructive Git commands to resolve unrelated changes; no push, merge, or deployment without explicit authorization.
- Implement only the authorized task. Preserve unrelated changes and never automatically begin the next task.
- At checkpoints, run the required verification and report actual results, confirmed failures, and limitations. Update the checkpoint tracker only when in scope. Commit locally when authorized, report the exact final `HEAD`, then stop.

## Conventions

- **V2 checkpoints:** `docs/studio-v2-status.md` is the authoritative tracker for the current checkpoint, phase status, runtime activation, and accepted baseline failures. Read the relevant `docs/studio-v2-phase-*-plan.md` and `*-report.md` for the scope and evidence of an authorized phase.
- Tests: unit tests are `studio/test/*.test.mjs` run by `node --test`; `*-e2e.mjs` are Playwright; `*-live.mjs` do real renders and need ffmpeg. New studio features should add tests in the same directory following those naming patterns.
- Studio serves loopback-only by default; LAN access requires `STUDIO_BIND=0.0.0.0 STUDIO_LAN_HOST=<ip>` and there is no auth/HTTPS — don't expose it.
- `.studio-isolation/` directories hold regenerable verification screenshots (gitignored); don't treat them as source.