# REMAIN Studio V2 — Phase 1B.2 Implementation Plan (Isolated V2 IndexedDB Storage & V2 Undo/Redo)

> **Scope:** Phase 1B.2 ONLY. Implement isolated V2 IndexedDB persistence (`remain-studio-v2`), crash/quota-safe first-run migration from legacy `remain-studio`, pre-migration V1 backup retention, and V2 Undo/Redo history covering `style` and per-cue `styleOverride`, without activating the V2 UI or replacing V1 `session.mjs`/`editor.mjs` callers prematurely.

---

## 1. Deliverables & File Inventory

1. **`remotion/studio/editor-v2.mjs` + `editor-v2.d.mts`** (pure Undo/Redo & V2 file serialization bridge):
   - Snapshot shape: `{ cues, style, videoTrack?, backgroundEffects? }` (`HISTORY_LIMIT = 100`).
   - `createEditorV2({ cues, style, videoTrack, backgroundEffects })`, `editorReducerV2`, `canUndoV2`, `canRedoV2` — commits to any lane (`cues`, `style`, `videoTrack`, `backgroundEffects`) push a clean immutable snapshot and preserve other lanes.
   - `parseAnyProjectFile(text)`: detects version (`1` vs `2`) via `detectProjectFileVersion`; opens `version: 2` directly via `parseProjectFileV2`, or runs one-way `migrateV1ToV2(text)` returning `{ project, v1BackupSnapshot, warnings, migratedFromVersion: 1 }` without mutating input files.
2. **`remotion/studio/session-v2.mjs` + `session-v2.d.mts`** (pure IndexedDB storage + migration against `fake-indexeddb` & browser IndexedDB):
   - Isolated constants: `DB_NAME_V2 = 'remain-studio-v2'`, `DB_VERSION_V2 = 1`, `SESSION_STORE = 'session'`, `MEDIA_STORE = 'media'`, `SESSION_KEY = 'current'`, `BACKUP_KEY = 'legacy-v1-backup'`, `MIGRATION_META_KEY = 'migration-meta'`.
   - Same compare-and-swap `expectedWriteId`, attachment version deduplication, clip orphan reaping, and `QuotaExceededError` metadata-only fallback pattern as `session.mjs`, serialized strictly via `serializeProjectV2`.
   - **`importV1SessionIfNeeded({ indexedDB, v2Db })`** (read-only, idempotent, retry-safe, quota-safe):
     1. Inspects `v2Db` first: if `SESSION_KEY` or completed `MIGRATION_META_KEY` already exists, returns `{ status: 'already-initialized' }` without reading or writing `remain-studio`.
     2. Safely checks whether legacy `remain-studio` exists (`indexedDB.databases()` when available; otherwise opens `remain-studio` and aborts inside `onupgradeneeded` if `remain-studio` did not yet exist so opening never creates a blank V1 database).
     3. Reads legacy `remain-studio` strictly with `'readonly'` transactions (zero deletes, zero orphan pruning, zero writes on `remain-studio`).
     4. Parses & migrates legacy JSON record with `migrateV1ToV2(legacyRecord.json)`:
        - Preserves raw legacy JSON string + timestamp under `BACKUP_KEY` (`legacy-v1-backup`) in `v2Db`.
        - Copies `audio`, `video`, and referenced `clip:<mediaId>` blobs atomically into `v2Db`'s `MEDIA_STORE`.
        - On `QuotaExceededError`, retries metadata + `legacy-v1-backup` + migrated V2 JSON save without blobs, keeping original `media` filenames (NEVER silently setting `null`), returning `quotaExceeded: true` and `missingMediaIds` so Studio shows an explicit relink notice.
     5. Writes V2 session + backup + migration marker in one single atomic V2 IndexedDB transaction so crash/reload mid-flight either leaves V2 clean for retry or finishes completely.
     6. Exposes `readLegacyV1Backup(v2Db)` for user download/recovery (Phase 5 UI).
3. **Tests (`remotion/studio/test/`):**
   - `editor-v2.test.mjs`: Undo/Redo across mixed `style`, `cue.styleOverride`, `cues`, `videoTrack`, `backgroundEffects` edits; `parseAnyProjectFile` handling V1->V2 migration + backup vs native V2 load vs unsupported version rejection.
   - `session-v2.test.mjs` (`fake-indexeddb`):
     - Clean isolated `remain-studio-v2` read/write round-trip.
     - V1->V2 first-run migration preserves `legacy-v1-backup`, copies media/clip blobs, and leaves `remain-studio` 100% byte-for-byte unchanged (`readonly` verification).
     - Simulated V1 rollback (opening, mutating, and pruning `remain-studio` after V2 migration) leaves `remain-studio-v2` completely unaffected.
     - Idempotency on reload & retry after simulated mid-flight transaction abort.
     - `QuotaExceededError` graceful downgrade preserves V2 JSON, V1 backup, and filename relink state without `null`-erasing missing media.

---

## 2. Explicit Stop & Safety Rules for Phase 1B.2
- Never delete, overwrite, upgrade, or prune `remain-studio` (V1 DB) during migration.
- Never wire `session-v2.mjs` or `editor-v2.mjs` into `App.tsx`, `Scene.tsx`, or `server.mjs` until authorized in Phase 2A / 4 integration.
- Re-verify all baseline tests + Phase 1A + Phase 1B.1 + Phase 1B.2 tests (`npm run studio:check && npm run studio:build`) before finishing.
