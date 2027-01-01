# Studio V2 — Task 6A.1 verification and handoff

Starting checkpoint: `b74845a6818ede2d348db013736de0a234aea19c`; branch `studio-v2-opencut-ui`. Phase 5 implementation: `771f460acececb47771277502c02f946da6250a6`. Engine freeze anchor: `319bb659aabf08265b2be8b83cea744d618e8fc0`. Production baseline: `fd835e8239f93abf7d3676d7dd0793da0fd42026` (not modified or used as a test server).

## Integration mapping

| Existing UI path | 6A.1 V2 path |
|---|---|
| `changeLyrics`, line/word edits, tap, split, attachment/perspective, `TimelineTracks.onCommit` | Existing editing helpers return cue updates; `editorReducerV2` commits `CueV2[]`, retaining sparse style overrides and word timing/marks. |
| `commitTrack`, clip pick/relink, trim, split, move, mute, remove | Existing track helpers; one canonical track/cue commit. Unique clip IDs and stable source IDs remain distinct. `sources` owns File/object URL references outside the project/history and retains sources referenced by either history direction. |
| Canvas selector, section edits/visibility, background lane, Project range controls | Canonical dimension, sections, timed backgrounds and range commits. A track edit commits its duration; a legacy audio/video binding remains transient, limits the playable range without a phantom history entry, and never truncates the editable lyric clock. Without media the preview uses the document's duration. |
| Library template cards | `applyTemplate` with line overrides retained; `isTemplateCustomized` reports customization. |
| Library effect cards and Effects Inspector | Registry slots, `updateProjectStyle`, sparse `updateCueStyleOverride`, reset path/line and template actions. `resolveCueStyle` supplies effective settings and diagnostics. Stage is project-only; hook-slot fallback differs from an explicit none. |
| Undo/redo, buttons and keyboard | Accepted V2 history only, with the existing cap, no-op equality and redo invalidation. No blob or V1 preset/motion shadow fields in V2 snapshots. |
| Preview Player | `toProjectV2` plus a playback-only project view (visible range, transient perspective draft); accepted `Scene` dispatches native V2 or Web Match. `templateId` is never used to choose a renderer. |

The V2 branch is available only in Vite development at a loopback hostname with `?task6a1=1`, on an isolated port and new browser context. Fixtures can supply a validated canonical project before mounting, without using file import. No IndexedDB bootstrap, migration, autosave, project JSON control, MP4 control, or render-job restoration is reachable from this branch. Ordinary dev and built startup remain V1. Legacy UI representations without a compatible V2 meaning are not written into canonical state: e.g. no line-level `PRESETS` selector or V1 boolean motion flags, and parameter controls only where the registry offers one.

## Verification

Run from `remotion/` with isolated servers and synthetic media:

| Command | Result |
|---|---|
| `npm run studio:check` | Starting and candidate checkpoints each passed all 394 standard tests and TypeScript. No existing assertion or tolerance changed. |
| `npm run studio:build` | Pass on both checkpoints; Vite reported its chunk-size warning. Built startup ignored the dev query, rendered V1, and retained file/MP4 controls. |
| `node studio/test/task6a1-editor-e2e.mjs` | Pass: dimensions, LRC/plain lyrics, and redo invalidation; Library/Inspector cross-template results; line `none`, reset and conditional hook fallback; real track trim/split/reorder/delete and replay after undo; attach/detach, sections, timed background history; no database opens or render requests. Regression cases include a 60 s seed with no media (track omitted or explicitly empty), last-clip deletion with legacy duration metadata, and a render range constrained by shorter media through undo. |
| `node studio/test/{timeline-e2e,video-editor-e2e,lyric-ux-e2e,workspace-shell-e2e,library-e2e}.mjs` (one process per file) | All pass on the ordinary V1 path, including real 85-frame media export, attachment and direct-drag behavior, shell and navigation. |
| `STUDIO_TEST_URL=$isolated_built_url node studio/test/effects-e2e.mjs` and `STUDIO_TEST_URL=$isolated_built_url node studio/test/e2e.mjs` | Both pass on the built V1 path, including file/reload, presets, tap/playback and a real 900-frame H.264/AAC download. |
| `node studio/test/perspective-studio-e2e.mjs` | Reproduced the documented Linux baseline failure at frame 29: 2.1895 px against 2 px. Assertions after that failure were not reached; threshold retained. |
| `node studio/test/task6a1-app-references.mjs --compare studio/.studio-isolation/task6a1-v1-b74845a studio/.studio-isolation/task6a1-v2-candidate` | 12/12 exact RGB; maximum channel delta 0 in all cases. Native tolerance remains 0; Web Match remains 4. |
| `node studio/test/phase2a-capture-baseline.mjs "$out/baseline"` then `node studio/test/composable-renderer-live.mjs "$out"` (`out=$PWD/studio/.studio-isolation/task6a1-composable-live`) | 19/19 live composition checks and 27/27 exact RGB renderer comparisons. Separate fixtures; did not regenerate the pre-activation workspace references. |

The V2 workspace exercises Indie R&B + Karaoke Wipe, HK97 + Hold Drift, non-hook Whisper Grapheme, Grapheme + Karaoke Wipe, explicit no line animation, and reset to the project slot. Template apply/undo/redo and Web Match strategy are exercised in the app. The engine suite directly covers atomic slot replacement, same-ID inheritance, 100-entry history, and the unchanged perspective mapping/attached-cue rendering algorithms.

Original pre-activation fixture/PNG metadata and hashes: `remotion/studio/.studio-isolation/task6a1-v1-b74845a/manifest.json`. Candidate per-case results: `remotion/studio/.studio-isolation/task6a1-v2-candidate/comparison-report.json`. Reference hashes were checked, not replaced. Evidence is local and ignored by Git.

## Previous-agent files

- `EffectsPanelV2.tsx`: reused the typed slot/section UI, wired it to accepted APIs, added canonical controls and passed typecheck and browser verification.
- `task6a1-app-references.mjs`: retained genuine V1 capture; completed canonical seed and actual V2 app comparison without project-file import. It checks the stored fixture, metadata and stage hash.
- `vite-env.d.ts`: now required by the temporary `import.meta.env.DEV` gate; retained as the Vite client type declaration. Re-evaluate when removing the gate.

## Handoff — separate authorization required

6A.2 removes the dev query and `window.__task6a1Seed`, retains one canonical editor, and takes bootstrap ownership before enabling any saves. Use synthetic profiles to verify existing V2, first-run, and old-V1-only accept/decline/retry paths. Never write V1; preserve media IDs and tri-state names, archive the legacy session through the existing migration API, and wait until bootstrap and migration decisions settle before autosave, including fast/media-triggered and unload paths. Use V2 CAS, quota fallback and existing blob transaction semantics; no shadow history or filename-derived source IDs. Keep file import/export and MP4 unavailable in V2 until 6A.3. See the [roadmap](./studio-v2-phase-6a-plan.md) for boundaries, rollback and acceptance gates.
