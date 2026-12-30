# Task 6A.3-A-R4 — Regression Coverage and Evidence Reconciliation

**Verdict: `TASK_6A3A_R4_COMPLETE_AWAITING_INDEPENDENT_REACCEPTANCE`**

This is a **test and documentation task only**. No production runtime file was modified (§8 runtime freeze honored — see §6 below).

- **Starting HEAD:** `7bce50f0512987204059fdd3a0d1931c22214f6a` (branch `studio-v2-opencut-ui`, clean tree verified before any edit).
- **Final HEAD:** the closing docs commit carrying this section; **test commit** `5bd29175a74cd9c81e66b6ecb02f66382f1a68d2` (`test(studio): close project I/O acceptance coverage gaps` — 3 test files, +519/−45). Local commits only; nothing pushed, merged or deployed.
- **Scope:** close the remaining IA-05 coverage and reporting findings from the independent acceptance (`/home/kross/6a3a-independent-acceptance/findings.md`), reconcile the inaccurate historical claims it identified, and re-verify every previously remediated finding (IA-01, IA-02, IA-03, IA-04, IA-06) plus the full regression gate list. IA-01–IA-04 and IA-06 remain **pending final independent reacceptance**; this task does not claim it.
- **Evidence:** outside the worktree at `/home/kross/6a3a-r4-evidence/` (`IA05_COVERAGE_CLOSURE_MATRIX.md`, 17 scenario JSONs, `media-hashes.json`, `gates/` per-gate logs + `summary.txt`, `replay/` verbatim copies of the independent runners, `green/parity/`).

## 1. Coverage inventory method

Every IA-05 gap was mapped **before** implementation: original requirement → existing tracked test → actual assertion → synchronization mechanism → durable evidence → remaining gap → proposed correction, classified Already covered / Newly covered / Partially covered / Not covered. The full mapping (G1–G9) is the [IA05_COVERAGE_CLOSURE_MATRIX.md](file:///home/kross/6a3a-r4-evidence/IA05_COVERAGE_CLOSURE_MATRIX.md); no duplicate tests were added merely to increase scenario counts.

Summary of classifications: **Newly covered** — outstanding media probe (G2, four deterministic hold scenarios), dormant background (G5, RA-01 reuse + bound-scenario promotion). **Corrected and covered** — attachment tri-state (G1, fixture bug fixed + 11-fixture own-property matrix), held save (G3, actual outstanding-transaction barrier), relink (G4, fresh-version double-relink), canonical duration (G6, inaccurate hash claim retracted + timeline projection), history boundary (G7, isolated replacement commit), stale render job (G8, pre-bootstrap planting + reload + request capture). **Already covered** — IA-06 roles (G9, R1 remediation re-verified by gate re-run, no duplicate scenario).

## 2. Test changes

### 2.1 `studio/test/task6a3a-project-io-e2e.mjs` (modified, still 24 scenarios, 24/24)

Targeted corrections only — no scenario removed, no assertion, fixture, synchronization barrier, tolerance or timeout budget weakened:

1. **`attachment-tristate`** — the seed-helper fixture fidelity bug (`?? null` collapsing omitted keys before observation) fixed; assertions now classify the **raw IndexedDB structured-clone record** by own property (`triClass`: `own-undefined` / `own-null` / `name:<file>` / absent) at every persisted checkpoint. **No loose null equality.** The 11-fixture independent matrix is promoted in File B, not duplicated here.
2. **`import-while-save-in-flight`** — rewritten with a deterministic transaction hold barrier: audit wrappers installed before navigation; the held aspect edit keeps a real IDB readwrite transaction open (`active === 1`, `expired === false` asserted **during** the import); after release the journal shows ordered commits `[600, 300]` (held edit first, import second); durable doc is the import; reload confirms. Pagehide flush alone is no longer the evidence.
3. **`missing-media-relink`** — loose equality replaced with rawMedia own-property classification; a double-relink block proves the **fresh attachment version** on the second relink (`secondVersion !== firstVersion`, `=== attachmentVersions['clip:shared-src']`, `secondHash === sha256(new bytes)`), same `mediaId` ownership, unchanged unrelated attachments, videoTrack and cue attachments deepEqual.
4. **`canonical-duration-shorter-media`** — the inaccurate "media hashes identical before/after" comment retracted and replaced: the import intentionally detaches media, so `notDeepEqual(blobHashes)` + `blobKeys: []` is now asserted; canonical duration / playback projection / attachment ownership distinguished explicitly.
5. **`history-boundary`** — baseline moved to the **edited** state (wide DOC_A, 600 frames) so only the import's own write satisfies `changed`; the two canonical documents are distinguishable (600 vs 300 frames); durable doc deepEqual the imported document; Undo/Redo both disabled (fresh history boundary).
6. **`stale-render-job-inert`** — job id planted **before bootstrap #1** (`remain-studio-v2-job-id` in sessionStorage, presence verified); bootstrap #1 **and a reload bootstrap #2** both assert the stale id survives inertly: zero export dialogs, zero `.render-progress`, **zero `/api/render` requests** at every checkpoint; import clears the id.

`import-after-clip-probe`, `dormant-background-video-safety` and the other 17 scenarios remain byte-behaviorally unchanged (the former's 2.5 s settle is superseded — not removed — by File B's deterministic holds).

### 2.2 `studio/test/task6a3a-r4-e2e.mjs` (new, 17 scenarios, 17/17)

Promotion of the independent reviewer's own scenarios into tracked coverage, verbatim except for the three test-harness mechanisms removed (`holdNext` download-delay, `File.text` delay, download-timer capture — the scenarios they served are covered by the promoted barriers). Self-starting server on an ephemeral port; per-scenario isolated contexts with quota injector; `pageerror` and `/api/render` request capture asserted empty in every scenario; `EVIDENCE` dir gating for durable JSON.

- **`tri-*` × 11** — the attachment tri-state matrix (§matrix §2 of the closure matrix): actual App import → immediate canonical export deepEqual → raw-IDB own-property classification → unrelated aspect edit → export → reload → export → two more import/export cycles. Empty portable media object normalizing to absent container is authorized serializer behavior and asserted as such.
- **`probe-audio` / `probe-video` / `probe-clips` / `probe-relink` × 4** — outstanding-media-probe scenarios with a **capture-phase hold** of the real browser `loadedmetadata` event: metadata available (trusted, duration > 0) → callback pending → replacement imports and commits → held event delivered → obsolete callback completes → URL revoked exactly once → zero post-commit `src` assignment on the revoked URL → durable state verified → reload confirms the replacement unchanged. Ordering asserted from journaled events (`probe-held` < `commit(import writeId)` < `probe-deliver`) — **no fixed sleeps, no faked durations, no production test hooks**.
- **`dormantBound`** — defined empty `videoTrack` + dormant background video: status row, real attachment, blob hash/version verification, unrelated aspect edit, `blobHashes`/`attachmentVersions` deepEqual (preservation), reload (reuses accepted RA-01 semantics rather than duplicating them).
- **`shortMedia`** — canonical duration vs playback projection: 2 s bound audio on a 900-frame document; `#timeline` max === `'59'` (projection) while the canonical document and every export stay the 900-frame replacement; reload confirms.

### 2.3 `studio/test/media-lifetime-e2e.mjs` (modified — test-harness corrections only, +26/−6)

The tracked V1-era media-lifetime suite could not run against the gated V2 runtime; three test-only corrections (detailed with their failing attempts in §4): the helper now opens `remain-studio-v2` **with version + object-store creation** — the carrier the V2 app actually persists to, since the V2 runtime never writes V1; the UI-state assertions were reconciled to the gated runtime, export trigger asserted **disabled-as-absent** (`count()===0`) and relink-input presence asserted only while a clip is missing, exactly matching the accepted V2-adapted gate script `/home/kross/6a2-reacceptance-evidence/life.mjs` that R3 ran; and the button helper matches accessible names by substring (strictly stronger than exact). Every semantic assertion preserved (blob sets at every checkpoint, 3.5 s `saved()` deadline, orphan deletion, safe revocation, pagehide no-overwrite, quota injection, relink persistence, reload, tab isolation); MP4 export remains asserted disabled per §14. Attempt 7 PASS.

## 3. Documentation reconciliation

Every correction preserves the historical text (chronology intact; no historical failure rewritten as a pass) and adds a clearly marked reconciliation/supersession block. Applied inventory:

**`docs/studio-v2-task-6a3a-report.md`** (original 6A.3-A implementation report — 8 blocks):

1. **Header blockquote** — records the chronology in one place: original implementation result at `51c9a59` (REQUEST CHANGES, findings IA-01–IA-06), remediation checkpoints R1 (`d7c775f`), R2-B (`ebe3ffa`), R3 (`7bce50f`), R4 (this task, coverage + reconciliation), and that final independent reacceptance is still pending — the original report described the implementation as reviewed and must not be read as acceptance. Notes App.tsx line references in the original have drifted (R1 +22/−2, R2-B +23/−5) and current landmarks are cited per correction.
2. **§3** — handler landmark updated to `App.tsx:926+`, with the IA-01 generation guard (capture `projectGeneration` before the async read; changed generation → silent abort) and R2-B replacement intent noted.
3. **§4** — `saveProjectV2` function start unchanged at `App.tsx:896`; IA-03 correction recorded: byte accounting is `new Blob([json]).size` (UTF-8) with a compact-form fallback and honest pre-download error at `App.tsx:908-910`; the serializer at `project-v2.mjs:430` still emits the indented form (protected, unchanged).
4. **§7** — blockquote after the scenario table: items 13/15/16/19 were **insufficient** per IA-05. The attachment fixture's `?? null` was the 6A.3-A suite's **seed-helper** bug (not product behavior) and the independent 11-fixture matrix is promoted to `task6a3a-r4-e2e.mjs`; the held-save scenario is rewritten with a real outstanding-transaction barrier; probe scenarios' 2.5 s settle is superseded by capture-phase holds; dormant background is reconciled via accepted RA-01 plus a bound-scenario promotion. No assertion was weakened.
5. **§8.1** — correction blockquote: raw structured-clone record distinguishes omitted / own-undefined / explicit-null / named (own-property classification at `session-v2.mjs:132-152`); the editor document is not the tri-state carrier; empty portable media object normalizing to an absent container is authorized serializer behavior.
6. **§9 bullet 1** — the claim that media hashes remain "identical before and after" an import is **retracted**: the scenario's import intentionally detaches media, so hashes cannot survive it; what is preserved is the canonical duration. R4 asserts `notDeepEqual(blobHashes)` + `blobKeys: []` and separates canonical duration / playback projection / attachment ownership.
7. **§9 bullet 4** — the 2.5 s settle in the supersession scenario was a timing window, not a barrier; the four probe scenarios replace it with deterministic event holds.
8. **§14 limitations 1–2** — each followed by a blockquote: limitation 1 (outstanding-probe coverage) is superseded by the deterministic capture-phase holds; limitation 2 is narrowed — the raw IDB record is the tri-state carrier, the serializer legitimately omits undefined keys in JSON.

**`docs/studio-v2-status.md`** — §18 (Task 6A.3-A) limitations bullet received an inline supersession note pointing to the new §22 (probe window now deterministic; `?? null` was the suite's seed helper; own-property classification asserted in the `tri-*` matrix). New **§22** records this task per the §19–§21 format (filled at close with gates/replays/protected verification).

**`docs/studio-v2-task-6a3a-r4-report.md`** — this report (new).

**Not rewritten:** the R1/R2-A/R2-B/R3 reports and the independent acceptance reports/findings — historical records, untouched; R4 corrections live in the status tracker §19–§22 and this report. IA-06 is recorded as remediated in R1 and pending independent reacceptance (not as accepted).

## 4. Regression gates (§9)

Sequential run from `remotion/` via `/home/kross/6a3a-r4-evidence/gates.sh`; per-gate logs and exit codes in `/home/kross/6a3a-r4-evidence/gates/` (`summary.txt`). A failing gate does not abort the sequence.

| # | Gate | Result | Evidence |
|---|------|--------|----------|
| 1 | `npm run studio:check` | First attempt **exit 1** — 392/394, two render-job integration tests timed out under host load (`p3-progress` "upscale ETA" 11.6 s "Job never reached done"; `server-v2` web-match clips 'running' ≠ 'done' 9.5 s). Classified per §11 below; **resolved by the post-sequence re-runs (gate 22)** — settled full re-run 394/394, exit 0. | `check.log`, `check-settled.log` |
| 2 | `npm run studio:build` | exit 0 | `build.log` |
| 3 | `node --test studio/test/session-v2.test.mjs` | **11/11** | `unit-session-v2.log` |
| 4 | session-v2 browser suite | exit 0 | `session-v2-browser.log` |
| 5 | F5b browser suite | **8 isolated Chromium scenarios** | `session-v2-f5b-browser.log` |
| 6 | Task 6A.1 editor suite | PASS | `task6a1-editor.log` |
| 7 | Task 6A.2 App suite | **11/11** (incl. restored IA-06 role assertions) | `task6a2-session-app.log` |
| 8 | Storage R1 suite | PASS | `task6a2-r1.log` |
| 9 | Storage R2 suite | PASS | `task6a2-r2.log` |
| 10 | Storage R3 suite | PASS | `task6a2-r3.log` |
| 11 | Storage R4 suite | PASS | `task6a2-r4.log` |
| 12 | Task 6A.3-A project I/O suite | **24/24** | `task6a3a-project-io.log` |
| 13 | Task 6A.3-A-R1 suite | PASS | `task6a3a-r1.log` |
| 14 | Task 6A.3-A-R2-B suite | **21/21** | `task6a3a-r2b.log` |
| 15 | Task 6A.3-A-R3 suite | **20/20** | `task6a3a-r3.log` |
| 16 | V2 media-lifetime suite | First two attempts **hung, killed (exit 137, NOT RUN)**; attempts 3–6 surfaced three test-harness defects, corrected test-only per §6; **attempt 7 PASS, exit 0** (~73 s, zero page errors). Full saga below. | `media-lifetime.log`, `media-lifetime-hang-classification.txt`, `media-lifetime-attempt{3..7}.log` |
| 17 | Preview parity vs frozen references | **12/12 PASS**, `maxChannelDelta=0` everywhere (Web Match tolerance 4) against the frozen `/home/kross/r1-evidence/refs`, never regenerated | `parity.log`, `../green/parity/` |
| 18 | RA-01 durable (direct + retry) | **2/2 passed** | `ra01-durable.log` |
| 19 | RA-01 mixed (both/emptyTrack/background/bothRetry) | **4/4 passed** | `ra01-mixed.log` |
| 20 | Independent replay IA-01..IA-04 + roles (7 scenarios) | **7/7 PASS** — roles, overlap, migration, offclock, large, migration-audio, migration-different | `replay-ia.log` |
| 21 | Independent replay IA-04 fractional boundary | **PASS** | `replay-ia04-fractional.log` |
| 22 | `studio:check` re-runs (post-sequence) | **Resolved** — second full attempt 382/394 (still under load, `check-retry.log`); isolated re-runs `p3-progress` **17/17** then deadline **23/23** + server **39/39** + server-v2 **3/3** (65/65, `reruns2.sh`); full re-run on a settled host (load 0.17) **394/394, exit 0**, `tsc` clean | `check-isolated.log`, `check-retry-deadline.log`, `check-retry-server.log`, `check-retry-server-v2.log`, `check-settled.log` |

**Media-lifetime saga and classification (§11).** The first two attempts hung with zero progress (28+ minutes, 4 s total CPU, `do_epoll_wait`, every Chrome child at 0.0 %CPU) and were SIGKILLed (exit 137, recorded in `summary.txt`) so the sequence could proceed — classified **NOT RUN**: not a product failure and not a passing gate. A bounded third attempt (900 s, exit 124) let Playwright's teardown surface the real error: the suite helper's version-less `indexedDB.open('remain-studio')` succeeded against the store-less database the product's *deliberate* V2 legacy-probe abort (`session-v2.mjs:623-631`) leaves on a fresh profile, so `db.transaction('media')` threw `NotFoundError` synchronously inside an unbounded `page.evaluate` — a **test-harness defect**, not a product regression (zero runtime diff; the abort is deliberate protected behavior; R3's recorded run of the same suite PASSED). Three test-only corrections followed, each disclosed with its failing attempt: **revision 1** (open with version + object-store creation) eliminated the hang, but attempt 4 then failed the blob expectations because the helper read V1 `remain-studio` while the V2 runtime never writes V1 (App persistence is V2-only via `saveSessionV2`/`replaceProjectDocumentV2`). **Revision 2** (read `remain-studio-v2`, the carrier the app actually persists to) then failed at the V1-era export-button assertion (attempt 5 at line 102, attempt 6 at the second-tab line 137) because the gated V2 runtime renders no export button (`V1_LEGACY_UI_ENABLED=false`; placeholder hint at `App.tsx:1757`). **Revision 3** reconciled those UI-state assertions to the gated runtime, exactly matching the accepted V2-adapted gate script `/home/kross/6a2-reacceptance-evidence/life.mjs` (the script R3 ran as gate 16 and recorded PASS): the export trigger asserted **disabled-as-absent** (`count()===0`, per authorization §14 — export stays off), relink-input presence asserted only while a clip is missing (0/0/1/0), and a substring accessible-name matcher strictly stronger than exact (the placeholder hint containing "xuất MP4" can no longer masquerade as a count-0 pass). **Attempt 7 (revision 3 complete): PASS, exit 0, ~73 s, zero page errors.** Every semantic assertion preserved: stored-blob sets at every checkpoint, the 3.5 s `saved()` deadline, orphan-blob deletion, safe revocation (revoked exactly once, `inUse:false`), pagehide no-overwrite, quota injection, relink persistence set `['blue.mp4','red.mp4']`, reload restore, tab isolation. Full evidence: `media-lifetime-hang-classification.txt`, `media-lifetime-attempt{3..7}.log`.

**Check-failure classification (§11 — accurate classification, not a passing gate).** The first `studio:check` attempt exited 1 with exactly two failures, both render-job integration tests whose jobs stayed `running` past the test's poll budget. Evidence that this is host-load flakiness, not a product regression: (a) this task's tree contains **zero runtime changes** — only `task6a3a-project-io-e2e.mjs`, the new `task6a3a-r4-e2e.mjs` and documentation differ from `7bce50f`, so the product under test is byte-identical to the last fully green run; (b) both tests **passed in R3's recorded run** with large headroom — `01-check.log:286` "upscale ETA … 3714 ms" and `:310` web-match clips "5091 ms" — versus ~10 s budgets; (c) the host gained sustained load **after** R3's run: a 3-vCPU qemu guest started 2026-12-30 00:05 and was still running during this sequence. The failures are classified as **load-induced timeouts, NOT product failures and NOT passing gates**; the first attempt is preserved in `check.log` and disclosed here. **Resolution (gate 22):** a second full attempt also failed under sustained load (382/394, `check-retry.log` — a wider set of render-job tests over their ~10 s poll budgets); isolated re-runs of the affected files all passed — `p3-progress` **17/17** (`check-isolated.log`), then deadline **23/23**, server **39/39**, server-v2 **3/3** (65/65, `check-retry-deadline.log`/`check-retry-server.log`/`check-retry-server-v2.log`) — and the full `studio:check` on a settled host (load 0.17) passed **394/394, exit 0** (`check-settled.log`, 92 s, `tsc` clean). The authoritative passing record is that settled full run; no gate was marked passing on the strength of a partial run, and no assertion, fixture or timeout was weakened to achieve it.

## 5. Original independent replays (IA-01..IA-04 + IA-06 verification)

Verbatim copies of the independent reviewer's `review.mjs` and `boundary.mjs` in `/home/kross/6a3a-r4-evidence/replay/` (absolute worktree imports unchanged; originals in `/home/kross/6a3a-independent-acceptance/` untouched). Run against the current tree:

| Replay | Scenarios | Result |
|--------|-----------|--------|
| `review.mjs` (IA-01 overlap, IA-02 migration ×3, IA-04 offclock, IA-01 large, IA-06 roles) | overlap, migration, migration-audio, migration-different, offclock, large, roles | **7/7 PASS** (`replay-ia.log`) |
| `boundary.mjs` (IA-04 fractional boundary) | fractional | **PASS** (`replay-ia04-fractional.log`) |

All previously flagged behaviors are remediated on the current tree under the reviewer's own unmodified runners. IA-06 role sensitivity: the `roles` scenario PASSES, and the tracked 6A.2 suite (gate 7, 11/11) retains the restored role-based assertions with the aria-label-only test-local sensitivity control — no DOM text counts replacing semantic roles. This re-verification does **not** constitute independent reacceptance; that remains the owner's step.

## 6. Runtime freeze compliance (§8)

**Honored — no production runtime file was modified.** The complete changed-file inventory for the task (`7bce50f..final HEAD`) is exactly three test files and three documentation files:

- `remotion/studio/test/task6a3a-project-io-e2e.mjs` (+256/−39 — targeted corrections, §2.1);
- `remotion/studio/test/task6a3a-r4-e2e.mjs` (new, +237/−0 — 17 scenarios, §2.2);
- `remotion/studio/test/media-lifetime-e2e.mjs` (+26/−6 — harness corrections only, §2.3);
- `docs/studio-v2-task-6a3a-r4-report.md` (new — this report);
- `docs/studio-v2-status.md` (§18 supersession note + new §22);
- `docs/studio-v2-task-6a3a-report.md` (8 reconciliation blocks, §3).

`App.tsx`, `LibraryDock`, the session modules, canonical schema/serializer, migration/history algorithms, renderer/effects/fonts/Web Match, the render server/worker/FFmpeg pipeline and the IndexedDB schema/version are byte-identical — verified against the committed tree (not merely the pre-commit working tree) in §7.

## 7. Protected-engine verification (§10)

`verify-r4.sh` — **22 literal protected paths** (no shell-expanded path list), positive controls, cumulative numstat and a whitespace check — ran at test commit `5bd29175a74cd9c81e66b6ecb02f66382f1a68d2` (`/home/kross/6a3a-r4-evidence/protected/verify-r4.log`, exit 0):

- ancestry verified: `319bb65 → fcb0174 → 3053e9e → ebe3ffa → 7bce50f` (engine freeze → F5b → R2-B impl → R2-B docs → R3 docs) — all OK;
- `7bce50f..HEAD` name-status at that commit: **test files only** (the documentation changes were uncommitted then, committed after);
- `git diff --exit-code` over the 22 protected paths: **EMPTY** — zero protected drift in R4;
- cumulative `319bb65..HEAD` over the protected paths: exactly `session-v2.mjs` **+93/−4** and `session-v2.d.mts` **+15/−0** — decomposing exactly into F5b (+44/−1), R2-B (+45/−1) and IA-04 (+4/−2); no additional protected changes;
- positive controls non-empty (test paths `256 39 task6a3a-project-io-e2e.mjs`, `237 0 task6a3a-r4-e2e.mjs`); `git diff --check` clean.

Re-run at the closing docs commit recorded as `verify-r4-final.log` (the R3 pattern); results identical — the docs commit touches only `docs/` paths, and the positive control now shows all five listed paths non-empty.

## 8. Final IA-01..IA-06 status

| Finding | Status after this task | Evidence |
|---------|------------------------|----------|
| IA-01 (import generation guard) | Remediated in R1 (`76cd249`); replayed PASS under the reviewer's own runner; **pending independent reacceptance** | `replay-ia.log` (overlap, large) |
| IA-02 (migration ownership boundary) | Remediated in R2-B (`3053e9e`, authorized protected exception); replayed PASS (migration ×3); **pending independent reacceptance** | `replay-ia.log` |
| IA-03 (export byte accounting) | Remediated in R1; handler landmarks and honest pre-download error reconciled in the original report §3/§4; **pending independent reacceptance** | reconciliation blocks (report §3) |
| IA-04 (canonical duration) | Remediated in R3 (`4777390`, authorized protected exception); replayed PASS (offclock, fractional); inaccurate hash claim retracted with corrected coverage added; **pending independent reacceptance** | `replay-ia.log`, `replay-ia04-fractional.log` |
| IA-05 (coverage and reporting findings) | **Closed by this task**: G1–G9 mapped and covered (tri-state matrix, deterministic probe holds, held-save barrier, fresh-version relink, canonical-duration projection, history boundary, stale render job, dormant-background reuse), inaccurate claims reconciled, no duplicate scenarios; **pending independent reacceptance** | this report §1–§3, closure matrix |
| IA-06 (accessibility assertions) | Remediated in R1 (role-based assertions restored); re-verified here — roles replay PASS and the tracked 6A.2 suite 11/11 retains those assertions; **pending independent reacceptance** | `replay-ia.log` (roles), `task6a2-session-app.log` |

Task 6A.3-A as a whole is **not** claimed independently accepted; the final independent reacceptance remains the owner's step.

## 9. Remaining limitations and disclosures

- MP4 export and render-job restoration remain **disabled** (`V1_LEGACY_UI_ENABLED=false`); this task did not enable them and Task 6A.3-B has not begun.
- File B probe holds are installed by the test in the page context (instrumentation of the real browser event path), not by a production seam; they exercise the real App import/export path end to end.
- IA-01, IA-02, IA-03, IA-04 and IA-06 remain **pending final independent reacceptance**; Task 6A.3-A as a whole is **not** claimed independently accepted.
- The deferred historical suites (`session-edge-e2e`, `workspace-shell-e2e`, `media-e2e`, `session-e2e`, `library-e2e`, `legacy-media-e2e`, `perspective-studio-e2e` and MP4-dependent suites) remain deferred and were not run as gates (unchanged from the original report §14 limitation 3; the recorded Linux `perspective-studio-e2e` ink-shift baseline was not reached).
- **Disclosed — media-lifetime harness saga (§4):** the tracked suite required three test-only corrections after attempts 1–6 hung or failed on harness defects (store-less DB open, wrong carrier database, V1-era UI assertions); attempt 7 PASSED. No semantic assertion was weakened and export remains asserted disabled-as-absent. Full record: `media-lifetime-hang-classification.txt`.
- **Disclosed — studio:check load flakiness (§4):** the first two full attempts failed under sustained host load (392/394, then 382/394 — render-job poll budgets ~10 s); isolated re-runs passed (17/17, then 65/65) and the settled full re-run passed 394/394, exit 0. Classified as load-induced timeouts, not product failures; all logs preserved.

## 10. Stop state

Local commits only; nothing pushed, merged or deployed; no production service, real user session, unrelated worktree, PolyStrata/model configuration, T3 Code setting, swap, kernel setting or memory limit touched; independent reacceptance not begun by this task; Task 6A.3-B not begun.