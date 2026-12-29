/**
 * Isolated IndexedDB V2 session persistence (`remain-studio-v2`, v1) and pure,
 * strictly read-only, crash/concurrency/quota-safe first-run V1->V2 import.
 *
 * Guarantees:
 * - Never writes, upgrades, creates, or prunes legacy `remain-studio`.
 * - Preserves tri-state media (`undefined` omitted, `null` removed, `string` relink).
 * - Preserves `legacy-v1-backup` and filename metadata on quota fallbacks.
 * - Uses in-transaction IndexedDB CAS rechecks rather than in-memory locks.
 */

import { isPlainObject } from './effect-registry.mjs';
import { migrateV1ToV2 } from './migrate-v1-to-v2.mjs';
import { parseProjectFileV2, serializeProjectV2 } from './project-v2.mjs';
import {
  MEDIA_KEYS,
  MEDIA_KINDS,
  DB_NAME as V1_DB_NAME,
  MEDIA_STORE as V1_MEDIA_STORE,
  SESSION_KEY as V1_SESSION_KEY,
  SESSION_STORE as V1_SESSION_STORE,
} from './session.mjs';

export const DB_NAME_V2 = 'remain-studio-v2';
export const DB_VERSION_V2 = 1;
export const SESSION_STORE_V2 = 'session';
export const MEDIA_STORE_V2 = 'media';
export const SESSION_KEY_V2 = 'current';
export const LEGACY_V1_BACKUP_KEY = 'legacy-v1-backup';
export const MIGRATION_STATE_KEY = 'migration-state';
export const SESSION_VERSION_V2 = 2;
export const JOB_KEY_V2 = 'remain-studio-v2-job-id';
export const QUOTA_NOTICE_V2 =
  'Không lưu được media V2 (vượt hạn mức trình duyệt). Project V2 và bản sao lưu V1 vẫn được giữ nguyên.';

const STORES_V2 = [SESSION_STORE_V2, MEDIA_STORE_V2];
const CLIP_PREFIX = 'clip:';
const isClipKey = (key) => typeof key === 'string' && key.startsWith(CLIP_PREFIX);

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function isQuotaError(error) {
  return error?.name === 'QuotaExceededError' || /quota/i.test(String(error?.message ?? error));
}

function makeWriteId() {
  return Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4))).join('-');
}

function extractClipIds(project) {
  return new Set((project.videoTrack ?? []).map((clip) => clip.mediaId));
}

function collectClipNamesByMediaId(project) {
  const byId = new Map();
  for (const clip of project.videoTrack ?? []) {
    let names = byId.get(clip.mediaId);
    if (!names) {
      names = new Set();
      byId.set(clip.mediaId, names);
    }
    names.add(clip.name);
  }
  return byId;
}

function isRetryCandidateEligible({
  key,
  entry,
  isRetryFlow,
  activeClipIds,
  v1ClipNames,
  targetClipNames,
  targetProject,
  migratedProject,
  hasExistingBlob,
  supersededLegacyMedia,
}) {
  if (isRetryFlow && supersededLegacyMedia.has(key)) {
    return false;
  }
  if (isClipKey(key)) {
    const clipId = key.slice(CLIP_PREFIX.length);
    if (!activeClipIds.has(clipId)) {
      return false;
    }
    if (isRetryFlow) {
      if (hasExistingBlob) {
        return false;
      }
      const v1Names = v1ClipNames?.get(clipId);
      const targetNames = targetClipNames?.get(clipId);
      if (v1Names && targetNames && ![...targetNames].some((name) => v1Names.has(name))) {
        return false;
      }
    }
    return true;
  }

  const mediaKind = MEDIA_KINDS.find((kind) => MEDIA_KEYS[kind] === key);
  if (mediaKind && isRetryFlow) {
    const targetName = targetProject.media?.[mediaKind] ?? null;
    const v1Name =
      migratedProject.media?.[mediaKind] ??
      (typeof entry?.name === 'string' ? entry.name : null);
    if (typeof targetName !== 'string') {
      return false;
    }
    if (typeof v1Name === 'string' && targetName !== v1Name) {
      return false;
    }
    if (hasExistingBlob) {
      return false;
    }
  }
  return true;
}

function projectMediaName(value, kind) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'string') return value;
  if (isPlainObject(value) && typeof value.name === 'string') return value.name;
  throw new Error(`Media.${kind} phải là tên file, null hoặc undefined.`);
}

/** Extracts tri-state media metadata preserving undefined vs null vs filename. */
export function mediaTriState(media) {
  if (media === undefined || media === null) {
    return { audio: undefined, video: undefined };
  }
  if (!isPlainObject(media)) {
    throw new Error('Thông tin media không hợp lệ.');
  }
  return {
    audio: projectMediaName(media.audio, 'audio'),
    video: projectMediaName(media.video, 'video'),
  };
}

/** Opens (or creates/upgrades) the isolated `remain-studio-v2` IndexedDB database. */
export function openStudioDbV2(indexedDB = globalThis.indexedDB) {
  if (!indexedDB) {
    return Promise.reject(new Error('Trình duyệt không có IndexedDB, Studio V2 không tự lưu được.'));
  }
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DB_NAME_V2, DB_VERSION_V2);
    opening.onupgradeneeded = () => {
      const db = opening.result;
      if (!db.objectStoreNames.contains(SESSION_STORE_V2)) {
        db.createObjectStore(SESSION_STORE_V2);
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE_V2)) {
        db.createObjectStore(MEDIA_STORE_V2);
      }
    };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () =>
      reject(opening.error ?? new Error('Không mở được cơ sở dữ liệu Studio V2.'));
  });
}

/** Builds a canonical serialized V2 session record without duplicating Blobs into JSON. */
export function buildSessionRecordV2({
  project,
  cues,
  length,
  renderRange,
  media,
  view,
  savedAt,
}) {
  const effectiveCues = cues ?? project.cues;
  // IA-04: persist the validated canonical duration exactly. The legacy V1 `storedLengthFrames`
  // expansion (`ceil(lastWordStart * FPS) + 1`) must not rewrite a valid canonical V2 document
  // merely because it is persisted and reloaded; `project` is already a validated `ProjectV2`.
  const effectiveLength = project.durationInFrames;
  const mediaSnapshot = mediaTriState(media);
  const json = serializeProjectV2({
    project: {
      ...project,
      durationInFrames: effectiveLength,
      cues: effectiveCues,
    },
    renderRange,
    media: mediaSnapshot,
  });
  return {
    version: SESSION_VERSION_V2,
    json,
    savedAt: savedAt ?? null,
    view: view ?? null,
    media: mediaSnapshot,
  };
}

/** Computes explicit missing-media diagnostics from serialized V2 JSON and stored Blobs. */
export function computeMissingMedia(json, storedMedia = {}, storedClips = {}) {
  const parsed = parseProjectFileV2(json);
  const audio =
    typeof parsed.media.audio === 'string' && !storedMedia.audio?.blob ? parsed.media.audio : null;
  const video =
    typeof parsed.media.video === 'string' && !storedMedia.video?.blob ? parsed.media.video : null;
  const clipIds = [];
  for (const id of extractClipIds(parsed)) {
    if (!storedClips[id]?.blob) {
      clipIds.push(id);
    }
  }
  return { audio, video, clipIds };
}

async function putMedia(store, key, entry) {
  try {
    return await new Promise((resolve) => {
      const request = store.put(entry, key);
      request.onsuccess = () => resolve(true);
      request.onerror = (event) => {
        if (isQuotaError(request.error)) {
          event.preventDefault();
        }
        resolve(false);
      };
    });
  } catch (error) {
    if (!isQuotaError(error)) {
      throw error;
    }
    return false;
  }
}

/**
 * Atomically saves a canonical V2 session and referenced Blobs into `remain-studio-v2`
 * using CAS `expectedWriteId` protection, version deduplication, V2-only orphan
 * pruning, and filename-preserving `QuotaExceededError` fallback.
 *
 * `projectReplacement: true` marks a committed canonical project-file replacement
 * (Task 6A.3-A-R2-B, IA-02): inside the same transaction the legacy recovery
 * candidates of the previous document are retired, so a pending V1 media copy can
 * never be retried into the replacement project. The retry eligibility algorithm
 * itself is unchanged.
 */
export async function saveSessionV2(db, { record, media, clips, expectedWriteId, projectReplacement = false }) {
  const parsedProject = parseProjectFileV2(record.json);
  const referencedClipIds = extractClipIds(parsedProject);
  const clipsProvided = clips !== undefined;
  const clipMap = clips ?? {};
  const attachments = new Map(
    [...referencedClipIds].map((id) => [
      CLIP_PREFIX + id,
      clipsProvided ? (Object.hasOwn(clipMap, id) ? clipMap[id] : null) : undefined,
    ]),
  );
  if (media) {
    for (const kind of MEDIA_KINDS) {
      attachments.set(MEDIA_KEYS[kind], media[kind] ?? null);
    }
  }

  const writeId = makeWriteId();
  let replacedWriteId;

  const attemptWrite = async (metadataOnly = false) => {
    const transaction = db.transaction(STORES_V2, 'readwrite');
    const complete = transactionComplete(transaction);
    void complete.catch(() => {});

    try {
      const sessions = transaction.objectStore(SESSION_STORE_V2);
      const blobs = transaction.objectStore(MEDIA_STORE_V2);
      const previous = await requestResult(sessions.get(SESSION_KEY_V2));
      const previousId = previous?.writeId ?? null;
      const expected = metadataOnly ? replacedWriteId : expectedWriteId;

      if (expected !== undefined && previousId !== expected) {
        await complete;
        return {
          committed: false,
          writeId: previousId,
          quotaExceeded: metadataOnly,
          failedKinds: [],
          failedClipIds: [],
          missingMedia: computeMissingMedia(record.json, {}, {}),
          record,
        };
      }
      replacedWriteId = previousId;

      const versions = new Map(Object.entries(previous?.attachmentVersions ?? {}));
      // The token is not proof that the corresponding Blob still exists.
      const unchangedAttachments = new Set();
      for (const [key, entry] of attachments) {
        if (entry?.version && versions.get(key) === entry.version &&
            (await requestResult(blobs.get(key)))?.blob) {
          unchangedAttachments.add(key);
        }
      }
      // A persisted blob version is only a deduplication token. Keep the user's
      // source decision separately, even when the media write cannot commit.
      const supersededLegacyMedia = new Set(previous?.supersededLegacyMedia ?? []);
      const migration = await requestResult(sessions.get(MIGRATION_STATE_KEY));
      if (migration?.status === 'completed-metadata-only') {
        for (const [key, entry] of attachments) {
          if (entry && !unchangedAttachments.has(key)) {
            supersededLegacyMedia.add(key);
          }
        }
        const previousProject = previous?.json ? parseProjectFileV2(previous.json) : null;
        for (const kind of MEDIA_KINDS) {
          const name = parsedProject.media[kind];
          if (name === null || (typeof name === 'string' && name !== previousProject?.media[kind])) {
            supersededLegacyMedia.add(MEDIA_KEYS[kind]);
          }
        }
        const activeNames = collectClipNamesByMediaId(parsedProject);
        if (previousProject) {
          for (const [id, names] of collectClipNamesByMediaId(previousProject)) {
            if (![...names].some((name) => activeNames.get(id)?.has(name))) {
              supersededLegacyMedia.add(CLIP_PREFIX + id);
            }
          }
        }
      }
      // IA-02 replacement boundary (authorized protected-engine exception): when a
      // canonical project-file replacement commits, every legacy recovery candidate
      // of the previous document is retired in this same transaction — including a
      // metadata-only quota fallback and an identical document. The set is derived
      // from the previous durable record and the pending migration state, never from
      // the imported document or the visible clip rows, so a legacy Blob can never be
      // retried into the replacement project. Only legacy kinds and keys the previous
      // document or the migration actually owned are marked; unrelated future media
      // stays eligible for an ordinary relink, which is not a retry.
      if (projectReplacement) {
        supersededLegacyMedia.add(MEDIA_KEYS.audio);
        supersededLegacyMedia.add(MEDIA_KEYS.video);
        const replacedProject = previous?.json ? parseProjectFileV2(previous.json) : null;
        for (const id of extractClipIds(replacedProject ?? {})) {
          supersededLegacyMedia.add(CLIP_PREFIX + id);
        }
        // Authoritative recovery candidates that no document exposes: clips the
        // migration failed to copy and clips it reported missing.
        for (const id of migration?.failedClipIds ?? []) {
          supersededLegacyMedia.add(CLIP_PREFIX + id);
        }
        for (const id of migration?.missingMedia?.clipIds ?? []) {
          supersededLegacyMedia.add(CLIP_PREFIX + id);
        }
      }
      const failedKinds = [];
      const failedClipIds = [];
      let quotaExceeded = metadataOnly;

      for (const existingKey of await requestResult(blobs.getAllKeys())) {
        if (!isClipKey(existingKey)) {
          continue;
        }
        const entry = attachments.get(existingKey);
        if (entry === undefined && !attachments.has(existingKey)) {
          blobs.delete(existingKey);
          versions.delete(existingKey);
        } else if (entry === null) {
          blobs.delete(existingKey);
          versions.delete(existingKey);
        }
      }

      for (const [key, entry] of attachments) {
        if (entry === undefined) {
          continue;
        }
        if (unchangedAttachments.has(key)) {
          continue;
        }
        if (entry && !metadataOnly && (await putMedia(blobs, key, entry))) {
          if (entry.version) versions.set(key, entry.version);
          else versions.delete(key);
          continue;
        }
        if (entry) {
          quotaExceeded = true;
          if (MEDIA_KINDS.includes(key)) {
            failedKinds.push(key);
          } else if (isClipKey(key)) {
            failedClipIds.push(key.slice(CLIP_PREFIX.length));
          }
        }
        blobs.delete(key);
        versions.delete(key);
      }

      // Preserve filenames in `record.json` and `record.media` even on quota fallback
      // so explicit missing-media relink UX never silently treats failure as deletion.
      const savedMediaMap = {};
      const savedClipMap = {};
      for (const kind of MEDIA_KINDS) {
        savedMediaMap[kind] = await requestResult(blobs.get(MEDIA_KEYS[kind]));
      }
      for (const id of referencedClipIds) {
        savedClipMap[id] = await requestResult(blobs.get(CLIP_PREFIX + id));
      }
      const missingMedia = computeMissingMedia(record.json, savedMediaMap, savedClipMap);

      const storedRecord = {
        ...record,
        writeId,
        attachmentVersions: Object.fromEntries(versions),
        supersededLegacyMedia: [...supersededLegacyMedia],
      };
      sessions.put(storedRecord, SESSION_KEY_V2);
      await complete;

      return {
        committed: true,
        writeId,
        quotaExceeded,
        failedKinds,
        failedClipIds,
        missingMedia,
        record: { ...record },
      };
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        /* already settled */
      }
      throw await complete.then(
        () => error,
        (failure) => (isQuotaError(failure) ? failure : error),
      );
    }
  };

  try {
    return await attemptWrite(false);
  } catch (error) {
    if (!isQuotaError(error)) {
      throw error;
    }
    return attemptWrite(true);
  }
}

/**
 * Task 6A.3-A-R2-B (IA-02): the single engine entry point for a committed canonical
 * project-file replacement. It performs exactly the work of `saveSessionV2` — same
 * CAS, quota fallback, orphan pruning and atomic publication — inside one
 * readwrite transaction, and additionally retires the previous document's legacy
 * recovery candidates so they can never be copied into the replacement project.
 * Callers must route the replacement through their existing serialized writer; this
 * entry point never opens a second writer and never bypasses conflict handling.
 */
export async function replaceProjectDocumentV2(db, options) {
  return saveSessionV2(db, { ...options, projectReplacement: true });
}

/**
 * Loads the persisted V2 session and referenced Blobs atomically, returning `null`
 * if none exists. Optional `pruneOrphans` reaps only orphan `clip:*` keys in V2.
 */
export async function loadSessionV2(db, { pruneOrphans = false } = {}) {
  const transaction = db.transaction(STORES_V2, pruneOrphans ? 'readwrite' : 'readonly');
  const complete = transactionComplete(transaction);
  void complete.catch(() => {});

  const record = await requestResult(transaction.objectStore(SESSION_STORE_V2).get(SESSION_KEY_V2));
  const blobs = transaction.objectStore(MEDIA_STORE_V2);
  const hasRecord = typeof record?.json === 'string';
  const parsedProject = hasRecord ? parseProjectFileV2(record.json) : null;
  const clipIds = parsedProject ? extractClipIds(parsedProject) : new Set();

  if (pruneOrphans) {
    for (const key of await requestResult(blobs.getAllKeys())) {
      if (isClipKey(key) && !clipIds.has(key.slice(CLIP_PREFIX.length))) {
        blobs.delete(key);
      }
    }
  }

  if (!hasRecord) {
    await complete;
    return null;
  }

  const [legacyEntries, clipEntries] = await Promise.all([
    Promise.all(
      MEDIA_KINDS.map(async (kind) => [
        kind,
        (await requestResult(blobs.get(MEDIA_KEYS[kind]))) ?? null,
      ]),
    ),
    Promise.all(
      Array.from(clipIds, async (id) => [
        id,
        (await requestResult(blobs.get(CLIP_PREFIX + id))) ?? null,
      ]),
    ),
  ]);
  await complete;

  const media = Object.fromEntries(legacyEntries);
  const clips = Object.fromEntries(clipEntries.filter(([, entry]) => Boolean(entry?.blob)));
  const missingMedia = computeMissingMedia(record.json, media, clips);

  return {
    record: {
      version: record.version ?? SESSION_VERSION_V2,
      json: record.json,
      savedAt: record.savedAt ?? null,
      view: record.view ?? null,
      media: record.media ?? parsedProject.media,
    },
    media,
    clips,
    missingMedia,
    writeId: record.writeId ?? null,
  };
}

/**
 * Clears the active V2 session and V2 media store while keeping `legacy-v1-backup`
 * intact (unless `purgeBackup: true`) and marking `migration-state` as `reset-cleared`
 * so stale V1 data is not auto-reimported on the next launch.
 */
export async function clearSessionV2(db, { purgeBackup = false, now = Date.now() } = {}) {
  const transaction = db.transaction(STORES_V2, 'readwrite');
  const complete = transactionComplete(transaction);
  const sessions = transaction.objectStore(SESSION_STORE_V2);
  const blobs = transaction.objectStore(MEDIA_STORE_V2);

  const existingBackup = await requestResult(sessions.get(LEGACY_V1_BACKUP_KEY));
  sessions.delete(SESSION_KEY_V2);
  blobs.clear();
  if (purgeBackup) {
    sessions.delete(LEGACY_V1_BACKUP_KEY);
  }
  sessions.put(
    {
      status: 'reset-cleared',
      updatedAt: now,
      hasBackup: Boolean(existingBackup) && !purgeBackup,
    },
    MIGRATION_STATE_KEY,
  );
  await complete;
}

export async function readLegacyV1Backup(db) {
  const transaction = db.transaction([SESSION_STORE_V2], 'readonly');
  const backup = await requestResult(
    transaction.objectStore(SESSION_STORE_V2).get(LEGACY_V1_BACKUP_KEY),
  );
  await transactionComplete(transaction);
  return backup ?? null;
}

export async function readMigrationState(db) {
  const transaction = db.transaction([SESSION_STORE_V2], 'readonly');
  const state = await requestResult(
    transaction.objectStore(SESSION_STORE_V2).get(MIGRATION_STATE_KEY),
  );
  await transactionComplete(transaction);
  return state ?? null;
}

/**
 * Safely checks whether legacy `remain-studio` exists WITHOUT creating or upgrading
 * an empty database: uses `indexedDB.databases()` first when available, and falls
 * back to `open()` that immediately aborts `onupgradeneeded` when `oldVersion === 0`.
 */
export async function detectExistingV1Db(
  indexedDB = globalThis.indexedDB,
  { forceFallback = false } = {},
) {
  if (!indexedDB) {
    return false;
  }
  if (!forceFallback && typeof indexedDB.databases === 'function') {
    const entries = await indexedDB.databases();
    return entries.some((entry) => entry?.name === V1_DB_NAME && (entry.version ?? 0) > 0);
  }
  const probe = await openExistingV1DbReadOnly(indexedDB, { forceFallback: true });
  if (!probe) {
    return false;
  }
  probe.close();
  return true;
}

/**
 * Opens an existing `remain-studio` DB without creating or upgrading it; returns `null`
 * if absent. Callers must close the returned `IDBDatabase` when finished.
 */
export async function openExistingV1DbReadOnly(
  indexedDB = globalThis.indexedDB,
  { forceFallback = false } = {},
) {
  if (!indexedDB) {
    return null;
  }
  if (!forceFallback && typeof indexedDB.databases === 'function') {
    const entries = await indexedDB.databases();
    const exists = entries.some((entry) => entry?.name === V1_DB_NAME && (entry.version ?? 0) > 0);
    if (!exists) {
      return null;
    }
  }
  return new Promise((resolve, reject) => {
    let abortedEmptyCreate = false;
    const request = indexedDB.open(V1_DB_NAME);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) {
        abortedEmptyCreate = true;
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => {
      if (abortedEmptyCreate) {
        request.result?.close?.();
        resolve(null);
        return;
      }
      resolve(request.result);
    };
    request.onerror = () => {
      if (abortedEmptyCreate) {
        resolve(null);
        return;
      }
      reject(request.error ?? new Error('Không đọc được cơ sở dữ liệu V1.'));
    };
  });
}

async function readV1SnapshotReadOnly(indexedDB, forceFallbackDiscovery) {
  const v1Db = await openExistingV1DbReadOnly(indexedDB, {
    forceFallback: forceFallbackDiscovery,
  });
  if (!v1Db) {
    return null;
  }
  try {
    if (!v1Db.objectStoreNames.contains(V1_SESSION_STORE)) {
      return null;
    }
    const hasMediaStore = v1Db.objectStoreNames.contains(V1_MEDIA_STORE);
    const storeNames = hasMediaStore ? [V1_SESSION_STORE, V1_MEDIA_STORE] : [V1_SESSION_STORE];
    const tx = v1Db.transaction(storeNames, 'readonly');
    const complete = transactionComplete(tx);
    void complete.catch(() => {});

    const record = await requestResult(tx.objectStore(V1_SESSION_STORE).get(V1_SESSION_KEY));
    if (typeof record?.json !== 'string') {
      await complete;
      return null;
    }

    const media = { audio: null, video: null };
    const clips = {};
    if (hasMediaStore) {
      const mediaStore = tx.objectStore(V1_MEDIA_STORE);
      for (const kind of MEDIA_KINDS) {
        media[kind] = (await requestResult(mediaStore.get(MEDIA_KEYS[kind]))) ?? null;
      }
      const parsedRaw = JSON.parse(record.json);
      const clipIds = new Set((parsedRaw?.videoTrack ?? []).map((clip) => clip?.mediaId).filter(Boolean));
      for (const id of clipIds) {
        const entry = await requestResult(mediaStore.get(CLIP_PREFIX + id));
        if (entry?.blob) {
          clips[id] = entry;
        }
      }
    }

    await complete;
    return { record, media, clips };
  } finally {
    v1Db.close();
  }
}

async function recordNoLegacySession(v2Db, now) {
  const tx = v2Db.transaction([SESSION_STORE_V2], 'readwrite');
  const complete = transactionComplete(tx);
  void complete.catch(() => {});
  const sessions = tx.objectStore(SESSION_STORE_V2);
  const existingSession = await requestResult(sessions.get(SESSION_KEY_V2));
  const existingState = await requestResult(sessions.get(MIGRATION_STATE_KEY));
  if (existingSession !== undefined || existingState !== undefined) {
    await complete;
    return {
      status: 'skipped-concurrent-winner',
      committed: false,
      verified: false,
      migrationState: existingState ?? null,
    };
  }
  const state = { status: 'no-legacy-session', updatedAt: now };
  sessions.put(state, MIGRATION_STATE_KEY);
  await complete;
  return {
    status: 'no-legacy-session',
    committed: true,
    verified: true,
    migrationState: state,
  };
}

/**
 * Performs strictly read-only, atomic, retry-safe, concurrent-safe, and quota-safe
 * first-run migration from legacy `remain-studio` into `remain-studio-v2`.
 */
export async function migrateV1SessionToV2({
  indexedDB = globalThis.indexedDB,
  v2Db,
  now = Date.now(),
  allowMediaRetry = false,
  expectedRetryWriteId,
  forceFallbackDiscovery = false,
  estimateQuota,
  hooks,
}) {
  if (!v2Db) {
    throw new Error('Cần v2Db để thực hiện migrate session V2.');
  }

  // Phase 1: fast readonly check of existing V2 session / terminal migration state.
  let initialPhase1WriteId = null;
  let canRetryMetadata = false;
  {
    const tx = v2Db.transaction([SESSION_STORE_V2], 'readonly');
    const sessions = tx.objectStore(SESSION_STORE_V2);
    const existingSession = await requestResult(sessions.get(SESSION_KEY_V2));
    const existingState = await requestResult(sessions.get(MIGRATION_STATE_KEY));
    await transactionComplete(tx);

    initialPhase1WriteId = existingSession?.writeId ?? null;
    canRetryMetadata =
      allowMediaRetry && existingState?.status === 'completed-metadata-only';
    if (!canRetryMetadata) {
      if (existingState?.status === 'reset-cleared') {
        return {
          status: 'already-reset',
          committed: false,
          verified: false,
          migrationState: existingState,
        };
      }
      if (existingSession !== undefined || existingState?.status === 'completed') {
        return {
          status: existingSession !== undefined ? 'already-exists' : 'completed',
          committed: false,
          verified: false,
          migrationState: existingState ?? null,
        };
      }
      if (existingState?.status === 'no-legacy-session') {
        return {
          status: 'no-legacy-session',
          committed: false,
          verified: false,
          migrationState: existingState,
        };
      }
    }
  }

  // Phase 2: strictly read-only inspection of existing V1 `remain-studio` DB.
  const v1Data = await readV1SnapshotReadOnly(indexedDB, forceFallbackDiscovery);
  if (!v1Data) {
    await hooks?.afterV1Read?.(null);
    return recordNoLegacySession(v2Db, now);
  }

  // Phase 3: validate V1 payload & convert deterministically in memory.
  const migrated = migrateV1ToV2(v1Data.record.json);
  await hooks?.afterV1Read?.(migrated);

  const serializedV2Json = serializeProjectV2({ project: migrated.project });
  const backupEntry = {
    version: 1,
    json: migrated.v1Snapshot,
    savedAt: v1Data.record.savedAt ?? null,
    view: v1Data.record.view ?? null,
    media: v1Data.record.media ?? null,
    backedUpAt: now,
  };

  // Pre-build attachments candidate map; missing blobs from V1 are detected cleanly.
  const candidateEntries = new Map();
  const referencedClipIds = extractClipIds(migrated.project);
  for (const kind of MEDIA_KINDS) {
    const entry = v1Data.media[kind];
    if (entry?.blob) {
      candidateEntries.set(MEDIA_KEYS[kind], entry);
    }
  }
  for (const id of referencedClipIds) {
    const entry = v1Data.clips[id];
    if (entry?.blob) {
      candidateEntries.set(CLIP_PREFIX + id, entry);
    }
  }

  // On metadata-only retries, pre-filter quota estimation to candidates still referenced
  // and genuinely missing in V2 so deleted/replaced legacy entries never trigger false quota stalls.
  let quotaCandidates = candidateEntries;
  if (estimateQuota && candidateEntries.size > 0 && canRetryMetadata) {
    const tx = v2Db.transaction(STORES_V2, 'readonly');
    const complete = transactionComplete(tx);
    try {
      const sessions = tx.objectStore(SESSION_STORE_V2);
      const blobs = tx.objectStore(MEDIA_STORE_V2);
      const existingSession = await requestResult(sessions.get(SESSION_KEY_V2));
      const existingState = await requestResult(sessions.get(MIGRATION_STATE_KEY));
      if (existingState?.status === 'completed-metadata-only' && existingSession?.json) {
        const targetProject = parseProjectFileV2(existingSession.json);
        const activeClipIds = extractClipIds(targetProject);
        const v1ClipNames = collectClipNamesByMediaId(migrated.project);
        const targetClipNames = collectClipNamesByMediaId(targetProject);
        const eligibleCandidates = new Map();
        const supersededLegacyMedia = new Set(existingSession.supersededLegacyMedia ?? []);
        for (const [key, entry] of candidateEntries) {
          const existingBlob = await requestResult(blobs.get(key));
          if (
            isRetryCandidateEligible({
              key,
              entry,
              isRetryFlow: true,
              activeClipIds,
              v1ClipNames,
              targetClipNames,
              targetProject,
              migratedProject: migrated.project,
              hasExistingBlob: Boolean(existingBlob?.blob),
              supersededLegacyMedia,
            })
          ) {
            eligibleCandidates.set(key, entry);
          }
        }
        quotaCandidates = eligibleCandidates;
      } else {
        quotaCandidates = new Map();
      }
      await complete;
    } catch (error) {
      await complete.catch(() => {});
      throw error;
    }
  }

  // Optional quota pre-flight check before copying media bytes.
  let forceMetadataOnly = false;
  if (estimateQuota && quotaCandidates.size > 0) {
    const quota = await estimateQuota(quotaCandidates);
    if (quota && quota.sufficient === false) {
      forceMetadataOnly = true;
    }
  }

  const writeId = makeWriteId();
  let capturedRetryBaseWriteId;

  // Phase 4: single atomic readwrite commit with in-transaction CAS recheck.
  const commitMigration = async (metadataOnly = false) => {
    await hooks?.beforeCommit?.({ metadataOnly });
    const tx = v2Db.transaction(STORES_V2, 'readwrite');
    const complete = transactionComplete(tx);
    void complete.catch(() => {});

    try {
      const sessions = tx.objectStore(SESSION_STORE_V2);
      const blobs = tx.objectStore(MEDIA_STORE_V2);
      const existingSession = await requestResult(sessions.get(SESSION_KEY_V2));
      const existingState = await requestResult(sessions.get(MIGRATION_STATE_KEY));
      const isRetryFlow =
        allowMediaRetry && existingState?.status === 'completed-metadata-only';

      if (!isRetryFlow) {
        if (existingSession !== undefined || existingState !== undefined) {
          await complete;
          return {
            status: 'skipped-concurrent-winner',
            committed: false,
            verified: false,
            existingWriteId: existingSession?.writeId ?? null,
            migrationState: existingState ?? null,
          };
        }
      } else {
        const expected =
          metadataOnly && capturedRetryBaseWriteId !== undefined
            ? capturedRetryBaseWriteId
            : expectedRetryWriteId !== undefined
              ? expectedRetryWriteId
              : initialPhase1WriteId;
        if ((existingSession?.writeId ?? null) !== expected) {
          await complete;
          return {
            status: 'skipped-concurrent-winner',
            committed: false,
            verified: false,
            existingWriteId: existingSession?.writeId ?? null,
            migrationState: existingState ?? null,
          };
        }
        capturedRetryBaseWriteId = existingSession?.writeId ?? null;
      }

      // On retry flow after user may already have edited styles or media in V2, keep active JSON
      // and never overwrite newer V2 user media decisions with stale V1 bytes or filenames.
      const targetJson = isRetryFlow && existingSession?.json ? existingSession.json : serializedV2Json;
      const targetProject = parseProjectFileV2(targetJson);
      const activeClipIds = extractClipIds(targetProject);
      const v1ClipNames = isRetryFlow ? collectClipNamesByMediaId(migrated.project) : null;
      const targetClipNames = isRetryFlow ? collectClipNamesByMediaId(targetProject) : null;

      const failedKinds = [];
      const failedClipIds = [];
      let quotaExceeded = false;

      const versions = new Map(Object.entries(existingSession?.attachmentVersions ?? {}));
      const supersededLegacyMedia = new Set(existingSession?.supersededLegacyMedia ?? []);
      for (const [key, entry] of candidateEntries) {
        const mediaKind = MEDIA_KINDS.find((kind) => MEDIA_KEYS[kind] === key);
        const existingBlob = isRetryFlow ? await requestResult(blobs.get(key)) : undefined;
        if (
          !isRetryCandidateEligible({
            key,
            entry,
            isRetryFlow,
            activeClipIds,
            v1ClipNames,
            targetClipNames,
            targetProject,
            migratedProject: migrated.project,
            hasExistingBlob: Boolean(existingBlob?.blob),
            supersededLegacyMedia,
          })
        ) {
          continue;
        }
        if (metadataOnly) {
          quotaExceeded = true;
          if (mediaKind) failedKinds.push(mediaKind);
          else if (isClipKey(key)) failedClipIds.push(key.slice(CLIP_PREFIX.length));
          continue;
        }
        if (await putMedia(blobs, key, entry)) {
          if (entry.version) versions.set(key, entry.version);
          else versions.delete(key);
        } else {
          quotaExceeded = true;
          if (mediaKind) failedKinds.push(mediaKind);
          else if (isClipKey(key)) failedClipIds.push(key.slice(CLIP_PREFIX.length));
          blobs.delete(key);
          versions.delete(key);
        }
      }

      const storedMedia = {};
      const storedClips = {};
      for (const kind of MEDIA_KINDS) {
        storedMedia[kind] = await requestResult(blobs.get(MEDIA_KEYS[kind]));
      }
      for (const id of activeClipIds) {
        storedClips[id] = await requestResult(blobs.get(CLIP_PREFIX + id));
      }
      const missingMedia = computeMissingMedia(targetJson, storedMedia, storedClips);

      const recordToStore = isRetryFlow && existingSession
        ? {
            ...existingSession,
            writeId,
            attachmentVersions: Object.fromEntries(versions),
          }
        : {
            version: SESSION_VERSION_V2,
            json: targetJson,
            savedAt: v1Data.record.savedAt ?? null,
            view: v1Data.record.view ?? null,
            media: targetProject.media,
            writeId,
            attachmentVersions: Object.fromEntries(versions),
          };

      const status = quotaExceeded ? 'completed-metadata-only' : 'completed';
      const migrationState = {
        status,
        updatedAt: now,
        quotaExceeded,
        canRetryMediaCopy: quotaExceeded,
        failedKinds,
        failedClipIds,
        missingMedia,
        warningCount: migrated.warnings.length,
        hasBackup: true,
        writeId,
      };

      if (!isRetryFlow) {
        sessions.put(backupEntry, LEGACY_V1_BACKUP_KEY);
      }
      sessions.put(recordToStore, SESSION_KEY_V2);
      sessions.put(migrationState, MIGRATION_STATE_KEY);
      await complete;

      return {
        status,
        committed: true,
        writeId,
        quotaExceeded,
        failedKinds,
        failedClipIds,
        missingMedia,
        warnings: migrated.warnings,
        backup: backupEntry,
        migrationState,
      };
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already settled */
      }
      throw await complete.then(
        () => error,
        (failure) => (isQuotaError(failure) ? failure : error),
      );
    }
  };

  let commitOutcome;
  try {
    commitOutcome = await commitMigration(forceMetadataOnly);
  } catch (error) {
    if (!isQuotaError(error)) {
      throw error;
    }
    commitOutcome = await commitMigration(true);
  }

  if (!commitOutcome.committed) {
    return commitOutcome;
  }

  // Step 9: verify committed V2 state is cleanly restorable before claiming success.
  const restored = await loadSessionV2(v2Db);
  const backup = await readLegacyV1Backup(v2Db);
  if (!restored || !backup) {
    throw new Error('Xác minh sau khi migrate V2 thất bại: không thể đọc lại session vừa lưu.');
  }

  return {
    ...commitOutcome,
    verified: true,
    backup,
  };
}

export function rememberJobIdV2(id, storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(JOB_KEY_V2, id);
  } catch {
    /* ignore unavailable sessionStorage */
  }
}

export function readJobIdV2(storage = globalThis.sessionStorage) {
  try {
    return storage?.getItem(JOB_KEY_V2) ?? null;
  } catch {
    return null;
  }
}

export function forgetJobIdV2(storage = globalThis.sessionStorage) {
  try {
    storage?.removeItem(JOB_KEY_V2);
  } catch {
    /* ignore unavailable sessionStorage */
  }
}
