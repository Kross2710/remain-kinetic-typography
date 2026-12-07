# REMAIN Studio V2 — Phase 6A Plan (Runtime Activation Checkpoint)

> **Prerequisite:** Phase 5 complete (implementation `771f460acececb47771277502c02f946da6250a6`, report in [studio-v2-phase-5-report.md](./studio-v2-phase-5-report.md)). Phase 6A requires explicit authorization before implementation begins. This is the **only** authorized place where the canonical V2 editor state, session migration, and V2 render path may be activated; until then the engine feature freeze holds and the V1 runtime stays authoritative.

---

## 1. Objective

Switch the running Studio app from the V1 runtime (`editor.mjs` + `session.mjs` + `PRESETS`) to the canonical V2 runtime (`editor-v2.mjs` + `session-v2.mjs` + typed effect slots resolved by `style-resolve.mjs`) **without touching the protected export pipeline**. The Phase 5 Library dock, the existing five-tab Inspector, and the Timeline keep working; their data sources change underneath, not their contracts. Phase 6B (contextual composable Inspector UI) stays separate and after 6A.

## 2. Canonical Editor State

- Replace `useReducer(studioEdit, demoCues)` in `App.tsx` with `createEditorV2`/`editorReducerV2` (`editor-v2.mjs`) as the single history owner: `HISTORY_LIMIT = 100`, deeply frozen snapshots, reducer-only mutation.
- State shape migration map (V1 → V2), applied in `App.tsx` bootstrap only:
  - cues: per-word timing arrays → V2 cue structures (`toProjectV2` is the reference serializer);
  - project-level `effect: PRESETS.*` → typed effect slots (`{id:'none'}`/`null` disables; same-id overrides inherit omitted params);
  - `backgroundEffects` array → V2 background slot + `backgroundDefaults`;
  - perspective/video track/attachments carry over unchanged (already version-agnostic in the V2 schema).
- **Resolution stays single-sourced:** preview and Inspector both consume `resolveCueStyle()`; no re-implementation in either place. `evaluateStyleDiagnostics`/`DIAGNOSTIC_CODES` surface compatibility errors in the existing Inspector effect tab (UI copy unchanged in language).
- Demo/first-run state: fresh visitors start from an empty V2 project seeded from the demo LRC via `migrate`-free direct construction (no fake V1 record).
- Template semantics flip: the Phase 5 template cards now write **explicit V2 config fields** through the slots (never `templateId` — templates stay metadata-only badges); Web Match remains the separate rendering strategy. The preview-only effect catalog groups gain real Apply affordances **only** where the typed slot exists; anything still unsupported keeps its preview-only state.

## 3. Session Migration (gated, one-way)

- Activation gate: on first V2-runtime launch, detect a V1 session (`remain-studio` DB) with no V2 record; show a one-time confirmation (Vietnamese copy) before running `migrateV1SessionToV2` (`session-v2.mjs`). No silent migration; declining keeps the V1 session untouched and re-prompts on next launch.
- Migration invariants (already implemented in Phase 1B.2 and unit/e2e-tested — activation must not weaken them): read-only against V1, retry-safe, idempotent, quota-safe, archives `legacy-v1-backup`, never deletes V1 data.
- `MIGRATION_STATE_KEY` drives resume-after-failure; a failed migration leaves the app on a clean V2 first-run state and retries on next launch.
- Post-migration, the Project category may offer the **V1 backup export** (download the archived `legacy-v1-backup` as JSON, clearly labeled) — this is the only point where that affordance becomes truthful. Before migration completes, it stays absent (Phase 5 behavior).

## 4. Persistence

- `saveSessionV2`/`loadSessionV2` become the only session path; media tri-state (`undefined` = omitted, `null` = removed, `string` = relinked filename) is preserved exactly.
- Autosave cadence and the `expectedWriteId` CAS pattern carry over; quota exhaustion shows `QUOTA_NOTICE_V2` and degrades to media-omitted persistence (project JSON still saved).
- Layout prefs stay in `remain-studio:layout:v2` (UI-only); project/media data never enters them. The optional persisted Library category (if added) rides here as a validated UI preference.
- `session.mjs` (V1) remains in the bundle read-only for the migration path and backup archive; nothing writes to it after activation.

## 5. Missing-Media Recovery

- V2 media store keeps blobs per media id; the existing relink flow (`chooseClips`, per-source file inputs) binds to V2 ids instead of V1 `mediaId` strings.
- Missing-media indicators (topbar, Library dock Media/Project categories, video-track rows) read the V2 tri-state: relinkable ids show "Chọn lại"; removed (`null`) entries disappear from indicators; omitted (`undefined`) never claims recovery.
- Export stays disabled while any referenced media is missing (existing `Xuất MP4` gating), re-enabled after relink — behavior contract, new state source.

## 6. Undo/Redo

- Topbar "Hoàn tác"/"Lặp lại" wire to `canUndoV2`/`canRedoV2` + `editorReducerV2` history actions; keyboard Space/T guards and input-focus exemptions unchanged.
- Undo/redo covers the same gesture surface as V1 (lyrics edits, slot changes, clip ops, attachments) because the reducer is the only mutation path; live gesture coalescing follows the V1 commit granularity (one history entry per committed gesture, not per frame).

## 7. Preview Props

- The preview `Player` keeps its node (no remount across the switch); `Scene.tsx` already dispatches V1/V2 internally (Phase 2A) — activation means App passes the V2 project + resolved props so `ComposableLyricLine` renders native templates, and `WebMatch` renders via the existing iframe strategy.
- Parity bar: for the six bundled templates and the demo project, V2 preview frames must match the accepted Phase 4/5 preview captures within the existing isolation tolerances (`preview-isolation-e2e` fixtures + refs); any drift is a blocker, not a tolerance change.
- Fonts remain self-hosted and registered before frame 0; karaoke wipe, perspective matrix, and attachment-to-clip rendering carry over via the V2 schema fields.

## 8. Import/Export

- **Import:** `parseProjectFileV2`/`detectProjectFileVersion` accept v1 and v2 files; v1 files migrate in-memory through `migrate-v1-to-v2.mjs` at load (one-way, never downgrade) and land as a V2 session; invalid files surface the existing error path with the strict `validateProjectV2` boundary messages.
- **Export:** "Lưu project" emits `serializeProjectV2` v2 JSON — **the file never embeds media** (`serializeProjectV2` strips it; `MAX_PROJECT_FILE_BYTES` applies). Exported v2 files re-import losslessly (round-trip test).
- Server boundary unchanged: `validateProjectV2` remains the strict gate; the server never relies on client normalization.

## 9. Strict Render-Request Construction (no file-level media field)

- The render request carries the V2 project JSON **without any media field** plus media as separate multipart parts (audio/video/clip blobs), exactly as today's `/api/render` contract; the client builds the request from `toProjectV2(state)` + the live media store, never from an exported file.
- `StudioClip` props are constructed server-side from the validated V2 project + uploaded media; `master-avc.mjs` BT.709 validation, the FFmpeg master pipeline, cancellation/deadlines, single render slot, atomic publication, and one-time download ownership are **untouched** (protected).
- `gpu=1` flag passthrough and same-origin render checks unchanged.

## 10. Test & Verification Plan

- Unit: `editor-v2`/`session-v2`/`project-v2`/`migrate` suites already exist — extend only for activation-specific seams (bootstrap mapping, template→slot writes).
- New e2e: activation suite (migration gate accept/decline/retry, backup export appears only post-migration, undo/redo across slot edits, missing-media relink, V2 export→import round-trip, render request contains no media field) + extend `library-e2e` for slot-backed template/effect application.
- Full existing matrix re-run (all `*-e2e`, `studio:check`, `studio:build`); `preview-isolation-e2e` fixtures vs Phase 5 refs must stay within tolerance; `perspective-studio-e2e` Linux baseline failure carried as recorded.
- Live spot-checks: `whisper-live`, `drift-only-live`, `web-match-live` (preview-only mode) to prove renderer parity through the V2 path.

## 11. Out of Scope (6A)

- Contextual composable Inspector UI redesign — **Phase 6B**. The five-tab Inspector keeps its structure; only its data source changes.
- Timeline engine polish, waveform internals, final 1080p master verification — Phase 7.
- Any change to the protected export pipeline, schema, registry, resolvers, migration logic, session V2 persistence, or web-match runtime — these are activated as-is; if activation reveals a defect in a protected module, it is a stop-and-report, not a fix-in-place.

## 12. Rollback

Single reversible commit range on `studio-v2-opencut-ui`. Because migration is one-way per browser profile, rollback guidance must ship with the phase: a user who migrated keeps their V2 session (V1 data remains archived and untouched); reverting the app restores the V1 runtime against the still-present V1 database. No production data or deployment is affected at any point.