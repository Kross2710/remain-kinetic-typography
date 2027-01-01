# Task 6A.3-A-R3 — Canonical V2 Duration Preservation

**Verdict: `TASK_6A3A_R3_COMPLETE_AWAITING_OWNER_REVIEW`** — finding **IA-04** is remediated through one authorized protected exception in `remotion/studio/session-v2.mjs` (+4/−2): canonical V2 session persistence now writes the validated `durationInFrames` verbatim instead of re-expanding it with the legacy V1 `storedLengthFrames` helper. The two original independent IA-04 reproductions replay **PASS** with 60 frames at every canonical checkpoint (were 60→61 and 60→241 at the starting HEAD); the delivered 20-case tracked suite moves from a complete **13 FAIL + 7 PASS** RED run to **20/20** GREEN; every §12 gate passes; the protected engine shows **zero drift** outside `session-v2.mjs` for this task, and the cumulative protected delta decomposes exactly into the three accepted exceptions (F5b + R2-B + IA-04). **The remainder of IA-05 is explicitly unresolved** (§17). MP4 export and render-job restoration remain disabled; R4 and Task 6A.3-B were not started.

- **Start SHA** `ebe3ffa337bf307eb0a60bfd5a31306544e70fe7` — the authorized starting checkpoint (R2-B documentation), verified on `studio-v2-opencut-ui` with a clean tracked tree before any edit. Ancestry `319bb65 → fcb0174 → 3053e9e → ebe3ffa → HEAD` re-verified post-commit (`protected/verify-r3.log`). The untracked `node_modules/` dependency was preserved untouched throughout; no fetch, pull, reset or new worktree.
- **Implementation commit** `477739043da3cbb99a583a9f4b73cffed144f842` — `fix(studio): preserve canonical V2 duration across session persistence`. 2 files, **+587/−2**: `studio/session-v2.mjs` (+4/−2) and the new `studio/test/task6a3a-r3-e2e.mjs` (583 lines, 20 scenarios).
- **Closing HEAD** is the follow-up docs commit carrying this report and §21 of the status doc. Nothing was pushed, merged or deployed.
- **Evidence** lives outside the worktree at `/home/kross/6a3a-r3-evidence/`: `red-baseline/` (original independent runners at the start SHA), `red-suite-smoke/`, `red-suite/`, `red-suite-final/`, `green-suite/`, `green-suite-final/` (per-scenario JSON + `media-hashes.json`), `green/` (`fractional/`, `offclock/`, `ia02-replay/`, `parity/`), `gates/01-check.log`…`19-preview-parity.log`, `protected/{verify-r3.sh,verify-r3.log,verify-r3-final.log}`. All previous evidence directories (`6a3a-independent-acceptance/`, `r4-evidence/`, `6a2-reacceptance-evidence/`, `r1-evidence/`, `6a3a-r1-evidence/`, `6a3a-r2b-evidence/`, …) are preserved unmodified and were never regenerated.

## 1. Scope

Remediate exactly **IA-04** (canonical duration mutated by persistence) from `/home/kross/6a3a-independent-acceptance/findings.md`. The remainder of IA-05 was **not** remediated; its assertions, claims and evidence are untouched and still uncorrected (§17). No new persistent field, no parallel canonical representation, no IndexedDB schema or version change, no envelope migration, no renderer/export change and no UI-only workaround. Legacy V1 duration normalization is **retained** (`session.mjs:59` and all of its callers are byte-identical), the canonical schema and serializer are unchanged, the ProjectV2 validator still accepts the original valid fixtures, and no lyric was truncated, shifted, re-timed or re-framed.

## 2. Mandatory source audit (task §4)

All ten inspection targets were read before editing. The five categories the task asks to distinguish resolve as follows:

| # | category | location | legitimate expansion? | changed by R3 |
| --- | --- | --- | --- | --- |
| 1 | **Legacy document normalization** | `session.mjs:59` `storedLengthFrames({length,cues}) = min(MAX_SECONDS·FPS, max(length, ceil(lastWordStart·FPS)+1))`; callers `session.mjs:73` (`buildSessionRecord`, V1) and `App.tsx:85`/`:727`/`:853`/`:1018` (V1 clock, V1 save and V1 export — the last two inside `if (!V1_LEGACY_UI_ENABLED) return;`) | **Yes** — the V1 contract declares `length` as a *minimum* and lets lyric timing extend the stored timeline | **No** — untouched |
| 2 | **Explicit canonical editing operations** | `editor-v2.mjs` track/range reducers produce the new canonical `durationInFrames` in the snapshot; `App.tsx:85` supplies the V1-clock minimum bound used by those operations | **Yes** — an explicit edit is a user intent, not a persistence side effect | **No** — unchanged (scenarios 12/13 pin it) |
| 3 | **Playback-only projection** | `TimelineTracks.tsx:135` `max={length - 1}` on `#timeline` — a 60-frame document therefore shows `max="59"` | N/A (view only) | **No** — the original independent runners' `timeline === '59'` expectation is unaffected and is re-asserted in scenario 1 |
| 4 | **Canonical persistence** | `buildSessionRecordV2` (`session-v2.mjs:177`) — called from `App.tsx:1134` with an already validated `ProjectV2` | **No** — this is the defect | **Yes** (+4/−2) |
| 5 | **Session restoration** | `loadSessionV2` reads the durable record verbatim (no duration recomputation); `migrateV1SessionToV2` (`session-v2.mjs:725`) builds its record without going through `buildSessionRecordV2` | N/A | **No** |

Supporting audits: **ProjectV2 duration validation** (`project-v2.mjs`) — `videoTrackFrames(videoTrack) > durationInFrames` throws (`:252`), `videoDurationInFrames` must be a safe integer in `[1, durationInFrames]` (`:339-347`), and `preservesClock = videoTrack !== undefined || cues.some(cue => cue?.timing !== undefined)` (`:258`) allows cues to run to `MAX_SECONDS` while the canonical duration stays authoritative; `serializeProjectV2` preserves `durationInFrames` as-is and re-validates. **Canonical editor snapshot construction** — `toProjectV2(createEditorV2(...))` yields the validated duration (900 frames for the unit-test fixture, verified empirically). **App canonical versus playback-projected duration** — `App.tsx:1134` passes `length: canonicalProject.durationInFrames`, i.e. the canonical value already; only `buildSessionRecordV2` overwrote it. **Render-range validation** — untouched, and scenario 11 proves a committed range survives byte-identical. **Session restore and quota fallback** — the metadata-only fallback path writes the same `json`, so it inherits the fix (scenario 14). **R2-B replacement entry point** — `replaceProjectDocumentV2` (`session-v2.mjs:467`, called from `App.tsx:1147`) consumes the same record, so a replacement also persists the canonical duration (scenarios 15/17/20).

**Conclusion:** duration expansion is legitimate only in categories 1 and 2. Category 4 was the sole violator, and it was the only place changed. No caller was found that *depends* on `buildSessionRecordV2` silently expanding a validated V2 document (see §3), so no owner stop-for-approval was triggered.

## 3. Caller audit — complete

`buildSessionRecordV2` is defined once (`session-v2.mjs:177`) and has **exactly one production caller**:

- `App.tsx:1134` (import `App.tsx:39`) — `buildSessionRecordV2({ project: canonicalProject, length: canonicalProject.durationInFrames, media: persistedMedia, view, savedAt: Date.now() })`. The record then goes to `saveSessionV2`, or to `replaceProjectDocumentV2` (`App.tsx:1147`) when the save is a project replacement. Both consume the same canonical duration.

27 test call sites were audited individually:

- **Consistent (25):** every other site passes the project's own canonical duration — e.g. `task6a2-r3-e2e.mjs:122` and `task6a2-r4-e2e.mjs:50` pass `length: 300` against fixtures with `durationInFrames: 300`; `session-v2-f5b-browser-e2e.mjs:65` passes `length: 30` against a 30-frame record; the shared builder `v2-session-fixture.mjs:136` passes `length: durationInFrames`, the same variable as the project field.
- **Inconsistent but harmless (2):** `session-v2.test.mjs:609` and `:624` pass a literal `length: 300` against a `toProjectV2(createEditorV2({ cues: makeCues(), videoTrack: [clipRef('old')] }))` snapshot whose canonical duration is **900** (verified empirically). These two tests assert replacement/CAS atomicity, not duration; before the fix their record carried 300 (the literal won), after the fix it carries 900 (the canonical value). **Both pass unchanged** — no historical expectation was modified.

`storedLengthFrames` remains imported and used only by the V1 path: definition `session.mjs:59`, V1 `buildSessionRecord` `session.mjs:73`, declaration `session.d.mts:27`, and `App.tsx:38`/`:85`/`:727`/`:853`/`:1018`. `session-v2.mjs:187` is now a comment referencing the IA-04 rule only. **No global removal of legacy normalization was performed.**

## 4. Legacy versus canonical duration contract

| | V1 (legacy) | V2 (canonical) |
| --- | --- | --- |
| declared duration | `length` is a **minimum**; stored length may be extended by lyric timing | `durationInFrames` is **authoritative** and is preserved verbatim by `serializeProjectV2` |
| cues beyond the timeline | allowed by construction (`storedLengthFrames` absorbs them) | allowed by `preservesClock` (`project-v2.mjs:258`) when `videoTrack !== undefined` or any cue carries `timing`; cue limit becomes `MAX_SECONDS` |
| video track | n/a | `videoTrackFrames(videoTrack) > durationInFrames` **throws** (`:252`); `videoDurationInFrames ∈ [1, durationInFrames]` (`:339-347`) |
| who may expand | explicit V1 normalization (`buildSessionRecord`) and explicit editor operations | **nobody** — persistence must not mutate a validated document |
| playback projection | `max={length-1}` | `max={length-1}` (unchanged; `TimelineTracks.tsx:135`) |

The IA-04 defect was the V1 rule being applied inside the V2 persistence boundary. The correction restores the V2 rule at that boundary only. Nothing in the canonical schema, serializer, validator or migration was touched, and no second duration field or parallel representation was introduced.

## 5. Root cause and RED baseline (original independent runners, at `ebe3ffa`)

`buildSessionRecordV2` computed `effectiveLength = storedLengthFrames({ length, cues: effectiveCues })`, so `ceil(lastWordStart·FPS) + 1` rewrote the canonical duration of every document whose last lyric word starts past the declared duration — purely as a side effect of being persisted. The original runners were replayed **unmodified** (fixtures and assertions untouched; evidence `red-baseline/`, `SUMMARY.md`, `fractional-run.log`, `offclock-run.log`; Chromium 158.0.8127.2):

| original case | invocation | RED result | verbatim failure |
| --- | --- | --- | --- |
| A. fractional lyric boundary | `RUN=../6a3a-r3-evidence/red-baseline/fractional node /home/kross/6a3a-independent-acceptance/boundary.mjs fractional` | **FAIL** (complete, exit 1) | `assert.deepEqual(doc(s), target)` at `boundary.mjs:317` — immediate **60**, committed/durable **61**, reloaded **61**; arithmetic `ceil(1.99·30)+1 = 61` |
| B. separate lyric clock | `RUN=../6a3a-r3-evidence/red-baseline/offclock node /home/kross/6a3a-independent-acceptance/review.mjs offclock` | **FAIL** (complete, exit 1) | assertion at `review.mjs:281` — immediate **60**, durable **241**, reloaded **241**; arithmetic `ceil(8·30)+1 = 241` |

Both runs reached their assertions and failed on them; neither was killed, incomplete or unreachable, and neither is counted as an intended RED failure. The tracked suite was created **before** implementing the correction (§7/§9).

## 6. Implementation — the authorized protected exception

**`remotion/studio/session-v2.mjs`** (+4/−2) — the only protected runtime file changed, limited to canonical V2 duration preservation during session record construction. Exact incremental diff (`git diff ebe3ffa..4777390 -- remotion/studio/session-v2.mjs`):

```diff
@@ -19,7 +19,6 @@ import {
   MEDIA_STORE as V1_MEDIA_STORE,
   SESSION_KEY as V1_SESSION_KEY,
   SESSION_STORE as V1_SESSION_STORE,
-  storedLengthFrames,
 } from './session.mjs';
@@ -185,7 +184,10 @@ export function buildSessionRecordV2({
   savedAt,
 }) {
   const effectiveCues = cues ?? project.cues;
-  const effectiveLength = storedLengthFrames({ length, cues: effectiveCues });
+  // IA-04: persist the validated canonical duration exactly. The legacy V1 `storedLengthFrames`
+  // expansion (`ceil(lastWordStart * FPS) + 1`) must not rewrite a valid canonical V2 document
+  // merely because it is persisted and reloaded; `project` is already a validated `ProjectV2`.
+  const effectiveLength = project.durationInFrames;
   const mediaSnapshot = mediaTriState(media);
```

**Changed functions, explained individually:**

- `buildSessionRecordV2` (`session-v2.mjs:177`) — the single changed function. `effectiveLength` now reads `project.durationInFrames`, the already-validated canonical value, instead of deriving a length from lyric timing. Everything else in the function is untouched: `effectiveCues` resolution, `mediaTriState` snapshot, the `serializeProjectV2` call (which re-validates the strict schema, so a malformed document is still rejected), the render range, and the envelope shape. Because `serializeProjectV2` preserves `durationInFrames` as-is, the record's JSON now carries the canonical duration exactly.
- The `./session.mjs` **import block** — only the now-unused `storedLengthFrames` binding was removed. No other V2 import changed; `session.mjs` itself and its legacy contract are untouched.
- `length` remains a destructured option and remains declared in `session-v2.d.mts:105-113` (`length: number;`), which was **not** changed (no separately approved contract change was made). It is now unused inside the function; `tsc --noEmit` is clean because a destructured binding is not an unused local. Removing it from the public signature would have been a contract change outside the authorization, so it was left in place (§15b).

No other function, file or module was modified. The F5b (`fcb0174`) and R2-B (`3053e9e`) exceptions are preserved byte-for-byte (§13).

## 7. Tracked regression coverage — `studio/test/task6a3a-r3-e2e.mjs` (new, 583 lines, 20 scenarios)

Real App controls and real IndexedDB (`remain-studio-v2`), Chromium 158.0.8127.2, self-started dev server on an ephemeral loopback port, run sequentially.

- **Fixtures** (lines 41-61) are construction-identical to the independent runners': `FRACTIONAL` matches `boundary.mjs:315` (60 frames, one word at 1.99 s) and `OFFCLOCK` matches `fixtures.mjs:278-279` (60 frames, defined video track, lyric at 8 s). Every fixture is a valid canonical `ProjectV2` produced through `serializeProjectV2`; **no fixture had to be replaced**, so no schema restriction needed documenting.
- **Deterministic audit hook** (63-99) patches `IDBDatabase.prototype.transaction` (counts active readwrite transactions on `remain-studio-v2`) and `IDBObjectStore.prototype.put` (journals committed `session/current` writes as `{ id: writeId, doc }`), with `holdNext` keeping the next such write inside its transaction behind an 8 s bounded expiry that aborts and sets `expired`. This gives real barriers for the lifecycle-flush and foreign-writer interleavings instead of sleeps.
- **Helpers** (124-181): `snapshot` (logs only label/id/duration/renderRange/blob keys), `changed` (writeId polling, 12 s deadline, null-safe baseline via `writeIdOf`), `importDoc` (real `#lib-project-file` + the `Đã nạp <name>.` footer), `attach` (`#lib-audio-file`/`#lib-video-file`), `rangeMark` (`[aria-label="Phạm vi xuất trong bộ nhớ"]` → `Lấy mốc đầu`), `aspectSelect`, `styleTemplateSelect`, `sliderMax` (`#timeline` max), `assertDurationPreserved` (import → committed duration → reload → reloaded duration), `superseded`.
- **Bounded assertions only:** every failure message is a short scalar string (`fractional: durable durationInFrames after import, expected 60, got 61`) plus Node's own bounded `!==`/deep-equal diff. No live Playwright object and no canonical document is ever printed.
- **Harness** (538-583): per-scenario JSON `{ name, status, ms, pageErrors, message }` into the `EVIDENCE` directory, `media-hashes.json` for the generated attachments, argv scenario selection, `process.exitCode = 1` on any failure, and `assert.deepEqual(errors, [])` for uncaught page errors.

## 8. Duration preservation matrix

Canonical = the validated input duration. RED = the tracked suite at `ebe3ffa` (`red-suite-final/`). GREEN = the same suite at `4777390` (`green-suite-final/`). Invariant letters are task §6.

| # | scenario | canonical | RED | GREEN | invariants |
| --- | --- | --- | --- | --- | --- |
| 1 | `fractional-boundary` — original 1.99 s fixture | 60 | **61** | 60 | A B C H |
| 2 | `offclock-separate-clock` — original 8 s lyric over a 60-frame track | 60 | **241** | 60 | A D |
| 3 | `fractional-then-aspect-edit` — duration before *and* after an unrelated aspect edit to `wide`, plus reload | 60 | **61** | 60 | B |
| 4 | `offclock-then-style-edit` — duration before *and* after an unrelated style edit to `aurora`, plus reload | 60 | **241** | 60 | B |
| 5 | `repeated-round-trips` — three import/export/reload rounds | 60 | round 1 **61** | 60 ×3 | A |
| 6 | `empty-video-track` — `videoTrack: []`, `videoDurationInFrames: 60`, cue at 4 s | 60 | **121** | 60 | D |
| 7 | `nonempty-video-track-offclock` — clip 0-60, cue at 6 s | 60 | **181** | 60 | D |
| 8 | `omitted-video-track` — cue at 1 s (control: no expansion was ever triggered) | 60 | 60 | 60 | A |
| 9 | `short-bound-audio` — 120-frame document, cue at 3 s, real 2 s wav attached | 120 | 120 | 120 | E |
| 10 | `short-bound-video` — 120-frame document, cue at 3 s, real 2 s mp4 attached | 120 | 120 | 120 | E |
| 11 | `committed-render-range-preserved` — `OFFCLOCK` with range `{0,60}` byte-identical after reload | 60 | **241** | 60 | H |
| 12 | `explicit-duration-changing-track-edit` — 60 frames + 4 s wav + `Lấy mốc đầu` raises the duration above 60, persisted across reload | 60 | 60 → raised | 60 → raised | F |
| 13 | `undo-redo-duration-edit` — raised → `Hoàn tác` back to 60 → `Làm lại` back to raised | 60 | 60 | 60 | F |
| 14 | `metadata-only-quota-fallback` — `setQuotaRules([{ store: 'media' }])` during attach → blob keys `[]`, duration survives reload | 60 | **61** | 60 | I |
| 15 | `replacement-then-immediate-edit` — replacement followed by another edit on the same serialized queue | 60 | **61** | 60 | A B K |
| 16 | `lifecycle-flush-before-debounce` — held transaction + `pagehide` flush beats the debounce | 60 | **61** | 60 | A J |
| 17 | `foreign-writer-conflict` — foreign `OFFCLOCK` wins, local CAS rejected, durable writeId == the foreign winner, duration preserved | 60 | **241** | 60 | A J |
| 18 | `v1-file-import-legacy-normalization` — V1 120-frame document, cues 0 s/2 s, footer `File V1 đã được chuyển sang định dạng V2.`, durable duration 120 | 120 | 120 | 120 | G (control) |
| 19 | `v1-db-migration-legacy-normalization` — `seedV1` 120 frames + consent `Đồng ý chuyển sang V2`; equals the V1 record's own normalized duration | 120 | 120 | 120 | G N (control) |
| 20 | `legacy-recovery-r2b-supersession` — V1 audio seed under quota → `migration.status 'completed-metadata-only'`, `canRetryMediaCopy: true` → `OFFCLOCK` replacement → 60 and `superseded` deepEqual `['audio','video']` | 60 | **241** | 60 | K L |

Every scenario additionally compares the entire canonical JSON before/after persistence, the committed `renderRange`, the playback slider bound (`max="59"` for a 60-frame document), the durable `writeId`, and the attachment blob keys/hashes (§7). Expansion arithmetic observed in RED: 1.99 s→61, 4 s→121, 6 s→181, 8 s→241.

**Explicit editor duration-change controls (task §12).** Scenarios 12 and 13 are the positive controls: a legitimate duration-changing operation (`Lấy mốc đầu` after a longer bound attachment) still raises the canonical duration and persists it across reload, and Undo/Redo still moves it back and forth. These passed in both RED and GREEN, proving the fix did not neutralize explicit editing — only implicit persistence-side expansion.

## 9. RED → GREEN

Same suite, same fixtures, same assertions, run at the start SHA and then at the implementation commit; `red-suite-final/` (21:24-21:25) and `green-suite-final/` (21:28-21:29).

- **RED at `ebe3ffa`: 13 FAIL + 7 PASS of 20** — a complete run (all 20 scenarios reached their assertions; no scenario was killed or unreachable).
- **GREEN at `4777390`: 20/20 PASS**, zero uncaught page errors.

Verbatim bounded RED failure messages (all of them):

```
fractional-boundary:               fractional: durable durationInFrames after import, expected 60, got 61        61 !== 60
offclock-separate-clock:           offclock: durable durationInFrames after import, expected 60, got 241         241 !== 60
empty-video-track:                 empty-track: durable durationInFrames after import, expected 60, got 121      121 !== 60
nonempty-video-track-offclock:     nonempty-track: durable durationInFrames after import, expected 60, got 181   181 !== 60
committed-render-range-preserved:  committed-render-range: durable durationInFrames after import, expected 60, got 241  241 !== 60
fractional-then-aspect-edit:       fractional duration before the aspect edit                                     61 !== 60
offclock-then-style-edit:          offclock duration before the style edit                                       241 !== 60
repeated-round-trips:              round 1 durable duration                                                      61 !== 60
metadata-only-quota-fallback:      the imported canonical duration is preserved                                   61 !== 60
lifecycle-flush-before-debounce:   the lifecycle flush made the canonical duration durable                        61 !== 60
replacement-then-immediate-edit:   the replacement duration is canonical                                         61 !== 60
foreign-writer-conflict:           the foreign winning document is canonical                                     241 !== 60
legacy-recovery-r2b-supersession:  the replacement keeps the canonical duration                                  241 !== 60
```

**The 7 RED PASS scenarios are controls, not evidence of absence.** `omitted-video-track`, `short-bound-audio`, `short-bound-video`, `explicit-duration-changing-track-edit`, `undo-redo-duration-edit`, `v1-file-import-legacy-normalization` and `v1-db-migration-legacy-normalization` pin invariants G/N/E/F rather than A: their fixtures are legacy-normalization-idempotent (the last word already sits inside the declared duration, or the document is a V1 document whose normalization is correct), so they must pass both before and after the fix. They are what proves the correction is narrow.

**Original independent replays at the implementation commit** (`green/`, assertions untouched):

- `RUN=../6a3a-r3-evidence/green/fractional node /home/kross/6a3a-independent-acceptance/boundary.mjs fractional` → `result: PASS`, `errors: []`, and **every** `durationInFrames` occurrence in `fractional.json` is `60` (original, committed-durable, immediate, reloaded, final).
- `RUN=../6a3a-r3-evidence/green/offclock node /home/kross/6a3a-independent-acceptance/review.mjs offclock` → `result: PASS`, `errors: []`, every `durationInFrames` occurrence is `60`.
- R2-B original independent cases replayed for regression: `env RUN=../6a3a-r3-evidence/green/ia02-replay node /home/kross/6a3a-independent-acceptance/review.mjs migration migration-audio migration-different` → **3/3 PASS**, exit 0 (`migration.json`, `migration-audio.json`, `migration-different.json`).
- Preview parity against the **frozen** references `/home/kross/r1-evidence/refs` (never regenerated): **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) — `green/parity/comparison-report.json`, `comparedAt 2026-12-29T14:58:37.853Z`, `failures: []`.

## 10. Required invariants (task §6)

| invariant | how it is established |
| --- | --- |
| A. valid canonical document retains its duration after persistence and reload | scenarios 1, 2, 5, 8, 11, 15, 16, 17 + both independent replays |
| B. an unrelated editor change does not expand duration | scenarios 3, 4, 15 |
| C. fractional lyric timing does not silently add frames | scenarios 1, 3, 5 (+ `boundary.mjs` replay) |
| D. a defined video track retains a separate lyric clock per the existing schema | scenarios 2, 6, 7 (+ `review.mjs` replay) |
| E. short bound media affects playback projection only where the contract requires | scenarios 9, 10 (real wav/mp4, duration untouched) |
| F. explicit editor operations that legitimately change duration still work | scenarios 12, 13 (positive controls, pass in RED and GREEN) |
| G. V1 import and DB migration retain their established normalization | scenarios 18, 19 |
| H. committed render ranges remain valid and unchanged | scenario 11 (byte-identical `{0,60}`), scenario 1 |
| I. quota fallback preserves the same canonical duration | scenario 14 (metadata-only fallback), gate 05 (F5b retry quota) |
| J. cross-tab CAS and serialized writer behavior unchanged | scenarios 16, 17 + gate 04 (F5a CAS), gate 07 |
| K. R2-B replacement ownership supersession remains atomic and correct | scenarios 15, 20 + gate 14 (21/21) + the 3/3 IA-02 independent replay |
| L. F5b and RA-01 media ownership guarantees intact | gate 05 (8 scenarios), gates 16, 17, 18 |
| M. existing persisted V2 records remain readable without schema migration | no IndexedDB version or envelope change; gate 03 (rollback isolation), gate 07 (rolling the legacy DB back cannot alter V2 storage) |
| N. the original V1 database and archived backup remain unchanged | scenario 19 + gate 03 (first-run migration reads V1 strictly readonly, preserves backup, stays idempotent) |

## 11. V1 compatibility, quota and CAS evidence

- **V1 compatibility:** scenario 18 imports a real V1 file through `#lib-project-file` and asserts the footer `File V1 đã được chuyển sang định dạng V2.` plus a durable duration equal to the V1 document's own normalized length (120) — legacy normalization is retained, not removed. Scenario 19 seeds `remain-studio-v1`, gives consent (`Đồng ý chuyển sang V2`) and asserts the migrated duration equals the V1 record's duration. Gate 03 re-verifies the first-run migration's strict-readonly read, preserved `legacy-v1-backup` and idempotency; the F5b gate log records `legacyJsonUnchanged`. `session.mjs` and `storedLengthFrames` are byte-identical (`git diff ebe3ffa..HEAD -- remotion/studio/session.mjs` is empty).
- **Quota:** scenario 14 installs `setQuotaRules([{ store: 'media' }])` before attaching, so the save degrades to metadata-only (`blobKeys: []`) while the canonical duration (60) survives the reload — the fallback path writes the same `json` produced by the fixed builder. Gates 05 (F5b retry quota), 16 (media lifetime quota/relink), 17 (RA-01 durable) and 18 (RA-01 mixed) re-verify the ownership guarantees.
- **CAS and serialization:** scenario 17 runs two tabs; the foreign `OFFCLOCK` document wins, the local write is rejected by the CAS `writeId` check, and the durable `writeId` equals the foreign winner's — no silent retry with a newer `writeId`. Scenario 16 holds the next `session/current` write inside its transaction and flushes on `pagehide`, proving the lifecycle flush beats the debounce without duplicating a write. Scenario 15 puts a replacement and a subsequent edit on the same serialized writer queue. Gates 04/07 re-verify F5a CAS and stale-autosave rejection.

## 12. Regression gates — commands and actual results (run from `remotion/`, sequential, fixed tree)

All logs in `/home/kross/6a3a-r3-evidence/gates/`, every command exit 0.

| gate | command | actual result |
| --- | --- | --- |
| 01 check | `npm run studio:check` | `tsc` clean; **394/394** unit tests, 0 fail |
| 02 build | `npm run studio:build` | ✓ built in 3.56 s |
| 03 Session V2 unit | `node --test studio/test/session-v2.test.mjs` | **11/11** |
| 04 Session V2 browser | `node studio/test/session-v2-browser-e2e.mjs` | exit 0 — "Chromium IndexedDB V2 persistence, rollback isolation, retry quota, and F5a CAS verified." |
| 05 F5b browser | `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8** isolated Chromium scenarios |
| 06 6A.1 editor | `node studio/test/task6a1-editor-e2e.mjs` | exit 0 — canonical history, cross-template effects, track edits and playable undo, V2 session store only, no render operations |
| 07 6A.2 App | `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** |
| 08 Storage R1 | `node studio/test/task6a2-r1-e2e.mjs` | **11/11** |
| 09 Storage R2 | `node studio/test/task6a2-r2-e2e.mjs` | **11/11** |
| 10 Storage R3 | `node studio/test/task6a2-r3-e2e.mjs` | **8/8** |
| 11 Storage R4 | `node studio/test/task6a2-r4-e2e.mjs` | **9/9** |
| 12 6A.3-A project I/O | `node studio/test/task6a3a-project-io-e2e.mjs` | **24/24** |
| 13 6A.3-A-R1 | `node studio/test/task6a3a-r1-e2e.mjs` | **15/15** |
| 14 6A.3-A-R2-B | `node studio/test/task6a3a-r2b-e2e.mjs` | **21/21** |
| 15 **6A.3-A-R3 (new)** | `node studio/test/task6a3a-r3-e2e.mjs` | **20/20** |
| 16 V2 media lifetime | `node /home/kross/6a2-reacceptance-evidence/life.mjs` | PASS — playable Undo/Redo, orphan blob removal, safe URL revocation, reload, same-origin tab isolation, quota/relink |
| 17 RA-01 durable | `node /home/kross/r4-evidence/durable.mjs direct retry` | **2/2** |
| 18 RA-01 mixed | `node /home/kross/6a2-reacceptance-evidence/mixed.mjs both emptyTrack background bothRetry` | **4/4** |
| 19 preview parity | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs /home/kross/6a3a-r3-evidence/green/parity` | **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) against the frozen references |

**R2-B regression verification specifically:** gate 14 (`task6a3a-r2b-e2e`, 21/21), the 3/3 independent IA-02 replay (§9), and R3 scenarios 15/17/20 all pass with the duration fix in place — the replacement ownership boundary is unchanged by IA-04.

No assertion, tolerance or timeout was weakened to achieve these results. The recorded Linux `perspective-studio-e2e` ink-shift baseline was not reached (that suite is deferred to 6A.3-B).

## 13. Protected-engine verification

Literal-path verification with a positive control: `/home/kross/6a3a-r3-evidence/protected/verify-r3.sh` → `verify-r3.log`, exit **0**, run at HEAD `477739043da3cbb99a583a9f4b73cffed144f842`, and **re-run at the closing docs commit** → `verify-r3-final.log`, exit **0** with identical results (all four ancestry checks OK, `ebe3ffa..HEAD` = `4 2 session-v2.mjs`, `EMPTY (no other protected drift in R3)`, positive control `583 0`, cumulative `93 4`, `no whitespace errors`).

- **Tree/ancestry:** `git status -sb` shows only `?? node_modules/`; all four `git merge-base --is-ancestor` checks pass (`319bb65 → fcb0174 → 3053e9e → ebe3ffa → HEAD`).
- **22 literal protected paths** enumerated (renderer, composable motion, effect registry, style resolver/templates, V1+V2 schema, migration, both editors, `session.mjs`, `session-v2.mjs`, `session-v2.d.mts`, Web Match, `assets/web-match/public-player.txt`, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, `export/`, `remotion/src`).
- **Incremental `ebe3ffa..HEAD`** numstat over those paths: `4 2 remotion/studio/session-v2.mjs` — and `git diff --exit-code` over the other 21 paths prints **`EMPTY (no other protected drift in R3)`**.
- **Positive control:** `git diff --numstat ebe3ffa..HEAD -- remotion/studio/test/task6a3a-r3-e2e.mjs` → `583 0`, proving the pathspec and the comparison actually see changes.
- **Cumulative `fcb0174..HEAD`:** `15 0 session-v2.d.mts`, `49 3 session-v2.mjs`. **Cumulative `319bb65..HEAD`:** `15 0` + `93 4` (name-status `M M`), `git diff --check` clean.
- **Decomposition — exactly the three accepted exceptions, nothing else:** F5b `+44/−1`, R2-B `+45/−1` (+ `session-v2.d.mts` `+15/−0`), IA-04 `+4/−2` → `44+45+4 = 93` insertions and `1+1+2 = 4` deletions, matching the cumulative `93/4` exactly. The IA-04 correction is reported as its own incremental diff and is **not** conflated with the earlier exceptions.
- **Not modified** (verified empty against the accepted checkpoint): `session.mjs`, `session-v2.d.mts`, `project-v2.mjs`, `project.mjs`, `migrate-v1-to-v2.mjs`, `editor.mjs`, `editor-v2.mjs`, `Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `web-match.ts`, `WebMatch.tsx`, the asset snapshot, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, `export/`, `remotion/src`.

## 14. Changed-file inventory (complete)

| file | change |
| --- | --- |
| `remotion/studio/session-v2.mjs` | +4/−2 — authorized IA-04 protected exception (§6) |
| `remotion/studio/test/task6a3a-r3-e2e.mjs` | **new**, 583 lines, 20 scenarios (tracked regression coverage) |
| `docs/studio-v2-task-6a3a-r3-report.md` | **new** — this report (docs commit) |
| `docs/studio-v2-status.md` | §21 appended (docs commit) |

No other file in the worktree was modified. `node_modules/` remains untracked and untouched.

## 15. Deviations and disclosures

- **(a) Gate timing versus commit timing.** The 19 gates (§12) ran on the **fixed working tree** at 21:37-21:58, *before* the implementation commit was created at 22:00:34+07:00. The parity report therefore records `gitHead: ebe3ffa…` (the HEAD at capture time) while comparing against the frozen `/home/kross/r1-evidence/refs`. Post-commit the tree is identical (`git status` shows only `?? node_modules/`), and the protected literal-path verification was re-run **at HEAD `4777390`** and again **at the closing docs commit** (`verify-r3-final.log`, §13). The commit contains exactly the two files that the gates exercised.
- **(b) `length` is now an unused option.** `buildSessionRecordV2` still destructures `length` and `session-v2.d.mts:105-113` still declares it, because removing it would be a separately-approved contract change and the brief forbids touching that file without one. `tsc --noEmit` is clean. Consequence, stated plainly: two unit-test callers (`session-v2.test.mjs:609`, `:624`) pass a literal `length: 300` against a 900-frame canonical project, and their records now carry 900. Both tests assert replacement/CAS atomicity and **pass unchanged**; no expectation was edited (§3).
- **(c) Two intermediate suite runs were superseded, and both failures were harness defects, not product defects.** `red-suite/` (21:22-21:23) recorded **14 FAIL + 6 PASS**: `short-bound-video` failed with `No commit: video attach` after 13.4 s — the writeId polling deadline expired before the attachment produced a session write; in `red-suite-final/` the same scenario passes in 1.4 s. `green-suite/` (21:25-21:26) recorded **18 PASS + 2 FAIL**: `foreign-writer-conflict` failed with `page.setInputFiles: Timeout 30000ms exceeded — waiting for locator('#lib-project-file')` because the hidden input is only present after the Project tab is activated (the suite now awaits `tab(p,'Project')` first, and passes in 2.5 s); `legacy-recovery-r2b-supersession` failed because the new suite initially expected `superseded` to be `['audio']` while the actual value was `['audio','video']`. That expectation was **wrong against the already-authorized R2-B boundary** — `projectReplacement` (`session-v2.mjs:347-362`, exception `3053e9e`) unconditionally marks `audio`, `video` and the previous clip ids superseded — so it was corrected to `['audio','video']`, which still asserts that the legacy audio candidate is retired. This is a new-suite expectation in this task, **not** a historical value, and the same boundary is independently pinned by gate 14 (21/21) and the 3/3 IA-02 replay. The authoritative runs are `red-suite-final/` and `green-suite-final/`; the earlier directories are preserved, not deleted.
- **(d) No previous V2 test explicitly expected the incorrect legacy expansion**, so no historical expectation had to be corrected for IA-04 (task §9). V1 legacy expectations (`session.test.mjs`) are untouched.

## 16. Limitations (reported honestly)

- The correction removes the persistence-side expansion only. A canonical document whose declared duration is shorter than its lyric content still renders/cues beyond `durationInFrames` under `preservesClock`; that is the existing schema's intended behavior, not something R3 changes.
- The playback slider bound remains `max={length-1}` (`TimelineTracks.tsx:135`), so a 60-frame document is scrubbed to 59. That is the pre-existing projection contract and was deliberately not touched.
- Scenario 14 exercises the metadata-only quota fallback through `setQuotaRules` in a synthetic browser profile; a real device-quota exhaustion at the browser level is not reproduced.
- The RA-01 and media-lifetime gates are the original independent scripts run from their evidence directories (`/home/kross/r4-evidence/durable.mjs`, `/home/kross/6a2-reacceptance-evidence/{life,mixed}.mjs`), unchanged; they verify ownership and lifetime, not duration.
- Gate 19 compares against the frozen R1 references captured before this task; no new reference baseline was created, so parity says nothing about post-R3 visual change beyond byte equality.
- `perspective-studio-e2e` (the accepted Linux ink-shift baseline failure) was not run; it belongs to 6A.3-B.
- Only the `fractional` and `offclock` original independent cases were replayed, per task §9; the other independent acceptance cases were not re-run here (IA-02's three were, as an R2-B regression check).

## 17. Unresolved findings — IA-05 remainder (explicit)

- **IA-05 (Medium) — mandatory coverage and reporting gap (remainder). UNRESOLVED, out of R3 scope, not suppressed.** Original brief §7 items 13, 15, 16 and 19 still lack the distinctions/interleavings the named tracked tests do not establish, and the inaccurate claims in the 6A.3-A report §§3, 7-10, 14 and status §18 were **not** corrected here. R3 adds duration-preservation coverage only; it does not claim to close any IA-05 item.
- **IA-06** was not examined or remediated by this task.
- **MP4 export and render-job restoration remain disabled.** No export path, render request, worker or FFmpeg behavior was touched.

## 18. Stop state

Local commits only (`4777390` implementation, plus this docs commit); nothing pushed, merged or deployed. No real user session, production service, unrelated worktree, PolyStrata/model configuration, T3 Code setting, swap, kernel or memory limit was touched. MP4 export and render-job restoration remain disabled; R4 and Task 6A.3-B were not begun; IA-05 and IA-06 remain open. **Awaiting owner review.**