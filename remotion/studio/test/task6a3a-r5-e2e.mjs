// From remotion/: node studio/test/task6a3a-r5-e2e.mjs
//
// Task 6A.3-A-R5 — Replacement Intent Ownership Correction (finding F1).
//
// The pending project-file replacement intent must be owned by the writer operation
// that captured it: an earlier completion may never consume a newer replacement's
// intent, a transaction abort must not consume an intent that still requires
// persistence, and an explicit reset must still cancel an obsolete intent. The three
// original independent blocking reproductions (heldIdentical, noMigrationTwoReplacements,
// completionCAS) are replayed here as tracked regressions, together with the
// discriminating controls from the task authorization: sequential identical
// replacements, a different replacement during a held transaction, three accepted
// replacements while the writer is occupied, an earlier successful completion after a
// newer replacement was accepted, an earlier transaction abort with a newer pending
// replacement, a quota fallback with a newer pending replacement, an explicit reset
// during a held replacement, a replacement followed immediately by an ordinary edit,
// ordinary identical autosave dedup, and an idle writer with no extra commits.
//
// Every scenario uses the real App controls (library Media/Project tabs, the V1
// consent gate, a real second tab as the foreign writer) and the real IndexedDB
// databases. Interleavings are made deterministic by an in-page audit hook (commit
// journal, readwrite transaction counter, a write hold that keeps the transaction
// alive, a held-transaction abort, a suspended tx.oncomplete delivery) plus the
// fixture's quota injector. Assertions are bounded scalars: writeIds, canonical JSON,
// attachment versions, blob keys and SHA-256 hashes, superseded sets and transaction
// ordering — never large Playwright objects. The original reproductions' assertions
// are preserved, not weakened.
//
// Native MP4 export is live since 6A.3-B.2, but this suite never exports (it tracks
// zero /api/render requests throughout); render-job restoration stays disabled until B.3.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {mkdirSync} from 'node:fs';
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

// The original blocking cast: the seeded legacy project and the `shared` replacement.
const DOC_SHARED = base('Shared', {media: {audio: 'song.wav', video: 'bg.mp4'}, videoDurationInFrames: 60, videoTrack: TRACK});
const DOC_LAST = base('Last');
// The original heldIdentical cast: the first replacement renames the clip mediaId, so the
// surviving identical replacement must retire `clip:onlyA` — the previous document's key.
const DOC_ONLY_A = base('A', {videoTrack: TRACK.map(c => ({...c, mediaId: 'onlyA'}))});
// Fresh-launch cast: distinct mediaIds make each replacement's ownership boundary visible.
const DOC_ALPHA = base('Alpha', {
  media: {audio: 'alpha.wav', video: 'alpha-bg.mp4'}, videoDurationInFrames: 60,
  videoTrack: [{id: 'a1', mediaId: 'alphaClip', name: 'alpha.mp4', sourceFrames: 60, inFrame: 0, outFrame: 30, muted: true}],
});
const DOC_BETA = base('Beta', {
  media: {audio: 'beta.wav'}, videoDurationInFrames: 60,
  videoTrack: [{id: 'b1', mediaId: 'betaClip', name: 'beta.mp4', sourceFrames: 60, inFrame: 0, outFrame: 30, muted: true}],
});
const DOC_GAMMA = base('Gamma');

const LEGACY_KEYS = ['audio', 'clip:shared', 'video'];
const CONFLICT_TEXT = 'Phiên đã thay đổi ở tab khác.';
const FAILED_TEXT = 'Không thể tự lưu. Thay đổi vẫn còn ở tab này.';
const QUOTA_TEXT = 'Không lưu được media V2 (vượt hạn mức trình duyệt).';

// ---- deterministic in-page audit ------------------------------------------------
// `commits` journals every committed `session/current` write (id + canonical doc),
// `active` counts live readwrite transactions of `remain-studio-v2`, `holdNext` keeps
// the next such write inside its transaction (the same technique as the original
// independent reproduction, with a bounded expiry so a leaked hold can never wedge a
// suite), `abortHeld` aborts the held transaction (a real IDB abort, not a synthetic
// throw), `suspendNext` suspends the delivery of the next `current` write's
// tx.oncomplete after the transaction itself committed (the original completionCAS
// technique: the record is durable, the engine promise has not resolved), and
// `failNext` aborts the next write with a non-quota error.
const auditScript = () => {
  const w = window.audit = {
    commits: [], active: 0, aborts: 0, held: false, holdNext: false, expired: false,
    abortHeld: false, suspendNext: false, suspended: false, dispatchCompletion: null,
    failNext: false,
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
      if (w.suspendNext && !w.suspended) {
        w.suspendNext = false;
        const tx = this.transaction;
        const complete = tx.oncomplete;
        if (!complete) throw new Error('missing delivery handler');
        tx.oncomplete = event => { w.suspended = true; w.dispatchCompletion = () => complete.call(tx, event); };
      }
      if (w.holdNext) {
        w.holdNext = false;
        w.held = true;
        const until = performance.now() + 8000;
        const loop = () => {
          if (!w.held) return;
          if (w.abortHeld) { w.held = false; w.abortHeld = false; this.transaction.abort(); return; }
          if (performance.now() > until) { w.expired = true; this.transaction.abort(); return; }
          this.get('current').onsuccess = loop;
        };
        loop();
      }
    }
    return put.call(this, value, key);
  };
};
const armHold = p => p.evaluate(() => { window.audit.holdNext = true; });
const waitHeld = p => p.waitForFunction(() => window.audit.held, null, {timeout: 8000});
const releaseHold = p => p.evaluate(() => { window.audit.held = false; });
const abortHeld = p => p.evaluate(() => { window.audit.abortHeld = true; });
const armSuspend = p => p.evaluate(() => { window.audit.suspendNext = true; });
const quiesce = p => p.waitForFunction(() => window.audit.active === 0, null, {timeout: 10000});
const journalLen = p => p.evaluate(() => window.audit.commits.length);
const lifecycle = p => p.evaluate(() => window.dispatchEvent(new Event('pagehide')));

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
const inspectorCategory = (p, name) => p.getByTestId('workspace-inspector')
  .getByRole('tab', {name, exact: true}).click();
const rangeMark = p => p.locator('[aria-label="Phạm vi xuất trong bộ nhớ"]')
  .getByRole('button', {name: 'Lấy mốc đầu', exact: true});
const conflictAlerts = p => p.locator('.panel[role="alert"]').filter({hasText: CONFLICT_TEXT});

// ---- session helpers --------------------------------------------------------------
const project = state => JSON.parse(state.v2.current.json);
const keys = state => [...state.v2.blobKeys].sort();
const superseded = state => [...(state.v2.current?.supersededLegacyMedia ?? [])].sort();

async function snapshot(p, label) {
  const state = await readSessions(p);
  console.log(JSON.stringify({
    label, id: state.v2.current?.writeId, blobKeys: keys(state),
    versions: state.v2.current?.attachmentVersions, superseded: superseded(state),
    commits: await journalLen(p),
  }));
  return state;
}

/** Waits for the next committed write and returns the durable state that carries it.
 *  A fresh launch has no `current` record until the first save, so writeIds are compared
 *  null-safely (`null` = nothing committed yet). */
const currentId = state => state.v2.current?.writeId ?? null;
async function changed(p, old, label) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (currentId(await readSessions(p)) !== currentId(old)) return snapshot(p, label);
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

/** A fresh V2 launch with no legacy database: bootstrap settles, then the writer is idle. */
async function launchFresh(p, origin) {
  await p.goto(origin);
  await waitBootstrap(p, 'ready');
  await quiesce(p);
}

/** The shared precondition: a V1 session migrated to V2 under a media quota, so its
 *  project and metadata are durable while every legacy Blob is still recoverable. */
async function legacyMigrated(p, origin) {
  await openSeedPage(p, origin);
  await seedV1(p, {
    cueText: '[00:00.00]Unrelated Legacy',
    media: {audio: entry('song.wav', AUDIO_A), video: entry('bg.mp4', VIDEO)},
    videoTrack: TRACK,
    clips: {shared: entry('shared.mp4', CLIP)},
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
  // 1. Original blocking reproduction `heldIdentical` (F1): an identical replacement is
  //    accepted while the first replacement's write is held inside its transaction. The
  //    earlier completion must not consume the newer intent — both replacements commit
  //    separately, and the surviving one retires the first document's `clip:onlyA`.
  async 'original-held-identical'(p, origin) {
    const {partial} = await legacyMigrated(p, origin);
    const a = canonical(DOC_ONLY_A);
    await armHold(p);
    await importDoc(p, 'A.json', a);
    await waitHeld(p);
    const baseline = await journalLen(p);
    await importDoc(p, 'B.json', a);
    await lifecycle(p);
    await releaseHold(p);
    await quiesce(p);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    await commitsAfter(p, baseline, 2, await readSessions(p), 'each separately dispatched replacement');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], a, 'the first commit is the held replacement');
    assert.deepEqual(docs[1], a, 'the identical replacement commits separately — it must not be deduplicated');
    const state = await snapshot(p, 'after held identical');
    assert.deepEqual(project(state), a);
    assert.deepEqual(superseded(state), ['audio', 'clip:onlyA', 'clip:shared', 'video'],
      'the surviving replacement owns the boundary of the first document');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.deepEqual((await readSessions(p)).v2, state.v2, 'the boundary is durable across a reload');
  },

  // 2. Original blocking reproduction `completionCAS` (F1): the first replacement's write
  //    commits at the IndexedDB level while its completion delivery is suspended; an
  //    identical replacement is accepted; a foreign tab wins the record. Resuming the
  //    completion must leave the newer intent pending so its CAS attempt runs against the
  //    foreign writeId and surfaces the conflict — the loser commits nothing.
  async 'original-completion-cas'(p, origin, context) {
    const {partial} = await legacyMigrated(p, origin);
    const baseline = await journalLen(p);
    assert.ok(baseline >= 1, 'the metadata-only migration committed its own record');
    await armSuspend(p);
    await importDoc(p, 'one.json', DOC_SHARED);
    await p.waitForFunction(() => window.audit.suspended && window.audit.active === 0, null, {timeout: 8000});
    const first = await snapshot(p, 'suspended first commit');
    assert.equal(await journalLen(p), baseline + 1, 'the suspended write is already durable and journaled');
    assert.deepEqual(project(first), canonical(DOC_SHARED));
    await importDoc(p, 'two.json', DOC_SHARED);
    await lifecycle(p);
    const other = await context.newPage();
    await other.goto(origin);
    await waitBootstrap(other, 'ready');
    await tab(other, 'Media');
    await other.setInputFiles('#lib-audio-file', upload('song.wav', AUDIO_B, 'audio/wav'));
    const foreign = await changed(other, first, 'foreign attach');
    assert.equal(foreign.v2.blobHashes.audio.hash, sha(AUDIO_B), 'the foreign winner carries the new audio');
    await p.evaluate(() => window.audit.dispatchCompletion());
    await quiesce(p);
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, foreign.v2.current.writeId, 'the durable record is the foreign one');
    assert.deepEqual(project(state), project(foreign), 'the replacement document never became durable');
    assert.equal(state.v2.blobHashes.audio.hash, sha(AUDIO_B));
    assert.deepEqual(state.v2.current.attachmentVersions, foreign.v2.current.attachmentVersions,
      'the attachment versions are the foreign winner\'s');
    assert.equal(await journalLen(p), baseline + 1, 'the local tab committed exactly once (migration + the first replacement)');
    assert.equal(await conflictAlerts(p).count(), 1,
      'pending identical import must attempt CAS and surface foreign change');
    await p.reload();
    await waitBootstrap(p, 'ready');
    const reloaded = await readSessions(p);
    assert.equal(reloaded.v2.current.writeId, foreign.v2.current.writeId, 'the foreign winner survives a reload');
    await other.close();
  },

  // 3. Original blocking reproduction `noMigrationTwoReplacements` (F1): a fresh launch
  //    (no migration state at all), a held first replacement, an accepted second. The
  //    committed first document owned `clip:shared`, so the surviving replacement must
  //    retire it through the replacement transaction — an ordinary save cannot.
  async 'original-no-migration-two-replacements'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    const a = canonical(DOC_SHARED);
    await armHold(p);
    await importDoc(p, 'first.json', a);
    await waitHeld(p);
    await importDoc(p, 'last.json', DOC_LAST);
    await lifecycle(p);
    await releaseHold(p);
    await quiesce(p);
    const state = await snapshot(p, 'after two replacements');
    assert.deepEqual(project(state), canonical(DOC_LAST), 'the surviving replacement is the durable document');
    await commitsAfter(p, baseline, 2, state, 'both replacements commit');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], a);
    assert.deepEqual(docs[1], canonical(DOC_LAST));
    assert.equal(docs[1].cues[0].text, 'Last');
    assert.ok(superseded(state).includes('clip:shared'),
      `the committed first document owned clip:shared: ${superseded(state)}`);
    assert.ok(superseded(state).includes('audio') && superseded(state).includes('video'),
      'the replacement retires the legacy kinds too');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.deepEqual((await readSessions(p)).v2, state.v2, 'the boundary is durable across a reload');
  },

  // 4. Control — sequential identical replacements: with no overlap, each accepted
  //    replacement commits separately and the second one owns the first document's
  //    boundary. This behavior must not change (ordinary dedup stays intact).
  async 'control-sequential-identical-replacements'(p, origin) {
    await launchFresh(p, origin);
    const start = await readSessions(p);
    const baseline = await journalLen(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    const first = await changed(p, start, 'first replacement');
    assert.deepEqual(project(first), canonical(DOC_ALPHA));
    assert.ok(superseded(first).includes('audio') && superseded(first).includes('video'));
    await importDoc(p, 'alpha-2.json', DOC_ALPHA);
    const second = await changed(p, first, 'identical replacement');
    assert.deepEqual(project(second), canonical(DOC_ALPHA), 'an identical import does not change the document');
    await commitsAfter(p, baseline, 2, second, 'one commit per accepted replacement');
    assert.ok(superseded(second).includes('clip:alphaClip'),
      `the second replacement owns the first document's key: ${superseded(second)}`);
    await quiescent(p, 'after sequential replacements');
  },

  // 5. Control — different replacement during a held replacement transaction: the newer
  //    intent survives the earlier completion and its replacement transaction retires the
  //    first document's media key. On the unfixed writer the newer write is deduplicated
  //    or downgraded to an ordinary save, so `clip:alphaClip` is never retired.
  async 'control-different-replacement-during-held'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await importDoc(p, 'beta.json', DOC_BETA);
    await lifecycle(p);
    await releaseHold(p);
    await quiesce(p);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    await commitsAfter(p, baseline, 2, await readSessions(p), 'held then coalesced replacement');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_ALPHA));
    assert.deepEqual(docs[1], canonical(DOC_BETA));
    const state = await snapshot(p, 'after different replacement');
    assert.ok(superseded(state).includes('clip:alphaClip'),
      `the newer replacement must own the boundary: ${superseded(state)}`);
  },

  // 6. Control — three accepted replacements while the writer is occupied. The expected
  //    coalescing contract is stated explicitly: the held ALPHA write commits first; the
  //    BETA and GAMMA wake-ups coalesce into the same serialized drain, and each pass
  //    reads the newest committed render, so BETA never commits on its own. The surviving
  //    replacement (GAMMA) must still carry the ownership intent and establish the durable
  //    boundary of the first committed document.
  async 'control-three-replacements-while-occupied'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await importDoc(p, 'beta.json', DOC_BETA);
    await importDoc(p, 'gamma.json', DOC_GAMMA);
    await lifecycle(p);
    await releaseHold(p);
    await quiesce(p);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    await commitsAfter(p, baseline, 2, await readSessions(p), 'the coalesced drain');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_ALPHA), 'the held write commits first');
    assert.deepEqual(docs[1], canonical(DOC_GAMMA),
      'the drain commits the newest accepted replacement, not the transient middle document');
    const state = await snapshot(p, 'after three replacements');
    assert.ok(superseded(state).includes('clip:alphaClip'),
      `the surviving replacement must own the boundary: ${superseded(state)}`);
  },

  // 7. Control — earlier successful completion after a newer replacement was accepted:
  //    the earlier completion advances the stale writeId (its CAS baseline stays valid),
  //    the newer replacement commits with its own writeId, and no conflict is surfaced —
  //    while the newer intent's boundary is established.
  async 'control-earlier-success-after-newer-accepted'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await importDoc(p, 'beta.json', DOC_BETA);
    await lifecycle(p);
    await releaseHold(p);
    await quiesce(p);
    const state = await readSessions(p);
    await commitsAfter(p, baseline, 2, state, 'earlier completion then newer replacement');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_ALPHA));
    assert.deepEqual(docs[1], canonical(DOC_BETA));
    assert.deepEqual(project(state), canonical(DOC_BETA), 'the newer replacement is durable');
    assert.ok(superseded(state).includes('clip:alphaClip'),
      `the earlier completion must not consume the newer intent: ${superseded(state)}`);
    assert.equal(await conflictAlerts(p).count(), 0,
      'the stale successful writeId advance keeps the newer replacement\'s CAS baseline valid');
  },

  // 8. Control — earlier transaction abort with a newer pending replacement: the held
  //    write aborts for real (a genuine IDB abort), the newer replacement stays pending,
  //    and the retry commits it as a replacement. The aborted document never became
  //    durable, so nothing about it is retired; an abort is not a conflict.
  async 'control-earlier-abort-with-newer-pending'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await importDoc(p, 'beta.json', DOC_BETA);
    await lifecycle(p);
    await abortHeld(p);
    await p.waitForFunction(() => window.audit.aborts >= 1, null, {timeout: 8000});
    await quiesce(p);
    assert.equal(await p.evaluate(() => window.audit.expired), false, 'the hold never expired');
    await commitsAfter(p, baseline, 1, await readSessions(p), 'the abort commits nothing; the newer intent retries');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_BETA), 'the surviving intent commits as the replacement');
    const state = await snapshot(p, 'after abort with newer pending');
    assert.deepEqual(project(state), canonical(DOC_BETA));
    assert.ok(superseded(state).includes('audio') && superseded(state).includes('video'),
      'the retrying replacement still establishes its own boundary');
    assert.equal(superseded(state).includes('clip:alphaClip'), false,
      'the aborted document never became durable, so nothing about it is retired');
    assert.equal(await conflictAlerts(p).count(), 0, 'an abort is not a conflict');
  },

  // 9. Control — quota fallback with a newer pending replacement: the newer replacement's
  //    first write attempt hits the quota and the metadata-only fallback commits it
  //    atomically with the supersession. The fallback outcome must spend the intent only
  //    once it exists.
  async 'control-quota-fallback-with-newer-pending'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await importDoc(p, 'beta.json', DOC_BETA);
    await lifecycle(p);
    await setQuotaRules(p, [{store: 'session', key: 'current', once: true}]);
    await releaseHold(p);
    await quiesce(p);
    await setQuotaRules(p, []);
    await commitsAfter(p, baseline, 2, await readSessions(p), 'held replacement then quota-fallback replacement');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_ALPHA));
    assert.deepEqual(docs[1], canonical(DOC_BETA), 'the metadata-only fallback commits the newer document');
    const state = await snapshot(p, 'after quota fallback');
    assert.deepEqual(project(state), canonical(DOC_BETA));
    assert.ok(superseded(state).includes('clip:alphaClip'),
      `the quota fallback must not consume the newer intent's boundary: ${superseded(state)}`);
    assert.deepEqual(keys(state), [], 'the metadata-only fallback stores no Blob');
    assert.deepEqual(state.v2.current.attachmentVersions, {}, 'no attachment version survives the fallback');
    await tab(p, 'Project');
    await p.getByTestId('workspace-library')
      .getByText(QUOTA_TEXT, {exact: false}).waitFor();
  },

  // 10. Control — explicit reset during a held replacement: the reset cancels the
  //     obsolete pending intent (a takeover is not a project-file import), the committed
  //     replacement is not resurrected, and the reset's own save stays ordinary.
  async 'control-explicit-reset-during-held'(p, origin) {
    await launchFresh(p, origin);
    const baseline = await journalLen(p);
    await armHold(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    await waitHeld(p);
    await tab(p, 'Project');
    await p.getByRole('button', {name: 'Bắt đầu lại', exact: true}).click();
    await releaseHold(p);
    await quiesce(p);
    await commitsAfter(p, baseline, 2, await readSessions(p), 'the held replacement commits, then the reset saves');
    const docs = await commitDocs(p, baseline);
    assert.deepEqual(docs[0], canonical(DOC_ALPHA), 'the committed replacement is not cancelled by the reset');
    const state = await snapshot(p, 'after reset');
    assert.notDeepEqual(project(state), canonical(DOC_ALPHA), 'the reset document replaced the import');
    assert.ok(superseded(state).includes('audio') && superseded(state).includes('video'),
      'the committed boundary is not resurrected');
    assert.equal(superseded(state).includes('clip:alphaClip'), false,
      'the reset is not a project-file replacement and retires nothing new');
  },

  // 11. Control — replacement followed immediately by an ordinary edit: the next ordinary
  //     write rides the same writer, keeps the CAS baseline and preserves the durable
  //     boundary untouched.
  async 'control-replacement-then-ordinary-edit'(p, origin) {
    await launchFresh(p, origin);
    const start = await readSessions(p);
    const baseline = await journalLen(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    const imported = await changed(p, start, 'replacement');
    assert.deepEqual(project(imported), canonical(DOC_ALPHA));
    const boundary = superseded(imported);
    await inspectorCategory(p, 'Project');
    await rangeMark(p).click();
    const edited = await changed(p, imported, 'editor change');
    assert.notDeepEqual(project(edited), canonical(DOC_ALPHA), 'the editor change is durable');
    await commitsAfter(p, baseline, 2, edited, 'replacement then ordinary edit');
    assert.deepEqual(superseded(edited), boundary, 'an ordinary edit preserves the boundary');
  },

  // 12. Control — ordinary identical autosave remains deduplicated: with no pending
  //     replacement intent, repeated lifecycle flushes must not churn the record.
  async 'control-ordinary-identical-autosave-dedup'(p, origin) {
    await launchFresh(p, origin);
    const start = await readSessions(p);
    await importDoc(p, 'alpha.json', DOC_ALPHA);
    const imported = await changed(p, start, 'replacement');
    await lifecycle(p);
    await p.waitForTimeout(250);
    await lifecycle(p);
    await quiesce(p);
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, imported.v2.current.writeId,
      'an identical ordinary flush is deduplicated');
    assert.deepEqual(state.v2.current.attachmentVersions, imported.v2.current.attachmentVersions);
    await lifecycle(p);
    await p.waitForTimeout(400);
    assert.equal((await readSessions(p)).v2.current.writeId, imported.v2.current.writeId,
      'deduplication is retained across repeated flushes');
  },

  // 13. Control — an idle writer produces no extra commits: after bootstrap settles,
  //     neither autosave nor the idle window writes anything. A fresh launch has no
  //     `current` record until the first save, so both observations are legitimately
  //     null; the assertion is that nothing changes across the idle window.
  async 'control-idle-no-churn'(p, origin) {
    await launchFresh(p, origin);
    const first = await readSessions(p);
    const commits = await journalLen(p);
    await p.waitForTimeout(1500);
    await quiesce(p);
    const second = await readSessions(p);
    assert.equal(currentId(second), currentId(first), 'the idle writer commits nothing');
    assert.equal(await journalLen(p), commits, 'no additional transaction commits while idle');
  },
};

// ---- harness ----------------------------------------------------------------------
const EVIDENCE = process.env.EVIDENCE
  ? (process.env.EVIDENCE.startsWith('/') ? process.env.EVIDENCE : join(process.cwd(), process.env.EVIDENCE))
  : null;
if (EVIDENCE) mkdirSync(EVIDENCE, {recursive: true});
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