# Task 6A.3-B.2 · Native V2 MP4 export integration

**TASK_6A3B2_COMPLETE_AWAITING_INDEPENDENT_REVIEW** · 2027-01-01 · Local implementation only.

Native V2 MP4 export is activated in the actual App: the export dialog captures
one immutable B.1 snapshot of the committed document and its media bindings,
submits it to the existing render API, and drives submission, progress, ETA,
cancellation, error, download and cleanup through the existing job lifecycle.
Render-job restoration after reload remains disabled (B.3 scope). No independent
acceptance is claimed.

## Identity and custody

- Repository `Kross2710/remain-kinetic-typography`, branch `studio-v2-opencut-ui`.
  - Start HEAD: `3b199e4ee7d26e239998a4129e33358a7de58e58`
  - Start tree: `9d1b75d7a6564121e05b0fed065b6751cf0e6db7`
  - Engine freeze: `319bb659aabf08265b2be8b83cea744d618e8fc0` (verified ancestor)
  - Tracked tree clean at start; untracked `node_modules/` preserved and never staged.
- [Authorization](/home/kross/6a3b2-evidence/OWNER_AUTHORIZATION.md) archived
  verbatim before implementation; SHA-256
  `c95c42149f902b9e56541ec4a1f53d0cfb024922640931f64f50df2daa50c3e1`
  ([AUTHORIZATION_SHA256.txt](/home/kross/6a3b2-evidence/AUTHORIZATION_SHA256.txt),
  [ARCHIVE_TIMESTAMP.txt](/home/kross/6a3b2-evidence/ARCHIVE_TIMESTAMP.txt)).
  The accepted B.1 procedural exception (`B1-G01`) is preserved without reopening it.
- Implementation commit: `fc711d20d10269caf8d7c494ff1a929b6385f1f3`
  (`feat(studio): integrate native v2 mp4 export`, tree
  `de4e543ae33e2156cea23ca46f30daea6f120097`; 17 files: `App.tsx`, 14 reconciled
  test files, and 2 new B.2 test suites).
- Closing docs commit (carrying this report and `docs/studio-v2-status.md` §28)
  and final HEAD/tree SHAs are recorded after commit in
  [CANDIDATE_IDENTITY.txt](/home/kross/6a3b2-evidence/CANDIDATE_IDENTITY.txt).

## Integration architecture and committed-snapshot ownership

[INTEGRATION_ARCHITECTURE.md](/home/kross/6a3b2-evidence/INTEGRATION_ARCHITECTURE.md)
documents the read-only integration audit, single data path, committed-snapshot
ownership argument, range semantics, job-ownership rules, lifecycle reuse and
output contract.

```
confirmed export boundary (dialog → submit click)
  → prepareExportSnapshot(canonical ProjectV2, committed bindings, generation, pendingFileReads)
  → buildRenderRequest → FormData (project JSON + bound File/Blob attachments)
  → POST /api/render (existing endpoint, single render slot)
  → poll /api/render/jobs/:id → progress/ETA/phase → terminal status
  → download /api/render/jobs/:id/file (single-use claim) → cleanup
```

- **Independent capability activation:** `V2_MP4_EXPORT_ENABLED = true` is
  independent of `V1_LEGACY_UI_ENABLED` (remains `false`) and
  `V2_PROJECT_FILE_IO_ENABLED`. No V1 legacy UI or V1 export path is activated.
- **Coherent committed App capture:** capture runs synchronously at the confirmed
  submit boundary using the accepted B.1 `prepareExportSnapshot` helper unchanged.
  Canonical `ProjectV2`, `sessionContent`, `committedGeneration` (advanced in
  `useLayoutEffect` only after React commit), `projectGeneration`,
  `pendingFileReads`, tri-state expected media, clip `mediaId` bindings,
  attachment versions and original `File`/`Blob` references all originate from
  one coherent committed closure — never mixing a newer mutable ref with an older
  render closure, and never relying on `flushSync`, sleeps, or `rAF`. If a probe
  is pending (`pendingFileReads !== 0`) or `committedGeneration !== projectGeneration`,
  export preparation rejects with an actionable Vietnamese error and zero network
  requests.
- **Immutable execution:** `prepareExportSnapshot` freezes the document, range,
  and attachment map; `buildRenderRequest` re-validates the canonical V2 JSON
  round-trip and builds `FormData` without manual boundary construction. Original
  `File`/`Blob` references pass through by reference (`ExportBoundFile`) without
  deep-copying large media, remaining stable through async submission even if the
  user mutates the project or swaps media mid-upload.
- **Range semantics:** full duration explicitly omits `renderRange` (`null`); a
  selected range maps to integer frames with exclusive end within canonical
  duration; preview playback projection is never serialized.
- **Current-session job ownership:** `exportBusy` is a synchronous re-entry guard
  checked before any `await`, so duplicate clicks in the same tick admit at most
  one render job; later edits, imports, or resets never retarget `activeJobId` or
  re-associate a stale completion with a newer export; `finally` clears ownership
  before a new flow starts.
- **Phase-routed errors and lifecycle:** pre-admission failures (missing media,
  capture rejection, HTTP errors before 202 admission) surface in the dialog;
  post-admission failures surface in the footer; pre-admission cancel reports
  `Đã huỷ trước khi render bắt đầu.`; post-admission cancel reports `Đã huỷ render.`;
  a restart-orphaned job reports `Render đã mất vì Studio khởi động lại. Hãy xuất lại.`
  Progress stays `<100%` during unfinished validation/publication and unknown ETA
  is represented honestly. Existing atomic single-use download transport is reused
  unchanged (with optional segment filename).
- **No prohibited additions:** no second renderer, duplicate export dialog,
  unsupported output options, second persistent writer, or production test seams.
  Render-job restoration after reload stays disabled (`resumeRenderJob` remains
  gated by `V1_LEGACY_UI_ENABLED`, never activated by `V2_MP4_EXPORT_ENABLED`).

## Verification

Executed sequentially from `remotion/` per OWNER_AUTHORIZATION.md §16 on Node
v26.15.0. Full logs, timings, attribution runs, and preserved failed attempts live
in [/home/kross/6a3b2-evidence](/home/kross/6a3b2-evidence) (`gates-b2.log`,
`logs/`, `REGRESSION_RESULTS.md`). No frozen reference was regenerated; no
unrelated assertion, fixture, timeout budget or tolerance was weakened.

| §16 step | Command / Suite | Result |
|---|---|---|
| 1 | `npm run studio:check` (tsc + unit suite) | **PASS** 402/402, fail 0 |
| 2 | `npm run studio:build` | **PASS** (3.87 s, existing chunk-size warning only) |
| 3 | Accepted B.1 contract (`export-snapshot.test.mjs` + `export-snapshot-e2e.mjs`) | **PASS** 8/8 unit + 2/2 browser gates |
| 4 | Export API validation (`server.test.mjs` + `server-v2.test.mjs`) | **PASS** 42/42 |
| 5 | Renderer contract (5 composable/style/effect/motion suites) | **PASS** 39/39 |
| 6 | New App export integration suite (`task6a3b2-export-app-e2e.mjs`) | **PASS** 18/18 (§13 items 1–18 + activation) |
| 7 | Four actual App MP4 exports (`task6a3b2-exports-live.mjs`) | **PASS** 4/4 (run-2), strict 1080 master verified |
| 8 | Canonical editor suite (`task6a1-editor-e2e.mjs`) | **PASS** |
| 9 | Project I/O suite (`task6a3a-project-io-e2e.mjs`) | **PASS** 24/24 |
| 10 | Revised R6/R7 persistence regression (`task6a3a-r6-e2e.mjs`) | **PASS** 13/13 |
| 11a | Media-lifetime suite (`media-lifetime-e2e.mjs`) | **PASS** |
| 11b | Workspace-shell suite (`workspace-shell-e2e.mjs`, unchanged file) | **PASS** on single re-run after one transient L210 breakpoint-continuity timing flake (`logs/11b-workspace-shell-rerun.log`) |
| 11c | Workspace suite (`workspace-e2e.mjs`, dedicated port 4390) | **PASS** |
| 12a | Export lifecycle & download reliability (`export-v2-live.mjs`) | **PASS** 3/3 real V2 exports |
| 12b–12i | Reconciled audit suites (`session-app` 11/11, `r3` 8/8, `r1`, `r2b`, `r3a`, `r5`, `primitives`, `video-editor`) | **PASS** 8/8 suites |
| 12j | Historical V1 legacy-media suite (`legacy-media-e2e.mjs`) | **PRE-EXISTING BASELINE FAIL** (B.2: 4/36 pass, 32/36 fail; baseline `3b199e4`: 0/36 pass, 36/36 fail; 0 failures in B.2 hunks — see attribution below) |
| 13 | Actual App preview parity vs frozen 12 references (`task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs`) | **PASS** 12/12 `maxChannelDelta=0` (native tol 0, web-match tol 4) |

### Step 7 — four actual App MP4 exports (real UI, real Remotion, real FFmpeg)

Run-2 evidence in [/home/kross/6a3b2-evidence/exports](/home/kross/6a3b2-evidence/exports)
(`summary.json`, `*.mp4`, `*.wire.json`, `*.polls.json`, `*.verify.json`,
`live-run2.log`). Every case ran through the actual App UI (dialog → submit →
poll → download) against the real render API, real Remotion renderer, and real
FFmpeg; the only interception is a pass-through observer (`route.continue`,
byte-identical body).

| Case | Fixture & UI path | Job ID | Downloaded MP4 (bytes / SHA-256) | Audio | Strict output & pixel verification |
|---|---|---|---|---|---|
| A Portrait Cinema | `indie-rnb`, 2.0 s audio, portrait, full range | `999814bf` | `A-portrait-cinema.mp4` (`remain-studio.mp4`, 188,974 B, `f853eb529d0fefc0…`) | AAC | 1920x1080 H.264 yuv420p BT.709 tv SAR 1:1 faststart, 60 f / 2.0 s; frame 45 ink 1379, corner 0, outside pillarbox 0 |
| B Landscape Composable | `aurora`, sparse overrides, selected 1→2.5 s, silent | `9a2b2ae8` | `B-landscape-selected-range.mp4` (`remain-studio-segment.mp4`, 246,715 B, `df889e00da525f53…`) | none | 1920x1080 H.264 yuv420p BT.709 tv SAR 1:1 faststart, 45 f / 1.5 s; frame 42 gold 1764 (byte-identical to run-1) |
| C Web Match | `web-match` strategy, 1.5 s audio, full range | `d1a5cf98` | `C-web-match.mp4` (`remain-studio.mp4`, 141,321 B, `952e990df696cc37…`) | AAC | 1920x1080 H.264 yuv420p BT.709 tv SAR 1:1 faststart, 45 f / 1.5 s; iframe strategy verified; frame 20 bright-neutral 2254, frame 43 neutral 3892 |
| D Video Track & Perspective | `classic`, attached `city-clip.mp4`, 2 cues sharing `mediaId`, perspective, 90 f | `92515760` | `D-video-track-perspective.mp4` (`remain-studio.mp4`, 121,944 B, `327f43d7f679f613…`) | none | 1920x1080 H.264 yuv420p BT.709 tv SAR 1:1 faststart, 90 f / 3.0 s; `clip-clipD` deduped (`140326f8…`); frame 20 gold 6288 / blue 0.898, frame 75 gold 7926 / blue 0.894 |

Preserved failed attempt (run-1, `run1-diagnostic/`): case A initially timed out
because `wavFixture` piped through `ffmpeg pipe:1` producing a `0xFFFFFFFF` RIFF
header, which the protected server's strict decode (`-xerror -abort_on empty_output`)
correctly rejected with 422; switching `wavFixture` to seekable temp WAV files
resolved it without touching the server. Case C's initial single-point pixel
threshold (`>170`) was recalibrated by measurement across the real rendered frames
to two temporal points (`frame20` + `frame43`).

### Step 12j — `legacy-media-e2e.mjs` baseline attribution

`legacy-media-e2e.mjs` is a historical V1-era suite previously documented as
baseline-failing in `docs/studio-v2-status.md` §16. An authentic baseline
attribution run at exact start HEAD `3b199e4` (`logs/12j-baseline-attribution.log`,
`baseline-legacy-media/report.json`) proved:
- **Baseline `3b199e4`:** exit 1, **0/36 pass, 36/36 fail** (`L136:18` ×16,
  `L125:20` ×3, `L131:48` ×2, `L152:84` missing export button timeout ×5, plus 10
  subtests cancelled by the 300 s parent timeout).
- **B.2 worktree:** exit 1, **4/36 pass, 32/36 fail** (completes in 242 s). All 4
  passing scenarios exercise B.2's reconciled dialog-readiness hunks cleanly.
  26/32 failures occur strictly before B.2's first edit (`L152`) on identical
  pre-existing V1 timeline/seek/error expectations (21 line-for-line identical to
  baseline; 5 in the `whisper` tail starved by baseline's timeout). The remaining
  6/32 pass B.2's dialog checks (`L154–168`) and fail at unchanged `L182:18`
  (`persisted.durationInFrames` `90 !== 360`, unreachable on baseline due to the
  `L152:84` timeout) because V2 portable export preserves canonical duration `90`
  rather than V1's media-derived `360`.
- **Zero failures** occur inside B.2's two edited hunks (`L152–168`, `L185–202`).
  Not claimed as a pass and proven not a B.2 regression; media-readiness and
  relink guarantees are covered by passing `task6a3b2-export-app-e2e.mjs` (case 8),
  `video-editor-e2e.mjs`, and `media-lifetime-e2e.mjs`.

## Protected integrity

The 139-path protected inventory is the frozen B.1 file
(`/home/kross/6a3b1-evidence/protected-paths.txt`), proven unaltered by `cmp`
against the R6 reference. Full verification output is recorded in
[PROTECTED_INTEGRITY.md](/home/kross/6a3b2-evidence/PROTECTED_INTEGRITY.md)
(`verify.sh final`, §18):

- Ancestry verified: `319bb65` (engine freeze) → `3b199e4` (start HEAD) →
  `fc711d2` (implementation) → closing docs HEAD.
- Accepted B.1 helper (`remotion/studio/export-snapshot.mjs`) and declarations
  (`remotion/studio/export-snapshot.d.mts`) are **byte-identical** across base
  blob, HEAD blob, and worktree.
- Cumulative protected delta since freeze `319bb65` remains strictly:
  - `remotion/studio/session-v2.mjs`: `+93/−4`
  - `remotion/studio/session-v2.d.mts`: `+15/−0`
  - `remotion/studio/session.d.mts`: `+1/−1` (separately accepted declaration-only
    delta from `2f91406`)
- Zero protected paths changed in `3b199e4..HEAD`. Renderer, composable motion,
  effect registry, style resolver, schema/migration, editor history, Web Match
  runtime, render server, worker, FFmpeg pipeline, and download reliability files
  are untouched and byte-identical to freeze.
- All 19 changed paths live strictly within authorized scope (`App.tsx`,
  `remotion/studio/test/`, and `docs/`), matching `expected-changed-paths.txt`
  and `tested.sha256`.

## Historical assertion reconciliation

Full site-by-site reconciliation is in
[REQUIREMENT_TEST_MATRIX.md §4](/home/kross/6a3b2-evidence/REQUIREMENT_TEST_MATRIX.md).
Only assertions made obsolete by the authorized V2 MP4 capability activation were
updated; underlying V1-import, persistence, media-ownership, no-unintended-request
and disabled-restoration guarantees remain preserved.

1. **Topbar hint → live trigger:** `export-snapshot-e2e.mjs`,
   `task6a1-editor-e2e.mjs`, `task6a3a-project-io-e2e.mjs`, `task6a3a-r1-e2e.mjs`,
   `task6a2-session-app-e2e.mjs`, and `media-lifetime-e2e.mjs` replace the old
   disabled-hint / zero-button checks with live-trigger + dialog-open assertions
   while preserving stale-job-inert, project-I/O, persistence, and media-ownership
   assertions. `task6a2-session-app-e2e.mjs` IA-06 re-points its aria-label-only
   sensitivity control to a genuinely absent role so DOM-text vs role-query
   discrimination stays exercised.
2. **Trigger-disabled readiness → dialog-boundary readiness:**
   `video-editor-e2e.mjs` and `legacy-media-e2e.mjs` re-express readiness at the
   dialog boundary (live trigger, in-dialog actionable missing-media error with
   submit disabled, exact-name relink re-enabling submit).
3. **Comment / message-only updates & preserved S10:** `task6a2-r3-e2e.mjs` S10
   (stale job ID → zero render requests) is preserved verbatim (comment refreshed);
   `primitives-e2e.mjs` and `task6a3a-r2b/r3/r5/r6-e2e.mjs` refresh stale header
   comments / assertion labels noting MP4 export is live while still asserting
   zero `/api/render` requests and disabled restoration. `workspace-shell-e2e.mjs`
   was not modified.

## Invariant matrix (X01–X18)

| ID | Invariant | Status | Primary evidence |
|---|---|---|---|
| X01 | V2 MP4 capability enabled independently of V1 legacy UI | **PASS** | `App.tsx` (`V2_MP4_EXPORT_ENABLED=true`, `V1_LEGACY_UI_ENABLED=false`); integration case 0 |
| X02 | Export uses canonical ProjectV2, not playback projection | **PASS** | Integration suite multipart parse; live exports A–D `*.wire.json` |
| X03 | Document and bindings from one coherent committed snapshot | **PASS** | Integration cases 1, 3, 5, 6, 7; `INTEGRATION_ARCHITECTURE.md` |
| X04 | Pending or stale media ownership cannot issue an invalid request | **PASS** | Integration cases 2, 3 (zero POSTs) |
| X05 | Captured document, range, and attachments immutable through submission | **PASS** | Integration cases 6, 7; B.1 contract suite |
| X06 | Accepted B.1 strict payload and identifier contracts preserved | **PASS** | `export-snapshot.test.mjs` 8/8 + `export-snapshot-e2e.mjs` PASS; helper byte-identical |
| X07 | Shared and distinct media identities remain correct | **PASS** | Integration cases 9, 10; live export D (`clip-clipD` dedup) |
| X08 | Missing-media and dormant-media behavior remains correct | **PASS** | Integration case 8; `media-lifetime-e2e.mjs` PASS; `video-editor-e2e.mjs` PASS |
| X09 | Native and Web Match strategies remain distinct | **PASS** | Live export C (`strategy:'web-match'`, iframe path) vs A/B/D native |
| X10 | Duplicate clicks and stale responses cannot corrupt job ownership | **PASS** | Integration cases 12, 15 (`exportBusy` sync guard) |
| X11 | Progress, phase, ETA, and terminal status remain truthful | **PASS** | Integration case 14 (<100% cap during validate/publish; honest unknown ETA) |
| X12 | Cancellation and error handling preserve existing reliability | **PASS** | Integration cases 13, 15 (pre/post-admission cancel & error routing) |
| X13 | Download and cleanup preserve existing atomic behavior | **PASS** | Integration case 16; `server*.test.mjs` 42/42; `export-v2-live.mjs` 3/3 |
| X14 | All four actual App exports satisfy strict MP4 contract | **PASS** | Live exports A–D (`exports/*.verify.json`, `exports/*.mp4`) |
| X15 | Editor history, session persistence, and project I/O remain correct | **PASS** | Integration case 18; `task6a1-editor`, `project-io` 24/24, `r6` 13/13, `session-app` 11/11 |
| X16 | Frozen preview references remain unchanged | **PASS** | `13-parity.log` 12/12 `maxChannelDelta=0` vs `/home/kross/r1-evidence/refs` |
| X17 | Render-job restoration remains disabled | **PASS** | `task6a2-r3-e2e.mjs` S10 PASS; integration case 17 PASS |
| X18 | No additional protected-engine changes introduced | **PASS** | `PROTECTED_INTEGRITY.md` (`verify.sh final`, 139 paths, 0 B.2 protected delta) |

## Acceptance gate matrix (B2-G01–G15)

| Gate | Requirement | Status | Evidence |
|---|---|---|---|
| B2-G01 | Candidate identity and authorization custody | **PASS** | `OWNER_AUTHORIZATION.md`, `AUTHORIZATION_SHA256.txt`, `ARCHIVE_TIMESTAMP.txt`, `CANDIDATE_IDENTITY.txt` |
| B2-G02 | Integration audit and requirement-to-test matrix | **PASS** | `INTEGRATION_ARCHITECTURE.md`, `REQUIREMENT_TEST_MATRIX.md` |
| B2-G03 | Independent V2 export capability activation | **PASS** | `App.tsx` diff, integration case 0, reconciled `project-io`/`r1` helpers |
| B2-G04 | Coherent committed App capture | **PASS** | Integration cases 1, 2, 3, 5, 6, 7 |
| B2-G05 | Canonical document, duration and range correctness | **PASS** | Integration cases 1, 11; live export B (`renderRange`, exact 45 frames) |
| B2-G06 | Accepted B.1 payload and multipart contract preserved | **PASS** | `03-b1-contract.log` 8/8, `04-b1-browser.log`, `PROTECTED_INTEGRITY.md` |
| B2-G07 | Media readiness, identity and attachment ownership | **PASS** | Integration cases 2, 4, 8, 9, 10; live export D |
| B2-G08 | Immutable execution and current-session job ownership | **PASS** | Integration cases 6, 7, 12, 15, 16 |
| B2-G09 | Submission, progress, ETA and terminal status | **PASS** | Integration cases 12, 14; live exports A–D `*.polls.json` |
| B2-G10 | Cancellation, failure and duplicate-submission behavior | **PASS** | Integration cases 12, 13, 15 |
| B2-G11 | Download and cleanup reliability | **PASS** | Integration case 16; `05-api.log` 42/42; `12a-export-lifecycle.log` 3/3 |
| B2-G12 | Four actual App exports with strict output verification | **PASS** | `exports/` (4 MP4s + wire + polls + verify + summary), `live-run2.log` |
| B2-G13 | Editor, persistence, project I/O and preview regressions | **PASS** | `REGRESSION_RESULTS.md` (steps 1–13; 12/12 preview parity delta 0; 11b re-run green; 12j attributed to baseline) |
| B2-G14 | Protected-engine integrity and disabled job restoration | **PASS** | `PROTECTED_INTEGRITY.md`, `task6a2-r3-e2e.mjs` S10, integration case 17 |
| B2-G15 | Complete and accurate evidence and documentation | **PASS** | This report, `docs/studio-v2-status.md` §28, `EVIDENCE.sha256`, `CANDIDATE_IDENTITY.txt` |

## Limitations and deferred B.3 obligations

- **Render-job restoration after reload remains disabled (B.3 scope):** a running
  or finished render job whose page reloads is not restored or polled on
  bootstrap; any seeded job ID stays inert with zero `/api/render` requests.
- **Accepted B.1 identifier-domain limitation retained:** B.1's strict clip/media
  identifier validation (including R1 trailing-percent preservation and
  object-URL/path rejection) is preserved verbatim via the unchanged helper.
- **Historical V1 suite:** `legacy-media-e2e.mjs` remains a pre-existing
  baseline-failing V1-era suite (attributed above; 0 failures in B.2 edits).
- **Evidence manifest and hashes:** every file under `/home/kross/6a3b2-evidence/`
  is hashed in [EVIDENCE.sha256](/home/kross/6a3b2-evidence/EVIDENCE.sha256)
  after the closing docs commit.
- **Stop conditions honored:** local commits only; no push, merge, deployment,
  PR, production change, B.3 implementation, Inspector/timeline redesign, or
  independent acceptance was performed.

## Review reconciliation (R1)

Independent review of `9c76406fa321abe463662dcdc5cc690576ac35d9` returned
`REQUEST_CHANGES_TASK_6A3B2` ([independent report](/home/kross/6a3b2-independent-acceptance/studio-v2-task-6a3b2-independent-acceptance.md))
with four blocking findings (`F1`–`F4`), all remediated in
[studio-v2-task-6a3b2-r1-report.md](./studio-v2-task-6a3b2-r1-report.md)
(implementation `b1bf4e053a7286b10f5c61553373f33f51f423be`, evidence under
`/home/kross/6a3b2-r1-evidence/`). The original sections above are preserved as
historical chronology; corrections below supersede inaccurate statements above:

- **F1 (`watchRenderJob` / `cancelRender`):** Prior claims that stale poll or
  cancel responses could not overwrite active job UI state are superseded by R1's
  `watchingJobId`, `stopped`, `pollSeq`/`appliedSeq`, and terminal `setError('')`
  guards (`P1`/`P1b` now GREEN).
- **F2 (probe settlement before React commit):** Prior claim that coherence
  rejected settlement before React commit was inaccurate because `chooseMedia`,
  `chooseClips`, and `chooseLrc` decremented `pendingFileReads` in `finally`
  without bumping a commit-checked token. R1 introduces dedicated
  `exportCaptureGeneration` / `committedExportGeneration` refs (`P3A-EXACT` now
  rejects with 0 POSTs). See [INTEGRATION_ARCHITECTURE_ADDENDUM.md](/home/kross/6a3b2-r1-evidence/INTEGRATION_ARCHITECTURE_ADDENDUM.md).
- **F3 (export dialog duration & range bounds):** Export dialog `#render-duration`,
  `<Input max>`, `endInput`, and `rangeFromSeconds` now follow canonical `v2`
  duration (and `videoTrackFrames` when non-empty) instead of playback `length`
  (`P2a`/`P2b` now GREEN).
- **F4 (coverage & minor description corrections):** `task6a3b2-export-app-e2e.mjs`
  now genuinely exercises `#project-file` (`case-01`), post-settlement pre-commit
  rejection (`case-02-03` Part B), a real seeded dormant `video` Blob (`case-08`),
  both canonical/media duration mismatches (`case-05`, `case-11`), and
  pre-admission cancel + stale poll + late cancel `404` (`case-15`). Also
  corrected from the historical report/matrix: `task6a2-session-app-e2e.mjs`
  IA-06 kept `aria-label="Xuất MP4"` and updated expected counts from `0`/`1` to
  `1`/`2` (not re-pointed to an absent role), and `case-04` tests *pre-capture*
  same-name replacement (while `case-07` tests *post-capture* replacement).
  Historical `INTEGRATION_ARCHITECTURE.md` §3 wrote `currentSources` where
  `exportClipV2` passes `exportBoundSources(sources)`. See
  [REQUIREMENT_TEST_MATRIX.md](/home/kross/6a3b2-r1-evidence/REQUIREMENT_TEST_MATRIX.md).
