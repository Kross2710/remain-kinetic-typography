// Phase 2A Task 1: Capture baseline V1 reference frames BEFORE modifying Scene.tsx.
// Run from remotion/: node studio/test/phase2a-capture-baseline.mjs [out-dir]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { PRESETS } from '../effects.mjs';
import { validateProject } from '../project.mjs';

const outDir =
  process.argv[2] ??
  join(tmpdir(), 'remain-phase2a-baseline');
await mkdir(outDir, { recursive: true });

function makeWords(text, start, step = 0.28, emphasisIndex = 1) {
  const tokens = text.trim().split(/\s+/);
  return tokens.map((token, idx) => ({
    text: token,
    start: Math.round((start + idx * step) * 1000) / 1000,
    ...(idx === emphasisIndex ? { emphasis: true } : {}),
  }));
}

function makeCue(text, start, options = {}) {
  const { step = 0.25, emphasisIndex = 1, ...rest } = options;
  return {
    text,
    start,
    words: makeWords(text, start, step, emphasisIndex),
    ...rest,
  };
}

function makeProject({
  width = 720,
  height = 1280,
  durationInFrames = 180,
  effect = PRESETS.classic,
  cues,
  videoTrack,
  renderRange,
  backgroundEffects,
  sections,
  showSections,
}) {
  const raw = {
    width,
    height,
    durationInFrames,
    effect,
    cues,
    ...(videoTrack !== undefined ? { videoTrack } : {}),
    ...(renderRange !== undefined ? { renderRange } : {}),
    ...(backgroundEffects !== undefined ? { backgroundEffects } : {}),
    ...(sections !== undefined ? { sections } : {}),
    ...(showSections !== undefined ? { showSections } : {}),
  };
  return validateProject(raw);
}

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

const shortFadeCues = [
  makeCue('Short flash stays', 0, { step: 0.12 }),
  makeCue('Next cue arrives', 0.4, { step: 0.12 }),
];

const mixedFlowCues = [
  makeCue('Flow opening verse', 0, { step: 0.25 }),
  makeCue('Pinned cinema line stays', 1.5, { effect: PRESETS['indie-rnb'], step: 0.25 }),
  makeCue('Flow returns on third', 3.0, { step: 0.25 }),
];

const defaultCorners = [
  { x: 0.06, y: 0.37 },
  { x: 0.94, y: 0.37 },
  { x: 0.94, y: 0.63 },
  { x: 0.06, y: 0.63 },
];
const perspectiveCorners = defaultCorners.map((pt, i) =>
  i === 1 ? { x: pt.x - 0.05, y: pt.y + 0.04 } : i === 2 ? { x: pt.x - 0.03, y: pt.y - 0.03 } : pt,
);

const attachedVideoTrack = [
  { id: 'clip-1', mediaId: 'clip-m1', name: 'broll.mp4', sourceFrames: 120, inFrame: 0, outFrame: 120, muted: true },
];

const perspectiveAndAttachedCues = [
  makeCue('Angled plane chorus', 0, {
    perspective: { corners: perspectiveCorners, aspect: 'wide' },
    step: 0.25,
  }),
  makeCue('Clip bound subtitle', 0.8, {
    step: 0.25,
    attachment: { end: 2.5, segments: [{ clipId: 'clip-1', offsetFrames: 0 }] },
  }),
];

const clippedRangeCues = [
  makeCue('Outside range indie line', 0, { effect: PRESETS['indie-rnb'], step: 0.2 }),
  makeCue('Inside range hk97 line', 1.0, { effect: PRESETS.hk97, step: 0.2 }),
];

const fixtures = [
  {
    id: 'classic-portrait-entry',
    frame: 4,
    project: makeProject({ effect: PRESETS.classic, cues: classicCues }),
  },
  {
    id: 'classic-portrait-active',
    frame: 20,
    project: makeProject({ effect: PRESETS.classic, cues: classicCues }),
  },
  {
    id: 'classic-landscape-active',
    frame: 20,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS.classic, cues: classicCues }),
  },
  {
    id: 'aurora-portrait-entry',
    frame: 8,
    project: makeProject({ effect: PRESETS.aurora, cues: auroraCues }),
  },
  {
    id: 'aurora-portrait-active',
    frame: 24,
    project: makeProject({ effect: PRESETS.aurora, cues: auroraCues }),
  },
  {
    id: 'aurora-portrait-outgoing',
    frame: 54,
    project: makeProject({ effect: PRESETS.aurora, cues: auroraCues }),
  },
  {
    id: 'aurora-landscape-active',
    frame: 24,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS.aurora, cues: auroraCues }),
  },
  {
    id: 'whisper-portrait-hook',
    frame: 8,
    project: makeProject({ effect: PRESETS.whisper, cues: whisperCues }),
  },
  {
    id: 'whisper-portrait-stack',
    frame: 105,
    project: makeProject({ effect: PRESETS.whisper, cues: whisperCues }),
  },
  {
    id: 'whisper-portrait-hold-drift',
    frame: 150,
    project: makeProject({ effect: PRESETS.whisper, cues: whisperCues }),
  },
  {
    id: 'whisper-landscape-active',
    frame: 25,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS.whisper, cues: whisperCues }),
  },
  {
    id: 'indie-rnb-portrait-fadein',
    frame: 4,
    project: makeProject({ effect: PRESETS['indie-rnb'], cues: indieCues }),
  },
  {
    id: 'indie-rnb-portrait-vietnamese',
    frame: 20,
    project: makeProject({ effect: PRESETS['indie-rnb'], cues: indieCues }),
  },
  {
    id: 'indie-rnb-portrait-fadeout',
    frame: 58,
    project: makeProject({ effect: PRESETS['indie-rnb'], cues: indieCues }),
  },
  {
    id: 'indie-rnb-landscape-active',
    frame: 20,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS['indie-rnb'], cues: indieCues }),
  },
  {
    id: 'hk97-portrait-vietnamese',
    frame: 20,
    project: makeProject({ effect: PRESETS.hk97, cues: hk97Cues }),
  },
  {
    id: 'hk97-landscape-active',
    frame: 20,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS.hk97, cues: hk97Cues }),
  },
  {
    id: 'hk97-short-cue-compressed',
    frame: 6,
    project: makeProject({ durationInFrames: 90, effect: PRESETS.hk97, cues: shortFadeCues }),
  },
  {
    id: 'web-match-portrait',
    frame: 30,
    project: makeProject({ effect: PRESETS['web-match'], cues: classicCues }),
  },
  {
    id: 'web-match-landscape',
    frame: 30,
    project: makeProject({ width: 1280, height: 720, effect: PRESETS['web-match'], cues: classicCues }),
  },
  {
    id: 'mixed-flow-pinned-line',
    frame: 52,
    project: makeProject({
      effect: { ...PRESETS.classic, motion: { flow: true } },
      cues: mixedFlowCues,
    }),
  },
  {
    id: 'mixed-flow-resumed-line',
    frame: 95,
    project: makeProject({
      effect: { ...PRESETS.classic, motion: { flow: true } },
      cues: mixedFlowCues,
    }),
  },
  {
    id: 'shared-classic-enter-wipe-drift-entry',
    frame: 14,
    project: makeProject({
      width: 1280,
      height: 720,
      durationInFrames: 210,
      effect: { ...PRESETS.classic, motion: { enter: true, wipe: true, drift: true } },
      cues: [makeCue('Shared enter wipe and drift', 0, { step: 0.3 })],
    }),
  },
  {
    id: 'shared-classic-enter-wipe-drift-hold',
    frame: 145,
    project: makeProject({
      width: 1280,
      height: 720,
      durationInFrames: 210,
      effect: { ...PRESETS.classic, motion: { enter: true, wipe: true, drift: true } },
      cues: [makeCue('Shared enter wipe and drift', 0, { step: 0.3 })],
    }),
  },
  {
    id: 'shared-classic-ink-hook',
    frame: 18,
    project: makeProject({
      width: 1280,
      height: 720,
      effect: { ...PRESETS.classic, motion: { ink: true, wipe: true } },
      cues: [makeCue('Love will stay alive', 0, { hook: true, step: 0.3, emphasisIndex: 0 })],
    }),
  },
  {
    id: 'perspective-and-attached-cue',
    frame: 45,
    project: makeProject({
      width: 1280,
      height: 720,
      durationInFrames: 120,
      effect: PRESETS.aurora,
      videoTrack: attachedVideoTrack,
      cues: perspectiveAndAttachedCues,
    }),
  },
  {
    id: 'clipped-render-range',
    frame: 45,
    project: makeProject({
      durationInFrames: 120,
      effect: PRESETS.classic,
      renderRange: { startFrame: 30, endFrame: 60 },
      cues: clippedRangeCues,
    }),
  },
];

const workspace = await mkdtemp(join(tmpdir(), 'remain-p2a-base-'));
let browser;
try {
  const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const ffmpegLine = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0].trim();

  const serveUrl = await bundle({
    entryPoint: fileURLToPath(new URL('../render-entry.tsx', import.meta.url)),
    outDir: join(workspace, 'bundle'),
  });
  const browserInfo = await ensureBrowser();
  const chromeVersion = browserInfo?.path
    ? execFileSync(browserInfo.path, ['--version'], { encoding: 'utf8' }).trim()
    : 'remotion-browser';
  browser = await openBrowser('chrome', {
    ...(browserInfo?.path ? { browserExecutable: browserInfo.path } : {}),
  });

  const entries = [];
  for (const item of fixtures) {
    const inputProps = { project: item.project, audioSrc: null, videoSrc: null };
    const composition = await selectComposition({
      serveUrl,
      id: 'StudioClip',
      inputProps,
      puppeteerInstance: browser,
    });
    assert.equal(composition.width, item.project.width);
    assert.equal(composition.height, item.project.height);

    const fileName = `${item.id}.png`;
    const output = join(outDir, fileName);
    await renderStill({
      serveUrl,
      composition,
      inputProps,
      frame: item.frame,
      output,
      imageFormat: 'png',
      puppeteerInstance: browser,
    });
    const pngBytes = await readFile(output);
    assert.ok(pngBytes.length > 512, `${fileName} must be non-empty PNG`);
    const sha256 = createHash('sha256').update(pngBytes).digest('hex');
    entries.push({
      id: item.id,
      file: fileName,
      width: item.project.width,
      height: item.project.height,
      frame: item.frame,
      bytes: pngBytes.length,
      sha256,
      v1Project: item.project,
    });
  }

  const manifest = {
    capturedAt: new Date().toISOString(),
    gitHead,
    environment: {
      node: process.version,
      ffmpeg: ffmpegLine,
      remotionRenderer: pkg.dependencies['@remotion/renderer'],
      chrome: chromeVersion,
    },
    count: entries.length,
    entries,
  };
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Captured ${entries.length} V1 baseline frames into ${outDir}`);
} finally {
  try {
    await browser?.close({ silent: true });
  } catch {
    /* already closed */
  }
  await rm(workspace, { recursive: true, force: true });
}
