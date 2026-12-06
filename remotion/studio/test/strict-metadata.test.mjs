// Round 5B Task 06 (R4.3): the strict master metadata contract.
// The final Studio master must declare, explicitly and completely: limited-range
// yuv420p H.264 in a 1920x1080 MP4, BT.709 color matrix, BT.709 primaries and
// BT.709 transfer characteristic, and a square sample aspect ratio. Missing or
// unknown required metadata is rejected, never silently accepted.
//
// The strict contract ships behind `assertIs1080Master(file, expected, {strict: true})`
// plus the pure `assertStrictMasterMetadata(videoStream)` helper. Production
// validation stays on the existing (lenient) path until Task 07 fixes color
// conversion and signaling and activates the strict contract — several tests
// below deliberately assert BOTH modes on the same fixture to prove the gate.
//
// Run from remotion/: node --test studio/test/strict-metadata.test.mjs
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {after, before, test} from 'node:test';
import * as serverModule from '../server.mjs';

const {assertIs1080Master} = serverModule;
// Undefined until Task 06 implements it; every synthetic-contract test below
// fails individually (RED) instead of the whole file failing to link.
const assertStrictMasterMetadata = serverModule.assertStrictMasterMetadata;

const exec = promisify(execFile);
const EXPECTED = {fps: 30, frames: 3, duration: 0.1};

// A complete, strictly valid ffprobe video stream object (field values as
// ffprobe reports them: strings, bt709 tags, explicit square SAR).
const videoStream = (overrides = {}) => ({
  codec_name: 'h264',
  codec_type: 'video',
  width: '1920',
  height: '1080',
  pix_fmt: 'yuv420p',
  color_range: 'tv',
  color_space: 'bt709',
  color_primaries: 'bt709',
  color_transfer: 'bt709',
  sample_aspect_ratio: '1:1',
  avg_frame_rate: '30/1',
  nb_read_frames: '3',
  duration: '0.100000',
  ...overrides,
});
const withoutKey = (key) => {
  const stream = videoStream();
  delete stream[key];
  return stream;
};

// ---- Synthetic edge cases (cannot all be generated reliably as real files) ----

test('the strict contract is exported as a pure helper', () => {
  assert.equal(typeof assertStrictMasterMetadata, 'function');
});

test('A: the strict contract accepts a complete limited-range BT.709 stream', () => {
  assertStrictMasterMetadata(videoStream());
  // ffprobe's alternate separator spelling and a 2:2 stored ratio are square.
  assertStrictMasterMetadata(videoStream({sample_aspect_ratio: '1/1'}));
  assertStrictMasterMetadata(videoStream({sample_aspect_ratio: '4:4'}));
});

test('B: the strict contract rejects a wrong color matrix', async () => {
  for (const matrix of ['smpte170m', 'bt2020nc', 'unknown', 'N/A', null]) {
    await assert.rejects(
      async () => assertStrictMasterMetadata(videoStream({color_space: matrix})),
      /color matrix/,
      `matrix=${matrix}`,
    );
  }
});

test('B: the strict contract rejects a missing color matrix', async () => {
  await assert.rejects(async () => assertStrictMasterMetadata(withoutKey('color_space')), /color matrix/);
});

test('C: the strict contract rejects wrong or missing color primaries', async () => {
  for (const primaries of ['smpte170m', 'bt2020', 'unknown', 'N/A', null]) {
    await assert.rejects(
      async () => assertStrictMasterMetadata(videoStream({color_primaries: primaries})),
      /color primaries/,
      `primaries=${primaries}`,
    );
  }
  await assert.rejects(async () => assertStrictMasterMetadata(withoutKey('color_primaries')), /color primaries/);
});

test('D: the strict contract rejects a non-BT.709 transfer characteristic', async () => {
  // iec61966-2-1 is the sRGB transfer the production defect currently signals.
  for (const transfer of ['iec61966-2-1', 'smpte170m', 'st2084', 'unknown', 'N/A', null]) {
    await assert.rejects(
      async () => assertStrictMasterMetadata(videoStream({color_transfer: transfer})),
      /transfer characteristic/,
      `transfer=${transfer}`,
    );
  }
});

test('D: the strict contract rejects a missing transfer characteristic', async () => {
  await assert.rejects(async () => assertStrictMasterMetadata(withoutKey('color_transfer')), /transfer characteristic/);
});

test('E: the strict contract rejects a non-square sample aspect ratio', async () => {
  for (const sar of ['2:1', '1:2', '16:9', '4096:4095' ]) {
    await assert.rejects(
      async () => assertStrictMasterMetadata(videoStream({sample_aspect_ratio: sar})),
      /square pixels|sample aspect ratio/,
      `sar=${sar}`,
    );
  }
});

test('E: the strict contract rejects a missing, unspecified or malformed SAR', async () => {
  // ffprobe reports 0:1 for "unspecified" and omits the key entirely when the
  // container carries no aspect ratio; neither may pass as square.
  // An explicit undefined value must be treated exactly like a missing key.
  for (const sar of [undefined, null, 'N/A', '0:1', '0:0', 'garbage', '1:', ':1', '1:2:3']) {
    await assert.rejects(
      async () => assertStrictMasterMetadata(videoStream({sample_aspect_ratio: sar})),
      /sample aspect ratio|square pixels/,
      `sar=${sar}`,
    );
  }
  await assert.rejects(async () => assertStrictMasterMetadata(withoutKey('sample_aspect_ratio')), /sample aspect ratio/);
});

test('I: strict rejection errors identify the failed field and status 422', async () => {
  const cases = [
    [videoStream({color_space: 'smpte170m'}), /color matrix/, [/transfer characteristic/, /color primaries/]],
    [videoStream({color_primaries: 'smpte170m'}), /color primaries/, [/transfer characteristic/, /color matrix/]],
    [videoStream({color_transfer: 'iec61966-2-1'}), /transfer characteristic/, [/color matrix/, /color primaries/]],
    [videoStream({sample_aspect_ratio: '2:1'}), /square pixels|sample aspect ratio/, [/color matrix/, /color primaries/, /transfer characteristic/]],
  ];
  for (const [stream, matches, notThese] of cases) {
    await assert.rejects(async () => assertStrictMasterMetadata(stream), (error) => {
      assert.equal(error.status, 422);
      assert.match(error.message, matches);
      for (const other of notThese) assert.doesNotMatch(error.message, other);
      return true;
    });
  }
});

// ---- Real encoded FFmpeg fixtures ----
// Every fixture is a real H.264 encode. Note for this FFmpeg generation: the
// generic -color_primaries/-color_trc output options do NOT reach the x264 VUI,
// so precise signaling goes through -x264-params (colorprim/transfer/colormatrix).
// `transfer=srgb` is not a valid x264 keyword — the sRGB characteristic is
// spelled `iec61966-2-1`. `range=` inside -x264-params also fails to parse here;
// -color_range tv is passed separately and does propagate.

const BT709_X264 = 'colorprim=bt709:transfer=bt709:colormatrix=bt709';
let dir;
async function encodeMaster(file, {
  size = '1920x1080', frames = 3, audio = false, pix = 'yuv420p', codec = 'libx264',
  x264params, setsar = '1', colorRange = 'tv', colorspace, color = '0x101010',
} = {}) {
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=${color}:size=${size}:rate=30`,
  ];
  if (audio) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${frames / 30}`);
  }
  args.push(
    '-frames:v', String(frames),
    '-vf', `setsar=${setsar},format=${pix}`,
    '-c:v', codec, '-pix_fmt', pix,
  );
  if (codec === 'libx264') {
    args.push('-preset', 'veryfast');
    if (x264params) args.push('-x264-params', x264params);
  }
  if (colorRange) args.push('-color_range', colorRange);
  // Note: this x264 generation only signals the range in the VUI when a color
  // matrix is present, so -color_range tv alone yields color_range=unknown.
  if (colorspace) args.push('-colorspace', colorspace);
  if (audio) args.push('-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-ar', '48000', '-shortest');
  args.push('-movflags', '+faststart', file);
  await exec('ffmpeg', args);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'remain-strict-meta-'));
  await encodeMaster(join(dir, 'complete.mp4'), {x264params: BT709_X264, audio: true});
  await encodeMaster(join(dir, 'silent.mp4'), {x264params: BT709_X264});
  await encodeMaster(join(dir, 'matrix-smpte.mp4'), {x264params: 'colorprim=bt709:transfer=bt709:colormatrix=smpte170m'});
  await encodeMaster(join(dir, 'primaries-smpte.mp4'), {x264params: 'colorprim=smpte170m:transfer=bt709:colormatrix=bt709'});
  await encodeMaster(join(dir, 'transfer-srgb.mp4'), {x264params: 'colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709'});
  // What the production upscale command signals on an FFmpeg generation where
  // -color_primaries/-color_trc do not reach the bitstream: -color_range tv
  // and -colorspace bt709 land, primaries/transfer stay unspecified.
  await encodeMaster(join(dir, 'range-matrix-only.mp4'), {colorspace: 'bt709'});
  await encodeMaster(join(dir, 'sar-wide.mp4'), {x264params: BT709_X264, setsar: '2'});
  await encodeMaster(join(dir, 'fullrange.mp4'), {pix: 'yuvj420p', colorRange: 'pc'});
  await encodeMaster(join(dir, 'mpeg4.mp4'), {codec: 'mpeg4'});
});
after(async () => {
  await rm(dir, {recursive: true, force: true});
});
const fixture = (name) => join(dir, name);

test('A: a real complete BT.709 master with explicit SAR 1:1 passes the strict contract', async () => {
  await assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: true}, {strict: true});
  await assertIs1080Master(fixture('silent.mp4'), {...EXPECTED, audio: false}, {strict: true});
});

test('B: a real smpte170m master fails strict but passes the current lenient production check', async () => {
  // Reviewer finding 1: this exact file passed validation before Task 06. The
  // lenient assertion documents that production behavior is unchanged; the
  // strict assertion proves the new contract rejects it.
  await assertIs1080Master(fixture('matrix-smpte.mp4'), {...EXPECTED, audio: false});
  await assert.rejects(
    () => assertIs1080Master(fixture('matrix-smpte.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /color matrix/,
  );
});

test('C: a real non-BT.709 primaries master fails the strict contract', async () => {
  await assert.rejects(
    () => assertIs1080Master(fixture('primaries-smpte.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /color primaries/,
  );
});

test('D: a real sRGB-transfer master fails the strict contract (the known production defect)', async () => {
  // Reviewer finding 2: real masters signal the sRGB transfer characteristic.
  // Lenient mode still accepts it — production cannot enforce transfer until
  // Task 07 corrects conversion AND signaling.
  await assertIs1080Master(fixture('transfer-srgb.mp4'), {...EXPECTED, audio: false});
  await assert.rejects(
    () => assertIs1080Master(fixture('transfer-srgb.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /transfer characteristic/,
  );
});

test('missing color metadata fails strict while lenient mode still accepts it', async () => {
  // On this FFmpeg generation the production upscale signals matrix bt709 but
  // leaves primaries/transfer unspecified. Lenient mode must keep accepting
  // such masters (otherwise Task 06 would break every real export); strict
  // mode must reject the unspecified fields with field-identifying errors.
  await assertIs1080Master(fixture('range-matrix-only.mp4'), {...EXPECTED, audio: false});
  await assert.rejects(
    () => assertIs1080Master(fixture('range-matrix-only.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /color primaries|transfer characteristic/,
  );
});

test('E: a real non-square-SAR master fails both modes', async () => {
  const rejectsSquare = /square pixels|sample aspect ratio/;
  await assert.rejects(() => assertIs1080Master(fixture('sar-wide.mp4'), EXPECTED), rejectsSquare);
  await assert.rejects(() => assertIs1080Master(fixture('sar-wide.mp4'), EXPECTED, {strict: true}), rejectsSquare);
});

test('F: strict mode preserves pixel-format, range and codec rejections', async () => {
  await assert.rejects(
    () => assertIs1080Master(fixture('fullrange.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /yuv420p|limited/i,
  );
  await assert.rejects(
    () => assertIs1080Master(fixture('mpeg4.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /H\.264/,
  );
});

test('G: strict mode preserves frame-count, duration and FPS validation', async () => {
  await assert.rejects(
    () => assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: true, frames: 30}, {strict: true}),
    /frame count/,
  );
  await assert.rejects(
    () => assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: true, duration: 2}, {strict: true}),
    /duration/,
  );
  await assert.rejects(
    () => assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: true, fps: 60}, {strict: true}),
    /frame rate/,
  );
});

test('H: strict mode preserves expected-audio validation', async () => {
  await assert.rejects(
    () => assertIs1080Master(fixture('silent.mp4'), {...EXPECTED, audio: true}, {strict: true}),
    /AAC/,
  );
  await assert.rejects(
    () => assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: false}, {strict: true}),
    /unexpected audio/,
  );
});

test('I: real strict rejections identify the failed field', async () => {
  await assert.rejects(
    () => assertIs1080Master(fixture('matrix-smpte.mp4'), EXPECTED, {strict: true}),
    (error) => {
      assert.equal(error.status, 422);
      assert.match(error.message, /color matrix/);
      assert.doesNotMatch(error.message, /color primaries|transfer characteristic/);
      return true;
    },
  );
});

test('lenient mode is unchanged: complete, silent and SAR fixtures behave as before', async () => {
  // Regression guard for the production path while strict mode is inactive.
  await assertIs1080Master(fixture('complete.mp4'), {...EXPECTED, audio: true});
  await assertIs1080Master(fixture('silent.mp4'), {...EXPECTED, audio: false});
  await assertIs1080Master(fixture('transfer-srgb.mp4'), {...EXPECTED, audio: false});
  await assertIs1080Master(fixture('range-matrix-only.mp4'), {...EXPECTED, audio: false});
});