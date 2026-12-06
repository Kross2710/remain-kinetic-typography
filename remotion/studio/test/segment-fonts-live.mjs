// Exercise real Remotion segment rendering with a corrupt font in a disposable bundle.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {ensureBrowser, openBrowser, renderMedia, selectComposition} from '@remotion/renderer';
import {PRESETS} from '../effects.mjs';
import {validateProject} from '../project.mjs';

const output = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(tmpdir(), 'remain-segment-font-evidence-'));
await mkdir(output, {recursive: true});
const scratch = await mkdtemp(join(tmpdir(), 'remain-segment-font-bundle-'));
const cue = (text, start, effect) => ({text, start, words: [{text, start}], effect});
const classic = cue('Classic', 0, PRESETS.classic);
const hk97 = cue('HK97', 2, PRESETS.hk97);
const earlier = cue('Earlier', 0, PRESETS.hk97);
const later = cue('Later', 2, PRESETS.classic);
const history = cue('History', 0, {...PRESETS.classic, font: 'times'});
const overlap = [
  {...earlier, timing: {startFrame: 20, endFrame: 80, offsetFrames: 20}},
  {...cue('Classic', 1.5, PRESETS.classic), timing: {startFrame: 30, endFrame: 60, offsetFrames: -15}},
];
const attached = {
  videoTrack: [{id: 'clip', mediaId: 'media', name: 'Fixture', sourceFrames: 120, inFrame: 30, outFrame: 120, muted: true}],
  cues: [classic, {...hk97, attachment: {end: 2.5, segments: [{clipId: 'clip', offsetFrames: 0}]}}],
};
const flow = {...PRESETS.classic, motion: {flow: true}};
const aurora = cue('Aurora', 2, PRESETS.aurora);
const cases = [
  {name: 'Classic control', range: [14, 16], cues: [classic]},
  {name: 'future cinematic cue', range: [14, 16], cues: [classic, hk97]},
  {name: 'completed cinematic cue', range: [62, 64], cues: [earlier, later]},
  {name: 'before inclusive cue start', range: [58, 60], cues: [classic, hk97]},
  {name: 'active cinematic cue', range: [60, 62], cues: [classic, hk97], required: true},
  {name: 'attached cue before projected start', range: [28, 30], ...attached},
  {name: 'attached cue over song lyric', range: [30, 32], ...attached, required: true},
  {name: 'attached cue at exclusive end', range: [45, 47], ...attached},
  {name: 'overlap hides overridden cue', range: [35, 37], cues: overlap},
  {name: 'overlap ends and exposes cue', range: [60, 62], cues: overlap, required: true},
  {name: 'historical font with Flow disabled', range: [65, 67], cues: [history, later]},
  {name: 'historical font with Flow enabled', range: [65, 67], cues: [history, later], effect: flow, required: true},
  {name: 'cinematic cue omitted from Flow history', range: [65, 67], cues: [earlier, later], effect: flow},
  {name: 'historical font in Whisper stack', range: [65, 67], cues: [history, cue('Whisper', 2)], effect: PRESETS.whisper, required: true},
  {name: 'historical font in Aurora trail', range: [65, 67], cues: [history, aurora], required: true},
  {name: 'historical font after Aurora trail expires', range: [90, 92], cues: [history, aurora]},
];

const results = [];
let browser;
try {
  const serveUrl = await bundle({
    entryPoint: fileURLToPath(new URL('../render-entry.tsx', import.meta.url)), outDir: join(scratch, 'bundle'),
  });
  const entries = await readdir(serveUrl, {recursive: true});
  const hk97Assets = [];
  for (const entry of entries.filter(name => name.endsWith('.ttf'))) {
    const file = join(serveUrl, entry);
    if ((await readFile(file)).length === 375760) hk97Assets.push(file);
  }
  assert.equal(hk97Assets.length, 1, 'corrupt exactly the bundled HK97 face');
  await writeFile(hk97Assets[0], 'deliberately corrupt HK97 fixture');

  browser = await openBrowser('chrome', {browserExecutable: (await ensureBrowser()).path});
  for (const {name, range: [startFrame, endFrame], cues, required = false, effect = PRESETS.classic, videoTrack} of cases) {
    const project = validateProject({
      width: 1280, height: 720, durationInFrames: 120, cues, effect, videoTrack, renderRange: {startFrame, endFrame},
    });
    const inputProps = {project, audioSrc: null, videoSrc: null};
    let error;
    try {
      const composition = await selectComposition({serveUrl, id: 'StudioClip', inputProps, puppeteerInstance: browser});
      await renderMedia({
        serveUrl, composition, inputProps, codec: 'h264', concurrency: 1,
        frameRange: [startFrame, endFrame - 1], outputLocation: join(scratch, 'export.mp4'),
        logLevel: 'error', puppeteerInstance: browser,
      });
    } catch (failure) {
      error = failure.message;
    }
    const pass = required ? /Could not load bundled font "HK97 Serif"/.test(error ?? '') : error === undefined;
    results.push({name, startFrame, endFrame, required, error, pass});
    console.log(`${pass ? 'PASS' : 'FAIL'} ${name} [${startFrame}, ${endFrame}): ${error ?? 'rendered'}`);
  }
} finally {
  try {await browser?.close({silent: true});}
  finally {
    await writeFile(join(output, 'segment-fonts.json'), JSON.stringify(results, null, 2));
    await rm(scratch, {recursive: true, force: true});
  }
}
assert.equal(results.length, cases.length);
assert.deepEqual(results.filter(result => !result.pass), []);
console.log(`PASS ${results.length}/${cases.length} segment font cases.`);
