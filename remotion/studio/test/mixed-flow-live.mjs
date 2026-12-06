// Native export and preview pixels for cinematic overrides inside a Classic project.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {openBrowser, renderStill, selectComposition} from '@remotion/renderer';
import {PRESETS} from '../effects.mjs';

const output = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(tmpdir(), 'remain-mixed-flow-'));
await mkdir(output, {recursive: true});
process.env.P1_EVIDENCE_DIR = output;
const {startSceneBrowser} = await import('./p1-browser.mjs');
const scratch = await mkdtemp(join(tmpdir(), 'remain-mixed-flow-bundle-'));
const frames = [70, 75];
const sizes = [[1280, 720], [720, 1280]];
const presets = ['hk97', 'indie-rnb'];
const motion = {flow: true, enter: true};
const blueClassic = {...PRESETS.classic, color: '#457aff', accent: '#457aff'};
const lyric = (text, start, effect) => ({text, start, words: [{text, start}], effect});
const project = (preset, width, height, flow) => ({
  width, height, durationInFrames: 120,
  effect: {...PRESETS.classic, motion: {...motion, flow}},
  cues: [lyric('Earlier', 0, blueClassic), lyric('Cinema', 2, PRESETS[preset]), lyric('Later', 3, blueClassic)],
});

function ink(png, width, height) {
  const rgb = execFileSync('ffmpeg', [
    '-v', 'error', '-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1',
  ], {input: png, maxBuffer: width * height * 3 + 65536});
  assert.equal(rgb.length, width * height * 3);
  let left = width, top = height, right = 0, bottom = 0, count = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    // Both cinematic presets are warm. The adjacent blue lyrics and dark background
    // stay outside this mask even during overlapping entry and exit animations.
    if (r <= 145 || g <= 115 || r <= b) continue;
    const x = (i / 3) % width, y = Math.floor(i / 3 / width);
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    count++;
  }
  assert.ok(count > 15, 'measure painted lyric ink');
  return {left, top, right, bottom};
}

const samples = [];
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };
const distance = (a, b, factor = 1) => Math.max(...Object.keys(a).map(key => Math.abs(a[key] - factor * b[key])));
let app, browser;
try {
  app = await startSceneBrowser();
  const serveUrl = await bundle({
    entryPoint: fileURLToPath(new URL('../render-entry.tsx', import.meta.url)), outDir: join(scratch, 'bundle'),
  });
  browser = await openBrowser('chrome', {browserExecutable: app.browserExecutable});
  for (const preset of presets) {
    for (const [width, height] of sizes) {
      for (const flow of [false, true]) {
        const fixture = project(preset, width, height, flow);
        const inputProps = {project: fixture, audioSrc: null, videoSrc: null};
        const composition = await selectComposition({serveUrl, id: 'StudioClip', inputProps, puppeteerInstance: browser});
        for (const frame of frames) {
          const name = `${preset}-${width}-${flow ? 'flow' : 'flat'}-${frame}`;
          const still = join(scratch, `${name}.png`);
          await renderStill({serveUrl, composition, inputProps, frame, output: still, imageFormat: 'png', puppeteerInstance: browser});
          const native = ink(await readFile(still), width, height);
          const previews = [];
          for (const picking of [false, true]) {
            await app.show(fixture, frame, picking);
            const line = app.page.locator(`[data-lyric-preset="${preset}"]`);
            const insideFlow = await line.evaluate(el => Boolean(el.closest('[data-shared-flow]')));
            check(!insideFlow, `${name} picking=${picking} uses the static canvas grid`);
            const shot = await app.page.locator('#p1-canvas').screenshot();
            previews.push(ink(shot, width / 2, height / 2));
            if (picking) {
              await line.locator('[data-word-active]').click();
              await app.page.getByRole('button', {name: 'Chọn lời: Cinema'}).press('Enter');
              check(JSON.stringify(await app.page.evaluate(() => window.picks)) === '[1,1]', `${name} picks the original cue by pointer and keyboard`);
            }
          }
          check(distance(previews[0], previews[1]) === 0, `${name} picking keeps the ink in place`);
          check(previews.every(preview => distance(native, preview, 2) <= 4), `${name} preview agrees with export within 4 native pixels`);
          samples.push({preset, width, height, flow, frame, native, previews});
        }
      }

      const related = samples.filter(sample => sample.preset === preset && sample.width === width);
      const flat = related.find(sample => !sample.flow && sample.frame === frames[0]);
      for (const sample of related) {
        check(distance(sample.native, flat.native) <= 1, `${preset} ${width} frame ${sample.frame} flow=${sample.flow} keeps static native placement`);
      }

      const fixture = project(preset, width, height, true);
      for (const timed of [false, true]) {
        const adjacent = timed ? {...fixture, cues: fixture.cues.map((cue, index) => ({
          ...cue, timing: {startFrame: [0, 60, 90][index], endFrame: [60, 90, 120][index], offsetFrames: 0},
        }))} : fixture;
        await app.show(adjacent, 70, true);
        assert.equal(await app.page.locator('[data-flow-past]').getByText('Earlier').count(), 1, 'legacy history continues as a cinematic line enters');
        await app.show(adjacent, 95, true);
        check(await app.page.locator('[data-flow-past]').getByText('Cinema').count() === 0, 'cinematic text never returns in history');
        assert.equal(await app.page.locator('[data-shared-flow] [data-lyric-preset="classic"]').count(), 1, 'the next legacy line still uses Flow');
      }

      const corners = [{x: .16, y: .18}, {x: .84, y: .29}, {x: .88, y: .49}, {x: .12, y: .42}];
      fixture.cues[1].perspective = {corners, aspect: width > height ? 'wide' : 'tall'};
      await app.show(fixture, 75, true);
      const cinematic = app.page.locator(`[data-lyric-preset="${preset}"]`);
      const placement = await cinematic.evaluate(el => ({
        inFlow: Boolean(el.closest('[data-shared-flow]')),
        hasPerspective: getComputedStyle(el.parentElement.parentElement).transform.startsWith('matrix3d('),
      }));
      check(!placement.inFlow && placement.hasPerspective, 'cinematic perspective is static and stays outside Flow');
      await cinematic.locator('[data-word-active]').click();
      assert.deepEqual(await app.page.evaluate(() => window.picks), [1], 'perspective-transformed text remains pickable');

      const savedMotion = fixture.effect.motion;
      await app.show({...fixture, effect: {...PRESETS[preset], motion: savedMotion}}, 95);
      assert.equal(await app.page.locator('[data-shared-flow]').count(), 0);
      await app.show(fixture, 95);
      assert.equal(await app.page.locator('[data-shared-flow] [data-lyric-preset="classic"]').count(), 1);
      assert.deepEqual(savedMotion, motion, 'switching presets preserves saved motion');
    }
  }
} finally {
  try {await browser?.close({silent: true});}
  finally {
    try {await app?.close();}
    finally {
      await writeFile(join(output, 'mixed-flow.json'), JSON.stringify({samples, failures}, null, 2));
      await rm(scratch, {recursive: true, force: true});
    }
  }
}
for (const sample of samples) console.log(JSON.stringify(sample));
assert.deepEqual(failures, []);
console.log(`PASS ${samples.length} native stills, ${samples.length * 2} preview samples, and adjacent cue, perspective, picking and preset-switch checks.`);
