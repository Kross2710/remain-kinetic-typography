// From remotion/: node studio/test/task6a3a-r2b-e2e.mjs
//
// Task 6A.3-A-R2-B — Migration Ownership Boundary (finding IA-02), approved design Option B.
//
// A successful canonical project-file replacement must atomically establish the new
// document AND retire the previous project's legacy recovery eligibility, through the
// engine-owned `supersededLegacyMedia` provenance set. The superseded set is derived
// from the previous durable record and the pending migration state (C01), never from
// the imported document or the visible clip rows; an identical canonical import still
// owns the boundary (C02); and the intent survives the App's serialized writer, its
// pending-write coalescing and its metadata-only quota fallback (C03).
//
// Every scenario uses the real App controls (library Media/Project tabs, the V1 consent
// and retry buttons, a real second tab as the foreign writer) and the real IndexedDB
// databases. Interleavings are made deterministic by an in-page audit hook (commit
// journal, readwrite transaction counter, a write hold that keeps the transaction alive,
// a synthetic non-quota failure) plus the fixture's quota injector. Assertions are
// bounded scalars: writeIds, canonical JSON, attachment versions, blob keys and SHA-256
// hashes, superseded sets and migration fields — never large Playwright objects.
//
// Native MP4 export is live since 6A.3-B.2, but this suite never exports (it tracks
// zero /api/render requests throughout); render-job restoration stays disabled until B.3.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {startStudioServer} from '../server.mjs';
import {importLyrics} from '../project.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {serializeProjectV2} from '../project-v2.mjs';
import {
  installQuotaInjector, launchBrowser, openSeedPage, readSessions, seedV1, setQuotaRules, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = frequency => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
  `sine=frequency=${frequency}:duration=2`, '-f', 'wav', 'pipe:1']);
const mp4 = (color, duration = 2) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
  `color=${color}:s=64x64:r=30:d=${duration}`, '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p',
  '-movflags', 'empty_moov+frag_keyframe', '-f', 'mp4', 'pipe:1']);

// The original IA-02 cast, replayed unmodified: one audio, one background video and one
// shared clip source whose mediaId is `shared` in both legacy projects.
const AUDIO_A = wav(440);
const AUDIO_B = wav(880);
const VIDEO = mp4('red');
const CLIP = mp4('blue');
const entry = (name, bytes) => ({name, bytesBase64: bytes.toString('base64'), version: `legacy:${name}`});
const upload = (name, bytes, mimeType = 'application/octet-stream') => ({name, mimeType, buffer: bytes});
const jsonFile = (json, name) => ({
  name, mimeType: 'application/json',
  buffer: Buffer.from(typeof json === 'string' ? json : JSON.stringify(json, null, 2)),
});

// ---- canonical fixtures, built with the real schema modules -------------------
const clip = (id, inFrame, outFrame) => ({
  id, mediaId: 'shared', name: 'shared.mp4', sourceFrames: 60, inFrame, outFrame, muted: true,
});
const TRACK = [clip('first', 0, 30), clip('second', 30, 60)];
const base = (name, overrides = {}) => ({
  version: 2, width: 720, height: 1280, durationInFrames: 600,
  style: cloneTemplateStyle('classic'),
  cues: importLyrics(`[00:00.00]${name}\n[00:08.00]Ending`, 20),
  sections: [], renderRange: {startFrame: 15, endFrame: 480}, ...overrides,
});
const canonical = doc => JSON.parse(serializeProjectV2({project: doc}));

// Replacement documents used across the scenarios.
const REPL_SAME_NAME = base('Replacement', {media: {audio: 'song.wav'}, durationInFrames: 900});
const REPL_COLLISION = base('Collision', {
  media: {audio: 'song.wav', video: 'bg.mp4'}, videoDurationInFrames: 60, videoTrack: TRACK,
});
const REPL_DORMANT = base('Dormant', {media: {video: 'bg.mp4'}, videoTrack: [], videoDurationInFrames: 60});
const REPL_OTHER_CLIP_NAME = base('OtherClip', {
  videoDurationInFrames: 60,
  videoTrack: [{...clip('first', 0, 30), name: 'other.mp4'}],
});
const REPL_DIFFERENT_NAME = base('Replacement', {media: {audio: 'other.wav'}, durationInFrames: 900});
const REPL_NO_MEDIA = base('Empty');

const LEGACY_KEYS = ['audio', 'clip:shared', 'video'];

// ---- deterministic in-page audit ------------------------------------------------
// `commits` journals every committed `session/current` write (id + canonical doc),
// `active` counts live readwrite transactions of `remain-studio-v2`, `holdNext` keeps
// the next such write inside its transaction (the same technique as the original
// independent reproduction, with a bounded expiry so a leaked hold can never wedge a
// suite), `failNext` aborts the next write with a non-quota error, and `delay` holds a
// File read by name.
const auditScript = () => {
  const w = window.audit = {
    commits: [], active: 0, aborts: 0, held: false, holdNext: false, expired: false,
    readHeld: false, releaseRead: null, delay: null, failNext: false,
  };
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args);
    if (this.name === 'remain-studio-v2' && tx.mode === 'readwrite') {
      w.active++;
      tx.addEventListener('complete', () => { w.active--; });
      tx.addEventListener('abort', () => { w.active--; w.aborts++; });
    }
    return tx;
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.transaction.db.name === 'remain-studio-v2' && key === 'current') {
      if (w.failNext) {
        w.failNext = false;
        throw new DOMException('Synthetic storage failure', 'UnknownError');
      }
      const commit = {id: value.writeId, doc: JSON.parse(value.json)};
      this.transaction.addEventListener('complete', () => { w.commits.push(commit); });
      if (w.holdNext) {
        w.holdNext = false;
        w.held = true;
        const until = performance.now() + 8000;
        const loop = () => {
          if (!w.held) return;
          if (performance.now() > until) { w.expired = true; this.transaction.abort(); return; }
          this.get('current').onsuccess = loop;
        };
        loop();
      }
    }
    return put.call(this, value, key);
  };
  const text = File.prototype.text;
  File.prototype.text = async function (...args) {
    const result = await text.apply(this, args);
    if (w.delay === this.name) {
      w.readHeld = true;
      await new Promise(resolve => { w.releaseRead = resolve; });
    }
    return result;
  };
};
const armHold = p => p.evaluate(() => { window.audit.holdNext = true; });
const waitHeld = p => p.waitForFunction(() => window.audit.held, null, {timeout: 8000});
const releaseHold = p => p.evaluate(() => {
  window.audit.held = false;
  if (window.audit.releaseRead) window.audit.releaseRead();
});
const armFailure = p => p.evaluate(() => { window.audit.failNext = true; });
const quiesce = p => p.waitForFunction(() => window.audit.active === 0, null, {timeout: 10000});
const journalLen = p => p.evaluate(() => window.audit.commits.length);

/** Asserts the commits made after `baseline`: the exact count, one distinct writeId per
 *  committed write, and the durable record carrying the last committed writeId. writeIds are
 *  opaque composite strings, so they are compared as strings — never arithmetically. */
async function commitsAfter(p, baseline, count, durable, label) {
  const audit = await p.evaluate(() => ({
    ids: window.audit.commits.map(c => c.id), expired: window.audit.expired, aborts: window.audit.aborts,
  }));
  const tail = audit.ids.slice(baseline);
  assert.equal(tail.length, count,
    `${label}: ${tail.length} commits after the precondition, expected ${count}: ${tail.join(',')} (all=${audit.ids.join(',')} expired=${audit.expired} aborts=${audit.aborts})`);
  assert.equal(new Set(tail).size, count,
    `${label}: every committed write carries a distinct writeId, got: ${tail.join(',')}`);
  assert.equal(durable.v2.current.writeId, tail[count - 1],
    `${label}: the durable record carries the last committed writeId`);
  return tail;
}

/** The canonical documents of the commits made after `baseline` (bounded: the scenarios
 *  that need them assert at most two). */
const commitDocs = (p, baseline) => p.evaluate(
  from => window.audit.commits.slice(from).map(c => c.doc), baseline);

// ---- DOM helpers ------------------------------------------------------------------
const library = p => p.locator('.library');
const tab = (p, name) => library(p).getByRole('tab', {name, exact: true}).click();
const waitFooter = (p, text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout: 15000},
);
const footerText = p => p.locator('footer > div').textContent();
const rangeMark = p => p.locator('[aria-label="Phạm vi xuất trong bộ nhớ"]')
  .getByRole('button', {name: 'Lấy mốc đầu', exact: true});
/** The range controls live in the inspector's Project category, which is mounted but hidden
 *  (and therefore absent from the role tree) until it is activated. */
const inspectorCategory = (p, name) => p.getByTestId('workspace-inspector')
  .getByRole('tab', {name, exact: true}).click();

// ---- session helpers --------------------------------------------------------------
const project = state => JSON.parse(state.v2.current.json);
const keys = state => [...state.v2.blobKeys].sort();
const superseded = state => [...(state.v2.current?.supersededLegacyMedia ?? [])].sort();
const noBlobs = (state, label = 'the replacement project') => {
  assert.deepEqual(keys(state), [], `no Blob may survive into ${label}`);
  assert.deepEqual(state.v2.current.attachmentVersions, {}, `no attachment version may survive into ${label}`);
};

async function snapshot(p, label) {
  const state = await readSessions(p);
  console.log(JSON.stringify({
    label, id: state.v2.current?.writeId, blobKeys: keys(state),
    versions: state.v2.current?.attachmentVersions, superseded: superseded(state),
    migration: state.v2.migration && {
      status: state.v2.migration.status, canRetry: state.v2.migration.canRetryMediaCopy,
      missing: state.v2.migration.missingMedia, failed: state.v2.migration.failedClipIds,
    },
  }));
  return state;
}

/** Waits for the next committed write and returns the durable state that carries it. */
async function changed(p, old, label) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if ((await readSessions(p)).v2.current.writeId !== old.v2.current.writeId) return snapshot(p, label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}

/** Proves the durable state is quiescent: no idle autosave churn behind it. */
async function quiescent(p, label) {
  await quiesce(p);
  await p.waitForTimeout(1200);
  const first = await readSessions(p);
  await p.waitForTimeout(200);
  const second = await readSessions(p);
  assert.equal(second.v2.current.writeId, first.v2.current.writeId, `unexpected write after idle: ${label}`);
  assert.equal(await p.evaluate(() => window.audit.expired), false, `a hold expired: ${label}`);
  return first;
}

/** Imports through the real library control and waits for its apply notice. */
async function importDoc(p, name, doc) {
  await tab(p, 'Project');
  await p.setInputFiles('#lib-project-file', jsonFile(canonical(doc), name));
  await waitFooter(p, `Đã nạp ${name}.`);
}

/** Clicks the real V1 media retry button; returns whether Studio offered it. */
async function retryLegacy(p) {
  const button = p.getByRole('button', {name: 'Thử sao chép lại media V1', exact: true});
  if (!(await button.isVisible())) return {offered: false};
  await button.click();
  const deadline = Date.now() + 20000;
  let state = null;
  while (Date.now() < deadline) {
    state = await readSessions(p);
    if (state.v2.migration?.status !== 'completed-metadata-only') break;
    await p.waitForTimeout(50);
  }
  await quiesce(p);
  assert.notEqual(state?.v2.migration?.status, 'completed-metadata-only', 'the retry never settled');
  return {offered: true, state};
}

/** The shared precondition: a V1 session migrated to V2 under a media quota, so its
 *  project and metadata are durable while every legacy Blob is still recoverable. */
async function legacyMigrated(p, origin, overrides = {}) {
  await openSeedPage(p, origin);
  await seedV1(p, {
    cueText: '[00:00.00]Unrelated Legacy',
    media: {audio: entry('song.wav', AUDIO_A), video: entry('bg.mp4', VIDEO)},
    videoTrack: TRACK,
    clips: {shared: entry('shared.mp4', CLIP)},
    ...overrides,
  });
  const v1 = (await readSessions(p)).v1;
  assert.deepEqual([...v1.blobKeys].sort(), LEGACY_KEYS, 'V1 precondition: three legacy Blobs');
  assert.deepEqual(v1.current.attachmentVersions, {
    audio: 'legacy:song.wav', 'clip:shared': 'legacy:shared.mp4', video: 'legacy:bg.mp4',
  }, 'V1 precondition: legacy attachment versions');
  await p.goto(origin);
  await waitBootstrap(p, 'consent');
  await setQuotaRules(p, [{store: 'media'}]);
  await p.getByRole('button', {name: 'Đồng ý chuyển sang V2', exact: true}).click();
  await waitBootstrap(p, 'ready');
  const partial = await readSessions(p);
  assert.equal(partial.v2.migration.status, 'completed-metadata-only', 'precondition: metadata-only migration');
  assert.equal(partial.v2.migration.canRetryMediaCopy, true, 'precondition: retry still eligible');
  assert.deepEqual(keys(partial), [], 'precondition: metadata-only stores no Blob');
  assert.deepEqual(partial.v2.current.attachmentVersions, {}, 'precondition: no attachment versions');
  await setQuotaRules(p, []);
  return {v1, partial};
}

// ---- scenarios ----------------------------------------------------------------------
const SCENARIOS = {
  // 1. Same-name audio collision (matrix S1): the replacement declares the very filename
  //    the legacy audio had, so a name-only comparison would restore the legacy Blob.
  async 'same-name-audio-collision'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'same-name.json', REPL_SAME_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_SAME_NAME), 'the replacement document is canonical');
    assert.deepEqual(superseded(imported), LEGACY_KEYS, 'every legacy recovery candidate is retired');
    noBlobs(imported);
    await quiescent(p, 'after replacement');
    const {offered, state} = await retryLegacy(p);
    assert.equal(offered, true, 'the pending migration still offers a retry');
    noBlobs(state);
    assert.equal(state.v2.blobHashes.audio, undefined, 'the same-name legacy audio was not restored');
    assert.deepEqual(project(state), canonical(REPL_SAME_NAME), 'the retry does not change the document');
    assert.deepEqual(superseded(state), LEGACY_KEYS, 'the boundary survives the retry');
    assert.equal(state.v2.migration.status, 'completed');
    assert.equal(state.v2.migration.canRetryMediaCopy, false);
    assert.deepEqual((await readSessions(p)).v1, v1, 'the legacy database is untouched');
    await snapshot(p, 'case 1 end');
  },

  // 2. Audio + background + shared clip collision (matrix S2): the replacement reuses all
  //    three legacy names/keys, and the UI must report them as unlinked, not restored.
  async 'audio-video-shared-collision'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'collision.json', REPL_COLLISION);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_COLLISION));
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    noBlobs(imported);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(project(state), canonical(REPL_COLLISION));
    await tab(p, 'Media');
    assert.equal(await p.getByRole('button', {name: 'Gỡ nhạc', exact: true}).count(), 0,
      'no audio is attached after the retry');
    assert.equal(await p.getByRole('button', {name: 'Gỡ video', exact: true}).count(), 0,
      'no background video is attached after the retry');
    assert.ok((await library(p).getByText('thiếu media').count()) >= 1, 'the clip row reports missing media');
    assert.deepEqual((await readSessions(p)).v1, v1);
    await snapshot(p, 'case 2 end');
  },

  // 3. Reload before the retry (matrix S3): the boundary is durable on its own, without
  //    the retry, and a reload in between must not resurrect recovery.
  async 'reload-before-retry'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'reload.json', REPL_SAME_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    await p.reload();
    await waitBootstrap(p, 'ready');
    const reloaded = await snapshot(p, 'after reload, before retry');
    assert.deepEqual(project(reloaded), canonical(REPL_SAME_NAME));
    assert.deepEqual(superseded(reloaded), LEGACY_KEYS, 'the boundary is durable before any retry');
    assert.equal(reloaded.v2.migration.canRetryMediaCopy, true);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    await snapshot(p, 'case 3 end');
  },

  // 4. Dormant background with an empty videoTrack (matrix S4): a document that declares a
  //    background name but no clip track still retires the legacy candidates.
  async 'dormant-background-empty-track'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'dormant.json', REPL_DORMANT);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_DORMANT));
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.equal(state.v2.blobHashes.video, undefined, 'the dormant background was not restored');
    assert.deepEqual(project(state), canonical(REPL_DORMANT));
    await snapshot(p, 'case 4 end');
  },

  // 5. Matching shared mediaId across different projects (matrix S5): the replacement uses
  //    the same mediaId with a different clip name, and only the legacy keys are retired —
  //    never the legacy clip *ids*, and never a key the replacement does not own.
  async 'shared-media-id-other-project'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'other-clip.json', REPL_OTHER_CLIP_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_OTHER_CLIP_NAME));
    const retired = superseded(imported);
    assert.deepEqual(retired, LEGACY_KEYS, 'only the previous document media keys are retired');
    assert.equal(retired.includes('clip:first'), false, 'legacy clip ids are not media keys');
    assert.equal(retired.includes('clip:second'), false);
    assert.equal(retired.includes('clip:other'), false, 'an unrelated key is never marked legacy-owned');
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.equal(state.v2.blobHashes['clip:shared'], undefined);
    assert.deepEqual(project(state), canonical(REPL_OTHER_CLIP_NAME));
    await snapshot(p, 'case 5 end');
  },

  // 6. Different-name control (matrix S6): the original IA-02 PASS case, unchanged.
  async 'different-name-control'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'different.json', REPL_DIFFERENT_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_DIFFERENT_NAME));
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(project(state), canonical(REPL_DIFFERENT_NAME));
    await snapshot(p, 'case 6 end');
  },

  // 7. Legitimate retry without any replacement (matrix S7): the boundary must not fire on
  //    its own — a plain retry still restores every legacy Blob.
  async 'legitimate-retry-control'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    assert.deepEqual(superseded(partial), [], 'no replacement, no supersession');
    const {offered, state} = await retryLegacy(p);
    assert.equal(offered, true);
    assert.deepEqual(keys(state), LEGACY_KEYS, 'a legitimate retry restores every legacy Blob');
    assert.deepEqual(state.v2.blobHashes.audio.hash, sha(AUDIO_A));
    assert.deepEqual(state.v2.blobHashes.video.hash, sha(VIDEO));
    assert.deepEqual(state.v2.blobHashes['clip:shared'].hash, sha(CLIP));
    assert.deepEqual(state.v2.current.attachmentVersions, {
      audio: 'legacy:song.wav', 'clip:shared': 'legacy:shared.mp4', video: 'legacy:bg.mp4',
    });
    assert.equal(state.v2.migration.status, 'completed');
    assert.deepEqual(superseded(state), [], 'a legitimate retry marks nothing superseded');
    assert.deepEqual(project(state), project(partial), 'the retry does not change the document');
    assert.deepEqual((await readSessions(p)).v1, v1);
    await snapshot(p, 'case 7 end');
  },

  // 8. Invalid import preserves legitimate recovery (matrix S8): a rejected file writes
  //    nothing, so the pending legacy recovery stays exactly as eligible as before.
  async 'invalid-import-preserves-recovery'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await tab(p, 'Project');
    await p.setInputFiles('#lib-project-file', jsonFile('{ not json', 'broken.json'));
    await waitFooter(p, 'File project không phải JSON hợp lệ.');
    const after = await readSessions(p);
    assert.equal(after.v2.current.writeId, partial.v2.current.writeId, 'a rejected file writes nothing');
    assert.deepEqual(superseded(after), [], 'a rejected file marks nothing superseded');
    assert.deepEqual(keys(after), []);
    const {state} = await retryLegacy(p);
    assert.deepEqual(keys(state), LEGACY_KEYS, 'legitimate recovery is preserved');
    assert.deepEqual(state.v2.blobHashes.audio.hash, sha(AUDIO_A));
    assert.deepEqual(superseded(state), []);
    await snapshot(p, 'case 8 end');
  },

  // 9. Import during an outstanding retry (matrix S9): the retry owns the storage operation,
  //    so an import attempted while it is in flight is refused before any read, any write or
  //    any notice — the replacement never races the in-flight legacy attach — and the
  //    outstanding retry still restores legitimately into the unchanged document.
  async 'import-during-outstanding-retry'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    // The library dock is inert while a retry owns the storage operation, so the Project
    // category is opened first and the import is driven straight at the mounted file input.
    await tab(p, 'Project');
    const baseline = await journalLen(p);
    await armHold(p);
    await p.getByRole('button', {name: 'Thử sao chép lại media V1', exact: true}).click();
    await waitHeld(p);
    // IndexedDB serializes transactions per database, so probing the durable state while the
    // retry's write is held would block behind it; the in-page journal is the safe probe.
    assert.equal(await journalLen(p), baseline, 'the held retry write has not committed');
    await p.setInputFiles('#lib-project-file', jsonFile(canonical(REPL_SAME_NAME), 'during-retry.json'));
    await p.waitForTimeout(800);
    assert.equal(await journalLen(p), baseline, 'the refused import wrote nothing');
    const footer = await footerText(p);
    assert.equal(footer.includes('Đã nạp during-retry.json.'), false,
      `a refused import publishes no notice, got: ${footer}`);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    await releaseHold(p);
    await quiesce(p);
    const state = await readSessions(p);
    assert.deepEqual(project(state), project(partial), 'the refused import left the document untouched');
    assert.notEqual(state.v2.migration?.status, 'completed-metadata-only', 'the outstanding retry settled');
    assert.deepEqual(keys(state), LEGACY_KEYS, 'the outstanding retry still restores legitimately');
    assert.deepEqual(state.v2.blobHashes.audio.hash, sha(AUDIO_A));
    assert.deepEqual(superseded(state), [], 'the refused import left no boundary');
    await snapshot(p, 'case 9 end');
  },

  // 10. Import during an outstanding save (matrix S10): an ordinary write is held inside
  //     its transaction; the replacement intent coalesces onto the same serialized drain
  //     and commits after it, with a monotonic CAS chain.
  async 'import-during-outstanding-save'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await tab(p, 'Media');
    await p.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_A, 'audio/wav'));
    await waitHeld(p);
    await importDoc(p, 'outstanding.json', REPL_SAME_NAME);
    // IndexedDB serializes transactions per database, so probing the durable state while the
    // ordinary write is held would block behind it; the in-page journal is the safe probe.
    assert.equal(await journalLen(p), baseline, 'the held ordinary save has not committed');
    await releaseHold(p);
    await quiesce(p);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    const tail = await commitsAfter(p, baseline, 2, await readSessions(p), 'the coalesced drain');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], project(partial), 'the first commit is the ordinary held save');
    assert.deepEqual(docs[1], canonical(REPL_SAME_NAME), 'the second commit is the replacement');
    assert.notEqual(tail[0], tail[1], 'each committed write carries its own writeId');
    const state = await snapshot(p, 'after coalesced replacement');
    assert.deepEqual(project(state), canonical(REPL_SAME_NAME));
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    noBlobs(state);
    const {state: after} = await retryLegacy(p);
    noBlobs(after);
    await snapshot(p, 'case 10 end');
  },

  // 11. Foreign writer wins during a replacement (matrix S11): the durable record stays the
  //     other tab's, this tab's CAS is rejected, and no supersession is published.
  async 'foreign-writer-wins'(p, origin, context) {
    const {partial} = await legacyMigrated(p, origin);
    const baseline = await journalLen(p);
    const other = await context.newPage();
    await other.goto(origin);
    await waitBootstrap(other, 'ready');
    await tab(other, 'Media');
    await other.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_A, 'audio/wav'));
    const foreign = await changed(other, partial, 'foreign attach');
    assert.deepEqual(keys(foreign), ['audio']);
    assert.deepEqual(superseded(foreign), ['audio'], 'only the foreign ordinary attach is marked');
    await importDoc(p, 'foreign.json', REPL_SAME_NAME);
    await p.locator('.panel[role="alert"]').getByText('Phiên đã thay đổi ở tab khác.', {exact: false}).waitFor();
    await quiesce(p);
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, foreign.v2.current.writeId, 'the durable record is the foreign one');
    assert.deepEqual(project(state), project(foreign), 'the replacement document never became durable');
    assert.deepEqual(superseded(state), ['audio'], 'a CAS-rejected replacement commits no supersession');
    assert.deepEqual(state.v2.blobHashes.audio.hash, sha(AUDIO_A));
    assert.deepEqual((await p.evaluate(() => window.audit.commits.map(c => c.id))).slice(baseline), [],
      'the loser made no commit');
    await snapshot(p, 'case 11 end');
    await other.close();
  },

  // 12. Quota fallback during a replacement (matrix S12): the replacement's first write
  //     attempt hits the quota, aborts, and the metadata-only fallback commits the
  //     supersession atomically with the document.
  async 'quota-fallback-during-replacement'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await setQuotaRules(p, [{store: 'session', key: 'current', once: true}]);
    await importDoc(p, 'quota.json', REPL_SAME_NAME);
    const state = await changed(p, partial, 'metadata-only replacement');
    assert.deepEqual(project(state), canonical(REPL_SAME_NAME), 'the fallback committed the document');
    assert.deepEqual(superseded(state), LEGACY_KEYS, 'the supersession committed atomically with it');
    assert.deepEqual(keys(state), []);
    await tab(p, 'Project');
    // The same notice is rendered by both the library and the inspector; scope to the panel
    // that owns the visible Project category.
    await p.getByTestId('workspace-library')
      .getByText('Không lưu được media V2 (vượt hạn mức trình duyệt).', {exact: false}).waitFor();
    await setQuotaRules(p, []);
    await p.reload();
    await waitBootstrap(p, 'ready');
    const {offered, state: after} = await retryLegacy(p);
    assert.equal(offered, true, 'the metadata-only replacement still offers a retry');
    noBlobs(after);
    assert.deepEqual(superseded(after), LEGACY_KEYS, 'the fallback boundary is durable across a reload');
    assert.deepEqual(project(after), canonical(REPL_SAME_NAME));
    await snapshot(p, 'case 12 end');
  },

  // 13. Reset during a replacement (matrix S13): a reset that lands while the replacement
  //     write is in flight cancels nothing that already committed; the terminal reset
  //     document must not resurrect legacy recovery.
  async 'reset-during-replacement'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'reset.json', REPL_SAME_NAME);
    await waitHeld(p);
    await tab(p, 'Project');
    await p.getByRole('button', {name: 'Bắt đầu lại', exact: true}).click();
    await releaseHold(p);
    await quiesce(p);
    await commitsAfter(p, baseline, 2, await readSessions(p), 'the replacement and the reset');
    const state = await snapshot(p, 'after reset');
    assert.notDeepEqual(project(state), project(partial), 'the reset document replaced the import');
    assert.deepEqual(superseded(state), LEGACY_KEYS, 'the committed boundary is not resurrected');
    noBlobs(state);
    const {offered, state: after} = await retryLegacy(p);
    assert.equal(offered, true);
    noBlobs(after, 'the reset must not resurrect legacy recovery');
    assert.deepEqual(superseded(after), LEGACY_KEYS);
    assert.deepEqual((await readSessions(p)).v1, v1, 'the legacy database is untouched');
    await snapshot(p, 'case 13 end');
  },

  // 14. Repeated identical imports (matrix S14 + C02): the canonical document and view
  //     state already equal the current one, so persistenceKey dedup must not skip the
  //     required provenance transition — and ordinary idle autosaves must not churn.
  async 'repeated-identical-imports'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    const baseline = await journalLen(p);
    const identical = project(partial);
    for (const [index, name] of ['identical-1.json', 'identical-2.json', 'identical-3.json'].entries()) {
      await importDoc(p, name, identical);
      const state = await changed(p, partial, `identical import ${index + 1}`);
      assert.deepEqual(superseded(state), LEGACY_KEYS, `import ${index + 1} owns the boundary`);
      noBlobs(state);
    }
    const last = await readSessions(p);
    assert.deepEqual(project(last), identical, 'an identical import does not change the document');
    await quiescent(p, 'after identical imports');
    await commitsAfter(p, baseline, 3, await readSessions(p), 'one commit per accepted import');
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    await snapshot(p, 'case 14 end');
  },

  // 15. Same-name manual relink with new bytes (matrix S15 + C01): the boundary retires
  //     legacy recovery only; an ordinary relink of fresh bytes under the same filename is
  //     unaffected, and a later retry still cannot swap the legacy Blob back in.
  async 'same-name-relink-new-bytes'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'relink.json', REPL_SAME_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    await tab(p, 'Media');
    await p.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_B, 'audio/wav'));
    const relinked = await changed(p, imported, 'manual relink');
    assert.deepEqual(keys(relinked), ['audio'], 'the relink stores exactly one Blob');
    assert.deepEqual(relinked.v2.blobHashes.audio.hash, sha(AUDIO_B), 'the relink stores the new bytes');
    assert.notEqual(relinked.v2.current.attachmentVersions.audio, 'legacy:song.wav',
      'the relink is not tagged as the legacy attachment');
    assert.deepEqual(superseded(relinked), LEGACY_KEYS, 'an ordinary relink marks nothing new superseded');
    const {state} = await retryLegacy(p);
    assert.deepEqual(keys(state), ['audio'], 'the retry restores nothing');
    assert.deepEqual(state.v2.blobHashes.audio.hash, sha(AUDIO_B), 'the retry cannot swap in the legacy audio');
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    await snapshot(p, 'case 15 end');
  },

  // 16. Legacy recovery key absent from the current document (C01): the replacement exposes
  //     no media and no clip track at all, yet every authoritative candidate of the pending
  //     migration is still retired.
  async 'legacy-key-absent-from-document'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'absent.json', REPL_NO_MEDIA);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(project(imported), canonical(REPL_NO_MEDIA));
    assert.equal(project(imported).media?.audio, undefined, 'the document declares no audio');
    assert.equal((project(imported).videoTrack ?? []).length, 0, 'the document declares no clip');
    const retired = superseded(imported);
    assert.deepEqual(retired, LEGACY_KEYS, 'the set comes from the previous record and migration state');
    assert.ok(retired.includes('clip:shared'), 'the migration-owned clip key is retired even though absent');
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    await snapshot(p, 'case 16 end');
  },

  // 17. Replacement followed immediately by another editor change (matrix S17 + C03): the
  //     next ordinary edit rides the same writer, keeps the CAS baseline and preserves the
  //     durable boundary.
  async 'replacement-then-editor-change'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await importDoc(p, 'then-edit.json', REPL_SAME_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    await inspectorCategory(p, 'Project');
    await rangeMark(p).click();
    const edited = await changed(p, imported, 'editor change');
    assert.notDeepEqual(project(edited), canonical(REPL_SAME_NAME), 'the editor change is durable');
    assert.deepEqual(superseded(edited), LEGACY_KEYS, 'an ordinary edit preserves the boundary');
    noBlobs(edited);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    await snapshot(p, 'case 17 end');
  },

  // 18. Lifecycle flush before the debounce (C03): an ordinary save is held, the import
  //     coalesces behind it, and a pagehide flush — not the 500 ms debounce — is what makes
  //     the replacement durable before the page is torn down.
  async 'lifecycle-flush-before-debounce'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await armHold(p);
    await tab(p, 'Media');
    await p.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_A, 'audio/wav'));
    await waitHeld(p);
    await tab(p, 'Project');
    await p.setInputFiles('#lib-project-file', jsonFile(canonical(REPL_SAME_NAME), 'flush.json'));
    await waitFooter(p, 'Đã nạp flush.json.');
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await releaseHold(p);
    await quiesce(p);
    const state = await snapshot(p, 'after lifecycle flush');
    assert.deepEqual(project(state), canonical(REPL_SAME_NAME), 'the flush made the replacement durable');
    assert.deepEqual(superseded(state), LEGACY_KEYS);
    noBlobs(state);
    await p.reload();
    await waitBootstrap(p, 'ready');
    const reloaded = await readSessions(p);
    assert.deepEqual(project(reloaded), canonical(REPL_SAME_NAME));
    assert.deepEqual(superseded(reloaded), LEGACY_KEYS, 'the flushed boundary survives the reload');
    const {state: after} = await retryLegacy(p);
    noBlobs(after);
    await snapshot(p, 'case 18 end');
  },

  // 19. Aborted replacement transaction preserves prior recovery eligibility (C03): a
  //     non-quota abort leaves the previous durable session, its writeId and its legitimate
  //     eligibility exactly as they were; a fresh tab still recovers the legacy media.
  async 'aborted-replacement-preserves-eligibility'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    await armFailure(p);
    await importDoc(p, 'aborted.json', REPL_SAME_NAME);
    await p.locator('.panel[role="alert"]')
      .getByText('Không thể tự lưu. Thay đổi vẫn còn ở tab này.', {exact: false}).waitFor();
    await quiesce(p);
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, partial.v2.current.writeId, 'an aborted replacement writes nothing');
    assert.deepEqual(project(state), project(partial), 'the previous durable document is unchanged');
    assert.deepEqual(superseded(state), [], 'an aborted replacement commits no supersession');
    assert.deepEqual(keys(state), []);
    assert.equal(state.v2.migration.canRetryMediaCopy, true, 'legitimate eligibility is preserved');
    assert.ok((await p.evaluate(() => window.audit.aborts)) >= 1, 'the transaction aborted');
    assert.equal(await p.locator('.panel[role="alert"]').getByText('Phiên đã thay đổi', {exact: false}).count(), 0,
      'an abort is not a conflict');
    await p.reload();
    await waitBootstrap(p, 'ready');
    const {state: recovered} = await retryLegacy(p);
    assert.deepEqual(keys(recovered), LEGACY_KEYS, 'the legacy media is still legitimately recoverable');
    assert.deepEqual(recovered.v2.blobHashes.audio.hash, sha(AUDIO_A));
    assert.deepEqual(superseded(recovered), []);
    assert.deepEqual((await readSessions(p)).v1, v1);
    await snapshot(p, 'case 19 end');
  },

  // 20. Archived V1 backup and original V1 database integrity (matrix S17/S18): the
  //     replacement path never touches the legacy database or its archived JSON backup.
  async 'v1-backup-and-database-integrity'(p, origin) {
    const {v1, partial} = await legacyMigrated(p, origin);
    assert.equal(v1.absent, false);
    assert.equal(partial.v2.backupJson === null, false, 'the archive exists');
    assert.deepEqual(JSON.parse(partial.v2.backupJson), JSON.parse(v1.current.json),
      'the archive is the legacy document');
    await tab(p, 'Project');
    const downloading = p.waitForEvent('download');
    await p.getByRole('button', {name: 'Tải bản sao lưu V1', exact: true}).click();
    const download = await downloading;
    const text = await readFile(await download.path(), 'utf8');
    assert.equal(download.suggestedFilename(), 'remain-studio-legacy-v1-backup.json');
    assert.deepEqual(JSON.parse(text), JSON.parse(partial.v2.backupJson), 'the download is the archived backup');
    await importDoc(p, 'backup.json', REPL_SAME_NAME);
    const imported = await changed(p, partial, 'replacement');
    assert.deepEqual(superseded(imported), LEGACY_KEYS);
    const {state} = await retryLegacy(p);
    noBlobs(state);
    const after = await readSessions(p);
    assert.deepEqual(after.v1, v1, 'the legacy database is byte-identical after the whole flow');
    assert.deepEqual(after.v2.backupJson, partial.v2.backupJson, 'the archive is unchanged');
    assert.equal(after.v1.current.version, v1.current.version, 'no V1 schema version change');
    await snapshot(p, 'case 20 end');
  },

  // 21. Ordinary identical autosave dedup control (C02): without a pending replacement
  //     intent, an identical flush is still deduplicated — no idle churn.
  async 'ordinary-identical-autosave-dedup'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    await tab(p, 'Media');
    await p.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_A, 'audio/wav'));
    const attached = await changed(p, partial, 'ordinary attach');
    assert.deepEqual(keys(attached), ['audio']);
    assert.deepEqual(superseded(attached), ['audio'], 'F5b still marks a changed attachment only');
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await p.waitForTimeout(250);
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await quiesce(p);
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, attached.v2.current.writeId,
      'an identical ordinary flush is deduplicated');
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await p.waitForTimeout(400);
    assert.equal((await readSessions(p)).v2.current.writeId, attached.v2.current.writeId,
      'deduplication is retained across repeated flushes');
    await snapshot(p, 'case 21 end');
  },
};

// ---- harness ----------------------------------------------------------------------
const EVIDENCE = process.env.EVIDENCE
  ? (process.env.EVIDENCE.startsWith('/') ? process.env.EVIDENCE : join(process.cwd(), process.env.EVIDENCE))
  : null;
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
if (EVIDENCE) await writeFile(join(EVIDENCE, 'media-hashes.json'), JSON.stringify({
  audioA: sha(AUDIO_A), audioB: sha(AUDIO_B), video: sha(VIDEO), clip: sha(CLIP),
}, null, 2));
let browser;
try {
  browser = await launchBrowser();
  const only = process.argv.slice(2);
  for (const name of Object.keys(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    const errors = [];
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
    const started = Date.now();
    try {
      await installQuotaInjector(context);
      await context.addInitScript(auditScript);
      await SCENARIOS[name](await context.newPage(), origin, context);
      assert.deepEqual(errors, [], `uncaught page errors in ${name}`);
      console.log('PASS', name);
      if (EVIDENCE) await writeFile(join(EVIDENCE, `${name}.json`), JSON.stringify({
        name, status: 'pass', ms: Date.now() - started, pageErrors: errors,
      }, null, 2));
    } catch (error) {
      console.error('FAIL', name, error);
      process.exitCode = 1;
      if (EVIDENCE) await writeFile(join(EVIDENCE, `${name}.json`), JSON.stringify({
        name, status: 'fail', ms: Date.now() - started, pageErrors: errors, message: String(error?.message ?? error),
      }, null, 2));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}