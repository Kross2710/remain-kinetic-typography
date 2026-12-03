// P2.2 and P2.3: cancellation cannot publish, and the master is validated
// before an atomic rename. Run from remotion/: node --test studio/test/master.test.mjs
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {chmod, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import test from 'node:test';
import {assertIs1080Master, probeAudioCodec} from '../server.mjs';

const exec = promisify(execFile);
const project = {
  width: 1280, height: 720, durationInFrames: 3,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
};
const wide = {width: 1280, height: 720};

async function ffmpeg(args) {
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
}
async function encode(path, {size = '320x180', frames = 3, pix = 'yuv420p', range, audio = false, codec = 'libx264', vf} = {}) {
  await ffmpeg([
    '-f', 'lavfi', '-i', `color=c=0x101010:size=${size}:rate=30`,
    ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'] : []),
    '-frames:v', String(frames),
    ...(vf ? ['-vf', vf] : []),
    '-c:v', codec, '-preset', 'veryfast', '-pix_fmt', pix,
    ...(range ? ['-color_range', range] : []),
    ...(audio ? ['-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-ar', '48000', '-shortest'] : []),
    path,
  ]);
}
async function probe(path) {
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_name,codec_type,width,height,pix_fmt,color_range,nb_read_frames,duration:format=format_name,duration',
    '-count_frames', '-of', 'json', path]);
  return JSON.parse(stdout);
}

test('master validation rejects a bad file and accepts limited-range H.264', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-master-'));
  const good = join(dir, 'good.mp4');
  const silent = join(dir, 'silent.mp4');
  const mpeg4 = join(dir, 'mpeg4.mp4');
  const full = join(dir, 'full.mp4');
  const wideSar = join(dir, 'sar.mp4');
  const truncated = join(dir, 'truncated.mp4');
  try {
    await encode(good, {size: '1920x1080', range: 'tv', audio: true, vf: 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await encode(silent, {size: '1920x1080', range: 'tv', vf: 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await encode(mpeg4, {size: '1920x1080', codec: 'mpeg4'});
    await encode(full, {size: '1920x1080', pix: 'yuvj420p', range: 'pc'});
    await encode(wideSar, {size: '1920x1080', range: 'tv', vf: 'setsar=2,scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await writeFile(truncated, (await readFile(good)).subarray(0, 400));
    await assertIs1080Master(good, {fps: 30, frames: 3, duration: 0.1, audio: true});
    await assertIs1080Master(silent, {fps: 30, frames: 3, duration: 0.1, audio: false});
    await assert.rejects(assertIs1080Master(mpeg4), /H\.264/);
    await assert.rejects(assertIs1080Master(full), /yuv420p|color range|limited/i);
    await assert.rejects(assertIs1080Master(wideSar), /square pixels/);
    await assert.rejects(assertIs1080Master(truncated), /could not be read|H\.264|MP4/i);
    await assert.rejects(assertIs1080Master(silent, {audio: true}), /AAC/);
    await assert.rejects(assertIs1080Master(good, {audio: false}), /unexpected audio/i);
    await assert.rejects(assertIs1080Master(good, {frames: 30}), /frame count/);
    await assert.rejects(assertIs1080Master(good, {duration: 2}), /duration/);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(probeAudioCodec(good, {signal: controller.signal}));
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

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
function form(value = project) {
  const data = new FormData();
  data.set('project', JSON.stringify(value));
  return data;
}
async function startJob(base, value = project) {
  const response = await fetch(`${base}/api/render`, {method: 'POST', body: form(value)});
  assert.equal(response.status, 202, await response.clone().text());
  return (await response.json()).jobId;
}
async function cancel(base, jobId) {
  return fetch(`${base}/api/render/jobs/${jobId}/cancel`, {method: 'POST', headers: {Origin: base}});
}
async function waitForSlot(base) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${base}/api/render`, {method: 'POST', body: form()});
    if (response.status === 202) return (await response.json()).jobId;
    await response.json();
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('The render slot was not released');
}
async function waitFor(base, jobId, status) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status === status) return job;
    if (job.status !== 'running') assert.fail(`Job settled as ${job.status}: ${job.error ?? ''}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Job never reached ${status}`);
}
function hold(stageName) {
  let release;
  const ready = Promise.withResolvers();
  const gate = new Promise((resolve) => { release = resolve; });
  return {
    ready: ready.promise,
    release,
    async onStage(stage, ctx) {
      if (stage !== stageName) return;
      ready.resolve(ctx);
      await gate;
      ctx.signal.throwIfAborted();
    },
  };
}
async function writeNative(job) {
  await encode(job.outputLocation, {frames: job.inputProps.project.durationInFrames});
}

test('accepted cancellation never publishes, at each lifecycle gate', async (t) => {
  const queued = Promise.withResolvers();
  const queuedGate = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    queued.resolve();
    await queuedGate.promise;
    job.signal.throwIfAborted();
    await writeNative(job);
  }});
  const queuedId = await startJob(base);
  const queuedCancel = await cancel(base, queuedId);
  assert.equal(queuedCancel.status, 200);
  assert.equal((await queuedCancel.json()).status, 'cancelling');
  queuedGate.resolve();
  assert.equal((await waitFor(base, queuedId, 'cancelled')).error, undefined);
  assert.equal((await fetch(`${base}/api/render/jobs/${queuedId}/file`)).status, 409);

  const rendering = Promise.withResolvers();
  const renderingGate = Promise.withResolvers();
  const baseRender = await studio(t, {render: async (job) => {
    rendering.resolve();
    await renderingGate.promise;
    job.signal.throwIfAborted();
    await writeNative(job);
  }});
  const renderId = await startJob(baseRender);
  await rendering.promise;
  const first = await cancel(baseRender, renderId);
  const second = await cancel(baseRender, renderId);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  renderingGate.resolve();
  await waitFor(baseRender, renderId, 'cancelled');
  assert.ok(await waitForSlot(baseRender), 'the render slot is released after cancel');

  for (const stage of ['probe-audio', 'upscale', 'validate', 'before-publish']) {
    const held = hold(stage);
    const server = await studio(t, {
      render: writeNative,
      masterHooks: {onStage: held.onStage},
    });
    const jobId = await startJob(server);
    await held.ready;
    const response = await cancel(server, jobId);
    assert.equal(response.status, 200, stage);
    held.release();
    await waitFor(server, jobId, 'cancelled');
    assert.equal((await fetch(`${server}/api/render/jobs/${jobId}/file`)).status, 409, stage);
    assert.ok(await waitForSlot(server), `${stage} releases the render slot`);
  }
});

test('cancellation after the publication claim is rejected and the master stays done', async (t) => {
  let jobId;
  let sawClaim = false;
  const base = await studio(t, {
    render: writeNative,
    masterHooks: {onStage: async (stage) => {
      if (stage !== 'committed') return;
      sawClaim = true;
      const response = await cancel(base, jobId);
      assert.equal(response.status, 409);
      await response.json();
    }},
  });
  jobId = await startJob(base);
  await waitFor(base, jobId, 'done');
  assert.equal(sawClaim, true);
  const late = await cancel(base, jobId);
  assert.equal(late.status, 409);
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(file.status, 200);
  const bytes = Buffer.from(await file.arrayBuffer());
  const path = join(tmpdir(), `remain-published-${jobId}.mp4`);
  await writeFile(path, bytes);
  try {
    const info = await probe(path);
    const video = info.streams.find((stream) => stream.codec_type === 'video');
    assert.equal(video.codec_name, 'h264');
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.equal(video.color_range, 'tv');
    assert.equal(Number(video.width), 1920);
    assert.equal(Number(video.height), 1080);
    assert.equal(Number(video.nb_read_frames), 3);
    assert.equal(info.streams.some((stream) => stream.codec_type === 'audio'), false);
  } finally {
    await rm(path, {force: true});
  }
});

test('a failed promotion keeps the native file and does not publish', async (t) => {
  let native;
  const base = await studio(t, {
    render: async (job) => {
      await writeNative(job);
      native = await readFile(job.outputLocation);
    },
    masterHooks: {onStage: async (stage, ctx) => {
      if (stage !== 'committed') return;
      assert.deepEqual(await readFile(ctx.input), native);
      throw new Error('rename failed');
    }},
  });
  const jobId = await startJob(base);
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /upscale|rename|video/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  assert.ok(await waitForSlot(base));
});

test('an invalid master is rejected and the native bytes are still intact at validation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-mpeg4-'));
  const mpeg4 = join(dir, 'bad.mp4');
  await encode(mpeg4, {size: '1920x1080', codec: 'mpeg4'});
  const bad = await readFile(mpeg4);
  let native;
  const base = await studio(t, {
    render: async (job) => {
      await writeNative(job);
      native = await readFile(job.outputLocation);
    },
    masterHooks: {onStage: async (stage, ctx) => {
      if (stage !== 'validate') return;
      assert.deepEqual(await readFile(ctx.input), native);
      await writeFile(ctx.output, bad);
    }},
  });
  const jobId = await startJob(base);
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /H\.264|upscale|video/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  await rm(dir, {recursive: true, force: true});
});

test('cleanup failure while cancelling still ends cancelled and releases the slot', async (t) => {
  let workspace;
  let locked = false;
  const held = hold('before-publish');
  const base = await studio(t, {
    render: async (job) => {
      workspace ??= job.workspace;
      await writeNative(job);
    },
    masterHooks: {onStage: async (stage, ctx) => {
      if (stage !== 'before-publish' || locked) return;
      locked = true;
      await chmod(workspace, 0o555);
      await held.onStage(stage, ctx);
    }},
  });
  t.after(async () => {
    if (!workspace) return;
    await chmod(workspace, 0o755).catch(() => {});
    await rm(workspace, {recursive: true, force: true});
  });
  const jobId = await startJob(base);
  await held.ready;
  assert.equal((await cancel(base, jobId)).status, 200);
  held.release();
  await waitFor(base, jobId, 'cancelled');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  assert.ok(await waitForSlot(base), 'a cleanup failure still releases the render slot');
});

test('full-range video is converted to limited yuv420p and AAC is preserved', async (t) => {
  const base = await studio(t, {render: async (job) => {
    await encode(job.outputLocation, {
      size: '1280x720', frames: 3, pix: 'yuvj420p', range: 'pc', audio: true,
    });
  }});
  const jobId = await startJob(base, {...project, ...wide});
  await waitFor(base, jobId, 'done');
  const response = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(response.status, 200);
  const path = join(tmpdir(), `remain-range-${jobId}.mp4`);
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  try {
    const info = await probe(path);
    const video = info.streams.find((stream) => stream.codec_type === 'video');
    const audio = info.streams.find((stream) => stream.codec_type === 'audio');
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.equal(video.color_range, 'tv');
    assert.equal(video.codec_name, 'h264');
    assert.equal(Number(video.nb_read_frames), 3);
    assert.equal(audio.codec_name, 'aac');
    const videoDuration = Number(video.duration);
    const audioDuration = Number(audio.duration);
    assert.ok(Math.abs(videoDuration - 0.1) <= 2 / 30, `video duration ${videoDuration}`);
    assert.ok(audioDuration + 2 / 30 >= videoDuration, 'audio ends before the picture');
    assert.ok(audioDuration <= videoDuration + 0.08, `audio padding ${audioDuration - videoDuration}`);
    const {stdout} = await exec('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {encoding: 'buffer', maxBuffer: 64});
    const pixel = [...stdout.subarray(0, 3)];
    assert.ok(pixel.every((channel) => channel >= 8 && channel <= 28), `converted near-black became ${pixel}`);
  } finally {
    await rm(path, {force: true});
  }
});

test('ffprobe validation times out instead of hanging', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-probe-timeout-'));
  const file = join(dir, 'clip.mp4');
  try {
    await encode(file, {size: '1920x1080', frames: 3, range: 'tv'});
    await assert.rejects(assertIs1080Master(file, {}, {timeoutMs: 1}), (error) => error.code === 'JOB_TIMEOUT' || /timed out/i.test(error.message));
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});
