// Round 5B Task 07: the published master must be BT.709 in pixels *and* in
// signal. Run from remotion/: node --test studio/test/color-master.test.mjs
//
// Three things are asserted, and none substitutes for the others:
//
//   1. Metadata. The MP4 `nclx` box, the H.264 VUI and ffprobe all declare bt709
//      matrix, bt709 primaries and bt709 transfer, with square pixels and limited
//      range.
//   2. Pixels. The stored luma and chroma match an independently computed
//      sRGB-EOTF -> Rec.709-OETF -> BT.709-matrix -> limited-range prediction.
//   3. Display neutrality. Read back through the transfer the file declares, the
//      master reproduces the light the composition asked for.
//
// (1) alone is not enough, and this file says so out loud: `labelled but
// unconverted` below builds a master with correct bt709 metadata and sRGB pixels,
// which passes the strict production gate. Only the pixel reference catches it.
// That is the metadata-only failure mode the task exists to prevent, so it is a
// test rather than a caveat.
//
// The expected values are computed here from the defining transfer functions and
// matrices, never by an FFmpeg filter, so the reference cannot inherit a bug from
// the code under test.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {copyFile, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import test, {after} from 'node:test';
import {assertMasterAvcConfig} from '../master-avc.mjs';
import {assertIs1080Master, assertStrictMasterMetadata, runProcess, upscaleVideoFilter} from '../server.mjs';

// Express's sendFile rejects any path with a hidden segment; os.tmpdir() can be
// hidden. Pin TMPDIR so exports download deterministically (same reason as
// master.test.mjs).
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-colour-');

const exec = promisify(execFile);
const project = {
  width: 1280, height: 720, durationInFrames: 1,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
};

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// sRGB patches, including the two cinematic lyric colours from Task 05.
const PATCHES = [
  ['black', 0x000000], ['near-black', 0x0a0a0a], ['dark-gray', 0x333333],
  ['mid-gray', 0x808080], ['light-gray', 0xcccccc], ['near-white', 0xf5f5f5],
  ['white', 0xffffff], ['red', 0xff0000], ['green', 0x00ff00], ['blue', 0x0000ff],
  ['cyan', 0x00ffff], ['magenta', 0xff00ff], ['yellow', 0xffff00],
  // Indie R&B and HK97 lyric colours (Task 05 presets).
  ['indie-rnb', 0xf1dfb5], ['hk97', 0xdfc44f],
];

// 4x4 grid on a 1280x720 native. Integer drawbox coordinates matter: a non-int
// x/y shifts the patch by a pixel and the centre sample drifts toward an edge.
const NATIVE_WIDTH = 1280;
const NATIVE_HEIGHT = 720;
const COLS = 4;
const CELL_W = 320;
const CELL_H = 180;
const PATCH_SIZE = 120;

function patchBoxes(patches = PATCHES) {
  return patches.map(([name, hex], index) => {
    const column = index % COLS;
    const row = Math.floor(index / COLS);
    const x = column * CELL_W + Math.floor((CELL_W - PATCH_SIZE) / 2);
    const y = row * CELL_H + Math.floor((CELL_H - PATCH_SIZE) / 2);
    return `drawbox=x=${x}:y=${y}:w=${PATCH_SIZE}:h=${PATCH_SIZE}:color=0x${hex.toString(16).padStart(6, '0')}:t=fill`;
  }).join(',');
}

// The native must reproduce what Remotion actually emits. Measured on a real
// Task 07 render (1280x720, 180 frames): limited-range yuv420p, transfer sRGB
// (VUI 13), primaries bt709, matrix UNSPECIFIED (VUI 2), SAR 1:1, and no `colr`
// atom in the container at all — so ffprobe reads those values from the bitstream.
// At the pixel level those values are BT.601 limited: red stores (81, 90, 240).
//
// Both halves matter. A fixture tagged full-range would make upscaleClip derive
// `in_range=pc` and convert a range that was never there; a fixture whose pixels
// are already BT.709 would make the matrix assertion vacuous. `the fixture native
// matches a real Remotion render` below checks both, every run.
async function writePatchNative(path, {size = `${NATIVE_WIDTH}x${NATIVE_HEIGHT}`, frames = 1, patches = PATCHES, source} = {}) {
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', source ?? `color=c=black:s=${size}:r=30`,
    '-frames:v', String(frames),
    // format=rgb24 first so drawbox paints the authored sRGB values exactly
    // rather than approximating them through a YUV round trip.
    '-vf', `format=rgb24,${patchBoxes(patches)}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '0', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    // -x264-params, not -color_primaries/-color_trc: libx264 drops the generic
    // options, which is the defect this whole task started from. `transfer` is
    // the only spelling this build accepts for sRGB. No colorspace parameter, so
    // the matrix stays unspecified exactly as a real render leaves it.
    '-x264-params', 'colorprim=bt709:transfer=iec61966-2-1', path]);
}

// The gate tests need a different premise: a native that declares NOTHING, the
// way a build without colour signalling leaves one. writePatchNative tags its
// output to match a real render, so a "stripped" master built from it would still
// inherit bt709 primaries from the source and could never fail validation.
async function writeBareNative(path, {size = '1920x1080', patches = [['red', 0xff0000]]} = {}) {
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30`, '-frames:v', '1',
    '-vf', `format=rgb24,${patchBoxes(patches)}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '0', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', path]);
}

// ---------------------------------------------------------------------------
// Independent colour reference (no FFmpeg)
// ---------------------------------------------------------------------------

// ITU-R BT.709 section 3, and IEC 61966-2-1. The knees are the ones the standards
// give: sRGB's EOTF is normalized, so its knee is on 0..1 code values; Rec.709's
// OETF switches segments at L = 0.018.
const srgbEotf = (e) => (e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4);
const rec709Oetf = (l) => (l < 0.018 ? 4.5 * l : 1.099 * l ** 0.45 - 0.099);
const rec709Eotf = (e) => (e < 0.081 ? e / 4.5 : ((e + 0.099) / 1.099) ** (1 / 0.45));

const MATRICES = {
  // sRGB and Rec.709 share identical chromaticity, so the MATRIX is what actually
  // differs between a BT.601 and a BT.709 encode; the transfer is what differs
  // between an sRGB and a Rec.709 one.
  bt709: [0.2126, 0.7152, 0.0722],
  bt601: [0.299, 0.587, 0.114],
};

const rgb8 = (hex) => [hex >> 16 & 255, hex >> 8 & 255, hex & 255];

// The authored sRGB the composition asked for, re-encoded on the Rec.709 curve.
// This is what the master's code values must hold.
const toRec709Code = (rgb) => rgb.map((value) => Math.round(255 * rec709Oetf(srgbEotf(value / 255))));

// Full-range luma on the 0..255 scale, then the limited-range mapping. Chroma
// spans 224 of 255 codes around 128, so full->limited is 224/255 — the inverse
// direction (255/224) is a real trap and gives visibly wrong saturated colours.
function limitedYuv(code, matrix = 'bt709') {
  const [kr, kg, kb] = MATRICES[matrix];
  const full = kr * code[0] + kg * code[1] + kb * code[2];
  return {
    y: 16 + full * 219 / 255,
    cb: 128 + ((code[2] - full) / (2 * (1 - kb))) * 224 / 255,
    cr: 128 + ((code[0] - full) / (2 * (1 - kr))) * 224 / 255,
  };
}

// ffprobe spells an undeclared colour property two different ways depending on
// output format: csv prints the literal 'unknown', JSON omits the key.
const isUnspecified = (value) => value == null || value === 'unknown' || value === 'N/A' || value === '';

// ---------------------------------------------------------------------------
// Pixel measurement
// ---------------------------------------------------------------------------

// Decoded twice, for the same reason as in M1: raw stored YUV is immune to any
// assumption the decoder makes about colour, and rgb24 is what a conforming
// player actually displays after applying the declared matrix and range. Note
// that rgb24 applies the MATRIX and RANGE but not the transfer, so it returns the
// Rec.709 code values, not the authored sRGB ones.
async function sampleFrame(file, dir, tag, {width = 1920, height = 1080} = {}) {
  const yuvPath = join(dir, `${tag}-frame.yuv`);
  const rgbPath = join(dir, `${tag}-frame.rgb`);
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', file,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', yuvPath], {maxBuffer: 1 << 26});
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', file,
    '-frames:v', '1', '-vf', 'format=rgb24', '-f', 'rawvideo', rgbPath], {maxBuffer: 1 << 26});
  const [yuv, rgb] = await Promise.all([readFile(yuvPath), readFile(rgbPath)]);
  const lumaPlane = yuv.subarray(0, width * height);
  const chromaStride = (width / 2) * Math.ceil(height / 2);
  const cb = yuv.subarray(width * height, width * height + chromaStride);
  const cr = yuv.subarray(width * height + chromaStride);
  const at = (plane, x, y) => plane[(y >> 1) * (width >> 1) + (x >> 1)];
  return {
    lumaAt: (x, y) => lumaPlane[y * width + x],
    cbAt: (x, y) => at(cb, x, y),
    crAt: (x, y) => at(cr, x, y),
    rgbAt: (x, y) => {
      const offset = (y * width + x) * 3;
      return [rgb[offset], rgb[offset + 1], rgb[offset + 2]];
    },
  };
}

// Patch centres in native coordinates.
function patchCenter(index) {
  const column = index % COLS;
  const row = Math.floor(index / COLS);
  return {
    x: column * CELL_W + Math.floor(CELL_W / 2),
    y: row * CELL_H + Math.floor(CELL_H / 2),
  };
}

// Patch centres after the 1280x720 -> 1920x1080 upscale (exactly 1.5x, no
// padding, because both are 16:9). Sampling the centre of a 120px patch puts the
// sample 90 master pixels from the nearest edge, far clear of the Lanczos
// support and of chroma siting.
const masterCenter = (index) => {
  const native = patchCenter(index);
  return {x: Math.round(native.x * 1.5), y: Math.round(native.y * 1.5)};
};

const indexOf = (name) => PATCHES.findIndex(([entry]) => entry === name);

// ---------------------------------------------------------------------------
// Shared pipeline runs
// ---------------------------------------------------------------------------

const scratch = await mkdtemp(join(tmpdir(), 'remain-colour-'));
after(() => rm(scratch, {recursive: true, force: true}));

async function studio(t, options = {}) {
  const {startStudioServer} = await import('../server.mjs');
  const server = await startStudioServer({port: 0, ...options});
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  });
  const {address, port} = server.address();
  return `http://${address}:${port}`;
}

async function exportWith(t, {render, value = project, masterHooks, cleanupJob}) {
  const base = await studio(t, {render, masterHooks, cleanupJob});
  const data = new FormData();
  data.set('project', JSON.stringify(value));
  const response = await fetch(`${base}/api/render`, {method: 'POST', body: data});
  assert.equal(response.status, 202, await response.clone().text());
  const jobId = (await response.json()).jobId;
  for (let attempt = 0; attempt < 400; attempt++) {
    const job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status !== 'running') return {base, jobId, job};
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail('The export never settled');
}

async function download(t, base, jobId, name) {
  const response = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(response.status, 200);
  const path = join(scratch, name);
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  return path;
}

// One real end-to-end export feeds every pixel and metadata assertion below.
// Producing it costs a full render+upscale, so the checks share it.
let sharedMaster = null;
async function landscapeMaster(t) {
  if (sharedMaster) return sharedMaster;
  const native = join(scratch, 'patch-native.mp4');
  await writePatchNative(native);
  const {base, jobId, job} = await exportWith(t, {
    render: async (renderJob) => {
      await copyFile(native, renderJob.outputLocation);
    },
  });
  assert.equal(job.status, 'done', job.error ?? '');
  const path = await download(t, base, jobId, 'patch-master.mp4');
  const video = await probeVideo(path);
  const pixels = await sampleFrame(path, scratch, 'landscape');
  sharedMaster = {path, video, pixels, base, jobId, native};
  return sharedMaster;
}

// Named fields via JSON rather than csv: ffprobe emits stream fields in its own
// internal order, which does not match the order they are requested in.
async function probeVideo(path) {
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_name,codec_type,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,sample_aspect_ratio',
    '-of', 'json', path]);
  const video = JSON.parse(stdout).streams.find((stream) => stream.codec_type === 'video');
  assert.ok(video, `${path} has no video stream`);
  return video;
}

// The container's own declaration, read out of the bytes. ffprobe reports the
// `nclx` box when the file has one and falls back to the VUI when it does not, so
// a metadata test that only runs ffprobe cannot tell which of the two it read.
async function nclxBox(path) {
  const bytes = await readFile(path);
  const start = bytes.indexOf(Buffer.from('nclx'));
  if (start < 0) return null;
  return {
    primaries: bytes.readUInt16BE(start + 4),
    transfer: bytes.readUInt16BE(start + 6),
    matrix: bytes.readUInt16BE(start + 8),
    fullRange: bytes[start + 10],
  };
}

async function traceVui(path) {
  const {stderr} = await exec('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'info', '-i', path,
    '-map', '0:v:0', '-c:v', 'copy', '-bsf:v', 'trace_headers', '-frames:v', '1', '-f', 'null', '-']);
  const field = (name) => {
    const match = stderr.match(new RegExp(`\\b${name}\\s+[01]+\\s+=\\s+(\\d+)`));
    assert.ok(match, `no VUI field ${name}`);
    return Number(match[1]);
  };
  return {
    primaries: field('colour_primaries'), transfer: field('transfer_characteristics'),
    matrix: field('matrix_coefficients'), fullRange: field('video_full_range_flag'),
  };
}

const bt709Limited = {primaries: 1, transfer: 1, matrix: 1, fullRange: 0};
async function writeVuiConflict(source, output, changes) {
  const {primaries, transfer, matrix, fullRange} = {...bt709Limited, ...changes};
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', source, '-map', '0:v:0', '-c:v', 'copy',
    '-bsf:v', `h264_metadata=colour_primaries=${primaries}:transfer_characteristics=${transfer}:matrix_coefficients=${matrix}:video_full_range_flag=${fullRange}`,
    '-movflags', '+faststart+write_colr', output]);
  // Some muxer versions propagate the new VUI into colr. Pin the independent
  // container fields so the test always exercises the masking conflict.
  const bytes = await readFile(output);
  const nclx = bytes.indexOf(Buffer.from('colrnclx'));
  assert.ok(nclx >= 0, 'the conflicting candidate needs a colr/nclx box');
  for (const offset of [8, 10, 12]) bytes.writeUInt16BE(1, nclx + offset);
  bytes[nclx + 14] = 0;
  await writeFile(output, bytes);
}

function avcBoxStart(bytes) {
  const start = bytes.indexOf(Buffer.from('avcC'));
  assert.ok(start >= 4, 'the fixture needs an avcC box');
  return start;
}

function avcConfig(bytes) {
  const start = avcBoxStart(bytes);
  return bytes.subarray(start + 4, start - 4 + bytes.readUInt32BE(start - 4));
}

function probeAvc(config) {
  return {codec_tag_string: 'avc1', extradata_size: config.length, extradata: `00000000: ${config.toString('hex')}`};
}

// ---------------------------------------------------------------------------
// Fixture premise
// ---------------------------------------------------------------------------

test('the fixture native matches a real Remotion render', async (t) => {
  // Premise guard. Every pixel assertion below is only meaningful because the
  // input really has this signature; if the fixture drifts, the assertions would
  // go vacuous rather than fail.
  const native = join(scratch, 'patch-native.mp4');
  await writePatchNative(native);
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=pix_fmt,color_range,color_space,color_primaries,color_transfer,sample_aspect_ratio',
    '-of', 'json', native]);
  const stream = JSON.parse(stdout).streams[0];
  assert.equal(stream.pix_fmt, 'yuv420p');
  assert.equal(stream.color_range, 'tv', 'the native must be limited range, as a real render is');
  assert.ok(isUnspecified(stream.color_space), `native matrix: ${stream.color_space}`);
  assert.equal(stream.color_primaries, 'bt709');
  assert.equal(stream.color_transfer, 'iec61966-2-1');
  assert.equal(stream.sample_aspect_ratio, '1:1');

  const pixels = await sampleFrame(native, scratch, 'native', {width: NATIVE_WIDTH, height: NATIVE_HEIGHT});
  // The decisive half: the stored pixels are BT.601 limited. Red is 81 under
  // BT.601 limited and 62 under BT.709 limited, so this cannot be satisfied by
  // both, and a fixture that already held BT.709 pixels would test nothing.
  const red = patchCenter(indexOf('red'));
  const storedRed = pixels.lumaAt(red.x, red.y);
  assert.ok(Math.abs(storedRed - limitedYuv([255, 0, 0], 'bt601').y) <= 2,
    `native red is not BT.601 limited (expected ${limitedYuv([255, 0, 0], 'bt601').y.toFixed(1)}): ${storedRed}`);
  assert.ok(Math.abs(storedRed - limitedYuv([255, 0, 0], 'bt709').y) > 8,
    'native red already matches BT.709, so the matrix conversion is untested');
  // And it holds sRGB values, not Rec.709 ones: mid gray decodes to 128, not 115.
  const mid = patchCenter(indexOf('mid-gray'));
  assert.ok(Math.abs(pixels.lumaAt(mid.x, mid.y) - limitedYuv([128, 128, 128], 'bt601').y) <= 2,
    `native mid gray is not sRGB-encoded: ${pixels.lumaAt(mid.x, mid.y)}`);
});

// ---------------------------------------------------------------------------
// Metadata contract
// ---------------------------------------------------------------------------

test('the published master signals the BT.709 colour matrix', async (t) => {
  const {video} = await landscapeMaster(t);
  assert.equal(video.color_space, 'bt709');
});

test('the published master signals BT.709 primaries, not "unspecified"', async (t) => {
  const {video} = await landscapeMaster(t);
  // This is the field the FFmpeg build in use left at 2 (unspecified) until
  // Task 07. sRGB and Rec.709 share identical primaries, so bt709 is factual here
  // rather than a relabelling; the failure mode it guards against is silence.
  assert.equal(video.color_primaries, 'bt709');
});

test('the published master signals the BT.709 transfer characteristic', async (t) => {
  const {video} = await landscapeMaster(t);
  assert.equal(video.color_transfer, 'bt709');
});

test('the published master declares square pixels and limited range', async (t) => {
  const {video} = await landscapeMaster(t);
  assert.equal(video.sample_aspect_ratio, '1:1');
  assert.equal(video.color_range, 'tv');
  assert.equal(video.pix_fmt, 'yuv420p');
  assert.equal(`${video.width}x${video.height}`, '1920x1080');
  assert.equal(video.codec_name, 'h264');
});

test('the container, the bitstream and ffprobe agree on the colour declaration', async (t) => {
  // All three signalling paths at once. Only the filter graph's output frame
  // properties reach the `nclx` box; the generic -color_* options and
  // -x264-params write the VUI and leave the box alone. ffprobe reports the box
  // when it exists and the VUI when it does not, so checking ffprobe alone cannot
  // say which one it read — and a master could pass while a player reads the
  // other. The native, by contrast, has no box at all.
  const {path, video} = await landscapeMaster(t);
  const box = await nclxBox(path);
  assert.ok(box, 'the master must carry an nclx colour box');
  assert.deepEqual(box, {primaries: 1, transfer: 1, matrix: 1, fullRange: 0});
  assert.deepEqual([video.color_space, video.color_primaries, video.color_transfer],
    ['bt709', 'bt709', 'bt709']);

  assert.deepEqual(await traceVui(path), bt709Limited);

  const native = join(scratch, 'patch-native.mp4');
  assert.equal(await nclxBox(native), null,
    'the fixture should mirror the real render, which carries no colr box');
});

test('the published master satisfies the strict production contract', async (t) => {
  const {video, path} = await landscapeMaster(t);
  // The same predicate upscaleClip runs before publication.
  assertStrictMasterMetadata(video);
  await assertIs1080Master(path, {fps: 30, frames: 1}, {strict: true});
});

test('strict AVC validation rejects VUI masked by correct MP4 color metadata', async (t) => {
  const {path} = await landscapeMaster(t);
  for (const [name, changes, error] of [
    ['transfer', {transfer: 13}, /H\.264 SPS.*transfer characteristic/i],
    ['matrix', {matrix: 6}, /H\.264 SPS.*color matrix/i],
    ['primaries', {primaries: 6}, /H\.264 SPS.*color primaries/i],
    ['range', {fullRange: 1}, /limited.range/i],
  ]) {
    await t.test(name, async () => {
      const output = join(scratch, `vui-${name}.mp4`);
      await writeVuiConflict(path, output, changes);
      assert.deepEqual(await nclxBox(output), bt709Limited);
      assert.deepEqual(await traceVui(output), {...bt709Limited, ...changes});
      assertStrictMasterMetadata(await probeVideo(output));
      const config = avcConfig(await readFile(output));
      assert.throws(() => assertMasterAvcConfig(probeAvc(config)), error);
      await assert.rejects(assertIs1080Master(output, {fps: 30, frames: 1}, {strict: true}),
        (failure) => failure.status === 422 && error.test(failure.message));
    });
  }
});

test('strict AVC validation rejects an avc3 sample entry', async (t) => {
  const {path} = await landscapeMaster(t);
  const output = join(scratch, 'avc3.mp4');
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', path, '-map', '0:v:0', '-c:v', 'copy', '-tag:v', 'avc3', output]);
  await assertIs1080Master(output, {fps: 30, frames: 1});
  await assert.rejects(assertIs1080Master(output, {fps: 30, frames: 1}, {strict: true}), /avc1/i);
});

test('strict AVC validation fails closed on missing or malformed configuration', async (t) => {
  const {path} = await landscapeMaster(t);
  const bytes = await readFile(path);
  const config = avcConfig(bytes);
  const noSps = Buffer.from(config);
  noSps[5] = 0xe0;
  assert.throws(() => assertMasterAvcConfig({codec_tag_string: 'avc1'}), /AVC decoder configuration/);
  for (const malformed of [noSps, config.subarray(0, 9), config.subarray(0, 8 + config.readUInt16BE(6))]) {
    assert.throws(() => assertMasterAvcConfig(probeAvc(malformed)), /AVC decoder configuration/);
  }
  const output = join(scratch, 'missing-avcc.mp4');
  bytes.write('free', avcBoxStart(bytes), 'ascii');
  await writeFile(output, bytes);
  await assert.rejects(assertIs1080Master(output, {fps: 30, frames: 1}, {strict: true}),
    (failure) => failure.status === 422);
});

test('strict AVC validation checks every configured SPS', async (t) => {
  const {path} = await landscapeMaster(t);
  const second = join(scratch, 'second-sps.mp4');
  const conflicting = join(scratch, 'second-sps-conflict.mp4');
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', path, '-frames:v', '1', '-c:v', 'libx264',
    '-x264-params', 'sps-id=1:colorprim=bt709:transfer=bt709:colormatrix=bt709', second]);
  await writeVuiConflict(second, conflicting, {transfer: 13});

  const firstConfig = avcConfig(await readFile(path));
  const spsEnd = (config) => 8 + config.readUInt16BE(6);
  const combinedConfig = async (secondFile) => {
    const secondConfig = avcConfig(await readFile(secondFile));
    const combined = Buffer.concat([firstConfig.subarray(0, spsEnd(firstConfig)),
      secondConfig.subarray(6, spsEnd(secondConfig)), firstConfig.subarray(spsEnd(firstConfig))]);
    combined[5] = 0xe2;
    return probeAvc(combined);
  };
  assert.doesNotThrow(() => assertMasterAvcConfig(probeAvc(firstConfig)));
  const matching = await combinedConfig(second);
  assert.doesNotThrow(() => assertMasterAvcConfig(matching));
  const mismatch = await combinedConfig(conflicting);
  assert.throws(() => assertMasterAvcConfig(mismatch), /H\.264 SPS.*transfer characteristic/i);
});

test('a conflicting AVC master cannot be published or replace the valid render', async (t) => {
  const {path} = await landscapeMaster(t);
  const conflict = join(scratch, 'conflicting-candidate.mp4');
  await writeVuiConflict(path, conflict, {transfer: 13, matrix: 6});
  let previousOutput;
  let remainingFiles;
  const {base, jobId, job} = await exportWith(t, {
    render: ({outputLocation}) => copyFile(path, outputLocation),
    masterHooks: {onStage: (stage, {output}) => stage === 'validate' ? copyFile(conflict, output) : undefined},
    cleanupJob: async ({dir, outputLocation, status}) => {
      if (status === 'running') {
        previousOutput = await readFile(outputLocation);
        remainingFiles = await readdir(dir);
      }
      await rm(dir, {recursive: true, force: true});
    },
  });
  assert.equal(job.status, 'failed', job.error ?? '');
  assert.match(job.error, /H\.264 SPS.*transfer characteristic/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  assert.deepEqual(previousOutput, await readFile(path));
  assert.deepEqual(remainingFiles, ['clip.mp4']);
});

// ---------------------------------------------------------------------------
// Pixel contract
// ---------------------------------------------------------------------------

test('black and white land on the limited-range endpoints in the stored bitstream', async (t) => {
  const {pixels} = await landscapeMaster(t);
  for (const name of ['black', 'near-black', 'white']) {
    const {x, y} = masterCenter(indexOf(name));
    const authored = rgb8(PATCHES[indexOf(name)][1]);
    const code = toRec709Code(authored);
    const stored = pixels.lumaAt(x, y);
    const expected = limitedYuv(code).y;
    assert.ok(Math.abs(stored - expected) <= 2,
      `${name}: stored luma ${stored} is not ${expected.toFixed(1)} `
      + `(authored sRGB ${authored} -> Rec.709 code ${code})`);
    // Full-range output would store 0 and 255 instead of 16 and 235.
    assert.ok(stored >= 14 && stored <= 237, `${name}: stored ${stored} looks full range`);
  }
});

// Tolerances, and where each one comes from. The reference above is exact, so
// every level of slack below is encoder error, not reference error: the master is
// CRF 17 H.264 with 4:2:0 chroma subsampling, and one code value of chroma
// quantization is amplified about 1.6x into the red channel of a saturated patch.
// Measured worst cases over the 15 patches are 1 level of luma, 1.4 of chroma, 4
// of decoded code value and 0.009 of normalized linear light; the limits here sit
// just above those, and every failure mode the tests exist to catch is at least
// four times wider than the limit. In particular an unconverted master is 13 code
// values off at mid gray and 0.046 off in linear light, against limits of 2 and
// 0.01 — so no tolerance below can be satisfied by skipping the conversion.
const CODE_TOLERANCE = 2;
const LIGHT_TOLERANCE = 0.01;
const SATURATED_CODE_TOLERANCE = 5;
const LUMA_TOLERANCE = 1.5;
const CHROMA_TOLERANCE = 2;

test('neutral midtones are converted onto the Rec.709 curve and stay display-neutral', async (t) => {
  const {pixels} = await landscapeMaster(t);
  // The decision this pins. The composition is authored in sRGB and Chromium
  // supplies sRGB pixels, so a master that claims Rec.709 transfer has to MOVE
  // those pixels: mid gray 128 becomes 115 and dark gray 51 becomes 35. Leaving
  // them alone while declaring bt709 would render the picture too bright.
  const neutrals = ['near-black', 'dark-gray', 'mid-gray', 'light-gray', 'near-white'];
  for (const name of neutrals) {
    const {x, y} = masterCenter(indexOf(name));
    const authored = rgb8(PATCHES[indexOf(name)][1]);
    const code = toRec709Code(authored);
    const decoded = pixels.rgbAt(x, y);
    for (let channel = 0; channel < 3; channel++) {
      assert.ok(Math.abs(decoded[channel] - code[channel]) <= CODE_TOLERANCE,
        `${name}: authored sRGB ${authored} should be stored as Rec.709 code ${code}, got ${decoded}`);
    }
    assert.ok(Math.abs(decoded[0] - decoded[1]) <= CODE_TOLERANCE && Math.abs(decoded[1] - decoded[2]) <= CODE_TOLERANCE,
      `${name}: ${decoded} is not neutral`);
    // And the light is unchanged: read back through the curve the file declares,
    // the master matches what the composition asked for. Code values are SUPPOSED
    // to move; the picture must not.
    const authoredLight = srgbEotf(authored[0] / 255);
    const masterLight = rec709Eotf(decoded[0] / 255);
    assert.ok(Math.abs(masterLight - authoredLight) <= LIGHT_TOLERANCE,
      `${name}: display light moved from ${authoredLight.toFixed(4)} to ${masterLight.toFixed(4)}`);
  }
  // 128 is the value a Rec.709 OETF moves most, so it is the discriminator.
  const mid = masterCenter(indexOf('mid-gray'));
  assert.ok(Math.abs(pixels.rgbAt(mid.x, mid.y)[0] - 115) <= CODE_TOLERANCE,
    `mid gray did not move to the Rec.709 code value 115: ${pixels.rgbAt(mid.x, mid.y)[0]}`);
  // A master that merely relabelled would still hold 128 here.
  assert.ok(Math.abs(pixels.rgbAt(mid.x, mid.y)[0] - 128) > 8,
    'mid gray is still at its sRGB value, so no transfer conversion was applied');
});

test('saturated primaries are preserved through the conversion', async (t) => {
  const {pixels} = await landscapeMaster(t);
  const saturated = ['red', 'green', 'blue', 'cyan', 'magenta', 'yellow'];
  for (const name of saturated) {
    const {x, y} = masterCenter(indexOf(name));
    const authored = rgb8(PATCHES[indexOf(name)][1]);
    const code = toRec709Code(authored);
    const decoded = pixels.rgbAt(x, y);
    for (let channel = 0; channel < 3; channel++) {
      assert.ok(Math.abs(decoded[channel] - code[channel]) <= SATURATED_CODE_TOLERANCE,
        `${name}: authored ${authored} decoded as ${decoded}, expected Rec.709 code ${code}`);
    }
    // Stored luma and chroma must match the BT.709 matrix specifically.
    const expected = limitedYuv(code);
    assert.ok(Math.abs(pixels.lumaAt(x, y) - expected.y) <= LUMA_TOLERANCE,
      `${name}: stored luma ${pixels.lumaAt(x, y)} is not BT.709 limited (${expected.y.toFixed(1)})`);
    assert.ok(Math.abs(pixels.cbAt(x, y) - expected.cb) <= CHROMA_TOLERANCE,
      `${name}: stored Cb ${pixels.cbAt(x, y)} is not ${expected.cb.toFixed(1)}`);
    assert.ok(Math.abs(pixels.crAt(x, y) - expected.cr) <= CHROMA_TOLERANCE,
      `${name}: stored Cr ${pixels.crAt(x, y)} is not ${expected.cr.toFixed(1)}`);
  }
});

test('stored luma matches BT.709 limited range and no competing hypothesis', async (t) => {
  const {pixels} = await landscapeMaster(t);
  // Negative control. Red is the luma discriminator: four defensible-looking
  // encodes put it at 62, 54, 81 or 76. Only 62 is BT.709 limited over Rec.709
  // code values. The alternatives are all at least 8 levels away, so a +/-2
  // tolerance around the reference cannot be satisfied by the wrong matrix or the
  // wrong range.
  const code = toRec709Code([255, 0, 0]);
  const {x, y} = masterCenter(indexOf('red'));
  const stored = pixels.lumaAt(x, y);
  const hypotheses = {
    'BT.709 limited': limitedYuv(code, 'bt709').y,
    'BT.709 full': limitedYuv(code, 'bt709').y - 16 + 255 - 16 * 255 / 219,
    'BT.601 limited': limitedYuv(code, 'bt601').y,
    'BT.601 full': limitedYuv(code, 'bt601').y - 16 + 255 - 16 * 255 / 219,
  };
  const target = hypotheses['BT.709 limited'];
  assert.ok(Math.abs(stored - target) <= 2, `red stored ${stored}, expected BT.709 limited ${target.toFixed(1)}`);
  for (const [label, value] of Object.entries(hypotheses)) {
    if (label === 'BT.709 limited') continue;
    assert.ok(Math.abs(stored - value) > 4,
      `red stored ${stored} also matches ${label} (${value.toFixed(1)}); the test cannot discriminate`);
  }
  // Green and blue confirm the matrix independently: under BT.601 they would sit
  // at 145 and 41 instead of 173 and 32.
  for (const [name, hex] of [['green', 0x00ff00], ['blue', 0x0000ff]]) {
    const point = masterCenter(indexOf(name));
    const stored2 = pixels.lumaAt(point.x, point.y);
    const expected = limitedYuv(toRec709Code(rgb8(hex))).y;
    assert.ok(Math.abs(stored2 - expected) <= 2, `${name}: stored ${stored2}, expected ${expected.toFixed(1)}`);
    assert.ok(Math.abs(stored2 - limitedYuv(toRec709Code(rgb8(hex)), 'bt601').y) > 8,
      `${name}: stored ${stored2} is compatible with BT.601`);
  }
});

test('a grayscale gradient spans limited range without clipping', async (t) => {
  // A limited-range ramp rather than a full-range one, so the native keeps the
  // same range the real render has and the chain's range handling stays honest.
  const native = join(scratch, 'gradient-native.mp4');
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `nullsrc=s=${NATIVE_WIDTH}x${NATIVE_HEIGHT}:r=30`,
    '-frames:v', '1',
    '-vf', "format=rgb24,geq=r='clip(floor(255*X/(W-1)),0,255)':g='clip(floor(255*X/(W-1)),0,255)':b='clip(floor(255*X/(W-1)),0,255)'",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '0', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-x264-params', 'colorprim=bt709:transfer=iec61966-2-1', native]);
  const {base, jobId, job} = await exportWith(t, {
    render: async (renderJob) => {
      await copyFile(native, renderJob.outputLocation);
    },
  });
  assert.equal(job.status, 'done', job.error ?? '');
  const path = await download(t, base, jobId, 'gradient-master.mp4');
  const pixels = await sampleFrame(path, scratch, 'gradient');
  // The dark end must sit on limited-range black, not clip to full-range 0, and
  // the bright end on 235, not 255. That is the visible signature of correct range
  // conversion: clipping either end is what a full-range master looks like.
  const y = 540;
  const dark = pixels.lumaAt(8, y);
  assert.ok(dark >= 15 && dark <= 17, `gradient dark end stored ${dark}, expected limited black 16`);
  assert.ok(dark > 0, 'the gradient dark end was clipped to full-range black');
  // The bright end is judged over the last few columns rather than one: the ramp
  // reaches its authored 255 only at the very last native column, and Lanczos has
  // no pixel beyond it to work from, so a single sample near the edge undershoots.
  let bright = 0;
  for (const x of [1914, 1916, 1918, 1919]) bright = Math.max(bright, pixels.lumaAt(x, y));
  assert.ok(bright >= 233 && bright <= 236, `gradient bright end stored ${bright}, expected limited white 235`);
  assert.ok(bright < 255, 'the gradient bright end was clipped to full-range white');
  let previous = pixels.lumaAt(600, y);
  for (const x of [900, 1200, 1500, 1800]) {
    const value = pixels.lumaAt(x, y);
    assert.ok(value > previous, `gradient not monotonic at x=${x}: ${previous} -> ${value}`);
    previous = value;
  }
  // Midtone: the master holds the Rec.709 code value, not the sRGB one. Sampled
  // well inside the ramp so Lanczos ringing at the ends cannot reach it.
  for (const authored of [64, 128, 192]) {
    const x = Math.round(authored / 255 * 1919);
    const code = toRec709Code([authored, authored, authored])[0];
    const stored = limitedYuv([code, code, code]).y;
    assert.ok(Math.abs(pixels.lumaAt(x, y) - stored) <= 3,
      `gradient at authored ${authored}: stored ${pixels.lumaAt(x, y)}, expected ${stored.toFixed(1)} (Rec.709 code ${code})`);
  }
});

test('the cinematic lyric colours survive the conversion', async (t) => {
  const {pixels} = await landscapeMaster(t);
  // These two are the actual Task 05 preset lyric colours. Lyric text is thin
  // and high-contrast, so a matrix or transfer error shows up as a shift on
  // exactly the pixels viewers read.
  for (const [name, hex] of [['indie-rnb', 0xf1dfb5], ['hk97', 0xdfc44f]]) {
    const {x, y} = masterCenter(indexOf(name));
    const authored = rgb8(hex);
    const code = toRec709Code(authored);
    const decoded = pixels.rgbAt(x, y);
    for (let channel = 0; channel < 3; channel++) {
      assert.ok(Math.abs(decoded[channel] - code[channel]) <= 3,
        `${name}: authored ${authored} decoded as ${decoded}, expected Rec.709 code ${code}`);
    }
    const expected = limitedYuv(code);
    assert.ok(Math.abs(pixels.lumaAt(x, y) - expected.y) <= LUMA_TOLERANCE,
      `${name}: stored luma ${pixels.lumaAt(x, y)}, expected ${expected.y.toFixed(1)}`);
    // The light the lyric is drawn in must not have moved.
    for (let channel = 0; channel < 3; channel++) {
      assert.ok(Math.abs(rec709Eotf(decoded[channel] / 255) - srgbEotf(authored[channel] / 255)) <= LIGHT_TOLERANCE,
        `${name}: channel ${channel} changed light`);
    }
  }
});

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

test('a landscape export is published with the full colour contract', async (t) => {
  // The project is 16:9, so the upscale scales without padding. This is the
  // common case and the one the pixel tests above measure.
  const {video, pixels} = await landscapeMaster(t);
  assert.deepEqual([video.color_space, video.color_primaries, video.color_transfer],
    ['bt709', 'bt709', 'bt709']);
  assert.equal(video.sample_aspect_ratio, '1:1');
  // Corner pixels are padding-free background: limited-range black.
  for (const [x, y] of [[20, 20], [1900, 20], [20, 1060], [1900, 1060]]) {
    assert.ok(Math.abs(pixels.lumaAt(x, y) - 16) <= 2,
      `landscape background at ${x},${y} stored ${pixels.lumaAt(x, y)}, expected limited black 16`);
  }
});

test('a portrait export pads with limited-range black and keeps the contract', async (t) => {
  // 720x1280 scales to 608x1080 and is centred, so 656 pixels of padding are
  // added on each side. The padding is generated by the `pad` filter and must be
  // limited-range black (Y=16), not full-range black (Y=0): a full-range pad is
  // the classic way a limited-range master gets crushed blacks on display. The
  // content region still carries the converted matrix.
  const native = join(scratch, 'portrait-native.mp4');
  await writePatchNative(native, {size: '720x1280', patches: [['red', 0xff0000], ['mid-gray', 0x808080]]});
  const {base, jobId, job} = await exportWith(t, {
    value: {...project, width: 720, height: 1280},
    render: async (renderJob) => {
      await copyFile(native, renderJob.outputLocation);
    },
  });
  assert.equal(job.status, 'done', job.error ?? '');
  const path = await download(t, base, jobId, 'portrait-master.mp4');
  const video = await probeVideo(path);
  assert.equal(`${video.width}x${video.height}`, '1920x1080');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.pix_fmt, 'yuv420p');
  assert.equal(video.color_range, 'tv');
  assert.equal(video.sample_aspect_ratio, '1:1');
  assert.deepEqual([video.color_space, video.color_primaries, video.color_transfer],
    ['bt709', 'bt709', 'bt709']);
  assertStrictMasterMetadata(video);
  assert.deepEqual(await nclxBox(path), {primaries: 1, transfer: 1, matrix: 1, fullRange: 0});

  const pixels = await sampleFrame(path, scratch, 'portrait');
  // Content occupies x 656..1263. Sample well inside it, away from both seams.
  for (const x of [760, 960, 1160]) {
    assert.ok(Math.abs(pixels.lumaAt(x, 540) - 16) <= 2,
      `portrait padding-adjacent background at x=${x} stored ${pixels.lumaAt(x, 540)}`);
  }
  for (const x of [20, 300, 600, 1320, 1620, 1900]) {
    assert.ok(Math.abs(pixels.lumaAt(x, 540) - 16) <= 2,
      `portrait pad at x=${x} stored ${pixels.lumaAt(x, 540)}, expected limited black 16`);
  }
  for (const [x, y] of [[20, 20], [1900, 1060], [960, 40]]) {
    const decoded = pixels.rgbAt(x, y);
    assert.deepEqual(decoded, [0, 0, 0], `portrait background at ${x},${y} decoded as ${decoded}`);
  }
  // The red patch (grid index 0, native centre 160,90) lands inside the content
  // region after the portrait scale, and must arrive as a Rec.709 code value.
  const contentScale = 1080 / 1280;
  const redX = Math.round(656 + 160 * contentScale);
  const redY = Math.round(90 * contentScale);
  const redCode = toRec709Code([255, 0, 0]);
  const red = pixels.rgbAt(redX, redY);
  for (let channel = 0; channel < 3; channel++) {
    assert.ok(Math.abs(red[channel] - redCode[channel]) <= 4,
      `portrait red patch at ${redX},${redY} decoded as ${red}, expected ${redCode}`);
  }
  // The mid-gray patch (grid index 1, native centre 480,90) proves the transfer
  // conversion ran on the padded geometry too, not just the landscape one.
  const grayX = Math.round(656 + 480 * contentScale);
  const grayY = Math.round(90 * contentScale);
  assert.ok(Math.abs(pixels.rgbAt(grayX, grayY)[0] - 115) <= 3,
    `portrait mid gray at ${grayX},${grayY} decoded as ${pixels.rgbAt(grayX, grayY)[0]}, expected 115`);
});

// ---------------------------------------------------------------------------
// Publication gate
// ---------------------------------------------------------------------------

test('labelled but unconverted pixels pass the gate, so the pixel reference is what catches them', async (t) => {
  // The metadata-only failure mode, built on purpose. Same geometry, same range
  // and matrix conversion, same bt709 declaration everywhere — but no transfer
  // conversion, so the file holds sRGB values under a Rec.709 label.
  //
  // It passes strict validation. That is not a hole to paper over: metadata
  // cannot detect a pixel defect, which is why this file measures pixels as well
  // as tags. The assertion below is that the pixel reference rejects it by a wide
  // margin, so a regression that drops the conversion cannot slip through the
  // suite even though it slips through the gate.
  const source = join(scratch, 'patch-native.mp4');
  await writePatchNative(source);
  const labelOnly = join(scratch, 'label-only.mp4');
  // Drop the two RGB filters and nothing else. A regex will not do it: the lutrgb
  // expressions contain commas of their own. Splice on the unambiguous filter
  // boundaries instead, and assert the result still carries the matrix anchor and
  // the declaration, so the control cannot be mistaken for a broken chain.
  const production = upscaleVideoFilter({});
  const from = production.indexOf(',format=gbrp,');
  const to = production.indexOf(',format=yuv420p,', from);
  assert.ok(from > 0 && to > from, 'the production chain no longer has the expected shape');
  const withoutTransfer = production.slice(0, from) + production.slice(to);
  assert.ok(!withoutTransfer.includes('lutrgb'), 'the control must not convert the transfer');
  assert.ok(withoutTransfer.includes('out_color_matrix=bt709') && withoutTransfer.includes('setparams'),
    'the control must keep the matrix anchor and the declaration');
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', source,
    '-vf', withoutTransfer, '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast',
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709',
    '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-x264-params', 'colormatrix=bt709:colorprim=bt709:transfer=bt709', labelOnly]);

  const video = await probeVideo(labelOnly);
  assertStrictMasterMetadata(video);
  await assertIs1080Master(labelOnly, {fps: 30, frames: 1}, {strict: true});
  assert.deepEqual(await nclxBox(labelOnly), {primaries: 1, transfer: 1, matrix: 1, fullRange: 0});

  const pixels = await sampleFrame(labelOnly, scratch, 'label-only');
  const mid = masterCenter(indexOf('mid-gray'));
  const stored = pixels.rgbAt(mid.x, mid.y)[0];
  assert.ok(Math.abs(stored - 128) <= 3,
    `the control should hold sRGB mid gray 128, got ${stored}`);
  const converted = toRec709Code([128, 128, 128])[0];
  assert.ok(Math.abs(stored - converted) > 8,
    `the control is not distinguishable from a converted master (${stored} vs ${converted})`);
});

test('a candidate that signals only the matrix cannot be published', async (t) => {
  // The original defect, reproduced end to end. A native that declares nothing is
  // upscaled with only the generic -color_* options and no -x264-params, so the
  // build drops the signalling and the master arrives with no usable declaration.
  // Lenient validation accepted exactly this; strict validation must not.
  const source = join(scratch, 'gate-source.mp4');
  await writeBareNative(source);
  const stripped = join(scratch, 'stripped.mp4');
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', source,
    '-vf', 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv:out_color_matrix=bt709,format=yuv420p,setsar=1',
    '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-f', 'mp4', stripped]);
  const video = await probeVideo(stripped);
  // Sanity: the fixture really is the mis-tagged candidate, not a good master.
  assert.equal(video.color_range, 'tv');
  assert.equal(video.sample_aspect_ratio, '1:1');
  assert.ok(isUnspecified(video.color_primaries), `primaries: ${video.color_primaries}`);
  assert.ok(isUnspecified(video.color_transfer), `transfer: ${video.color_transfer}`);
  assert.equal(await nclxBox(stripped), null, 'the candidate must carry no colr box to fall back on');

  // Lenient validation still passes it -- that is precisely the hole Task 06
  // closed and Task 07 activated.
  await assertIs1080Master(stripped, {fps: 30, frames: 1});
  await assert.rejects(assertIs1080Master(stripped, {fps: 30, frames: 1}, {strict: true}),
    /primaries/i);
  assert.throws(() => assertStrictMasterMetadata(video), /primaries/i);
});

test('an incorrectly tagged candidate cannot be published through the server', async (t) => {
  // The same defect through the real export path. setparams is the only thing
  // that carries the declaration into the container's colr box, so a build that
  // loses it — by dropping the filter tail or the encoder arguments — yields a
  // master whose pixels are converted but whose file says nothing. The job must
  // fail and publish nothing; a master that cannot be described cannot be shipped.
  const native = join(scratch, 'gate-native.mp4');
  await writeBareNative(native);
  const dropped = new Set(['-color_primaries', '-color_trc', '-colorspace', '-color_range', '-x264-params']);
  const base = await studio(t, {
    render: async (renderJob) => {
      await copyFile(native, renderJob.outputLocation);
    },
    masterHooks: {
      runProcess: (command, args, options) => {
        if (command !== 'ffmpeg' || !args.includes('-x264-params')) return runProcess(command, args, options);
        const kept = [];
        for (let index = 0; index < args.length; index++) {
          if (args[index] === '-vf') {
            kept.push(args[index], args[++index].replace(/,setparams=[^,]*/, ''));
            continue;
          }
          if (dropped.has(args[index])) { index++; continue; }
          kept.push(args[index]);
        }
        return runProcess(command, kept, options);
      },
    },
  });
  const data = new FormData();
  data.set('project', JSON.stringify(project));
  const jobId = (await (await fetch(`${base}/api/render`, {method: 'POST', body: data})).json()).jobId;
  let job = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status !== 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(job.status, 'failed', job.error ?? '');
  assert.match(job.error ?? '', /missing its|primaries|transfer|bt709/i);
  // Nothing was published: the temporary master is removed and the export is
  // not downloadable.
  assert.notEqual((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 200);
});
