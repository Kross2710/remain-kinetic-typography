# REMAIN Studio V2 — Task 6A.3-A-R7 coverage and documentation closure

**TASK_6A3A_R7_COMPLETE_AWAITING_COVERAGE_REACCEPTANCE**

The [independent R6 review](/home/kross/6a3a-r6-focused-reacceptance/studio-v2-task-6a3a-r6-focused-independent-acceptance.md) confirmed F1 and F2 resolved. It returned changes for IA-05 and G15. R7 supplies the missing tracked checks and corrects the record. Independent coverage reacceptance remains pending. Task 6A.3-B, MP4 activation and render-job restoration remain on hold.

## Identity and authorization

| Item | Identity |
|---|---|
| Repository | Kross2710/remain-kinetic-typography, branch `studio-v2-opencut-ui` |
| Original R6 implementation | `69277f70feefbd98a2f9eac4d36f40133b2e3fd0` |
| Clean R7 starting HEAD | `1fdb3f7d0e40ce64d25b3fb63de4863b9080c4fa`, tree `cd89dee3550f4806f3811f8246b55c0febe0ea45` |
| Verified test commit | `a5bb72ee38ba46ac32e7ed1c29eaccc8f00362bb` |
| Closing documentation commit | This report's introducing commit, recorded with its exact SHA, parent and tree in the [external final history](/home/kross/6a3a-r7-evidence/final/history.txt) |
| Evidence | [Closure matrix](/home/kross/6a3a-r7-evidence/R7_COVERAGE_CLOSURE_MATRIX.md) and [artifact manifest](/home/kross/6a3a-r7-evidence/evidence.sha256) |

The independent reviewer did not have the original R6 authorization. During R7 the owner supplied [the complete historical contract](/home/kross/6a3a-r7-evidence/R6_ORIGINAL_AUTHORIZATION.md). Its SHA-256 is `b650661fc973387a0df130456089cd07e5f04529a4d1e5d1dfffb8954c1f2cb0`. The archive starts with its R6 heading and ends with the owner-review sentence. The R7 authorization limits changes to tests and documents.

## IA-05 remediation

The [existing R6 suite](../remotion/studio/test/task6a3a-r6-e2e.mjs) retains its 11 named cases. Two additional schedules exercise hidden visibility with a bound File and live probe, and two pending imports while a native IndexedDB transaction is open. The [matrix](/home/kross/6a3a-r7-evidence/R7_COVERAGE_CLOSURE_MATRIX.md) maps all 15 requirements and all 16 invariants to actual assertions, existing tracked tests, independent evidence and the remaining limits.

| R6 §7 | Cases | Observable protection |
|---|---|---|
| 1, 3, 4, 7, 8 | 1, 2, 6 | File-read and takeover markers precede the actual lifecycle handler. The old footer and transaction count survive the flush. The busy case delivers the completed write in that task. The next write starts with the incoming footer and expected prior ID. Equal JSON still needs a distinct committed ID. |
| 2, 14 | 12 | Hold a trusted loadedmetadata event on a detached audio element while audio is bound. Dispatch hidden visibility in the gap. Check replacement metadata, empty attachments, release of the stale URL and durable reload. |
| 5, 6 | 3–5 | Consent to metadata-only migration after seeding V1. Abort only Final. Compare full record, provenance and archived backup. Retry in another tab. Separately remove the write fault and prove replacement retirement survives a lifecycle retry. |
| 9 | 7, 13 | Keep the prior idle-flush control. Hold a real ordinary write, accept Final then Middle, flush before Middle renders and release. Only the surviving replacement retires the prior clip. |
| 10, 11 | 8, 11 | Compare both quota payloads, ID and retirement. A foreign winner keeps its bytes and version. The local CAS reads its ID, puts nothing and remains in conflict through another flush. |
| 12 | 10 | Invoke the actual reset control in the early task. The cancelled document never reaches storage. Reset retires no new keys and a subsequent import persists. |
| 13, 15 | 9 | Change aspect while delivery is suspended. The prior ID remains durable until release. The wide replacement commits once. Two further flushes and 1.2 seconds of idle preserve the ID and transaction count. |

The test retains pre-reload and second-tab journals, including prior IDs, submitted canonical digests, attachment versions, retirement, native abort or completion and callback delivery. It also keeps the separate end state. [Journal inspection](/home/kross/6a3a-r7-evidence/logs/audit.log) checked all 13 cases and 18 independent traces. An initial external parser looked for a field named winner. The tracked case labels its snapshot “foreign attach”. The corrected parser checked the actual second-tab ID against durable reload. No browser result was changed.

## Observed durable behavior

- [Busy delivery](/home/kross/6a3a-r7-evidence/artifacts/r7/f2-busy-early-flush.json) stayed at one transaction through the callback release with prior.json displayed. Only Final then retired `clip:first`. The matching render woke the writer. No additional edit or lifecycle event triggered it.
- [Early abort](/home/kross/6a3a-r7-evidence/artifacts/r7/f2-v1-retry-early-flush.json) preserved Legacy ID `1844890097-3539520391-382440701-3111523463`, unchanged retirement, V1 state and migration marker. Save failure was visible. Separate-tab retry committed `942077506-1483490514-2135905248-651426711`. The recovered audio hash was `e7cbd5af880313001352f804f51d399489f961bd05cf790691d3e5305520ea69` and both versions were `legacy-audio`. The full backup digest remained `055d800c624bea3e7eb6b06a6bcf94cd3802283bd6dafa7f35fbf956cbe98ba3`. The normal-order control's additional flush caused two aborted attempts against the same unchanged prior ID.
- [Conflict](/home/kross/6a3a-r7-evidence/artifacts/r7/f2-foreign-cas-after-early-flush.json) retained the foreign winner `401636451-3669775920-2684027550-2830834124` with matching audio bytes and attachment version.

## Verification and sensitivity

All commands ran sequentially from isolated source archives with copied dependencies and synthetic browser contexts on loopback. [Regression commands](/home/kross/6a3a-r7-evidence/regress.txt) and [revised suite command](/home/kross/6a3a-r7-evidence/suite.txt) record wall times, full arguments and exits. All rows below exited 0.

| Rerun | Result | Seconds |
|---|---|---:|
| npm run studio:check | TypeScript and 394/394 | 108.758 |
| npm run studio:build | PASS | 22.449 |
| Original F1 | 3/3 | 27.110 |
| Discriminators | 4/4 | 25.754 |
| Corrected F2 | 4/4 | 36.262 |
| Independent A–F | 7/7 | 57.158 |
| R2-B | 21/21 | 112.960 |
| R4 | 17/17 | 111.758 |
| R5 | 13/13 | 60.892 |
| Revised R6 suite | 13/13 | 67.909 |

The original F2 and A–F scripts are byte-identical. Only archive paths changed for the other two runners. The historical deadline case passed in 4.553 s on the first full check. Its previous failure remains unexplained. The original latest-selection hypothesis remains a known nonblocking failure under first-success semantics. R7 replayed the selection control and made no policy change.

[Local sensitivity controls](/home/kross/6a3a-r7-evidence/logs/sensitivity.log) passed unchanged observations and rejected 12 individual mutations to recorded data using the tracked guards. These include stale transaction starts, early writes, missing takeover, late delivery, false success, wrong lifecycle event, wrong CAS baseline and payload or outcome mismatches. No production code was mutated.

The [historical R5 comparison](/home/kross/6a3a-r7-evidence/logs/r5-sensitivity.log) ran these same test bytes on the archived `e2c12bdd3021433ed7ddf68180162ca3ca8925c7` runtime. It exited 1 in 56.131 s with **7 failing schedules and 6 passing controls**. Idle, busy, V1 retry, identical, multiple flushes, quota and hidden visibility each exposed the old F2 behavior. In the busy trace the second One already retired `clip:first` before Final arrived. The identical case retired it with prior.json displayed. Hidden visibility wrote One again with retirement while the old audio was still bound. The Legacy trace changed the prior winner and retired audio and video before Final aborted. All seven failures reached product assertions. The two abort controls, queued edit, reset, foreign CAS and live hold passed on both trees. R7 did not require those controls to fail.

Three different historical comparisons must remain distinct. The original implementation's RED run had 6 failures including a helper TypeError. The final R6 test on R5 had 4 failures in the independent review. The revised test on R5 had 7 failures in R7. The original setup timeouts and missing earlier GREEN attempt logs remain historical limitations.

## G15 reconciliation and retained evidence

The [R6 report](studio-v2-task-6a3a-r6-report.md) and [status §24](studio-v2-status.md) now separate original tracked evidence, external verification and R7 additions. The original R6 discriminator run could not stand in for the original F1 schedules. The corrections also cover the storage counts, deadline attribution, proposed state stamp versus shipped ref, pre-reload journal loss and the scope of the original retry assertions. The earlier R5 renderer location and timed-idle clarifications remain intact.

[Retained gate evidence](/home/kross/6a3a-r7-evidence/logs/recheck.log) comes from the independent R6 review on the byte-identical runtime. R7 did not rerun Session V2 unit/browser, F5b, editor, original App, storage R1–R4, base project I/O, project R1/R3, media lifetime, RA-01 durable/mixed, the original 31 IA checks plus fractional boundary, or preview capture. The prior App comparisons were 12/12 with zero maximum channel delta at the original thresholds. All 25 frozen reference hashes and all 12 stage digests were checked again against the original manifest at `b74845a6818ede2d348db013736de0a234aea19c`. No reference was regenerated. The build retains the existing chunk-size warning.

[Committed-tree verification](/home/kross/6a3a-r7-evidence/logs/final.log) checks every tracked path and the corrected 139 literal protected paths. All 329 starting files outside the authorized scope remain byte-identical, including every runtime file. Only the R6 test, R6 report, this report and status changed. The cumulative freeze deltas remain `session-v2.mjs` +93/−4 and `session-v2.d.mts` +15/−0, with the separate declaration-only `session.d.mts` +1/−1 at `2f91406f17202ee4356de9e6d95c8e86616ceb4f`. Studio's Scene.tsx and components/ComposableLyricLine.tsx and components/WebMatch.tsx match the freeze. Positive controls detect known App, storage and declaration changes and the R7 test change.

## Limits and handoff

IA-05 and G15 are remediated for focused coverage review. The matrix distinguishes observable tests from the retained independent source reasoning. The tests infer acceptance and commit from App side effects and rendered controls. They do not access private React refs. The lifecycle events and quota exception are synthetic. Chromium performs the native transactions, aborts, media probing and reloads. Bounded idle observations cannot prove indefinite behavior or guarantee completion during process termination.

No runtime, schema, protected-engine, deployment or infrastructure change was made. Only local commits were authorized. Final independent acceptance remains outstanding.
