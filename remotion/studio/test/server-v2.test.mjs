import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { cloneTemplateStyle } from '../style-templates.mjs';
import { assertIs1080Master, probeAudioCodec, startStudioServer } from '../server.mjs';

// Pin TMPDIR to a non-hidden path so Express sendFile serves downloads cleanly.
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-v2-server-');

const exec = promisify(execFile);
const mockMp4s = new Map();
const mockAudioMp4s = new Map();

async function makeMockMp4(frames = 30) {
  if (mockMp4s.has(frames)) return mockMp4s.get(frames);
  const tmp = join(tmpdir(), `v2-mock-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:size=320x180:rate=30',
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, { force: true });
  mockMp4s.set(frames, bytes);
  return bytes;
}

async function makeMockMp4WithAudio(frames = 30) {
  if (mockAudioMp4s.has(frames)) return mockAudioMp4s.get(frames);
  const tmp = join(tmpdir(), `v2-mock-a-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=black:size=320x180:rate=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-frames:v', String(frames), '-t', String(frames / 30),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, { force: true });
  mockAudioMp4s.set(frames, bytes);
  return bytes;
}

async function makeSyntheticWav(seconds = 1.5) {
  const tmp = join(tmpdir(), `v2-wav-${randomUUID()}.wav`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', String(seconds), '-ac', '2', '-f', 'wav', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, { force: true });
  return bytes;
}

async function makeSyntheticClipMp4(frames = 30) {
  return makeMockMp4(frames);
}

const mockRender = async ({ outputLocation, frameRange, inputProps }) => {
  const frames = frameRange
    ? frameRange[1] - frameRange[0] + 1
    : inputProps?.project?.durationInFrames ?? 30;
  const bytes = inputProps?.audioSrc
    ? await makeMockMp4WithAudio(frames)
    : await makeMockMp4(frames);
  await writeFile(outputLocation, bytes);
};

async function startServer(t, extraOptions = {}) {
  let seenJob = null;
  const server = await startStudioServer({
    port: 0,
    render: async (job) => {
      seenJob = job;
      await mockRender(job);
    },
    ...extraOptions,
  });
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  });
  const { address, port } = server.address();
  return { base: `http://${address}:${port}`, getSeenJob: () => seenJob };
}

function makeV2Project({
  templateId = 'indie-rnb',
  width = 720,
  height = 1280,
  durationInFrames = 30,
  cues = [{ text: 'Hello world', start: 0, words: [{ text: 'Hello', start: 0 }, { text: 'world', start: 0.3 }] }],
  ...rest
} = {}) {
  return {
    version: 2,
    width,
    height,
    durationInFrames,
    style: cloneTemplateStyle(templateId),
    cues,
    ...rest,
  };
}

function multipart(projectPayload, { audioBytes, clips } = {}) {
  const fd = new FormData();
  fd.set('project', typeof projectPayload === 'string' ? projectPayload : JSON.stringify(projectPayload));
  if (audioBytes) {
    fd.set('audio', new File([audioBytes], 'song.wav', { type: 'audio/wav' }));
  }
  if (clips) {
    for (const [id, bytes] of Object.entries(clips)) {
      fd.set(`clip-${id}`, new File([bytes], `${id}.mp4`, { type: 'video/mp4' }));
    }
  }
  return fd;
}

async function runExport(base, body) {
  const postRes = await fetch(`${base}/api/render`, {
    method: 'POST',
    body,
    headers: { Origin: base },
  });
  assert.equal(postRes.status, 202);
  const { jobId } = await postRes.json();

  let job;
  for (let i = 0; i < 250; i++) {
    job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status === 'done') break;
    assert.equal(job.status, 'running', `unexpected job status: ${job.status} (${job.error})`);
    await delay(20);
  }
  assert.equal(job?.status, 'done');

  const fileRes = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(fileRes.status, 200);
  const bytes = Buffer.from(await fileRes.arrayBuffer());

  // Single-use download: second fetch must return 404.
  const secondRes = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(secondRes.status, 404);
  return { jobId, job, bytes };
}

async function assertStrictMasterBytes(bytes, expected) {
  const tmp = join(tmpdir(), `v2-assert-${randomUUID()}.mp4`);
  await writeFile(tmp, bytes);
  try {
    await assertIs1080Master(tmp, expected, { strict: true });
    const codec = await probeAudioCodec(tmp);
    assert.equal(Boolean(codec), Boolean(expected.audio));
  } finally {
    await rm(tmp, { force: true });
  }
}

test('POST /api/render accepts canonical V2 payloads (portrait & landscape, audio & silent) with strict BT.709 master output', async (t) => {
  const { base, getSeenJob } = await startServer(t);
  const wav = await makeSyntheticWav(1.0);

  // Portrait native V2 with audio and per-cue styleOverride
  const portrait = makeV2Project({
    templateId: 'indie-rnb',
    width: 720,
    height: 1280,
    durationInFrames: 30,
    cues: [
      {
        text: 'Một đêm mưa rơi',
        start: 0,
        words: [
          { text: 'Một', start: 0 },
          { text: 'đêm', start: 0.2 },
          { text: 'mưa', start: 0.4 },
          { text: 'rơi', start: 0.6 },
        ],
        styleOverride: { effects: { continuous: { id: 'hold-drift', amountEm: -0.18 } } },
      },
    ],
  });
  const res1 = await runExport(base, multipart(portrait, { audioBytes: wav }));
  assert.equal(getSeenJob().inputProps.project.version, 2);
  await assertStrictMasterBytes(res1.bytes, { fps: 30, frames: 30, duration: 1, audio: true });

  // Landscape native V2 silent with renderRange
  const landscape = makeV2Project({
    templateId: 'hk97',
    width: 1280,
    height: 720,
    durationInFrames: 60,
    renderRange: { startFrame: 10, endFrame: 40 },
  });
  const res2 = await runExport(base, multipart(landscape));
  assert.deepEqual(getSeenJob().frameRange, [10, 39]);
  await assertStrictMasterBytes(res2.bytes, { fps: 30, frames: 30, duration: 1, audio: false });
});

test('POST /api/render clips videoTrack cues only when V2 style.strategy is web-match', async (t) => {
  const { base, getSeenJob } = await startServer(t);
  const clipBytes = await makeSyntheticClipMp4(30);
  const videoTrack = [
    { id: 'clip1', mediaId: 'm1', name: 'c.mp4', sourceFrames: 60, inFrame: 0, outFrame: 30, muted: true },
  ];
  const twoCues = [
    { text: 'First line', start: 0, words: [{ text: 'First', start: 0 }, { text: 'line', start: 0.2 }] },
    { text: 'Past track', start: 1.5, words: [{ text: 'Past', start: 1.5 }, { text: 'track', start: 1.7 }] },
  ];

  // Native V2 with videoTrack (30 frames) keeps second cue past track edge.
  const nativeProj = makeV2Project({
    templateId: 'aurora',
    durationInFrames: 90,
    videoTrack,
    cues: twoCues,
  });
  await runExport(base, multipart(nativeProj, { clips: { m1: clipBytes } }));
  assert.equal(getSeenJob().inputProps.project.durationInFrames, 30);
  assert.equal(getSeenJob().inputProps.project.cues.length, 2);

  // Web Match V2 with videoTrack (30 frames) clips cues to track duration (1.0s).
  const webMatchProj = makeV2Project({
    templateId: 'web-match',
    durationInFrames: 90,
    videoTrack,
    cues: twoCues,
  });
  await runExport(base, multipart(webMatchProj, { clips: { m1: clipBytes } }));
  assert.equal(getSeenJob().inputProps.project.durationInFrames, 30);
  assert.equal(getSeenJob().inputProps.project.cues.length, 1);
  assert.equal(getSeenJob().inputProps.project.cues[0].text, 'First line');
});

test('POST /api/render strictly rejects malformed V2 payloads without falling back to V1 and rejects invalid versions', async (t) => {
  const { base } = await startServer(t);

  // 1. Malformed V2 with valid V1-looking `effect` attached -> MUST reject 400 (ZERO V1 fallback).
  const malformedWithV1Effect = {
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 30,
    effect: { preset: 'classic', font: 'serif', size: 1, color: '#ffffff', accent: '#f0b15c', entry: 0.28, stagger: 0 },
    style: cloneTemplateStyle('classic'),
    cues: [
      {
        text: 'Bad cue',
        start: 0,
        words: [{ text: 'Bad', start: 0 }, { text: 'cue', start: 0.2 }],
        styleOverride: { stage: { id: 'whisper-stack' } },
      },
    ],
  };
  const r1 = await fetch(`${base}/api/render`, {
    method: 'POST',
    body: multipart(malformedWithV1Effect),
    headers: { Origin: base },
  });
  assert.equal(r1.status, 400);

  // 2. V2 missing style -> 400
  const missingStyle = {
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 30,
    cues: [{ text: 'Hello', start: 0, words: [{ text: 'Hello', start: 0 }] }],
  };
  const r2 = await fetch(`${base}/api/render`, {
    method: 'POST',
    body: multipart(missingStyle),
    headers: { Origin: base },
  });
  assert.equal(r2.status, 400);

  // 3. Unsupported explicit versions -> 400
  for (const badVersion of [0, 3, '2', null]) {
    const r = await fetch(`${base}/api/render`, {
      method: 'POST',
      body: multipart({
        version: badVersion,
        width: 720,
        height: 1280,
        durationInFrames: 30,
        cues: [{ text: 'Hello', start: 0, words: [{ text: 'Hello', start: 0 }] }],
      }),
      headers: { Origin: base },
    });
    assert.equal(r.status, 400, `version ${String(badVersion)} must fail with 400`);
  }

  // 4. V1 with version: 1 and version: undefined continue to pass cleanly.
  for (const v1Version of [undefined, 1]) {
    const v1Payload = {
      ...(v1Version !== undefined ? { version: v1Version } : {}),
      width: 720,
      height: 1280,
      durationInFrames: 30,
      cues: [{ text: 'Hello', start: 0, words: [{ text: 'Hello', start: 0 }] }],
    };
    const ok = await runExport(base, multipart(v1Payload));
    await assertStrictMasterBytes(ok.bytes, { fps: 30, frames: 30, duration: 1, audio: false });
  }
});
