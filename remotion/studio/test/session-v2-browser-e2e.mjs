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
const f5ProfileDir = await mkdtemp(join(tmpdir(), 'remain-v2-f5-profile-'));
let server;
let context;
let f5Context;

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

  // F5 Chromium verification: isolated profile verifies retry estimateQuota counts only eligible missing media.
  await context.close();
  context = null;
  f5Context = await chromium.launchPersistentContext(f5ProfileDir, {
    executablePath: status.path,
    headless: true,
    args: ['--no-sandbox'],
  });
  const f5Page = f5Context.pages()[0] ?? (await f5Context.newPage());
  f5Page.setDefaultTimeout(10000);
  const f5PageErrors = [];
  f5Page.on('pageerror', (err) => f5PageErrors.push(err.message));
  await f5Page.route(`${baseUrl}/__v2-idb-harness.html`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><head><meta charset="utf-8"></head><body>v2-idb-f5</body></html>',
    });
  });
  await f5Page.goto(`${baseUrl}/__v2-idb-harness.html`);

  const f5Result = await f5Page.evaluate(async () => {
    const v1Session = await import('/session.mjs');
    const v1Effects = await import('/effects.mjs');
    const v1Project = await import('/project.mjs');
    const v2Session = await import('/session-v2.mjs');
    const v2Project = await import('/project-v2.mjs');

    const cues = v1Project.importLyrics('[00:00.00]Một nhịp thở\n[00:04.00]Rồi chữ bắt đầu', 10);
    const clip1Ref = {
      id: 'track-1',
      mediaId: 'c1',
      name: 'clip-1.mp4',
      sourceFrames: 90,
      inFrame: 0,
      outFrame: 90,
      muted: false,
    };
    const clip2Ref = {
      id: 'track-2',
      mediaId: 'c2',
      name: 'clip-2.mp4',
      sourceFrames: 90,
      inFrame: 0,
      outFrame: 90,
      muted: false,
    };

    const v1Db = await v1Session.openStudioDb();
    const v1Rec = v1Session.buildSessionRecord({
      project: {
        width: 720,
        height: 1280,
        durationInFrames: 300,
        cues,
        effect: v1Effects.PRESETS.classic,
        videoTrack: [clip1Ref, clip2Ref],
      },
      cues,
      length: 300,
      media: { audio: { name: 'song.mp3', seconds: 8 }, video: { name: 'bg.mp4', seconds: 8 } },
    });
    await v1Session.saveSession(v1Db, {
      record: v1Rec,
      media: {
        audio: { name: 'song.mp3', seconds: 8, blob: new Blob(['a'.repeat(400)]) },
        video: { name: 'bg.mp4', seconds: 8, blob: new Blob(['v'.repeat(400)]) },
      },
      clips: {
        c1: { name: 'clip-1.mp4', seconds: 3, blob: new Blob(['c1-ok']), version: 'v1-c1' },
        c2: { name: 'clip-2.mp4', seconds: 3, blob: new Blob(['d'.repeat(400)]), version: 'v1-c2' },
      },
    });
    v1Db.close();

    const v2Db = await v2Session.openStudioDbV2();
    const initial = await v2Session.migrateV1SessionToV2({
      v2Db,
      estimateQuota: async () => ({ sufficient: false, availableBytes: 0, requiredBytes: 999 }),
    });
    if (initial.status !== 'completed-metadata-only') {
      throw new Error(`Expected completed-metadata-only, got ${initial.status}`);
    }

    // In V2: delete c2, explicitly remove video, replace same-named audio blob in IDB.
    const cur = await v2Session.loadSessionV2(v2Db);
    const parsed = v2Project.parseProjectFileV2(cur.record.json);
    parsed.videoTrack = [parsed.videoTrack[0]];
    const nextRec = v2Session.buildSessionRecordV2({
      project: parsed,
      length: parsed.durationInFrames,
      media: { audio: 'song.mp3', video: null },
    });
    await v2Session.saveSessionV2(v2Db, {
      record: nextRec,
      media: {
        audio: { name: 'song.mp3', seconds: 8, blob: new Blob(['v2-audio-new']) },
        video: null,
      },
      expectedWriteId: cur.writeId,
    });

    const estimateQuotaKeysSeen = [];
    const retry = await v2Session.migrateV1SessionToV2({
      v2Db,
      allowMediaRetry: true,
      estimateQuota: async (candidates) => {
        estimateQuotaKeysSeen.push(...candidates.keys());
        const total = [...candidates.values()].reduce((s, e) => s + (e.blob?.size ?? 0), 0);
        return { sufficient: total <= 64, availableBytes: 64, requiredBytes: total };
      },
    });

    const final = await v2Session.loadSessionV2(v2Db);
    const finalParsed = v2Project.parseProjectFileV2(final.record.json);
    const c1Text = await final.clips.c1?.blob?.text();
    const audioText = await final.media.audio?.blob?.text();
    v2Db.close();

    const v1After = await v1Session.openStudioDb();
    const v1Loaded = await v1Session.loadSession(v1After);
    const v1C2Text = await v1Loaded.clips.c2?.blob?.text();
    v1After.close();

    return {
      retryStatus: retry.status,
      quotaExceeded: retry.quotaExceeded,
      estimateQuotaKeysSeen,
      c1Text,
      c2MissingInV2: final.clips.c2 === undefined,
      videoMedia: finalParsed.media.video,
      audioText,
      v1Untouched: v1C2Text === 'd'.repeat(400),
    };
  });

  assert.equal(f5Result.retryStatus, 'completed');
  assert.equal(f5Result.quotaExceeded, false);
  assert.deepEqual(f5Result.estimateQuotaKeysSeen, ['clip:c1']);
  assert.equal(f5Result.c1Text, 'c1-ok');
  assert.equal(f5Result.c2MissingInV2, true);
  assert.equal(f5Result.videoMedia, null);
  assert.equal(f5Result.audioText, 'v2-audio-new');
  assert.equal(f5Result.v1Untouched, true);
  assert.deepEqual(f5PageErrors, []);

  console.log('Chromium IndexedDB V2 persistence, rollback isolation, and retry quota verified.');
} finally {
  await f5Context?.close().catch(() => {});
  await context?.close().catch(() => {});
  if (server?.listening) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  await rm(f5ProfileDir, { recursive: true, force: true }).catch(() => {});
}
