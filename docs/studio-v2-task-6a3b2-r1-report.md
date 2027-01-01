# Task 6A.3-B.2-R1 · Export ownership, pre-commit capture, canonical range & coverage closure

**TASK_6A3B2_R1_COMPLETE_AWAITING_FOCUSED_REACCEPTANCE** · 2027-01-01 · Local implementation only.

Remediates all four blocking findings (`F1`, `F2`, `F3`, `F4`) from the independent
review [`REQUEST_CHANGES_TASK_6A3B2`](/home/kross/6a3b2-independent-acceptance/studio-v2-task-6a3b2-independent-acceptance.md)
within `remotion/studio/App.tsx`, `remotion/studio/test/task6a3b2-export-app-e2e.mjs`,
and documentation only. Zero protected-engine paths and zero bytes of
`export-snapshot.mjs` / `export-snapshot.d.mts` changed. Render-job restoration
after reload remains disabled (B.3 scope). No independent acceptance is claimed.

## Candidate identity

- Repository `Kross2710/remain-kinetic-typography`, branch `studio-v2-opencut-ui`.
  - Engine freeze: `319bb659aabf08265b2be8b83cea744d618e8fc0`
  - B.1 R1 HEAD (B.2 start): `3b199e4ee7d26e239998a4129e33358a7de58e58` (tree `9d1b75d7a6564121e05b0fed065b6751cf0e6db7`)
  - Prior B.2 implementation: `fc711d20d10269caf8d7c494ff1a929b6385f1f3` (tree `de4e543ae33e2156cea23ca46f30daea6f120097`)
  - Prior B.2 HEAD (R1 start): `9c76406fa321abe463662dcdc5cc690576ac35d9` (tree `dd9ea3bfe36d93f76cf2943b1cb50fefaa8f35fd`)
  - R1 implementation commit: `b1bf4e053a7286b10f5c61553373f33f51f423be`
    (`fix(studio): close 6A.3-B.2 export ownership, capture and range findings`,
    tree `7e5a5c037bc22673b5cfad4dd9a3acdc44c12a51`, 2 files: `+293/−75`)
  - Closing R1 docs commit (carrying this report, the additive reconciliation in
    `docs/studio-v2-task-6a3b2-report.md`, and `docs/studio-v2-status.md` §29)
    and final HEAD/tree SHAs are recorded in
    [CANDIDATE_IDENTITY.txt](/home/kross/6a3b2-r1-evidence/CANDIDATE_IDENTITY.txt).
- Historical B.2 evidence at `/home/kross/6a3b2-evidence/` and independent review
  evidence at `/home/kross/6a3b2-independent-acceptance/` remain untouched.
  R1 evidence lives exclusively under `/home/kross/6a3b2-r1-evidence/`.

## Findings remediated (F1–F4)

### F1 — Stale overlapping poll and late cancel response ownership (`X10`, `X11`, `X12`, `B2-G08/G09/G10`)
- **Root cause:** `watchRenderJob` lacked `stopped`/sequence ownership guards and
  `activeJobId.current === id` checks; `cancelRender` unconditionally called
  `setError('Không huỷ được render.')` on late `!response.ok`/network rejection
  after a job had already settled or been replaced.
- **Fix (`remotion/studio/App.tsx`):** Added `watchingJobId` ref tracking the
  actively watched job ID. `watchRenderJob` preserves the 700 ms `setInterval`
  cadence (so a hung poll never starves subsequent polls or cancellation) while
  enforcing `stopped`, monotonic `pollSeq`/`appliedSeq`, and
  `isOwner() = !stopped && activeJobId.current === id && watchingJobId.current === id`
  before applying poll state or settling. `cancelRender` captures
  `const id = watchingJobId.current` and ignores late errors unless
  `watchingJobId.current === id` (returning without aborting an upload if
  `activeJobId.current` is still downloading). Terminal `setNotice(...)` paths in
  `exportClipV2`, `exportClip`, and `resumeRenderJob` clear `setError('')`, and
  `finally` clears `watchingJobId.current = null`.

### F2 — Probe settlement before React commit bypasses coherence guard (`X03`, `X04`, `B2-G04`)
- **Root cause:** `chooseMedia`, `chooseClips`, and `chooseLrc` decremented
  `pendingFileReads.current` inside `finally` immediately upon async settlement,
  *before* React committed queued state updates, without advancing any
  commit-checked generation token (only `invalidateSessionWork` bumped
  `projectGeneration`). Submitting in that microtask window bypassed
  `prepareExportSnapshot` and submitted stale pre-replacement audio bytes.
- **Fix (`remotion/studio/App.tsx`):** Left `projectGeneration` and
  `committedGeneration` untouched for R5/R6 persistence replacement ownership
  (`writeLatest`). Added dedicated `exportCaptureGeneration` and
  `committedExportGeneration` refs (synced in the commit `useLayoutEffect` to the
  exact `renderedExportGeneration` observed by that committed render). Incremented
  `++exportCaptureGeneration.current` synchronously right when state updates are
  queued across all five mutation boundaries (`invalidateSessionWork`,
  `chooseMedia` post-probe, `chooseClips` post-validation, `changeLyrics` after
  `importLyrics` succeeds, and `removeMedia`), and passed these tokens into the
  unchanged B.1 `prepareExportSnapshot` helper.

### F3 — Export dialog duration & range bounds used playback projection `length` (`X02`, `B2-G05`)
- **Root cause:** `#render-duration`, `<Input max>`, default `endInput`, and
  `rangeFromSeconds` used playback `length`, breaking both `media > canonical`
  (default range exceeded canonical duration and failed on submit) and
  `media < canonical` (displayed media length and blocked valid canonical ranges).
- **Fix (`remotion/studio/App.tsx`):** Left playback `length`/`duration`
  completely untouched for the Player, timeline, transport `<output>`, lyric
  clipping, and preview parity. Derived export dialog bounds from canonical
  `v2` (`exportTrackFrames`, `exportLength`, `exportFullFrames`, `exportDuration`),
  matching `export-snapshot.mjs` and `server.mjs`.

### F4 — §13 browser coverage gaps and documentation/matrix misattributions (`B2-G02`, `B2-G15`)
- **Upgraded `remotion/studio/test/task6a3b2-export-app-e2e.mjs`:**
  - `case-01`: now imports canonical `DOC_IMPORTED` (`imported-v2.json`, 1280×720,
    120 f, `aurora`, `renderRange: {15, 75}`) via `#project-file` (`loadProjectV2`)
    and exports immediately, verifying `['gpu','project']`, canonical fields, and
    `remain-studio-segment.mp4`.
  - `case-02-03`: adds Part B firing submit two microtasks after `probeMedia`'s
    `finally` (via test-only `window.__settleRace`), asserting 0 new POSTs and
    `"Dự án hoặc media đã thay đổi. Hãy thử xuất lại."` before React commits,
    then confirming post-commit retry sends replacement `AUDIO_B` bytes.
  - `case-05`: asserts playback transport stays `/ 2.00s` while export dialog
    displays canonical `10.00s`.
  - `case-08`: seeds a **real** dormant `video` Blob (`bg.mp4`, `CLIP_B`) in
    IndexedDB and verifies it is never named in readiness errors, excluded from
    multipart upload, and still present in IndexedDB with exact SHA-256 after export.
  - `case-11`: Part A (`media < canonical`, 85 f / 2.83 s + 2 s audio) verifies
    range `0.5→2.5 s` past playback window succeeds; Part B (`media > canonical`,
    90 f / 3.00 s + 5 s audio) verifies dialog caps at `3.00s`, default `endInput`
    is `'3'`, and submit succeeds with `{0, 90}` and zero alerts.
  - `case-15`: covers (A) pre-admission `"Huỷ tải lên"` cancel, (B) post-admission
    cancel + held stale poll from `job-2` failing to overwrite `job-3` (`20%`),
    and (C) late `404` cancel response failing to clobber `"Đã xuất MP4."`.
- **Documentation reconciliation:** Added
  [INTEGRATION_ARCHITECTURE_ADDENDUM.md](/home/kross/6a3b2-r1-evidence/INTEGRATION_ARCHITECTURE_ADDENDUM.md)
  (correcting §3 `pendingFileReads` decrement timing and `sources` vs
  `currentSources`),
  [REQUIREMENT_TEST_MATRIX.md](/home/kross/6a3b2-r1-evidence/REQUIREMENT_TEST_MATRIX.md)
  (amending §13 items 1, 3, 8, 11, 15, IA-06 description, and `case-04`
  description), the additive reconciliation section in
  `docs/studio-v2-task-6a3b2-report.md`, and `docs/studio-v2-status.md` §29.

## RED → GREEN replay of unmodified reviewer probes

RED logs are the reviewer's preserved outputs against `9c76406` under
`/home/kross/6a3b2-independent-acceptance/`; GREEN logs are re-executions of the
exact same unmodified scripts against `b1bf4e0` under
`/home/kross/6a3b2-r1-evidence/green/`.

| Probe | Prior RED (`9c76406`) | R1 GREEN (`b1bf4e0`) |
|---|---|---|
| `P1-stale-poll-corrupts-job2` | `defectReproduced: true` (`20%` → `95% · 855/900`) | `defectReproduced: false` (`20% · 180/900 · còn ~9 giây` unchanged) |
| `P1b-stale-cancel-error-clobbers-notice` | `defectReproduced: true` (`"Đã xuất MP4."` → `role="alert"` `"Không huỷ được render."`) | `defectReproduced: false` (`"Đã xuất MP4."`, `role="status"` unchanged) |
| `P2a-longer-audio-selected-range-rejected` | `defectReproduced: true` (`5.00s`, `end=5`, submit crashed, `postsSent: 0`) | `defectReproduced: false` (`3.00s`, `end=3`, `alertAfterSubmit: []`, `postsSent: 1`) |
| `P2b-shorter-audio-blocks-valid-canonical-range` | `defectReproduced: true` (`2.00s`, `submitEnabled: false`) | `defectReproduced: false` (`10.00s`, `submitEnabled: true`) |
| `P3A` (`probe-p3.mjs`) | pre-commit bypass | `postsSent: 0`, `alerts: ["Hãy chờ đọc xong tệp trước khi xuất."]` |
| `P3A-EXACT` (`probe-p3-exact.mjs`) | `postsSent: 1`, `sentMatchesStaleAudioA: true`, `alerts: []` | `postsSent: 0`, `sentMatchesStaleAudioA: false`, `alerts: ["Dự án hoặc media đã thay đổi. Hãy thử xuất lại."]` |
| `P3B` (`loadProjectV2` control) | `postsSent: 0`, coherence alert | `postsSent: 0`, `alerts: ["Dự án hoặc media đã thay đổi. Hãy thử xuất lại."]` |
| `P4`, `P5`, `P6` | `ok: true` | `ok: true`, `pageErrors: []` |

## Sequential regression verification

Executed sequentially from `remotion/` (Node `v26.15.0`); full logs in
[/home/kross/6a3b2-r1-evidence/gates-r1.log](/home/kross/6a3b2-r1-evidence/gates-r1.log)
and `logs/`. All 15 gates exited `0` on the first run:

| # | Gate | Result |
|---|---|---|
| 1 | `npm run studio:check` | **PASS** 402/402, fail 0 (`tsc` clean) |
| 2 | `npm run studio:build` | **PASS** (3.77 s, existing chunk warning only) |
| 3 | `node --test studio/test/export-snapshot.test.mjs` | **PASS** 8/8 |
| 4 | `node studio/test/export-snapshot-e2e.mjs` | **PASS** 2/2 browser gates |
| 5 | `node studio/test/task6a3b2-export-app-e2e.mjs` | **PASS** 18/18 (upgraded `case-01`, `02-03`, `05`, `08`, `11`, `15`) |
| 6 | `node studio/test/task6a3b2-exports-live.mjs /home/kross/6a3b2-r1-evidence/exports` | **PASS** 4/4 (A–D MP4 SHA-256 byte-identical to prior B.2 run-2) |
| 7 | `node studio/test/task6a1-editor-e2e.mjs` | **PASS** |
| 8 | `node studio/test/task6a3a-project-io-e2e.mjs` | **PASS** 24/24 |
| 9 | `node studio/test/task6a3a-r6-e2e.mjs` | **PASS** 13/13 |
| 10 | `node studio/test/task6a2-r3-e2e.mjs` | **PASS** 8/8 (incl. `S10-stale-job`) |
| 11 | `node studio/test/task6a2-session-app-e2e.mjs` | **PASS** 11/11 |
| 12 | `node studio/test/media-lifetime-e2e.mjs` | **PASS** |
| 13 | `node studio/test/workspace-shell-e2e.mjs` | **PASS** (first run) |
| 14 | `node studio/test/video-editor-e2e.mjs` | **PASS** |
| 15 | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs .../parity` | **PASS** 12/12 `maxChannelDelta=0` (native tol 0, web-match tol 4) |

Note: `legacy-media-e2e.mjs` was not re-run in R1 (unchanged pre-existing V1
baseline failure previously attributed in B.2; confirmed by independent review).

## Protected-engine integrity

Verified by [verify-r1.sh](/home/kross/6a3b2-r1-evidence/verify-r1.sh) into
[PROTECTED_INTEGRITY.md](/home/kross/6a3b2-r1-evidence/PROTECTED_INTEGRITY.md):
- Zero drift across all 139 literal protected paths in both `3b199e4..HEAD` and
  `9c76406..HEAD`.
- Cumulative delta since freeze `319bb65` remains strictly `session-v2.mjs`
  `+93/−4`, `session-v2.d.mts` `+15/−0`, `session.d.mts` `+1/−1`.
- `export-snapshot.mjs` and `export-snapshot.d.mts` remain byte-identical to
  `3b199e4`.
- `9c76406..HEAD` changes strictly the 5 authorized R1 files (`App.tsx`,
  `task6a3b2-export-app-e2e.mjs`, and 3 docs); `3b199e4..HEAD` totals strictly
  20 paths.
- `/home/kross/6a3b2-evidence/` passes `sha256sum -c EVIDENCE.sha256` unaltered.

## Updated Invariant & Gate Status

- **X01–X18:** All **PASS** (prior failures `X02`→F3, `X03`/`X04`→F2, `X10`/`X11`/`X12`→F1, and `X08` test gap→F4 remediated and re-verified).
- **B2-G01–G15:** All **PASS** (prior failures `B2-G02`/`B2-G15`→F4, `B2-G04`→F2, `B2-G05`→F3, `B2-G08`/`G09`/`G10`→F1 remediated and reconciled).
- **Deferred / stop conditions honored:** Render-job restoration after reload
  remains disabled (B.3 scope); local commits only; no push, merge, deployment,
  PR, production change, or independent acceptance claimed.
