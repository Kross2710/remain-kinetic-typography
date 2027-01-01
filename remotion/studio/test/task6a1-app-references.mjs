// Task 6A.1 Step 0: capture pre-activation APP preview references for all five
// native templates plus Web Match, using fixed synthetic V1 projects, fixed
// frames and fixed viewport sizes. These are the unmodified-baseline pixels the
// V2 editor integration must be compared against — genuine pre-change
// references, captured BEFORE any Task 6A.1 code edit.
//
// Run from remotion/: node studio/test/task6a1-app-references.mjs [out-dir]
//
// Each case loads its project through the real app (#project-file), picks the
// timeline frame, waits for fonts + a stable pair of stage captures, then saves:
//   - the full App viewport (workspace context), and
//   - the .stage>div composition element (the Player's aspect-ratio box).
// The manifest records git HEAD, project JSON, frame, viewport, and sha256.
//
// Task 6A.1 verification mode: `--compare <ref-manifest-dir>` skips capture and
// instead compares a fresh capture (in --out) against the stored reference
// stage PNGs. Native templates compare pixel-exact; web-match allows a small
// per-channel tolerance (iframe dithering, matching preview-isolation-e2e).
//   node studio/test/task6a1-app-references.mjs --compare <ref-dir> [out-dir]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureBrowser } from '@remotion/renderer';
import { chromium } from 'playwright-core';
import { PRESETS } from '../effects.mjs';
import { DEMO_SECONDS, FPS, validateProject } from '../project.mjs';
import { validateProjectV2 } from '../project-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';
import { startStudioServer } from '../server.mjs';
import { BOOTSTRAP_READY } from '../v2-bootstrap.mjs';
import { openSeedPage, seedV2Project, waitBootstrap } from './v2-session-fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const compareMode = args[0] === '--compare';
const refDir = compareMode ? resolve(args[1]) : null;
const out = resolve((compareMode ? args[2] : args[0]) ?? join(here, '../.studio-isolation/task6a1-baseline/app'));
assert.ok(!compareMode || (out!==refDir && !out.startsWith(refDir+'/')), 'comparison must not overwrite the reference directory');
const refManifest=compareMode?JSON.parse(await readFile(join(refDir,'manifest.json'),'utf8')):null;
if(refManifest){
  assert.equal(refManifest.gitHead,'b74845a6818ede2d348db013736de0a234aea19c');
  assert.equal(refManifest.count,12);
  assert.equal(refManifest.entries.length,12);
}
await mkdir(out, { recursive: true });

const rawPixels = file => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
const maxDelta = (a, b) => { let max = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > max) max = d; } return max; };

const makeWords = (text, start, step = 0.25, emphasisIndex = 1) =>
  text.trim().split(/\s+/).map((token, idx) => ({
    text: token,
    start: Math.round((start + idx * step) * 1000) / 1000,
    ...(idx === emphasisIndex ? { emphasis: true } : {}),
  }));
const makeCue = (text, start, { step = 0.25, emphasisIndex = 1, ...rest } = {}) => ({
  text, start, words: makeWords(text, start, step, emphasisIndex), ...rest,
});

const classicCues = [
  makeCue('First quiet line remains', 0),
  makeCue('Second golden beat rises', 1.6),
];
const auroraCues = [
  makeCue('Soft morning light arrives', 0),
  makeCue('Tracing shadows as we stay', 1.6),
];
const whisperCues = [
  makeCue('Hold my breath tonight', 0, { hook: true, step: 0.2 }),
  makeCue('Echoes fade across the room', 1.5, { step: 0.22 }),
  makeCue('Still your voice remains inside', 3.0, { step: 0.24 }),
];
const indieCues = [
  makeCue('Một đêm mưa rơi, nỗi nhớ ở lại', 0, { step: 0.22 }),
  makeCue('Trong ánh đèn mờ khuya', 2.2, { step: 0.25 }),
];
const hk97Cues = [
  makeCue('Ánh đèn khuya lặng lẽ trôi qua phố', 0, { step: 0.22 }),
  makeCue('Đêm nay còn ai đợi chờ', 2.0, { step: 0.24 }),
];

// File shape: the app's #project-file loader requires version 1 (parseProjectFile);
// validateProject output is embedded as the validated project body.
const makeProject = ({ width = 720, height = 1280, durationInFrames = 180, effect, cues }) => ({
  version: 1,
  ...validateProject({ width, height, durationInFrames, effect, cues }),
});

// id, template, aspect, frame — portrait 720x1280 and landscape 1280x720 for
// every template so the V2 path's preview geometry has a per-template ref.
const CASES = [
  { id: 'app-classic-portrait', preset: PRESETS.classic, viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-classic-landscape', preset: PRESETS.classic, landscape: true, viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-aurora-portrait', preset: PRESETS.aurora, viewport: { width: 1440, height: 900 }, frame: 24 },
  { id: 'app-aurora-landscape', preset: PRESETS.aurora, landscape: true, viewport: { width: 1440, height: 900 }, frame: 24 },
  { id: 'app-whisper-portrait', preset: PRESETS.whisper, viewport: { width: 1440, height: 900 }, frame: 25 },
  { id: 'app-whisper-landscape', preset: PRESETS.whisper, landscape: true, viewport: { width: 1440, height: 900 }, frame: 25 },
  { id: 'app-indie-rnb-portrait', preset: PRESETS['indie-rnb'], viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-indie-rnb-landscape', preset: PRESETS['indie-rnb'], landscape: true, viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-hk97-portrait', preset: PRESETS.hk97, viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-hk97-landscape', preset: PRESETS.hk97, landscape: true, viewport: { width: 1440, height: 900 }, frame: 20 },
  { id: 'app-web-match-portrait', preset: PRESETS['web-match'], viewport: { width: 1440, height: 900 }, frame: 30 },
  { id: 'app-web-match-landscape', preset: PRESETS['web-match'], landscape: true, viewport: { width: 1440, height: 900 }, frame: 30 },
];

const projectFor = item => makeProject({
  ...(item.landscape ? { width: 1280, height: 720 } : {}),
  effect: item.preset,
  cues: item.id.includes('whisper') ? whisperCues
    : item.id.includes('aurora') ? auroraCues
    : item.id.includes('indie') ? indieCues
    : item.id.includes('hk97') ? hk97Cues
    : classicCues,
});

const server = process.env.STUDIO_TEST_URL ? null : await startStudioServer({ port: 0, bindHost: '127.0.0.1', dev: true });
const base = process.env.STUDIO_TEST_URL ?? `http://127.0.0.1:${server.address().port}`;
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname),'only isolated loopback testing is supported');
let browser;
try {
  const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(here, '../..'), encoding: 'utf8' }).trim();
  const { path: browserPath } = await ensureBrowser();
  browser = await chromium.launch({ executablePath: browserPath, args: ['--no-sandbox'] });
  const entries = [];
  const comparisons = [];
  for (const item of CASES) {
    const project = projectFor(item);
    const entry=refManifest?.entries.find(ref=>ref.id===item.id);
    if(refManifest){
      assert.ok(entry,item.id);
      assert.deepEqual(entry.project,project);
      assert.deepEqual(entry.viewport,item.viewport);
      assert.equal(entry.frame,item.frame);
    }
    // Fresh context per case: each case gets an empty, non-persistent session.
    const context = await browser.newContext({ viewport: item.viewport });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') console.log(`[${item.id}] console:`, message.text()); });
    if(entry){
      // Task 6A.2: the preview reference is reached through a real V2 session restore,
      // seeded on an inert same-origin page with the accepted storage algorithm — the
      // former `?task6a1=1` / `__task6a1Seed` seam no longer exists in the runtime.
      const seed=validateProjectV2({version:2,width:project.width,height:project.height,
        durationInFrames:DEMO_SECONDS*FPS,cues:project.cues,style:cloneTemplateStyle(entry.templateId)});
      await openSeedPage(page,base);
      await seedV2Project(page,seed);
    }
    await page.goto(base);
    await page.locator('.library').waitFor();
    if(entry){
      // Task 6A.3-A: the canonical V2 file-import control is live, but this case must reach the
      // preview through the seeded session restore — never through a file import.
      assert.equal(await page.locator('#project-file').count(),1,'canonical V2 project-file control is live');
      await waitBootstrap(page, BOOTSTRAP_READY);
      const footerText=await page.evaluate(()=>document.querySelector('footer')?.textContent??'');
      assert.equal(footerText.includes('Đã nạp'),false,'the preview reference must come from the seeded restore, not a file import');
    }else {
    // Wait for session bootstrap to settle (the first autosave is gated on it).
    await page.waitForFunction(() => {
      const footer = document.querySelector('footer [role=alert], footer [role=status]');
      const text = footer?.textContent ?? '';
      return !text.includes('đọc được project') && !text.includes('Đang chuẩn bị render');
    });
    // Load the fixed synthetic project through the real app import path.
    await page.locator('.inspector-tabs').getByRole('tab', { name: 'Project', exact: true }).click();
    await page.locator('#project-file').setInputFiles({
      name: `${item.id}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    });
    const notice = page.getByText(`Đã nạp ${item.id}.json`, { exact: false }).first();
    try {
      await notice.waitFor({ timeout: 10000 });
    } catch {
      const footer = await page.locator('footer').textContent();
      throw new Error(`${item.id}: load notice missing; footer="${footer?.slice(0, 300)}" errors=${JSON.stringify(errors)}`);
    }
    }
    // Fixed frame through the timeline slider (real app seek path).
    const slider = page.getByRole('slider', { name: 'Vị trí timeline' });
    await slider.fill(String(item.frame));
    await page.waitForFunction(time=>document.querySelector('.transport output')?.textContent?.startsWith(`${time}s`),(item.frame/FPS).toFixed(2));
    if(entry){
      if(entry.strategy==='web-match')await page.frameLocator('iframe[data-web-match]').locator(`html[data-web-match-frame="${item.frame}"]`).waitFor();
      else await page.locator('[data-composable-line]').first().waitFor();
    }
    // The Player renders Remotion's React surface inside .stage>div; its content
    // may still be painting on the first stable capture. Give it a bounded wait.
    await page.waitForFunction(() => {
      const node = document.querySelector('.stage>div');
      return !!node && node.isConnected && !!node.querySelector('canvas, iframe, img, [data-lyric-preset], [data-composable-line], [data-web-match], span, div > div');
    }, null, { timeout: 15000 });
    // Stability: two consecutive identical full-page captures after fonts settle.
    await page.evaluate(() => document.fonts.ready);
    const stableShot = async () => {
      for (let attempt = 0; attempt < 40; attempt++) {
        const first = await page.screenshot();
        await delay(120);
        const second = await page.screenshot();
        if (first.equals(second)) return second;
      }
      throw new Error(`${item.id}: stage never stabilized`);
    };
    const fullPng = await stableShot();
    await writeFile(join(out, `${item.id}-full.png`), fullPng);
    const stagePng = await page.locator('.stage>div').screenshot();
    await writeFile(join(out, `${item.id}-stage.png`), stagePng);
    if (item.preset.preset === 'web-match') {
      assert.equal(await page.locator('iframe[data-web-match]').count(), 1, `${item.id}: web-match iframe missing`);
    }
    assert.deepEqual(errors, [], `${item.id}: page errors`);
    const sha256 = createHash('sha256').update(stagePng).digest('hex');
    if (compareMode) {
      // Compare against the stored pre-activation reference (identical dims).
      const refPath = join(refDir, `${item.id}-stage.png`);
      const refPng = await readFile(refPath);
      assert.equal(createHash('sha256').update(refPng).digest('hex'),entry.stageSha256,`${item.id}: original reference integrity`);
      const tolerance = item.preset.preset === 'web-match' ? 4 : 0;
      const refPixels = rawPixels(refPath);
      const pixels = rawPixels(join(out, `${item.id}-stage.png`));
      assert.equal(pixels.length, refPixels.length, `${item.id}: stage pixel count differs from reference`);
      const delta = maxDelta(pixels, refPixels);
      const result = { id: item.id, referenceSha256: createHash('sha256').update(refPng).digest('hex'), capturedSha256: sha256, tolerance, maxChannelDelta: delta, pass: delta <= tolerance };
      comparisons.push(result);
      console.log(`compared ${item.id}: maxChannelDelta=${delta} (tolerance ${tolerance}) ${result.pass ? 'PASS' : 'FAIL'}`);
      await context.close();
      continue;
    }
    entries.push({
      id: item.id,
      templateId: item.preset.preset === 'web-match' ? 'web-match' : item.preset.preset,
      strategy: item.preset.preset === 'web-match' ? 'web-match' : 'native',
      width: project.width,
      height: project.height,
      frame: item.frame,
      viewport: item.viewport,
      stageBytes: stagePng.length,
      stageSha256: sha256,
      fullPng: `${item.id}-full.png`,
      stagePng: `${item.id}-stage.png`,
      project,
    });
    console.log(`captured ${item.id} (stage sha ${sha256.slice(0, 12)})`);
    await context.close();
  }
  if (compareMode) {
    const failures = comparisons.filter(result => !result.pass);
    const report = {
      comparedAt: new Date().toISOString(),
      gitHead,
      referenceDir: refDir,
      outputDir: out,
      count: comparisons.length,
      passCount: comparisons.length - failures.length,
      failures: failures.map(result => result.id),
      comparisons,
    };
    await writeFile(join(out, 'comparison-report.json'), JSON.stringify(report, null, 2) + '\n');
    if (failures.length) {
      throw new Error(`${failures.length}/${comparisons.length} App references differ from ${refDir}: ${failures.map(result => `${result.id} (delta ${result.maxChannelDelta} > ${result.tolerance})`).join(', ')}`);
    }
    console.log(`Compared ${comparisons.length} App references against ${refDir} — all within tolerance`);
  } else {
    const manifest = {
      capturedAt: new Date().toISOString(),
      gitHead,
      purpose: 'Task 6A.1 Step 0 pre-activation App preview references (unmodified baseline)',
      count: entries.length,
      entries,
    };
    await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Captured ${entries.length} App references into ${out}`);
  }
} finally {
  try { await browser?.close({ silent: true }); } catch { /* already closed */ }
  await server?.close();
}