# Task 6A.3-A-R5 — Replacement Intent Ownership Correction (F1)

**Verdict: `TASK_6A3A_R5_COMPLETE_AWAITING_FOCUSED_REACCEPTANCE`**

This task remediates exactly **one blocking finding** — F1, "Pending import loses the replacement boundary" — from the final independent reacceptance (`/home/kross/6a3a-final-independent-reacceptance/studio-v2-task-6a3a-final-independent-acceptance.md`, verdict `REQUEST_CHANGES_TASK_6A3A`). Production scope: **`remotion/studio/App.tsx` only** (+15/−5). No storage engine change, no second writer, no new persistence subsystem, no persistent ownership token, no IndexedDB schema/version change. **Final independent acceptance is not claimed**; reacceptance of the focused correction remains the owner's step.

- **Starting HEAD:** `f4468b5ec81b8181ecdbedbad6c06919c8749f7c`, tree `e106724d0fb89133a22b7d0052f1367d514db6b7` (branch `studio-v2-opencut-ui`, exact identity, ancestry and clean tracked tree verified before any edit; the existing untracked root `node_modules/` preserved; no fetch, pull, reset or new worktree).
- **Implementation commit:** `18debd841cba11e409d550585e9842d2750bea02` (`fix(studio): preserve replacement intent across writer completions` — `App.tsx` +15/−5, new `test/task6a3a-r5-e2e.mjs` +666/−0, 13 scenarios).
- **Closing HEAD:** the docs commit carrying this report and status §23. Local commits only; nothing pushed, merged or deployed.
- **Evidence:** outside the worktree at `/home/kross/6a3a-r5-evidence/` — `red/` + `logs/{repeat,discriminators}.log` (archive replay RED), `red-suite/` (+`run1/`) + `logs/r5-red-suite.log` (suite RED), `green/` + `logs/{green-repeat,green-discriminators}.log` (archive replay GREEN), `green-suite/` + `logs/r5-green-suite.log` (suite GREEN), `gates/` (per-gate logs + `summary.txt`, 23 gates), `protected/verify-r5.{sh,log}`. All original evidence in `/home/kross/6a3a-final-independent-reacceptance/` is preserved untouched.

## 1. Root cause and ownership lifecycle

**F1 (High).** The pending project-file replacement intent was stored as **one mutable bit** on the serialized writer (`writer.current.replacement`, written at `App.tsx:838`, `:947`/`:964` at the start HEAD). A writer operation captured the bit before awaiting storage (`App.tsx:1131`), and after the transaction completed, `App.tsx:1152` **cleared the shared bit before the generation comparison** at `:1160`. If replacement B was accepted while replacement A was in flight, A's completion cleared B's bit: the drain at `:1172-1182` still ran, but the next pass could deduplicate B at `:1140` or route it through the ordinary save at `:1148` — and the engine (`session-v2.mjs:347-362`) cannot apply a supersession boundary it was never told about. Consequences, each reproduced twice by the reviewer: an identical replacement wrongly deduplicated so `clip:<id>` keys of the previous document were never retired (`heldIdentical`); a different replacement downgraded to an ordinary save, omitting the boundary of the now-durable earlier document (`noMigrationTwoReplacements`); a later replacement skipping the replacement writer and its CAS check entirely, so a foreign writer's win never surfaced as a conflict (`completionCAS`). This contradicts R2-A invariant O and R2-B C02/C03; the tracked R2-B case 10 and R1 case 14 each exercised only one half of the interaction.

**Ownership lifecycle after the correction.** `writer.current.replacement` is a **transient ownership token**, not a flag: it holds the project generation that owns the pending replacement intent (`0` = none). Tokens only increase. The import stamps the token with the generation its apply established (`invalidateSessionWork` bumps `projectGeneration` before the stamp), a writer operation **spends the intent only if it still owns the token it captured** (`queue.replacement === replacement`), a takeover (reset, restart, session apply) resets the token to none, and a throw skips consumption so the intent stays pending for the next drain. Numeric truthiness keeps every existing gate (`!replacement`) and routing site (`replacement ? … : …`) byte-behaviorally unchanged. The engine contract is untouched: `replaceProjectDocumentV2` is still the sole replacement entry, the supersession set is still derived inside the transaction, and the metadata-only quota fallback still commits the boundary atomically.

## 2. Minimal implementation diff (App.tsx, +15/−5, four sites)

1. **`App.tsx:838-842`** — the writer ref's `replacement` starts as `0` (was `false`), with the ownership-token comment.
2. **`App.tsx:965-972` (`loadProjectV2`)** — the accepted import stamps `writer.current.replacement = projectGeneration.current` (was `= true`): the intent is owned by the generation this apply established.
3. **`App.tsx:1088-1091` (`invalidateSessionWork`)** — a takeover resets the token to `0` (was `= false`): explicit reset still cancels an obsolete intent.
4. **`App.tsx:1154-1162` (`writeLatest`)** — the completing operation spends the intent only if it owns the captured token: `if (replacement && queue.replacement === replacement) queue.replacement = 0;` (was `if (replacement) queue.replacement = false;`). A newer import's intent survives the earlier completion; a throw still keeps the intent pending.

Unchanged: the capture (`const replacement = queue.replacement;`), both dedup gates, the replacement routing, the stale successful `writeId` advancement, the generation-based stale-UI suppression, the pending-write drain, `latchSessionConflict()`, and every engine-side call. Full diff: `git show 18debd8 -- remotion/studio/App.tsx`.

## 3. RED baseline (§3)

**Original archive replay at the exact starting HEAD** (`red/run-red.sh`, verbatim copies of the reviewer's `replay/fresh.mjs` and `replay/discriminators.mjs`):

- `repeat` (the three blocking reproductions + the nonblocking selectionOrder hypothesis): **all four FAIL, exit 1** — `heldIdentical` ("1 commits after precondition, expected 2"), `noMigrationTwoReplacements` (superseded `['audio','video']`, missing `clip:shared`), `completionCAS` (no conflict alert — "pending identical import must attempt CAS and surface foreign change"). **The selectionOrder failure is the nonblocking latest-selection hypothesis, not classified as a mandatory product failure** (§8 of the authorization; the report itself counts it "a UX risk, not a separate breach").
- `discriminators` (order/document-changed controls, original assertions preserved): **4/4 PASS, exit 0** — the defect is specific to intent consumption across overlapping completions, not to replacements in general.
- Evidence: `red/repeat/*.json`, `red/discriminators/*.json`, `logs/repeat.log`, `logs/discriminators.log`. The reviewer's originals in `/home/kross/6a3a-final-independent-reacceptance/` are untouched.

**Focused suite RED — created before any production edit** (`red-suite/`, `logs/r5-red-suite.log`): 13 scenarios, **7 FAIL / 6 PASS, exit 1**. The failing seven are exactly the three original reproductions plus the four discriminating controls (`control-different-replacement-during-held`, `control-three-replacements-while-occupied`, `control-earlier-success-after-newer-accepted`, `control-quota-fallback-with-newer-pending` — each missing the first document's `clip:` key, e.g. `clip:alphaClip` never retired). The six passing are exactly the preservation controls that the fix must not break (`control-sequential-identical-replacements`, `control-earlier-abort-with-newer-pending`, `control-explicit-reset-during-held`, `control-replacement-then-ordinary-edit`, `control-ordinary-identical-autosave-dedup`, `control-idle-no-churn`) — they pass on the unfixed writer, proving the RED is not vacuous. One early RED attempt (`red-suite/run1/`) died on two test-harness defects (a journal baseline assumed a pre-existing `current` record — a fresh launch has none until the first save; and a null-unsafe `currentId` read), fixed test-only and disclosed; `run1` is preserved, never deleted.

## 4. GREEN results

- **Suite GREEN:** **13/13 PASS, exit 0** (`green-suite/*.json`, `logs/r5-green-suite.log`). The first GREEN attempt crashed with `ENOENT` on a missing evidence directory — a harness defect fixed test-only (`mkdirSync`), disclosed; no scenario was altered.
- **Archive replay GREEN** (`green/run-green.sh`): the three original blocking reproductions **PASS** (`green/repeat/*.json`, `logs/green-repeat.log` — the repeat runner's exit 1 is the documented selectionOrder nonblocking FAIL, identical in RED and GREEN, preserved not deleted); the four discriminating controls **4/4 PASS, exit 0** (`green/discriminators/`, `logs/green-discriminators.log`).

## 5. Focused regression suite (`remotion/studio/test/task6a3a-r5-e2e.mjs`, 13 scenarios)

Real App controls (library Media/Project tabs, the V1 consent gate, a real second tab as the foreign writer), real IndexedDB, real transactions. Interleavings are deterministic via an in-page audit hook: a commit journal (`writeId` + canonical doc per committed `session/current` write), a live-readwrite-transaction counter, `holdNext` (keeps the next write inside its transaction with repeated `get('current')` — the original reproduction's technique — with a bounded 8 s expiry so a leaked hold can never wedge a suite), `abortHeld` (a real IDB abort), `suspendNext`/`dispatchCompletion` (suspends `tx.oncomplete` delivery **after** the transaction committed — the original `completionCAS` technique), `failNext`, plus the fixture's quota injector. Assertions are bounded scalars only (writeIds compared as opaque strings, canonical JSON, superseded sets, attachment versions, blob keys, SHA-256 hashes, transaction ordering, alert counts) — no live Playwright object dumps. The original reproductions' assertions are preserved, not weakened.

| # | Scenario | Contract proven |
|---|----------|-----------------|
| 1 | `original-held-identical` | F1 repro 1: identical replacement accepted while the first is held → both commit separately, the survivor retires `clip:onlyA`, boundary durable across reload |
| 2 | `original-completion-cas` | F1 repro 3: completion suspended after commit, identical B accepted, foreign tab wins → resuming the completion leaves B's CAS attempt to surface the conflict alert; the loser commits nothing; the foreign winner survives reload |
| 3 | `original-no-migration-two-replacements` | F1 repro 2: fresh launch, held A, accepted B → two ordered commits, B durable, the committed A's `clip:shared` retired |
| 4 | `control-sequential-identical-replacements` | No overlap: each accepted replacement commits separately; the second owns the first's boundary (ordinary dedup intact) |
| 5 | `control-different-replacement-during-held` | A different replacement during a held transaction invokes replacement-transaction semantics for the newer intent (`clip:alphaClip` retired) |
| 6 | `control-three-replacements-while-occupied` | The explicit coalescing contract (§ below) |
| 7 | `control-earlier-success-after-newer-accepted` | The earlier completion advances the stale `writeId` (CAS baseline stays valid — zero conflict alerts) and never consumes the newer intent's boundary |
| 8 | `control-earlier-abort-with-newer-pending` | A real abort of the held write commits nothing and consumes no intent; the newer replacement retries and commits as a replacement; nothing about the aborted document is retired; an abort is not a conflict |
| 9 | `control-quota-fallback-with-newer-pending` | The newer replacement's metadata-only quota fallback commits atomically with the supersession; the fallback outcome spends the intent only once it exists; no Blob, no attachment versions, honest quota notice |
| 10 | `control-explicit-reset-during-held` | Explicit reset cancels the obsolete pending intent; the committed replacement is not resurrected; the reset's own save stays ordinary |
| 11 | `control-replacement-then-ordinary-edit` | An immediate ordinary edit rides the same writer, keeps the CAS baseline, preserves the durable boundary untouched |
| 12 | `control-ordinary-identical-autosave-dedup` | With no pending intent, repeated lifecycle flushes remain deduplicated |
| 13 | `control-idle-no-churn` | An idle writer produces no extra commits |

**Coalescing contract, stated explicitly (per §6):** in scenario 6 the held ALPHA write commits first; the BETA and GAMMA wake-ups coalesce into the same serialized drain and each pass reads the newest committed render, so **BETA never commits on its own** — the transient intermediate document is legitimately not required to commit. What is required, and asserted: exactly two commits, the surviving replacement (GAMMA) is the durable document, and it **retains the ownership intent and establishes the durable boundary of the first committed document** (`clip:alphaClip` retired). The same contract underlies scenario 7 (the earlier completion's outcome advances the durable `writeId` without consuming the newer intent).

**Invariant map (§5 A–K):** A (earlier completion can't consume later intent) → 1, 5, 7; B (identical replacement accepted while another is outstanding establishes its own boundary) → 1, 4; C (different replacement invokes replacement-transaction semantics) → 3, 5, 6; D (foreign writer's committed data protected) → 2; E (pending replacement must not skip CAS because the payload matches an earlier committed doc) → 2; F (foreign CAS conflict surfaces via existing conflict handling) → 2 (`conflictAlerts === 1`); G (abort must not consume an intent still requiring persistence) → 8; H (explicit reset cancels obsolete intent) → 10; I (ordinary edits retain dedup/coalescing) → 4, 11, 12; J (no idle persistence churn) → 13 + the `quiesce()` active-transaction barrier (scenarios 1–3, 5–10, 12–13); the timed `quiescent()` helper (barrier + 1200 ms idle double-sample of the durable writeId, proving no idle autosave churn) is used in scenario 4 only; K (F5b, RA-01, R2-B, canonical-duration contracts unchanged) → gates: F5b 8 scenarios, RA-01 durable 2/2 + mixed 4/4, R2-B 21/21, R3 20/20, project I/O 24/24, parity 12/12 (§6).

## 6. Regression gates (§9)

Sequential run from `remotion/` via `/home/kross/6a3a-r5-evidence/gates-r5.sh` (15 gates) and `gates-r5-resume.sh` (remaining 8); per-gate logs and exit codes in `gates/summary.txt` — **23/23 exit 0**. No assertion, fixture, tolerance or timeout budget weakened anywhere.

| # | Gate | Result |
|---|------|--------|
| 1 | `npm run studio:check` | `tsc` clean + **394/394**, exit 0 (first attempt, 92 s — no R4-style load flakiness) |
| 2 | `npm run studio:build` | exit 0 |
| 3 | `node --test studio/test/session-v2.test.mjs` | **11/11** |
| 4 | Session V2 browser suite | exit 0 |
| 5 | F5b browser suite | **8 scenarios** exit 0 |
| 6 | Task 6A.1 editor suite | PASS |
| 7 | Task 6A.2 App suite | exit 0 (11/11) |
| 8–11 | Storage R1–R4 suites (`task6a2-r{1..4}-e2e.mjs`) | all exit 0 |
| 12 | Task 6A.3-A project I/O suite | **24/24** |
| 13 | Task 6A.3-A-R1 suite | exit 0 (15/15) |
| 14 | Task 6A.3-A-R2-B suite | **21/21** |
| 15 | Task 6A.3-A-R3 suite | **20/20** |
| 16 | Task 6A.3-A-R4 suite | **17/17** (attempt 2 — see disclosure below) |
| 17 | **New R5 suite** | **13/13**, exit 0 (`gates/r5-suite/*.json`) |
| 18 | V2 media-lifetime suite | PASS |
| 19 | Preview parity vs frozen references | **12/12**, `maxChannelDelta=0` everywhere (Web Match tolerance 4) against `/home/kross/r1-evidence/refs` (never regenerated) |
| 20 | RA-01 durable (direct + retry) | **2/2** |
| 21 | RA-01 mixed (both/emptyTrack/background/bothRetry) | **4/4** |
| 22 | Independent replay IA-01..IA-04 + roles (`review.mjs`: overlap, migration, migration-audio, migration-different, offclock, large, roles) | **7/7 PASS** |
| 23 | Independent replay IA-04 fractional boundary (`boundary.mjs`) | **PASS** |

The original F1 reproductions and the discriminating controls were replayed in §3/§4 with the reviewer's own unmodified runners. Per §9, **the selectionOrder hypothesis still FAILS and is reported as such** — it is the documented nonblocking observation (§10), not hidden behind a passing gate, and no complete-fresh-suite pass is claimed while it fails.

**Disclosure — gate 16 attempt 1 (harness kill, not a product failure, not a passing gate).** The first gate sequence ran with a 10-minute background-task timeout parameter; the harness killed the process tree at 23:12:34 +07 mid-`task6a3a-r4` (11 `tri-*` scenarios had genuinely passed, then a kill-propagated "browser has been closed" crash). The partial log is preserved as `gates/task6a3a-r4.interrupted-harness-kill.log` with the classification in `gates/task6a3a-r4.interrupted-classification.txt`: an infrastructure kill from my own timeout parameter — **not** evidence of a product failure and **not** recorded as a passing gate. The gate was re-run in full (`gates-r5-resume.sh`): **17/17, exit 0** (`gates/task6a3a-r4.log`). The first 15 gates' exit-0 results stand in `summary.txt`. No timeout budget of any test was changed.

## 7. Protected-engine verification (§10)

Verified with the **corrected independent protected inventory** — `/home/kross/6a3a-final-independent-reacceptance/inventory.tsv` (328 paths; 139 classified `protected` by the reviewer's `protect.py`, including the real `studio/components/ComposableLyricLine.tsx` and `studio/components/WebMatch.tsx`), **not** the earlier 22-path script, whose `studio/ComposableLyricLine.tsx` and `studio/WebMatch.tsx` targets do not exist (confirmed absent on this tree).

- **Cumulative authorized protected runtime delta since the engine freeze (`319bb65`):** `git --literal-pathspecs diff --numstat 319bb65..HEAD -- <139 protected paths>` is **exactly three lines**: `session-v2.mjs` **+93/−4**, `session-v2.d.mts` **+15/−0**, `session.d.mts` **+1/−1**. The first two are the previously accepted cumulative deltas (F5b +44/−1; R2-B +49/−3 = +45/−1 impl +IA-04 +4/−2; declarations +15/−0) — **no additional protected runtime change in this task**. The `session.d.mts` delta is verified **separately** per the reviewer's inventory: two `MediaSnapshot` fields made optional at `2f91406` (a descendant of the freeze, before the accepted 6A.2 baseline), declaration-only, no runtime effect.
- **This task's range (`f4468b5..HEAD`)** contains only the authorized files: `App.tsx` (the ownership correction), the new R5 suite, and the documentation — verified by literal name-status in `verify-r5.sh` at the committed tree.
- **Renderer components** (`remotion/studio/Scene.tsx` — not under `components/` — plus `components/ComposableLyricLine.tsx` and `components/WebMatch.tsx`) byte-identical; the schema/serializer, migration, editor reducers, session algorithms (beyond the accepted deltas), Web Match assets, render server/worker/FFmpeg pipeline and IndexedDB schema/version untouched.
- **Positive controls** detect both a review-surface change (App.tsx +15/−5 in the working tree at check time) and a synthetic protected change; `git diff --check` clean.
- Final committed-tree verification: `protected/verify-r5.sh` (ancestry checks incl. `319bb65 → fcb0174 → 3053e9e → ebe3ffa → 7bce50f → f4468b5 → 18debd8 → docs commit`; clean tracked tree; the exact task-range file inventory; the 3-line cumulative numstat; byte-identical components; stale-path absence; the `2f91406` declaration check; positive controls) — run at the closing docs commit, log `protected/verify-r5.log`.

## 8. Qualification of earlier coalescing coverage claims (§8 deliverable)

The R2-B status claim (`docs/studio-v2-status.md` §20, "App integration" bullet) that the replacement intent "survives pending-write coalescing and an in-flight ordinary save with no second writer" and the R2-B report's case-10 claim are **qualified, not rewritten**: they held for the single-replacement scenarios each actually exercised (R2-B cases 10/14/17/18 each cover one half of the interaction — an ordinary save in flight, or sequential replacements), but F1 shows that **consecutive replacements where an earlier completion lands after a later acceptance break the claim** (the earlier completion consumes the newer intent). The ownership token makes the claim hold universally; the tracked 13-scenario R5 suite now covers the interaction. Per the R4 reconciliation precedent, the R2-B report's historical text is preserved untouched; the qualification lives in status §20 (inline note) and §23 and in this report.

## 9. Updated finding status

| Finding | Prior decision | After this task |
|---|---|---|
| **G09** lifecycle, queue and CAS | FAIL — "The second replacement can silently skip the replacement writer and its CAS check" | **Remediated** — the ownership token guarantees the completing operation cannot spend a newer intent, so the second replacement always reaches the replacement writer and its CAS check; tracked scenarios 1/2/5/6/7; **awaiting focused reacceptance** |
| **G15** documentation and evidence | PARTIAL — "Coalescing claim needs qualification and a regression for F1" | **Delivered** — qualification in §8 above + status §20 inline note + §23; the regression is the 13-scenario suite; prior path/media-harness inaccuracies were the reviewer's notes on earlier docs and remain historical records; **awaiting reacceptance** |
| **IA-02** migration ownership | FAIL — "The App can drop intent during a replacement, violating C02/C03 and invariant O" | **Remediated at the App layer** — the original reproductions now PASS under the reviewer's own runners; engine-side retirement was and remains atomic; **awaiting reacceptance** |
| **IA-05** tracked coverage | PARTIAL — "The interaction in F1 remains untested by the tracked suites and contradicts the current coalescing claim" | **Closed for F1** — the interaction is now tracked (scenarios 1–10) and the coalescing claim is qualified (§8); **awaiting reacceptance** |

IA-01, IA-03, IA-04, IA-06 and gates G01–G08, G10–G14 were PASS in the reacceptance and are re-verified here only through the regression gates (§6, incl. the IA replays) — their status is unchanged and **Task 6A.3-A as a whole is not claimed accepted**.

## 10. Remaining nonblocking observations (deferred, per §8)

1. **selectionOrder first-success import selection hypothesis** — the repeat runner's fourth case still FAILS (documented in §3/§4, RED and GREEN identically). The reviewer counts it a UX risk: R1 documents first-successful-takeover, and changing to latest-selection semantics would be a separate policy decision. First-success selection policy is **not** changed here.
2. **Unused `length` declaration** in `buildSessionRecordV2` (`session-v2.mjs`, since R3) — a maintenance hazard for future callers per the reviewer's caller inventory; **not removed** (excluded by §8; would touch a protected module).
3. **Supersession-set growth** across imports (`session-v2.mjs` provenance accumulates even outside migration; no storage exhaustion demonstrated) — no supersession garbage collection (excluded by §8).

## 11. Stop state

Local commits only; nothing pushed, merged or deployed. Independent reacceptance **not** begun; Task 6A.3-B **not** begun; MP4 export and render-job restoration remain disabled (`V1_LEGACY_UI_ENABLED=false`). No production service, real user session, unrelated worktree, PolyStrata/model configuration, T3 Code setting, swap, kernel setting or memory limit touched. No timeout budget or frozen tolerance changed; all failed attempts preserved and classified with evidence.