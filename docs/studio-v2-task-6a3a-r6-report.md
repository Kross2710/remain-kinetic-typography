# REMAIN Studio V2 — Task 6A.3-A-R6 Report: Committed Snapshot Ownership Correction (F2)

> **Branch:** `studio-v2-opencut-ui` · **Verdict:** `TASK_6A3A_R6_COMPLETE_AWAITING_FOCUSED_REACCEPTANCE` · **Date:** 2026-12-31
>
> The final independent reacceptance (`/home/kross/6a3a-r5-focused-reacceptance/`) returned `REQUEST_CHANGES_TASK_6A3A`: F1 is resolved, but a **pre-existing blocking defect F2** was identified — an early lifecycle flush can bind a newly accepted replacement intent to the *previous committed React snapshot*, so the writer runs a replacement transaction (and retires legacy recovery keys/blobs) against a stale document. This task remediates F2 at the App layer only. **Final independent acceptance is not claimed.** MP4 export and render-job restoration remain disabled; Task 6A.3-B has not begun.

## 1. Identity, ancestry and starting state

- **Start SHA:** `e2c12bdd3021433ed7ddf68180162ca3ca8925c7` (tree `0d838ff68b9c68db64d88c6f2c218985df89e645`), verified read-only before any edit: clean tracked tree (only untracked `node_modules/`), ancestry `319bb65` (engine freeze) → `f4468b5` → `18debd8` (R5 impl) → `e2c12bd` (R5 docs) = HEAD.
- **Implementation commit:** `69277f70feefbd98a2f9eac4d36f40133b2e3fd0` (tree `9919ff7b90a4724164e581e7782421b650c64b8d`) — `fix(studio): bind replacement writes to committed project snapshots`; `App.tsx` **+15/−0** (three hunks) + new `test/task6a3a-r6-e2e.mjs` (729 lines, 11 scenarios).
- **Closing HEAD:** the docs commit carrying this report, the status §24 update and the two R5-report corrections.
- Work stayed in `studio-v2-opencut-ui`; sibling worktrees were listed only. No fetch, pull, reset, new worktree, push, merge or deploy.

## 2. Read-only snapshot boundary audit (before any production edit)

Recorded first, per §3: [`/home/kross/6a3a-r6-evidence/audit/snapshot-boundary.md`](file:///home/kross/6a3a-r6-evidence/audit/snapshot-boundary.md) maps every persistence-relevant App.tsx anchor and proves the boundary violation statically:

- `projectGeneration` is incremented **synchronously inside the import handler** (`loadProject` V1 path and `invalidateSessionWork`) — before React commits the replacement document.
- `loadProjectV2` awaits `file.text()`, calls `invalidateSessionWork()`, applies React state, stamps `writer.current.replacement = projectGeneration.current` and calls `requestSave()` — all before the commit.
- The lifecycle flush (`pagehide`/`visibilitychange` → `flush`) can then run `persistSession`/`writeLatest` whose closure still holds the **previous** `canonicalProject`/`persistedMedia`/`currentSources`, while the `replacement` token already matches the **new** generation.
- `saveSessionV2` with `projectReplacement:true` retires the previous document's legacy recovery candidates in the same transaction (R2-B/IA-02 mechanism) — so a flush in this gap misfires supersession against a stale document.

No broader state architecture or protected-engine change was needed; the correction stays inside App.tsx (§3 stop condition not triggered).

## 3. Root cause (F2)

**An early lifecycle flush binds a newly accepted replacement intent to the previous committed React snapshot.** The intent token (`writer.current.replacement`, R5's F1 fix) proves *which generation owns the intent*, but nothing proved that the writer's closure actually holds the *committed render of that generation*. Between the synchronous generation bump and the React commit, a `pagehide`/`visibilitychange` flush executes the serialized writer against the stale document with a replacement flag that looks eligible — committing the stale document with replacement semantics, retiring its legacy recovery keys/blobs, and losing the prior durable recovery (independent probe `H_abort_recovery` reproduced exactly this: the prior valid recovery blob became `undefined` where `e7cbd5af…` was required).

This is distinct from F1 (which was about *which intent* a completion consumes) — F2 is about *which snapshot* the intent is executed against.

## 4. Minimal correction and committed-snapshot lifecycle

Three App.tsx hunks (+15/−0), no engine change, no new writer, no new registry, no persistent field, no new store:

1. `const committedGeneration=useRef(0);` beside the existing `writer` ref — tracks the generation of the last committed render.
2. `useLayoutEffect(()=>{committedGeneration.current=projectGeneration.current;});` after the lastSave-sync layout effect — runs after **every** commit, so the ref is the commit boundary, not a render or flush heuristic.
3. In `writeLatest`, immediately after `const replacement=queue.replacement;`:
   `if(replacement&&committedGeneration.current!==projectGeneration.current)return false;`

**Committed-snapshot lifecycle:** an import bumps `projectGeneration` synchronously and stamps the intent; React commits the replacement document; the layout effect advances `committedGeneration` to the new generation; the next writer drain sees `committedGeneration === projectGeneration` and executes the replacement against the committed snapshot.

**Safety:** the gate only *refuses* a replacement while its generation is not yet committed — it never consumes the intent (returns `false` without touching `queue.replacement`), never skips CAS, never retires keys against a stale document, and never publishes a success state for a deferred replacement (invariant P). Ordinary saves keep every existing dedup/coalescing gate unchanged.

**Liveness:** the refusal is re-checked by the ordinary autosave gate on the commit-triggered drain, so the matching committed snapshot wakes the writer **without any further user edit, manual flush, arbitrary delay, rAF ordering assumption or forced synchronous render** (invariant E); deferral cannot busy-loop because it is evaluated only on real writer drains (invariant F). Tracked liveness scenario `f2-idle-early-flush` proves the wake happens with no extra interaction.

## 5. Original F2 probes — RED→GREEN (independent runners, unmodified)

The four independent probes were replayed **unmodified** from `/home/kross/6a3a-r5-focused-reacceptance/replay/edge2.mjs` (corrected V1 seed ordering), first against the byte-identical HEAD copy (RED baseline), then against the fixed worktree via a path-rewritten copy (`replay/edge2-worktree.mjs`, imports only — no assertion, fixture or tolerance change):

| Probe | RED (HEAD) | GREEN (fixed) |
|---|---|---|
| `G_before_render_busy` | PASS 5104 | PASS 4643 |
| `G_before_render_idle` | **FAIL 3182** (`'One' !== 'Final'`, `edge2.mjs:259` — stale document committed with replacement semantics) | PASS 3041 |
| `H_abort_recovery` | **FAIL 4188** (recovered audio blob `undefined`, expected `e7cbd5af880313001352f804f51d399489f961bd05cf790691d3e5305520ea69`, `edge2.mjs:305`) | PASS 4048 |
| `H_normal_order` | PASS 4345 | PASS 4148 |

Both historical setup-timeout scenarios were **not** scored as product failures; the corrected seed ordering from the independent review was used throughout. Evidence: `red/` (run.log + 4 traces), `green/replay/` (run.log + 4 traces + fixtures).

## 6. Tracked regression suite — RED→GREEN

`remotion/studio/test/task6a3a-r6-e2e.mjs` (created **before** the production edit, per §4): real App controls, real Chromium IndexedDB, in-page audit hook journaling every transaction (n, prior writeId, status, doc, versions), bounded scalar assertions, EVIDENCE JSON per scenario.

**RED (unfixed worktree, `red-suite/run.log`):** 6 FAIL / 5 PASS — failing: `f2-idle-early-flush` (committed `One,One,Final`), `f2-v1-retry-early-flush` (recovery lost), `f2-multiple-flushes-one-replacement`, `f2-quota-fallback-early-flush`, `f2-explicit-reset-before-eligible`; passing: the five preservation controls (`busy`, `normal-order-abort`, `abort-after-commit`, `identical-canonical`, `ordinary-autosave`). **Disclosure:** `f2-foreign-cas-after-early-flush` in the RED run died on a harness bug (`changed()` read a writeId off the wrong object shape) before reaching its F2 assertion — classified **harness defect, not an intended RED failure**; the helper was fixed and the scenario's F2 assertion is verified in the GREEN run below. The RED run is preserved as-is.

**GREEN (fixed worktree, `green-suite/`): 11/11, exit 0** — `f2-idle-early-flush` 4486 ms, `f2-busy-early-flush` 2972, `f2-v1-retry-early-flush` 3959, `f2-normal-order-abort` 4057, `f2-abort-after-commit` 1888, `f2-identical-canonical-early-flush` 3018, `f2-multiple-flushes-one-replacement` 3569, `f2-quota-fallback-early-flush` 3095, `f2-ordinary-autosave-while-pending` 2719, `f2-explicit-reset-before-eligible` 1439, `f2-foreign-cas-after-early-flush` 2165.

Three harness-only assertion defects were found and fixed in the **suite** during GREEN (never in the product): the quota scenario asserted a non-existent `state.keys` field (switched to `blobKeys` + `blobs` deepEqual); the explicit-reset scenario was rewritten to the real reset semantics (takeover cancels the obsolete intent; the reset's own save stays ordinary — exactly 2 journal rows); the foreign-CAS scenario expected 1 journal row where the real behaviour is 2 (the deferred replacement issues exactly one CAS attempt whose row has `id` undefined, `prior` = winner, `status` complete), and one assertion read `winner.v2.current.writeId` off a journal row instead of `winner.id`.

**§7 coverage mapping (15 required cases → 11 scenarios, combined where assertions stay clear):**

| §7 case | Scenario(s) |
|---|---|
| 1 idle pagehide in the gap; 2 hidden-visibility flush in the gap; 3 writer drain reaching the pre-commit gap; 4 early flush → successful replacement; 7 matching render wakes the deferred writer without further interaction | `f2-idle-early-flush` |
| 3 drain while a writer is occupied | `f2-busy-early-flush` |
| 4 + 5 early flush → successful replacement with V1 retry / legacy recovery; abort/recovery protocol (§7 abort list) | `f2-v1-retry-early-flush` |
| 6 normal-order abort control | `f2-normal-order-abort` |
| 5 abort after commit | `f2-abort-after-commit` |
| 8 identical canonical replacement with early flush | `f2-identical-canonical-early-flush` |
| 9 multiple replacements during a held writer incl. pre-commit flush | `f2-multiple-flushes-one-replacement` |
| 10 early flush → quota fallback | `f2-quota-fallback-early-flush` |
| 13 ordinary edit immediately after replacement; 14 bound media + pending probe interaction; 15 stable idle + dedup after completion | `f2-ordinary-autosave-while-pending` |
| 12 reset/takeover before the deferred snapshot becomes eligible | `f2-explicit-reset-before-eligible` |
| 11 early flush → foreign CAS winner | `f2-foreign-cas-after-early-flush` |

## 7. Intermediate transaction evidence

Every scenario journals actual transactions via the audit hook (not merely the final reloaded JSON): `max` concurrent readwrite transactions is **1** in all 11 scenarios; the deferred flush produces **no** replacement transaction in the gap; the foreign-CAS scenario shows the deferred replacement issuing exactly one CAS attempt (`prior` = foreign winner, `status` complete) after the winner commits; the abort scenario's journal shows the prior record preserved across the abort and the retry transaction committed separately.

## 8. Abort and legacy recovery evidence (actual hashes and versions)

`f2-v1-retry-early-flush` / independent `H_abort_recovery` (GREEN):

- Prior durable record `3565752842-158750777-2111584679-2803068817` unchanged through the early flush and the aborted incoming replacement (`postAbort.id === pre.id`, doc deep-equal, `expired: false`).
- Legitimate migration retry in a separate synthetic tab recovered into new writeId `3037437700-2569326632-1381662382-2586171348` with `blobKeys: ["audio"]` and attachment version `versions.audio = "legacy-audio"`.
- Recovered audio Blob SHA-256 **`e7cbd5af880313001352f804f51d399489f961bd05cf790691d3e5305520ea69`** (`green-suite/media-hashes.json`; the RED failure expected exactly this hash and got `undefined`).
- V1 database and archived legacy backup unchanged (`legacyJsonUnchanged: true` pattern; the other-tab journal holds exactly the expected 2 rows).

## 9. Existing F1 preservation

- R5 tracked suite re-run on the fixed tree: **13/13 PASS** (`green-suite/r5-regression.log`, also gate `task6a3a-r5`).
- Independent discriminator replay against the fixed code (`green/replay-disc/`): **20/20 PASS**, including the three original F1 reproductions `heldIdentical`, `noMigrationTwoReplacements`, `completionCAS`, and the four discriminating controls (`readRetryCAS`, `probeCAS`, `stale-reject`, `stale-invalid`, `stale-reset` family plus `selectionOrder`).
- The **nonblocking selectionOrder observation** is retained and updated: under R5's repeat runner it FAILed as a documented observation; in this R6 replay it **PASSes** on the fixed code. The first-success import-selection policy itself is unchanged (excluded work).

## 10. Full regression results (§10, sequential, isolated profiles)

All 24 gates **exit 0** (`gates/summary.txt`, per-gate logs in `gates/`):

| Gate | Result |
|---|---|
| `studio:check` (tsc) / `studio:build` | clean / PASS |
| Session V2 unit | 11/11 (0 fail — the historical `deadline.test.mjs:385` timing observation did **not** recur) |
| Session V2 browser + F5b | PASS + 8/8 isolated Chromium scenarios |
| 6A.1 editor / 6A.2 App | PASS / 11/11 |
| Storage R1–R4 | 15/15, 21/21, 20/20, 17/17 |
| 6A.3-A project I/O | 24/24 |
| R1 / R2-B / R3 / R4 / R5 suites | 15/15, 21/21, 20/20, 17/17, **13/13** |
| **New R6 suite** | **11/11** |
| V2 media-lifetime | PASS |
| Preview parity vs frozen references | **12/12** at `maxChannelDelta=0` (Web Match tolerance 4), references never regenerated |
| RA-01 durable / mixed | 2/2 / 4/4 |
| Replay IA-01..IA-04 + roles | 7/7 (`replay-ia`) |
| Replay IA-04 fractional | PASS (`replay-ia04-fractional`) |

Independent replays (§10): IA checks via gates; three F1 reproductions + discriminators **20/20** (§9); seven independent A–F cases **7/7 PASS** (`green/replay-af/` — `A_three_ABA`, `B_abort_and_flush`, `C_earlier_quota`, `D_foreign_between`, `E_reset_then_import`, `E_reset_before_delivery`, `F_dedup_bound_media`; the two blob-bearing cases carry hash `e7cbd5af…`); all four independent F2 probes **4/4 PASS** (§5). No assertion, fixture, synchronization requirement, timeout budget or tolerance was weakened; every meaningful failed attempt is preserved (RED runs, the harness-defect RED run, the three GREEN-run harness fixes above).

## 11. Protected inventory verification (§11)

`protected/verify-r6.sh` (adapted from `verify-r5.sh`, corrected 139-path inventory) — run at the closing docs commit, log `protected/verify-r6.log`:

- `e2c12bdd..HEAD` contains exactly five authorized files: `App.tsx` (M), `test/task6a3a-r6-e2e.mjs` (A), `docs/studio-v2-task-6a3a-r6-report.md` (A), `docs/studio-v2-status.md` (M), `docs/studio-v2-task-6a3a-r5-report.md` (M, the two reviewer-flagged corrections).
- Cumulative `319bb65..HEAD` over the 139 literal protected paths is exactly three lines: `session-v2.mjs` **+93/−4**, `session-v2.d.mts` **+15/−0** (both previously authorized), `session.d.mts` **+1/−1** verified separately (declaration-only, `2f91406`). **No additional protected runtime change.**
- Actual renderer paths verified byte-identical since the freeze: `remotion/studio/Scene.tsx` (**not** under `components/`), `remotion/studio/components/ComposableLyricLine.tsx`, `remotion/studio/components/WebMatch.tsx`; the stale 22-path-script targets remain absent; positive controls detect both an App.tsx change and an engine change.

## 12. Documentation reconciliation (§8)

- **R5 report corrected (two reviewer-flagged inaccuracies):** (1) the renderer-components line now states `Scene.tsx` lives at `remotion/studio/Scene.tsx`, not under `components/`; (2) the invariant-map J line now distinguishes the `quiesce()` active-transaction barrier (scenarios 1–3, 5–10, 12–13) from the timed `quiescent()` helper (barrier + 1200 ms idle double-sample of the durable writeId — scenario 4 only). Historical chronology preserved; corrections are minimal and marked in place.
- **Qualification of earlier universal ownership guarantees:** the R5 guarantee ("a completing operation can never spend a newer intent") is about *intent ownership* only. It did **not** guarantee *snapshot ownership*: a writer closure could hold the pre-replacement document while the intent token indicated the newer generation. This report and status §24 record that qualification explicitly; the `committedGeneration` gate closes the gap.
- Status §24 added; no other documentation claims altered.

## 13. Remaining nonblocking observations

1. `selectionOrder` first-success import-selection policy: unchanged (excluded); observation now PASSes under this replay (§9).
2. Unused `length` option in `buildSessionRecordV2`: not removed (excluded; protected module).
3. Supersession-set growth across imports: not garbage-collected (excluded; no exhaustion demonstrated).
4. Historical `deadline.test.mjs:385` timing failure: did not recur in this task's runs; underlying cause remains unresolved.

## 14. Finding status

- **F2** (pre-existing blocking, final reacceptance): **remediated** — RED→GREEN on the original independent probes and the tracked suite; awaiting focused reacceptance.
- **G09** (FAIL → remediated in R5): re-verified (R5 suite 13/13, discriminators 20/20); awaiting focused reacceptance.
- **G15** (PARTIAL → qualification delivered in R5): qualification preserved and extended with the snapshot-ownership qualification above; awaiting focused reacceptance.
- **IA-02** (FAIL → remediated R2-B/App layer): re-verified (R2-B gate 21/21, discriminators); awaiting focused reacceptance.
- **IA-05** (PARTIAL → qualified R4/R5): F2 interaction now tracked by the R6 suite; awaiting focused reacceptance.
- IA-01/03/04/06: unchanged (re-verified only through the regression gates).

## 15. Stop conditions honored

Local commits only — nothing pushed, merged or deployed. Independent reacceptance not begun; Task 6A.3-B not begun; MP4 export and render-job restoration remain disabled. No real user session, production service, unrelated worktree, PolyStrata/model configuration, T3 Code setting, swap, kernel or memory limit touched. All evidence exclusively under `/home/kross/6a3a-r6-evidence/` (`red/`, `red-suite/`, `green/`, `green-suite/`, `gates/`, `audit/`, `replay/`, `protected/`); all previous evidence preserved untouched. Waiting for owner review.