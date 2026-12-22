# Task 6A.2-R4 — RA-01: dormant background video

2026-12-22 · `studio-v2-opencut-ui` · **Local remediation verified; targeted independent acceptance pending. 6A.3 blocked.**

Clean start `ba181aabc2570c393486928e04d0051e90372694` → final implementation `4050360c82ed500a1c4ddf67d672a1917ab4c678`. The following docs-only commit closes R4; its exact HEAD and range inventory are in `/home/kross/r4-evidence/final-git.log` (a commit cannot embed its own hash). No reset to origin, push, merge or deployment.

## Reproduction and cause

The independent re-acceptance report in `/home/kross/6a2-reacceptance-evidence/` requested changes on S09/S05. On the untouched starting implementation, `red-durable.log` failed direct and retry; `red-mixed.log` failed both, emptyTrack and bothRetry, while background passed. A synthetic V2 record with `videoTrack: []` alone suffices. No migration, second tab, quota failure or lifecycle event is needed. The retry variant also proved the bytes had already been recovered before the edit.

At the starting SHA, `App.tsx:284,287,344` treats even an empty track as active, hides the missing background and suppresses its playback. `:995–1014` restores the matching entry and seeds `persistenceKey` with its version. `:824` keeps the name. But `:1037` sends **null** for the video whenever track mode is active. `session-v2.mjs:260–262,349–369` correctly interprets that as deletion, removing the key and version while retaining the record's filename. Reload then reports missing video, without a corresponding recovery control.

## Complete inventory and ownership

- `remotion/studio/App.tsx`: write the currently bound video just like audio. The same version now feeds both the comparison key and CAS save. The content token no longer depends separately on preview mode; canonical track edits still count. Keep preview `videoSrc` null in track mode. Distinguish missing background ownership from missing active playback. Show the existing Inspector controls for named dormant video, not for a track-only project.
- `remotion/studio/components/LibraryDock.tsx`: expose the existing picker/removal and Project warning for named dormant sources. Explain that the background does not play; do not claim its audio is active.
- `remotion/studio/test/task6a2-r4-e2e.mjs`: isolated Chromium, real App controls and IndexedDB, synthetic WAV/MP4, canonical V2 session API and real V1 migration retry.
- `docs/studio-v2-task-6a2-r4-report.md` and `docs/studio-v2-status.md`: this report and checkpoint tracker.

No second registry or lookup by filename. `applySession` replaces both bindings, including unusable/missing entries with null, and invalidates pending probes. Reset clears both and clip sources. Explicit removal clears the binding and writes null metadata. Unbound names and omitted metadata remain distinct; neither manufactures bytes. The original conflict latch, generation checks, CAS baseline, URL lifetime and engine-owned supersession are unchanged.

## RED → GREEN evidence

Evidence root `O=/home/kross/r4-evidence`, independent root `E=/home/kross/6a2-reacceptance-evidence`. Original scripts, logs and screenshots checked against `original.sha256`. The independent durable script hard-codes screenshot destinations: `$O/durable.mjs` differs only in that output directory. RED images are `red-direct.png`, `red-retry.png`; GREEN images are `direct.png`, `retry.png`. Other independent harnesses ran in place without edits.

`red.log` on the starting HEAD and `green1.log` after implementation identify the same test SHA-256 `23c9506fa8d8b73df1d9bd467a20beeb3bb53e5e649b366e63d7f003b47fd4a5`. The final gate log is `task6a2-r4.log`.

| Scenario | RED | GREEN |
|---|---|---|
| omitted track | pass | pass, positive control |
| empty, tracked, retry | video key gone on debounced edit | retained through wide edit, reload, tall pagehide flush and reload |
| retryReplace, replace | no dormant picker | new bytes/version; metadata-only replacement survives retry |
| missing | Project hides name | still missing after edit/reload, visible in Project and Media, relink succeeds |
| reset, conflict | pass | pass; no old media returns |

Actual stored keys, hashes and versions (final gate):

| Key | SHA-256 | Version / outcome |
|---|---|---|
| `video` (`v1-bg.mp4`) | `5bf6854368f7bed2bbc4bf4f9af22b1b6b15e1c3f9f8a925ad489f4ac04da89e` | `legacy:v1-bg.mp4` → absent on RED; same hash and version on GREEN |
| `audio` | `33e872d0ddf49d1251d26454adbdc25cb59f5a16de51cc5bde017fc1d458aa4c` | `legacy:v1.wav` unchanged |
| `clip:source` | `3daf40cc588ea2989442c0bea5ae46420019598f7d4ec199e7192e4adbf4a6d3` | `legacy:v1-clip.mp4` unchanged where present |
| replacement `video`, same name | `181874034a45659a99dc376ad040299a68532ddde05a7a0c9bdcdc533a6f14bf` | direct `0774ad75aead4af3fffbbe5bd5f93fa3`; during metadata-only `cadfff60100ac2b605d1e93a0dade518` |

During metadata-only replacement only `video` was superseded. Retry restored audio and clip without overwriting it. Untouched retry recovered all three with no supersession. V1 hashes and backup JSON were checked. Explicit Gỡ video removed only `video` and its version and set the name to null; reset left no keys or versions after reload. Another tab's replacement survived a stale edit, conflict and pagehide; reload and a fresh edit did not republish media. Empty-track writeId after wide edit `1747393843-1569921278-4290906342-151125375` was unchanged on idle reload; pagehide committed `2527405201-1233842924-1557476090-2252417346`, also stable on reload.

## Sequential verification

From `remotion/`, `unset STUDIO_TEST_URL`. See `gates.sh`, `gates` and per-command logs. RED used the same R4, durable and mixed commands before changing App. No existing assertion, tolerance, deadline test or budget was edited.

| Command | Result |
|---|---|
| `npm run studio:check` | 394/394, no deadline recurrence |
| `npm run studio:build` | pass, chunk size warning |
| `node --test studio/test/session-v2.test.mjs` | 11/11 |
| `node studio/test/session-v2-browser-e2e.mjs` | pass |
| `node studio/test/session-v2-f5b-browser-e2e.mjs` | 8 scenarios passed |
| `node studio/test/task6a1-editor-e2e.mjs` | pass |
| `node studio/test/task6a2-session-app-e2e.mjs` | 11/11 |
| `node studio/test/task6a2-r1-e2e.mjs` | 11/11 |
| `node studio/test/task6a2-r2-e2e.mjs` | 11/11 |
| `node studio/test/task6a2-r3-e2e.mjs` | 8/8 |
| `node studio/test/task6a2-r4-e2e.mjs` | 9/9 |
| `node "$O/durable.mjs" direct retry` | 2/2; engine missing video null after reload |
| `node "$E/mixed.mjs" both emptyTrack background bothRetry` | 4/4 |
| `node "$E/cross.mjs"` | **7/8, exit 1**; historical draft, see below |
| `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs "$O/parity"` | 12/12 |
| `node "$E/independent.mjs"` | final independent cross-remediation harness 10/10 |
| `node "$E/idle.mjs"` | 2/2 |
| `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs "$O/parity-final"` | 12/12, maximum channel delta 0 |

`gates.sh` exited 1 solely for the extra draft `cross.mjs`. Its clip fixture has explicit `media.video:null`, not omission. The assertion at line 303 expects only `clip:shared`; the engine also records `video`, exactly as in `$E/cross.log` and the independent report. That case stops at the assertion. The last three commands ran separately; the reviewer’s already-corrected `independent.mjs` checks the explicit null, absent original video and exact two-marker result. Neither harness was patched. Both reference manifests match on all 12 entries at pre-activation `b74845a6818ede2d348db013736de0a234aea19c`; both sets of PNG stage hashes verified (`refs.log`). Tolerances: native 0, Web Match 4.

## Protection and handoff

`$O/verify.sh` checks ancestry and literal protected paths (22 entries from the R2 checkpoint). `git diff --exit-code fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb..HEAD -- <paths>` and the R4-only protected range are empty. `git diff --numstat 319bb659aabf08265b2be8b83cea744d618e8fc0..HEAD -- <paths>` shows only the accepted F5b `session-v2.mjs` +44/−1. The entire R4 range is limited to the five paths above.

Independent reviewer: verify the clean closing SHA in `final-git.log`, compare the R4 range, rerun R4, durable (redirect screenshots to a fresh evidence directory), mixed, independent and idle. Inspect keys, versions, hashes and UI after reload, especially successful retry, same-name replacement, missing relink, explicit removal, reset and foreign replacement. Local replay is **not** independent sign-off. Injected quota is not physical disk exhaustion; synthetic pagehide is not a process kill. Already deleted bytes cannot be reconstructed from a filename. Project-file I/O and MP4 remain disabled. No real sessions or production services were used. Stop at R4.
