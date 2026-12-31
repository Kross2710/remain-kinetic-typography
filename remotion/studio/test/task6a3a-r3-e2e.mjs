// From remotion/: node studio/test/task6a3a-r3-e2e.mjs
//
// Task 6A.3-A-R3 — Canonical V2 Duration Preservation (finding IA-04).
//
// IA-04: a valid canonical V2 document must not change `durationInFrames` merely by being
// persisted and reloaded. The root cause was `buildSessionRecordV2` calling the legacy V1
// `storedLengthFrames`, which expands a validated canonical duration to
// `ceil(lastWordStart * FPS) + 1` whenever the lyric clock ends past the canonical bound
// (60 -> 61 for a fractional last word at 1.99 s; 60 -> 241 for a separate lyric clock at
// 8 s with a defined videoTrack). The authorized fix preserves the validated canonical
// duration exactly in the V2 session record; legacy V1 normalization is untouched.
//
// Every scenario uses the real App controls (library Project/Media tabs, the inspector
// aspect and style-template controls, the range-mark and undo/redo buttons, a real second
// tab as the foreign writer) and the real IndexedDB databases. Interleavings are made
// deterministic by an in-page audit hook (commit journal plus a bounded write hold). Every
// assertion is a bounded scalar — durationInFrames, writeId, renderRange frames, slider max,
// attachment versions, blob hashes — never a large Playwright object or canonical document.
//
// Native MP4 export is live since 6A.3-B.2, but this suite never exports (it tracks
// zero /api/render requests throughout); render-job restoration stays disabled until B.3.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {startStudioServer} from '../server.mjs';
import {importLyrics} from '../project.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {serializeProjectV2} from '../project-v2.mjs';
import {
  installQuotaInjector, launchBrowser, openSeedPage, readSessions, seedV1, setQuotaRules, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = (frequency, duration = 2) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
  `sine=frequency=${frequency}:duration=${duration}`, '-f', 'wav', 'pipe:1']);
const mp4 = (color, duration = 2) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
  `color=${color}:s=64x64:r=30:d=${duration}`, '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p',
  '-movflags', 'empty_moov+frag_keyframe', '-f', 'mp4', 'pipe:1']);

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

// The two original IA-04 reproductions, replayed unmodified.
const FRACTIONAL = canonical(base('Last frame', {
  durationInFrames: 60, renderRange: {startFrame: 0, endFrame: 60},
  cues: [{text: 'Last', start: 1.99, words: [{text: 'Last', start: 1.99}]}],
}));
const OFFCLOCK = canonical(base('Separate clock', {
  durationInFrames: 60, videoTrack: TRACK, renderRange: {startFrame: 0, endFrame: 60},
}));

// ---- deterministic in-page audit ------------------------------------------------
// `commits` journals every committed `session/current` write; `holdNext` keeps the next
// such write inside its transaction (bounded expiry so a leaked hold can never wedge a run).
const auditScript = () => {
  const w = window.audit = {commits: [], active: 0, held: false, holdNext: false, expired: false};
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args);
    if (this.name === 'remain-studio-v2' && tx.mode === 'readwrite') {
      w.active++;
      tx.addEventListener('complete', () => { w.active--; });
    }
    return tx;
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.transaction.db.name === 'remain-studio-v2' && key === 'current') {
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
};
const armHold = p => p.evaluate(() => { window.audit.holdNext = true; });
const waitHeld = p => p.waitForFunction(() => window.audit.held, null, {timeout: 8000});
const releaseHold = p => p.evaluate(() => { window.audit.held = false; });
const quiesce = p => p.waitForFunction(() => window.audit.active === 0, null, {timeout: 10000});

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
const aspectSelect = p => p.locator('label:has-text("Khung hình") select').first();
const styleTemplateSelect = p => p.locator('label:has-text("Mẫu kiểu chữ") select').first();
const sliderMax = p => p.locator('#timeline').getAttribute('max');

// ---- session helpers --------------------------------------------------------------
const read = p => readSessions(p);
const doc = state => JSON.parse(state.v2.current.json);
const durationOf = state => doc(state).durationInFrames;
const renderRangeOf = state => doc(state).renderRange ?? null;
const superseded = state => [...(state.v2.current?.supersededLegacyMedia ?? [])].sort();

async function snapshot(p, label) {
  const state = await read(p);
  console.log(JSON.stringify({
    label, id: state.v2.current?.writeId, duration: durationOf(state),
    renderRange: renderRangeOf(state), blobs: [...state.v2.blobKeys].sort(),
  }));
  return state;
}

const writeIdOf = state => state.v2.current?.writeId ?? null;

/** Waits for the next committed write and returns the durable state that carries it. The
 *  baseline may have no `current` record yet (empty DB before the first import). */
async function changed(p, old, label) {
  const baseline = writeIdOf(old);
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (writeIdOf(await read(p)) !== baseline) return snapshot(p, label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}

const launch = async p => { await p.goto(p.context.__origin); await waitBootstrap(p, 'ready'); };

/** Imports through the real library control and waits for its apply notice. */
async function importDoc(p, name, document) {
  await tab(p, 'Project');
  await p.setInputFiles('#lib-project-file', {
    name, mimeType: 'application/json',
    buffer: Buffer.from(typeof document === 'string' ? document : JSON.stringify(document, null, 2)),
  });
  await waitFooter(p, `Đã nạp ${name}.`);
}

/** Attaches a media file through the real library control and waits for its commit. */
async function attach(p, kind, name, mimeType, buffer) {
  await tab(p, 'Media');
  await p.setInputFiles(kind === 'audio' ? '#lib-audio-file' : '#lib-video-file', {name, mimeType, buffer});
  return p.waitForTimeout(300);
}

/** The shared duration-preservation precondition: import `document`, wait for the commit,
 *  reload, and assert the durable canonical duration is exactly `expected` at every
 *  checkpoint (committed and reloaded). Returns the final durable state. */
async function assertDurationPreserved(p, document, expected, label) {
  const pre = await read(p);
  await importDoc(p, `${label}.json`, document);
  const committed = await changed(p, pre, `${label} committed`);
  assert.equal(durationOf(committed), expected,
    `${label}: durable durationInFrames after import, expected ${expected}, got ${durationOf(committed)}`);
  await p.reload();
  await waitBootstrap(p, 'ready');
  const reloaded = await read(p);
  assert.equal(durationOf(reloaded), expected,
    `${label}: durable durationInFrames after reload, expected ${expected}, got ${durationOf(reloaded)}`);
  return reloaded;
}

// ---- scenarios ----------------------------------------------------------------------
const SCENARIOS = {
  // 1. Original fractional lyric boundary fixture (IA-04 reproduction, unmodified).
  async 'fractional-boundary'(p) {
    await launch(p);
    const state = await assertDurationPreserved(p, FRACTIONAL, 60, 'fractional');
    assert.deepEqual(renderRangeOf(state), {startFrame: 0, endFrame: 60},
      'the committed render range is preserved');
    assert.equal(await sliderMax(p), '59', 'the playback slider bound tracks the canonical duration');
    await snapshot(p, 'case 1 end');
  },

  // 2. Original separate lyric clock fixture (IA-04 reproduction, unmodified).
  async 'offclock-separate-clock'(p) {
    await launch(p);
    const state = await assertDurationPreserved(p, OFFCLOCK, 60, 'offclock');
    assert.deepEqual(renderRangeOf(state), {startFrame: 0, endFrame: 60},
      'the committed render range is preserved');
    await snapshot(p, 'case 2 end');
  },

  // 3. Fractional boundary followed by an unrelated aspect edit.
  async 'fractional-then-aspect-edit'(p) {
    await launch(p);
    const pre = await read(p);
    await importDoc(p, 'fraction.json', FRACTIONAL);
    const committed = await changed(p, pre, 'fractional committed');
    assert.equal(durationOf(committed), 60, 'fractional duration before the aspect edit');
    await aspectSelect(p).selectOption('wide');
    const edited = await changed(p, committed, 'aspect edit');
    assert.equal(durationOf(edited), 60, 'the aspect edit does not change the canonical duration');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.equal(durationOf(await read(p)), 60, 'the duration survives the aspect edit across reload');
    await snapshot(p, 'case 3 end');
  },

  // 4. Separate lyric clock followed by an unrelated style edit.
  async 'offclock-then-style-edit'(p) {
    await launch(p);
    const pre = await read(p);
    await importDoc(p, 'clock.json', OFFCLOCK);
    const committed = await changed(p, pre, 'offclock committed');
    assert.equal(durationOf(committed), 60, 'offclock duration before the style edit');
    await inspectorCategory(p, 'Hiệu ứng');
    await styleTemplateSelect(p).selectOption('aurora');
    const edited = await changed(p, committed, 'style edit');
    assert.equal(durationOf(edited), 60, 'the style edit does not change the canonical duration');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.equal(durationOf(await read(p)), 60, 'the duration survives the style edit across reload');
    await snapshot(p, 'case 4 end');
  },

  // 5. Repeated import/reload round trips keep the duration stable.
  async 'repeated-round-trips'(p) {
    await launch(p);
    let state = await read(p);
    for (const round of [1, 2, 3]) {
      await importDoc(p, `round-${round}.json`, FRACTIONAL);
      state = await changed(p, state, `round ${round} committed`);
      assert.equal(durationOf(state), 60, `round ${round} durable duration`);
      await p.reload();
      await waitBootstrap(p, 'ready');
      state = await read(p);
      assert.equal(durationOf(state), 60, `round ${round} reloaded duration`);
    }
    await snapshot(p, 'case 5 end');
  },

  // 6. Defined empty videoTrack with valid independent lyric timing.
  async 'empty-video-track'(p) {
    await launch(p);
    const document = canonical(base('Empty track', {
      durationInFrames: 60, videoTrack: [], videoDurationInFrames: 60,
      renderRange: {startFrame: 0, endFrame: 60},
      cues: [{text: 'Clock', start: 4, words: [{text: 'Clock', start: 4}]}],
    }));
    await assertDurationPreserved(p, document, 60, 'empty-track');
    await snapshot(p, 'case 6 end');
  },

  // 7. Defined nonempty videoTrack with off-clock lyrics.
  async 'nonempty-video-track-offclock'(p) {
    await launch(p);
    const document = canonical(base('Off clock', {
      durationInFrames: 60, videoTrack: [clip('only', 0, 60)],
      renderRange: {startFrame: 0, endFrame: 60},
      cues: [{text: 'Late', start: 6, words: [{text: 'Late', start: 6}]}],
    }));
    await assertDurationPreserved(p, document, 60, 'nonempty-track');
    await snapshot(p, 'case 7 end');
  },

  // 8. Omitted videoTrack with a valid canonical duration (control: cues inside the bound).
  async 'omitted-video-track'(p) {
    await launch(p);
    const document = canonical(base('No track', {
      durationInFrames: 60, renderRange: {startFrame: 0, endFrame: 60},
      cues: [{text: 'Within', start: 1, words: [{text: 'Within', start: 1}]}],
    }));
    await assertDurationPreserved(p, document, 60, 'omitted-track');
    await snapshot(p, 'case 8 end');
  },

  // 9. Short bound audio with a longer canonical document.
  async 'short-bound-audio'(p) {
    await launch(p);
    const document = canonical(base('Audio bound', {
      durationInFrames: 120, media: {audio: 'short.wav'},
      renderRange: {startFrame: 0, endFrame: 120},
      cues: [{text: 'Long', start: 3, words: [{text: 'Long', start: 3}]}],
    }));
    const pre = await read(p);
    await importDoc(p, 'audio.json', document);
    const committed = await changed(p, pre, 'audio import');
    assert.equal(durationOf(committed), 120, 'the canonical duration is not derived from bound media');
    await attach(p, 'audio', 'short.wav', 'audio/wav', wav(440, 2));
    const attached = await changed(p, committed, 'audio attach');
    assert.equal(durationOf(attached), 120, 'binding short audio leaves the canonical duration intact');
    await snapshot(p, 'case 9 end');
  },

  // 10. Short bound video with a longer canonical document.
  async 'short-bound-video'(p) {
    await launch(p);
    const document = canonical(base('Video bound', {
      durationInFrames: 120, media: {video: 'short.mp4'},
      renderRange: {startFrame: 0, endFrame: 120},
      cues: [{text: 'Long', start: 3, words: [{text: 'Long', start: 3}]}],
    }));
    const pre = await read(p);
    await importDoc(p, 'video.json', document);
    const committed = await changed(p, pre, 'video import');
    assert.equal(durationOf(committed), 120, 'the canonical duration is not derived from bound media');
    await attach(p, 'video', 'short.mp4', 'video/mp4', mp4('black', 2));
    const attached = await changed(p, committed, 'video attach');
    assert.equal(durationOf(attached), 120, 'binding short video leaves the canonical duration intact');
    await snapshot(p, 'case 10 end');
  },

  // 11. Valid committed render range preserved across reload.
  async 'committed-render-range-preserved'(p) {
    await launch(p);
    const state = await assertDurationPreserved(p, OFFCLOCK, 60, 'render-range');
    assert.deepEqual(renderRangeOf(state), {startFrame: 0, endFrame: 60},
      'the render range is byte-identical across reload');
    await snapshot(p, 'case 11 end');
  },

  // 12. Explicit duration-changing track edit remains functional.
  async 'explicit-duration-changing-track-edit'(p) {
    await launch(p);
    const document = canonical(base('Track edit', {
      durationInFrames: 60, media: {audio: 'song.wav'},
      renderRange: {startFrame: 0, endFrame: 60},
      cues: [{text: 'Short', start: 1, words: [{text: 'Short', start: 1}]}],
    }));
    const pre = await read(p);
    await importDoc(p, 'track.json', document);
    const committed = await changed(p, pre, 'track import');
    assert.equal(durationOf(committed), 60, 'the imported canonical duration is preserved');
    await attach(p, 'audio', 'song.wav', 'audio/wav', wav(440, 4));
    const attached = await changed(p, committed, 'audio attach');
    assert.equal(durationOf(attached), 60, 'attaching audio does not silently change the canonical duration');
    await inspectorCategory(p, 'Project');
    await rangeMark(p).click();
    const edited = await changed(p, attached, 'duration-raising range mark');
    assert.ok(durationOf(edited) > 60, `the range mark raised the duration, got ${durationOf(edited)}`);
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.equal(durationOf(await read(p)), durationOf(edited), 'the raised duration persists across reload');
    await snapshot(p, 'case 12 end');
  },

  // 13. Undo/Redo of a legitimate duration-changing edit.
  async 'undo-redo-duration-edit'(p) {
    await launch(p);
    const document = canonical(base('Undo redo', {
      durationInFrames: 60, media: {audio: 'song.wav'},
      renderRange: {startFrame: 0, endFrame: 60},
      cues: [{text: 'Short', start: 1, words: [{text: 'Short', start: 1}]}],
    }));
    const pre = await read(p);
    await importDoc(p, 'undo.json', document);
    const committed = await changed(p, pre, 'undo import');
    await attach(p, 'audio', 'song.wav', 'audio/wav', wav(440, 4));
    const attached = await changed(p, committed, 'audio attach');
    await inspectorCategory(p, 'Project');
    await rangeMark(p).click();
    const raised = await changed(p, attached, 'raised duration');
    const raisedDuration = durationOf(raised);
    assert.ok(raisedDuration > 60, `the range mark raised the duration, got ${raisedDuration}`);
    await p.getByRole('button', {name: 'Hoàn tác', exact: true}).click();
    const undone = await changed(p, raised, 'undo');
    assert.equal(durationOf(undone), 60, 'undo restores the canonical duration');
    await p.getByRole('button', {name: 'Làm lại', exact: true}).click();
    const redone = await changed(p, undone, 'redo');
    assert.equal(durationOf(redone), raisedDuration, 'redo re-applies the raised duration');
    await snapshot(p, 'case 13 end');
  },

  // 14. Metadata-only quota fallback preserves the canonical duration.
  async 'metadata-only-quota-fallback'(p) {
    await launch(p);
    const pre = await read(p);
    await importDoc(p, 'quota.json', FRACTIONAL);
    const committed = await changed(p, pre, 'import');
    assert.equal(durationOf(committed), 60, 'the imported canonical duration is preserved');
    await setQuotaRules(p, [{store: 'media'}]);
    await attach(p, 'audio', 'song.wav', 'audio/wav', wav(440, 2));
    await p.waitForTimeout(1200); // let the metadata-only fallback settle
    await setQuotaRules(p, []);
    const state = await snapshot(p, 'after quota fallback');
    assert.equal(durationOf(state), 60, 'the metadata-only fallback preserves the canonical duration');
    assert.deepEqual([...state.v2.blobKeys], [], 'no Blob survives the quota fallback');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.equal(durationOf(await read(p)), 60, 'the fallback duration survives the reload');
    await snapshot(p, 'case 14 end');
  },

  // 15. Replacement followed immediately by another edit.
  async 'replacement-then-immediate-edit'(p) {
    await launch(p);
    const pre = await read(p);
    await importDoc(p, 'replace.json', FRACTIONAL);
    const committed = await changed(p, pre, 'replacement');
    assert.equal(durationOf(committed), 60, 'the replacement duration is canonical');
    await aspectSelect(p).selectOption('wide');
    const edited = await changed(p, committed, 'immediate edit');
    assert.equal(durationOf(edited), 60, 'the immediate edit preserves the canonical duration');
    await snapshot(p, 'case 15 end');
  },

  // 16. Lifecycle flush before the debounce.
  async 'lifecycle-flush-before-debounce'(p) {
    await launch(p);
    const pre = await read(p);
    await armHold(p);
    await importDoc(p, 'flush.json', FRACTIONAL);
    await waitHeld(p);
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await releaseHold(p);
    await quiesce(p);
    const state = await read(p);
    assert.equal(durationOf(state), 60, 'the lifecycle flush made the canonical duration durable');
    await p.reload();
    await waitBootstrap(p, 'ready');
    assert.equal(durationOf(await read(p)), 60, 'the flushed duration survives the reload');
    await snapshot(p, 'case 16 end');
  },

  // 17. Foreign writer conflict preserves the winning canonical duration.
  async 'foreign-writer-conflict'(p, origin, context) {
    await launch(p);
    const pre = await read(p);
    const other = await context.newPage();
    other.context.__origin = origin;
    await other.goto(origin);
    await waitBootstrap(other, 'ready');
    await tab(other, 'Project');
    await other.setInputFiles('#lib-project-file', {
      name: 'foreign.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(OFFCLOCK, null, 2)),
    });
    await waitFooter(other, 'Đã nạp foreign.json.');
    const foreign = await changed(other, pre, 'foreign import');
    assert.equal(durationOf(foreign), 60, 'the foreign winning document is canonical');
    // This tab attempts its own import; the foreign write already won, so this tab's CAS is
    // rejected and the durable record stays the foreign one (invariant J).
    await tab(p, 'Project');
    await p.setInputFiles('#lib-project-file', {
      name: 'local.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(FRACTIONAL, null, 2)),
    });
    await p.waitForTimeout(900);
    const durable = await read(p);
    assert.equal(durable.v2.current.writeId, foreign.v2.current.writeId, 'the durable record is the foreign winner');
    assert.equal(durationOf(durable), 60, 'the winning canonical duration is preserved');
    await snapshot(p, 'case 17 end');
    await other.close();
  },

  // 18. V1 file import retains legacy normalization (control: cues inside the bound, so the
  //     V1-side normalization is a no-op and the migrated duration is the declared one).
  async 'v1-file-import-legacy-normalization'(p) {
    await launch(p);
    const v1 = {
      version: 1, width: 720, height: 1280, durationInFrames: 120,
      cues: [
        {text: 'Legacy', start: 0, words: [{text: 'Legacy', start: 0}]},
        {text: 'End', start: 2, words: [{text: 'End', start: 2}]},
      ],
      videoTrack: [], backgroundEffects: [], sections: [], showSections: false,
    };
    const pre = await read(p);
    await tab(p, 'Project');
    await p.setInputFiles('#lib-project-file', {
      name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)),
    });
    await waitFooter(p, 'File V1 đã được chuyển sang định dạng V2.');
    const state = await changed(p, pre, 'v1 import');
    assert.equal(durationOf(state), 120,
      `V1 file import retains its established normalization, got ${durationOf(state)}`);
    await snapshot(p, 'case 18 end');
  },

  // 19. V1 database migration retains legacy normalization (the migration carries the V1
  //     record's normalized duration; the fix does not touch this path).
  async 'v1-db-migration-legacy-normalization'(p, origin) {
    await openSeedPage(p, origin);
    await seedV1(p, {cueText: '[00:00.00]Legacy db\n[00:02.00]End', durationInFrames: 120});
    await p.goto(origin);
    await waitBootstrap(p, 'consent');
    await p.getByRole('button', {name: 'Đồng ý chuyển sang V2', exact: true}).click();
    await waitBootstrap(p, 'ready');
    const state = await read(p);
    const v1Duration = JSON.parse(state.v1.current.json).durationInFrames;
    assert.equal(durationOf(state), v1Duration,
      `V1 database migration carries the normalized V1 duration (${v1Duration}), got ${durationOf(state)}`);
    await snapshot(p, 'case 19 end');
  },

  // 20. Pending legacy recovery and R2-B replacement supersession remain correct.
  async 'legacy-recovery-r2b-supersession'(p, origin) {
    await openSeedPage(p, origin);
    await seedV1(p, {
      cueText: '[00:00.00]Unrelated Legacy',
      media: {audio: {name: 'song.wav', bytesBase64: wav(440).toString('base64'), version: 'legacy:song.wav'}},
    });
    await p.goto(origin);
    await waitBootstrap(p, 'consent');
    await setQuotaRules(p, [{store: 'media'}]);
    await p.getByRole('button', {name: 'Đồng ý chuyển sang V2', exact: true}).click();
    await waitBootstrap(p, 'ready');
    const partial = await read(p);
    assert.equal(partial.v2.migration.status, 'completed-metadata-only', 'precondition: metadata-only migration');
    assert.equal(partial.v2.migration.canRetryMediaCopy, true, 'precondition: retry still eligible');
    await setQuotaRules(p, []);
    // A canonical replacement retires the legacy recovery candidate (R2-B boundary) while
    // preserving the canonical duration.
    await importDoc(p, 'replace.json', OFFCLOCK);
    const state = await changed(p, partial, 'replacement');
    assert.equal(durationOf(state), 60, 'the replacement keeps the canonical duration');
    // The IA-02 replacement boundary retires the legacy recovery candidates of the previous
    // document; with an audio-only legacy seed and no clips that is the unconditional
    // audio+video retirement (the full three-key boundary is exercised by the R2-B suite).
    assert.deepEqual(superseded(state), ['audio', 'video'],
      'the legacy recovery candidates are retired by the replacement');
    await snapshot(p, 'case 20 end');
  },
};

// ---- harness ----------------------------------------------------------------------
const EVIDENCE = process.env.EVIDENCE
  ? (process.env.EVIDENCE.startsWith('/') ? process.env.EVIDENCE : join(process.cwd(), process.env.EVIDENCE))
  : null;
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
if (EVIDENCE) await writeFile(join(EVIDENCE, 'media-hashes.json'),
  JSON.stringify({audio440_2s: sha(wav(440, 2)), audio440_4s: sha(wav(440, 4))}, null, 2));
let browser;
try {
  browser = await launchBrowser();
  const only = process.argv.slice(2);
  for (const name of Object.keys(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    context.__origin = origin;
    const errors = [];
    context.on('page', page => {
      page.context.__origin = origin;
      page.on('pageerror', error => errors.push(error.message));
    });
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
      console.error('FAIL', name, error?.message ?? error);
      process.exitCode = 1;
      if (EVIDENCE) await writeFile(join(EVIDENCE, `${name}.json`), JSON.stringify({
        name, status: 'fail', ms: Date.now() - started, pageErrors: errors,
        message: String(error?.message ?? error),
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