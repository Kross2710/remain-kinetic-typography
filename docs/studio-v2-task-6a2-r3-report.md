# Task 6A.2-R3 — Media Identity, Metadata Semantics and Render-Job Gating

Remediation of the three remaining 6A.2 storage-acceptance findings: **S08** (Library relink passes clip identity where source media identity is required), **S09** (attachment metadata normalized from tri-state into explicit removal above the engine) and **S10** (render-job restoration runs ungated while MP4 export is disabled). R1 and R2 were **not** re-audited; their local commits remain in place. MP4 export, project-file import/export and every deferred suite stay exactly as authorized: unavailable until Task 6A.3.

## 1. Start and final SHAs

- **Start SHA** `c5fc17f0add77f66e3ba85f506013224d7c842d7` (branch `studio-v2-opencut-ui`, clean tree).
- **Implementation commit** `2f91406f17202ee4356de9e6d95c8e86616ceb4f` — `fix(studio): preserve media identity and gate unavailable render jobs` (4 files, +447/−9).
- **Final HEAD** is the follow-up docs commit carrying this report and the §16 status section. Nothing pushed, merged or deployed.

## 2. Root cause and remediation per finding

### S08 — Library relink identity

- **Root cause.** `LibraryDock.tsx:165` invoked `onChooseClips([file], clip.id)`, but `chooseClips` (`App.tsx:552-589`) treats the second argument as **source (media) identity**: it keys the stored blob under `const id = relinkId ?? createClipId()` and bails silently via `if (relinkId && !next.some(clip => clip.mediaId === relinkId)) return;`. The App's clips projection emitted no `mediaId` field and `LibraryClipRow` had none, so the Library row could only offer the clip id — relinking keyed the source under the wrong identity (a silent no-op for split clips, an identity corruption when ids coincided). Filename equality was implicitly doing the identity work.
- **Remediation.** Plumb the actual source identity: the App projection emits `mediaId: clip.mediaId` (`App.tsx:1475`), `LibraryClipRow` gains `mediaId: string` (`LibraryDock.tsx:25`), and the relink input passes `clip.mediaId` (`LibraryDock.tsx:165`) — the same path the timeline already uses (`VideoLane.tsx:173`). `chooseClips` is untouched; the existing source-ownership model is reused; no second media registry was created. Clip identities, trim, timing and ordering are unchanged, and unrelated media are untouched (asserted by hash below).

### S09 — Attachment metadata tri-state

- **Root cause.** The engine already preserves the tri-state (`serializeProjectV2`, `projectMediaName`/`mediaTriState`, `buildSessionRecordV2`), but the application layer above it normalized it: `session.d.mts:10` declared `MediaSnapshot` with **required** keys (so `undefined` was unrepresentable), `persistedMedia` (`App.tsx:822`) coerced an absent attachment to `null` via `videoMode ? null : …`, and `applySession` (`App.tsx:~995`) applied `?? null` to the loaded metadata. Restoring a session with omitted attachment metadata therefore rewrote it as an explicit removal on the first autosave, and video-mode autosaves dropped the persisted legacy video filename.
- **Remediation.** Stop normalizing above the engine: `MediaSnapshot = {audio?: string | null; video?: string | null}` (`session.d.mts:10`, type-only — the file is not on the protected list; `session-v2.d.mts` is, and is untouched), `persistedMedia` keeps absence absent (`App.tsx:822`), and `applySession` passes the loaded values through unchanged (`App.tsx:~995`). The portable ProjectV2 schema and accepted session-storage semantics are unchanged; `supersededLegacyMedia` is not independently modified (it stays owned by the session transaction). The identical `?? null` in the dead V1 file-load path (`App.tsx:868`, unreachable in V2 bootstrap) was deliberately left byte-identical — out of R3 scope.

### S10 — Render-job restoration gating

- **Root cause.** `runBootstrap` restored a persisted render job ungated (`App.tsx:1274-1275`: `const jobId = readJobIdV2(); if (jobId && !isCancelled()) void resumeRenderJob(jobId);`). `resumeRenderJob` POSTs to the render API. MP4 export is disabled (`V1_LEGACY_UI_ENABLED = false`, `exportClip` gated), yet a stale job id left in `sessionStorage` by a previous session triggered real render-API traffic on boot and across reload.
- **Remediation.** Gate the single restoration call with the same existing capability flag `exportClip` uses: `if (V1_LEGACY_UI_ENABLED && jobId && !isCancelled()) void resumeRenderJob(jobId);` (`App.tsx:1274-1278`). The job id is preserved in `sessionStorage` for 6A.3 to pick up; no new mechanism was introduced.

## 3. RED → GREEN evidence

The new suite `studio/test/task6a2-r3-e2e.mjs` (8 cases: 6 defect + 2 controls) ran against the **untouched baseline `c5fc17f`** with no production diff: **2/8 passed — exactly the two controls — and 6/8 failed with the intended assertions** (`/home/kross/r3-evidence/red-baseline-c5fc17f.log`):

| Case | RED failure |
| --- | --- |
| S08-library-relink-identity | `locator.waitFor` timeout — relink was a silent no-op |
| S09-restore-autosave-omitted | omitted attachment metadata was normalized into an explicit value |
| S09-video-mode-string | video-mode autosave dropped the persisted legacy video filename |
| S09-migration-omitted | migration or its first autosave normalized omitted media metadata |
| S10-stale-job | stale job id triggered render API traffic |
| S10-reload | a persisted job id triggered render API traffic across reload |

After the eight remediation edits: **8/8 passed** (`/home/kross/r3-evidence/green-r3.log`). The two controls (S09-explicit-removal, S09-manual-relink) passed on baseline and are retained as controls, not claimed as reproduced defects. Three harness bugs in the first RED attempt were fixed **in the suite only** (first attempt preserved as `red-baseline-c5fc17f-attempt1.log`): an in-page `assert` reference, the V1 session store's out-of-line key, and a wrong supersede premise — the engine's metadata-only branch legitimately supersedes attachments lacking unchanged-version provenance, so a genuine same-name relink and a null removal marker both appear in `supersededLegacyMedia` (engine behavior, not a defect). Tests use the ordinary Studio App, an ephemeral loopback listener, isolated Chromium contexts, generated synthetic media and persisted-IndexedDB assertions — never existing user projects or media.

## 4. IndexedDB and media-hash evidence (GREEN)

All assertions read **persisted IndexedDB records** (not UI state), with SHA-256 blob hashes from the fixture dump (`green-r3.log`):

- **S08:** relink stores the new bytes under the same source key — `clip:shared` hash `5bf6854368f7…` (version `legacy:same.mp4`) → `181874034a45…` (version `7b028574d803…`), while `clip:other` stays `3daf40cc588e…` before **and** after (unrelated media untouched). The record JSON hash is identical (`c100209261…`) across relink, undo/redo and reload, and `videoTrack` deep-equals the seed track — clip identity, trim, timing and ordering unchanged. The V1 store stays absent throughout.
- **S09-restore-autosave-omitted:** `json(saved).media === undefined` — omission stays omission (never `null`); `blobKeys` empty — no media republished; `supersededLegacyMedia` empty.
- **S09-video-mode-string:** `media.video === 'bg.mp4'` survives autosave; `video` not superseded; no blobs republished.
- **S09-migration-omitted:** the V1 record JSON `dfd105eaec32…` is byte-identical before and after migration; the V2 `legacy-v1-backup` archive equals it; post-migration autosave keeps `media === undefined` and publishes no blobs.
- **Controls:** explicit removal persists `media.audio === null` with F5b provenance `["audio","video"]` and no leftover blob; manual relink stores the new bytes (`audio` hash `cba7c1c0d2f0…`, name `new.wav`, version `e0c17378…`) and preserves supersede provenance.

## 5. Render-job network-isolation evidence (S10)

Both S10 cases seed the stale job id `stale-r3-job` into `sessionStorage`, boot the real App (the reload case also `page.reload()`), and observe all network traffic from the page: **zero requests to the render API**, zero `.render-progress` elements, no "Render đã mất" notice, and no downloads; the job id remains preserved in `sessionStorage`. Both pass on the final tree and failed on the baseline with "stale job id triggered render API traffic".

## 6. Changed-file inventory

| File | Change |
| --- | --- |
| `remotion/studio/App.tsx` | `persistedMedia` tri-state (`:822`); `applySession` pass-through (`:~995`); render-job restore gated (`:1274-1278`); clips projection emits `mediaId` (`:1475`) |
| `remotion/studio/components/LibraryDock.tsx` | `LibraryClipRow.mediaId` (`:25`); optional `expectedAudio/expectedVideo` props (`:34-35`); relink passes `clip.mediaId` (`:165`) |
| `remotion/studio/session.d.mts` | `MediaSnapshot` optional keys (`:10`) — type-only alignment with the engine's existing tri-state |
| `remotion/studio/test/task6a2-r3-e2e.mjs` | new R3 suite, 8 real-App Chromium cases |
| `docs/studio-v2-task-6a2-r3-report.md`, `docs/studio-v2-status.md` | this report and §16 (docs commit) |

No protected engine file changed. No deferred suite, assertion, selector or tolerance was edited. Generated evidence lives outside the worktree (`/home/kross/r3-evidence/`) and is not committed.

## 7. Actual test commands and results (run from `remotion/`)

| Command | Result |
| --- | --- |
| `node studio/test/task6a2-r3-e2e.mjs` | **8/8** GREEN (`green-r3.log`); RED on baseline `c5fc17f`: 2 pass / 6 fail (`red-baseline-c5fc17f.log`) |
| `npm run studio:check` | `tsc` clean, **394/394**, 0 fail |
| `npm run studio:build` | PASS, 3.60s (pre-existing >500 kB chunk warning only) |
| `node --test studio/test/session-v2.test.mjs` | **11/11** |
| `node studio/test/session-v2-browser-e2e.mjs` | PASS |
| `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8/8** |
| `node studio/test/task6a1-editor-e2e.mjs` | PASS |
| `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** |
| `node studio/test/task6a2-r1-e2e.mjs` | PASS |
| `node studio/test/task6a2-r2-e2e.mjs` | **11/11** |
| `node studio/.studio-isolation/life.mjs` | PASS (V2-adapted media lifetime: playable undo/redo, orphan cleanup, URL revocation, reload, tab isolation, quota/relink) |
| `STUDIO_ISOLATION_DIR=/home/kross/r3-evidence/preview-isolation node studio/test/preview-isolation-e2e.mjs` | 6 fixture captures, capture-only |
| `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs /home/kross/r3-evidence/app-preview-comparison` | **12/12**, all within tolerance |
| `node studio/test/video-lane-e2e.mjs` | PASS (extra) |

All twelve official gates (`gates.tsv` in `/home/kross/r3-evidence/`) exited zero. **Excluded with baseline-attribution evidence** (none are in the official gate set; each was re-run at stashed baseline `c5fc17f` and fails identically or earlier there): `library-e2e` (baseline fails at `:167` `Preset chữ` timeout; the `:128` cue-count race passes with the change on re-run), `session-edge-e2e` (baseline fails at `:52` waiting for the `Xuất MP4` button removed by accepted 6A.2 gating), `media-e2e`/`session-e2e` (`ERR_CONNECTION_REFUSED` on `127.0.0.1:4317` — require a pre-running server; environmental), `legacy-media-e2e` (baseline fails identically: all `web-match:` subtests ~30.8s plus harness hang, exit 124 on both), `media-lifetime-e2e` (V1-era, superseded by `life.mjs`). Logs: `baseline-*.log`, `green-*.log` under `/home/kross/r3-evidence/`.

## 8. Protected-engine commit-range diff

Run with the literal protected-path list from `/home/kross/r2-evidence/final-git.log` (20 paths):

- Cumulative `319bb65..HEAD`: only `remotion/studio/session-v2.mjs` **+44/−1** — the already-accepted F5b remediation. No other protected path changed since the engine anchor.
- `git diff --exit-code fcb0174..HEAD -- <protected paths>`: **empty**, both before and after the R3 commit — zero drift since F5b acceptance.
- R3 touches zero protected files. `session.d.mts` is a type declaration outside the protected list (`session-v2.d.mts` is protected and untouched); its change aligns the declaration with the engine's existing tri-state semantics with no runtime effect.

## 9. Remaining limitations

- MP4 rendering and project-file import/export remain explicitly unavailable until Task 6A.3 (`V1_LEGACY_UI_ENABLED = false` + `fileIOUnavailable`).
- The dead V1 file-load path (`App.tsx:868`) still normalizes `?? null`; it is unreachable in V2 bootstrap and was left byte-identical per scope.
- The deferred suites listed in §7 remain byte-identical and fail at baseline for pre-existing reasons; they were not weakened or edited, and 6A.3 must re-open them.
- The R3 suite and gate runs are **local regression results**, not formal acceptance; the original independent 6A.2 storage acceptance report and its artifacts were unrecoverable, so RED/GREEN evidence here is reconstructed from the brief and existing harnesses.

## 10. Consolidated S01–S10 status

| Finding | Scope | Fixed in | Local verification |
| --- | --- | --- | --- |
| S01 | idle autosave write churn | R1 `74ad7c0` | R1 suite 11/11; gates green in R1/R3 |
| S02 | overlapping saves / lost latest / reset ordering | R1 `74ad7c0` | R1 suite 11/11 |
| S03 | migration retry CAS ownership / foreign winner | R2 `6041c97` | R2 suite 11/11 |
| S04 | retry provenance / readback / dirty edits | R2 `6041c97` | R2 suite 11/11 |
| S05 | coherent replacement, stale callbacks | R2 `6041c97` | R2 suite 11/11 |
| S06 | bootstrap legacy-import capability / raced markers | R2 `6041c97` | R2 suite 11/11 |
| S07-A | CAS conflict visibility / safe recovery | R1 `74ad7c0` | R1 suite 11/11 |
| S07-B | failed-open recovery keeps autosave off | R2 `6041c97` | R2 suite 11/11 |
| S08 | Library relink source identity | R3 `2f91406` | R3 suite 8/8; RED 6/8 fail |
| S09 | attachment metadata tri-state | R3 `2f91406` | R3 suite 8/8; RED 6/8 fail |
| S10 | render-job restoration gating | R3 `2f91406` | R3 suite 8/8; RED 6/8 fail |

All eleven finding slots are locally remediated and regression-verified. **Formal independent storage acceptance remains pending and mandatory before 6A.3.**

## 11. Independent re-acceptance handoff

- Branch `studio-v2-opencut-ui` at the docs-commit HEAD; nothing pushed, merged or deployed. R1/R2 evidence preserved untouched under `/home/kross/r1-evidence/` and `/home/kross/r2-evidence/`.
- R3 evidence: `/home/kross/r3-evidence/` — `red-baseline-c5fc17f.log` (+ attempt1), `green-r3.log`, `gates.tsv`, per-suite green logs, baseline-attribution logs (`baseline-library-e2e.log`, `baseline-session-edge-e2e.log`, `baseline-legacy-media-e2e.log`), `preview-isolation/` (6 shots), `app-preview-comparison/`.
- Re-acceptance should: replay the R3 suite on the start SHA `c5fc17f` (expect exactly the two controls passing, 6 defect failures), on the final HEAD (expect 8/8), re-run the twelve official gates, re-verify the protected-path diff (`fcb0174..HEAD` empty; `319bb65..HEAD` only `session-v2.mjs` +44/−1), and confirm the deferred suites are byte-identical.

## 12. Final working-tree status

After the docs commit the working tree is clean on `studio-v2-opencut-ui`; `git diff --name-status c5fc17f..HEAD` lists exactly the four implementation paths plus the two docs paths; `git status --short` is empty. Implementation SHA `2f91406f17202ee4356de9e6d95c8e86616ceb4f`; final HEAD is the docs commit reported in the handoff message. No credentials appeared in any turn.