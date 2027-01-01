# REMAIN Studio V2 — Phase 6A Plan (Runtime Activation Checkpoints)

> **Prerequisite:** Phase 5 complete (implementation `771f460acececb47771277502c02f946da6250a6`, report in [studio-v2-phase-5-report.md](./studio-v2-phase-5-report.md)). Phase 6A requires explicit authorization before implementation begins. This is the **only** authorized place where the canonical V2 editor state, session migration, and V2 render path may be activated; until then the engine feature freeze holds and the V1 runtime stays authoritative.

---

## 6A.1 — Canonical Editor Integration (complete)

Verified and committed in `7a55be39e33490a8af594df67cd44ee76848b1b0`; see the [verification and handoff](./studio-v2-task-6a1-report.md). This is a development-only checkpoint, not runtime or session activation for ordinary users.

Use the real Studio workspace and its existing five Inspector tabs, Library and Timeline with `createEditorV2` / `editorReducerV2` as the only project history owner. Build the demo directly from demo cues and `cloneTemplateStyle`; no V1-shaped intermediary, shadow fields or repeated migration. Keep blobs outside snapshots. Preserve stable clip and media IDs, sparse `styleOverride`, and full edited cue/word timing when the playable window is shorter.

- Library template application initializes explicit V2 style fields and preserves line overrides. Only `templateId` is metadata-only (including the customized badge through `isTemplateCustomized`). Rendering reads explicit style and dispatches Web Match by strategy, not by template name.
- Library and Inspector use registry-backed typed slots and `resolveCueStyle`. Different IDs replace atomically; the same ID inherits omitted parameters. `undefined` inherits, `{ id: 'none' }` disables animation, and `hookEntrance: null` falls back to ordinary entrance on hook cues. Stage remains project-only.
- Keep timed `backgroundEffects` as independent timeline windows, not as replacements for project `backgroundDefaults`.
- Pass canonical V2 preview props to the protected Scene version dispatch. Verify the actual workspace against the twelve genuine pre-activation V1 references, without changing native zero or Web Match four-channel tolerances.
- The temporary path is the isolated loopback Vite development workspace with `?task6a1=1`. Tests can supply an already-canonical fixture before startup. In this path, file import/export, MP4, migration and autosave are unavailable. Ordinary V1 startup is unchanged. Delete the query, synthetic seed and dual startup selection as part of separately authorized 6A.2, not now.

## 6A.2 — Session Activation and Migration (pending authorization; not started)

Make V2 the single runtime only after 6A.2 authorization. Retain the shared editor/workspace, remove temporary dev activation wiring, and keep a private fixture-injection seam in the test harness rather than a public startup API. Project file import/export and MP4 stay disabled until 6A.3.

### Session migration (gated, one-way)

- Activation gate: on first V2-runtime launch, detect a V1 session (`remain-studio` DB) with no V2 record; show a one-time confirmation (Vietnamese copy) before running `migrateV1SessionToV2` (`session-v2.mjs`). No silent migration. Declining writes neither database and re-prompts on the next launch.
- Migration invariants (already implemented in Phase 1B.2 and unit/e2e-tested — activation must not weaken them): read-only against V1, retry-safe, idempotent, quota-safe, archives `legacy-v1-backup`, never deletes V1 data.
- `MIGRATION_STATE_KEY` drives resume-after-failure; after failure the app may show a temporary in-memory V2 demo, but must not persist it over the migration gate. Retry on next launch.
- Post-migration, the Project category may offer the **V1 backup export** (download the archived `legacy-v1-backup` as JSON, clearly labeled) — this is the only point where that affordance becomes truthful. Before migration completes, it stays absent (Phase 5 behavior).

### Persistence

- `saveSessionV2`/`loadSessionV2` become the only session path; media tri-state (`undefined` = omitted, `null` = removed, `string` = relinked filename) is preserved exactly.
- Do not autosave (including immediate writes and unload/visibility flush) before bootstrap and migration decisions are settled. Autosave cadence and the `expectedWriteId` CAS pattern carry over; quota exhaustion shows `QUOTA_NOTICE_V2` and degrades to media-omitted persistence (project JSON still saved).
- Layout prefs stay in `remain-studio:layout:v2` (UI-only); project/media data never enters them. The optional persisted Library category (if added) rides here as a validated UI preference.
- `session.mjs` (V1) remains in the bundle read-only for the migration path and backup archive; nothing writes to it after activation.

### Missing-media recovery

- V2 keeps blobs keyed by stable media identity. Relink (`chooseClips`, per-source inputs) targets that same `mediaId`; never generate a new identity from a filename. Split segments keep distinct clip IDs but share the source identity.
- Missing-media indicators (topbar, Library dock Media/Project categories, video-track rows) read the V2 tri-state: relinkable ids show "Chọn lại"; removed (`null`) entries disappear from indicators; omitted (`undefined`) never claims recovery.
- Export stays disabled while any referenced media is missing (existing `Xuất MP4` gating), re-enabled after relink — behavior contract, new state source.

### Undo/redo on session restoration

- Topbar "Hoàn tác"/"Lặp lại" wire to `canUndoV2`/`canRedoV2` + `editorReducerV2` history actions; keyboard Space/T guards and input-focus exemptions unchanged.
- Undo/redo covers the same gesture surface as V1 (lyrics edits, slot changes, clip ops, attachments) because the reducer is the only mutation path; live gesture coalescing follows the V1 commit granularity (one history entry per committed gesture, not per frame).

### Preview regression gate

- The preview `Player` keeps its node (no remount across the switch); `Scene.tsx` already dispatches V1/V2 internally (Phase 2A) — activation means App passes the V2 project + resolved props so `ComposableLyricLine` renders native templates, and `WebMatch` renders via the existing iframe strategy.
- Parity bar: for the six bundled templates and the demo project, V2 preview frames must match the accepted Phase 4/5 preview captures within the existing isolation tolerances (`preview-isolation-e2e` fixtures + refs); any drift is a blocker, not a tolerance change.
- Fonts remain self-hosted and registered before frame 0; karaoke wipe, perspective matrix, and attachment-to-clip rendering carry over via the V2 schema fields.

## 6A.3 — Import, Export and Integration Acceptance (separate authorization)

- **Import:** `parseAnyProjectFile` dispatches by version: V1 files migrate in memory once, while V2 files parse directly against the strict V2 schema. File import is not session migration; invalid files surface the existing error path with the strict `validateProjectV2` boundary messages.
- **Export:** "Lưu project" emits `serializeProjectV2` v2 JSON — file JSON preserves filename metadata with its omitted/removed/relink tri-state but never embeds binary media or object URLs (`MAX_PROJECT_FILE_BYTES` applies). Exported v2 files re-import losslessly (round-trip test).
- Server boundary unchanged: `validateProjectV2` remains the strict gate; the server never relies on client normalization.

### Strict render-request construction

- The render request carries the V2 project JSON **without the top-level `media` field** plus media as separate multipart parts (audio/video/clip blobs), exactly as today's `/api/render` contract; the client builds the request from `toProjectV2(state)` + the live media store, never from an exported file.
- `StudioClip` props are constructed server-side from the validated V2 project + uploaded media; `master-avc.mjs` BT.709 validation, the FFmpeg master pipeline, cancellation/deadlines, single render slot, atomic publication, and one-time download ownership are **untouched** (protected).
- `gpu=1` flag passthrough and same-origin render checks unchanged.

### Integration verification

- Unit: `editor-v2`/`session-v2`/`project-v2`/`migrate` suites already exist — extend only for activation-specific seams (bootstrap mapping, template→slot writes).
- New e2e: activation suite (migration gate accept/decline/retry, backup export appears only post-migration, undo/redo across slot edits, missing-media relink, V2 export→import round-trip, render request contains no media field) + extend `library-e2e` for slot-backed template/effect application.
- Full existing matrix re-run (all `*-e2e`, `studio:check`, `studio:build`); `preview-isolation-e2e` fixtures vs Phase 5 refs must stay within tolerance; `perspective-studio-e2e` Linux baseline failure carried as recorded.
- Live spot-checks: `whisper-live`, `drift-only-live`, `web-match-live` (preview-only mode) to prove renderer parity through the V2 path.

## Out of scope for 6A

- Contextual composable Inspector UI redesign — **Phase 6B**. The five-tab Inspector keeps its structure; only its data source changes.
- Timeline engine polish, waveform internals, final 1080p master verification — Phase 7.
- Any change to the protected export pipeline, schema, registry, resolvers, migration logic, session V2 persistence, or web-match runtime — these are activated as-is; if activation reveals a defect in a protected module, it is a stop-and-report, not a fix-in-place.

## Rollback

6A.1 can be reverted without touching either database. For a separately authorized activation, keep a reversible commit range on `studio-v2-opencut-ui`. Because migration is one-way per browser profile, rollback guidance must ship with the phase: a user who migrated keeps their V2 session (V1 data remains archived and untouched); reverting the app restores the V1 runtime against the still-present V1 database. No production data or deployment is affected at any point.