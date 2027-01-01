# Task 6A.3-A-R1 — App-level File I/O Corrections

**Verdict: `TASK_6A3A_R1_COMPLETE_AWAITING_OWNER_REVIEW`** — IA-01, IA-03 and IA-06 are remediated with a complete RED→GREEN demonstration; all sixteen regression gates pass on the final tree; the protected engine has zero drift. IA-02, IA-04 and the remainder of IA-05 are **explicitly unresolved** (§8). MP4 export and render-job restoration remain disabled; R2/R3/R4 and Task 6A.3-B were not started.

- **Start SHA** `78756e8f762d4121ecafc87b79c1f707f42829d8` (verified as the authorized starting checkpoint on `studio-v2-opencut-ui`, clean tree, before any edit).
- **Implementation commit** `76cd2499abe5e69ffa312555cc5930f90fcc5315` — `fix(studio): guard project import ownership and export size compatibility`. 3 files: `studio/App.tsx` (+22/−2), `studio/test/task6a2-session-app-e2e.mjs` (+29/−4), new `studio/test/task6a3a-r1-e2e.mjs` (600 lines, 15 scenarios).
- **Closing HEAD** is the follow-up docs commit carrying this report and §19 of the status doc. Nothing was pushed, merged or deployed.
- **Evidence** lives outside the worktree at `/home/kross/6a3a-r1-evidence/` (`red/`, `green/`, `preserved/`, `gates-r1.sh`). The original independent-acceptance evidence at `/home/kross/6a3a-independent-acceptance/` is preserved unmodified.

## 1. Scope

Remediate exactly three findings from `/home/kross/6a3a-independent-acceptance/findings.md`: **IA-01** (stale asynchronous project-file reads), **IA-03** (export exceeding the App's own import limit), **IA-06** (weakened historical accessibility assertions). IA-02, IA-04 and the remainder of IA-05 were **not** remediated; their assertions and evidence are untouched and they remain classified as unresolved (§8). No storage CAS algorithm changed; no second session lifecycle system introduced; the canonical serializer and schema were not modified; the 1 MiB import limit is preserved.

## 2. IA-01 — generation guard for asynchronous project-file reads

**Defect:** `loadProjectV2` performed no request-ownership check after `await file.text()`. A stale read released after a newer import (or reset/restart/session apply) applied the obsolete document and could delete the newer document's media; the CAS accepted the write because it came from the same writer (findings.md IA-01; independent repro `observations/overlap.json`).

**Fix (`App.tsx`, `loadProjectV2`):** the function captures `projectGeneration.current` **before** the asynchronous read. After the await, a changed generation decrements `pendingFileReads` and aborts silently — the stale document is neither applied nor published; inside the catch, `setError` fires only when the generation is unchanged, so an obsolete rejection cannot surface as an error either. This reuses the established generation/sequence pattern: `invalidateSessionWork()` (`App.tsx:1050`) bumps `projectGeneration` on every takeover path (import apply, reset, restart, session apply), mirroring the existing generation check for lyric reads at `App.tsx:509`. Semantics: among overlapping imports the first read released after a takeover wins and later releases are inert; sequential imports are unaffected (both control scenarios pass at RED and GREEN).

**Coverage:** 6 defect scenarios + 2 controls (`sequential-imports-control`, `invalid-current-preserves-state`) — see the §6 table. All six fail at RED with the intended assertions and pass at GREEN.

## 3. IA-03 — export size compatibility

**Defect:** `serializeProjectV2` indents JSON; on the 464,852-byte compact fixture the pretty export was 1,130,040 bytes — over the App's own 1,048,576-byte import limit — and the App rejected its own download with "File project tối đa 1 MiB." (findings.md IA-03).

**Fix (`App.tsx`, `saveProjectV2`):** byte accounting uses the Blob's **UTF-8 size** (`new Blob([json]).size`) — never JavaScript string length. If the canonical pretty form exceeds `MAX_PROJECT_FILE_BYTES` (the existing constant from `editor.mjs`, value unchanged; the import limit is untouched), the export falls back to `JSON.stringify(JSON.parse(json))` — the **canonically equal compact form of the same document**: no fields dropped, no lyrics truncated, no project semantics altered. If even the compact form exceeds the limit, the export throws an honest Vietnamese error containing "1 MiB" **before any download**. The protected canonical serializer and schema were not modified; no new import lines were added (the constant was already imported).

**Coverage:** 5 defect scenarios + 2 controls. `large-fixture-roundtrip` reproduces the independent fixture (480 cues × 32 one-character tokens) and asserts the download fits the limit, reimports through the strict parser, and round-trips canonically. `multibyte-unicode-byte-accounting` uses a fixture that is discriminating: its compact form fits in UTF-16 code units but exceeds the limit in UTF-8 bytes, so a string-length check would wrongly accept it. `over-limit-honest-rejection` asserts no download, a `role="alert"` footer error and a byte-identical durable record. `repeated-compact-roundtrips` proves byte-stable repeated compact round-trips.

## 4. IA-06 — restored historical accessibility assertions

**Defect:** the tracked 6A.2 suite had replaced accessible-role assertions with DOM-text counts; DOM-text counting cannot see aria-label-only controls, producing a false negative (independent probe `red/observations/ia06-probe.json`: `blindSpot: true`, mp4Dom 0→0 vs mp4Role 0→1).

**Fix (test-only, `task6a2-session-app-e2e.mjs` +29/−4):** the role-based assertions are restored — the Inspector **Project** tab is activated first (the panels stay mounted but un-laid-out until activated, which is why the original counts read 0/1 instead of 1/1), role queries are scoped to `aside.inspector`, the save control is positively checked by accessible name (exactly 1), the negative MP4 role guard is retained (0), and the save download's operability is verified through `parseProjectFileV2`. A **test-local sensitivity control** `#ia06-sensitivity-control` (an aria-label-only button injected into the isolated page, asserted DOM-text 0 vs role 1, removed afterwards) proves the role query sees what text counting cannot. The control is isolated to the test context; **no production UI was modified to satisfy the test**; no tolerance, timeout budget or behavioral assertion was weakened. Suite result: **11/11**.

## 5. OOM investigation (bounded — three diagnostic runs plus kernel evidence)

The first RED run was killed by a kernel global OOM (SIGKILL, exit 137) inside `over-limit-honest-rejection`, leaving the run incomplete; per the investigation instructions a killed test is **NOT RUN**, not an intended RED failure. Three focused diagnostic runs (within the three-run budget) plus kernel evidence resolved it:

- **Run A** (`red/isolate-l6-heapcap.log`, `-rss.log`): heap-capped run produced **no V8 heap error** → the growth was not old-space.
- **Run B** (`red/isolate-l6-memusage.log`, `-rss.log`): `process.memoryUsage()` checkpoints showed node healthy at 413 MB at scenario end, growing to ~3.7 GB ~3 s later — external/native memory, not heap.
- **Run C** (`red/isolate-l6-ticker.log`): a 500 ms TRACE-gated ticker printed **zero ticks** after `download resolved: object rss=439`, then the process was SIGKILLed → the main event loop was **synchronously blocked inside the `assert.equal(download, null, msg)` failure window on a live Playwright `Download` object**.
- **Kernel evidence** (`red/kernel-oom-evidence.log`): the termination mechanism was the kernel global OOM killer; the growing process was node, not Chromium.

**Conclusion:** harness-originated unbounded native/external growth in node 26's assert-failure machinery when inspecting a live protocol object. **Fix per instructions 4/5:** a bounded scalar assertion — `assert.equal(download !== null, false, ...)` — with the behavioral assertion, fixture, deterministic ordering and timeout budget all preserved, and no Playwright object ever handed to the assert machinery. Isolated verification produced a bounded FAIL (`true !== false`, exit 1, no OOM; `red/isolate-l6-fixed.log`).

**Documented non-equivalence:** the heap-capped and diagnostic runs are **not** equivalent to the normal regression gate (capped heap, TRACE gating, and single-scenario isolation all differ from the delivered run). The final RED re-run (§6) and the GREEN run were performed uncapped and normally, on the full 15-scenario suite, with no OOM.

**Prohibitions honored:** PolyStrata was not restarted or stopped; no model or inference configuration changed; no swap, kernel or memory-limit setting touched; the large-file fixture was not reduced; no acceptance assertion was weakened.

## 6. RED → GREEN demonstration

Delivered suite `studio/test/task6a3a-r1-e2e.mjs` — real App controls, real IndexedDB (`remain-studio-v2`), deterministic synchronization (write-id polling, debounce drain), hold/release/reject injection on `File.prototype.text`, canonical-JSON and blob-hash assertions (never UI notices as sole evidence).

| scenario | finding | RED (pre-fix App, delivered suite) | GREEN (fixed) |
| --- | --- | --- | --- |
| stale-earlier-after-later-valid | IA-01 | FAIL | PASS |
| stale-earlier-after-reset | IA-01 | FAIL | PASS |
| stale-invalid-after-later-valid | IA-01 | FAIL | PASS |
| stale-rejected-promise-after-replacement | IA-01 | FAIL | PASS |
| three-overlap-out-of-order | IA-01 | FAIL | PASS |
| stale-after-media-bound | IA-01 | FAIL | PASS |
| sequential-imports-control | IA-01 control | PASS | PASS |
| invalid-current-preserves-state | IA-01 control | PASS | PASS |
| large-fixture-roundtrip | IA-03 | FAIL (1,129,974-byte download) | PASS |
| compact-fallback-canonical-equality | IA-03 | FAIL | PASS |
| multibyte-unicode-byte-accounting | IA-03 | FAIL | PASS |
| over-limit-honest-rejection | IA-03 | FAIL | PASS |
| repeated-compact-roundtrips | IA-03 | FAIL (pretty export over limit) | PASS |
| just-under-limit-accepted | IA-03 control | PASS | PASS |
| normal-export-pretty-control | IA-03 control | PASS | PASS |

**RED: 11 FAIL + 4 PASS, exit 1** (`red/task6a3a-r1-red-final-suite.log` — the *delivered* suite re-run against the pre-fix baseline by temporarily restoring HEAD's `App.tsx`; the fixed file was restored byte-identically, sha256 `e5a8baf5…`, and preserved at `preserved/App.tsx.fixed`). **GREEN: 15/15, exit 0** (`green/task6a3a-r1-green.log`). The earlier `red/task6a3a-r1-red-fixed-harness.log` shows the identical 11+4 tally on the pre-correction suite revision.

Two test-design corrections were made after the first RED run; both adjust expected values/observability, **not** the behavioral assertions under test:

1. `stale-after-media-bound` pins the expected document to the actually-bound state (`boundDoc`, with a cues pin to `canonicalDoc(LATER).cues`), because binding audio legitimately writes the tri-state filename metadata `media:{audio:'song.wav'}` into the committed document. The RED failure was genuine (the stale read replaced the content); the correction only fixes the expected value for the inert state.
2. `repeated-compact-roundtrips` pass 1 re-imports a **byte-identical** document; the writer's `persistenceKey` dedupe (`App.tsx` writeLatest) deliberately issues no new write for it, so pass 1 observes a quiescent, canonically equal state (`idle`) instead of polling for a new writeId. Pass 0 still requires a real committed write. The RED failure (`first.bytes<=MAX`) occurs before the loop in both revisions.

**Independent reviewer replay** — the independent acceptance's own `review.mjs` (same script on both sides, `red/independent-replay/` vs `green/independent-replay/`): RED `PASS roles / FAIL overlap / FAIL large` → **GREEN `PASS roles / PASS overlap / PASS large`, exit 0**. Green `large` observation: bytesOut 464,852 (was 1,130,040) and footer "Đã nạp download.json." (was "File project tối đa 1 MiB."). Green `roles` observation: after Project-tab activation role 1 / DOM 1 / visible true; the aria-label-only control measures role 1 / DOM 0. The out-of-scope IA-02/IA-04 scenarios (`migration*`, `offclock`) were not re-run as gates; their evidence remains at `/home/kross/6a3a-independent-acceptance/` unmodified.

## 7. Regression gates — commands and actual results (run from `remotion/`, sequential, fixed tree)

`gates-r1.sh` mirrors the accepted gate sequence; all logs in `green/`. Every gate exit 0; every count matches its accepted baseline.

| gate | command | actual result |
| --- | --- | --- |
| check | `npm run studio:check` | `tsc` clean; **394/394** unit tests |
| build | `npm run studio:build` | ✓ built |
| unit | `node --test studio/test/session-v2.test.mjs` | **11/11** |
| V2 browser | `node studio/test/session-v2-browser-e2e.mjs` | exit 0 |
| F5b browser | `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8** isolated Chromium scenarios |
| 6A.1 editor | `node studio/test/task6a1-editor-e2e.mjs` | exit 0 |
| 6A.2 App (IA-06 restored) | `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** |
| R1 / R2 / R3 / R4 | `node studio/test/task6a2-r{1,2,3,4}-e2e.mjs` | **11/11 · 11/11 · 8/8 · 9/9** |
| 6A.3-A project I/O | `node studio/test/task6a3a-project-io-e2e.mjs` | **24/24** |
| **6A.3-A-R1 (new)** | `node studio/test/task6a3a-r1-e2e.mjs` | **15/15** |
| media lifetime | `node /home/kross/6a2-reacceptance-evidence/life.mjs` | PASS (Undo/Redo, orphan blobs, URL revocation, reload, tab isolation, quota/relink) |
| RA-01 durable | `node /home/kross/r4-evidence/durable.mjs direct retry` | **2/2** |
| RA-01 mixed | `node /home/kross/6a2-reacceptance-evidence/mixed.mjs both emptyTrack background bothRetry` | **4/4** |
| preview parity | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs …` | **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) against the frozen pre-activation references — never regenerated |

No assertion, tolerance or timeout was weakened to achieve these results; the recorded Linux `perspective-studio-e2e` ink-shift baseline was not reached (suite deferred to 6A.3-B).

## 8. Unresolved findings — explicitly out of R1 scope

Per the task authorization these were **not** remediated; their assertions and evidence are unaltered and they remain **unresolved**:

- **IA-02 (High, blocking) — a pending V1 retry crosses the file replacement boundary.** UNRESOLVED. The explicit migration retry retains eligibility across replacement (`App.tsx:1430` at finding time); the engine's supersession logic (`session-v2.mjs:307`) and retry eligibility (`session-v2.mjs:89`) treat an unchanged filename/clip reference as continuity within a migration, an assumption the import boundary breaks. A fix requires engine-owned transaction provenance — a protected boundary; separate owner authorization required. Evidence: `/home/kross/6a3a-independent-acceptance/observations/migration.json` and `repeat/migration*.json`.
- **IA-04 (High, blocking) — durable duration changes without an edit.** UNRESOLVED. `buildSessionRecordV2` calls `storedLengthFrames` (`session.mjs:59`), taking at least `ceil(last word start × 30) + 1` — pre-existing storage behavior exposed through imported V2 files; the portable serializer did not normalize it. findings.md classifies this as a protected-boundary issue requiring separate owner authorization for any engine change. Evidence: `boundary/fractional.json`, `observations/offclock.json`, `repeat/offclock.json`.
- **IA-05 (Medium) — mandatory coverage and reporting gap (remainder).** UNRESOLVED. Original brief §7 items 13, 15, 16 and 19 still lack the distinctions/interleavings those named tracked tests do not establish, and the inaccurate claims in the 6A.3-A report §§3, 7–10, 14 and status §18 were **not** corrected in this task (out of scope; not suppressed). External checks do not satisfy the tracked-regression-coverage requirement.

## 9. Protected-engine verification

Explicit commit-range diffs over the 22 literal protected paths (`Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `session-v2.d.mts`, `WebMatch.tsx`, `web-match.ts`, `assets`, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, `export`, `remotion/src`):

- **R1 delta `78756e8..76cd249`: empty** — zero protected change in this task.
- **Cumulative `319bb65..HEAD`: only `session-v2.mjs` (+44/−1)**, the already-accepted F5b remediation (`fcb0174`); no other protected path drifts.
- A vacuous shell-variable expansion (zsh not word-splitting the path list) was detected during verification and re-run with inline paths; the results above are from the corrected runs.
- No protected defect blocked the remediation, so nothing was fixed in place and no authorization request was needed.

## 10. Changed-file inventory (complete)

```
M remotion/studio/App.tsx                              (+22/−2)
M remotion/studio/test/task6a2-session-app-e2e.mjs    (+29/−4)
A remotion/studio/test/task6a3a-r1-e2e.mjs            (new, 600 lines, 15 scenarios)
A docs/studio-v2-task-6a3a-r1-report.md               (this file, docs commit)
M docs/studio-v2-status.md                            (§19, docs commit)
```

No server, renderer, schema, serializer, migration, registry, resolver, template, session, web-match, font, export-pipeline or FFmpeg file changed.

## 11. Limitations (reported honestly)

1. The IA-01 generation guard is verified through the reachable window (deterministic hold/release injection on `File.prototype.text`); the product-side guarantee is the `projectGeneration` bump by `invalidateSessionWork()` on every takeover path, which the suite exercises through real reset/restart/import/session controls.
2. The IA-03 compact fallback is a representation-level fix: a document whose canonical **compact** form still exceeds 1 MiB cannot be exported reimportably — per findings.md IA-03 the contract is then an honest failure, which `over-limit-honest-rejection` asserts (no download, alert error, durable record untouched).
3. `over-limit-honest-rejection`'s no-download check is a bounded scalar race (4 s arm window); a download arriving after the window would still be caught by the footer and durable-state assertions, but the race itself cannot exclude arbitrarily late arrival.
4. Diagnostic runs in §5 are not equivalent to the normal regression gate (documented); the delivered RED/GREEN runs were normal, uncapped, full-suite.
5. Deferred suites (`session-edge-e2e`, `workspace-shell-e2e`, `media-e2e`, `session-e2e`, `library-e2e`, `legacy-media-e2e`, `perspective-studio-e2e`, MP4-dependent suites) remain deferred to 6A.3-B and were left byte-identical.

## 12. Stop state

Local commits only; nothing pushed, merged or deployed; no real user session, production service, unrelated worktree or T3/inference configuration touched. MP4 export and render-job restoration remain disabled (`V1_LEGACY_UI_ENABLED=false`). R2/R3/R4 and Task 6A.3-B were not begun. **Awaiting owner review.**