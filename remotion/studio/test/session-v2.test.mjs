import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';

import * as v1Editor from '../editor.mjs';
import * as v1Effects from '../effects.mjs';
import * as v1Project from '../project.mjs';
import * as v1Session from '../session.mjs';
import * as v2Editor from '../editor-v2.mjs';
import * as v2Project from '../project-v2.mjs';
import * as v2Session from '../session-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

const makeCues = () =>
  v1Project.importLyrics('[00:00.00]Một nhịp thở\n[00:05.00]Rồi chữ bắt đầu', 10);

const makeBlob = (text) => new Blob([text]);
const clipEntry = (text, version) => ({
  name: 'clip.mp4',
  seconds: 4,
  blob: makeBlob(text),
  ...(version ? { version } : {}),
});
const clipRef = (mediaId, id = mediaId) => ({
  id,
  mediaId,
  name: 'clip.mp4',
  sourceFrames: 90,
  inFrame: 0,
  outFrame: 90,
  muted: false,
});

function storedKeys(db, storeName) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function overridePuts(db, beforePut) {
  return {
    transaction(...args) {
      const transaction = db.transaction(...args);
      const getStore = transaction.objectStore.bind(transaction);
      transaction.objectStore = (name) => {
        const store = getStore(name);
        const origPut = store.put.bind(store);
        store.put = (value, key) => {
          beforePut(name, key);
          return origPut(value, key);
        };
        return store;
      };
      return transaction;
    },
  };
}

function makeV1LegacyProject({ cues = makeCues(), videoTrack, effect, backgroundEffects } = {}) {
  return {
    width: 720,
    height: 1280,
    durationInFrames: 300,
    cues,
    ...(effect !== undefined ? { effect } : {}),
    ...(videoTrack !== undefined ? { videoTrack } : {}),
    ...(backgroundEffects !== undefined ? { backgroundEffects } : {}),
  };
}

async function seedRealV1Session(factory, { project, cues, media, clips } = {}) {
  const db = await v1Session.openStudioDb(factory);
  try {
    const baseCues = cues ?? project.cues;
    const record = v1Session.buildSessionRecord({
      project,
      cues: baseCues,
      length: project.durationInFrames,
      renderRange: project.renderRange,
      media,
      view: { pxPerSec: 25, scrollX: 12 },
      savedAt: 1_700_000_000_000,
    });
    const outcome = await v1Session.saveSession(db, { record, media, clips });
    assert.equal(outcome.committed, true);
    return { record, outcome };
  } finally {
    db.close();
  }
}

test('V2 session persists composable style, overrides, and media/clip blobs in remain-studio-v2', async () => {
  const factory = new IDBFactory();
  const db = await v2Session.openStudioDbV2(factory);
  try {
    assert.equal(v2Session.DB_NAME_V2, 'remain-studio-v2');
    assert.equal(v2Session.DB_VERSION_V2, 1);
    assert.equal(await v2Session.loadSessionV2(db), null);

    let state = v2Editor.createEditorV2({
      width: 1280,
      height: 720,
      durationInFrames: 300,
      style: cloneTemplateStyle('aurora'),
      cues: makeCues(),
      videoTrack: [clipRef('a'), clipRef('b')],
    });
    state = v2Editor.editorReducerV2(state, {
      type: 'updateCueStyleOverride',
      cueIndex: 0,
      patch: { typography: { font: 'cormorant' }, effects: { hookEntrance: null } },
    });

    const record = v2Session.buildSessionRecordV2({
      project: v2Editor.toProjectV2(state),
      cues: state.cues,
      length: state.durationInFrames,
      media: { audio: { name: 'song.mp3', seconds: 10 }, video: null },
      view: { pxPerSec: 30, scrollX: 8 },
      savedAt: 1_700_000_111_000,
    });

    const saveRes = await v2Session.saveSessionV2(db, {
      record,
      media: { audio: { name: 'song.mp3', seconds: 10, blob: makeBlob('a-bytes') }, video: null },
      clips: { a: clipEntry('clip-a', 'v1'), b: clipEntry('clip-b', 'v2') },
    });
    assert.equal(saveRes.committed, true);
    assert.equal(saveRes.quotaExceeded, false);
    assert.deepEqual(saveRes.missingMedia, { audio: null, video: null, clipIds: [] });

    // Edit project style without passing clips -> clips a & b stay intact!
    const edited = v2Editor.editorReducerV2(state, {
      type: 'updateProjectStyle',
      patch: { appearance: { color: '#abcdef' } },
    });
    const record2 = v2Session.buildSessionRecordV2({
      project: v2Editor.toProjectV2(edited),
      length: edited.durationInFrames,
      media: { audio: { name: 'song.mp3', seconds: 10 }, video: null },
    });
    const secondSave = await v2Session.saveSessionV2(db, {
      record: record2,
      expectedWriteId: saveRes.writeId,
    });
    assert.equal(secondSave.committed, true);

    const restored = await v2Session.loadSessionV2(db);
    const parsed = v2Project.parseProjectFileV2(restored.record.json);
    assert.equal(parsed.style.appearance.color, '#abcdef');
    assert.equal(parsed.cues[0].styleOverride.typography.font, 'cormorant');
    assert.equal(parsed.cues[0].styleOverride.effects.hookEntrance, null);
    assert.deepEqual(parsed.media, { audio: 'song.mp3', video: null });
    assert.equal(await restored.media.audio.blob.text(), 'a-bytes');
    assert.equal(await restored.clips.a.blob.text(), 'clip-a');
    assert.equal(await restored.clips.b.blob.text(), 'clip-b');

    // Stale-write protection rejects outdated expectedWriteId.
    const stale = await v2Session.saveSessionV2(db, {
      record,
      expectedWriteId: saveRes.writeId,
    });
    assert.equal(stale.committed, false);
    assert.equal(stale.writeId, secondSave.writeId);
  } finally {
    db.close();
  }
});

test('absent V1 DB detection uses databases() and non-creating fallback without spawning remain-studio', async () => {
  const factory = new IDBFactory();
  assert.equal(await v2Session.detectExistingV1Db(factory), false);
  assert.equal(await v2Session.detectExistingV1Db(factory, { forceFallback: true }), false);
  assert.deepEqual(await factory.databases(), []);

  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    const res = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db,
      forceFallbackDiscovery: true,
    });
    assert.equal(res.status, 'no-legacy-session');
    assert.equal(res.committed, true);
    assert.equal(res.verified, true);
    const dbNames = (await factory.databases()).map((d) => d.name);
    assert.deepEqual(dbNames, ['remain-studio-v2']);
  } finally {
    v2Db.close();
  }
});

test('first-run migration reads V1 strictly readonly, preserves backup, copies media, and stays idempotent', async () => {
  const factory = new IDBFactory();
  const marked = v1Project.setWordStart(makeCues(), 0, 1, 1.5, 10);
  marked[1].hook = true;
  const legacyProject = makeV1LegacyProject({
    cues: marked,
    effect: { ...v1Effects.PRESETS.whisper, motion: { wipe: true } },
    videoTrack: [clipRef('m1')],
  });

  const { record: v1Saved } = await seedRealV1Session(factory, {
    project: legacyProject,
    cues: marked,
    media: { audio: { name: 'whisper.mp3', seconds: 10, blob: makeBlob('v1-audio') }, video: null },
    clips: { m1: clipEntry('v1-clip-m1', 'c1') },
  });

  // Spy on factory.open to prove migration NEVER opens a readwrite transaction on V1 DB.
  const origOpen = factory.open.bind(factory);
  const v1TxModes = [];
  const spiedFactory = {
    databases: () => factory.databases(),
    open(name, version) {
      const req = version === undefined ? origOpen(name) : origOpen(name, version);
      if (name === v1Session.DB_NAME) {
        const origSuccess = req.onsuccess;
        req.addEventListener('success', () => {
          const db = req.result;
          const origTx = db.transaction.bind(db);
          db.transaction = (stores, mode = 'readonly') => {
            v1TxModes.push(mode);
            if (mode !== 'readonly') {
              throw new Error(`Forbidden V1 write transaction mode: ${mode}`);
            }
            return origTx(stores, mode);
          };
        });
        void origSuccess;
      }
      return req;
    },
  };

  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    const outcome = await v2Session.migrateV1SessionToV2({
      indexedDB: spiedFactory,
      v2Db,
      now: 1_700_000_222_000,
    });
    assert.equal(outcome.status, 'completed');
    assert.equal(outcome.committed, true);
    assert.equal(outcome.verified, true);
    assert.deepEqual(v1TxModes, ['readonly']);
    assert.equal(outcome.backup.json, v1Saved.json);

    const restoredV2 = await v2Session.loadSessionV2(v2Db);
    const parsedV2 = v2Project.parseProjectFileV2(restoredV2.record.json);
    assert.equal(parsedV2.style.backgroundDefaults.implicitWhisperAtmosphere, true);
    assert.equal(parsedV2.style.effects.wordAnim.id, 'karaoke-wipe');
    assert.equal(parsedV2.cues[0].words[1].confirmed, true);
    assert.deepEqual(parsedV2.media, { audio: 'whisper.mp3', video: null });
    assert.equal(await restoredV2.media.audio.blob.text(), 'v1-audio');
    assert.equal(await restoredV2.clips.m1.blob.text(), 'v1-clip-m1');

    // Second run is idempotent and does not reopen V1.
    const secondRun = await v2Session.migrateV1SessionToV2({
      indexedDB: spiedFactory,
      v2Db,
    });
    assert.equal(secondRun.status, 'already-exists');
    assert.equal(secondRun.committed, false);
    assert.deepEqual(v1TxModes, ['readonly']);

    // Clearing V2 keeps backup intact and prevents stale V1 re-import on reload.
    await v2Session.clearSessionV2(v2Db);
    assert.equal((await v2Session.readLegacyV1Backup(v2Db)).json, v1Saved.json);
    const afterReset = await v2Session.migrateV1SessionToV2({
      indexedDB: spiedFactory,
      v2Db,
    });
    assert.equal(afterReset.status, 'already-reset');
    assert.equal(await v2Session.loadSessionV2(v2Db), null);
  } finally {
    v2Db.close();
  }
});

test('missing legacy blobs and partial video clips preserve filenames and report explicit diagnostics', async () => {
  const factory = new IDBFactory();
  const project = makeV1LegacyProject({
    videoTrack: [clipRef('kept'), clipRef('missingClip')],
  });
  // Save only partial blobs in V1: audio filename recorded on record, but video & missingClip omitted in store.
  const v1Db = await v1Session.openStudioDb(factory);
  const record = v1Session.buildSessionRecord({
    project,
    cues: project.cues,
    length: 300,
    media: { audio: { name: 'song.mp3', seconds: 8 }, video: { name: 'video.mp4', seconds: 8 } },
  });
  await v1Session.saveSession(v1Db, {
    record,
    media: { audio: { name: 'song.mp3', seconds: 8, blob: makeBlob('audio-ok') }, video: null },
    clips: { kept: clipEntry('kept-bytes', 'v1') },
  });
  // Put raw record with filename references intact so V1 simulates missing/evicted video blob.
  await new Promise((resolve, reject) => {
    const tx = v1Db.transaction([v1Session.SESSION_STORE], 'readwrite');
    tx.objectStore(v1Session.SESSION_STORE).put(record, v1Session.SESSION_KEY);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  v1Db.close();

  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    const outcome = await v2Session.migrateV1SessionToV2({ indexedDB: factory, v2Db });
    assert.equal(outcome.status, 'completed');
    assert.equal(outcome.verified, true);
    assert.deepEqual(outcome.missingMedia, {
      audio: null,
      video: 'video.mp4',
      clipIds: ['missingClip'],
    });
    const restored = await v2Session.loadSessionV2(v2Db);
    assert.deepEqual(restored.missingMedia, outcome.missingMedia);
    assert.equal(await restored.media.audio.blob.text(), 'audio-ok');
    assert.equal(await restored.clips.kept.blob.text(), 'kept-bytes');
    assert.equal(restored.media.video, null);
  } finally {
    v2Db.close();
  }
});

test('quota failure falls back to metadata-only preserving V1, backup, filenames, and allows retry', async () => {
  const factory = new IDBFactory();
  await seedRealV1Session(factory, {
    project: makeV1LegacyProject({ videoTrack: [clipRef('c1')] }),
    media: {
      audio: { name: 'song.mp3', seconds: 10, blob: makeBlob('audio-bytes') },
      video: null,
    },
    clips: { c1: clipEntry('clip-bytes', 'v1') },
  });

  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    // 1. Pre-flight insufficient quota check skips blob copies gracefully.
    const preflightFail = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db,
      estimateQuota: async () => ({ sufficient: false, availableBytes: 10, requiredBytes: 1000 }),
    });
    assert.equal(preflightFail.status, 'completed-metadata-only');
    assert.equal(preflightFail.quotaExceeded, true);
    assert.deepEqual(preflightFail.failedKinds, ['audio']);
    assert.deepEqual(preflightFail.failedClipIds, ['c1']);
    assert.deepEqual(preflightFail.missingMedia, {
      audio: 'song.mp3',
      video: null,
      clipIds: ['c1'],
    });
    assert.ok(await v2Session.readLegacyV1Backup(v2Db));

    // User edits styles in V2 BEFORE retrying media copy.
    const preRetrySession = await v2Session.loadSessionV2(v2Db);
    const parsedPre = v2Project.parseProjectFileV2(preRetrySession.record.json);
    parsedPre.style = cloneTemplateStyle('aurora');
    const updatedRecord = v2Session.buildSessionRecordV2({
      project: parsedPre,
      length: parsedPre.durationInFrames,
      media: { audio: 'song.mp3', video: null },
    });
    await v2Session.saveSessionV2(v2Db, {
      record: updatedRecord,
      expectedWriteId: preRetrySession.writeId,
    });

    // 2. Retry media copy once quota frees up -> preserves newer aurora style AND copies blobs!
    const retried = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db,
      allowMediaRetry: true,
    });
    assert.equal(retried.status, 'completed');
    assert.equal(retried.quotaExceeded, false);
    assert.deepEqual(retried.missingMedia, { audio: null, video: null, clipIds: [] });

    const finalLoaded = await v2Session.loadSessionV2(v2Db);
    assert.equal(v2Project.parseProjectFileV2(finalLoaded.record.json).style.templateId, 'aurora');
    assert.equal(await finalLoaded.media.audio.blob.text(), 'audio-bytes');
    assert.equal(await finalLoaded.clips.c1.blob.text(), 'clip-bytes');
  } finally {
    v2Db.close();
  }

  // 3. Commit-level QuotaExceededError on fresh DB also falls back safely to metadata-only.
  const factory2 = new IDBFactory();
  await seedRealV1Session(factory2, {
    project: makeV1LegacyProject(),
    media: { audio: { name: 'track.mp3', seconds: 10, blob: makeBlob('big-audio') }, video: null },
  });
  const v2Db2 = await v2Session.openStudioDbV2(factory2);
  try {
    let injected = false;
    const quotaWrapped = overridePuts(v2Db2, (storeName) => {
      if (!injected && storeName === v2Session.SESSION_STORE_V2) {
        injected = true;
        throw new DOMException('quota exceeded at commit', 'QuotaExceededError');
      }
    });
    // Use wrapped transaction for write + real v2Db for verification read:
    const outcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factory2,
      v2Db: {
        transaction: (...args) =>
          args[1] === 'readwrite' ? quotaWrapped.transaction(...args) : v2Db2.transaction(...args),
      },
    });
    assert.equal(outcome.status, 'completed-metadata-only');
    assert.equal(outcome.quotaExceeded, true);
    assert.equal(outcome.missingMedia.audio, 'track.mp3');
  } finally {
    v2Db2.close();
  }
});

test('aborted transaction interruption recovers cleanly on retry, and concurrent tabs never overwrite winners', async () => {
  const factory = new IDBFactory();
  await seedRealV1Session(factory, {
    project: makeV1LegacyProject({ effect: { ...v1Effects.PRESETS.aurora } }),
    media: { audio: { name: 'a.mp3', seconds: 5, blob: makeBlob('bytes') }, video: null },
  });

  // 1. Interruption / transaction abort leaves V2 empty, then retry succeeds cleanly.
  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    const crashingDb = overridePuts(v2Db, (storeName) => {
      if (storeName === v2Session.SESSION_STORE_V2) {
        throw new DOMException('simulated power loss', 'UnknownError');
      }
    });
    await assert.rejects(
      v2Session.migrateV1SessionToV2({ indexedDB: factory, v2Db: crashingDb }),
      { name: 'UnknownError' },
    );
    assert.equal(await v2Session.loadSessionV2(v2Db), null);
    assert.equal(await v2Session.readMigrationState(v2Db), null);

    // Retry after reload succeeds!
    const recovered = await v2Session.migrateV1SessionToV2({ indexedDB: factory, v2Db });
    assert.equal(recovered.status, 'completed');
    assert.equal(recovered.verified, true);
  } finally {
    v2Db.close();
  }

  // 2. Concurrent migration across two tabs on the same IDBFactory: exactly one wins!
  const raceFactory = new IDBFactory();
  await seedRealV1Session(raceFactory, {
    project: makeV1LegacyProject(),
    media: { audio: { name: 'race.mp3', seconds: 5, blob: makeBlob('race-bytes') }, video: null },
  });
  const tab1 = await v2Session.openStudioDbV2(raceFactory);
  const tab2 = await v2Session.openStudioDbV2(raceFactory);
  try {
    const [res1, res2] = await Promise.all([
      v2Session.migrateV1SessionToV2({ indexedDB: raceFactory, v2Db: tab1 }),
      v2Session.migrateV1SessionToV2({ indexedDB: raceFactory, v2Db: tab2 }),
    ]);
    const committedCount = [res1, res2].filter((r) => r.committed).length;
    const skippedCount = [res1, res2].filter((r) => r.status === 'skipped-concurrent-winner').length;
    assert.equal(committedCount, 1);
    assert.equal(skippedCount, 1);
    assert.ok(await v2Session.loadSessionV2(tab1));
  } finally {
    tab1.close();
    tab2.close();
  }

  // 3. Existing newer V2 session appearing after V1 read refuses to be overwritten.
  const overwriteFactory = new IDBFactory();
  await seedRealV1Session(overwriteFactory, {
    project: makeV1LegacyProject({ effect: { ...v1Effects.PRESETS.classic } }),
  });
  const slowTab = await v2Session.openStudioDbV2(overwriteFactory);
  const fastTab = await v2Session.openStudioDbV2(overwriteFactory);
  try {
    let newerRecord;
    const raceOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: overwriteFactory,
      v2Db: slowTab,
      hooks: {
        async afterV1Read() {
          const freshState = v2Editor.createEditorV2({
            style: cloneTemplateStyle('hk97'),
            cues: makeCues(),
          });
          newerRecord = v2Session.buildSessionRecordV2({
            project: v2Editor.toProjectV2(freshState),
            length: freshState.durationInFrames,
          });
          await v2Session.saveSessionV2(fastTab, { record: newerRecord });
        },
      },
    });
    assert.equal(raceOutcome.status, 'skipped-concurrent-winner');
    assert.equal(raceOutcome.committed, false);
    const current = await v2Session.loadSessionV2(fastTab);
    assert.equal(v2Project.parseProjectFileV2(current.record.json).style.templateId, 'hk97');
  } finally {
    slowTab.close();
    fastTab.close();
  }
});

test('Task 7: full V1 -> V2 -> V1 rollback -> V1/V2 orphan pruning leaves databases completely isolated', async () => {
  const factory = new IDBFactory();

  // Step 1: Create real legacy V1 session using V1 session.mjs.
  const initialV1Project = makeV1LegacyProject({
    effect: { ...v1Effects.PRESETS.aurora, motion: { flow: true } },
    videoTrack: [clipRef('v1clip')],
  });
  const { record: v1InitialRecord } = await seedRealV1Session(factory, {
    project: initialV1Project,
    media: { audio: { name: 'song.mp3', seconds: 10, blob: makeBlob('audio-shared') }, video: null },
    clips: { v1clip: clipEntry('v1-clip-bytes', 'c1') },
  });

  // Step 2: Import into isolated V2 database.
  const v2Db = await v2Session.openStudioDbV2(factory);
  try {
    const imported = await v2Session.migrateV1SessionToV2({ indexedDB: factory, v2Db });
    assert.equal(imported.status, 'completed');

    // Step 3: Modify composable styles and add a V2-only clip + V2 orphan clip.
    const v2Loaded = await v2Session.loadSessionV2(v2Db);
    const v2Parsed = v2Project.parseProjectFileV2(v2Loaded.record.json);
    v2Parsed.style = cloneTemplateStyle('whisper');
    v2Parsed.style.typography.font = 'cormorant';
    v2Parsed.videoTrack = [clipRef('v1clip'), clipRef('v2only')];
    const v2UpdatedRecord = v2Session.buildSessionRecordV2({
      project: v2Parsed,
      length: v2Parsed.durationInFrames,
      media: { audio: 'song.mp3', video: null },
    });
    const v2Saved = await v2Session.saveSessionV2(v2Db, {
      record: v2UpdatedRecord,
      clips: {
        v1clip: clipEntry('v1-clip-bytes', 'c1'),
        v2only: clipEntry('v2-exclusive-bytes', 'v2-1'),
      },
      expectedWriteId: v2Loaded.writeId,
    });
    assert.equal(v2Saved.committed, true);

    // Seed an orphan inside V2 MEDIA_STORE_V2 to test V2 pruning isolation too.
    await new Promise((resolve, reject) => {
      const tx = v2Db.transaction([v2Session.MEDIA_STORE_V2], 'readwrite');
      tx.objectStore(v2Session.MEDIA_STORE_V2).put(clipEntry('v2-orphan'), 'clip:v2-orphan');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });

    // Step 4 & 5: Roll back to V1 session.mjs -> overwrite V1 project, drop V1's clip, and run V1 orphan pruning!
    const v1Db = await v1Session.openStudioDb(factory);
    try {
      const v1Replaced = v1Session.buildSessionRecord({
        project: makeV1LegacyProject({ effect: { ...v1Effects.PRESETS.classic }, videoTrack: [] }),
        cues: makeCues(),
        length: 300,
        media: {},
      });
      await v1Session.saveSession(v1Db, { record: v1Replaced, media: {}, clips: {} });
      await new Promise((resolve, reject) => {
        const tx = v1Db.transaction([v1Session.MEDIA_STORE], 'readwrite');
        tx.objectStore(v1Session.MEDIA_STORE).put(clipEntry('v1-orphan'), 'clip:v1-orphan');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      await v1Session.loadSession(v1Db, { pruneLegacyOrphans: true });
      assert.deepEqual(await storedKeys(v1Db, v1Session.MEDIA_STORE), []);
    } finally {
      v1Db.close();
    }

    // Step 6 & 7: Prune V2 orphans, then reload V2 -> V2 styles, clips, audio, and V1 backup are 100% intact!
    const restoredV2 = await v2Session.loadSessionV2(v2Db, { pruneOrphans: true });
    assert.deepEqual(await storedKeys(v2Db, v2Session.MEDIA_STORE_V2), [
      'audio',
      'clip:v1clip',
      'clip:v2only',
    ]);
    const finalParsedV2 = v2Project.parseProjectFileV2(restoredV2.record.json);
    assert.equal(finalParsedV2.style.templateId, 'whisper');
    assert.equal(finalParsedV2.style.typography.font, 'cormorant');
    assert.equal(await restoredV2.media.audio.blob.text(), 'audio-shared');
    assert.equal(await restoredV2.clips.v1clip.blob.text(), 'v1-clip-bytes');
    assert.equal(await restoredV2.clips.v2only.blob.text(), 'v2-exclusive-bytes');
    assert.equal((await v2Session.readLegacyV1Backup(v2Db)).json, v1InitialRecord.json);
  } finally {
    v2Db.close();
  }
});

test('atomic V2 replacement retains previous commit on error and handles unavailable sessionStorage', async () => {
  const factory = new IDBFactory();
  const db = await v2Session.openStudioDbV2(factory);
  try {
    const initial = v2Editor.createEditorV2({ cues: makeCues(), videoTrack: [clipRef('old')] });
    const oldRec = v2Session.buildSessionRecordV2({
      project: v2Editor.toProjectV2(initial),
      length: 300,
    });
    await v2Session.saveSessionV2(db, {
      record: oldRec,
      clips: { old: clipEntry('old-bytes', 'v1') },
    });

    const failing = overridePuts(db, (store) => {
      if (store === v2Session.SESSION_STORE_V2) {
        throw new DOMException('write failed', 'UnknownError');
      }
    });
    const next = v2Editor.createEditorV2({ cues: makeCues(), videoTrack: [clipRef('new')] });
    const nextRec = v2Session.buildSessionRecordV2({
      project: v2Editor.toProjectV2(next),
      length: 300,
    });
    await assert.rejects(
      v2Session.saveSessionV2(failing, {
        record: nextRec,
        clips: { new: clipEntry('new-bytes', 'v2') },
      }),
      { name: 'UnknownError' },
    );
    const loaded = await v2Session.loadSessionV2(db);
    assert.equal(loaded.record.json, oldRec.json);
    assert.equal(await loaded.clips.old.blob.text(), 'old-bytes');
    assert.deepEqual(await storedKeys(db, v2Session.MEDIA_STORE_V2), ['clip:old']);
  } finally {
    db.close();
  }

  const throwing = {
    setItem: () => {
      throw new Error('blocked');
    },
    getItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.doesNotThrow(() => v2Session.rememberJobIdV2('job-v2', throwing));
  assert.equal(v2Session.readJobIdV2(throwing), null);
  assert.doesNotThrow(() => v2Session.forgetJobIdV2(throwing));
});

test('Step 0: metadata-only migration retry never overwrites newer V2 user media decisions', async () => {
  const seedMetadataOnly = async (factory) => {
    const cues = makeCues();
    await seedRealV1Session(factory, {
      project: makeV1LegacyProject({
        cues,
        videoTrack: [clipRef('c1'), clipRef('c2')],
      }),
      media: {
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('v1-audio-bytes') },
        video: { name: 'v1-bg.mp4', seconds: 10, blob: makeBlob('v1-video-bytes') },
      },
      clips: {
        c1: { name: 'clip-1.mp4', seconds: 4, blob: makeBlob('v1-clip-1'), version: 'v1-c1' },
        c2: { name: 'clip-2.mp4', seconds: 4, blob: makeBlob('v1-clip-2'), version: 'v1-c2' },
      },
    });
    const db = await v2Session.openStudioDbV2(factory);
    const initial = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db: db,
      estimateQuota: async () => ({ sufficient: false, availableBytes: 0, requiredBytes: 100 }),
    });
    assert.equal(initial.status, 'completed-metadata-only');
    return db;
  };

  // 1 & 2 & 3 & 4: Replaced audio (new name + same name), removed video, relinked clip (new blob + renamed), deleted clip.
  const factory1 = new IDBFactory();
  const db1 = await seedMetadataOnly(factory1);
  try {
    const loaded1 = await v2Session.loadSessionV2(db1);
    const project1 = v2Project.parseProjectFileV2(loaded1.record.json);
    // Delete clip c2, rename c1 to relinked-c1.mp4.
    project1.videoTrack = [{ ...project1.videoTrack[0], name: 'relinked-c1.mp4' }];
    const rec1 = v2Session.buildSessionRecordV2({
      project: project1,
      length: project1.durationInFrames,
      media: { audio: 'v2-replaced.mp3', video: null },
    });
    const save1 = await v2Session.saveSessionV2(db1, {
      record: rec1,
      media: {
        audio: { name: 'v2-replaced.mp3', seconds: 12, blob: makeBlob('v2-audio-bytes') },
        video: null,
      },
      clips: {
        c1: { name: 'relinked-c1.mp4', seconds: 5, blob: makeBlob('v2-clip-1-bytes'), version: 'v2-c1' },
      },
      expectedWriteId: loaded1.writeId,
    });
    assert.equal(save1.committed, true);

    const retry1 = await v2Session.migrateV1SessionToV2({
      indexedDB: factory1,
      v2Db: db1,
      allowMediaRetry: true,
    });
    assert.equal(retry1.status, 'completed');
    assert.equal(retry1.quotaExceeded, false);
    assert.deepEqual(retry1.missingMedia, { audio: null, video: null, clipIds: [] });

    const final1 = await v2Session.loadSessionV2(db1);
    const parsed1 = v2Project.parseProjectFileV2(final1.record.json);
    assert.deepEqual(parsed1.media, { audio: 'v2-replaced.mp3', video: null });
    assert.equal(await final1.media.audio.blob.text(), 'v2-audio-bytes');
    assert.equal(final1.media.video, null);
    assert.equal(await final1.clips.c1.blob.text(), 'v2-clip-1-bytes');
    assert.equal(final1.clips.c2, undefined);
    assert.deepEqual(await storedKeys(db1, v2Session.MEDIA_STORE_V2), ['audio', 'clip:c1']);
  } finally {
    db1.close();
  }

  // Same-filename replacement & metadata-only relink (renamed clip without blob yet) also stay protected.
  const factorySame = new IDBFactory();
  const dbSame = await seedMetadataOnly(factorySame);
  try {
    const loadedSame = await v2Session.loadSessionV2(dbSame);
    const projectSame = v2Project.parseProjectFileV2(loadedSame.record.json);
    projectSame.videoTrack = [{ ...projectSame.videoTrack[0], name: 'clip-1-v2.mp4' }];
    const recSame = v2Session.buildSessionRecordV2({
      project: projectSame,
      length: projectSame.durationInFrames,
      media: { audio: 'v1-song.mp3', video: null },
    });
    await v2Session.saveSessionV2(dbSame, {
      record: recSame,
      media: {
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('v2-same-name-audio') },
        video: null,
      },
      expectedWriteId: loadedSame.writeId,
    });
    const retrySame = await v2Session.migrateV1SessionToV2({
      indexedDB: factorySame,
      v2Db: dbSame,
      allowMediaRetry: true,
    });
    assert.equal(retrySame.status, 'completed');
    const afterSame = await v2Session.loadSessionV2(dbSame);
    assert.equal(await afterSame.media.audio.blob.text(), 'v2-same-name-audio');
    assert.equal(afterSame.clips.c1, undefined);
    assert.deepEqual(retrySame.missingMedia, { audio: null, video: null, clipIds: ['c1'] });
  } finally {
    dbSame.close();
  }

  // 5: Concurrent media change during retry rejects retry cleanly and preserves winner's media.
  const factoryRace = new IDBFactory();
  const dbRaceA = await seedMetadataOnly(factoryRace);
  const dbRaceB = await v2Session.openStudioDbV2(factoryRace);
  try {
    const raceOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryRace,
      v2Db: dbRaceA,
      allowMediaRetry: true,
      hooks: {
        async afterV1Read() {
          const cur = await v2Session.loadSessionV2(dbRaceB);
          const proj = v2Project.parseProjectFileV2(cur.record.json);
          const rec = v2Session.buildSessionRecordV2({
            project: proj,
            length: proj.durationInFrames,
            media: { audio: 'concurrent.mp3', video: null },
          });
          await v2Session.saveSessionV2(dbRaceB, {
            record: rec,
            media: {
              audio: { name: 'concurrent.mp3', seconds: 9, blob: makeBlob('concurrent-audio') },
              video: null,
            },
            expectedWriteId: cur.writeId,
          });
        },
      },
    });
    assert.equal(raceOutcome.status, 'skipped-concurrent-winner');
    assert.equal(raceOutcome.committed, false);
    const winner = await v2Session.loadSessionV2(dbRaceB);
    assert.equal(await winner.media.audio.blob.text(), 'concurrent-audio');
    assert.equal(v2Project.parseProjectFileV2(winner.record.json).media.audio, 'concurrent.mp3');
  } finally {
    dbRaceA.close();
    dbRaceB.close();
  }
});

test('F5: metadata-only retry estimateQuota counts only eligible missing media without regressing concurrency or isolation', async () => {
  const seedTightRetry = async (factory, { partialV1 = false } = {}) => {
    const cues = makeCues();
    await seedRealV1Session(factory, {
      project: makeV1LegacyProject({
        cues,
        videoTrack: [clipRef('c1'), clipRef('c2'), ...(partialV1 ? [clipRef('c3')] : [])],
      }),
      media: {
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('x'.repeat(200)) },
        video: partialV1
          ? null
          : { name: 'v1-bg.mp4', seconds: 10, blob: makeBlob('x'.repeat(200)) },
      },
      clips: {
        c1: { name: 'clip-1.mp4', seconds: 4, blob: makeBlob('eligible-c1'), version: 'v1-c1' },
        c2: { name: 'clip-2.mp4', seconds: 4, blob: makeBlob('x'.repeat(200)), version: 'v1-c2' },
        ...(partialV1
          ? { c3: { name: 'clip-3.mp4', seconds: 4, blob: makeBlob('missing-on-disk'), version: 'v1-c3' } }
          : {}),
      },
    });
    if (partialV1) {
      // Remove c3 blob directly from V1 storage to simulate partial V1 media availability.
      const v1Db = await new Promise((resolve, reject) => {
        const req = factory.open('remain-studio', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = v1Db.transaction(['media'], 'readwrite');
      tx.objectStore('media').delete('clip:c3');
      await new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onabort = () => rej(tx.error);
      });
      v1Db.close();
    }
    const db = await v2Session.openStudioDbV2(factory);
    const initial = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db: db,
      estimateQuota: async () => ({ sufficient: false, availableBytes: 0, requiredBytes: 999 }),
    });
    assert.equal(initial.status, 'completed-metadata-only');
    return db;
  };

  // 1-7: Deleted clip c2, removed video, different-name replaced audio (no blob or new blob),
  // same-name replaced existing V2 audio blob, and partially missing V1 c3:
  // only eligible missing `clip:c1` reaches estimateQuota, so tight 50-byte quota passes!
  const factory1 = new IDBFactory();
  const db1 = await seedTightRetry(factory1, { partialV1: true });
  try {
    const cur = await v2Session.loadSessionV2(db1);
    const proj = v2Project.parseProjectFileV2(cur.record.json);
    // Keep c1 & c3 active, delete c2, rename c3 (relinked name).
    proj.videoTrack = [proj.videoTrack[0], { ...proj.videoTrack[2], name: 'relinked-c3.mp4' }];
    const rec = v2Session.buildSessionRecordV2({
      project: proj,
      length: proj.durationInFrames,
      media: { audio: 'v1-song.mp3', video: null },
    });
    await v2Session.saveSessionV2(db1, {
      record: rec,
      media: {
        // Same-filename replacement already present in V2 storage -> must be excluded from retry quota.
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('v2-same-filename-audio') },
        video: null,
      },
      expectedWriteId: cur.writeId,
    });

    const seenKeys = [];
    const retry = await v2Session.migrateV1SessionToV2({
      indexedDB: factory1,
      v2Db: db1,
      allowMediaRetry: true,
      estimateQuota: async (candidates) => {
        seenKeys.push(...candidates.keys());
        const totalBytes = [...candidates.values()].reduce(
          (sum, entry) => sum + (entry.blob?.size ?? 0),
          0,
        );
        return { sufficient: totalBytes <= 50, availableBytes: 50, requiredBytes: totalBytes };
      },
    });
    assert.deepEqual(seenKeys, ['clip:c1']);
    assert.equal(retry.status, 'completed');
    assert.equal(retry.quotaExceeded, false);
    assert.deepEqual(retry.missingMedia, { audio: null, video: null, clipIds: ['c3'] });

    const final = await v2Session.loadSessionV2(db1);
    assert.equal(await final.media.audio.blob.text(), 'v2-same-filename-audio');
    assert.equal(final.media.video, null);
    assert.equal(await final.clips.c1.blob.text(), 'eligible-c1');
    assert.equal(final.clips.c2, undefined);
    assert.equal(final.clips.c3, undefined);
  } finally {
    db1.close();
  }

  // Different-filename audio & video replacements + existing clip blob -> zero eligible candidates, estimateQuota skipped.
  const factoryZero = new IDBFactory();
  const dbZero = await seedTightRetry(factoryZero);
  try {
    const cur = await v2Session.loadSessionV2(dbZero);
    const proj = v2Project.parseProjectFileV2(cur.record.json);
    proj.videoTrack = [proj.videoTrack[0]];
    const rec = v2Session.buildSessionRecordV2({
      project: proj,
      length: proj.durationInFrames,
      media: { audio: 'v2-renamed-song.mp3', video: 'v2-renamed-video.mp4' },
    });
    await v2Session.saveSessionV2(dbZero, {
      record: rec,
      media: {
        audio: { name: 'v2-renamed-song.mp3', seconds: 8, blob: makeBlob('new-v2-audio') },
        video: { name: 'v2-renamed-video.mp4', seconds: 8, blob: makeBlob('new-v2-video') },
      },
      clips: {
        c1: { name: 'clip-1.mp4', seconds: 4, blob: makeBlob('existing-v2-c1'), version: 'v2' },
      },
      expectedWriteId: cur.writeId,
    });

    let estimatorCalled = false;
    const retryZero = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryZero,
      v2Db: dbZero,
      allowMediaRetry: true,
      estimateQuota: async () => {
        estimatorCalled = true;
        return { sufficient: false, availableBytes: 0, requiredBytes: 1 };
      },
    });
    assert.equal(estimatorCalled, false);
    assert.equal(retryZero.status, 'completed');
    assert.equal(retryZero.quotaExceeded, false);
    const afterZero = await v2Session.loadSessionV2(dbZero);
    assert.equal(await afterZero.clips.c1.blob.text(), 'existing-v2-c1');
    assert.equal(afterZero.clips.c2, undefined);
  } finally {
    dbZero.close();
  }

  // 8: Concurrent edit between estimateQuota and Phase 4 commit triggers skipped-concurrent-winner.
  const factoryRace = new IDBFactory();
  const dbRaceA = await seedTightRetry(factoryRace);
  const dbRaceB = await v2Session.openStudioDbV2(factoryRace);
  try {
    const raceOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryRace,
      v2Db: dbRaceA,
      allowMediaRetry: true,
      estimateQuota: async (candidates) => {
        assert.ok(candidates.has('clip:c1'));
        const curB = await v2Session.loadSessionV2(dbRaceB);
        const projB = v2Project.parseProjectFileV2(curB.record.json);
        const recB = v2Session.buildSessionRecordV2({
          project: projB,
          length: projB.durationInFrames,
          media: { audio: 'winner-during-quota.mp3', video: null },
        });
        await v2Session.saveSessionV2(dbRaceB, {
          record: recB,
          media: {
            audio: {
              name: 'winner-during-quota.mp3',
              seconds: 9,
              blob: makeBlob('winner-bytes'),
            },
            video: null,
          },
          expectedWriteId: curB.writeId,
        });
        return { sufficient: true, availableBytes: 10_000, requiredBytes: 100 };
      },
    });
    assert.equal(raceOutcome.status, 'skipped-concurrent-winner');
    assert.equal(raceOutcome.committed, false);
    const winner = await v2Session.loadSessionV2(dbRaceB);
    assert.equal(await winner.media.audio.blob.text(), 'winner-bytes');
  } finally {
    dbRaceA.close();
    dbRaceB.close();
  }
});

test('F5a: insufficient quota during metadata-only retry preserves CAS base, updates failed lists, recovers on later retry, and blocks concurrent writers', async () => {
  const seedRetryFixture = async (factory) => {
    const cues = makeCues();
    await seedRealV1Session(factory, {
      project: makeV1LegacyProject({
        cues,
        videoTrack: [clipRef('c1'), clipRef('c2')],
      }),
      media: {
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('v1-audio-bytes') },
        video: { name: 'v1-bg.mp4', seconds: 10, blob: makeBlob('v1-video-bytes') },
      },
      clips: {
        c1: { name: 'clip-1.mp4', seconds: 4, blob: makeBlob('eligible-c1'), version: 'v1-c1' },
        c2: { name: 'clip-2.mp4', seconds: 4, blob: makeBlob('v1-c2-bytes'), version: 'v1-c2' },
      },
    });
    const db = await v2Session.openStudioDbV2(factory);
    const initial = await v2Session.migrateV1SessionToV2({
      indexedDB: factory,
      v2Db: db,
      estimateQuota: async () => ({ sufficient: false, availableBytes: 0, requiredBytes: 999 }),
    });
    assert.equal(initial.status, 'completed-metadata-only');
    assert.deepEqual(initial.failedKinds, ['audio', 'video']);
    assert.deepEqual(initial.failedClipIds, ['c1', 'c2']);

    // Mutate V2: delete c2, explicitly remove video, replace same-named audio with new V2 bytes.
    const cur = await v2Session.loadSessionV2(db);
    const proj = v2Project.parseProjectFileV2(cur.record.json);
    proj.videoTrack = [proj.videoTrack[0]];
    const rec = v2Session.buildSessionRecordV2({
      project: proj,
      length: proj.durationInFrames,
      media: { audio: 'v1-song.mp3', video: null },
    });
    const saved = await v2Session.saveSessionV2(db, {
      record: rec,
      media: {
        audio: { name: 'v1-song.mp3', seconds: 10, blob: makeBlob('v2-same-filename-audio') },
        video: null,
      },
      expectedWriteId: cur.writeId,
    });
    assert.equal(saved.committed, true);
    return { db, expectedJson: rec.json };
  };

  // 1-6, 9: Genuine insufficient quota on retry -> completed-metadata-only with updated failed lists, then subsequent retry recovers.
  const factory1 = new IDBFactory();
  const { db: db1, expectedJson } = await seedRetryFixture(factory1);
  try {
    const quotaKeys = [];
    const retryInsufficient = await v2Session.migrateV1SessionToV2({
      indexedDB: factory1,
      v2Db: db1,
      allowMediaRetry: true,
      estimateQuota: async (candidates) => {
        quotaKeys.push([...candidates.keys()]);
        return { sufficient: false, availableBytes: 1, requiredBytes: 11 };
      },
    });
    assert.deepEqual(quotaKeys, [['clip:c1']]);
    assert.equal(retryInsufficient.status, 'completed-metadata-only');
    assert.equal(retryInsufficient.committed, true);
    assert.equal(retryInsufficient.verified, true);
    assert.equal(retryInsufficient.quotaExceeded, true);
    assert.deepEqual(retryInsufficient.failedKinds, []);
    assert.deepEqual(retryInsufficient.failedClipIds, ['c1']);
    assert.deepEqual(retryInsufficient.missingMedia, { audio: null, video: null, clipIds: ['c1'] });

    const persistedState = await v2Session.readMigrationState(db1);
    assert.equal(persistedState.status, 'completed-metadata-only');
    assert.deepEqual(persistedState.failedKinds, []);
    assert.deepEqual(persistedState.failedClipIds, ['c1']);

    const midLoad = await v2Session.loadSessionV2(db1);
    assert.equal(midLoad.record.json, expectedJson);
    assert.equal(await midLoad.media.audio.blob.text(), 'v2-same-filename-audio');
    assert.equal(midLoad.media.video, null);
    assert.equal(midLoad.clips.c1, undefined);
    assert.equal(midLoad.clips.c2, undefined);

    // Subsequent retry succeeds once sufficient quota becomes available.
    const retryRecover = await v2Session.migrateV1SessionToV2({
      indexedDB: factory1,
      v2Db: db1,
      allowMediaRetry: true,
      estimateQuota: async (candidates) => {
        assert.deepEqual([...candidates.keys()], ['clip:c1']);
        return { sufficient: true, availableBytes: 1000, requiredBytes: 11 };
      },
    });
    assert.equal(retryRecover.status, 'completed');
    assert.equal(retryRecover.committed, true);
    assert.equal(retryRecover.verified, true);
    assert.equal(retryRecover.quotaExceeded, false);
    assert.deepEqual(retryRecover.failedKinds, []);
    assert.deepEqual(retryRecover.failedClipIds, []);
    assert.deepEqual(retryRecover.missingMedia, { audio: null, video: null, clipIds: [] });

    const finalState = await v2Session.readMigrationState(db1);
    assert.equal(finalState.status, 'completed');
    assert.deepEqual(finalState.failedKinds, []);
    assert.deepEqual(finalState.failedClipIds, []);

    const finalLoad = await v2Session.loadSessionV2(db1);
    assert.equal(finalLoad.record.json, expectedJson);
    assert.equal(await finalLoad.media.audio.blob.text(), 'v2-same-filename-audio');
    assert.equal(finalLoad.media.video, null);
    assert.equal(await finalLoad.clips.c1.blob.text(), 'eligible-c1');
    assert.equal(finalLoad.clips.c2, undefined);

    // Verify V1 remain-studio stayed completely untouched.
    const v1Check = await v1Session.openStudioDb(factory1);
    const v1SessionData = await v1Session.loadSession(v1Check);
    assert.equal(await v1SessionData.media.audio.blob.text(), 'v1-audio-bytes');
    assert.equal(await v1SessionData.media.video.blob.text(), 'v1-video-bytes');
    assert.equal(await v1SessionData.clips.c2.blob.text(), 'v1-c2-bytes');
    v1Check.close();
  } finally {
    db1.close();
  }

  // 7: Concurrent writer during estimateQuota when estimateQuota returns sufficient: false triggers skipped-concurrent-winner.
  const factoryRace = new IDBFactory();
  const { db: dbRaceA } = await seedRetryFixture(factoryRace);
  const dbRaceB = await v2Session.openStudioDbV2(factoryRace);
  try {
    const raceOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryRace,
      v2Db: dbRaceA,
      allowMediaRetry: true,
      estimateQuota: async () => {
        const curB = await v2Session.loadSessionV2(dbRaceB);
        const projB = v2Project.parseProjectFileV2(curB.record.json);
        const recB = v2Session.buildSessionRecordV2({
          project: projB,
          length: projB.durationInFrames,
          media: { audio: 'winner-insufficient-quota.mp3', video: null },
        });
        await v2Session.saveSessionV2(dbRaceB, {
          record: recB,
          media: {
            audio: {
              name: 'winner-insufficient-quota.mp3',
              seconds: 9,
              blob: makeBlob('winner-bytes'),
            },
            video: null,
          },
          expectedWriteId: curB.writeId,
        });
        return { sufficient: false, availableBytes: 0, requiredBytes: 11 };
      },
    });
    assert.equal(raceOutcome.status, 'skipped-concurrent-winner');
    assert.equal(raceOutcome.committed, false);
    const winner = await v2Session.loadSessionV2(dbRaceB);
    assert.equal(await winner.media.audio.blob.text(), 'winner-bytes');
  } finally {
    dbRaceA.close();
    dbRaceB.close();
  }

  // 8a: Commit-time QuotaExceededError fallback preserves capturedRetryBaseWriteId without false conflict.
  const factoryFallback = new IDBFactory();
  const { db: dbFallback } = await seedRetryFixture(factoryFallback);
  try {
    let injected = false;
    const wrapped = overridePuts(dbFallback, (storeName) => {
      if (!injected && storeName === v2Session.SESSION_STORE_V2) {
        injected = true;
        throw new DOMException('quota exceeded at retry commit', 'QuotaExceededError');
      }
    });
    const fallbackOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryFallback,
      v2Db: {
        transaction: (...args) =>
          args[1] === 'readwrite' ? wrapped.transaction(...args) : dbFallback.transaction(...args),
      },
      allowMediaRetry: true,
      estimateQuota: async () => ({ sufficient: true, availableBytes: 1000, requiredBytes: 11 }),
    });
    assert.equal(injected, true);
    assert.equal(fallbackOutcome.status, 'completed-metadata-only');
    assert.equal(fallbackOutcome.committed, true);
    assert.equal(fallbackOutcome.verified, true);
    assert.equal(fallbackOutcome.quotaExceeded, true);
    assert.deepEqual(fallbackOutcome.failedKinds, []);
    assert.deepEqual(fallbackOutcome.failedClipIds, ['c1']);
  } finally {
    dbFallback.close();
  }

  // 8b: Concurrent writer racing between aborted commitMigration(false) and fallback commitMigration(true) is still rejected.
  const factoryFallbackRace = new IDBFactory();
  const { db: dbFallbackA } = await seedRetryFixture(factoryFallbackRace);
  const dbFallbackB = await v2Session.openStudioDbV2(factoryFallbackRace);
  try {
    let injected = false;
    const wrappedRace = overridePuts(dbFallbackA, (storeName) => {
      if (!injected && storeName === v2Session.SESSION_STORE_V2) {
        injected = true;
        throw new DOMException('quota exceeded before fallback race', 'QuotaExceededError');
      }
    });
    const fallbackRaceOutcome = await v2Session.migrateV1SessionToV2({
      indexedDB: factoryFallbackRace,
      v2Db: {
        transaction: (...args) =>
          args[1] === 'readwrite'
            ? wrappedRace.transaction(...args)
            : dbFallbackA.transaction(...args),
      },
      allowMediaRetry: true,
      hooks: {
        async beforeCommit({ metadataOnly }) {
          if (metadataOnly) {
            const curB = await v2Session.loadSessionV2(dbFallbackB);
            const projB = v2Project.parseProjectFileV2(curB.record.json);
            const recB = v2Session.buildSessionRecordV2({
              project: projB,
              length: projB.durationInFrames,
              media: { audio: 'fallback-race-winner.mp3', video: null },
            });
            await v2Session.saveSessionV2(dbFallbackB, {
              record: recB,
              media: {
                audio: {
                  name: 'fallback-race-winner.mp3',
                  seconds: 9,
                  blob: makeBlob('fallback-winner-bytes'),
                },
                video: null,
              },
              expectedWriteId: curB.writeId,
            });
          }
        },
      },
    });
    assert.equal(injected, true);
    assert.equal(fallbackRaceOutcome.status, 'skipped-concurrent-winner');
    assert.equal(fallbackRaceOutcome.committed, false);
    const winnerAfter = await v2Session.loadSessionV2(dbFallbackB);
    assert.equal(await winnerAfter.media.audio.blob.text(), 'fallback-winner-bytes');
  } finally {
    dbFallbackA.close();
    dbFallbackB.close();
  }
});
