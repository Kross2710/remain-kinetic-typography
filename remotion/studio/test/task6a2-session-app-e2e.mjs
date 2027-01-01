// Run from remotion/: node studio/test/task6a2-session-app-e2e.mjs
//
// Task 6A.2 App-level bootstrap / persistence integration suite.
//
// Every scenario drives the *ordinary* Studio runtime — no dev flag, no fixture seam, no
// injected module — in an isolated Chromium profile, with synthetic media and a
// deterministic injected quota (never physical disk exhaustion). Assertions inspect the
// real persisted IndexedDB records through the accepted `session-v2.mjs` algorithms.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {startStudioServer} from '../server.mjs';
import {parseProjectFileV2} from '../project-v2.mjs';
import {
  dropDatabase,
  installQuotaInjector,
  launchBrowser,
  openSeedPage,
  readSessions,
  seedV1,
  seedV2,
  setQuotaRules,
} from './v2-session-fixture.mjs';

const MARKER = 'TASK6A2';
const scenarios = [];
const scenario = (name, run) => scenarios.push({name, run});

const waitBootstrap = (page, state, timeout = 60000) =>
  page.waitForFunction(
    (expected) => document.querySelector('.studio')?.getAttribute('data-bootstrap') === expected,
    state,
    {timeout},
  );

/** Lets the 500 ms autosave debounce and the IndexedDB commit land. */
const settle = (page) => page.waitForTimeout(1500);

const root = (state) => JSON.parse(state.v2.current.json);
const missingHint = (page) => page.locator('.hint', {hasText: 'Thiếu nhạc'});

// ---------------------------------------------------------------------------
// Synthetic media fixtures: genuine decodable bytes, generated once per run.
// ---------------------------------------------------------------------------
const scratch = await mkdtemp(join(tmpdir(), 'remain-task6a2-'));
const fixture = async (name, args) => {
  const file = join(scratch, name);
  execFileSync('ffmpeg', ['-v', 'error', ...args, '-y', file]);
  return {bytes: (await readFile(file)).toString('base64')};
};
const audioA = await fixture('a.wav', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3']);
const audioB = await fixture('b.wav', ['-f', 'lavfi', '-i', 'sine=frequency=660:duration=3']);
const audioC = await fixture('c.wav', ['-f', 'lavfi', '-i', 'sine=frequency=880:duration=3']);

const audioEntry = (bytes, name = 'song.wav', version = 'v1') => ({name, bytesBase64: bytes, version});
const attach = (page, bytes, name) =>
  page.setInputFiles('#audio-file', {name, mimeType: 'audio/wav', buffer: Buffer.from(bytes, 'base64')});
const legacyClipTrack = [{id: 'clip-source', mediaId: 'source', name: 'legacy-clip.mp4', sourceFrames: 30, inFrame: 0, outFrame: 30, muted: true}];

/** SHA-256 of a base64 fixture, computed in the page so the encodings match. */
const pageHash = (page, bytesBase64) =>
  page.evaluate(async (value) => {
    const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }, bytesBase64);

// ---------------------------------------------------------------------------
// 1. A brand-new profile initializes a valid V2 session and never opens V1.
// ---------------------------------------------------------------------------
scenario('fresh profile initializes V2 and leaves V1 untouched', async ({page, origin}) => {
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  const state = await readSessions(page);
  assert.equal(state.v1.absent, true, 'the ordinary runtime must never create the legacy V1 database');
  assert.equal(state.v2.absent, false);
  assert.equal(state.v2.migration?.status, 'no-legacy-session');
  // Task 6A.3-B.2: canonical V2 project-file import/export and native MP4 export are live.
  assert.equal(await page.locator('#project-file').count(), 1);
  // The library keeps its default 'media' category, so the dock's own project control is not mounted here.
  assert.equal(await page.locator('.library').getAttribute('data-library-category'), 'media');
  assert.equal(await page.locator('#lib-project-file').count(), 0);
  // Role-based assertions (IA-06 restoration): accessible names, never DOM-text counts. The
  // Inspector keeps tab panels mounted but un-laid-out until the tab is activated, so the
  // save control is discovered by role only after activation; the topbar export trigger is a
  // real button, so its guard is a plain role query too.
  assert.equal(await page.getByRole('button', {name: 'Xuất MP4'}).count(), 1);
  await page.locator('aside.inspector').getByRole('tab', {name: 'Project'}).click();
  assert.equal(await page.locator('aside.inspector').getByRole('button', {name: 'Xuất MP4'}).count(), 0);
  assert.equal(await page.locator('aside.inspector').getByRole('button', {name: 'Lưu project'}).count(), 1);
  // Operability: the save control produces a real canonical V2 download.
  const downloading = page.waitForEvent('download');
  await page.locator('aside.inspector').getByRole('button', {name: 'Lưu project'}).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'remain-studio-project-v2.json');
  const downloadedText = await readFile(await download.path(), 'utf8');
  assert.doesNotThrow(() => parseProjectFileV2(downloadedText));
  // Sensitivity control (IA-06): an aria-label-only regression button is invisible to
  // DOM-text counting but visible to role queries — proving these assertions discriminate.
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'ia06-sensitivity-control';
    b.setAttribute('aria-label', 'Xuất MP4');
    document.body.appendChild(b);
  });
  assert.equal(await page.locator('button', {hasText: 'Xuất MP4'}).count(), 1,
    'DOM-text counting sees only the real topbar trigger — never the aria-label-only control');
  assert.equal(await page.getByRole('button', {name: 'Xuất MP4'}).count(), 2,
    'role queries can see both');
  await page.evaluate(() => document.getElementById('ia06-sensitivity-control')?.remove());

  // Persistence is enabled only after the bootstrap settled: the first real edit writes.
  await attach(page, audioA.bytes, 'song.wav');
  await settle(page);
  const afterEdit = await readSessions(page);
  assert.equal(afterEdit.v1.absent, true);
  assert.equal(root(afterEdit).version, 2);
  assert.ok(afterEdit.v2.current.writeId, 'a fresh session must carry a CAS writeId');
  assert.equal(afterEdit.v2.blobHashes.audio.hash, await pageHash(page, audioA.bytes));
});

// ---------------------------------------------------------------------------
// 2. An existing V2 session restores directly and is not clobbered by the demo.
// ---------------------------------------------------------------------------
scenario('existing V2 session restores and survives a reload', async ({page, origin}) => {
  await seedV2(page, {
    cueText: `[00:00.00]${MARKER}-restored\n[00:05.00]Rồi chữ bắt đầu`,
    durationInFrames: 300,
    renderRange: {startFrame: 30, endFrame: 240},
    media: {audio: audioEntry(audioA.bytes)},
  });
  const before = await readSessions(page);
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  await settle(page);
  const after = await readSessions(page);
  const project = root(after);
  assert.ok(
    JSON.stringify(project.cues).includes(`${MARKER}-restored`),
    `the seeded session must be restored, got ${JSON.stringify(project.cues).slice(0, 200)}`,
  );
  assert.equal(project.durationInFrames, 300);
  assert.deepEqual(project.renderRange, {startFrame: 30, endFrame: 240});
  assert.equal(after.v2.current.writeId, before.v2.current.writeId, 'a plain reload must not rewrite the session');
  assert.equal(after.v2.blobHashes.audio.hash, before.v2.blobHashes.audio.hash);
});

// ---------------------------------------------------------------------------
// 3. V1-only profile: explicit consent migrates, archives the JSON, leaves V1 alone.
// ---------------------------------------------------------------------------
scenario('V1 consent migration archives JSON verbatim and preserves V1 bytes', async ({page, origin}) => {
  await seedV1(page, {
    cueText: `[00:00.00]${MARKER}-legacy\n[00:05.00]Rồi chữ bắt đầu`,
    durationInFrames: 300,
    media: {audio: audioEntry(audioA.bytes, 'legacy.wav')},
    clips: {source: {name: 'legacy-clip.mp4', bytesBase64: audioC.bytes, version: 'v1'}},
    videoTrack: legacyClipTrack,
  });
  const before = await readSessions(page);
  assert.equal(before.v1.absent, false);

  await page.goto(origin);
  await waitBootstrap(page, 'consent');
  // Nothing is written on the user's behalf before an explicit decision.
  const undecided = await readSessions(page);
  assert.equal(undecided.v2.current, null, 'consent must not load or write a V2 session');
  assert.equal(undecided.v2.migration, null);
  assert.equal(undecided.v2.backupJson, null);
  assert.ok(await page.getByRole('button', {name: 'Đồng ý chuyển sang V2'}).isVisible());
  assert.ok(await page.getByRole('button', {name: 'Để sau'}).isVisible());

  await page.getByRole('button', {name: 'Đồng ý chuyển sang V2'}).click();
  await waitBootstrap(page, 'ready');
  await settle(page);
  const after = await readSessions(page);

  assert.equal(after.v2.migration?.status, 'completed');
  assert.equal(after.v2.current?.version, 2);
  assert.ok(JSON.stringify(root(after).cues).includes(`${MARKER}-legacy`));
  // The archived legacy JSON is byte-identical to the V1 record it came from.
  assert.equal(after.v2.backupJson, before.v1.current.json, 'the backup must be the archived V1 JSON unchanged');
  // Media really copied: hashes match the original V1 blobs.
  assert.equal(after.v2.blobHashes.audio.hash, before.v1.blobHashes.audio.hash);
  assert.equal(after.v2.blobHashes['clip:source'].hash, before.v1.blobHashes['clip:source'].hash);
  // The legacy database is read-only for the migration: JSON and every blob untouched.
  assert.equal(after.v1.current.json, before.v1.current.json);
  assert.deepEqual(after.v1.blobHashes, before.v1.blobHashes);
  assert.equal(after.v1.current.writeId, before.v1.current.writeId);
});

// ---------------------------------------------------------------------------
// 4. Declining writes neither database, disables autosave, and stays reversible.
// ---------------------------------------------------------------------------
scenario('declining migration writes nothing, disables autosave, and stays revisitable', async ({page, origin}) => {
  await seedV1(page, {
    cueText: `[00:00.00]${MARKER}-declined`,
    durationInFrames: 300,
    media: {audio: audioEntry(audioA.bytes, 'legacy.wav')},
  });
  const before = await readSessions(page);
  await page.goto(origin);
  await waitBootstrap(page, 'consent');
  await page.getByRole('button', {name: 'Để sau'}).click();
  await waitBootstrap(page, 'ready');
  assert.equal(await page.locator('.studio').getAttribute('data-migration'), 'declined');

  // Attach real media so an autosave path would fire if persistence were enabled.
  await attach(page, audioB.bytes, 'song.wav');
  await settle(page);
  const afterDecline = await readSessions(page);
  assert.equal(afterDecline.v2.current, null, 'a declined migration must not persist anything');
  assert.equal(afterDecline.v2.migration, null);
  assert.equal(afterDecline.v1.current.json, before.v1.current.json, 'the legacy database must not be modified');

  // Reconsidering returns to the same consent gate.
  await page.getByRole('button', {name: 'Suy nghĩ lại'}).click();
  await waitBootstrap(page, 'consent');
  assert.ok(await page.getByRole('button', {name: 'Đồng ý chuyển sang V2'}).isVisible());

  // A reload returns there too: declining is not a terminal decision.
  await page.reload();
  await waitBootstrap(page, 'consent');
  assert.equal((await readSessions(page)).v2.current, null);
});

// ---------------------------------------------------------------------------
// 5. A deliberate fresh start is confirmed, persists, and never carries V1 content.
// ---------------------------------------------------------------------------
scenario('deliberate fresh start persists V2 and a reload does not re-ask', async ({page, origin, dialogs}) => {
  await seedV1(page, {cueText: `[00:00.00]${MARKER}-fresh`, durationInFrames: 300});
  await page.goto(origin);
  await waitBootstrap(page, 'consent');
  await page.getByRole('button', {name: 'Để sau'}).click();
  await waitBootstrap(page, 'ready');
  await page.getByRole('button', {name: 'Bắt đầu lại với project V2 mới'}).click();
  assert.equal(dialogs.length, 1, 'a deliberate fresh start must be explicitly confirmed');
  await settle(page);

  const afterFresh = await readSessions(page);
  assert.equal(afterFresh.v2.current?.version, 2);
  assert.ok(afterFresh.v2.current.writeId);

  await page.reload();
  await waitBootstrap(page, 'ready');
  const afterReload = await readSessions(page);
  assert.equal(afterReload.v2.current?.version, 2);
  assert.equal(afterReload.v1.absent, false);
  assert.ok(
    !JSON.stringify(afterReload.v2.current.json).includes(`${MARKER}-fresh`),
    'a deliberate fresh start must not carry legacy content into V2',
  );
});

// ---------------------------------------------------------------------------
// 6. Metadata-only migration reports real missing media and retries safely.
// ---------------------------------------------------------------------------
scenario('metadata-only migration reports missing media and recovers on retry', async ({page, origin}) => {
  await seedV1(page, {
    cueText: `[00:00.00]${MARKER}-metadata`,
    durationInFrames: 300,
    media: {audio: audioEntry(audioA.bytes, 'legacy.wav')},
    clips: {source: {name: 'legacy-clip.mp4', bytesBase64: audioC.bytes, version: 'v1'}},
    videoTrack: legacyClipTrack,
  });
  const before = await readSessions(page);
  await page.goto(origin);
  await waitBootstrap(page, 'consent');
  // Injected quota on every media blob put: deterministic, not disk exhaustion.
  await setQuotaRules(page, [{store: 'media'}]);
  await page.getByRole('button', {name: 'Đồng ý chuyển sang V2'}).click();
  await waitBootstrap(page, 'ready');
  await settle(page);

  const metadataOnly = await readSessions(page);
  assert.equal(metadataOnly.v2.migration?.status, 'completed-metadata-only');
  assert.equal(metadataOnly.v2.migration?.canRetryMediaCopy, true);
  assert.deepEqual(metadataOnly.v2.migration?.missingMedia, {audio: 'legacy.wav', video: null, clipIds: ['source']});
  assert.equal(metadataOnly.v2.blobHashes.audio, undefined, 'the failed blob must not be stored');
  assert.ok(await page.getByRole('button', {name: 'Thử sao chép lại media V1'}).isVisible());
  // Metadata and the archived JSON still landed even though the blobs did not.
  assert.equal(metadataOnly.v2.current?.version, 2);
  assert.equal(metadataOnly.v2.backupJson, before.v1.current.json);

  await setQuotaRules(page, []);
  await page.getByRole('button', {name: 'Thử sao chép lại media V1'}).click();
  await waitBootstrap(page, 'ready');
  await settle(page);

  const recovered = await readSessions(page);
  assert.equal(recovered.v2.blobHashes.audio.hash, before.v1.blobHashes.audio.hash, 'retry must restore the original V1 audio bytes');
  assert.equal(recovered.v2.blobHashes['clip:source'].hash, before.v1.blobHashes['clip:source'].hash);
  assert.equal(recovered.v2.migration?.status, 'completed');
  assert.equal(recovered.v1.current.json, before.v1.current.json);
  assert.deepEqual(recovered.v1.blobHashes, before.v1.blobHashes);
});

// ---------------------------------------------------------------------------
// 7. Missing media is reported from real diagnostics and relinked through the UI.
// ---------------------------------------------------------------------------
scenario('missing media is reported and relinked through the real file input', async ({page, origin}) => {
  await seedV2(page, {
    durationInFrames: 300,
    media: {audio: audioEntry(audioA.bytes, 'song.wav')},
    omitStoredMedia: true,
  });
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  assert.ok(await missingHint(page).first().isVisible(), 'the app must surface the actual missing media');
  assert.ok((await missingHint(page).first().innerText()).includes('song.wav'));

  await attach(page, audioA.bytes, 'song.wav');
  await settle(page);
  const after = await readSessions(page);
  assert.equal(after.v2.blobHashes.audio.hash, await pageHash(page, audioA.bytes));
  assert.equal(root(after).media.audio, 'song.wav');
  assert.equal(await missingHint(page).count(), 0);
});

// ---------------------------------------------------------------------------
// 8. Changed bytes under an unchanged filename get a fresh attachment version.
// ---------------------------------------------------------------------------
scenario('same-filename replacement stores the new bytes, not the old blob', async ({page, origin}) => {
  await seedV2(page, {
    durationInFrames: 300,
    media: {audio: audioEntry(audioA.bytes, 'song.wav', 'first')},
  });
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  const before = await readSessions(page);
  assert.equal(before.v2.blobHashes.audio.hash, await pageHash(page, audioA.bytes));

  // A different file with the *same* name must never be treated as the same source.
  await attach(page, audioB.bytes, 'song.wav');
  await settle(page);
  const after = await readSessions(page);
  assert.equal(after.v2.blobHashes.audio.hash, await pageHash(page, audioB.bytes), 'filename equality must never preserve the old blob');
  assert.equal(after.v2.blobHashes.audio.name, 'song.wav');
  assert.equal(root(after).media.audio, 'song.wav');
});

// ---------------------------------------------------------------------------
// 9. The canonical document keeps its duration and renderRange over shorter media.
// ---------------------------------------------------------------------------
scenario('canonical duration and renderRange survive a shorter bound media', async ({page, origin}) => {
  await seedV2(page, {
    cueText: `[00:00.00]${MARKER}-canon\n[00:05.00]Rồi chữ bắt đầu`,
    durationInFrames: 300,
    renderRange: {startFrame: 30, endFrame: 240},
  });
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  // 3 seconds of audio bound into a 10-second document.
  await attach(page, audioA.bytes, 'short.wav');
  await settle(page);

  const after = await readSessions(page);
  const project = root(after);
  assert.equal(project.durationInFrames, 300, 'the document clock must not be clamped to the bound media');
  assert.deepEqual(project.renderRange, {startFrame: 30, endFrame: 240}, 'the canonical renderRange must win over a transient draft');
  assert.ok(JSON.stringify(project.cues).includes(`${MARKER}-canon`));
  assert.equal(after.v2.blobHashes.audio.name, 'short.wav');
});

// ---------------------------------------------------------------------------
// 10. A stale write is rejected as a concurrent winner, never retried over it.
//     Both tabs share one profile, so they share the same IndexedDB origin.
// ---------------------------------------------------------------------------
scenario('a stale autosave is rejected and the concurrent winner survives', async ({page, context, origin}) => {
  await seedV2(page, {durationInFrames: 300, media: {audio: audioEntry(audioA.bytes, 'song.wav', 'v1')}});

  const tabA = page;
  await tabA.goto(origin);
  await waitBootstrap(tabA, 'ready');

  const tabB = await context.newPage();
  await tabB.goto(origin);
  await waitBootstrap(tabB, 'ready');

  // Tab B wins the race first.
  await attach(tabB, audioB.bytes, 'song.wav');
  await settle(tabB);
  const winner = await readSessions(tabB);
  assert.equal(winner.v2.blobHashes.audio.hash, await pageHash(tabB, audioB.bytes));

  // Tab A still holds the pre-race writeId; its save must be rejected, not retried.
  await attach(tabA, audioC.bytes, 'song.wav');
  await settle(tabA);
  const afterStale = await readSessions(tabA);
  assert.equal(afterStale.v2.blobHashes.audio.hash, winner.v2.blobHashes.audio.hash, 'the stale tab must not overwrite the concurrent winner');
  assert.equal(afterStale.v2.current.writeId, winner.v2.current.writeId);
  await tabB.close();
});

// ---------------------------------------------------------------------------
// 11. A V1 rollback cannot alter the authoritative V2 storage.
// ---------------------------------------------------------------------------
scenario('rolling the legacy database back cannot alter V2 storage', async ({page, origin, seedUrl}) => {
  await seedV1(page, {cueText: `[00:00.00]${MARKER}-rollback`, durationInFrames: 300});
  await page.goto(origin);
  await waitBootstrap(page, 'consent');
  await page.getByRole('button', {name: 'Đồng ý chuyển sang V2'}).click();
  await waitBootstrap(page, 'ready');
  await settle(page);
  const migrated = await readSessions(page);
  assert.equal(migrated.v2.migration?.status, 'completed');
  const migratedJson = migrated.v2.current.json;

  // Simulate a V1 rollback from the inert fixture page: replace the legacy database.
  await page.goto(seedUrl);
  assert.equal(await dropDatabase(page, 'remain-studio'), true);
  await seedV1(page, {cueText: `[00:00.00]${MARKER}-rolled-back`, durationInFrames: 120});
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  await settle(page);

  const after = await readSessions(page);
  assert.equal(after.v2.current.json, migratedJson, 'the authoritative V2 document must not change when V1 is rolled back');
  assert.equal(after.v2.migration?.status, 'completed');
  assert.equal(after.v1.absent, false);
  assert.ok(!JSON.stringify(after.v2.current.json).includes(`${MARKER}-rolled-back`));
});

// ---------------------------------------------------------------------------
// Runner: one isolated profile per scenario, real Chromium, synthetic fixtures.
// ---------------------------------------------------------------------------
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await launchBrowser();
const failures = [];
try {
  for (const {name, run} of scenarios) {
    const context = await browser.newContext();
    await installQuotaInjector(context);
    const page = await context.newPage();
    const pageErrors = [];
    const dialogs = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.accept(); });
    try {
      const seedUrl = await openSeedPage(page, origin);
      await run({page, browser, origin, context, seedUrl, dialogs});
      assert.deepEqual(pageErrors, [], `uncaught page errors in "${name}"`);
      console.log(`PASS ${name}`);
      await context.close();
    } catch (error) {
      failures.push(name);
      console.log(`FAIL ${name}: ${error.message}`);
      await context.close();
    }
  }
} finally {
  await browser.close();
  await rm(scratch, {recursive: true, force: true});
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

console.log(`\n${scenarios.length - failures.length}/${scenarios.length} scenarios passed`);
if (failures.length) {
  console.log(`failed: ${failures.join(', ')}`);
  process.exitCode = 1;
}