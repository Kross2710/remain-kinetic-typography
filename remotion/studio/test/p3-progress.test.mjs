// P3.1: export progress accuracy. P3.2: long-job reliability.
// The progress bar reserves 100% for validated, published output; the upscale
// phase tracks FFmpeg's machine-readable frame progress, and validation is an
// honest indeterminate phase. Long jobs get frame-proportional deadlines and
// stall detection instead of the old fixed four-minute master timeout.
// Run from remotion/: node --test studio/test/p3-progress.test.mjs
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {runProcess, upscaleTimeMs, upscaleVideoFilter, validateTimeMs} from '../server.mjs';
import {FPS} from '../project.mjs';

// Express's sendFile (via the `send` package) rejects any path containing a
// hidden segment by default (dotfiles: 'ignore'). Render job directories are
// created under os.tmpdir(); when the ambient temp dir is hidden (e.g. a
// ~/.hermes cache), every export download returns 404 regardless of the
// single-use lifecycle. Pin TMPDIR to a controlled, non-hidden directory so the
// download tests are deterministic across environments.
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-p3-');

const exec = promisify(execFile);

const project = (frames = 30) => ({
  width: 1280, height: 720, durationInFrames: frames,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
});

// A minimal valid 16:9 H.264 MP4 used as the mock renderer's output so the
// server's post-render 1080p upscale runs exactly like it does for a real render.
const mockMp4s = new Map();
async function makeMockMp4(frames = 30, {slow = false} = {}) {
  const key = `${frames}:${slow ? 'slow' : 'fast'}`;
  const cached = mockMp4s.get(key);
  if (cached) return cached;
  const tmp = join(tmpdir(), `studio-mock-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
    slow ? 'testsrc2=size=640x360:rate=30' : 'color=red:size=320x180:rate=30',
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, {force: true});
  mockMp4s.set(key, bytes);
  return bytes;
}
const render = async ({outputLocation, inputProps}) => {
  const frames = inputProps?.project?.durationInFrames ?? 30;
  await writeFile(outputLocation, await makeMockMp4(frames));
};

async function studio(t, options = {}) {
  const {startStudioServer} = await import('../server.mjs');
  const server = await startStudioServer({port: 0, render, ...options});
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  });
  const {address, port} = server.address();
  assert.equal(address, '127.0.0.1');
  return `http://${address}:${port}`;
}

function form(value = project(30)) {
  const data = new FormData();
  data.set('project', JSON.stringify(value));
  return data;
}

async function startJob(base, body = form()) {
  const response = await fetch(`${base}/api/render`, {method: 'POST', body, headers: {Origin: base}});
  assert.equal(response.status, 202, `POST /api/render must only accept the job (got ${response.status})`);
  return (await response.json()).jobId;
}

async function jobStatus(base, jobId) {
  const response = await fetch(`${base}/api/render/jobs/${jobId}`);
  assert.equal(response.status, 200, `job status must exist (got ${response.status})`);
  return response.json();
}

async function waitForStatus(base, jobId, status) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = await jobStatus(base, jobId);
    if (job.status === status) return job;
    if (job.status !== 'running') assert.fail(`Job settled as ${job.status}, expected ${status}: ${job.error ?? ''}`);
    await delay(10);
  }
  assert.fail(`Job never reached ${status}`);
}

async function cancel(base, jobId) {
  return fetch(`${base}/api/render/jobs/${jobId}/cancel`, {method: 'POST', headers: {Origin: base}});
}

async function waitForSlot(base) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(`${base}/api/render`, {method: 'POST', body: form(), headers: {Origin: base}});
    if (response.status === 202) return (await response.json()).jobId;
    await response.json();
    await delay(20);
  }
  assert.fail('The render slot was not released');
}

// Hold the job in one master-pipeline stage until release() is called, exactly
// like the P2 cancellation tests.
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

test('native render completes before the upscale begins', async (t) => {
  let renderFinished = false;
  const base = await studio(t, {
    render: async (job) => {
      await render(job);
      renderFinished = true;
    },
    masterHooks: {onStage: async (stage) => {
      if (stage === 'upscale') assert.equal(renderFinished, true, 'the upscale must not start before the native render finished');
    }},
  });
  const jobId = await startJob(base, form(project(30)));
  await waitForStatus(base, jobId, 'done');
});

test('a slow upscale reports real frame progress, a finite ETA and monotonic progress', async (t) => {
  const frames = 600;
  const base = await studio(t, {
    render: async ({outputLocation}) => writeFile(outputLocation, await makeMockMp4(frames, {slow: true})),
  });
  const jobId = await startJob(base, form(project(frames)));
  const samples = [];
  while (true) {
    const job = await jobStatus(base, jobId);
    samples.push(job);
    if (job.status !== 'running') break;
    await delay(10);
  }
  // The upscale phase must be observable with frame-accurate progress.
  const upscaleSamples = samples.filter((s) => s.phase === 'upscale');
  assert.ok(upscaleSamples.length > 1, 'the upscale phase must be observed with multiple progress samples');
  assert.ok(upscaleSamples.some((s) => s.progress > 0.85 && s.progress < 0.95), 'upscale progress must move inside its slice');
  const frameSample = upscaleSamples.find((s) => s.renderedFrames != null && s.renderedFrames > 0);
  assert.ok(frameSample, 'the upscale must report rendered frames');
  assert.equal(frameSample.totalFrames, frames);
  assert.ok(frameSample.renderedFrames >= 1 && frameSample.renderedFrames <= frames, 'rendered frames must stay within the total');
  const etaSample = upscaleSamples.find((s) => Number.isFinite(s.etaMs));
  assert.ok(etaSample, 'the ETA must become finite instead of staying zero');
  assert.ok(etaSample.etaMs > 0, 'a running upscale must not report a zero ETA');
  // The whole job stays monotonic, and 100% is reserved for the published master.
  let last = -1;
  for (const s of samples) {
    assert.ok(s.progress >= last, `progress went backwards: ${last} -> ${s.progress}`);
    last = s.progress;
    if (s.status === 'running') assert.ok(s.progress < 1, `progress must stay below 100% while running (got ${s.progress} in ${s.phase})`);
  }
  assert.equal(samples[samples.length - 1].status, 'done');
  assert.equal(samples[samples.length - 1].progress, 1, 'the finished job closes the bar at 100%');
});

test('validation runs as an explicit phase with an honest indeterminate progress', async (t) => {
  let jobId;
  const base = await studio(t, {
    masterHooks: {onStage: async (stage) => {
      if (stage !== 'validate') return;
      const job = await jobStatus(base, jobId);
      assert.equal(job.phase, 'validate', 'the validate phase must be reported before ffprobe runs');
      assert.ok(job.progress >= 0.95 && job.progress < 0.99, `validate progress must sit in its slice (got ${job.progress})`);
      assert.ok(job.renderedFrames == null && job.totalFrames == null, 'validation must clear render frame counters');
      assert.ok(job.etaMs == null, 'validation progress is indeterminate, not fabricated');
    }},
  });
  jobId = await startJob(base, form(project(30)));
  await waitForStatus(base, jobId, 'done');
});

test('a successful job publishes a downloadable validated master', async (t) => {
  const base = await studio(t);
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(job.progress, 1);
  assert.equal(job.renderedFrames, 30, 'a completed job restores the final rendered frame count');
  assert.equal(job.totalFrames, 30, 'a completed job restores the final total frame count');
  assert.equal(job.etaMs, null, 'a completed job has no remaining ETA');
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(file.status, 200, 'the published master must be downloadable');
  assert.match(file.headers.get('content-type'), /^video\/mp4\b/);
  const path = join(tmpdir(), `remain-p3-${jobId}.mp4`);
  await writeFile(path, Buffer.from(await file.arrayBuffer()));
  try {
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_name,codec_type,width,height,pix_fmt,nb_read_frames', '-count_frames', '-of', 'json', path]);
    const video = JSON.parse(stdout).streams.find((s) => s.codec_type === 'video');
    assert.equal(video.codec_name, 'h264');
    assert.equal(Number(video.width), 1920);
    assert.equal(Number(video.height), 1080);
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.equal(Number(video.nb_read_frames), 30, 'the published master must have the rendered frame count');
  } finally {
    await rm(path, {force: true});
  }
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 404, 'the master is served once');
});

test('an upscale failure fails the job without publishing', async (t) => {
  const base = await studio(t, {
    masterHooks: {runProcess: async () => { throw new Error('ffmpeg crashed'); }},
  });
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error, /upscale/);
  assert.ok(job.progress < 1, 'a failed upscale must never close the bar');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409, 'a failed job has no file');
  assert.ok(await waitForSlot(base), 'a failed upscale releases the render slot');
});

test('a validation failure fails the job and keeps the native file', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-p3-'));
  const bad = join(dir, 'bad.mp4');
  // A master encoded exactly like the server's upscale, but with only five frames:
  // it passes every check except the frame count, so validation must reject it.
  // The filtergraph and the colour arguments come from the server rather than a
  // copy, because strict metadata validation runs BEFORE the frame-count check: a
  // fixture whose chain has drifted fails here on colour and never exercises the
  // frame count it was written to exercise. (color-master.test.mjs covers the
  // signalling itself.)
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'color=red:size=320x180:rate=30',
    '-vf', upscaleVideoFilter({}),
    '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-x264-params', 'colormatrix=bt709:colorprim=bt709:transfer=bt709',
    '-frames:v', '5', '-f', 'mp4', bad]);
  const badBytes = await readFile(bad);
  const base = await studio(t, {
    masterHooks: {onStage: async (stage, ctx) => {
      if (stage !== 'validate') return;
      await writeFile(ctx.output, badBytes);
    }},
  });
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error, /frame count/);
  assert.ok(job.progress < 1, 'a failed validation must never close the bar');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409, 'an invalid master is never published');
  await rm(dir, {recursive: true, force: true});
});

test('cancellation during upscale reports cancelled and releases the slot', async (t) => {
  const held = hold('upscale');
  const base = await studio(t, {masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await held.ready;
  const inPhase = await jobStatus(base, jobId);
  assert.equal(inPhase.phase, 'upscale');
  assert.ok(inPhase.progress >= 0.85 && inPhase.progress < 0.95, `the cancellation must land in the upscale slice (got ${inPhase.progress})`);
  assert.equal((await cancel(base, jobId)).status, 200);
  held.release();
  const job = await waitForStatus(base, jobId, 'cancelled');
  assert.ok(job.progress < 1, 'a cancelled upscale must never reach 100%');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409, 'a cancelled job has no file');
  assert.ok(await waitForSlot(base), 'cancellation during upscale releases the render slot');
});

test('cancellation during validation reports cancelled and releases the slot', async (t) => {
  const held = hold('validate');
  const base = await studio(t, {masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await held.ready;
  const inPhase = await jobStatus(base, jobId);
  assert.equal(inPhase.phase, 'validate');
  assert.ok(inPhase.progress >= 0.95 && inPhase.progress < 0.99, `the cancellation must land in the validate slice (got ${inPhase.progress})`);
  assert.equal((await cancel(base, jobId)).status, 200);
  held.release();
  const job = await waitForStatus(base, jobId, 'cancelled');
  assert.ok(job.progress < 1, 'a cancelled validation must never reach 100%');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409, 'a cancelled job has no file');
  assert.ok(await waitForSlot(base), 'cancellation during validation releases the render slot');
});

test('cancellation after the publication claim is rejected and the master stays done', async (t) => {
  let jobId;
  let sawClaim = false;
  const base = await studio(t, {
    masterHooks: {onStage: async (stage) => {
      if (stage !== 'committed') return;
      sawClaim = true;
      const response = await cancel(base, jobId);
      assert.equal(response.status, 409, 'a published master cannot be cancelled');
      await response.json();
    }},
  });
  jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(sawClaim, true);
  assert.equal(job.progress, 1, 'the published master closes the bar at 100%');
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(file.status, 200, 'the master stays downloadable after a late cancellation');
  assert.match(file.headers.get('content-type'), /^video\/mp4\b/);
});

test('upscale and validate deadlines scale with frame count and cap at twelve hours', async () => {
  const twelveHours = 12 * 60 * 60_000;
  assert.equal(upscaleTimeMs(0), 4 * 60 * 1000);
  assert.equal(validateTimeMs(0), 1 * 60 * 1000);
  // A two-hour project at 30 fps is 216,000 frames: the old fixed four-minute
  // deadline would have killed it, so long jobs get the twelve-hour cap.
  const longFrames = 2 * 60 * 60 * FPS;
  assert.equal(upscaleTimeMs(longFrames), twelveHours);
  assert.equal(validateTimeMs(longFrames), twelveHours);
  assert.ok(upscaleTimeMs(longFrames) > 4 * 60 * 1000, 'long-job deadlines must outlive the old four-minute master timeout');
  assert.ok(validateTimeMs(longFrames) > 4 * 60 * 1000, 'long-job validation must outlive the old four-minute master timeout');
});

test('runProcess reports a stalled subprocess as JOB_TIMEOUT', async () => {
  const {signal} = new AbortController();
  let lastFrameAt = -1;
  const startedAt = Date.now();
  const error = await runProcess('sh', ['-c', 'echo "frame=10"; sleep 10'], {
    signal,
    timeoutMs: 10_000,
    stallMs: 50,
    onStdoutLine: (line) => {
      const match = /^frame=(\d+)$/.exec(line);
      if (match) lastFrameAt = Date.now();
    },
    lastProgressAt: () => lastFrameAt,
  }).catch((error) => error);
  assert.ok(lastFrameAt >= 0, 'the progress line must have been seen');
  assert.equal(error?.code, 'JOB_TIMEOUT', 'silence after progress must be reported as a stall');
  assert.ok(Date.now() - startedAt < 5000, 'the stall must be detected long before any deadline');
});

test('runProcess keeps a progressing subprocess alive past the stall window', async () => {
  const {signal} = new AbortController();
  let lastFrameAt = -1;
  let lastFrame = -1;
  const output = await runProcess('sh', ['-c', 'for i in 1 2 3 4 5 6; do echo "frame=$i"; sleep 0.2; done'], {
    signal,
    timeoutMs: 10_000,
    stallMs: 500,
    onStdoutLine: (line) => {
      const match = /^frame=(\d+)$/.exec(line);
      if (match) { lastFrame = Number(match[1]); lastFrameAt = Date.now(); }
    },
    lastProgressAt: () => lastFrameAt,
  });
  assert.equal(lastFrame, 6, 'a healthy subprocess must not be killed by the stall detector');
  assert.ok(lastFrameAt >= 0);
  void output;
});

test('upscale ETA is reported in milliseconds rather than seconds', async (t) => {
  let sampled;
  const base = await studio(t, {
    masterHooks: {runProcess: async (cmd, args, opts) => {
      opts.onStdoutLine('frame=10');
      await delay(100);
      opts.onStdoutLine('frame=20');
      sampled = await jobStatus(base, jobId);
      return runProcess(cmd, args, opts);
    }},
  });
  const jobId = await startJob(base, form(project(100)));
  const done = await waitForStatus(base, jobId, 'done');
  assert.equal(sampled.phase, 'upscale');
  assert.equal(sampled.renderedFrames, 20);
  assert.equal(sampled.totalFrames, 100);
  assert.ok(Number.isFinite(sampled.etaMs) && sampled.etaMs >= 400,
    `upscale ETA must be milliseconds (expected >= 400ms for 80 remaining frames at ~100fps, got ${sampled?.etaMs})`);
  assert.equal(done.progress, 1);
});

test('slot is immediately reusable once a cancelled job reports cancelled', async (t) => {
  const held = hold('upscale');
  const base = await studio(t, {masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await held.ready;
  assert.equal((await cancel(base, jobId)).status, 200);
  held.release();
  const cancelledJob = await waitForStatus(base, jobId, 'cancelled');
  assert.equal(cancelledJob.status, 'cancelled');
  // Must succeed on the very first attempt without polling or retry.
  const nextRes = await fetch(`${base}/api/render`, {method: 'POST', body: form(project(30)), headers: {Origin: base}});
  assert.equal(nextRes.status, 202, `expected immediate 202 after cancelled, got ${nextRes.status}`);
  const {jobId: nextJobId} = await nextRes.json();
  const done = await waitForStatus(base, nextJobId, 'done');
  assert.equal(done.progress, 1);
  assert.equal(done.totalFrames, 30);
});
