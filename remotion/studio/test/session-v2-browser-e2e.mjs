/**
 * Real Chromium IndexedDB verification for Phase 1B.2 (`session-v2.mjs`) using
 * an isolated temporary Chromium user data directory, real Blob structured clone,
 * page reload persistence, and real V1 rollback orphan-pruning isolation.
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureBrowser } from '@remotion/renderer';
import { chromium } from 'playwright-core';
import { startStudioServer } from '../server.mjs';

const profileDir = await mkdtemp(join(tmpdir(), 'remain-v2-idb-profile-'));
let server;
let context;

try {
  server = await startStudioServer({ port: 0, dev: true, bindHost: '127.0.0.1' });
  const { address, port } = server.address();
  const baseUrl = `http://${address}:${port}`;

  const status = await ensureBrowser();
  assert.ok('path' in status, JSON.stringify(status));
  context = await chromium.launchPersistentContext(profileDir, {
    executablePath: status.path,
    headless: true,
    args: ['--no-sandbox'],
  });

  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route(`${baseUrl}/__v2-idb-harness.html`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><head><meta charset="utf-8"></head><body>v2-idb-harness</body></html>',
    });
  });

  await page.goto(`${baseUrl}/__v2-idb-harness.html`);

  const step1 = await page.evaluate(async () => {
    const v1Session = await import('/session.mjs');
    const v1Effects = await import('/effects.mjs');
    const v1Project = await import('/project.mjs');
    const v2Session = await import('/session-v2.mjs');
    const v2Project = await import('/project-v2.mjs');
    const templates = await import('/style-templates.mjs');

    const cues = v1Project.importLyrics('[00:00.00]Một nhịp thở\n[00:04.00]Rồi chữ bắt đầu', 10);
    const v1Proj = {
      width: 720,
      height: 1280,
      durationInFrames: 300,
      cues,
      effect: { ...v1Effects.PRESETS.aurora, motion: { flow: true } },
      videoTrack: [
        { id: 'c1', mediaId: 'clip1', name: 'clip.mp4', sourceFrames: 120, inFrame: 0, outFrame: 90, muted: false },
      ],
    };

    const v1Db = await v1Session.openStudioDb();
    const v1Rec = v1Session.buildSessionRecord({
      project: v1Proj,
      cues,
      length: 300,
      media: { audio: { name: 'song.mp3', seconds: 8 }, video: null },
    });
    await v1Session.saveSession(v1Db, {
      record: v1Rec,
      media: { audio: { name: 'song.mp3', seconds: 8, blob: new Blob(['real-browser-audio']) }, video: null },
      clips: { clip1: { name: 'clip.mp4', seconds: 4, blob: new Blob(['real-browser-clip1']), version: 'v1' } },
    });
    v1Db.close();

    const v2Db = await v2Session.openStudioDbV2();
    const migrated = await v2Session.migrateV1SessionToV2({ v2Db });
    const loaded = await v2Session.loadSessionV2(v2Db);
    const parsed = v2Project.parseProjectFileV2(loaded.record.json);
    parsed.style = templates.cloneTemplateStyle('whisper');
    parsed.style.typography.font = 'cormorant';
    const nextRec = v2Session.buildSessionRecordV2({
      project: parsed,
      length: parsed.durationInFrames,
      media: { audio: { name: 'song.mp3', seconds: 8 }, video: null },
    });
    await v2Session.saveSessionV2(v2Db, {
      record: nextRec,
      clips: { clip1: { name: 'clip.mp4', seconds: 4, blob: new Blob(['real-browser-clip1']), version: 'v1' } },
      expectedWriteId: loaded.writeId,
    });
    v2Db.close();

    // Simulate V1 rollback editing & pruning V1 clip storage.
    const v1Rollback = await v1Session.openStudioDb();
    const clearedV1 = v1Session.buildSessionRecord({
      project: { width: 720, height: 1280, durationInFrames: 300, cues, effect: undefined, videoTrack: [] },
      cues,
      length: 300,
      media: {},
    });
    await v1Session.saveSession(v1Rollback, { record: clearedV1, media: {}, clips: {} });
    await v1Session.loadSession(v1Rollback, { pruneLegacyOrphans: true });
    v1Rollback.close();

    const dbs = (await indexedDB.databases()).map((d) => d.name).sort();
    return { status: migrated.status, verified: migrated.verified, dbs };
  });

  assert.equal(step1.status, 'completed');
  assert.equal(step1.verified, true);
  assert.deepEqual(step1.dbs, ['remain-studio', 'remain-studio-v2']);

  // Reload page in same isolated persistent Chromium profile and confirm V2 state & Blobs survive!
  await page.reload();
  const afterReload = await page.evaluate(async () => {
    const v2Session = await import('/session-v2.mjs');
    const v2Project = await import('/project-v2.mjs');
    const v2Db = await v2Session.openStudioDbV2();
    const again = await v2Session.migrateV1SessionToV2({ v2Db });
    const restored = await v2Session.loadSessionV2(v2Db);
    const parsed = v2Project.parseProjectFileV2(restored.record.json);
    const backup = await v2Session.readLegacyV1Backup(v2Db);
    const audioText = await restored.media.audio.blob.text();
    const clipText = await restored.clips.clip1.blob.text();
    v2Db.close();
    return {
      retryStatus: again.status,
      templateId: parsed.style.templateId,
      font: parsed.style.typography.font,
      audioText,
      clipText,
      hasBackup: Boolean(backup?.json),
    };
  });

  assert.equal(afterReload.retryStatus, 'already-exists');
  assert.equal(afterReload.templateId, 'whisper');
  assert.equal(afterReload.font, 'cormorant');
  assert.equal(afterReload.audioText, 'real-browser-audio');
  assert.equal(afterReload.clipText, 'real-browser-clip1');
  assert.equal(afterReload.hasBackup, true);
  assert.deepEqual(pageErrors, []);

  console.log('Chromium IndexedDB V2 persistence and rollback isolation verified.');
} finally {
  await context?.close().catch(() => {});
  if (server?.listening) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  await rm(profileDir, { recursive: true, force: true }).catch(() => {});
}
