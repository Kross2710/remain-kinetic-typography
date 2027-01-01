# Task 6A.2-R1 — Persistence Ordering and Ownership

**Status:** implemented and verified locally; not pushed, merged or deployed.
**Branch:** `studio-v2-opencut-ui` · **Start SHA:** `c6299659b6606838333a12e93dd7f337113ec8b0` (branch tip at authorization; remote-aligned, clean).

## 1. Scope

Independent 6A.2 storage acceptance returned REQUEST CHANGES. This task remediates only:

- **S01** — idle autosave write churn.
- **S02** — overlapping local saves, lost latest state, and reset ordering.
- **S07-A** — CAS conflict visibility and safe recovery.

R2, R3, migration consent/retry semantics, 6A.3, file import/export and MP4 jobs are out of scope. The original independent storage acceptance report and its `.studio-isolation/independent62/` artifacts were not found in the repository or on disk; per authorization the evidence was **reconstructed** from the task brief and the existing harnesses, and the original failure evidence is preserved outside the worktree under `/home/kross/r1-evidence/`.

## 2. Proven root causes

**S01 (idle churn).** `sessionContent` depended on `sections`, which defaulted to a fresh `v2.sections ?? []` identity on every render; a successful save bumped `sessionSavedAt`, re-rendered the App, invalidated `project`/`sections`/`sessionContent`, and re-triggered the debounce. Instrumented proof (gitignored `.studio-isolation/trigger.mjs`, diagnostic only): default sections produced **5 commits** over one observation with identical JSON SHA-256 `349ba297547826eeaa90c64bf91b0d7e4720b4e5cca0a3f1f2e8ba9913ac9049`; a stable empty-array control produced **1**. The trigger matched the suggested cause before any production edit.

**S02 (overlap/reset).** The old `savingContent`/`supersededContent` pair compared individual React identities, not one serialized owner, so a second ordinary save could start while the first was in flight and a later commit could carry an older document. Reset bumped `projectGeneration` but did not settle the in-flight writer, so a pre-reset transaction could commit after the reset and resurrect stale cues/media.

**S07-A (silent conflict).** A rejected CAS write was marked superseded and swallowed; the tab kept showing a stale "đã tự lưu lúc …" and never surfaced the foreign winner.

**Discrepancy recorded (not weakened).** The delayed pre-reset probe case **passed at baseline** (`red-replay.log`: `PASS delayedProbe`); it is retained as a regression control, not claimed as a reproduced defect. The tracked `media-lifetime-e2e.mjs` assumes the legacy V1 database and MP4 UI; only a gitignored V2-adapted copy was executed, and the tracked legacy suite is unchanged.

## 3. Implementation (`remotion/studio/App.tsx`, +84/−37)

- **Stable identities:** `EMPTY_SECTIONS` replaces the fresh `[]`; `sessionContent` depends on `[canonicalProject, audio, video, videoMode, expectedMedia, currentSources]`.
- **Durable comparison:** `persistenceKey(record, media, clips)` compares the canonical JSON, persisted `view.pxPerSec`/`scrollX`, audio/video attachment versions and sorted clip versions — never `savedAt` or preview-only identity. The restored key is seeded from the actual snapshot in `applySession`, so editing a restored project back to identical durable contents writes nothing (`restoredNoop`).
- **One writer:** `writer={running,pending,conflict}`; `persistSession` coalesces wake-ups, `writeLatest` reads the newest committed render each pass, at most one ordinary save in flight, and the loop drains pending revisions in order. Failed operations set `saveState='failed'` without deadlocking later work.
- **Reset:** `restartSession` clears `writer.pending`, the debounce timer and `viewTouched`, then bumps the generation; a pre-reset transaction may still commit, so its `writeId`/`key` advance (durable ownership) but its timestamp/content token/warnings are discarded.
- **Conflict:** a non-committed CAS outcome sets `queue.conflict`, stops ordinary persistence, keeps local edits in memory, suppresses the misleading saved-time message, and shows a Vietnamese `role="alert"` panel with an explicit confirm-to-reload recovery ("Tải phiên đã lưu"). A foreign `writeId` is never adopted to replay stale data.
- Engine untouched: `saveSessionV2` CAS algorithm, migration decisions and canonical schema are unchanged.

## 4. RED evidence (baseline `c6299659`, reconstructed)

`/home/kross/r1-evidence/red-replay.log` — 9 failures, 2 passing controls:

| case | result | evidence |
|---|---|---|
| idle | FAIL | `idle changed writeId`; 7 starts, identical JSON `349ba297…` |
| view | FAIL | zoom produced an extra write |
| restoredNoop | FAIL | identical restored JSON still wrote a new `writeId` |
| quota | PASS | control (metadata-only quota preserved) |
| doubleMedia | FAIL | stored hash `33e872d0…` (file A) where B `cba7c1c0…` expected |
| overlap | FAIL | width 720 where latest 1280 expected |
| reset | FAIL | 2 cues where 0 expected |
| repeatReset | FAIL | repeated reset with held transaction mismatched |
| realConflict | FAIL | loser had no visible conflict |
| exception | FAIL | save exception invisible |
| delayedProbe | PASS | existing guard (control) |

Fixture WAVs (440/880 Hz, same name `same.wav`): A `33e872d0ddf49d1251d26454adbdc25cb59f5a16de51cc5bde017fc1d458aa4c`, B `cba7c1c0d2f05abf893eb6ad8192ab6cfaed92edc26500227f93f5675d1f7903`.

## 5. GREEN evidence (final working tree)

- `task6a2-r1-e2e.mjs` **11/11 PASS** (`green-task6a2-r1-e2e.log`): idle 1 start/commit, view 1, restoredNoop 0 extra writes, doubleMedia stores B, quota keeps metadata-only tri-state, overlap keeps latest, reset/repeatReset settle in order, realConflict shows recovery, exception visible and recoverable, delayedProbe unchanged.
- `npm run studio:build` PASS; `session-v2.test.mjs` **11/11**; `npm run studio:check` **394/394** (0 fail/skip/todo).
- Browser suites all exit 0: adapted media lifetime, `session-v2-browser-e2e`, `session-v2-f5b-browser-e2e` (8 scenarios), `task6a2-session-app-e2e` **11/11**, `task6a1-editor-e2e`.
- Visual parity **12/12** against reconstructed `b74845a` references, `maxChannelDelta=0` (native tol 0, Web Match tol 4).
- Same-name replacement also proven through the real App in `.studio-isolation/same.mjs` (gitignored diagnostic): 0 idle commits, durable blue after reload.

## 6. Protected engine

- `git diff --exit-code fcb0174 -- <protected paths>` → **empty**.
- `git diff --numstat 319bb65 -- session-v2.mjs` → `44 1` (the already-accepted F5b remediation only).
- Positive control over the same range (`c629965..HEAD`): `App.tsx` +84/−37.

## 7. Limitations

- The independent 6A.2 storage acceptance report itself was not recoverable; RED/GREEN were reconstructed from the brief and existing harnesses.
- `media-lifetime-e2e.mjs` (tracked, legacy) was not run as-is; only the V2-adapted gitignored copy.
- No real user sessions were accessed; all Chromium profiles are synthetic and isolated.

## 8. R2 handoff

R2 owns the remaining storage-acceptance findings outside ordering/ownership. The writer queue, `saveState` union and conflict panel are the integration surface: R2 must not acquire a foreign `writeId`, must keep `persistenceKey` as the single durable-comparison owner, and must extend `task6a2-r1-e2e.mjs` rather than replace it. Migration consent/retry semantics remain untouched and out of scope.
