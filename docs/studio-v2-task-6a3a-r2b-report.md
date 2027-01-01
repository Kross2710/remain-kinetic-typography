# Task 6A.3-A-R2-B — Atomic Migration Ownership Boundary

**Verdict: `TASK_6A3A_R2B_COMPLETE_AWAITING_OWNER_REVIEW`** — finding **IA-02** is remediated through the approved design **Option B** (replacement-boundary supersession on the existing engine-owned `supersededLegacyMedia` mechanism); the original independent IA-02 cases replay **3/3 PASS** (were 2 FAIL + 1 PASS at the starting HEAD); the delivered 21-case suite is **21/21** and its RED demonstration against the pre-fix implementation is a complete **14 FAIL + 7 PASS** run; every §7 gate passes on the final tree; the protected engine shows **zero drift** outside the two authorized files. **IA-04 and the remainder of IA-05 are explicitly unresolved** (§12). MP4 export and render-job restoration remain disabled; R2/R3/R4 and Task 6A.3-B were not started.

- **Start SHA** `d7c775f974908c8112f4f1820715f67e03ff4e48` — verified as the authorized starting checkpoint on `studio-v2-opencut-ui`, clean tracked tree, before any edit; the untracked `node_modules/` dependency was preserved untouched throughout.
- **Implementation commit** `3053e9ebce1e32b7244fda6b49f1659c88a4bc96` — `fix(studio): isolate legacy media recovery across project replacements`. 5 files: `studio/session-v2.mjs` (+45/−1), `studio/session-v2.d.mts` (+15/−0), `studio/App.tsx` (+23/−5), `studio/test/task6a3a-project-io-e2e.mjs` (+7/−1, one stale expectation, §11c), new `studio/test/task6a3a-r2b-e2e.mjs` (816 lines, 21 scenarios).
- **Closing HEAD** is the follow-up docs commit carrying this report and §20 of the status doc. Nothing was pushed, merged or deployed.
- **Evidence** lives outside the worktree at `/home/kross/6a3a-r2b-evidence/` (`red-baseline/`, `red-new-suite{,.log}`, `green/` incl. `green/ia02-replay/`, `protected/`, `gates-r2b.sh`, `verify-r2b.sh`). All previous evidence (`/home/kross/6a3a-r2a-evidence/`, `/home/kross/6a3a-independent-acceptance/`, `/home/kross/6a3a-r1-evidence/`, `/home/kross/r4-evidence/`, `/home/kross/6a2-reacceptance-evidence/`) is preserved unmodified.

## 1. Scope

Remediate exactly **IA-02** (Migration Ownership Boundary) from `/home/kross/6a3a-independent-acceptance/findings.md`. IA-04 (durable canonical duration expansion) and the remainder of IA-05 were **not** remediated, their assertions and evidence are untouched, and canonical duration expansion was not attempted (§12). No new persistent field, no IndexedDB version upgrade, no envelope migration, no second ownership registry, no project-file provenance field and no UI-only workaround. The existing retry-eligibility algorithm is **unchanged**: the approved additive replacement branch satisfies the invariant on its own, so no further authorization was needed (§4).

## 2. Design recovery and conflict check

All four R2-A deliverables were read (`IA02_ROOT_CAUSE_AUDIT.md`, `IA02_REMEDIATION_DESIGN.md`, `IA02_REGRESSION_MATRIX.md`, `IA02_PROTECTED_EXCEPTION_PROPOSAL.md`), together with CLAUDE.md, `docs/studio-v2-status.md` (§18/§19), the 6A.3-A acceptance, the R1 report, the F5b acceptance and the final 6A.2 storage acceptance.

**Approved design = Option B:** a *replacement-boundary supersession* step inside the existing transaction. Design §2.4 pseudocode — "NEW replacement-boundary step (additive; runs whenever a replacement is committed): `superseded.add('audio'); superseded.add('video'); for id of collectClipIds(previous): superseded.add(clip:<id>)`" — and §2.2's recommended dedicated engine entry point. Design §2.3 supplies the rationale for the unconditional `audio`/`video` marking: the superseded set only blocks **legacy retry restoration** (`isRetryCandidateEligible`), deletes no Blob and blocks no manual relink, so invariant M (legitimate recovery) is preserved.

**Conflict check (task §1):** no conflict with the authorization or the §3/§4/§5 conditions — the design uses the existing `supersededLegacyMedia` provenance mechanism, the existing readwrite transaction and CAS architecture, adds no persistent field and no schema/version change, and leaves the retry-eligibility algorithm intact. One *wording* tension was found and resolved **in favour of the authorization**, not the design: regression-matrix S9 says the import "proceeds" during an outstanding retry, while the App's pre-existing `storageOperation` guard (`App.tsx:927`) refuses any import while the legacy retry owns storage. Bypassing that guard would violate §4/C03 ("Do not introduce a second writer or bypass existing conflict handling"), so the delivered case 9 asserts the actual refusal behavior and the deviation is disclosed in §11b.

## 3. Root cause and RED baseline

**Root cause (audit):** `isRetryCandidateEligible` (`session-v2.mjs:81-131`) decides legacy recovery eligibility from *filename/clip-name equality* against the durable record, and the migration retry branch (`commitMigration`) takes the **current** project JSON as its copy target. `loadProjectV2` (`App.tsx:926`) replaces that document. An unchanged filename or `mediaId` across two different projects therefore reads as "continuity within one migration", and a pending V1 Blob copy is restored into the **replacement** project — the previous document's legacy media silently crosses the file-import boundary. F5b's supersession was gated on `migration.status === 'completed-metadata-only'` (`session-v2.mjs:314`), so a completed migration left the set empty across a replacement.

**RED baseline (task §2), original independent cases replayed unmodified at `d7c775f`** (`review.mjs`, assertions untouched; evidence `red-baseline/`):

| original case | RED result | verbatim failure |
| --- | --- | --- |
| `migration` (same-name audio collision) | **FAIL** | `empty()` at `review.mjs:276`: actual `['audio','clip:shared','video']` vs expected `[]` — the retry restored all three legacy Blobs into the replacement project |
| `migration-audio` (audio/background/shared-clip collision) | **FAIL** | `empty()` at `review.mjs:307`: actual `['audio']` vs expected `[]` |
| `migration-different` (different-name negative control) | **PASS** | control, unchanged |

Every run was complete; nothing was classified from a killed or partial run.

## 4. Transaction-level implementation (protected exception)

**`studio/session-v2.mjs`** (+45/−1) — the only protected runtime file changed, limited to the transaction-level replacement ownership boundary:

- `saveSessionV2(db, { record, media, clips, expectedWriteId, projectReplacement = false })` (`:255`) — one **additive** option, defaulting to `false`, so every existing caller and every existing test is byte-for-byte unaffected in behavior.
- The **IA-02 replacement-boundary block** (`:336-360`) sits inside `attemptWrite`'s single `readwrite` transaction on `STORES_V2`, deliberately placed:
  - *after* the CAS check (`:287-298`) — a rejected write returns at `:289-297` **before** any supersession mutation, so an aborted/CAS-rejected replacement leaves the prior durable session **and its legitimate recovery eligibility** unchanged (C03);
  - *after* `previous` (`:283`) and `migration` (`:313`) are read **inside the same transaction** — supersession is derived from authoritative transaction state, never from client input;
  - *before* the Blob loop and the record put — the supersession commits **atomically** with the new document, on the primary attempt and on the metadata-only quota fallback (`attemptWrite(true)` re-enters the same body, so a quota-limited replacement still retires the previous candidates in the transaction that commits it).
- Set derivation (C01): `MEDIA_KEYS.audio` and `MEDIA_KEYS.video` unconditionally (design §2.3 rationale), `clip:<id>` for every id in `extractClipIds(previous.json)`, **plus** `migration.failedClipIds` and `migration.missingMedia.clipIds` — the authoritative recovery candidates that *no document exposes* (clips the migration failed to copy, and clips it reported missing). Legacy clip keys absent from the current project are therefore still retired. Nothing is marked that the previous document or the migration did not own, so unrelated future media stays eligible for an ordinary **relink** (which is not a retry).
- Placement is *after* the F5b block (`:314-335`), which keeps its `completed-metadata-only` gate and its attachment/clip-name semantics unchanged; the IA-02 branch is **ungated** per design §2.3/§2.4 because a replacement boundary is not a migration-status event. `previous?.supersededLegacyMedia` is still the seed (`:312`), so F5b provenance accumulates rather than being replaced.
- `replaceProjectDocumentV2(db, options)` (`:465-467`) — the single engine entry point for a committed canonical replacement: `saveSessionV2(db, { ...options, projectReplacement: true })`. Same CAS, same quota fallback, same orphan pruning, same atomic publication, one transaction. It never opens a second writer and never bypasses conflict handling; its JSDoc records that callers must route it through their existing serialized writer.
- `studio/session-v2.d.mts` (+15/−0) — declaration for the new entry point only, as §5 permits.

**Unchanged by design:** `isRetryCandidateEligible`, the migration retry algorithm, `loadSessionV2`, the archived `legacy-v1-backup` record, the V1 database (`session.mjs`), the canonical schema/serializer, orphan pruning, and the manual-relink path.

## 5. Replacement intent lifecycle (App integration)

**`studio/App.tsx`** (+23/−5), five hunks:

- `writer` ref gains `replacement:false` (`:838`). The intent lives on the **existing** serialized write queue, so it survives pending-write coalescing and an in-flight ordinary save with no second writer (C03).
- `loadProjectV2` (`:964`) sets `writer.current.replacement=true` immediately before `requestSave()` — reached only after the strict parse succeeded, the 1 MiB limit passed and the IA-01 generation check passed, so a rejected, over-limit or stale file never marks the boundary (cases 8 and 13).
- `writeLatest` (`:1131-1152`): captures `const replacement=queue.replacement;`; **both** dedup guards (`lastSave.current.content===sessionContent && !viewTouched.current`, and `key===lastSave.current.key`) are skipped while the intent is pending, so an identical canonical import still performs the provenance transition (C02); routes through `replaceProjectDocumentV2` when set; spends the intent once an outcome exists (`if(replacement)queue.replacement=false;`); a **throw keeps it pending** so the next drain retries the replacement instead of silently downgrading it to an ordinary save that would leave the previous candidates eligible; the pre-existing `!outcome.committed → latchSessionConflict()` branch is untouched.
- `invalidateSessionWork()` (`:1083`) clears the intent — a takeover (reset, restart, session apply) cancels a replacement intent that has not committed yet, because only an explicit project-file import owns the boundary (case 13).
- **No new durable-replacement notice.** The pre-existing "Đã nạp \<file\>." footer notice describes the in-session load (semantics unchanged); a refused import publishes nothing (case 9 asserts this); an uncommitted write is still surfaced by the existing save-state conflict latch. No UI-only workaround was added.

## 6. C01–C03 acceptance matrix

| condition | mechanism | proving cases |
| --- | --- | --- |
| **C01** set derived from all authoritative recovery candidates, not the imported doc or visible clip rows | `previous.json` clip ids + `migration.failedClipIds` + `migration.missingMedia.clipIds` + unconditional `audio`/`video` (`session-v2.mjs:345-360`) | 15 (`same-name-relink-new-bytes`), 16 (`legacy-key-absent-from-document`), 2 (`audio-video-shared-collision`), 5 (`shared-media-id-other-project`); control 7 proves ordinary edits keep eligibility |
| **C01** legacy clip keys no longer present in the current project | migration-state lists, independent of the current document | 16, 20 |
| **C01** unrelated future media not marked | only previous-document/migration-owned keys are added | 6, 7, 15, 21; F5b + RA-01 suites |
| **C02** identical canonical import still establishes the boundary | both dedup guards skipped while `replacement` is pending (`App.tsx:1131-1141`) | 14 (`repeated-identical-imports`) |
| **C02** transition durable without idle autosave churn | intent spent once an outcome exists; dedup restored afterwards | 14, 21 (`ordinary-identical-autosave-dedup`) |
| **C02** identical canonical import with pending metadata-only migration | ungated IA-02 branch | 14, 12 (`quota-fallback-during-replacement`) |
| **C03** intent survives the serialized writer and coalescing | intent on the existing queue | 10 (`import-during-outstanding-save`), 18 (`lifecycle-flush-before-debounce`), 17 (`replacement-then-editor-change`) |
| **C03** metadata-only quota fallback commits supersession atomically | block inside `attemptWrite`, re-entered by the fallback | 12 |
| **C03** abort / CAS rejection leaves prior session and eligibility unchanged | CAS return precedes all mutation (`:287-298`) | 11 (`foreign-writer-wins`), 13 (`reset-during-replacement`), 19 (`aborted-replacement-preserves-eligibility`) |
| **C03** no successful durable-replacement notice for an uncommitted transition | no new notice; refusal path silent | 9, 19 |
| **C03** import-then-edit, lifecycle flush, held save, foreign writer, reload | real controls + deterministic barriers | 3 (`reload-before-retry`), 10, 11, 17, 18 |
| **C03** no second writer, no conflict bypass | single queue, `latchSessionConflict()` untouched | 10, 11, 13 |

## 7. RED → GREEN demonstration

**Delivered suite** `studio/test/task6a3a-r2b-e2e.mjs` (816 lines, 21 scenarios) — real App controls (library import, media attach, retry, reset, restart), real IndexedDB (`remain-studio-v2` + `remain-studio-v1`), deterministic barriers (held write transaction, quota injector, journal probe, writeId polling), and assertions on actual Blob hashes, attachment versions, writeIds, canonical documents and migration state. Bounded scalar assertions only; no large Playwright object is handed to the assert machinery.

| # | scenario | matrix | RED (pre-fix implementation) | GREEN |
| --- | --- | --- | --- | --- |
| 1 | same-name-audio-collision | S1 | FAIL | PASS |
| 2 | audio-video-shared-collision | S2 | FAIL | PASS |
| 3 | reload-before-retry | S3 | FAIL | PASS |
| 4 | dormant-background-empty-track | S4 | FAIL | PASS |
| 5 | shared-media-id-other-project | S5 | FAIL | PASS |
| 6 | different-name-control | S6 | FAIL | PASS |
| 7 | legitimate-retry-control | S7 | PASS | PASS |
| 8 | invalid-import-preserves-recovery | S8 | PASS | PASS |
| 9 | import-during-outstanding-retry | S9 | PASS | PASS |
| 10 | import-during-outstanding-save | S10 | FAIL | PASS |
| 11 | foreign-writer-wins | S11 | PASS | PASS |
| 12 | quota-fallback-during-replacement | S12 | FAIL | PASS |
| 13 | reset-during-replacement | S13 | PASS | PASS |
| 14 | repeated-identical-imports | S14 + C02 | FAIL | PASS |
| 15 | same-name-relink-new-bytes | S15 + C01 | FAIL | PASS |
| 16 | legacy-key-absent-from-document | C01 | FAIL | PASS |
| 17 | replacement-then-editor-change | S17 + C03 | FAIL | PASS |
| 18 | lifecycle-flush-before-debounce | C03 | FAIL | PASS |
| 19 | aborted-replacement-preserves-eligibility | C03 | PASS | PASS |
| 20 | v1-backup-and-database-integrity | S17/S18 | FAIL | PASS |
| 21 | ordinary-identical-autosave-dedup (control) | C02 | PASS | PASS |

**RED: 14 FAIL + 7 PASS, exit 1** (`red-new-suite.log`, snapshots in `red-new-suite/`) — a **complete** run of the delivered suite against the pre-fix implementation, produced by temporarily restoring the three tracked implementation files at `d7c775f` (`git checkout d7c775f -- studio/App.tsx studio/session-v2.mjs studio/session-v2.d.mts`); the worktree was then restored from HEAD and `git diff --stat HEAD` is empty. The 7 scenarios that pass at RED are exactly the "must not fire" controls (legitimate retry, invalid import, refused import, foreign writer, reset takeover, aborted transaction, ordinary dedup), which is the intended split. Case 6 fails at RED because the boundary is absent, not because the control is wrong: it proves the supersession is not driven by filename equality.

**GREEN: 21/21, exit 0** (`green/task6a3a-r2b.log`, 22 snapshots in `green/`).

**Original independent replay (task §7), unmodified:** RED `FAIL migration / FAIL migration-audio / PASS migration-different` → **GREEN `PASS / PASS / PASS`, exit 0** (`green/ia02-replay.log`, observations in `green/ia02-replay/`). Green observation deltas: `migration` — replacement/postRetry/final `supersededLegacyMedia` `[]` → `['audio','video','clip:shared']`, and the final legacy Blob keys disappear from the restored state (RED restored `['audio','clip:shared','video']`); `migration-audio` and `migration-different` — `[]`/`['audio']` → `['audio','video']`. The V1 backup JSON and the V1 database are unchanged in all three (`legacyJsonUnchanged: true`).

## 8. Regression gates — commands and actual results (run from `remotion/`, sequential, fixed tree)

`gates-r2b.sh` mirrors the accepted R1 gate sequence; all logs in `green/` and the exit codes in `green/gates-summary.log`.

| gate | command | actual result |
| --- | --- | --- |
| check | `npm run studio:check` | `tsc` clean; **394/394** unit tests, 0 fail |
| build | `npm run studio:build` | ✓ built |
| Session V2 unit | `node --test studio/test/session-v2.test.mjs` | **11/11** |
| Session V2 browser | `node studio/test/session-v2-browser-e2e.mjs` | exit 0 (persistence, rollback isolation, retry quota, F5a CAS) |
| F5b browser | `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8** isolated Chromium scenarios |
| 6A.1 editor | `node studio/test/task6a1-editor-e2e.mjs` | exit 0 |
| 6A.2 App | `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** |
| Storage R1 / R2 / R3 / R4 | `node studio/test/task6a2-r{1,2,3,4}-e2e.mjs` | **11/11 · 11/11 · 8/8 · 9/9** |
| 6A.3-A project I/O | `node studio/test/task6a3a-project-io-e2e.mjs` | **24/24** (first pass 23/24 — the stale expectation of §11c; re-run `green/task6a3a-project-io-rerun.log`) |
| 6A.3-A-R1 | `node studio/test/task6a3a-r1-e2e.mjs` | **15/15** |
| **6A.3-A-R2-B (new)** | `node studio/test/task6a3a-r2b-e2e.mjs` | **21/21** |
| V2 media lifetime | `node /home/kross/6a2-reacceptance-evidence/life.mjs` | PASS (Undo/Redo, orphan blobs, URL revocation, reload, tab isolation, quota/relink) |
| RA-01 durable | `node /home/kross/r4-evidence/durable.mjs direct retry` | **2/2** |
| RA-01 mixed | `node /home/kross/6a2-reacceptance-evidence/mixed.mjs both emptyTrack background bothRetry` | **4/4** |
| preview parity | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs …` | **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) against the frozen references — never regenerated |
| original IA-02 replay | `env RUN=ia02-r2b-green node /home/kross/6a3a-independent-acceptance/review.mjs migration migration-audio migration-different` | **3/3 PASS**, exit 0 |

No assertion, tolerance or timeout was weakened to achieve these results; the recorded Linux `perspective-studio-e2e` ink-shift baseline was not reached (suite deferred to 6A.3-B).

## 9. Protected-engine verification

`verify-r2b.sh` — literal paths only (no shell globbing or variable-expanded path list), 22 protected paths, positive control included (`protected/summary.log`, `protected/ancestry.log`). Ancestry verified: `319bb65 → fcb0174 → 9f13d07 → d7c775f → 3053e9e`.

- **`d7c775f..HEAD` over the 20 protected paths outside the authorized exception: empty.** Same for `fcb0174..HEAD` and `9f13d07..HEAD`. `git diff --exit-code HEAD -- <22 paths>` on the working tree: empty (§11c's test-file edit is outside the protected inventory).
- **Exact authorized delta (`d7c775f..HEAD`, protected inventory): `session-v2.mjs` +45/−1 and `session-v2.d.mts` +15/−0 — nothing else** (`protected/protected-delta-task.diff`, `protected/numstat-storage.log`). Positive control confirms the same literal-path mechanism sees the real task changes (`App.tsx` +23/−5, new suite +816).
- **Cumulative `319bb65..HEAD` over the protected inventory: `session-v2.mjs` +89/−2, `session-v2.d.mts` +15/−0**, which decomposes into exactly the two expected differences (`protected/decomposition.log`): the **already-accepted F5b remediation** (`319bb65..fcb0174`, +44/−1) and the **newly authorized IA-02 replacement-boundary delta** (+45/−1 and +15/−0). `fcb0174..9f13d07` and `9f13d07..d7c775f` are empty over those files. No other protected path drifts.
- **Per-function explanation of the protected diff** (full text in `protected/protected-delta.diff`):
  1. `saveSessionV2` — signature gains the additive `projectReplacement = false` option; JSDoc records the boundary semantics. No control-flow change for existing callers.
  2. `saveSessionV2`/`attemptWrite` — the new `if (projectReplacement) { … }` block (§4) adding legacy keys to the existing `supersededLegacyMedia` set inside the same transaction. It calls only already-existing helpers (`MEDIA_KEYS`, `CLIP_PREFIX`, `extractClipIds`, `parseProjectFileV2`) and reads only in-transaction state (`previous`, `migration`).
  3. `replaceProjectDocumentV2` — new 3-line delegating entry point; no independent logic.
  4. `session-v2.d.mts` — one declaration + JSDoc for the new entry point.
- No protected defect blocked the remediation, so nothing was fixed in place and no broader exception was requested.

## 10. Changed-file inventory (complete)

```
M remotion/studio/session-v2.mjs                        (+45/−1)   authorized protected exception
M remotion/studio/session-v2.d.mts                     (+15/−0)   declaration for the new entry point
M remotion/studio/App.tsx                              (+23/−5)   replacement intent on the existing writer
M remotion/studio/test/task6a3a-project-io-e2e.mjs      (+7/−1)   one stale expectation (§11c)
A remotion/studio/test/task6a3a-r2b-e2e.mjs            (new, 816 lines, 21 scenarios)
A docs/studio-v2-task-6a3a-r2b-report.md               (this file, docs commit)
M docs/studio-v2-status.md                             (§20, docs commit)
```

No `session.mjs`, canonical schema/serializer, migration algorithm outside the approved boundary, editor-history, renderer/effects/fonts/Web-Match, render-server/worker/FFmpeg or database-schema/version file changed.

## 11. Deviations and disclosures

a. **Suite authoring order (§2).** The task asked for tracked coverage *before* the fix; the engine/App edits landed first and the suite afterwards. The intended evidence is recovered by re-running the **delivered** suite against the pre-fix implementation (§7 RED), which is the same method the accepted R1 report used, and that run is complete (21 case outcomes, exit 1) — not killed, not partial.

b. **Matrix S9 wording.** S9 expects the import to "proceed" during an outstanding retry; the App's pre-existing `storageOperation` guard refuses it. The authorization forbids bypassing existing conflict handling, so case 9 asserts the real behavior: the import is refused, no write is journaled, no notice is published, no boundary is established, the hold expires without abort, and after release the retry still restores its legitimately-owned media with `supersededLegacyMedia` empty.

c. **`task6a3a-project-io-e2e.mjs:528` expectation change (+7/−1).** The `dormant-background-video-safety` case asserted `supersededLegacyMedia === []` ("F5b provenance untouched") after a project import — a pre-design expectation that Option B supersedes: the approved design mandates unconditional `audio`/`video` supersession on every committed replacement, and that fixture owns audio + video and no clips, so the boundary is exactly `['audio','video']`. The replacement assertion is of equal strength (exact set equality, with the reason recorded in a comment); the case's primary assertions (attachment metadata survives the import, the export keeps the filename) are untouched, and the suite is 24/24. **Scope note:** §5 authorizes only the three runtime files and §6's new suite, so this tracked-test edit is an addition to the authorized scope, made necessary by the approved design and disclosed here; the R1 precedent records the same kind of edit (`task6a2-session-app-e2e.mjs` +29/−4) in status §19.

d. **Unconditional `audio`/`video` marking.** A replacement retires those two keys even when the previous document owned nothing of that kind. This is design §2.3's explicit rationale, and it is safe by construction: the set only gates *legacy retry restoration*, deletes no Blob, and does not block a manual relink — confirmed by cases 6, 7, 15, 21 and by the untouched F5b (8 scenarios), RA-01 (2/2 + 4/4) and 6A.2-R4 (9/9) suites.

## 12. Unresolved findings — explicitly out of R2-B scope

- **IA-04 (High, blocking) — durable duration changes without an edit.** UNRESOLVED and **not attempted** in this task, per §7. `buildSessionRecordV2` → `storedLengthFrames` (`session.mjs:59`) expands a fractional canonical duration to at least `ceil(lastWordStart × 30) + 1`; findings.md classifies this as a protected-boundary issue needing separate owner authorization. Evidence: `boundary/fractional.json`, `observations/offclock.json`, `repeat/offclock.json`.
- **IA-05 (Medium) — mandatory coverage and reporting gap (remainder).** UNRESOLVED. Original brief §7 items 13, 15, 16 and 19 still lack the distinctions/interleavings the named tracked tests do not establish, and the inaccurate claims in the 6A.3-A report §§3, 7–10, 14 and status §18 were not corrected here (out of scope; not suppressed).

## 13. Limitations (reported honestly)

1. The boundary is proven through the reachable writer paths with deterministic barriers (held transaction, in-flight save, foreign writer, aborted transaction, quota fallback, reload, lifecycle flush), not every conceivable interleaving; the product-side guarantee is that the block runs inside the single committed transaction of `attemptWrite`, which no other path can bypass.
2. The candidate lists consulted from migration state are `failedClipIds` and `missingMedia.clipIds` — the authoritative recovery candidates the engine itself maintains. A legacy candidate that appears in no document and no migration list cannot exist by construction, since recovery eligibility is derived from those same sources.
3. The RED demonstration for the delivered suite required temporarily reverting three tracked files; the worktree was restored from HEAD and verified clean (`git diff --stat HEAD` empty). The original-case RED baseline was captured before any edit.
4. Case 9 asserts the pre-existing refusal behavior rather than the matrix's S9 wording (§11b); if the owner later wants the import to proceed during an outstanding retry, that is a separate authorization touching the existing storage-operation guard.
5. Deferred suites (`session-edge-e2e`, `workspace-shell-e2e`, `media-e2e`, `session-e2e`, `library-e2e`, `legacy-media-e2e`, `perspective-studio-e2e`, MP4-dependent suites) remain deferred to 6A.3-B and were left byte-identical.

## 14. Stop state

Local commits only; nothing pushed, merged or deployed; no real user session, production service, unrelated worktree or T3/inference configuration touched. MP4 export and render-job restoration remain disabled. R3, R4 and Task 6A.3-B were not begun; IA-04 and the remainder of IA-05 remain open. **Awaiting owner review.**