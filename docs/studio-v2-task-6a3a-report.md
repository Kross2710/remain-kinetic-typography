# Task 6A.3-A — Canonical Project-file Import and Export

> **R4 reconciliation (2026-12-30).** This report records the **original implementation result** at commit `51c9a59`. The independent acceptance (`/home/kross/6a3a-independent-acceptance/findings.md`) returned **REQUEST CHANGES** with findings IA-01–IA-06. Remediation checkpoints: **R1** (IA-01, IA-03, IA-06), **R2-B** (IA-02), **R3** (IA-04), **R4** (IA-05 coverage closure + this report's corrections) — see status §19–§22 and [studio-v2-task-6a3a-r4-report.md](./studio-v2-task-6a3a-r4-report.md). **Final independent reacceptance is still pending**; this report is not a claim of acceptance. All `App.tsx` line references below are from the implementation commit and have since drifted (R1 `+22/−2`, R2-B `+23/−5`); superseded claims are marked inline, historical results are preserved unchanged.

**Verdict: `TASK_6A3A_COMPLETE_AWAITING_OWNER_REVIEW`** — all mandatory acceptance gates pass (G01–G15, §9). MP4 export and render-job restoration remain disabled and are handed to Task 6A.3-B.

- **Start SHA** `9f13d07c2f5bd78f33b7acd5b17055511b5d303c` (the R4/RA-01 docs commit, verified as the authorized starting checkpoint on `studio-v2-opencut-ui` with a clean tree).
- **Implementation commit** `51c9a59e09f55ce7bf0451ffe5df10db786e9f8f` — `feat(studio): enable canonical V2 project file import and export`. 6 files, 5 modified + 1 new: `studio/App.tsx`, `studio/components/LibraryDock.tsx`, `studio/test/task6a3a-project-io-e2e.mjs` (new), and three historical test adaptations (`task6a1-editor-e2e.mjs`, `task6a2-session-app-e2e.mjs`, `task6a1-app-references.mjs`).
- **Closing HEAD** is the follow-up docs commit that carries this report and [§18](./studio-v2-status.md) of the status doc. Nothing was pushed, merged or deployed.
- **Evidence** lives outside the worktree at `/home/kross/6a3a-evidence/` (`gates-summary.log`, `gates2-summary.log`, `gate3-check.log`, per-gate logs, `suite-run-1..4.log`, `verify-precommit.log`, `verify-postcommit.log`, `preserved/`).

## 1. Capability boundary

`V1_LEGACY_UI_ENABLED` stays **`false`** (`App.tsx:134`) — it still gates MP4 export, the export dialog, `resumeRenderJob` and the V1 effect editor. A second, deliberately narrower flag was added: `V2_PROJECT_FILE_IO_ENABLED = true` (`App.tsx:141`). It gates **only** the canonical V2 project-file import/export controls:

| capability | flag | state |
| --- | --- | --- |
| Import project JSON (V2 canonical, V1 via one-way migration) | `V2_PROJECT_FILE_IO_ENABLED` | **live** |
| Export project JSON (`serializeProjectV2`) | `V2_PROJECT_FILE_IO_ENABLED` | **live** |
| MP4 export + export dialog | `V1_LEGACY_UI_ENABLED` | disabled → 6A.3-B |
| Render-job restoration | `V1_LEGACY_UI_ENABLED` | disabled → 6A.3-B |
| V1 effect editor / legacy file handlers (`saveProject`, `loadProject`) | `V1_LEGACY_UI_ENABLED` | unreachable (kept for rollback) |

The topbar deferral copy is now MP4-specific (`App.tsx:1719`): *"Chưa hỗ trợ xuất MP4; tính năng này sẽ có ở Task 6A.3-B."* Every scenario in the new suite opens through `open()`, which asserts that hint **and** `role="dialog"` count `0`, so the boundary is re-verified 24 times per run.

## 2. Audit: existing contracts reused, nothing re-implemented

- **Parser:** `parseAnyProjectFile` (`editor-v2.mjs`) — the version-aware loader. V2 → `parseProjectFileV2`; V1 → `migrateV1ToV2` (one-way); anything else → the engine's own Vietnamese rejection. No parallel parser or serializer was written; the only new imports in `App.tsx` are `parseAnyProjectFile` and `serializeProjectV2`.
- **Serializer:** `serializeProjectV2` (`project-v2.mjs`) of the **canonical** document `canonicalProject = toProjectV2(v2)` (`App.tsx:315`) — never the playback projection `previewProject`.
- **Replacement boundary:** the same `edit({type:'v2',action:{type:'reset',project},sources})` + `invalidateSessionWork()` path a session restore uses (R2), and the R1 serialized writer (`requestSave` → `persistSession` → `writeLatest`).
- **Media identity/tri-state:** untouched engine semantics (`session-v2.mjs`, `project-v2.mjs`); App-level `setExpectedMedia`, `setLocalMedia`, relink through `{type:'relink',sources}`.
- **Download lifecycle:** the existing `URL.createObjectURL` → `a.download` → `a.click()` → 60 s `revokeObjectURL` pattern.

Design was written **before** any implementation edit and is preserved verbatim in `/home/kross/6a3a-evidence/progress-notes.md` §2 (lines 44–125).

## 3. Import (`loadProjectV2`, `App.tsx:916-949`)

> **R4 reconciliation.** Line reference is from `51c9a59`; the handler is now `App.tsx:926+` and carries two later, separately accepted additions: the **IA-01 generation guard** (R1 — `projectGeneration` captured before the async `file.text()` read; a stale release silently aborts instead of applying an obsolete document or publishing an obsolete error) and the **R2-B replacement intent** (`writer.current.replacement = true` set immediately before `requestSave()`, so the provenance supersession commits atomically with the imported document). The description below is otherwise unchanged.

`storageOperation` guard → `++pendingFileReads` → size check against `MAX_PROJECT_FILE_BYTES` (1 MiB → *"File project tối đa 1 MiB."*) → `parseAnyProjectFile(await file.text())`. **The whole candidate is validated before any state write**; a rejection sets `setError` only and returns — project, media, sources, history and the durable session stay untouched, with no persistence write and no partial replacement.

On success, in order: `invalidateSessionWork()` (R2 coherent replacement — bumps `projectGeneration` and both `uploadSeq` counters, stops clip reading, closes the perspective draft, clears the writer's pending slot and the pending autosave timer) → `setExpectedMedia` with the engine's tri-state **verbatim** → `setLegacyTiming` → `edit reset` with `sources:{}` → `setDraft(cuesToLrc(...))` → render-range inputs from the imported `renderRange` → `setLocalMedia('audio'|'video', null, false)` (a JSON document owns no `File`) → `forgetJobIdV2()` → `resetPlayhead(); setFollowing(true)` → `requestSave()` → composed Vietnamese notice (name, V1-migrated line, warnings, relink prompt). `finally { --pendingFileReads }`.

View/zoom is deliberately **not** reset (UI state, not document state); the existing duration effect re-fits the viewport.

**History boundary:** `editorReducerV2`'s `reset` case returns `createEditorV2(validated)` — a fresh history, so Undo/Redo never crosses an import and the imported document is the new base. Scenario `history-boundary` asserts this through real Undo/Redo state, and `rejected()` asserts a rejected import leaves history intact.

**Persistence coordination:** the CAS baseline is **not** read from the file and **not** re-seeded; `writeLatest`'s post-await generation re-check keeps a pre-import transaction's committed `writeId`/key tracking durable storage without letting its content token leak into the imported document. No foreign `writeId` is ever adopted and the superseded/conflict latch is untouched — `forged-writeid` imports a file carrying a plausible `writeId` and asserts the durable `writeId` advances from the writer's own baseline, never from the file.

## 4. Export (`saveProjectV2`, `App.tsx:896-907`)

> **R4 reconciliation.** The function start is unchanged (`App.tsx:896`) but the body now includes the **IA-03 fix** (R1): byte accounting uses `new Blob([json]).size` (UTF-8, never string length); a pretty export exceeding the App's unchanged 1 MiB limit falls back to the canonically-equal **compact** form (`App.tsx:908-910`), and only an export that exceeds even the compact form fails honestly — before any download. The canonical serializer (`project-v2.mjs:430`, still indented) and the import limit were not changed.

`serializeProjectV2({project: canonicalProject, media: persistedMedia})`, downloaded as `remain-studio-project-v2.json` through the existing safe download lifecycle. `renderRange` is intentionally left to the serializer's fallback onto the document's own committed range — the transient Inspector range inputs are UI-only. `persistedMedia` keeps the attachment tri-state (bound `File` name → persisted name → absent) and never normalizes to `null`. Excluded by the serializer and re-asserted by `assertPortable`: binary media, object URLs (`blob:`), `writeId`, `savedAt`, `attachmentVersions`, `supersededLegacyMedia`, `persistenceKey`, and the retired V1 shadow fields (`"effect"`, `"motion"`, `"past"`, `"future"`).

Notice copy states the ownership policy to the user: *"Đã xuất project V2 (.json). File chỉ chứa metadata; khi mở lại, hãy chọn lại nhạc và video từ máy."*

## 5. Media ownership policy

A project JSON file is **portable metadata, never a media archive**. Import adopts no source: the registry is cleared and local `File`s detached, so every clip in the imported document is honestly reported missing by the existing `missingSources`/`missingAudio`/`missingLegacyVideo` controls until the user relinks. Retention would require a legitimate ownership basis (same `mediaId` **and** same file identity); filename equality is explicitly not an identity, so retention is not attempted. Relink writes back into the **same** `mediaId`, so a shared clip source keeps one registry entry — no duplicate registries. `null` stays `null`, a string stays a string, `undefined` stays absent; dormant background-video attachments are never silently deleted, and RA-01/F5b guarantees are untouched because no storage-engine file changed.

## 6. UI (`LibraryDock.tsx:313-324`, Inspector `App.tsx:1675-1680`)

The LibraryDock **Project** category now renders a functional `Lưu project` button plus `#lib-project-file`, with V2 copy (*"File .json theo định dạng project V2; file không chứa nhạc và video, và file V1 được chuyển sang V2 khi nạp."*) and the existing `Thiếu media: …` error line for missing-media feedback. The archived **V1** backup download is unchanged and still renders only when a real `legacy-v1-backup` record exists — nothing is fabricated for V2. The Inspector **Project** tab carries the same pair (`#project-file`) using design-system primitives; workspace layout, categories and the Inspector/Library structure are otherwise untouched. Relink controls are the existing ones.

## 7. New suite — `studio/test/task6a3a-project-io-e2e.mjs` (24 scenarios, 24/24)

Real App controls, real IndexedDB (`remain-studio-v2`), genuine ffmpeg-generated synthetic media, deterministic synchronization (write-id polling, debounce drain, seeded-state waits) rather than arbitrary delays, canonical JSON + persisted-state + SHA-256 Blob-hash + attachment-version assertions — never UI notices as sole evidence.

| brief item | scenario(s) |
| --- | --- |
| 1 valid V2 import | `valid-v2-import` |
| 2 valid V1 import + canonical migration | `v1-import-migration` |
| 3 malformed JSON rejection | `malformed-json` |
| 4 unsupported version rejection | `unsupported-version` |
| 5 invalid nested canonical data rejection | `invalid-nested-canonical` |
| 6 invalid import preserves project + media | all four rejection cases via `rejected()` (durable record deep-equal, blob keys/hashes equal, history intact, `role="alert"` error) |
| 7 export contains canonical version-2 data | `v2-export-content` (+ `assertPortable`) |
| 8 round-trip across all six templates | `roundtrip-templates` (classic, aurora, whisper, indie-rnb, hk97, web-match) |
| 9 sparse overrides + effect-slot semantics | `roundtrip-sparse-overrides` |
| 10 `hookEntrance` null vs explicit none | `hookentrance-null-vs-none` |
| 11 perspective, timed backgrounds, videoTrack geometry | `roundtrip-perspective-backgrounds` |
| 12 shared clip `mediaId` identity | `shared-clip-mediaid` |
| 13 attachment metadata tri-state | `attachment-tristate` |
| 14 missing media + explicit relink after import | `missing-media-relink` |
| 15 import while a local save is in flight | `import-while-save-in-flight` |
| 16 import while a media probe is outstanding | `import-after-clip-probe` |
| 17 import under genuine foreign-writer conflict | `import-under-foreign-writer-conflict` |
| 18 canonical duration despite shorter bound media | `canonical-duration-shorter-media` |
| 19 dormant background-video ownership safe | `dormant-background-video-safety` |
| 20 stale render-job identifier inert | `stale-render-job-inert` |
| extra | `oversize-file`, `forged-writeid`, `history-boundary`, `reimport-idempotent`, `inspector-project-controls` |

> **R4 reconciliation — items 13, 15, 16 and 19 were found insufficient by the independent acceptance (IA-05), and their mapping above is the original one.** Corrections and promotions in R4 (evidence `/home/kross/6a3a-r4-evidence/`):
> - **13** `attachment-tristate` — the suite's own **seed helper** contained a `?? null` that collapsed omitted keys before they could be observed; the engine and App preserved the tri-state all along. The fixture is corrected and the independent 11-fixture matrix is promoted to tracked coverage in the new `task6a3a-r4-e2e.mjs` (`tri-*`), asserting actual App import, immediate export, an unrelated edit, persisted JSON, the **raw IndexedDB structured-clone record** (own-property classification of omitted / own-`undefined` / own-`null` / named), reload and repeated import/export cycles — never loose null equality.
> - **15** `import-while-save-in-flight` — the original scenario did not prove a save was *actually outstanding* during the import. R4 rewrites it with a transaction hold barrier asserting `active === 1` and `expired === false` **during** the import, ordered durable commits `[…, 600, 300]` after release, and a reload checkpoint.
> - **16** `import-after-clip-probe` — the 2.5 s settle was not deterministic (see §14 limitation 1, now superseded). R4 replaces it with four deterministic **capture-phase probe holds** (`probe-audio/video/clips/relink` in `task6a3a-r4-e2e.mjs`) delivering a real browser metadata event only after the replacement commits, asserting the full ordering: metadata → callback pending → replacement import + commit → held event delivered → obsolete callback completes → URL revoked exactly once → durable state → reload.
> - **19** `dormant-background-video-safety` — reconciled: the accepted RA-01 durable/mixed suites cover the ownership guarantee; R4 adds `dormantBound` (defined empty `videoTrack`, missing-media presentation, manual relink, unrelated edit, Blob/version preservation, reload) to close the reporting gap without duplicating RA-01.
>
> No assertion, fixture or tolerance in the original 24 scenarios was weakened; `attachment-tristate`, `import-while-save-in-flight`, `import-after-clip-probe`, `canonical-duration-shorter-media`, `missing-media-relink`, `history-boundary` and `stale-render-job-inert` were corrected or strengthened in place (24/24 still pass).

Runs: `suite-run-1..4.log` (1–3 are the fixture corrections recorded in the progress notes; 4 and `task6a3a-project-io.log` are green, exit 0).

## 8. Round-trip fixtures and legitimate normalization

Fixtures built with the real schema modules: all six templates, a customized native style with mixed effect slots, a shared-source video track, perspective plus timed background windows, sparse `cue.styleOverride`, `hookEntrance: null` vs `{id:'none'}`, and attachment tri-state cases. Exported JSON is re-imported and compared against the re-imported canonical document; the exported text is accepted by the strict V2 validator; `reimport-idempotent` runs two export/import passes and asserts no accumulation of legacy fields and no change to canonical style semantics.

Two **documented, legitimate** normalizations (not silent drops):

1. **Attachment tri-state in the live map.** `editor-v2.mjs` never writes `project.media`, and `applySession` normalizes `?? null`, so the App cannot represent "absent": an omitted attachment and an explicit `null` both surface in the live record as `null`. The *portable file* keeps the distinction (`serializeProjectV2`), and the engine keeps its own semantics — `attachment-tristate` asserts the expected live map per case (`omitted`/`removed` → `{audio:null,video:null}`, `relinked` → `{audio:'alpha.wav',video:null}`).

   > **R4 correction (IA-05 fixture diagnosis).** The claim above overstates the normalization. The `?? null` was in the **6A.3-A suite's own seed helper**, not in the product: the raw IndexedDB structured-clone record produced by `buildSessionRecordV2` **does** distinguish own-`undefined` from own-`null` from a named string (`mediaTriState`/`projectMediaName`, `session-v2.mjs:132-152`; `undefined` = omitted, `null` = explicit removal, `string` = relinked filename). R4's `tri-*` matrix (11 fixtures in `task6a3a-r4-e2e.mjs`) classifies every key by own-property at the raw record — omitted keys stay absent, own-`undefined` stays own-`undefined`, explicit `null` stays `null`, named metadata stays a string — across import, export, unrelated edit, persist, reload and repeated cycles. The portable-file distinction was always kept; the live-map claim is corrected, and the empty portable media object normalizing to an absent container remains authorized serializer behavior.
2. **CAS baseline advance after a replacement.** A replacement marks the view touched, so R1's content early-out does not fire and the durable `writeId`/`attachmentVersions` baseline advances **by design**. Round-trip scenarios therefore assert durable **content** identity (`current.json` byte-equal, `project()` deep-equal, blob keys/hashes and attachment versions unchanged, no `clip:*` after a replacement) rather than `writeId` stability.

A migrated V1 document owns no `media` key at all (`'media' in json === false`) — asserted, not assumed.

## 9. Blob hashes and attachment versions (evidence excerpts)

- Audio `alpha.wav`: hash `33e872d0ddf49d1251d26454adbdc25cb59f5a16de51cc5bde017fc1d458aa4c`, version `6a3a:alpha.wav` — identical before and after import in `canonical-duration-shorter-media`; **no blob survives** the import (`blobKeys: []`).

  > **R4 correction.** The "identical before and after import" phrasing was inaccurate and is retracted: `canonical-duration-shorter-media` imports a document that **intentionally detaches media**, so the blob is pruned and its hash necessarily does not survive. What is preserved is the **canonical duration** (60 frames with a word starting past the bound media's end — unchanged across commit, export and reload, per the R3 fix), not the blob hash and not the attachment. The R4 rewrite of the scenario asserts `notDeepEqual(blobHashes)` + `blobKeys: []` explicitly, and separates the three contracts: canonical duration (document), playback projection (slider bound), attachment ownership (Blob/version lifecycle).
- Shared clip `shared-src` / `clip-a.mp4`: hash `3daf40cc588ea2989442c0bea5ae46420019598f7d4ec199e7192e4adbf4a6d3` — seeded version `6a3a:clip-a.mp4`, pruned to `blobKeys: []` by the import, and re-established by relink as a **fresh** attachment version (`6b2dab505de27ed36cbe5cb36a143974`) under the **same** `mediaId` (`missing-media-relink`, `shared-clip-mediaid`).
- Dormant background video `bg-alpha.mp4`: hash `5bf6854368f7bed2bbc4bf4f9af22b1b6b15e1c3f9f8a925ad489f4ac04da89e`, version `6a3a:bg-alpha.mp4` — filename metadata preserved through import (`media:{audio:'alpha.wav',video:'bg-alpha.mp4'}`) with `blobKeys: []`: names kept, bytes never invented, dormant ownership safe.
- Probe window (`import-after-clip-probe`): a real clip probe published `clip:1ba357dc3051115b8bcf59057ba381a5` (hash `3daf40cc…`, version `4207b851a4f9ec7a6b5e45aa5fa3932f`); after the import and a 2.5 s settle the durable record shows `blobKeys: []`, no late write, and no republished blob.

  > **R4 supersession.** The 2.5 s settle is a timing window, not a deterministic barrier — the scenario covered only the reachable window. R4 replaces it with capture-phase **probe holds** (`probe-audio`, `probe-video`, `probe-clips`, `probe-relink` in `task6a3a-r4-e2e.mjs`): a real browser `loadedmetadata` event is intercepted and delivered only after the replacement project imports and commits, then the full ordering, single URL revocation, zero post-commit `src` assignment on the revoked URL, durable state and reload are asserted with no fixed sleeps. See §14 limitation 1.
- Foreign-writer conflict (`import-under-foreign-writer-conflict`): the durable record after the latched conflict is unchanged by the import (`writeId` `2303846865-…` before and after), i.e. the import neither bypasses CAS nor steals the foreign winner's baseline.

## 10. Regression gates — commands and actual results (run from `remotion/`, sequential)

| gate | command | actual result | log |
| --- | --- | --- | --- |
| check | `npm run studio:check` | `tsc` clean; **394 tests / 394 pass / 0 fail** | `gate3-check.log` exit 0 (final tree) |
| build | `npm run studio:build` | `✓ built` | `build.log` exit 0 |
| unit | `node --test studio/test/session-v2.test.mjs` | **11/11** | `unit-session-v2.log` exit 0 |
| V2 browser | `node studio/test/session-v2-browser-e2e.mjs` | persistence, rollback isolation, retry quota, F5a CAS verified | `session-v2-browser.log` exit 0 |
| F5b browser | `node studio/test/session-v2-f5b-browser-e2e.mjs` | **8 isolated Chromium scenarios** passed | `session-v2-f5b-browser.log` exit 0 |
| 6A.1 editor | `node studio/test/task6a1-editor-e2e.mjs` | exit 0 (after adapting the two obsolete availability assertions) | `gate2-task6a1-editor.log` |
| 6A.2 App | `node studio/test/task6a2-session-app-e2e.mjs` | **11/11** | `gate2-task6a2-session-app.log` |
| R1 / R2 / R3 / R4 | `node studio/test/task6a2-r{1,2,3,4}-e2e.mjs` | **11/11 · 11/11 · 8/8 · 9/9** | `task6a2-r*.log` all exit 0 |
| **6A.3-A** | `node studio/test/task6a3a-project-io-e2e.mjs` | **24/24** | `task6a3a-project-io.log` exit 0 |
| media lifetime | `node /home/kross/6a2-reacceptance-evidence/life.mjs` | Undo/Redo, orphan-blob removal, URL revocation, reload, tab isolation, quota/relink verified | `life.log` exit 0 |
| RA-01 durable | `node /home/kross/r4-evidence/durable.mjs direct retry` | **2/2 passed** | `ra01-durable.log` |
| RA-01 mixed | `node /home/kross/6a2-reacceptance-evidence/mixed.mjs both emptyTrack background bothRetry` | **4/4 passed** | `ra01-mixed.log` |
| preview parity | `node studio/test/task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs …` | **12/12** at `maxChannelDelta=0` (Web Match tolerance 4) against the frozen pre-activation references | `gate2-parity.log` |

No `deadline.test.mjs` transient recurred. All browser gates ran sequentially; no dev-mode runs overlapped. The three historical adaptations are **selector/copy corrections only** — no behavioral assertion, tolerance or timeout budget was weakened:

- `task6a1-editor-e2e.mjs:39-41` — asserted `#project-file` is present and the MP4 deferral copy is shown, replacing the "file I/O unavailable" pair; `:244` comment clarified that the LRC path is a lyrics edit, not a project-file import.
- `task6a2-session-app-e2e.mjs:80-86` — asserted `#project-file` present, the library keeps its default `media` category (so `#lib-project-file` is not mounted), and **both** MP4 absence and exactly one `Lưu project` control. The last two are DOM-text counts, not role lookups: the Inspector keeps every tab panel mounted but un-laid-out until its tab is activated, so a role query reports `0` for a control that exists (verified empirically with `/home/kross/6a3a-evidence/probe-panel.mjs`). Expected values are unchanged (0 and 1).
- `task6a1-app-references.mjs:157-163` — the inverted "file import must be unavailable" claim was replaced by an assertion that the control is live **and** that the reference still comes from the seeded session restore (no `Đã nạp` notice). References were **not** regenerated.

`cross.mjs` (the historical 7/8 draft), `independent.mjs` and `idle.mjs` are **not** in §9's gate list and were deliberately not run as gates; the R4 report's documented `cross.mjs` null-vs-omitted draft failure is unaffected by this task (no engine change).

## 11. Changed-file inventory (complete)

```
M remotion/studio/App.tsx                                  (+76/−10)
M remotion/studio/components/LibraryDock.tsx              (+3/−3)
M remotion/studio/test/task6a1-app-references.mjs         (+5/−1)
M remotion/studio/test/task6a1-editor-e2e.mjs             (+4/−3)
M remotion/studio/test/task6a2-session-app-e2e.mjs        (+8/−4)
A remotion/studio/test/task6a3a-project-io-e2e.mjs        (new, 705 lines, 24 scenarios)
A docs/studio-v2-task-6a3a-report.md                     (this file, docs commit)
M docs/studio-v2-status.md                               (§18, docs commit)
```

No server, renderer, schema, migration, registry, resolver, template, session, web-match, font, export-pipeline or FFmpeg file changed.

## 12. Protected-engine verification

`/home/kross/6a3a-evidence/verify.sh` (logs `verify-precommit.log`, `verify-postcommit.log`) checks ancestry `319bb65 → fcb0174 → 9f13d07 → HEAD`, then `git diff --exit-code` over **22 literal protected paths** (`Scene.tsx`, `ComposableLyricLine.tsx`, `composable-motion.mjs`, `effect-registry.mjs`, `style-resolve.mjs`, `style-templates.mjs`, `project.mjs`, `project-v2.mjs`, `migrate-v1-to-v2.mjs`, `editor.mjs`, `editor-v2.mjs`, `session.mjs`, `session-v2.mjs`, `session-v2.d.mts`, `WebMatch.tsx`, `web-match.ts`, `assets`, `server.mjs`, `render-entry.tsx`, `master-avc.mjs`, `export`, `remotion/src`) for `fcb0174..HEAD`, `9f13d07..HEAD` and the working tree, plus `git diff --numstat 319bb65..HEAD` and a positive control so an empty result can never be vacuous.

- Pre-commit: all protected diffs empty; cumulative `319bb65..HEAD` over protected paths = **only `remotion/studio/session-v2.mjs` (+44/−1)**, the already-accepted F5b remediation; positive control `App.tsx` +475/−119, `LibraryDock.tsx` +23/−14.
- Post-commit: same result at `51c9a59` — **zero unauthorized protected change**, engine freeze intact.

No protected defect blocked file I/O, so no authorization request was needed and nothing was fixed in place.

## 13. Acceptance gates

| gate | result | basis |
| --- | --- | --- |
| G01 repository identity + starting checkpoint | **PASS** | branch/HEAD/ancestry/clean tree verified before any edit; `verify.sh` |
| G02 valid V1 and V2 import | **PASS** | `valid-v2-import`, `v1-import-migration` |
| G03 invalid imports preserve editor + media state | **PASS** | `rejected()` across `malformed-json`, `unsupported-version`, `invalid-nested-canonical`, `oversize-file` |
| G04 canonical V2 JSON export | **PASS** | `v2-export-content` + `assertPortable` |
| G05 six templates round-trip | **PASS** | `roundtrip-templates` |
| G06 sparse overrides + canonical style semantics | **PASS** | `roundtrip-sparse-overrides`, `hookentrance-null-vs-none`, `reimport-idempotent` |
| G07 attachment tri-state + `mediaId` identity | **PASS** | `attachment-tristate`, `shared-clip-mediaid`, `missing-media-relink` |
| G08 missing-media feedback + relink | **PASS** | `missing-media-relink` (real relink control, fresh attachment version, same `mediaId`) |
| G09 import lifecycle, queued saves, CAS ownership | **PASS** | `import-while-save-in-flight`, `import-after-clip-probe`, `import-under-foreign-writer-conflict`, `forged-writeid`, `stale-render-job-inert` |
| G10 RA-01 and F5b guarantees preserved | **PASS** | RA-01 durable 2/2, mixed 4/4, F5b 8/8, R4 9/9, `dormant-background-video-safety` |
| G11 existing regression gates pass | **PASS** | §10 table — every gate exit 0 on the final tree |
| G12 actual App preview parity | **PASS** | 12/12 `maxChannelDelta=0` vs frozen pre-activation references |
| G13 protected-engine freeze | **PASS** | §12 post-commit verification |
| G14 MP4 export + render-job restoration disabled | **PASS** | `V1_LEGACY_UI_ENABLED=false`; topbar hint asserted in all 24 opens; `Xuất MP4` absent from the DOM; `stale-render-job-inert` |
| G15 documentation + evidence complete | **PASS** | this report, status §18, `/home/kross/6a3a-evidence/` |

## 14. Limitations (reported honestly)

1. **"Genuinely outstanding probe at import time" is not deterministically reachable from Playwright.** `import-after-clip-probe` completes a real probe, imports, settles 2.5 s, then asserts no late write and no republished blob. The product-side guarantee is the generation guard (`uploadSeq`, `projectGeneration`) bumped by `invalidateSessionWork()`; the test covers the reachable window only.

   > **R4 supersession.** No longer accurate: a capture-phase `loadedmetadata` hold makes the outstanding-probe window deterministic without production hooks — the event is intercepted at the element and delivered only after the replacement commits. Covered by `probe-audio/video/clips/relink` in `task6a3a-r4-e2e.mjs` (17 scenarios incl. `tri-*`, `dormantBound`, `shortMedia`), all passing. The original scenario remains in the tracked suite unchanged.
2. **Attachment "absent" is not representable in the live App record** (§8.1) — a pre-existing engine/App normalization, documented rather than changed, because `editor-v2.mjs` and `session-v2.mjs` are protected.

   > **R4 narrowing.** The `?? null` normalization was in the suite's seed helper, not the product (§8.1 correction). The raw structured-clone record distinguishes own-`undefined` / own-`null` / named string and is asserted by own-property classification in the `tri-*` matrix. What remains true and protected: the canonical serializer omits `undefined` keys from JSON (portable files cannot carry own-`undefined`), and `editor-v2.mjs` never writes `project.media` — so the *in-memory editor document* is not the tri-state carrier; the session record is.
3. **Deferred historical coverage:** `session-edge-e2e`, `workspace-shell-e2e`, `media-e2e`, `session-e2e`, `library-e2e`, `legacy-media-e2e`, `perspective-studio-e2e` and the MP4-dependent suites remain untouched and were **not** run as gates here; most still need MP4/render work or V1-selector adaptation in 6A.3-B. They were left byte-identical, and the recorded Linux `perspective-studio-e2e` ink-shift baseline failure was not reached.
4. `deadline.test.mjs` transient did not recur in this run (no engine change).

## 15. Task 6A.3-B handoff

- **Still disabled and untouched:** MP4 export, the export dialog, `resumeRenderJob`, render-API integration, and the V1 effect editor (`V1_LEGACY_UI_ENABLED`, `App.tsx:134`; render-job gating per R3/S10).
- **What 6A.3-B inherits:** `saveProjectV2`/`loadProjectV2` and the `V2_PROJECT_FILE_IO_ENABLED` gate; the `#project-file` / `#lib-project-file` controls; the topbar hint copy at `App.tsx:1719` that must be replaced when export lands; the 24-scenario suite as the file-I/O regression baseline; and the three adapted historical assertions, which now encode "file I/O live, MP4 absent" and will need the inverse flip for the MP4 half.
- **Do not** re-open the R1/R2/R3/R4 invariants, the CAS ownership rules, the tri-state attachment semantics or the `mediaId` identity rules — they are asserted by the passing gates above.
- **Stop state:** local commits only; nothing pushed, merged or deployed; no real user session or browser storage touched; no production service, other worktree, or T3/inference configuration modified.