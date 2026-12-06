// Round 5B Task 05: startup stall detection and the whole-job deadline.
// A silent subprocess must be cut at the startup boundary instead of surviving
// to the phase hard deadline, repeated identical progress counters must not
// extend the stall window, and every export phase shares one cumulative
// whole-job budget that phase transitions cannot reset.
// Run from remotion/: node --test studio/test/deadline.test.mjs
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
import {runProcess} from '../server.mjs';
import {FPS} from '../project.mjs';

// Same sendFile hidden-segment workaround as the P3 progress tests: render job
// directories are created under os.tmpdir(), and downloads must be deterministic.
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-deadline-');

const exec = promisify(execFile);

const project = (frames = 30) => ({
  width: 1280, height: 720, durationInFrames: frames,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
});

// A minimal valid 16:9 H.264 MP4 used as the mock renderer's output so the
// server's post-render 1080p upscale and validation run for real.
const mockMp4s = new Map();
async function makeMockMp4(frames = 30) {
  const cached = mockMp4s.get(frames);
  if (cached) return cached;
  const tmp = join(tmpdir(), `studio-mock-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'color=red:size=320x180:rate=30',
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, {force: true});
  mockMp4s.set(frames, bytes);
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

// Hold the job in one master-pipeline stage until release() is called, exactly
// like the P2/P3 tests. The bounded wait keeps a RED run failing cleanly
// instead of hanging when the stage is never reached.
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

async function readyOrTimeout(held, ms, label) {
  const winner = await Promise.race([held.ready, delay(ms).then(() => null)]);
  assert.ok(winner, `${label ?? 'stage'} was never reached`);
  return winner;
}

// A frame-counter stdout parser for the unit fixtures: only strictly increasing
// `frame=N` lines are meaningful progress, mirroring the server's upscale parser.
function frameParser(state) {
  return (line) => {
    const match = /^frame=\s*(\d+)$/.exec(line.trim());
    if (!match) return;
    const frame = Number(match[1]);
    if (frame <= state.lastFrame) return;
    state.lastFrame = frame;
    state.lastProgressAt = Date.now();
  };
}

// ---------------------------------------------------------------------------
// A-F: runProcess startup and ongoing stall detection (unit level)
// ---------------------------------------------------------------------------

test('A: a silent subprocess is cut at the startup boundary, not the hard deadline', async () => {
  // The reviewer's reproduction: stall window 250 ms, hard deadline 2700 ms.
  // Before the fix the stall watchdog only arms after the first progress event,
  // so a subprocess that never reports anything survives to the hard deadline.
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  const startedAt = Date.now();
  const error = await runProcess('sh', ['-c', 'echo "this is not a frame line"; sleep 30'], {
    signal,
    timeoutMs: 2700,
    startupTimeoutMs: 300,
    stallMs: 250,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  }).catch((error) => error);
  const elapsed = Date.now() - startedAt;
  assert.equal(error?.code, 'JOB_TIMEOUT');
  assert.equal(error?.timeoutKind, 'startup', 'the diagnostic must identify the startup timeout');
  assert.match(error.message, /before its first progress/);
  assert.ok(elapsed < 2000, `expected the startup boundary (~300ms), got ${elapsed}ms`);
});

test('B: a healthy slow startup is not terminated prematurely', async () => {
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  await runProcess('sh', ['-c', 'sleep 0.3; echo "frame=1"; sleep 0.2'], {
    signal,
    timeoutMs: 10_000,
    startupTimeoutMs: 2000,
    stallMs: 1500,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  });
  assert.ok(state.lastProgressAt >= 0, 'the first progress must have arrived');
});

test('C: increasing progress keeps the ongoing watchdog satisfied', async () => {
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  await runProcess('sh', ['-c', 'for i in 1 2 3 4 5; do echo "frame=$i"; sleep 0.15; done'], {
    signal,
    timeoutMs: 10_000,
    startupTimeoutMs: 1500,
    stallMs: 800,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  });
  assert.equal(state.lastFrame, 5);
});

test('D: repeated identical frame counters do not postpone stall detection', async () => {
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  const startedAt = Date.now();
  const error = await runProcess('sh', ['-c', 'for i in 1 2 3 4 5 6 7 8; do echo "frame=5"; sleep 0.15; done'], {
    signal,
    timeoutMs: 6000,
    startupTimeoutMs: 500,
    stallMs: 400,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  }).catch((error) => error);
  const elapsed = Date.now() - startedAt;
  assert.equal(error?.code, 'JOB_TIMEOUT');
  assert.equal(error?.timeoutKind, 'stall');
  assert.ok(elapsed < 3000, `identical counters must not extend the deadline indefinitely (${elapsed}ms)`);
});

test('E: silence after the first progress is reported as an ongoing stall', async () => {
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  const startedAt = Date.now();
  const error = await runProcess('sh', ['-c', 'echo "frame=1"; sleep 10'], {
    signal,
    timeoutMs: 8000,
    startupTimeoutMs: 500,
    stallMs: 300,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  }).catch((error) => error);
  const elapsed = Date.now() - startedAt;
  assert.equal(error?.code, 'JOB_TIMEOUT');
  assert.equal(error?.timeoutKind, 'stall');
  assert.ok(elapsed < 3000, `expected stall detection near 300ms, got ${elapsed}ms`);
});

test('F: sparse but legitimate progress within tolerance succeeds', async () => {
  const {signal} = new AbortController();
  const state = {lastFrame: -1, lastProgressAt: -1};
  await runProcess('sh', ['-c', 'echo "frame=1"; sleep 0.5; echo "frame=2"; sleep 0.5; echo "frame=3"'], {
    signal,
    timeoutMs: 10_000,
    startupTimeoutMs: 2000,
    stallMs: 1200,
    onStdoutLine: frameParser(state),
    lastProgressAt: () => state.lastProgressAt,
  });
  assert.equal(state.lastFrame, 3);
});

test('G: subprocesses without a progress signal keep their bounded hard deadline', async () => {
  // A startup timeout alone must never arm a frame-progress watchdog: this
  // probe-like subprocess emits structured stdout the caller does not treat as
  // frame progress and passes no lastProgressAt signal at all.
  const {signal} = new AbortController();
  const output = await runProcess('sh', ['-c', 'echo \'{"streams":[]}\'; sleep 0.3; echo done'], {
    signal,
    timeoutMs: 5000,
    captureStdout: true,
    startupTimeoutMs: 100,
  });
  assert.match(output, /done/);
  // The bounded hard deadline still cuts a silent subprocess (probe-style
  // protection) and keeps the deadline diagnostic.
  const startedAt = Date.now();
  const error = await runProcess('sh', ['-c', 'sleep 10'], {signal, timeoutMs: 300}).catch((error) => error);
  assert.equal(error?.code, 'JOB_TIMEOUT');
  assert.equal(error?.timeoutKind, 'deadline');
  assert.ok(Date.now() - startedAt < 2000);
});

// ---------------------------------------------------------------------------
// H-K: the whole-job deadline (server level)
// ---------------------------------------------------------------------------

test('the whole-job budget default is twelve hours', async () => {
  const {wholeJobBudgetMs} = await import('../server.mjs');
  assert.equal(wholeJobBudgetMs, 12 * 60 * 60_000);
});

test('H: the whole-job budget terminates a job whose phases are each individually valid', async (t) => {
  // Every phase deadline is minutes-to-hours; a job that dies at ~100ms can
  // only have been cut by the whole-job watchdog.
  const base = await studio(t, {jobBudgetMs: 100});
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error ?? '', /whole-job time budget/, 'the budget watchdog must own the failure');
  assert.ok(job.progress < 1, 'a timed-out job must never reach 100%');
  // No invalid master may be downloadable.
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(file.status, 409, 'a failed job must not expose a download');
});

test('H: the same job succeeds with the default budget', async (t) => {
  const base = await studio(t);
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(job.progress, 1);
});

test('I: an exhausted budget is not reset by the next phase or stage', async (t) => {
  // The job is held in the first upscale stage while the budget expires. If a
  // phase transition reset the budget, the release would continue the pipeline
  // to success instead of failing with the budget error.
  const held = hold('probe-audio');
  t.after(() => held.release());
  const base = await studio(t, {jobBudgetMs: 300, masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout(held, 8000, 'probe-audio');
  await delay(400); // the budget expires while the stage is held
  held.release();
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error ?? '', /whole-job time budget/);
});

test('I: a phase deadline shorter than the remaining budget binds first', async (t) => {
  // Replace the upscale ffmpeg with a silent subprocess bounded by the phase
  // deadline (300ms). The 12-hour job budget must not be involved.
  const base = await studio(t, {masterHooks: {
    upscaleTimeoutMs: 300,
    runProcess: (cmd, args, opts) => runProcess('sh', ['-c', 'sleep 10'], {
      workspace: opts.workspace, signal: opts.signal, timeoutMs: opts.timeoutMs,
    }),
  }});
  const startedAt = Date.now();
  const jobId = await startJob(base, form(project(30)));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.equal(job.error, 'Video upscaling timed out.', 'the phase deadline, not the job budget, must own this failure');
  assert.ok(Date.now() - startedAt < 15_000, 'must not wait for the 12-hour budget');
});

test('J: user cancellation during a held stage stays cancelled, not failed', async (t) => {
  const held = hold('probe-audio');
  t.after(() => held.release());
  const base = await studio(t, {masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout(held, 8000, 'probe-audio');
  const response = await cancel(base, jobId);
  assert.equal(response.status, 200);
  held.release();
  await waitForStatus(base, jobId, 'cancelled');
});

test('J: user cancellation during an in-flight render stays cancelled', async (t) => {
  const base = await studio(t, {render: ({signal}) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
  })});
  const jobId = await startJob(base, form(project(30)));
  await delay(50);
  const response = await cancel(base, jobId);
  assert.equal(response.status, 200);
  await waitForStatus(base, jobId, 'cancelled');
});

test('J: cancellation racing a phase timeout settles as cancelled when cancel wins', async (t) => {
  // A silent upscale subprocess with a 3s phase deadline; the user cancels at
  // ~100ms, well before the deadline. The job must settle as cancelled.
  const base = await studio(t, {masterHooks: {
    upscaleTimeoutMs: 3000,
    runProcess: (cmd, args, opts) => runProcess('sh', ['-c', 'sleep 10'], {
      workspace: opts.workspace, signal: opts.signal, timeoutMs: opts.timeoutMs,
    }),
  }});
  const jobId = await startJob(base, form(project(30)));
  await delay(100);
  const response = await cancel(base, jobId);
  assert.equal(response.status, 200);
  await waitForStatus(base, jobId, 'cancelled');
});

test('J: cancellation during terminal cleanup is rejected and the budget failure stands', async (t) => {
  let releaseCleanup;
  const gate = new Promise((resolve) => { releaseCleanup = resolve; });
  const cleanupReached = Promise.withResolvers();
  t.after(() => releaseCleanup());
  const base = await studio(t, {
    jobBudgetMs: 100,
    cleanupJob: async (job) => {
      cleanupReached.resolve(true);
      // Never hang on teardown: an abort (server close) releases the gate too.
      await Promise.race([gate, once(job.controller.signal, 'abort')]);
      await rm(job.dir, {recursive: true, force: true});
    },
  });
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout({ready: cleanupReached.promise}, 6000, 'terminal cleanup');
  const response = await cancel(base, jobId);
  assert.equal(response.status, 409, 'a late cancel must not flip a failure that is already finalizing');
  await response.json();
  releaseCleanup();
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error ?? '', /whole-job time budget/);
});

test('J: a budget expiry after the publication claim never converts a committed master', async (t) => {
  // The job is held in the committed stage (publication already claimed). The
  // budget expires during the hold; the watchdog must stand down and the
  // committed master must still be published and downloadable.
  const held = hold('committed');
  t.after(() => held.release());
  const base = await studio(t, {jobBudgetMs: 3000, masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout(held, 8000, 'committed');
  await delay(3200); // the budget expires while the publication is committed
  held.release();
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(job.progress, 1);
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(file.status, 200, 'the committed master must remain downloadable');
});

test('J: a budget expiry just before the publication claim fails the job', async (t) => {
  // The budget has to outlast the whole pre-publication pipeline, because this
  // test holds the job at the LAST stage before the claim: probe-audio,
  // probe-video, upscale and validate all run for real against a 320x180 mock.
  // Measured on this host, from job start to before-publish: ~0.83s unloaded and
  // up to ~2.7s while the rest of the suite runs concurrently. The 1.5s budget
  // this test used to carry was calibrated against the pre-Task-07 upscale chain;
  // the sRGB->Rec.709 transfer conversion roughly doubled that stage (~0.27s ->
  // ~0.53s for 30 frames), which left the job expiring before it ever reached
  // the stage under test. 6s is ~2.2x the worst observed pipeline duration, so
  // the budget expires during the hold instead of during the pipeline — which is
  // what this test is actually about.
  const held = hold('before-publish');
  t.after(() => held.release());
  const base = await studio(t, {jobBudgetMs: 6000, masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout(held, 8000, 'before-publish');
  await delay(6200); // the budget expires while publication is NOT yet claimed
  held.release();
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error ?? '', /whole-job time budget/);
});

test('K: after a budget timeout the slot is reusable on the first submission', async (t) => {
  const base = await studio(t, {jobBudgetMs: 100});
  const jobId = await startJob(base, form(project(30)));
  await waitForStatus(base, jobId, 'failed');
  // First submission right after the failure must be accepted: the slot was
  // released and no timer from the failed job is still holding it.
  const response = await fetch(`${base}/api/render`, {method: 'POST', body: form(), headers: {Origin: base}});
  assert.equal(response.status, 202, 'the slot must be free on the first submission after a timeout');
  const nextJobId = (await response.json()).jobId;
  // The second job gets its own fresh budget accounting (it fails at its own
  // boundary, proving the first job's expired deadline did not leak into it).
  const next = await waitForStatus(base, nextJobId, 'failed');
  assert.match(next.error ?? '', /whole-job time budget/);
});

test('J: user cancel before budget expiry stays cancelled even if teardown outlasts the budget', async (t) => {
  const renderEntered = Promise.withResolvers();
  const base = await studio(t, {
    jobBudgetMs: 400,
    render: async ({signal}) => {
      renderEntered.resolve(true);
      await once(signal, 'abort');
      await delay(500);
      throw signal.reason;
    },
  });
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout({ready: renderEntered.promise}, 5000, 'render start');
  const response = await cancel(base, jobId);
  assert.equal(response.status, 200, 'cancel before budget expiry must be accepted');
  const job = await waitForStatus(base, jobId, 'cancelled');
  assert.equal(job.error, undefined, 'an accepted cancellation must not turn into a budget failure');
});

test('J: budget expiry immediately closes cancellation before teardown finishes', async (t) => {
  const abortedGate = Promise.withResolvers();
  let releaseTeardown;
  const teardownGate = new Promise((resolve) => { releaseTeardown = resolve; });
  t.after(() => releaseTeardown());
  const base = await studio(t, {
    jobBudgetMs: 120,
    render: async ({signal}) => {
      await once(signal, 'abort');
      abortedGate.resolve(true);
      await teardownGate;
      throw signal.reason;
    },
  });
  const jobId = await startJob(base, form(project(30)));
  await readyOrTimeout({ready: abortedGate.promise}, 5000, 'budget abort');
  const response = await cancel(base, jobId);
  assert.equal(response.status, 409, 'once budget expiry fires, cancel must be rejected rather than accepted as cancelling');
  await response.json();
  releaseTeardown();
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error ?? '', /whole-job time budget/);
});

test('J: a delayed budget timer cannot allow a late publication claim', async (t) => {
  const base = await studio(t, {
    masterHooks: {onStage(stage, {job, signal}) {
      if (stage !== 'before-publish') return;
      // Model a deadline that has passed while its timer callback is pending.
      // The timer remains scheduled at the original deadline, so only the
      // synchronous publication boundary can observe this expiry.
      job.budgetDeadlineMs = performance.now() - 1;
      assert.equal(signal.aborted, false);
    }},
  });
  const jobId = await startJob(base, form(project(3)));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error, /whole-job time budget/);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  assert.ok(await startJob(base, form(project(3))), 'the render slot is immediately reusable');
});

test('J: a delayed budget timer cannot allow a late cancellation', async (t) => {
  const held = hold('before-publish');
  t.after(held.release);
  const base = await studio(t, {masterHooks: {onStage: held.onStage}});
  const jobId = await startJob(base, form(project(3)));
  const {job, signal} = await readyOrTimeout(held, 8000, 'before-publish');
  job.budgetDeadlineMs = performance.now() - 1;
  assert.equal(signal.aborted, false);
  const response = await cancel(base, jobId);
  held.release();
  assert.equal(response.status, 409);
  const failed = await waitForStatus(base, jobId, 'failed');
  assert.match(failed.error, /whole-job time budget/);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
});
