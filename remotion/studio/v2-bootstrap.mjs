/**
 * Task 6A.2 — ordinary-runtime V2 session bootstrap coordinator.
 *
 * This module adds no storage behavior of its own: every read and write goes through
 * the accepted F5b algorithms exported by `session-v2.mjs` (`loadSessionV2`,
 * `readMigrationState`, `readLegacyV1Backup`, `openStudioDbV2`, `migrateV1SessionToV2`,
 * `openExistingV1DbReadOnly`). It only fixes the ORDER in which those are consulted:
 *
 *  1. An existing V2 session is authoritative and is read first, so legacy V1 data can
 *     never be imported over a live V2 session.
 *  2. A terminal migration marker with no V2 session (`reset-cleared`,
 *     `no-legacy-session`, `completed`, `completed-metadata-only`) means the legacy
 *     decision was already made — legacy data is never resurrected.
 *  3. An undecided profile with a real V1 session record needs explicit consent; this
 *     module returns `consent` and writes nothing on the user's behalf.
 *  4. An undecided profile with no V1 session records `no-legacy-session` through the
 *     accepted migration algorithm's own CAS-guarded path, so later launches stop
 *     re-probing legacy storage.
 *  5. Failures are surfaced, not swallowed: the caller keeps every autosave path
 *     disabled and offers a retry rather than persisting a demo project over a pending
 *     migration.
 */
import { SESSION_KEY as V1_SESSION_KEY, SESSION_STORE as V1_SESSION_STORE } from './session.mjs';
import {
  loadSessionV2,
  migrateV1SessionToV2,
  openExistingV1DbReadOnly,
  openStudioDbV2,
  readLegacyV1Backup,
  readMigrationState,
} from './session-v2.mjs';

/** Bootstrap lifecycle states consumed by `App.tsx`. */
export const BOOTSTRAP_LOADING = 'loading';
export const BOOTSTRAP_CONSENT = 'consent';
export const BOOTSTRAP_MIGRATING = 'migrating';
export const BOOTSTRAP_READY = 'ready';
export const BOOTSTRAP_FAILED = 'failed';

/** `migration-state` values that settle the legacy decision without a V2 session. */
export const TERMINAL_MIGRATION_STATES = new Set([
  'reset-cleared',
  'no-legacy-session',
  'completed',
  'completed-metadata-only',
]);

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(request.error ?? new Error('Yêu cầu IndexedDB bị chặn.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Giao dịch IndexedDB bị hủy.'));
    transaction.onerror = () => reject(transaction.error);
  });
}

/**
 * Strictly read-only: does legacy `remain-studio` hold a real session record?
 * Mirrors `readV1SnapshotReadOnly`'s own guard (`typeof record.json === 'string'`) so a
 * version-only or empty legacy database is treated as "no legacy session". The probe
 * never creates or upgrades `remain-studio`, and always closes it.
 */
export async function hasLegacyV1Session(indexedDB = globalThis.indexedDB) {
  if (!indexedDB) {
    return false;
  }
  const db = await openExistingV1DbReadOnly(indexedDB);
  if (!db) {
    return false;
  }
  try {
    if (!db.objectStoreNames.contains(V1_SESSION_STORE)) {
      return false;
    }
    const transaction = db.transaction([V1_SESSION_STORE], 'readonly');
    const record = await requestValue(
      transaction.objectStore(V1_SESSION_STORE).get(V1_SESSION_KEY),
    );
    await transactionDone(transaction);
    return typeof record?.json === 'string';
  } finally {
    db.close();
  }
}

async function describe(db) {
  const [migration, backup] = await Promise.all([readMigrationState(db), readLegacyV1Backup(db)]);
  return { migration, hasBackup: Boolean(backup) };
}

/**
 * Opens `remain-studio-v2` and resolves the ordinary startup state. The caller owns the
 * returned `db` and must close it; on failure the db is already closed here.
 */
export async function bootstrapV2Session({ indexedDB = globalThis.indexedDB } = {}) {
  const db = await openStudioDbV2(indexedDB);
  try {
    const snapshot = await loadSessionV2(db, { pruneOrphans: true });
    if (snapshot) {
      const { migration, hasBackup } = await describe(db);
      return { db, state: BOOTSTRAP_READY, snapshot, migration, hasBackup };
    }

    const migration = await readMigrationState(db);
    if (TERMINAL_MIGRATION_STATES.has(migration?.status)) {
      const { hasBackup } = await describe(db);
      return { db, state: BOOTSTRAP_READY, snapshot: null, migration, hasBackup };
    }

    const { hasBackup } = await describe(db);
    if (await hasLegacyV1Session(indexedDB)) {
      return { db, state: BOOTSTRAP_CONSENT, snapshot: null, migration, hasBackup };
    }

    // Record the no-legacy decision through the engine's CAS path, without giving
    // that invocation access to V1. The earlier discovery is not import consent.
    const noLegacyAccess = { databases: async () => [] };
    const outcome = await migrateV1SessionToV2({ indexedDB: noLegacyAccess, v2Db: db });
    const settled = await loadSessionV2(db, { pruneOrphans: true });
    return {
      db,
      state: BOOTSTRAP_READY,
      snapshot: settled,
      migration: outcome?.migrationState ?? (await readMigrationState(db)),
      hasBackup,
      migrationOutcome: outcome,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Runs the accepted first-run migration (consent granted, or a retry). Reads back the
 * settled V2 session so the caller can hand the real record to `App.tsx`.
 */
export async function runV1Migration({
  indexedDB = globalThis.indexedDB,
  v2Db,
  allowMediaRetry = false,
  expectedRetryWriteId,
  estimateQuota,
  hooks,
}) {
  const outcome = await migrateV1SessionToV2({
    indexedDB,
    v2Db,
    allowMediaRetry,
    expectedRetryWriteId,
    estimateQuota,
    hooks,
  });
  try {
    const snapshot = await loadSessionV2(v2Db);
    const [migration, backup] = await Promise.all([
      readMigrationState(v2Db),
      readLegacyV1Backup(v2Db),
    ]);
    return { outcome, snapshot, migration, hasBackup: Boolean(backup), readbackFailed: false };
  } catch {
    // The transaction may already be durable. Give the caller its true outcome
    // but no snapshot/ownership handoff until storage can be read again.
    return { outcome, readbackFailed: true };
  }
}