// Real Studio API export verifying per-clip playbackRate (speed) and video
// effects (brightness, grayscale, vignette) on the headless render path — not
// just the HTML5 preview. Run: node studio/test/video-speed-effects-live.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {startStudioServer} from '../server.mjs';
import {FPS} from '../project.mjs';

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args]);

const colors = {red: [1, 0, 0], blue: [0, 0, 1], gray: [1, 1, 1], yellow: [1, 1, 0], black: [0, 0, 0]};
const isColor = (pixel, name) => pixel.map(channel => Number(channel > 150))
  .every((channel, i) => channel === colors[name][i]);

// Sample one pixel (x, y) of every frame and return [r, g, b] per frame.
function sampleAt(output, x, y) {
  const rgb = ffmpeg('-i', output, '-vf', `crop=2:2:${x}:${y},scale=1:1,format=rgb24`, '-an', '-f', 'rawvideo', '-');
  const pixels = [];
  for (let i = 0; i < rgb.length; i += 3) pixels.push([rgb[i], rgb[i + 1], rgb[i + 2]]);
  return pixels;
}

const run = async (base, project, files, expect = 202) => {
  const data = new FormData();
  data.set('project', JSON.stringify(project));
  for (const [key, file] of files) data.append(key, new Blob([file]), 'untrusted-name.mp4');
  const res = await fetch(`${base}/api/render`, {method: 'POST', body: data});
  const result = await res.json();
  assert.equal(res.status, expect, JSON.stringify(result));
  return result;
};

async function download(base, id, target) {
  const url = `${base}/api/render/jobs/${id}`;
  const deadline = Date.now() + 180_000;
  let job;
  do {
    job = await (await fetch(url)).json();
    if (job.status !== 'running') break;
    await delay(250);
  } while (Date.now() < deadline);
  assert.equal(job.status, 'done', JSON.stringify(job));
  const file = await fetch(`${url}/file`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-type'), /^video\/mp4\b/);
  await writeFile(target, new Uint8Array(await file.arrayBuffer()));
  return job.totalFrames;
}

const CENTER = [640, 360];
const CORNER = [10, 10];

const scratch = await mkdtemp(join(tmpdir(), 'remain-speed-effects-'));
let server;
try {
  const speed = join(scratch, 'speed.mp4');
  const red = join(scratch, 'red.mp4');
  const gray = join(scratch, 'gray.mp4');
  const yellow = join(scratch, 'yellow.mp4');
  const output = join(scratch, 'out.mp4');

  // Speed source: red for the first second, blue for the second (60 frames).
  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=30:d=1',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:d=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]anull[a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', speed);
  const solid = (name, file) => ffmpeg('-f', 'lavfi', '-i', `color=${name}:s=160x90:r=30:d=1`,
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:d=1',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file);
  solid('red', red);
  solid('gray', gray);
  solid('yellow', yellow);

  server = await startStudioServer({port: 0, bindHost: '127.0.0.1'});
  const base = `http://127.0.0.1:${server.address().port}`;

  // --- Speed ---------------------------------------------------------------
  // A clip covering the full 60-frame source: at 1x the output is 60 frames
  // (red 0-29, blue 30-59); at 2x it is 30 frames (red 0-14, blue 15-29).
  const files = [['clip-speed', await readFile(speed)]];
  const at1x = await run(base, {width: 1280, height: 720, durationInFrames: 60, cues: [], videoTrack: [
    {id: 'a', mediaId: 'speed', name: 'speed', sourceFrames: 60, inFrame: 0, outFrame: 60, muted: false, playbackRate: 1},
  ]}, files);
  const frames1x = await download(base, at1x.jobId, output);
  assert.equal(frames1x, 60, '1x clip must be 60 frames');
  const samples1x = sampleAt(output, CENTER[0], CENTER[1]);
  assert.equal(samples1x.length, 60);
  assert.ok(isColor(samples1x[25], 'red'), '1x frame 25 must be red');
  assert.ok(isColor(samples1x[29], 'red'), '1x frame 29 must be red');
  assert.ok(isColor(samples1x[30], 'blue'), '1x frame 30 must be blue');
  assert.ok(isColor(samples1x[59], 'blue'), '1x frame 59 must be blue');

  const at2x = await run(base, {width: 1280, height: 720, durationInFrames: 30, cues: [], videoTrack: [
    {id: 'a', mediaId: 'speed', name: 'speed', sourceFrames: 60, inFrame: 0, outFrame: 60, muted: false, playbackRate: 2},
  ]}, files);
  const frames2x = await download(base, at2x.jobId, output);
  assert.equal(frames2x, 30, '2x clip must be 30 frames (source 60 / rate 2)');
  const samples2x = sampleAt(output, CENTER[0], CENTER[1]);
  assert.equal(samples2x.length, 30);
  assert.ok(isColor(samples2x[10], 'red'), '2x frame 10 must be red');
  assert.ok(isColor(samples2x[14], 'red'), '2x frame 14 must be red');
  assert.ok(isColor(samples2x[15], 'blue'), '2x frame 15 must be blue');
  assert.ok(isColor(samples2x[29], 'blue'), '2x frame 29 must be blue');
  console.log('Verified playbackRate: 1x renders 60 frames (red then blue at frame 30), 2x renders 30 frames (red then blue at frame 15).');

  // --- Effects -------------------------------------------------------------
  // Three 30-frame clips in sequence: gray + brightness(1.5), yellow + grayscale(1),
  // red + vignette(100). Each effect is checked at the center (and corner for vignette).
  const effectFiles = [
    ['clip-red', await readFile(red)],
    ['clip-gray', await readFile(gray)],
    ['clip-yellow', await readFile(yellow)],
  ];
  const effects = await run(base, {width: 1280, height: 720, durationInFrames: 90, cues: [], videoTrack: [
    {id: 'g', mediaId: 'gray', name: 'gray', sourceFrames: 30, inFrame: 0, outFrame: 30, muted: false, effects: {brightness: 1.5}},
    {id: 'y', mediaId: 'yellow', name: 'yellow', sourceFrames: 30, inFrame: 0, outFrame: 30, muted: false, effects: {grayscale: 1}},
    {id: 'r', mediaId: 'red', name: 'red', sourceFrames: 30, inFrame: 0, outFrame: 30, muted: false, effects: {vignette: 100}},
  ]}, effectFiles);
  await download(base, effects.jobId, output);
  const effectSamples = sampleAt(output, CENTER[0], CENTER[1]);
  const effectCorners = sampleAt(output, CORNER[0], CORNER[1]);
  assert.equal(effectSamples.length, 90);
  // brightness(1.5) on mid-gray -> bright (all channels > 150)
  assert.ok(isColor(effectSamples[10], 'gray'), `brightness frame 10 should be bright, got ${effectSamples[10]}`);
  // grayscale(1) on yellow -> bright gray (blue channel rises to > 150)
  assert.ok(isColor(effectSamples[45], 'gray'), `grayscale frame 45 should be gray, got ${effectSamples[45]}`);
  // vignette(100) on red -> center stays red, corners go dark
  assert.ok(isColor(effectSamples[75], 'red'), `vignette center frame 75 should be red, got ${effectSamples[75]}`);
  assert.ok(isColor(effectCorners[75], 'black'), `vignette corner frame 75 should be dark, got ${effectCorners[75]}`);
  console.log('Verified effects on the render path: brightness brightens, grayscale desaturates, vignette darkens corners.');
} finally {
  server?.close();
  server?.closeAllConnections();
  await rm(scratch, {recursive: true, force: true});
}
