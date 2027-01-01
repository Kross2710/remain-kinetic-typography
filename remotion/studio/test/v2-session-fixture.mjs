// Node-side seeding and inspection helpers for the Task 6A.2 App integration suite.
//
// Every write and every read goes through the real `session.mjs` / `session-v2.mjs`
// algorithms inside a synthetic Chromium profile, on an inert same-origin page that is
// opened *before* the app. The ordinary startup path under test therefore keeps zero
// production hooks: no test seam, no dev-only flag, no injected fixture module.
//
// Blobs cannot cross the Playwright boundary, so specs are declarative (`{name, bytes,
// version}`) and the Blob objects are constructed inside the page.

export const SEED_PATH = '/__task6a2-seed';

/** Launches Chromium with Remotion's bundled browser and no sandbox. */
export async function launchBrowser() {
  const {ensureBrowser} = await import('@remotion/renderer');
  const {chromium} = await import('playwright-core');
  return chromium.launch({executablePath: (await ensureBrowser()).path, args: ['--no-sandbox']});
}

/** Opens an inert page on the Studio origin so seeding never races app bootstrap. */
export async function openSeedPage(page, origin) {
  const url = `${origin}${SEED_PATH}`;
  await page.route(url, route =>
    route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Task 6A.2 fixture</title>'}),
  );
  await page.goto(url);
  return url;
}

const DEFAULT_V2_CUES = '[00:00.00]Một nhịp thở\n[00:05.00]Rồi chữ bắt đầu';

/**
 * Waits for the App to settle into one bootstrap state. The root element exposes
 * `data-bootstrap`, so the predicate is serialized with the expected state as an argument.
 */
export const waitBootstrap = (page, state, timeout = 30000) =>
  page.waitForFunction(
    (expected) => document.querySelector('.studio')?.getAttribute('data-bootstrap') === expected,
    state,
    {timeout},
  );

/**
 * Seeds a legacy V1 session (`remain-studio`) through `buildSessionRecord`/`saveSession`.
 * `spec`: `{durationInFrames?, videoTrack?, media?, clips?, savedAt?}`.
 */
export async function seedV1(page, spec = {}) {
  return page.evaluate(async (options) => {
    const v1 = await import('/session.mjs');
    const p = await import('/project.mjs');
    // Media specs carry either UTF-8 text or base64 (genuine ffmpeg fixtures whose bytes
    // must survive into a decodable Blob).
    const bytesOf = (value) => value.bytesBase64
      ? Uint8Array.from(atob(value.bytesBase64), (character) => character.charCodeAt(0))
      : value.bytes;
    const entryOf = (value) => value
      ? {name: value.name, seconds: 1, version: value.version, blob: new Blob([bytesOf(value)])}
      : null;
    const durationInFrames = options.durationInFrames ?? 300;
    const cues = p.importLyrics(options.cueText, Math.round(durationInFrames / 30));
    const project = {
      width: 720,
      height: 1280,
      durationInFrames,
      cues,
      videoTrack: options.videoTrack ?? [],
      backgroundEffects: [],
      sections: [],
      showSections: false,
    };
    const media = {audio: entryOf(options.media?.audio), video: entryOf(options.media?.video)};
    const clips = {};
    for (const [id, value] of Object.entries(options.clips ?? {})) clips[id] = entryOf(value);
    const db = await v1.openStudioDb();
    try {
      const record = v1.buildSessionRecord({
        project,
        cues,
        length: durationInFrames,
        media,
        savedAt: options.savedAt ?? 1700000000000,
      });
      const result = await v1.saveSession(db, {record, media, clips});
      return {committed: result.committed, writeId: result.writeId ?? null, quotaExceeded: Boolean(result.quotaExceeded)};
    } finally {
      db.close();
    }
  }, {...spec, cueText: spec.cueText ?? DEFAULT_V2_CUES});
}

/**
 * Seeds a canonical V2 session (`remain-studio-v2`) through `buildSessionRecordV2`/
 * `saveSessionV2`. `spec`: same shape as `seedV1` plus `renderRange?`,
 * `confirmedFirstWord?`, `cueText?`.
 */
export async function seedV2(page, spec = {}) {
  return page.evaluate(async (options) => {
    const v2 = await import('/session-v2.mjs');
    const [templates, lyrics] = await Promise.all([import('/style-templates.mjs'), import('/project.mjs')]);
    const bytesOf = (value) => value.bytesBase64
      ? Uint8Array.from(atob(value.bytesBase64), (character) => character.charCodeAt(0))
      : value.bytes;
    const entryOf = (value) => value
      ? {name: value.name, seconds: 1, version: value.version, blob: new Blob([bytesOf(value)])}
      : null;
    const durationInFrames = options.durationInFrames ?? 300;
    const cues = lyrics.importLyrics(options.cueText, Math.round(durationInFrames / 30));
    if (options.confirmedFirstWord) cues[0].words[0].confirmed = true;
    const media = {audio: entryOf(options.media?.audio), video: entryOf(options.media?.video)};
    const clips = {};
    for (const [id, value] of Object.entries(options.clips ?? {})) clips[id] = entryOf(value);
    const project = {
      version: 2,
      width: 720,
      height: 1280,
      durationInFrames,
      style: templates.cloneTemplateStyle('aurora'),
      cues,
      videoTrack: options.videoTrack ?? [],
      backgroundEffects: [],
      // `serializeProjectV2` treats `null` as a real value and forwards it to
      // `validateRenderRange`, which rejects it. An absent range must be omitted, not
      // nulled — exactly the null-vs-undefined distinction the schema draws.
      ...(options.renderRange === undefined ? {} : {renderRange: options.renderRange}),
      sections: [],
      showSections: false,
      media: {audio: media.audio?.name ?? null, video: media.video?.name ?? null},
      // `validateProjectV2` rejects a video layer duration below 1, so a lyrics-only
      // project must omit the field entirely rather than seed a zero.
      ...(options.videoDurationInFrames === undefined ? {} : {videoDurationInFrames: options.videoDurationInFrames}),
    };
    const db = await v2.openStudioDbV2();
    try {
      const record = v2.buildSessionRecordV2({
        project,
        length: durationInFrames,
        media,
        savedAt: options.savedAt ?? 1700000000000,
      });
      // `omitStoredMedia` keeps the filenames in the canonical JSON while storing no
      // Blobs, which is exactly the missing-media state the relink UX must report.
      const result = await v2.saveSessionV2(db, {
        record,
        media: options.omitStoredMedia ? {audio: null, video: null} : media,
        clips,
      });
      return {committed: result.committed, writeId: result.writeId ?? null, quotaExceeded: Boolean(result.quotaExceeded)};
    } finally {
      db.close();
    }
  }, {...spec, cueText: spec.cueText ?? DEFAULT_V2_CUES});
}

/**
 * Seeds a complete canonical V2 project object that the caller already built (for
 * example with `cloneTemplateStyle`), which `seedV2` cannot express. `options`:
 * `{media?, clips?, savedAt?}` using the same declarative media specs.
 */
export async function seedV2Project(page, project, options = {}) {
  return page.evaluate(async ({target, media: mediaSpec, clips: clipSpec, savedAt}) => {
    const v2 = await import('/session-v2.mjs');
    const bytesOf = (value) => value.bytesBase64
      ? Uint8Array.from(atob(value.bytesBase64), (character) => character.charCodeAt(0))
      : value.bytes;
    const entryOf = (value) => value
      ? {name: value.name, seconds: 1, version: value.version, blob: new Blob([bytesOf(value)])}
      : null;
    const media = {audio: entryOf(mediaSpec?.audio), video: entryOf(mediaSpec?.video)};
    const clips = {};
    for (const [id, value] of Object.entries(clipSpec ?? {})) clips[id] = entryOf(value);
    const db = await v2.openStudioDbV2();
    try {
      const record = v2.buildSessionRecordV2({
        project: target,
        length: target.durationInFrames,
        media,
        savedAt: savedAt ?? 1700000000000,
      });
      const result = await v2.saveSessionV2(db, {record, media, clips});
      return {committed: result.committed, writeId: result.writeId ?? null, quotaExceeded: Boolean(result.quotaExceeded)};
    } finally {
      db.close();
    }
  }, {target: project, media: options.media, clips: options.clips, savedAt: options.savedAt});
}

/** Dumps both databases: session JSON, CAS metadata, migration marker, blob hashes. */
export async function readSessions(page) {
  return page.evaluate(async () => {
    // Store and key names come from the real modules so a fixture never guesses them.
    const [storeV1, storeV2] = await Promise.all([import('/session.mjs'), import('/session-v2.mjs')]);
    // IndexedDB auto-commits a readonly transaction the moment the event loop gets
    // control back, so every request of one transaction must be created synchronously
    // in the same tick. These builders are therefore called back-to-back, never awaited.
    const readKey = (store, key) => new Promise((resolve) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
    const readKeys = (store) => new Promise((resolve) => {
      const request = store.getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve([]);
    });
    const hash = async (blob) => blob
      ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
          .map((byte) => byte.toString(16).padStart(2, '0')).join('')
      : null;
    const existing = new Set(
      (await indexedDB.databases?.() ?? []).map((item) => item.name),
    );
    const dump = async (dbName, stores, sessionKey, migrationKey, backupKey) => new Promise((resolve, reject) => {
      // Never open a database that does not exist: `indexedDB.open` would create it and
      // destroy the "V1 was never touched" evidence.
      if (!existing.has(dbName)) {
        resolve({absent: true});
        return;
      }
      const open = indexedDB.open(dbName);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(stores.session)) {
          db.close();
          resolve({absent: true});
          return;
        }
        const tx = db.transaction([stores.session, stores.media], 'readonly');
        const session = tx.objectStore(stores.session);
        const media = tx.objectStore(stores.media);
        Promise.all([
          readKey(session, sessionKey),
          migrationKey ? readKey(session, migrationKey) : Promise.resolve(undefined),
          backupKey ? readKey(session, backupKey) : Promise.resolve(undefined),
          readKeys(media),
        ]).then(async ([current, migration, backup, keys]) => {
          // A second transaction reads every blob in one synchronous burst; hashing
          // happens afterwards on the detached Blob objects.
          const blobs = db.transaction(stores.media, 'readonly').objectStore(stores.media);
          const values = await Promise.all(keys.map((key) => readKey(blobs, key)));
          const hashes = {};
          for (const [index, key] of keys.entries()) {
            const value = values[index];
            hashes[key] = {hash: await hash(value?.blob), name: value?.name ?? null, version: value?.version ?? null};
          }
          db.close();
          resolve({
            absent: false,
            current: current
              ? {
                  version: current.version,
                  json: current.json ?? null,
                  writeId: current.writeId ?? null,
                  savedAt: current.savedAt ?? null,
                  media: current.media ?? null,
                  attachmentVersions: current.attachmentVersions ?? {},
                  supersededLegacyMedia: current.supersededLegacyMedia ?? [],
                }
              : null,
            migration: migration
              ? {
                  status: migration.status,
                  quotaExceeded: migration.quotaExceeded ?? null,
                  canRetryMediaCopy: migration.canRetryMediaCopy ?? null,
                  missingMedia: migration.missingMedia ?? null,
                  hasBackup: migration.hasBackup ?? null,
                  failedClipIds: migration.failedClipIds ?? null,
                }
              : null,
            backupJson: backup?.json ?? null,
            blobKeys: keys,
            blobHashes: hashes,
          });
        });
      };
    });
    const v2 = await dump(
      storeV2.DB_NAME_V2,
      {session: storeV2.SESSION_STORE_V2, media: storeV2.MEDIA_STORE_V2},
      storeV2.SESSION_KEY_V2,
      storeV2.MIGRATION_STATE_KEY,
      storeV2.LEGACY_V1_BACKUP_KEY,
    );
    // V1's session key is not `current`; reading the wrong key would report a missing
    // legacy session and destroy the migration evidence.
    const v1 = await dump(
      storeV1.DB_NAME,
      {session: storeV1.SESSION_STORE, media: storeV1.MEDIA_STORE},
      storeV1.SESSION_KEY,
      null,
      null,
    );
    return {v1, v2};
  });
}

/** Drops one database (never creates it) so a scenario can model a rollback. */
export async function dropDatabase(page, name) {
  return page.evaluate(async (target) => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(target);
    request.onsuccess = () => resolve(true);
    request.onerror = () => resolve(false);
    request.onblocked = () => resolve(false);
  }), name);
}

/** Drops both databases so a scenario can start from a known-empty origin. */
export async function wipeSessions(page) {
  return {
    v2: await dropDatabase(page, 'remain-studio-v2'),
    v1: await dropDatabase(page, 'remain-studio'),
  };
}

/**
 * Installs a deterministic, test-side quota injector. Denials are driven by
 * `window.__task6a2Quota` rules so the test never depends on real disk exhaustion.
 */
export async function installQuotaInjector(context) {
  await context.addInitScript(() => {
    window.__task6a2Quota = [];
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const stringKey = String(key);
      const denied = window.__task6a2Quota.some((rule) => {
        if (rule.store && rule.store !== this.name) return false;
        if (rule.key !== undefined && rule.key !== stringKey) return false;
        if (rule.name !== undefined && value?.name !== rule.name) return false;
        if (rule.once !== undefined) {
          if (rule.used) return false;
          rule.used = true;
        }
        return true;
      });
      if (denied) throw new DOMException('Synthetic storage quota exceeded', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
}

/** Enables/disables quota rules; `[]` restores normal writes. */
export async function setQuotaRules(page, rules) {
  await page.evaluate((next) => {
    window.__task6a2Quota = next;
  }, rules);
}