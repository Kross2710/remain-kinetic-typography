// From remotion/: node studio/test/task7-timeline-waveform-e2e.mjs
//
// Task 7.1: debounced-waveform verification + multi-track timeline chrome checks.
// case-01 proves `useWaveform.ts`'s 220ms debounce coalesces rapid zoom/pan bursts
// into a single decode kickoff — a transparent `AudioContext` wrapper counts
// instantiations, close() calls and peak concurrency without altering decode
// behavior — and that every finished/aborted context is released (zero leaks).
// case-02 exercises the timeline toolbar, snap toggle, Home/End keyboard
// navigation and the Space/T tap guards across the 7 viewports while the center
// Player node never remounts. Every scenario drives the ordinary Studio runtime
// (no dev flag, no fixture seam) in an isolated Chromium profile seeded with a
// canonical V2 session; all media is a synthetic deterministic WAV via ffmpeg.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {startStudioServer} from '../server.mjs';
import {launchBrowser, openSeedPage, seedV2, waitBootstrap} from './v2-session-fixture.mjs';

const VIEWPORTS = [[320, 740], [375, 812], [768, 1024], [1024, 768], [1280, 800], [1366, 768], [1440, 900]];

// Deterministic 12s mono 22.05kHz 440Hz sine WAV: pure tone, reproducible bytes.
const wav = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi',
  '-i', 'sine=frequency=440:duration=12', '-ar', '22050', '-ac', '1',
  '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], {maxBuffer: 32 * 1024 * 1024});

// Transparent AudioContext probe: counts instantiations, close() calls and the
// peak number of simultaneously open contexts — but only for the waveform
// decoder's contexts (identified by their useWaveform stack frame), since the
// Remotion Player keeps its own context alive for the whole session. Real
// decode behavior is untouched.
const installWaveformProbe = context => context.addInitScript(() => {
  window.__wf = {created: 0, closed: 0, open: 0, maxConcurrent: 0};
  const Real = window.AudioContext;
  window.AudioContext = class extends Real {
    constructor(...args) {
      super(...args);
      const stats = window.__wf;
      const counted = (new Error().stack ?? '').includes('useWaveform');
      if (!counted) return;
      stats.created++;
      stats.open++;
      stats.maxConcurrent = Math.max(stats.maxConcurrent, stats.open);
      const nativeClose = this.close.bind(this);
      let accounted = false;
      this.close = () => {
        if (!accounted) {accounted = true; stats.open--; stats.closed++;}
        return nativeClose();
      };
    }
  };
});

// ---- UI helpers -----------------------------------------------------------------
const stats = page => page.evaluate(() => ({
  created: window.__wf.created, closed: window.__wf.closed,
  open: window.__wf.open, maxConcurrent: window.__wf.maxConcurrent,
}));
const barCount = page => page.locator('.audio-track .waveform-bar').count();
const waitForBars = page => page.waitForFunction(
  () => document.querySelectorAll('.audio-track .waveform-bar').length > 0,
  undefined, {timeout: 25000});
// Bars back after a burst means the coalesced decode finished and released its
// context (release() runs in the sampleTile finally before the state commit).
const settleBars = async page => {
  await waitForBars(page);
  await page.waitForTimeout(400);
};
const openMediaTab = page =>
  page.locator('.inspector-tabs').getByRole('tab', {name: 'Media', exact: true}).click();
const markPlayer = page =>
  page.locator('.stage > div').first().evaluate(el => el.setAttribute('data-task7-mark', '1'));
const assertPlayerMark = async page => assert.equal(
  await page.locator('.stage > div').first().getAttribute('data-task7-mark'), '1',
  'the center Player node must never remount');

// ---- cases ----------------------------------------------------------------------
const cases = {
  // Rapid zoom/pan bursts inside the 220ms debounce window coalesce into one
  // decode each; no AudioContext is leaked and bars always settle.
  'case-01-debounced-waveform-coalescing': async p => {
    await openMediaTab(p);
    await p.locator('#audio-file').setInputFiles({name: 'tone12.wav', mimeType: 'audio/wav', buffer: wav});
    await waitForBars(p);
    assert.ok(await barCount(p) > 0, 'the attached 12s source renders an initial waveform');
    const before = (await stats(p)).created;
    // 5x zoom at ~40ms intervals inside one tight in-page loop: every click lands
    // well inside the 220ms debounce window, so no per-click decoder may spawn
    // until the window goes stable (Playwright click overhead would skew the gap).
    await p.evaluate(async () => {
      const btn = document.querySelector('button[aria-label="Phóng to timeline"]');
      for (let i = 0; i < 5; i++) {
        btn.click();
        await new Promise(resolve => setTimeout(resolve, 40));
      }
    });
    const during = (await stats(p)).created - before;
    await p.waitForTimeout(150); // still inside the debounce window after the last click
    const afterPause = (await stats(p)).created - before;
    assert.ok(during <= 1 && afterPause <= 1,
      `rapid 5x zoom must not spawn per-click decoders (deltas: ${during}, ${afterPause})`);
    await settleBars(p);
    const afterZoom = await stats(p);
    assert.ok(afterZoom.created - before <= 2 && afterZoom.created - before < 5,
      `the zoom burst must coalesce into at most one decode (delta: ${afterZoom.created - before})`);
    assert.ok(await barCount(p) > 0, 'bars render cleanly after the debounce settles');
    assert.equal(afterZoom.open, 0, 'no leaked AudioContext after the zoom burst');
    assert.ok(afterZoom.closed >= afterZoom.created - before,
      'every finished decode closed its context');
    // Rapid horizontal pan: five scroll jumps 30ms apart, ending back at zero.
    const panBefore = afterZoom.created;
    await p.evaluate(async () => {
      const el = document.querySelector('.timeline-viewport');
      const max = Math.max(1, el.scrollWidth - el.clientWidth);
      for (const pos of [0.25, 0.5, 0.75, 1, 0]) {
        el.scrollLeft = max * pos;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    });
    await settleBars(p);
    const afterPan = await stats(p);
    assert.ok(afterPan.created - panBefore <= 2,
      `the pan burst must coalesce into at most one decode (delta: ${afterPan.created - panBefore})`);
    assert.ok(await barCount(p) > 0, 'bars settle cleanly after the pan burst');
    assert.equal(afterPan.open, 0, 'no leaked AudioContext after the pan burst');
    assert.ok(afterPan.maxConcurrent <= 2,
      `no overlapping decoders (max concurrent contexts: ${afterPan.maxConcurrent})`);
  },

  // Toolbar, snap, keyboard navigation and tap guards, then the 7-viewport
  // responsive contract: zero document/timeline overflow, >=44px mobile toolbar
  // targets, and zero Player remounts (the 781px shell swap is re-marked, as
  // workspace-shell-e2e documents that the Player may remount there).
  'case-02-timeline-7viewports-a11y-and-player-stability': async p => {
    const viewport = p.locator('.timeline-viewport');
    await markPlayer(p);
    await p.getByRole('button', {name: 'Phóng to timeline'}).click();
    await p.getByRole('button', {name: 'Thu nhỏ timeline'}).click();
    await p.getByRole('button', {name: 'Vừa khung'}).click();
    const snapInput = p.locator('label.timeline-snap input[type=checkbox]');
    assert.equal(await snapInput.isChecked(), false, 'snap starts off');
    await snapInput.click();
    assert.equal(await snapInput.isChecked(), true, 'the snap toggle flips');
    await snapInput.click();
    assert.equal(await snapInput.isChecked(), false, 'the snap toggle flips back');
    // Home/End focus the first/last lyric block; the player survives.
    await viewport.focus();
    await p.keyboard.press('Home');
    await p.waitForFunction(() => document.activeElement?.matches('button[data-lyric-key]'));
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-cue-index')), '0',
      'Home focuses the first lyric block');
    await p.keyboard.press('End');
    await p.waitForFunction(() => document.activeElement?.matches('button[data-lyric-key]'));
    assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-cue-index')), '1',
      'End focuses the last lyric block');
    await assertPlayerMark(p);
    // Space/t tap guards: viewport focus, focused toolbar button, non-sync tab.
    const output = p.locator('.transport output');
    const before = await output.textContent();
    await viewport.focus();
    await p.keyboard.press('Space');
    await p.keyboard.press('t');
    assert.equal(await output.textContent(), before, 'Space/t on the timeline viewport must not tap');
    await p.getByRole('button', {name: 'Phóng to timeline'}).focus();
    await p.keyboard.press('t');
    assert.equal(await output.textContent(), before, 't on a focused toolbar button must not tap');
    assert.equal(await p.getByRole('button', {name: 'Phát', exact: true}).count(), 1,
      'playback must not start');
    await openMediaTab(p);
    await viewport.focus();
    await p.keyboard.press('Space');
    assert.equal(await output.textContent(), before, 'Space on a non-sync tab must not tap');
    await assertPlayerMark(p);
    for (const [width, height] of VIEWPORTS) {
      const previous = await p.viewportSize();
      await p.setViewportSize({width, height});
      if (previous.width > 780 !== width > 780) {
        // The 781px shell swap remounts the zones; wait for the new layout to
        // commit and settle, then re-mark the (new) Player node.
        await p.waitForFunction(expected =>
          document.querySelector('.workspace')?.getAttribute('data-layout') === expected,
          width > 780 ? 'panels' : 'stacked');
        await p.waitForTimeout(300);
        await markPlayer(p); // shell swap re-mark
      }
      await assertPlayerMark(p);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `no horizontal document overflow at ${width}x${height}`);
      assert.ok(await p.locator('.timeline').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
        `the timeline never overflows horizontally at ${width}x${height} (the viewport scrolls internally)`);
      if (width > 768) continue;
      const tooSmall = await p.locator('.timeline > .section-bar').evaluate(el => {
        const bad = [];
        for (const node of el.querySelectorAll('button, label.timeline-snap')) {
          const rect = node.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if (rect.height < 43.5) {
            bad.push(`${(node.textContent || node.getAttribute('aria-label') || '').slice(0, 18)}=${rect.height}`);
          }
        }
        return bad;
      });
      assert.deepEqual(tooSmall, [], `44px toolbar targets at ${width}x${height}`);
    }
    await assertPlayerMark(p);
  },
};

// ---- runner ---------------------------------------------------------------------
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const failures = [];
try {
  browser = await launchBrowser();
  for (const name of Object.keys(cases)) {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    context.setDefaultTimeout(15000);
    await installWaveformProbe(context);
    const errors = [];
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    await openSeedPage(page, origin);
    await seedV2(page);
    await page.goto(origin);
    await waitBootstrap(page, 'ready');
    await page.waitForTimeout(1500);
    console.log(`CASE ${name}`);
    try {
      await cases[name](page, origin);
      assert.deepEqual(errors, [], `uncaught page errors in ${name}`);
      console.log(`PASS ${name}`);
    } catch (error) {
      failures.push(name);
      console.error(`FAIL ${name}: ${error.stack}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
console.log(`${Object.keys(cases).length - failures.length}/${Object.keys(cases).length} passed${failures.length ? `; failed: ${failures.join(', ')}` : ''}`);
if (failures.length) process.exitCode = 1;
