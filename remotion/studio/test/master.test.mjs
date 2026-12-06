// P2.2 and P2.3: cancellation cannot publish, and the master is validated
// before an atomic rename. Run from remotion/: node --test studio/test/master.test.mjs
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import http from 'node:http';
import {once} from 'node:events';
import {chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import test from 'node:test';
import {assertIs1080Master, probeAudioCodec} from '../server.mjs';

// Express's sendFile (via the `send` package) rejects any path containing a
// hidden segment by default (dotfiles: 'ignore'). Render job directories are
// created under os.tmpdir(); when the ambient temp dir is hidden (e.g. a
// ~/.hermes cache), every export download returns 404 regardless of the
// single-use lifecycle. Pin TMPDIR to a controlled, non-hidden directory so the
// download tests are deterministic across environments.
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-download-');

const exec = promisify(execFile);
const project = {
  width: 1280, height: 720, durationInFrames: 3,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
};
const wide = {width: 1280, height: 720};

async function ffmpeg(args) {
  await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
}
async function encode(path, {size = '320x180', frames = 3, pix = 'yuv420p', range, audio = false, acodec = 'aac', codec = 'libx264', vf, color = '0x101010', source} = {}) {
  await ffmpeg([
    '-f', 'lavfi', '-i', source ?? `color=c=${color}:size=${size}:rate=30`,
    ...(audio ? ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${frames / 30}`] : []),
    '-frames:v', String(frames),
    ...(vf ? ['-vf', vf] : []),
    '-c:v', codec, '-preset', 'veryfast', '-pix_fmt', pix,
    ...(range === 'tv'
      ? // Mirrors the production upscale: on current FFmpeg generations the
        // generic -color_primaries/-color_trc options never reach the x264 VUI,
        // so a fixture that wants to be a conforming master must also pass the
        // encoder-private parameters. Without them a substituted "valid" master
        // is rejected for its missing primaries before any other check runs.
        ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
          '-x264-params', 'colormatrix=bt709:colorprim=bt709:transfer=bt709']
      : range ? ['-color_range', range] : []),
    ...(audio ? ['-c:a', acodec, '-b:a', '256k', '-ac', '2', '-ar', '48000', '-shortest'] : []),
    path,
  ]);
}
async function probe(path) {
  const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_name,codec_type,width,height,pix_fmt,color_range,color_space,sample_aspect_ratio,nb_read_frames,duration:format=format_name,duration',
    '-count_frames', '-of', 'json', path]);
  return JSON.parse(stdout);
}

// Round 5B / Task 07: the master is a limited-range Rec.709 encode of an sRGB
// render, so its code values are deliberately NOT the source's code values —
// authored mid gray 128 lands at 115. The fixtures below are full-range and carry
// no transfer tag, which is the case the production chain resolves by treating the
// render as sRGB (the native Remotion render declares transfer=iec61966-2-1, and
// color-master.test.mjs carries the independent target tables, the tolerances and
// the negative controls). These two functions are the smallest transcription of
// that reference needed to say what a converted master must contain.
const srgbEotf = (e) => (e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4);
// BT.709 s3 switches the OETF to linear below L = 0.018 — not at the EOTF's 0.081,
// which is the inverse curve's knee and a different number.
const rec709Oetf = (e) => (e < 0.018 ? 4.5 * e : 1.099 * e ** 0.45 - 0.099);
const rec709Code = (rgb) => rgb.map((v) => Math.round(255 * rec709Oetf(srgbEotf(v / 255))));

test('master validation rejects a bad file and accepts limited-range H.264', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-master-'));
  const good = join(dir, 'good.mp4');
  const silent = join(dir, 'silent.mp4');
  const mpeg4 = join(dir, 'mpeg4.mp4');
  const full = join(dir, 'full.mp4');
  const wideSar = join(dir, 'sar.mp4');
  const untagged = join(dir, 'untagged.mp4');
  const truncated = join(dir, 'truncated.mp4');
  try {
    await encode(good, {size: '1920x1080', range: 'tv', audio: true, vf: 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await encode(silent, {size: '1920x1080', range: 'tv', vf: 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await encode(mpeg4, {size: '1920x1080', codec: 'mpeg4'});
    await encode(full, {size: '1920x1080', pix: 'yuvj420p', range: 'pc'});
    await encode(wideSar, {size: '1920x1080', range: 'tv', vf: 'setsar=2,scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p'});
    await encode(untagged, {size: '1920x1080', vf: 'scale=1920:1080:flags=lanczos,format=yuv420p'});
    await writeFile(truncated, (await readFile(good)).subarray(0, 400));
    await assertIs1080Master(good, {fps: 30, frames: 3, duration: 0.1, audio: true});
    await assertIs1080Master(silent, {fps: 30, frames: 3, duration: 0.1, audio: false});
    await assert.rejects(assertIs1080Master(mpeg4), /H\.264/);
    await assert.rejects(assertIs1080Master(full), /yuv420p|color range|limited/i);
    await assert.rejects(assertIs1080Master(wideSar), /square pixels/);
    await assert.rejects(assertIs1080Master(untagged), /limited-range yuv420p/i);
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
function form(value = project, audio, video) {
  const data = new FormData();
  data.set('project', JSON.stringify(value));
  if (audio) data.set('audio', audio, 'soundtrack.wav');
  if (video) data.set('video', video, 'source.mp4');
  return data;
}
async function startJob(base, value = project, files = {}) {
  const data = form(value, files.audio, files.video);
  for (const [mediaId, blob] of Object.entries(files.clips ?? {})) {
    data.set(`clip-${mediaId}`, blob, `${mediaId}.mkv`);
  }
  const response = await fetch(`${base}/api/render`, {method: 'POST', body: data});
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
// The default budget (~5s) suits small fixtures. Heavier fixtures pass an
// explicit maxAttempts: render+upscale time scales with frame count and
// inflates further under parallel test load.
async function waitFor(base, jobId, status, maxAttempts = 250) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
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
  // frameRange is a sibling of inputProps in the render input (see runJob).
  const {frameRange} = job;
  const {project} = job.inputProps;
  const frames = frameRange ? frameRange[1] - frameRange[0] + 1 : project.durationInFrames;
  await encode(job.outputLocation, {frames});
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

test('rejects cancellation while failure cleanup is still running', async (t) => {
  const cleanup = Promise.withResolvers();
  const cleanupStarted = Promise.withResolvers();
  const base = await studio(t, {
    render: async (job) => { throw new Error('Synthetic render failure'); },
    cleanupJob: async (job) => {
      cleanupStarted.resolve();
      await cleanup.promise;
      await rm(job.dir, {recursive: true, force: true}).catch(() => {});
    },
  });
  const jobId = await startJob(base);
  // The job has failed and is inside its failure cleanup; the outcome is
  // decided, so cancellation must already be closed.
  await cleanupStarted.promise;
  const cancelResponse = await cancel(base, jobId);
  assert.equal(cancelResponse.status, 409, 'cancellation is rejected after the outcome is decided');
  await cancelResponse.json();
  cleanup.resolve();
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /Could not render the video/i);
  assert.ok(await waitForSlot(base), 'the render slot is released after the terminal state');
});

test('accepts cancellation before the failure outcome is decided', async (t) => {
  const released = Promise.withResolvers();
  const base = await studio(t, {
    render: async (job) => {
      await released.promise;
      job.signal.throwIfAborted();
    },
  });
  const jobId = await startJob(base);
  const cancelResponse = await cancel(base, jobId);
  assert.equal(cancelResponse.status, 200, 'cancellation is still open before the outcome is decided');
  assert.deepEqual(await cancelResponse.json(), {id: jobId, status: 'cancelling'});
  released.resolve();
  const job = await waitFor(base, jobId, 'cancelled');
  assert.equal(job.error, undefined, 'a cancellation is not an error');
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409,
    'no successful master is published for a cancelled job');
  assert.ok(await waitForSlot(base));
});

test('reuses the render slot immediately once the terminal status is observable', async (t) => {
  const cleanup = Promise.withResolvers();
  const base = await studio(t, {
    render: async (job) => { throw new Error('Synthetic render failure'); },
    cleanupJob: async (job) => {
      await cleanup.promise;
      await rm(job.dir, {recursive: true, force: true}).catch(() => {});
    },
  });
  const jobId = await startJob(base);
  cleanup.resolve();
  await waitFor(base, jobId, 'failed');
  // No polling or waiting here: the slot must already be free, so a fresh
  // render is accepted on the first attempt.
  await startJob(base);
});

test('a cleanup failure does not leak the render slot or change the outcome', async (t) => {
  let workspace;
  const base = await studio(t, {
    render: async (job) => {
      workspace = job.workspace;
      throw new Error('Synthetic render failure');
    },
    cleanupJob: async () => { throw new Error('Simulated cleanup failure'); },
  });
  const jobId = await startJob(base);
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /Could not render the video/i);
  assert.ok(await waitForSlot(base), 'the render slot is released even though cleanup failed');
  // The failed cleanup leaves the workspace on disk; the next server start
  // sweeps remain-render-* directories, but the test cleans it up directly.
  t.after(async () => {
    if (!workspace) return;
    await rm(workspace, {recursive: true, force: true}).catch(() => {});
  });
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
  const authored = '0x101010';
  const base = await studio(t, {render: async (job) => {
    await encode(job.outputLocation, {
      size: '1280x720', frames: 3, pix: 'yuvj420p', range: 'pc', audio: true, color: authored,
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
    // The old 8..28 band asserted that a near-black round-tripped through the
    // range conversion. Converting the transfer gives that up on purpose: what
    // has to survive is the authored colour, read as the Rec.709 the master
    // declares. Authored 0x101010 is sRGB 16, whose Rec.709 equivalent is 6.
    const value = Number(authored);
    const expected = rec709Code([(value >> 16) & 255, (value >> 8) & 255, value & 255]);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(pixel[i] - expected[i]) <= 4, `converted ${authored} became ${pixel}, expected ${expected}`);
    }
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

test('portrait 720x1280 full-range video upscales with square pixels and black pillarboxes', async (t) => {
  // The fixture is encoded lossily (encode() leaves libx264 at its default CRF),
  // so it is written twice from the same arguments — once for the server, once
  // here to read its pixels back. Comparing the master against the authored hex
  // would charge the fixture's own round-trip error to the conversion.
  const dir = await mkdtemp(join(tmpdir(), 'remain-portrait-src-'));
  const nativeFile = join(dir, 'native.mp4');
  const source = {size: '720x1280', frames: 3, pix: 'yuvj420p', range: 'pc', audio: true, color: '0x20d030'};
  const base = await studio(t, {render: async (job) => {
    await encode(job.outputLocation, source);
  }});
  await encode(nativeFile, source);
  const jobId = await startJob(base, {...project, width: 720, height: 1280});
  await waitFor(base, jobId, 'done');
  const response = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(response.status, 200);
  const path = join(tmpdir(), `remain-portrait-${jobId}.mp4`);
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  try {
    const info = await probe(path);
    const video = info.streams.find((stream) => stream.codec_type === 'video');
    const audio = info.streams.find((stream) => stream.codec_type === 'audio');
    assert.deepEqual([video.codec_name, video.width, video.height, video.pix_fmt, video.color_range, video.sample_aspect_ratio, video.color_space],
      ['h264', 1920, 1080, 'yuv420p', 'tv', '1:1', 'bt709']);
    assert.equal(Number(video.nb_read_frames), 3);
    assert.equal(audio.codec_name, 'aac');
    const sample = async (x, y) => {
      const {stdout} = await exec('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-frames:v', '1',
        '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', 'pipe:1'], {encoding: 'buffer', maxBuffer: 64});
      return [...stdout.subarray(0, 3)];
    };
    const pillarbox = await sample(10, 10);
    const center = await sample(960, 540);
    assert.ok(pillarbox.every((c) => c <= 3), `pillarbox should be black, got ${pillarbox}`);
    const {stdout: srcStdout} = await exec('ffmpeg', ['-v', 'error', '-i', nativeFile, '-frames:v', '1',
      '-vf', 'format=rgb24,crop=1:1:360:640', '-f', 'rawvideo', 'pipe:1'], {encoding: 'buffer', maxBuffer: 64});
    const srcRgb = [...srcStdout.subarray(0, 3)];
    const expected = rec709Code(srcRgb);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(center[i] - expected[i]) <= 5,
        `portrait content shifted color: source ${srcRgb} -> master ${center}, expected ${expected}`);
    }
  } finally {
    await rm(path, {force: true});
    await rm(dir, {recursive: true, force: true});
  }
});

test('full-range to limited-range color fidelity across luminance, saturated colors and gradient', async (t) => {
  let nextSource = null;
  const dir = await mkdtemp(join(tmpdir(), 'remain-color-matrix-'));
  const base = await studio(t, {render: async (job) => {
    await encode(job.outputLocation, nextSource);
  }});
  const fixtures = [
    ['nearblack', '0x101010', [16, 16, 16]],
    ['midtone', '0x808080', [128, 128, 128]],
    ['nearwhite', '0xebebeb', [235, 235, 235]],
    ['red', '0xe02020', [224, 32, 32]],
    ['green', '0x20d030', [32, 208, 48]],
    ['blue', '0x2040e0', [32, 64, 224]],
    ['amber', '0xf0b15c', [240, 177, 92]],
  ];
  try {
    for (const [name, color, expectedRgb] of fixtures) {
      const nativeFile = join(dir, `${name}-native.mp4`);
      nextSource = {size: '320x180', frames: 1, pix: 'yuvj420p', range: 'pc', color};
      await encode(nativeFile, nextSource);
      const {stdout: srcStdout} = await exec('ffmpeg', ['-v', 'error', '-i', nativeFile, '-frames:v', '1',
        '-vf', 'format=rgb24,crop=1:1:100:80', '-f', 'rawvideo', 'pipe:1'], {encoding: 'buffer', maxBuffer: 64});
      const srcRgb = [...srcStdout.subarray(0, 3)];
      const jobId = await startJob(base, {...project, ...wide, durationInFrames: 1});
      await waitFor(base, jobId, 'done');
      const outPath = join(dir, `${name}-master.mp4`);
      await writeFile(outPath, Buffer.from(await (await fetch(`${base}/api/render/jobs/${jobId}/file`)).arrayBuffer()));
      const info = await probe(outPath);
      const video = info.streams.find((stream) => stream.codec_type === 'video');
      assert.deepEqual([video.pix_fmt, video.color_range, video.sample_aspect_ratio, video.color_space], ['yuv420p', 'tv', '1:1', 'bt709'], name);
      const {stdout: outStdout} = await exec('ffmpeg', ['-v', 'error', '-i', outPath, '-frames:v', '1',
        '-vf', 'format=rgb24,crop=1:1:960:540', '-f', 'rawvideo', 'pipe:1'], {encoding: 'buffer', maxBuffer: 64});
      const outRgb = [...outStdout.subarray(0, 3)];
      // The master is compared against the Rec.709 encoding of the source, not
      // against the source itself: converting the transfer is a pixel change by
      // design, so echoing the source code values back is no longer fidelity.
      // Tolerance 4 is unchanged from when this table was written; the worst
      // deviation it now sees across these seven fixtures is 3 code values.
      const expected = rec709Code(expectedRgb);
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(outRgb[i] - expected[i]) <= 4,
          `${name}: source ${srcRgb} -> master ${outRgb}, expected ${expected}`);
      }
    }
    nextSource = {
      size: '320x180', frames: 1, pix: 'yuvj420p', range: 'pc',
      source: "nullsrc=s=320x180:r=30,format=yuvj420p,geq=lum='clip(floor(255*X/(W-1)),0,255)':cb=128:cr=128",
    };
    const gradJob = await startJob(base, {...project, ...wide, durationInFrames: 1});
    await waitFor(base, gradJob, 'done');
    const gradPath = join(dir, 'gradient-master.mp4');
    await writeFile(gradPath, Buffer.from(await (await fetch(`${base}/api/render/jobs/${gradJob}/file`)).arrayBuffer()));
    const {stdout: row} = await exec('ffmpeg', ['-v', 'error', '-i', gradPath, '-frames:v', '1',
      '-vf', 'format=rgb24,crop=1920:1:0:540', '-f', 'rawvideo', 'pipe:1'], {encoding: 'buffer', maxBuffer: 1920 * 3 + 64});
    const lumaAt = (x) => Math.round((row[x * 3] + row[x * 3 + 1] + row[x * 3 + 2]) / 3);
    assert.ok(lumaAt(12) <= 10, `gradient dark end clipped: ${lumaAt(12)}`);
    assert.ok(lumaAt(1908) >= 245, `gradient bright end clipped: ${lumaAt(1908)}`);
    // The old `> prev + 25` step floor was calibrated to a ramp that came through
    // unchanged. Converting the transfer compresses the dark end, so equal steps
    // in the source are no longer equal steps in the master. Anchor the ramp to
    // the contract instead: its midpoint has to be mid gray as Rec.709 reads it,
    // and it has to keep rising. color-master.test.mjs carries the rigorous
    // gradient test against authored values.
    assert.ok(Math.abs(lumaAt(960) - 115) <= 4, `gradient midpoint is not Rec.709 mid gray: ${lumaAt(960)}`);
    let prev = lumaAt(30);
    for (const x of [320, 640, 960, 1280, 1600, 1890]) {
      const cur = lumaAt(x);
      assert.ok(cur > prev, `gradient not monotonic across x=${x}: ${prev} -> ${cur}`);
      prev = cur;
    }
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

// ---- Task 03 / R4.5: atomic single-use download lifecycle ----
// A finished export may be downloaded by exactly one full GET at a time. HEAD and
// Range requests only inspect it, and an interrupted download keeps it available
// for a retry. The fixture below is intentionally large (300 frames of testsrc2,
// ~4.6MB) so the server is guaranteed to be mid-stream (backpressured) before the
// client finishes reading — a small file would be fully buffered and the "in
// flight" assertions below would not hold.
const bigProject = {
  width: 1280, height: 720, durationInFrames: 300,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
};
// A 300-frame render plus the 1080p upscale outlasts waitFor's default ~5s
// budget once parallel test load slows ffmpeg, so the download tests below
// allow 1500 × 20ms = 30s for the job to reach done.
const BIG_JOB_WAIT_ATTEMPTS = 1500;
async function writeBig(job) {
  await encode(job.outputLocation, {
    size: '320x180',
    frames: job.inputProps.project.durationInFrames,
    source: 'testsrc2=rate=30',
  });
}
// Poll the download endpoint until it reports the expected status. A 404 while
// waiting for 200 means the export was disposed — the failure mode this guards.
async function waitForDownload(base, jobId, expectedStatus, maxAttempts = 100) {
  const url = `${base}/api/render/jobs/${jobId}/file`;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(url);
    if (response.status === expectedStatus) return response;
    await response.text(); // drain so the connection is released
    if (response.status === 404 && expectedStatus === 200) {
      assert.fail('Export was disposed (404) while waiting for a successful download');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Download never returned status ${expectedStatus}`);
}
// Poll the download endpoint until the export is consumed (404).
async function waitForGone(base, jobId, maxAttempts = 100) {
  const url = `${base}/api/render/jobs/${jobId}/file`;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(url);
    if (response.status === 404) return;
    await response.text(); // drain any in-progress stream
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('The export was not consumed after the download completed');
}

test('a full GET claims the export: a concurrent full GET is rejected, and the export is consumed once the first finishes', async (t) => {
  const base = await studio(t, {render: writeBig});
  const jobId = await startJob(base, bigProject);
  await waitFor(base, jobId, 'done', BIG_JOB_WAIT_ATTEMPTS);
  const url = `${base}/api/render/jobs/${jobId}/file`;

  const first = await fetch(url);
  assert.equal(first.status, 200, 'first full GET should stream the export');
  const second = await fetch(url);
  assert.equal(second.status, 409, 'a concurrent full GET must be rejected while the first holds the claim');
  assert.ok(second.headers.get('content-type')?.startsWith('application/json'), 'the concurrent rejection must be a JSON error');
  await second.text();

  await first.text(); // complete the first download (server-side success boundary)
  await waitForGone(base, jobId);
});

test('HEAD returns export metadata without claiming, streaming, or consuming the export', async (t) => {
  let outputPath;
  const base = await studio(t, {
    render: async (job) => {
      outputPath = job.outputLocation;
      await writeNative(job);
    },
  });
  const jobId = await startJob(base);
  await waitFor(base, jobId, 'done');
  // The render callback's output is upscaled to the deliverable after it
  // returns, so measure the export once the job has finished.
  const fileSize = (await stat(outputPath)).size;
  const url = `${base}/api/render/jobs/${jobId}/file`;

  const head = await fetch(url, {method: 'HEAD'});
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'video/mp4');
  assert.equal(head.headers.get('content-disposition'), 'attachment; filename=remain-studio.mp4');
  assert.equal(head.headers.get('content-length'), String(fileSize));
  assert.equal(head.headers.get('accept-ranges'), null, 'Range downloads are unsupported');

  // A full GET must still work after HEAD (the export was not consumed).
  const get = await fetch(url);
  assert.equal(get.status, 200);
  await get.text();
  await waitForGone(base, jobId);
});

test('Range requests are rejected with 416 without consuming the export', async (t) => {
  const base = await studio(t, {render: writeNative});
  const jobId = await startJob(base);
  await waitFor(base, jobId, 'done');
  const url = `${base}/api/render/jobs/${jobId}/file`;

  const ranged = await fetch(url, {headers: {Range: 'bytes=0-63'}});
  assert.equal(ranged.status, 416, 'Range requests are unsupported');
  await ranged.text();

  // A plain full GET must still work (the export was not consumed).
  const get = await fetch(url);
  assert.equal(get.status, 200);
  await get.text();
  await waitForGone(base, jobId);
});

test('the export is consumed only after a full GET completes, not when streaming starts', async (t) => {
  const base = await studio(t, {render: writeBig});
  const jobId = await startJob(base, bigProject);
  await waitFor(base, jobId, 'done', BIG_JOB_WAIT_ATTEMPTS);
  const url = `${base}/api/render/jobs/${jobId}/file`;

  const get = await fetch(url);
  assert.equal(get.status, 200);
  const reader = get.body.getReader();
  await reader.read(); // streaming has started; the server is mid-stream now

  // While the download is in flight, the export must not be consumed yet.
  const inFlight = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(inFlight.status, 'done', 'the job is still present while the download is in flight');

  // The reader owns the body, so drain it to the end to complete the download.
  for (;;) {
    const {done} = await reader.read();
    if (done) break;
  }
  await waitForGone(base, jobId);
});

test('an interrupted full GET retains the export for a subsequent retry', async (t) => {
  const base = await studio(t, {render: writeBig});
  const jobId = await startJob(base, bigProject);
  await waitFor(base, jobId, 'done', BIG_JOB_WAIT_ATTEMPTS);
  const url = new URL(`${base}/api/render/jobs/${jobId}/file`);

  // Start a full GET, read some bytes, then destroy the socket to interrupt it.
  const request = http.get(url, (res) => {
    let received = 0;
    res.on('data', (chunk) => {
      received += chunk.length;
      if (received >= 100_000) res.socket.destroy();
    });
    res.on('error', () => {}); // swallow the disconnect error
  });
  await new Promise((resolve, reject) => {
    request.on('response', resolve);
    request.on('error', reject);
  });

  // The server must release the claim once the stream stops, so a retry succeeds.
  const retry = await waitForDownload(base, jobId, 200);
  await retry.text(); // complete the retry (consumes the export)
  await waitForGone(base, jobId);
});

test('completed export downloads under a dot-prefixed TMPDIR segment', async (t) => {
  const previousTmpdir = process.env.TMPDIR;
  const dotParent = await mkdtemp('/tmp/remain-studio-dotparent-');
  const dotTmp = join(dotParent, '.dot-tmp');
  await mkdir(dotTmp, {recursive: true});
  process.env.TMPDIR = dotTmp;
  t.after(async () => {
    process.env.TMPDIR = previousTmpdir;
    await rm(dotParent, {recursive: true, force: true});
  });
  const base = await studio(t, {render: writeNative});
  const jobId = await startJob(base);
  await waitFor(base, jobId, 'done');
  const response = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(response.status, 200, 'dot-prefixed TMPDIR segments must not cause sendFile 404');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length > 0, 'downloaded master must contain MP4 bytes');
  await waitForGone(base, jobId);
});

// --- Task 04: expected-audio validation ---------------------------------------
// The composition — not the renderer's output — decides whether an export must
// contain audio. A native render that silently drops required audio must fail
// the job before publication; an intentionally silent export must still publish.

// Synthetic fixtures only (no personal media): a 440 Hz tone soundtrack WAV and
// color-bar video/clip sources, all generated with ffmpeg. They are written to
// seekable temp files first: piping WAV/MP4 to stdout produces headers the
// server's strict decoder rejects (unknown RIFF size, unseekable moov).
async function wavBlob(seconds = 0.1) {
  const dir = await mkdtemp(join(tmpdir(), 'remain-audio-fixture-'));
  try {
    const file = join(dir, 'soundtrack.wav');
    await ffmpeg([
      '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${seconds}`,
      '-c:a', 'pcm_s16le', file,
    ]);
    return new Blob([await readFile(file)], {type: 'audio/wav'});
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}
async function mediaBlob({container = 'mp4', size = '640x360', frames = 3, withAudio = false} = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'remain-media-fixture-'));
  try {
    const file = join(dir, `source.${container === 'mp4' ? 'mp4' : 'mkv'}`);
    await ffmpeg([
      '-f', 'lavfi', '-i', `color=red:size=${size}:rate=30`,
      ...(withAudio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'] : []),
      '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      ...(withAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', '-shortest'] : []),
      '-f', container, file,
    ]);
    return new Blob([await readFile(file)], {type: container === 'mp4' ? 'video/mp4' : 'video/x-matroska'});
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}
// The real renderer mixes every active audio source into one stream; the mocks
// below stand in for that by writing a native file with (or without) audio.
const writeNativeWith = (audioOpts = {}) => async (job) => {
  const {frameRange} = job;
  const {project} = job.inputProps;
  const frames = frameRange ? frameRange[1] - frameRange[0] + 1 : project.durationInFrames;
  await encode(job.outputLocation, {frames, ...audioOpts});
};
const writeNativeAudio = writeNativeWith({audio: true});
const writeNativeMp3 = writeNativeWith({audio: true, acodec: 'mp3'});
const trackClip = (id, mediaId, frames, {muted = false} = {}) => ({
  id, mediaId, name: mediaId, sourceFrames: frames, inFrame: 0, outFrame: frames, muted,
});
const trackProject = (clips, extra = {}) => ({
  width: 1280, height: 720,
  durationInFrames: clips.reduce((total, clip) => total + clip.outFrame - clip.inFrame, 0),
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
  videoTrack: clips,
  ...extra,
});
// Downloads the published master and returns its ffprobe JSON.
async function probeMaster(t, base, jobId) {
  const response = await waitForDownload(base, jobId, 200);
  const dir = await mkdtemp(join(tmpdir(), 'remain-expected-audio-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = join(dir, 'master.mp4');
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
  return probe(file);
}

test('a soundtrack export rejects a native render that omits the required audio', async (t) => {
  const base = await studio(t, {render: writeNative});
  const jobId = await startJob(base, project, {audio: await wavBlob()});
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /missing the expected audio/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  assert.ok(await waitForSlot(base));
});

test('a soundtrack export publishes a master that keeps the required audio in sync', async (t) => {
  const base = await studio(t, {render: writeNativeAudio});
  const jobId = await startJob(base, project, {audio: await wavBlob()});
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
  const info = await probeMaster(t, base, jobId);
  const video = info.streams.find((s) => s.codec_type === 'video');
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(`${video.width}x${video.height}`, '1920x1080');
  assert.ok(audio, 'the published master must contain the required audio');
  assert.equal(audio.codec_name, 'aac');
  const videoDuration = Number(video.duration);
  const audioDuration = Number(audio.duration);
  assert.ok(audioDuration + 2 / 30 >= videoDuration, 'the audio must not end before the video');
  assert.ok(audioDuration <= videoDuration + 0.08, 'the AAC padding tolerance is preserved');
});

test('an intentionally silent project publishes a valid silent master', async (t) => {
  const base = await studio(t, {render: writeNative});
  const jobId = await startJob(base);
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
  const info = await probeMaster(t, base, jobId);
  assert.equal(info.streams.filter((s) => s.codec_type === 'audio').length, 0, 'a silent export must stay silent');
  const video = info.streams.find((s) => s.codec_type === 'video');
  assert.equal(video.codec_name, 'h264');
  assert.equal(`${video.width}x${video.height}`, '1920x1080');
});

test('a muted track clip with source audio does not require audio in the native render', async (t) => {
  const base = await studio(t, {render: writeNative});
  const value = trackProject([trackClip('c1', 'm1', 30, {muted: true})]);
  const jobId = await startJob(base, value, {
    clips: {m1: await mediaBlob({container: 'matroska', frames: 30, withAudio: true})},
  });
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
});

test('an unmuted track clip with source audio rejects a silent native render', async (t) => {
  const base = await studio(t, {render: writeNative});
  const value = trackProject([trackClip('c1', 'm1', 30)]);
  const jobId = await startJob(base, value, {
    clips: {m1: await mediaBlob({container: 'matroska', frames: 30, withAudio: true})},
  });
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /missing the expected audio/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
});

test('a selected range that excludes the audio clip exports silently', async (t) => {
  const base = await studio(t, {render: writeNative});
  // Clip m1 (audio) spans [0,30); clip m2 (silent) spans [30,60). The range
  // selects only m2, and m1 merely touches the range start (end-exclusive).
  const value = trackProject(
    [trackClip('c1', 'm1', 30), trackClip('c2', 'm2', 30)],
    {renderRange: {startFrame: 30, endFrame: 60}},
  );
  const jobId = await startJob(base, value, {clips: {
    m1: await mediaBlob({container: 'matroska', frames: 30, withAudio: true}),
    m2: await mediaBlob({container: 'matroska', frames: 30}),
  }});
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
});

test('a legacy video with source audio rejects a silent native render', async (t) => {
  const base = await studio(t, {render: writeNative});
  const jobId = await startJob(base, project, {video: await mediaBlob({withAudio: true})});
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /missing the expected audio/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
});

test('legacy selected range only requires audio from overlapping media', async (t) => {
  const video = await mediaBlob({frames: 30, withAudio: true});
  const soundtrack = await wavBlob(2);
  const cases = [
    {name: 'exact end boundary', startFrame: 30, endFrame: 42},
    {name: 'entirely off-range', startFrame: 36, endFrame: 48},
    {name: 'one-frame overlap preserves AAC', startFrame: 29, endFrame: 41, nativeAudio: true},
    {name: 'one-frame overlap requires audio', startFrame: 29, endFrame: 41, shouldFail: true},
    {name: 'off-range video with soundtrack preserves AAC', startFrame: 36, endFrame: 48, audio: soundtrack, nativeAudio: true},
    {name: 'off-range video with soundtrack requires audio', startFrame: 36, endFrame: 48, audio: soundtrack, shouldFail: true},
  ];
  for (const {name, startFrame, endFrame, audio, nativeAudio, shouldFail} of cases) {
    await t.test(name, async (t) => {
      const base = await studio(t, {render: nativeAudio ? writeNativeAudio : writeNative});
      const jobId = await startJob(base, {
        ...project, durationInFrames: 60, videoDurationInFrames: 30, renderRange: {startFrame, endFrame},
      }, {video, audio});
      if (shouldFail) {
        const job = await waitFor(base, jobId, 'failed');
        assert.match(job.error, /missing the expected audio/i);
        assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
      } else {
        await waitFor(base, jobId, 'done');
        const info = await probeMaster(t, base, jobId);
        const audioCodecs = info.streams.filter((stream) => stream.codec_type === 'audio').map((stream) => stream.codec_name);
        assert.deepEqual(audioCodecs, nativeAudio ? ['aac'] : []);
      }
    });
  }
});

test('mixed audio keeps the required audio through the upscale', async (t) => {
  const base = await studio(t, {render: writeNativeAudio});
  const jobId = await startJob(base, project, {
    audio: await wavBlob(),
    video: await mediaBlob({withAudio: true}),
  });
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
  const info = await probeMaster(t, base, jobId);
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  assert.ok(audio, 'a mixed export must keep audio');
  assert.equal(audio.codec_name, 'aac');
});

test('a master that loses the required audio is rejected and never published', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'remain-lost-audio-'));
  const silentMaster = join(dir, 'silent-master.mp4');
  await encode(silentMaster, {size: '1920x1080', range: 'tv', frames: 3});
  const bad = await readFile(silentMaster);
  let native;
  const base = await studio(t, {
    render: async (job) => {
      await writeNativeAudio(job);
      native = await readFile(job.outputLocation);
    },
    masterHooks: {onStage: async (stage, ctx) => {
      if (stage !== 'validate') return;
      assert.deepEqual(await readFile(ctx.input), native); // the native still has audio
      await writeFile(ctx.output, bad); // the candidate master loses it
    }},
  });
  const jobId = await startJob(base, project, {audio: await wavBlob()});
  const job = await waitFor(base, jobId, 'failed');
  assert.match(job.error, /AAC/i);
  assert.equal((await fetch(`${base}/api/render/jobs/${jobId}/file`)).status, 409);
  await rm(dir, {recursive: true, force: true});
});

test('non-AAC native audio is re-encoded to AAC in the published master', async (t) => {
  const base = await studio(t, {render: writeNativeMp3});
  const jobId = await startJob(base, project, {audio: await wavBlob()});
  const job = await waitFor(base, jobId, 'done');
  assert.equal(job.status, 'done');
  const info = await probeMaster(t, base, jobId);
  const audio = info.streams.find((s) => s.codec_type === 'audio');
  assert.ok(audio);
  assert.equal(audio.codec_name, 'aac', 'the master must carry AAC after re-encode');
});
