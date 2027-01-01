# Task 6A.3-B.3 · Native V2 render-job restoration after reload

**TASK_6A3B3_COMPLETE_AWAITING_INDEPENDENT_REVIEW** · 2027-01-01.

Start identity: HEAD `40ff36617824ed2cf74a711c71ccd34aac7a1fd9` (tree
`4dfb70e3ec1c74885b5638e4d0e483392bef4c9f`, branch `studio-v2-opencut-ui`,
clean, B.2-R1 independently accepted). Implementation commit
`7c6a086a3e8b6f2a6720202c9332a49f6f54afc0` (tree
`b30076dd8b4341bade73c8785ceb7b299ae182f1`, 7 files: `App.tsx`, 2 new B.3
suites, 4 reconciled historical suites) → closing docs commit carrying this
report, `docs/studio-v2-status.md` §30 (final HEAD/tree in
[CANDIDATE_IDENTITY.txt](/home/kross/6a3b3-evidence/CANDIDATE_IDENTITY.txt)).
Authorization: [OWNER_AUTHORIZATION.md](/home/kross/6a3b3-evidence/OWNER_AUTHORIZATION.md)
(SHA-256 `d6c1c55467a19c7d6bbe2659711fdd6bec9c73fb25309d624101b767bffa6771`).

## Capability and architecture

`V2_RENDER_JOB_RESTORATION_ENABLED = true` activates restoration behind its own
flag, independent of `V1_LEGACY_UI_ENABLED` (still `false`). No new dialogs,
endpoints, or stores. After a clean `BOOTSTRAP_READY` boot (never during
LOADING/CONSENT/MIGRATING/FAILED, never cancelled, never migration-declined),
`App.tsx` reads the existing `sessionStorage` job-id contract
(`remain-studio-v2-job-id`) and calls `resumeRenderJob(id)`:

- **Pre-network validation (§7):** `SAFE_JOB_ID = /^[A-Za-z0-9-]+$/`; any other
  stored value (including the empty string — the gate tests `jobId !== null`,
  not truthiness) is cleared with `forgetJobIdV2()` and zero requests.
- **Synchronous re-entry guard:** `exportBusy` is checked and set before the
  first `await`, so a restored watch can never race a fresh submission.
- **Restore-only semantics:** restoration polls, cancels, and claims the stored
  job through the unchanged B.1/B.2 machinery (`watchRenderJob`, `cancelRender`,
  `downloadJobFile`). It never re-submits the project — zero `POST /api/render`
  during restoration (§6/§12 R03).
- **Terminal states (§8):** `done` → download + `'Đã tải video của render đang
  chạy trước khi nạp lại trang.'`; `cancelled` → `'Render đã bị huỷ.'`; `error`
  → server message, fallback `'Render đã mất.'`; 404 poll → `'Render đã mất vì
  Studio khởi động lại. Hãy xuất lại.'`; `/file` failure → `'Không tải được
  video đã render.'` — each path forgets the job id.
- **Unmount safety (R07):** a `stopWatch` ref + unmount effect end polling
  cleanly on reload/unmount without forgetting the id, so the next boot can
  reattach to the still-running server job.

## Verification (sequential from `remotion/`, Node v26.15.0)

All 17 ordered gates (§15) PASS, exit 0; logs in
`/home/kross/6a3b3-evidence/logs/` (`REGRESSION_RESULTS.md`):

1. `studio:check` — tsc + 402/402 unit.
2. `studio:build` — PASS.
3. `export-snapshot.test.mjs` — 8/8.
4. `export-snapshot-e2e.mjs` — PASS (reconciled stale-id tripwire).
5. `task6a3b3-restore-job-e2e.mjs` — **14/14** lifecycle cases (run-1/run-2
   suite-debug logs preserved; all failures were test-side: seed-route
   navigation, context isolation for the declined boot, one-way migration never
   deletes V1, POST/script overwrite, listener ordering, busy-footer timing,
   inspector Project tab location).
6. **Live reload-mid-render (§10)** — `task6a3b3-reload-live.mjs` against the
   real server/Remotion/FFmpeg: real dialog submit → HTTP 202 → actual
   `page.reload()` mid-render → reattach to the same job (`a59a37d6-ef9b-46e9-
   9a8c-5000f6ddd327`), live progress + `Huỷ render`, real MP4 download with
   the restored notice, id forgotten. Strict contract: 1920x1080 H.264/yuv420p/
   BT.709 limited/SAR 1:1/faststart/AAC/60 frames (188,974 bytes, SHA-256
   `f853eb529d0fefc0eb57ea32a43d6a923ef145b59a36a9c113bbfcba1bb53d2e`);
   second `/file` claim → 404 (single-use); pixel check frame 45 (ink 1379,
   corners 0, no leak); one further reload → zero `/api/render*` requests.
   Evidence: `/home/kross/6a3b3-evidence/live-reload/`.
7. `task6a3b2-export-app-e2e.mjs` — 18/18 (case-17 reconciled).
8. `task6a3b2-exports-live.mjs` — 4/4 real App MP4 exports verified.
9. `task6a1-editor-e2e.mjs` — PASS.
10. `task6a3a-project-io-e2e.mjs` — 24/24 (`stale-render-job-inert`
    reconciled — see below).
11. `task6a3a-r6-e2e.mjs` — 13/13.
12. `task6a2-r3-e2e.mjs` — 8/8 (S10 reconciled; two soft-check callbacks
    repaired from `await`-inside-sync-arrow syntax errors, assertions unchanged).
13. `task6a2-session-app-e2e.mjs` — 11/11.
14. `media-lifetime-e2e.mjs` — PASS.
15. `workspace-shell-e2e.mjs` — PASS on single re-run after one transient
    layout-geometry flake (59.04% vs ~62% on an unchanged file; second run
    clean, logged).
16. `video-editor-e2e.mjs` — PASS (incl. real 85-frame export).
17. `task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs` —
    12/12 `maxChannelDelta=0`; frozen references never regenerated.

## Historical assertion reconciliation (§14)

Four files, each assertion obsolete only because restoration is now active on
`BOOTSTRAP_READY`; full old→new mapping in
[REQUIREMENT_TEST_MATRIX.md](/home/kross/6a3b3-evidence/REQUIREMENT_TEST_MATRIX.md):

- `task6a2-r3-e2e.mjs` `S10-stale-job`/`S10-reload`: valid id reattaches
  (GET-only, 0 POST), 404 settles honestly and forgets; malformed id inert with
  0 requests; second boot silent.
- `export-snapshot-e2e.mjs` stale-id tripwire: reattach after READY, spent id
  forgotten, second reload silent; File-revocation/bootstrap/JSON-save/
  zero-POST guarantees preserved.
- `task6a3b2-export-app-e2e.mjs` case-17: valid id → one status poll, 404 loss
  alert, forgotten, second reload silent; malformed → 0 requests + cleared;
  cases 00–16/18 untouched.
- `task6a3a-project-io-e2e.mjs` `stale-render-job-inert` (scope note): found
  failing at gate 10 — the case comment itself states "restoration stays
  disabled until B.3", the exact obsolete premise §14 governs. Its file is not
  in the §13 parenthetical list; reconciliation kept the case's core guarantee
  (a job id never belongs to a replaced document; import leaves no id) and
  replaced only the disabled-restoration assertions (valid id → GET-only poll,
  404 forgets, 0 POST, no dialog/progress; reload silent). Flagged here for
  reviewer attention; no other file outside the five authorized paths changed.

## Protected integrity

Zero B.3 changes across the frozen 139-path inventory (working tree vs
`40ff366` empty for all protected paths). Cumulative delta since freeze
`319bb65` exactly `session-v2.mjs +93/−4`, `session-v2.d.mts +15/−0`,
`session.d.mts +1/−1`; `export-snapshot.mjs`/`.d.mts` byte-identical to
`3b199e4`. Full output in
[PROTECTED_INTEGRITY.md](/home/kross/6a3b3-evidence/PROTECTED_INTEGRITY.md).

## Evidence and stop

Archive: `/home/kross/6a3b3-evidence/` (`EVIDENCE.sha256`, `tested.sha256`,
`REGRESSION_RESULTS.md`, `PROTECTED_INTEGRITY.md`, `CANDIDATE_IDENTITY.txt`,
`live-reload/`, `exports/`, `parity/`, `logs/`). Local commits only; no push,
merge, PR, deployment, 6A.3-C/6B/Phase 7 work, or independent acceptance
claimed. Prior evidence directories and `/home/kross/r1-evidence/refs`
untouched.

## Post-review nonblocking polish

Independent acceptance `APPROVE_TASK_6A3B3` (§6) recorded four minor
nonblocking observations; all four are now reconciled with zero runtime/
production code changes:

1. `task6a3a-project-io-e2e.mjs` `stale-render-job-inert`: after boot #2
   settles silently, a valid job id is explicitly planted in `sessionStorage`
   with no reload, proving `loadProjectV2` actively clears a present id during
   import (id → null, zero render traffic, no dialog/progress); the scenario
   comment now describes both the boot #1 404 forget and this clearing check.
2. `task6a3b3-restore-job-e2e.mjs` `case-10`: part (b) now releases a restored
   job's stale `90%` poll and its late `404` cancel while a subsequent fresh
   export is actively running (`30% · 3/10 khung`), asserting the fresh export's
   live status is byte-identical before/after with zero alerts (previously only
   covered by probe `B3-P1`); part (a) unchanged.
3. `task6a3b3-reload-live.mjs`: the post-reload poll slice is now anchored at
   `reloadPollMark` (poll count at reload) instead of `reloadMark` (marks,
   which also count POSTs), with added assertions that at least one post-reload
   poll exists and every poll targets the admitted job id;
   `reload-live.verify.json` records the exact count.
4. Matrix over-attribution (non-ready consent gating attributed to `S10`/
   `case-17`, which boot straight to `BOOTSTRAP_READY`) corrected in the
   additive [REQUIREMENT_TEST_MATRIX_ADDENDUM.md](/home/kross/6a3b3-polish-evidence/REQUIREMENT_TEST_MATRIX_ADDENDUM.md);
   genuine non-ready gating (consent, declined, failed, recovery reset) is
   `case-09-bootstrap-gating` + probe `B3-P5`. The archived matrix remains
   immutable.

Verification (sequential from `remotion/`): `task6a3b3-restore-job-e2e.mjs`
14/14, `task6a3b3-reload-live.mjs` PASS (exact `postReloadPolls`),
`task6a3a-project-io-e2e.mjs` 24/24, `studio:check` 402/402, protected-path/
`App.tsx` diffs empty, both evidence `sha256sum -c` manifests pass. Logs:
`/home/kross/6a3b3-polish-evidence/`. Local commit only.