# Task 6A.2-R2 — Migration lifecycle, replacement and storage recovery

- **Branch:** `studio-v2-opencut-ui`
- **Starting HEAD:** `74ad7c00cb9a0420a46897bbfdad5433e7b63a83`
- **Final implementation SHA:** `6041c976648e76d784d36d159931f920c2c8a1a3`
- **Closing HEAD:** the docs commit immediately following the implementation; its exact SHA is recorded in `/home/kross/r2-evidence/final-git.log`. A commit cannot embed its own SHA.

R2 only: S03, S04, S05, S06 and S07-B. R1 remains in place. Nothing pushed, merged or deployed. Final pre-commit code review passed; formal independent storage acceptance is still required.

## RED → GREEN

The original eight scenarios ran against the exact starting commit with no production diff and went **0/8 → 8/8**. After code review, the expanded suite was replayed on `git archive` of the same baseline with the byte-identical final test file (SHA-256 `fa9107c9dab2de081116ac61f47c585806f8c5dc2f0feb9fe2d7e8e64722d26d`): **1/11 → 11/11**. The post-commit readback failure case passed at the pristine baseline, failed at the first R2 candidate (**0/3** for review-focused cases), then passed after the correction. Tests use the ordinary Studio App, an ephemeral loopback dev listener, isolated Chromium contexts, transaction-completion barriers, held media metadata events and generated fixtures. The original independent 6A.2 storage evidence was unavailable; these are reconstructed reproductions, not a rerun of that acceptance. The original F5b acceptance report was available and its eight tracked browser cases passed on both baseline and candidate.

| Finding | RED cause and observed behavior | GREEN result |
| --- | --- | --- |
| S03 | The retry handler read back and applied a snapshot even on a CAS skip, then adopted its foreign ID and showed success. The next local edit republished audio metadata after the winner removed it. | A skip or foreign readback enters the R1 conflict latch, without changing local ownership or reporting success. The follow-up edit starts no IDB write; the winner is unchanged. Dismissing explicit recovery retains local edits. Confirming reload loads the winner without its old audio and restores safe CAS saves. |
| S04 — dirty and in flight | Retry ran outside the writer, clearing a debounced width edit; during an in-flight write it used an older CAS ID, lost the latest lyric edit and reported success despite not copying. | Retry clears the debounce and waits on the same R1 writer drain, then uses its latest durable ID. The width and latest lyrics survive, and eligible blob bytes are copied. A failed drain or pending file read blocks retry with visible feedback. |
| S04 — F5b provenance | The storage engine already excluded a same-name superseded audio blob, but the App left the undurable local binding attached after retry. The original F5b storage result is a passing control. | The same-name replacement's provenance survives. The legacy audio stays absent and the App requests relink, while the untouched clip is recovered with the original hash. |
| S04 — retry readback | The first R2 candidate allowed autosave with its old CAS ID when post-commit readback threw, risking a conflict against its own commit. Pristine baseline already entered a failed state in this injection. | Migration outcome and App readback are distinguished. If either verification or readback fails, autosave stays off until explicit recovery loads the durable snapshot. The next edit uses the recovered ID without a false conflict. |
| S05 — audio/video/clip | Restore only assigned present audio/video. It did not invalidate pending upload/clip callbacks. After decline/reconsider, old audio/video and delayed clip work crossed into the consented project. | Replacement resets project/history and sources together, clears absent bindings, and invalidates file reads/probes from the old generation. Released probes cannot change attachments, clip track or durable revision. R1's URL retirement stays in use. |
| S06 | The bootstrap probe saw no V1 data, then invoked a migration routine with full V1 access. A late V1 record was imported without consent. | The no-legacy marker still uses the protected engine CAS transaction, but that invocation has no V1 read/open capability. No snapshot, archive or blobs are imported in the race; V1 remains unchanged. Consent, decline, reconsider and ordinary bootstrap remain separate. |
| S06 — concurrent consent | While B was awaiting consent, A finished automatic initialization; B accepted but could falsely report successful migration or no legacy project. | A terminal non-commit is treated as a changed session, not proof that V1 disappeared. B requests explicit R1 recovery and does not write over A. |
| S07-B | The failure screen could invoke fresh-start without a database, claim ready and hide the retry action; the toolbar also showed reset success. | Opening failure remains visible and reset cannot claim success. **Thử lại** fails visibly if storage is still unavailable, then recovers the actual persisted project once a connection works. The editor is inert while storage is failed, so recovery cannot silently replace edits made against a temporary draft. A subsequent edit survives reload, and a second tab's stale save still conflicts. |
| S07-B — emptied store | Readback failed, then another tab cleared the V2 record. The prior R2 candidate reopened an empty store but retained the previous audio binding and CAS baseline. | Explicit recovery applies a fresh editor and clears media and the CAS baseline together. No write occurs on recovery; the first deliberate new edit saves with `expectedWriteId: null`. |

The logs record the original V1 JSON and per-key blob hashes, verified unchanged where V1 data was seeded; migrated branches additionally compare the archived JSON byte-for-byte. See `red-r2-final.log`, `red-r2-final-11.log`, `red-r2-reviewed-candidate-final.log`, `red-r2-empty-candidate.log` and `green-task6a2-r2.log` under `/home/kross/r2-evidence/`.

## Files

- `remotion/studio/App.tsx` — R1 drain completion, retry ownership/outcome handling, replacement and asynchronous invalidation, storage recovery feedback.
- `remotion/studio/v2-bootstrap.mjs` and `.d.mts` — no-legacy initialization without V1 access; migration readback without orphan pruning; separate result for a failed App readback.
- `remotion/studio/test/task6a2-r2-e2e.mjs` — eleven real-App Chromium scenarios; original suites unchanged.
- `docs/studio-v2-task-6a2-r2-report.md` and `docs/studio-v2-status.md` — this report and checkpoint status.

## Sequential regression gates

Run from `remotion/`. `gates.tsv` records each exit code, elapsed time and command. All entries exited zero.

| Command | Actual result |
| --- | --- |
| `npm run studio:check` | TypeScript clean; **394/394**, zero failures/skips/todos |
| `npm run studio:build` | Passed; existing large-chunk warning |
| `node --test studio/test/session-v2.test.mjs` | **11/11** |
| `node studio/test/session-v2-browser-e2e.mjs` | Passed: real IndexedDB, rollback isolation, quota retry and F5a CAS; script does not print a case count |
| `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8/8** |
| `node studio/test/task6a1-editor-e2e.mjs` | Passed: canonical editor/history, Library/Inspector, track/section/background actions and V2-only runtime; script does not print a case count |
| `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** |
| `node studio/test/task6a2-r1-e2e.mjs` | **11/11** |
| `node studio/test/task6a2-r2-e2e.mjs` | **11/11** |
| `node studio/.studio-isolation/life.mjs` | **V2-adapted** R1 media lifetime harness passed: playable undo/redo, safe URL retirement, orphan cleanup, reload, tab isolation and quota/relink |
| `STUDIO_ISOLATION_DIR=/home/kross/r2-evidence/preview-isolation node studio/test/preview-isolation-e2e.mjs` | Six fixture captures, capture-only |
| `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs /home/kross/r2-evidence/app-preview-comparison` | **12/12, zero channel delta**, unchanged tolerances (native 0; Web Match 4), compared with the reconstructed pre-activation `b74845a` refs |

## Protection and limitations

- Both the engine anchor `319bb659aabf08265b2be8b83cea744d618e8fc0` and F5b `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` remain ancestors. Explicit protected-path commit-range comparison from F5b is empty. From the engine anchor, the only protected diff is the accepted F5b `remotion/studio/session-v2.mjs` change (+44/−1). See `final-git.log` for the path list and comparison.
- The tracked legacy `media-lifetime-e2e.mjs` was not run as-is: it relies on the V1 database and MP4 UI. The adapted script is preserved as `media-lifetime-v2-adapted.mjs` in the evidence directory. The six isolation fixture captures alone are not a visual comparison; actual App parity is the separate 12-reference gate.
- Faults were injected via browser IDB boundaries, not physical disk exhaustion or real user storage. Successful media retry reapplies the owned durable snapshot, so undo history and playback position are reset as on other session replacement paths. Quota-only local bindings that were never durable are replaced with relink hints when absent from that snapshot.
- S08, S09 and S10 remain R3 only; no 6A.3, 6B or Phase 7 work is authorized by this checkpoint. Project file I/O and MP4 remain disabled. Independent storage acceptance remains mandatory before proceeding to the next activation checkpoint.
