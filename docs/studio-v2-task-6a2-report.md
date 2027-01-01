# Studio V2 — Task 6A.2 report: resume session activation and migration

## Anchors

| | SHA |
|---|---|
| Starting HEAD (accepted F5b remediation checkpoint) | `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` |
| Accepted Task 6A.1 checkpoint | `e283bb40b5f7282a44598a50b685889e6726bfc6` |
| Engine freeze anchor | `319bb659aabf08265b2be8b83cea744d618e8fc0` |
| Final HEAD | see §12 |

Branch `studio-v2-opencut-ui`, worktree `/home/kross/remain-studio-v2-opencut`, all studio commands run from `remotion/`. F5b is the sole accepted exception to the engine freeze; `session-v2.mjs` is protected at `fcb0174` and was not reopened. The F5b verdict is recorded durably in [studio-v2-f5b-independent-acceptance.md](./studio-v2-f5b-independent-acceptance.md).

**Objective.** Activate canonical V2 as the ordinary application runtime and integrate the accepted V2 session persistence. Project-file import/export and MP4 rendering stay unavailable until Task 6A.3.

## 1. Changed-file inventory

Tracked modifications (`git diff --stat fcb0174`):

| File | Change |
|---|---|
| `remotion/studio/App.tsx` | +254/−68 — bootstrap lifecycle, migration consent UI, persistence coordinator, canonical-document ownership, `V1_LEGACY_UI_ENABLED` gate |
| `remotion/studio/components/LibraryDock.tsx` | `QUOTA_NOTICE` → `QUOTA_NOTICE_V2`; new `fileIOUnavailable`, `hasLegacyBackup`, `onExportLegacyBackup` props; legacy-backup export button + its "JSON only, not a media archive" label |
| `remotion/studio/main.tsx` | −7/+1 — the 6A.1 dev-only `?task6a1=1` / `__task6a1Seed` seam and `v2Preview`/`previewSeed` props removed; one unconditional `createRoot(...).render(<Studio/>)` |
| `remotion/studio/test/task6a1-app-references.mjs` | preview references now reached through a real V2 session restore instead of the removed dev seam |
| `remotion/studio/test/task6a1-editor-e2e.mjs` | seeds a real V2 session through the accepted storage algorithm; asserts the canonical V2 store opens and the legacy V1 store never does |

New files:

| File | Lines | Role |
|---|---|---|
| `remotion/studio/v2-bootstrap.mjs` | 164 | ordinary-startup bootstrap coordinator (ordering only; every read/write goes through the accepted F5b algorithms) |
| `remotion/studio/v2-bootstrap.d.mts` | 58 | ambient declarations for the TS import |
| `remotion/studio/test/v2-session-fixture.mjs` | 345 | shared fixture: seed V1/V2, dump both IndexedDB stores, quota injector, browser launch |
| `remotion/studio/test/task6a2-session-app-e2e.mjs` | 435 | the new App bootstrap/persistence integration suite (11 scenarios) |
| `docs/studio-v2-f5b-independent-acceptance.md` | 91 | durable F5b acceptance record |
| `docs/studio-v2-task-6a2-report.md` | — | this report |
| `docs/studio-v2-status.md` | — | Phase 6A tracker row + a Task 6A.2 completion section (§12 of that document) |

No protected module changed. `session.mjs` is still imported by `App.tsx`, but only for `storedLengthFrames` and the `MediaSnapshot`/`StoredMedia` types — there is no V1 database open, load, save or clear anywhere in the ordinary runtime (`git grep` over `App.tsx`, `v2-bootstrap.mjs`, `LibraryDock.tsx`: no `openStudioDb`, no `saveSession(`/`loadSession(`/`clearSession(`, no `DB_NAME`).

## 2. Step 1 — runtime activation

Removed from ordinary startup: the `?task6a1=1` query gate, `window.__task6a1Seed`, the dev-only V1/V2 runtime selection in `main.tsx`, and the `v2Preview`/`previewSeed` props. There is exactly one authoritative `ProjectV2` editor history (`editorReducerV2` via `useReducer`); no synchronized V1/V2 state and no shadow `effect`/`cue.effect`/`cue.motion` fields.

Retained for compatibility and rollback, now unreachable: the V1 schema/migration modules (`project.mjs`, `migrate-v1-to-v2.mjs`, `session.mjs`), the transitional `SceneV1` renderer, and the V1 file/MP4 UI paths behind a single explicit compile-time constant `V1_LEGACY_UI_ENABLED = false` (`App.tsx:127`, referenced at 736, 741, 809, 820, 887, 1352, 1445, 1490). Because no export control can start a job under that gate, `rememberJobIdV2` never fires and the render-job restore at `App.tsx:1178` is unreachable — 6A.3 must re-gate it against real V2 export rather than inherit it.

Test fixture injection stays isolated from ordinary startup: `v2-session-fixture.mjs` seeds through an inert same-origin page (`/__task6a2-seed`) and drives the real App only by navigating to it.

## 3. Step 2 — bootstrap lifecycle and migration decision matrix

States (`v2-bootstrap.mjs:34-38`), exposed as `data-bootstrap` on the `.studio` root and `data-migration` (`none` | a migration status | `declined`): `loading`, `consent`, `migrating`, `ready`, `failed`.

`bootstrapV2Session()` consults the stores in this order and writes nothing of its own:

| V2 store precondition | Legacy `remain-studio` | State | Writes |
|---|---|---|---|
| existing V2 session | any | `ready` | none — V2 is authoritative and read first, so legacy data can never be imported over a live V2 session |
| no session + terminal marker (`reset-cleared`, `no-legacy-session`, `completed`, `completed-metadata-only`) | any | `ready` | none — the legacy decision is already made; legacy data is never resurrected |
| no session + undecided | real V1 session record (`typeof record.json === 'string'`) | `consent` | none — the editor loads nothing and neither database is written until an explicit decision |
| no session + undecided | no V1 session record | `ready` | `migration-state: no-legacy-session` through the accepted migration algorithm's own CAS-guarded path, so later launches stop re-probing legacy storage |
| any | bootstrap throws | `failed` | none — diagnostics are preserved (`data-migration`, the `role="status"` panel, `bootstrapError`) and an explicit retry is offered; no demo project is ever persisted over a pending migration |

Decision handlers (`App.tsx`):

| User action | Handler | Effect |
|---|---|---|
| "Đồng ý chuyển sang V2" | `acceptMigration` (1197) | `migrating` → `runV1Migration({v2Db})` → applies the settled snapshot, adopts its `writeId`, `ready` + persistence on. Vietnamese notice distinguishes `completed` from `completed-metadata-only` |
| "Để sau" | `declineMigration` (1223) | `ready` with `data-migration="declined"`, `persistEnabled=false`. Neither database is touched; no silent demo save; the project stays editable but unsaved |
| "Suy nghĩ lại" | `reconsiderMigration` (1239) | back to `consent` — declining is not terminal, and a reload returns to the same gate |
| fresh start (explicit `window.confirm`) | `startFreshWithoutMigration` (1231) | clears `declined`, `ready`, `restartSession()` — a valid fresh V2 project; legacy data and terminal markers untouched |
| retry media copy ("Sao chép lại media") | `retryMigration` (1243) | `runV1Migration({allowMediaRetry:true, expectedRetryWriteId})` — CAS-guarded, so a retry can never clobber newer V2 user media decisions |
| "Bắt đầu lại" | `restartSession` (1006) | rewrites only the V2 session; terminal markers, `legacy-v1-backup` and the legacy database are never touched |

Every autosave path is disabled until bootstrap **and** the migration decision settle: `persistEnabled = bootstrapState === 'ready' && !migrationDeclined` (237), and `sessionReady` is set only on a successful settle (1176, 1211, 1236).

## 4. Step 3 — persistence coordinator, autosave ordering and CAS

One funnel: every write goes through `persistSession` (`App.tsx:976`), which refuses unless `db && sessionReady && persistEnabled && canonicalProject && !sessionRestoring.current && content changed && !superseded`. The immediate media-save path (`saveNow`), the 500 ms debounced content save (1290), delayed callbacks and the `pagehide`/`visibilitychange` flush (1293-1301) all reach it, so that single guard is what keeps them disabled pre-settle.

CAS verification:

- `expectedWriteId: lastSave.current.writeId` is passed **unconditionally** (992). `undefined` would skip CAS entirely, so the baseline is always present: `null` when no record exists yet.
- The baseline is seeded from the store's own value on every restore/accept/retry: `lastSave.current.writeId = outcome.snapshot?.writeId ?? null` (963, 1163, 1206, 1251). The first edit after a restore is therefore rejected if another tab won the race in the meantime — proven by scenario 10.
- On success the baseline advances to `outcome.writeId` (996). On `!outcome.committed` the content is marked `supersededContent` and **never retried with a newer writeId** — a rejected write is a concurrent winner, not a retry opportunity.
- Generation guard: `projectGeneration.current` is captured before the await and re-checked after it (994), so a reset or restart landing during an in-flight save cannot let stale bookkeeping overwrite the new session or resurrect cleared data. `sessionRestoring.current` is held true across bootstrap/accept/retry so no save can race a restore.
- Quota: `outcome.quotaExceeded` raises the existing V2 quota notice (`QUOTA_NOTICE_V2` in the Library Project tab); the last good session stays. A failed autosave never interrupts editing (999-1001).

No accepted storage algorithm was modified (`session-v2.mjs` byte-identical to `fcb0174`, §11).

## 5. Step 4 — canonical document ownership

`persistSession` builds the record from `canonicalProject = toProjectV2(v2)` (304) — never from `previewProject` (305-315), which is the playback-only projection that strips `renderRange` and folds in the visible range, the transient perspective draft, the preview aspect and the media-clamped duration. Transient perspective drafts, playable-range clamps, preview duration adjustments and uncommitted UI values are therefore not persisted.

`buildSessionRecordV2({project: canonicalProject, length: canonicalProject.durationInFrames, media: persistedMedia, view, savedAt})` (987) keeps the document's own duration and lyric clock, and omits `renderRange` from the call so the canonical value wins rather than a transient clamp. Scenario 9 proves the canonical duration and `renderRange` survive a bound media shorter than the document.

No object URLs or `File` objects enter the project JSON: media travels through `storeMedia`/`restoreMedia` into the media store, with the tri-state filename metadata (`undefined` omitted, `null` removed, `string` relinked) preserved by the accepted serializer.

## 6. Step 5 — media lifecycle and the mandatory F5b contracts

Stable source/media IDs and distinct clip IDs are unchanged from 6A.1; `sources` owns `File`/object-URL references outside the project and history and retains sources referenced by either history direction. URL revocation stays delayed (60 s, e.g. 815, 927, 1276) and retired-URL sweeping is coalesced (357). Missing-media indicators read `missingMedia` and render in the Library Project tab ("Thiếu media: …"). Replacement, removal and relink go through the existing App handlers and the real file input.

The six mandatory contracts:

1. **Changed bytes require a fresh attachment version or none.** Scenario 8 replaces a same-filename file through the real UI and asserts the stored blob hash equals the *new* file's, not the old blob's. F5b's own browser suite covers "audio same name", "versionless audio replacement" and "matching token without stored blob".
2. **Filename equality never establishes source identity.** Sources are keyed by media id; `attachmentVersions` are dedup tokens only. No App path compares filenames to decide identity.
3. **The App must not independently create, modify or clear `supersededLegacyMedia`.** `git grep supersededLegacyMedia` over `App.tsx`, `v2-bootstrap.mjs` and `LibraryDock.tsx`: no hits. The field stays owned by the session transaction.
4. **Migration completion ≠ media completeness.** `completed-metadata-only` surfaces through the notice plus `missingMedia`; scenario 6 asserts the reported missing audio/video/clip ids and that the UI offers recovery.
5. **App autosaves must not falsely supersede untouched missing legacy media.** The retry path uses `allowMediaRetry` with `expectedRetryWriteId`, and `supersededContent` is only set on a genuinely rejected write. Scenario 6 injects a quota failure, lifts it, and recovers the eligible media on retry.
6. **Same-filename replacement through the real App, quota fallback, reload, retry and manual relink.** Scenarios 6, 7 and 8 together; all run against the ordinary runtime with real persisted-IndexedDB assertions.

Superseded V1 blobs are never restored, and eligible recovery of unrelated media is preserved (scenario 6). No persistent undo/redo beyond the accepted session contract was invented.

## 7. Step 6 — legacy backup export

`exportLegacyBackup` (`App.tsx:1268`) reads `readLegacyV1Backup` and downloads `backup.json` **unchanged** as `remain-studio-legacy-v1-backup.json`. The "Tải bản sao lưu V1" button renders only when an actual archive record exists (`hasLegacyBackup`), its tooltip says it carries the old V1 project JSON without music or video, and the panel adds "Bản sao lưu V1 chỉ là JSON của project cũ, không phải bản sao lưu đầy đủ nhạc và video." There is no V2→V1 downgrade path. File import/export and MP4 controls stay explicitly unavailable with the Vietnamese deferral copy "Chưa hỗ trợ lưu/mở project hoặc xuất MP4; tính năng này sẽ có ở Task 6A.3." (`App.tsx:1490`, mirrored in the Library at 1448).

## 8. Step 7 — integration verification

`node studio/test/task6a2-session-app-e2e.mjs` — **11/11 scenarios passed**. Isolated Chromium profiles (`launchBrowser()`), synthetic ffmpeg-generated media, injected (never physically exhausted) quota failures, and assertions against the real persisted IndexedDB records after reopening. No dev flag and no fixture seam: the suite drives the ordinary runtime by navigating to it.

| # | Scenario | Obligation |
|---|---|---|
| 1 | fresh profile initializes V2 and leaves V1 untouched | fresh init; `databases()` probe never spawns `remain-studio` |
| 2 | existing V2 session restores and survives a reload | existing V2 is authoritative |
| 3 | V1 consent migration archives JSON verbatim and preserves V1 bytes | consent gate; archived JSON byte-identical to the V1 record; copied blob hashes match; V1 JSON, blob hashes and `writeId` untouched |
| 4 | declining migration writes nothing, disables autosave, and stays revisitable | decline writes neither DB; real media attached with no write; "Suy nghĩ lại" and reload return to `consent` |
| 5 | deliberate fresh start persists V2 and a reload does not re-ask | explicit confirm; persistence only after a successful bootstrap |
| 6 | metadata-only migration reports missing media and recovers on retry | contract 4/5; quota injection then retry |
| 7 | missing media is reported and relinked through the real file input | manual relink, tri-state filename metadata |
| 8 | same-filename replacement stores the new bytes, not the old blob | contract 1/6 |
| 9 | canonical duration and renderRange survive a shorter bound media | Step 4 document ownership |
| 10 | a stale autosave is rejected and the concurrent winner survives | CAS; two pages in **one** context (isolated profiles never share IndexedDB) |
| 11 | rolling the legacy database back cannot alter V2 storage | isolation; no V1 resurrection |

Quota failures in this suite are injected through `installQuotaInjector`/`setQuotaRules` on the synthetic profile — they are not physical disk exhaustion, and the report does not claim otherwise.

## 9. Step 8 — regression gates

Run from `remotion/`, sequentially (dev-mode browser suites must not share Vite's HMR WebSocket port). The transcript was captured at `/tmp/6a2-gates.log`, which is ephemeral; this report is the durable record. Passing gates:

| Command | Result |
|---|---|
| `npm run studio:check` | PASS — `tsc --noEmit` clean; **394 tests / 394 pass / 0 fail** |
| `npm run studio:build` | PASS — `✓ built in 3.55s`; `dist/assets/index-Du9YP65q.js` 964.54 kB, `index-CzZdl7Nb.css` 46.50 kB; pre-existing chunk-size warning only |
| `node --test studio/test/session-v2.test.mjs` | PASS — **11/11** (includes the F5 and F5a quota/CAS cases) |
| `node studio/test/session-v2-browser-e2e.mjs` | PASS — "Chromium IndexedDB V2 persistence, rollback isolation, retry quota, and F5a CAS verified." |
| `node studio/test/session-v2-f5b-browser-e2e.mjs` | PASS — **8 isolated Chromium scenarios** (control, audio same name, versionless audio replacement, matching token without stored blob, video same name + quota fallback + later autosave, same clip identity + concurrent save during retry, successful replacement then missing-blob autosave, explicit removal and clip deletion with later re-reference) |
| `node studio/test/task6a2-session-app-e2e.mjs` | PASS — **11/11** (§8) |
| `node studio/test/task6a1-editor-e2e.mjs` | PASS — canonical history, Library/Inspector cross-template effects, track edits and playable undo, attachment/sections/background, **V2 session store only**, no render operations. The store assertion is stronger than 6A.1: the canonical V2 store must open at startup and the legacy V1 store must never open |
| `node studio/test/task6a1-app-references.mjs --compare studio/.studio-isolation/task6a1-v1-b74845a studio/.studio-isolation/task6a2-app-refs` | PASS — **12/12**, `maxChannelDelta=0` in every case (native tolerance 0, Web Match tolerance 4). References were **not** regenerated from the candidate; the preserved 6A.1 set was compared against |

### Deferred to Task 6A.3 — not passed

These suites assert functionality 6A.2 deliberately keeps unavailable. No assertion or tolerance was weakened to obtain a pass; they are recorded as deferred.

| Suite | Gating lines | Why deferred |
|---|---|---|
| `session-edge-e2e.mjs` | `:44-52`, `:69`, `:105` (+17 further export/cancel references, a faked `render` handler and `.render-progress`) | the export button is the suite's "app is ready" precondition and the subject of its cancel/re-attach cases — the whole file is the render-job contract. Observed: `:52` `exportButton.waitFor()` times out after 30 s; no behavioural assertion was reached |
| `workspace-shell-e2e.mjs` | `:142`, `:250` | the recovery-loop assertion and the export-dialog screenshot need the MP4 control. The layout-recovery geometry assertion at `:141` (`near(recoveredUpper, 62)`) **passes**; the failure is only the missing export button |
| `media-lifetime-e2e.mjs` | `:33` (raw `indexedDB.open('remain-studio')`), `:91`, `:121-129` | targets V1 storage and the export button's enable/disable states. Observed behaviour: it **hangs** at `:60` inside `saved()` (called from `:69`) — `storedClipNames()` opens the `remain-studio` database the V2 runtime never creates, its promise settles only on `onsuccess`/`onerror`, and `page.evaluate` has no timeout, so the run sat idle for 10 minutes and was terminated (SIGTERM). Not an App defect: the same runtime boots, restores and persists correctly in the 11/11 suite above. Recorded as deferred; the assertion was not reached and nothing was weakened |
| `library-e2e.mjs` | `:167` (`getByLabel('Preset chữ')`, the V1 `PRESETS` selector), `:244` (`#lib-project-file`) | the V1 effect-editor preset control and project-file import. Everything before `:167` passes — six template cards, no live players on cards, one Web Match + five Native strategy labels, and `Áp dụng`/`Đã dùng` aria-pressed state — so the Library dock itself is intact in the V2 runtime; the deferred parts are the V1 preset mirror and file I/O |
| `perspective-studio-e2e.mjs` | `:37` (`getByRole('combobox', {name: /Preset chữ/})`) | the same removed V1 preset selector. The ink-shift assertion at `:118` (tolerance `<2`, unchanged) is never reached — see §10 |
| `session-e2e.mjs` (`studio:e2e:session`) | `:29`, `:31` (export button + dialog); its own success line names "exported 60 and 120 frame MP4s" | needs real MP4 export; it also reads `STUDIO_TEST_URL` (`:12`) and asserts V1 session semantics. Not run — the conclusion does not depend on a run, and starting a built server for it would only record a foregone timeout |
| `legacy-media-e2e`, `effects-e2e`, `video-editor-e2e`, `e2e`, `drift-only-live`, `drift-transition-live`, `effects-bugbot-live`, `shared-motion-live`, `web-match-live`, `whisper-live`, `lyric-ux-e2e`, `media-e2e`, `primitives-e2e`, `progress-ui`, `video-source-parity-live` | `#project-file` and/or `Xuất MP4` | file I/O and MP4 export |

All five suites above were left **byte-identical** (`git status --porcelain` over them: empty). No assertion, selector or tolerance was edited to obtain a pass.

## 10. Baseline failures — and one that could not be confirmed

**The recorded Linux `perspective-studio-e2e` ink-shift baseline failure was NOT reproduced, because it was not reached.** The suite now fails earlier, at `:37`, waiting for the V1 `Preset chữ` combobox that 6A.2 deliberately makes unreachable (`V1_LEGACY_UI_ENABLED = false`). The ink-shift assertion at `:118` — `Math.hypot(...) < 2` over frames 29+ — is untouched, and the 2.1895 px / 2.87 px historical numbers come from runs that got past the V1 UI. Reporting this as "baseline unchanged" would not be true: the honest statement is that the baseline is **unobservable** in the 6A.2 runtime and returns with the V1 UI in 6A.3.

Substitute evidence that nothing about rendering shifted, all of it gathered in this task:

- the protected-engine diff is empty over the renderer, resolver, schema, editor and session modules (§11) — the code that produces the perspective ink is byte-identical to the accepted checkpoints;
- 12/12 App preview references match the preserved pre-change set with `maxChannelDelta=0` (§9), including the Web Match strategy at its unchanged tolerance of 4;
- `npm run studio:check` 394/394 and `npm run studio:build` pass.

No other accepted baseline failure was in scope for this task.

## 11. Protected-engine diff

Verified with explicit commit-range diffs over the full protected set (`Scene.tsx`, `components/ComposableLyricLine.tsx`, `components/WebMatch.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, `project.mjs`, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `web-match.ts`, `assets/web-match/public-player.txt`, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, `export/`, `src/`), with a positive control (`App.tsx` shows +254/−68 through the same pathspec form):

- `git diff --stat fcb0174 -- <protected set>` over the working tree → **empty** (zero drift from the accepted F5b checkpoint).
- `git diff --stat 319bb65..fcb0174 -- <protected set>` → **only `remotion/studio/session-v2.mjs` (+44/−1)**, the independently accepted F5b remediation. No other cumulative drift.

No protected-module defect was found, so no stop-and-report was required.

## 12. Final state

- Starting SHA `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` → the implementation commit carries this report; its exact SHA and the closing HEAD are recorded durably in [studio-v2-status.md](./studio-v2-status.md) §12 by the follow-up docs commit (the same pattern 6A.1 used: implementation `7a55be3`, then `e283bb4` closing the checkpoint).
- Working tree after the commits: clean except for `.studio-isolation/` verification output (gitignored).
- No push, merge or deployment. Production services and other worktrees untouched. Isolated ephemeral ports and synthetic browser profiles only.

## 13. Rollback and 6A.3 handoff

**Rollback.** `git revert <6A.2 commit>` (or `git checkout fcb0174 -- remotion/studio docs`) restores the ordinary V1 runtime. IndexedDB needs no rollback: the V2 runtime never writes `remain-studio`, and the V1 runtime ignores `remain-studio-v2`, so a V2 session left in the store after rollback is inert and is not deleted by the legacy path.

**Handoff to 6A.3.**

1. Project-file import/export on the canonical V2 document — replace the `V1_LEGACY_UI_ENABLED = false` gate with real V2 file I/O; `parseAnyProjectFile` is the version-aware loader and `validateProjectV2` the strict boundary. Render-request project JSON must exclude the top-level `media` field.
2. MP4 export integration and the render-job restore path (`App.tsx:1178` is currently unreachable because no export control can start a job).
3. Re-run the §9 deferred suites; each needs the 6A.3 controls before its assertions mean anything.
4. Independent storage acceptance is mandatory before 6A.3 begins.