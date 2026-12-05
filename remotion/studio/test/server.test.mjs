import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {access, chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {request} from 'node:http';
import {networkInterfaces, tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {mediaEndSeconds, probeAudioCodec, assertIs1080Master} from '../server.mjs';

// Express's sendFile (via the `send` package) rejects any path containing a
// hidden segment by default (dotfiles: 'ignore'). Render job directories are
// created under os.tmpdir(); when the ambient temp dir is hidden (e.g. a
// ~/.hermes cache), every export download returns 404 regardless of the
// single-use lifecycle. Pin TMPDIR to a controlled, non-hidden directory so the
// download tests are deterministic across environments.
process.env.TMPDIR = await mkdtemp('/tmp/remain-studio-download-');

const project = {
  width: 720,
  height: 1280,
  durationInFrames: 30,
  cues: [{text: 'Hello', start: 0, words: [{text: 'Hello', start: 0}]}],
};
const exec = promisify(execFile);
// A minimal valid 16:9 H.264 MP4 used as the mock renderer's output so the
// server's post-render 1080p upscale runs exactly like it does for a real render.
const mockMp4s = new Map();
async function makeMockMp4(frames = 30) {
  const cached = mockMp4s.get(frames);
  if (cached) return cached;
  const tmp = join(tmpdir(), `studio-mock-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=red:size=320x180:rate=30`,
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, {force: true});
  mockMp4s.set(frames, bytes);
  return bytes;
}
// The real renderer mixes the soundtrack into the native output, so a mock
// render that receives an audioSrc must emit an audio stream too — a silent
// native output for a soundtrack composition misrepresents the contract.
const mockMp4WithAudios = new Map();
async function makeMockMp4WithAudio(frames = 30) {
  const cached = mockMp4WithAudios.get(frames);
  if (cached) return cached;
  const tmp = join(tmpdir(), `studio-mock-audio-${randomUUID()}.mp4`);
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=red:size=320x180:rate=30`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000`,
    '-frames:v', String(frames), '-t', String(frames / 30),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
    '-f', 'mp4', tmp,
  ]);
  const bytes = await readFile(tmp);
  await rm(tmp, {force: true});
  mockMp4WithAudios.set(frames, bytes);
  return bytes;
}
const render = async ({outputLocation, frameRange, inputProps}) => {
  const frames = frameRange ? frameRange[1] - frameRange[0] + 1 : inputProps?.project?.durationInFrames ?? 30;
  const bytes = inputProps?.audioSrc
    ? await makeMockMp4WithAudio(frames)
    : await makeMockMp4(frames);
  await writeFile(outputLocation, bytes);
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

function form(value = project, audio, video) {
  const data = new FormData();
  data.set('project', JSON.stringify(value));
  if (audio) data.set('audio', audio, 'sample.wav');
  if (video) data.set('video', video, 'sample.mkv');
  return data;
}

function post(base, body = form(), headers) {
  return fetch(`${base}/api/render`, {method: 'POST', body, headers});
}

async function startJob(base, body = form(), headers) {
  const response = await post(base, body, headers);
  assert.equal(response.status, 202, 'POST /api/render must only accept the job');
  return (await response.json()).jobId;
}

async function waitForStatus(base, jobId, status) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status === status) return job;
    if (job.status !== 'running') assert.fail(`Job settled as ${job.status}, expected ${status}`);
    await delay(20);
  }
  assert.fail(`Job ${jobId} never reached status ${status}`);
}

async function downloadJob(base, jobId) {
  const job = await waitForStatus(base, jobId, 'done');
  const file = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  return {job, file};
}

async function exportMp4(base, body = form(), headers) {
  const jobId = await startJob(base, body, headers);
  const {job, file} = await downloadJob(base, jobId);
  return {jobId, job, bytes: Buffer.from(await file.arrayBuffer())};
}

// Write the rendered bytes to a temp file and probe its streams so the tests
// can verify the 1920x1080 master the server produces after the render.
async function probeVideo(bytes) {
  const tmp = join(tmpdir(), `studio-probe-${randomUUID()}.mp4`);
  await writeFile(tmp, bytes);
  try {
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_name,width,height', '-of', 'json', tmp]);
    return JSON.parse(stdout).streams;
  } finally {
    await rm(tmp, {force: true});
  }
}

async function assertIs1080(bytes) {
  const streams = await probeVideo(bytes);
  assert.equal(streams[0].codec_name, 'h264');
  assert.equal(streams[0].width, 1920);
  assert.equal(streams[0].height, 1080);
}

test('serves Vite source and HMR on the Studio port without bypassing the render API or LAN boundary', async (t) => {
  const base=await studio(t,{dev:true});
  const page=await fetch(`${base}/`);
  assert.equal(page.status,200);
  assert.match(await page.text(), /\/\@vite\/client/);
  const app=await fetch(`${base}/App.tsx`);
  assert.equal(app.status,200);
  assert.match(await app.text(), /react-refresh/);
  const source=await fetch(`${base}/server.mjs`);
  assert.equal(source.status,403);
  await source.arrayBuffer();
  await assertIs1080((await exportMp4(base,form(),{Origin:base})).bytes);
  const status=await new Promise((resolve,reject)=>{
    const req=request(`${base}/__studio_hmr`,{headers:{Connection:'Upgrade',Upgrade:'websocket',Origin:'http://example.org','Sec-WebSocket-Protocol':'vite-hmr'}},res=>{
      res.resume();resolve(res.statusCode);
    });
    req.on('upgrade',(_res,socket)=>{socket.destroy();reject(Error('Cross-origin dev WebSocket was accepted'));});
    req.on('error',reject);
    req.end();
  });
  assert.equal(status,403);
});

test('exports MP4 from a validated multipart project with no media', async (t) => {
  let props;
  const base = await studio(t, {render: async (job) => {
    props = job.inputProps;
    assert.equal(Object.hasOwn(job, 'frameRange'), false);
    await render(job);
  }});
  const jobId = await startJob(base, form({...project, audioSrc: 'https://example.org/audio', videoSrc: 'https://example.org/video'}), {Origin: base});
  const {job, file} = await downloadJob(base, jobId);
  assert.equal(job.status, 'done');
  assert.equal(job.progress, 1);
  assert.match(file.headers.get('content-type'), /^video\/mp4\b/);
  await assertIs1080(Buffer.from(await file.arrayBuffer()));
  assert.deepEqual(props, {project, audioSrc: null, videoSrc: null});
});

test('passes the optional iGPU flag to the renderer and keeps it off by default', async (t) => {
  const seen = [];
  const base = await studio(t, {render: async (job) => {
    seen.push(job.gpu);
    await render(job);
  }});
  await downloadJob(base, await startJob(base, form(), {Origin: base}));
  const gpuForm = form();
  gpuForm.set('gpu', '1');
  await downloadJob(base, await startJob(base, gpuForm, {Origin: base}));
  assert.deepEqual(seen, [false, true]);
});

test('rejects cross-origin renders, including opaque browser origins', async (t) => {
  let renders = 0;
  const base = await studio(t, {render: async (job) => { renders++; await render(job); }});
  for (const headers of [
    {Origin: 'https://example.org'},
    {Origin: 'null'},
    {'Sec-Fetch-Site': 'cross-site'},
  ]) {
    const response = await post(base, form(), headers);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  assert.equal(renders, 0);
});

test('rejects a DNS-rebound Host even when the Origin matches it', async (t) => {
  const base = await studio(t);
  const rogue = 'example.org:4317';
  const response = await new Promise((resolve, reject) => {
    const req = request(`${base}/api/render`, {
      method: 'POST', headers: {Host: rogue, Origin: `http://${rogue}`},
    }, resolve);
    req.on('error', reject);
    req.end();
  });
  response.resume();
  assert.equal(response.statusCode, 403);
});

test('scoped listeners preserve local, LAN and Tailscale addresses without a wildcard', async (t) => {
  const ifaces = networkInterfaces();
  const lanHost = Object.entries(ifaces).filter(([name])=>name!=='tailscale0').flatMap(([,entries])=>entries)
    .find(entry=>entry.family==='IPv4' && !entry.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address))?.address;
  const tailHost = ifaces.tailscale0?.find(entry=>entry.family==='IPv4')?.address;
  if (!lanHost && !tailHost) return t.skip('No scoped IPv4 interface present');
  const staticRoot = await mkdtemp(join(tmpdir(), 'remain-static-'));
  t.after(() => rm(staticRoot, {recursive: true, force: true}));
  await writeFile(join(staticRoot, 'index.html'), '<!doctype html><title>Remain Studio</title>');
  const base = await studio(t,{bindHost:'interfaces',lanHost,tailHost,staticRoot});
  const port = new URL(base).port;
  for (const address of [lanHost,tailHost].filter(Boolean)) {
    const url = `http://${address}:${port}`;
    const page = await fetch(url);
    assert.equal(page.status,200);
    await page.arrayBuffer();
    const spoofed = await new Promise((resolve,reject)=>{
      const req=request(url,{headers:{Host:`127.0.0.1:${port}`}},res=>{res.resume();resolve(res.statusCode);});
      req.on('error',reject);req.end();
    });
    assert.equal(spoofed,403);
    assert.equal((await fetch(`${url}/api/internal/video/test`)).status,403);
    assert.equal((await post(url,form(),{Origin:base})).status,403);
    const jobId = await startJob(url,form(),{Origin:url});
    assert.equal((await waitForStatus(base,jobId,'done')).status,'done');
  }
  assert.equal((await fetch(base)).status,200);
});

test('LAN opt-in binds all IPv4 interfaces but only trusts the selected local authority', async (t) => {
  const {startStudioServer} = await import('../server.mjs');
  await assert.rejects(startStudioServer({port:0,bindHost:'0.0.0.0'}),/private.*IPv4/i);
  const ip = Object.values(networkInterfaces()).flat().find(n=>n.family==='IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))?.address;
  if (!ip) return t.skip('No private IPv4 interface to exercise LAN mode');
  const server=await startStudioServer({port:0,bindHost:'0.0.0.0',lanHost:ip,render});
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  assert.equal(server.address().address,'0.0.0.0');
  const base=`http://${ip}:${server.address().port}`;
  const ok=await post(base,form(),{Origin:base,'Sec-Fetch-Site':'same-origin'});
  assert.equal(ok.status,202);
  const {file} = await downloadJob(base, (await ok.json()).jobId);
  assert.equal(file.status,200);
  await file.arrayBuffer();
  const blocked=await post(base,form(),{Origin:'http://example.org','Sec-Fetch-Site':'cross-site'});
  assert.equal(blocked.status,403);
  await blocked.arrayBuffer();
  for (const kind of ['audio', 'video']) {
    const hidden=await fetch(`${base}/api/internal/${kind}/test`);
    assert.equal(hidden.status,403);
    await hidden.arrayBuffer();
  }
});

function wav(seconds = 0.1) {
  const bytes = seconds * 16_000;
  const data = Buffer.alloc(44 + bytes);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(bytes, 40);
  return new Blob([data], {type: 'audio/wav'});
}

test('serves normalized local audio to the renderer with byte ranges, then removes it', async (t) => {
  let source;
  let workspace;
  const base = await studio(t, {render: async (job) => {
    source = job.inputProps.audioSrc;
    workspace = job.workspace;
    assert.equal(new URL(source).origin, base);
    const media = await fetch(source, {headers: {Range: 'bytes=0-11', Origin: 'http://localhost:54321'}});
    assert.equal(media.status, 206);
    assert.match(media.headers.get('content-range'), /^bytes 0-11\//);
    assert.equal(media.headers.get('access-control-allow-origin'), '*');
    assert.equal(Buffer.from(await media.arrayBuffer()).toString('ascii', 8), 'WAVE');
    await render(job);
  }});
  const jobId = await startJob(base, form(project, wav()));
  assert.equal((await waitForStatus(base, jobId, 'done')).status, 'done');
  const expired = await fetch(source);
  assert.equal(expired.status, 404, 'Normalized media must not outlive the render');
  await expired.arrayBuffer();
  const {file} = await downloadJob(base, jobId);
  await file.arrayBuffer();
  await waitForRemoval(workspace);
});

test('normalizes an uploaded video and serves it alongside an independent audio upload', async (t) => {
  const {stdout} = await exec('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=red:size=1440x720:rate=12',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1',
    '-c:v', 'mpeg4', '-c:a', 'pcm_s16le', '-f', 'matroska', 'pipe:1',
  ], {encoding: 'buffer'});
  let inputProps, workspace;
  const base = await studio(t, {render: async (job) => {
    ({inputProps, workspace} = job);
    const {audioSrc, videoSrc} = inputProps;
    assert.equal(new URL(videoSrc).origin, base);
    assert.match(new URL(videoSrc).pathname, /^\/api\/internal\/video\/[\da-f-]{36}$/);
    const wrongKind = await fetch(audioSrc.replace('/audio/', '/video/'));
    assert.equal(wrongKind.status, 404);
    await wrongKind.arrayBuffer();
    const response = await fetch(videoSrc, {headers: {Range: 'bytes=0-11', Origin: base}});
    assert.equal(response.status, 206);
    assert.match(response.headers.get('content-type'), /^video\/mp4\b/);
    assert.match(response.headers.get('content-range'), /^bytes 0-11\//);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii', 4, 8), 'ftyp');
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_name,width,height,pix_fmt', '-of', 'json', videoSrc]);
    assert.deepEqual(JSON.parse(stdout).streams, [
      {codec_name: 'h264', width: 1280, height: 640, pix_fmt: 'yuv420p'}, {codec_name: 'aac'},
    ]);
    const audioResponse = await fetch(audioSrc);
    assert.equal(Buffer.from(await audioResponse.arrayBuffer()).toString('ascii', 8, 12), 'WAVE');
    await render(job);
  }});
  const jobId = await startJob(base, form(project, wav(), new Blob([stdout])));
  assert.equal((await waitForStatus(base, jobId, 'done')).status, 'done');
  const expired = await fetch(inputProps.videoSrc);
  assert.equal(expired.status, 404);
  await expired.arrayBuffer();
  const {file} = await downloadJob(base, jobId);
  await file.arrayBuffer();
  await waitForRemoval(workspace);
});

test('accepts silent MP4, MOV and WebM uploads as video-only projects', async (t) => {
  for (const container of ['mp4', 'mov', 'webm']) {
    await t.test(container, async (t) => {
      const codec = container === 'webm' ? ['-c:v', 'libvpx'] : ['-c:v', 'mpeg4', '-movflags', '+frag_keyframe+empty_moov'];
      const {stdout} = await exec('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
        'color=blue:size=64x96:rate=4', '-t', '1', ...codec, '-f', container, 'pipe:1'], {encoding: 'buffer'});
      const base = await studio(t, {render: async (job) => {
        assert.equal(job.inputProps.audioSrc, null);
        const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name',
          '-of', 'csv=p=0', job.inputProps.videoSrc]);
        assert.equal(stdout.trim(), 'h264');
        await render(job);
      }});
      const {bytes} = await exportMp4(base, form({...project, cues: []}, undefined, new Blob([stdout])));
      await assertIs1080(bytes);
    });
  }
});

const sourceClip = (id, mediaId, end) => ({id, mediaId, name: `${mediaId}.mp4`,
  sourceFrames: end, inFrame: end - 1, outFrame: end, muted: true});

function trackForm(clips, media) {
  const data = form({...project, cues: [], videoTrack: clips});
  for (const {mediaId} of clips) data.set(`clip-${mediaId}`, media, 'source.mp4');
  return data;
}

async function trackFixture() {
  const {stdout} = await exec('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
    'testsrc2=s=160x90:r=30:d=0.4', '-c:v', 'libx264', '-threads', '1',
    '-movflags', '+frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], {encoding: 'buffer'});
  return new Blob([stdout]);
}

test('bounds aggregate track preparation by the furthest source frame per media ID before accepting the job', async (t) => {
  const {FPS, MAX_SECONDS} = await import('../project.mjs');
  const end = MAX_SECONDS * FPS / 2;
  const a = sourceClip('clip-a', 'source-a', end);
  const reuse = sourceClip('clip-reuse', 'source-a', end + 1);
  const b = sourceClip('clip-b', 'source-b', end);
  const base = await studio(t);
  const media = await trackFixture();
  const refused = await post(base, trackForm([{...a, sourceFrames: end + 1}, reuse, b], media));
  assert.equal(refused.status, 400, 'Two individually valid sources exceed the aggregate by one frame');
  assert.match((await refused.json()).error, /preparation limit/i);
  const accepted = await exportMp4(base, trackForm([a, sourceClip('clip-reuse', 'source-a', end), b], media));
  await assertIs1080(accepted.bytes); // Reusing Source A at the exact aggregate limit must not charge it twice
});

test('keeps variable source presentation timestamps in the normalized track MP4', async (t) => {
  const {stdout: source} = await exec('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
    'testsrc2=s=160x90:r=24:d=0.5', '-vf', "select='not(eq(mod(n,3),1))'", '-fps_mode', 'passthrough',
    '-c:v', 'libx264', '-threads', '1', '-movflags', '+frag_keyframe+delay_moov', '-f', 'mp4', 'pipe:1'],
  {encoding: 'buffer'});
  const expectedPts = ['0.000000', '0.083333', '0.125000', '0.208333', '0.250000', '0.333333', '0.375000', '0.458333'];
  const base = await studio(t, {render: async job => {
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_frames',
      '-show_entries', 'frame=pts_time', '-of', 'json', job.inputProps.videoSources['source-a']]);
    assert.deepEqual(JSON.parse(stdout).frames.map(({pts_time}) => pts_time), expectedPts);
    await render(job);
  }});
  const body = trackForm([sourceClip('clip-a', 'source-a', 15)], new Blob([source]));
  await assertIs1080((await exportMp4(base, body)).bytes);
});

test('stops track preparation before the renderer when distinct normalized sources exceed one byte budget', async (t) => {
  const media = await trackFixture();
  const a = sourceClip('clip-a', 'source-a', 12);
  const b = sourceClip('clip-b', 'source-b', 12);
  const reuse = sourceClip('clip-reuse', 'source-a', 12);
  let normalizedBytes;
  const measure = await studio(t, {render: async job => {
    const response = await fetch(job.inputProps.videoSources['source-a']);
    assert.equal(response.status, 200);
    normalizedBytes = (await response.arrayBuffer()).byteLength;
    await render(job);
  }});
  await exportMp4(measure, trackForm([a], media));
  assert.ok(normalizedBytes > 1);

  let renders = 0;
  const base = await studio(t, {trackStorageBytes: normalizedBytes * 2 - 1, render: async job => {
    renders++;
    await render(job);
  }});
  const id = await startJob(base, trackForm([a, b], media));
  const failed = await waitForStatus(base, id, 'failed');
  assert.match(failed.error, /prepared video clips exceed.*storage limit/i);
  assert.equal(renders, 0);
  assert.equal((await fetch(`${base}/api/render/jobs/${id}/file`)).status, 409);
  await assertIs1080((await exportMp4(base, trackForm([a, reuse], media))).bytes);
  assert.equal(renders, 1, 'Reuse one normalized source, and release the job slot after exceeding the cap');
});

test('passes an inclusive Remotion range without shifting the media or shortening the project', async (t) => {
  const rangeProject = {...project, cues: [], durationInFrames: 5400,
    renderRange: {startFrame: 959, endFrame: 960}};
  const base = await studio(t, {render: async (job) => {
    assert.deepEqual(job.inputProps.project, rangeProject);
    assert.deepEqual(job.frameRange, [959, 959]);
    const {stdout} = await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', job.inputProps.audioSrc]);
    assert.equal(Number(stdout), 32);
    await render(job);
  }});
  const jobId = await startJob(base, form(rangeProject, wav(45)));
  const {file} = await downloadJob(base, jobId);
  await file.arrayBuffer();
});

test('reports render progress while a render is running', async (t) => {
  const entered = Promise.withResolvers();
  const midRender = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job);
    await midRender.promise;
    await render(job);
  }});
  const jobId = await startJob(base);
  const job = await entered.promise;
  const started = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(started.status, 'running');
  assert.equal(started.phase, 'upload');
  assert.equal(started.progress, 0);
  job.report({phase: 'bundle', progress: 0.5});
  job.report({phase: 'render', progress: 0.4, renderedFrames: 12, totalFrames: 30, etaMs: 6000});
  const running = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.deepEqual(running, {id: jobId, status: 'running', phase: 'render', progress: 0.49,
    renderedFrames: 12, totalFrames: 30, etaMs: 6000, elapsedMs: running.elapsedMs});
  assert.ok(running.elapsedMs >= 0);
  assert.equal(JSON.stringify(running).includes(job.workspace), false,
    'A job view must not expose render workspace paths');
  const busy = await post(base);
  assert.equal(busy.status, 409);
  await busy.json();
  job.report({phase: 'muxing', progress: 1});
  const finishing = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(finishing.progress, 0.85, 'Render ends at 85%; the master pipeline closes the bar');
  job.report({phase: 'publish', progress: 1});
  const published = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.ok(published.progress < 1, 'A running job must not report 100% before the master is published and downloadable');
  assert.equal(published.progress, 0.99, 'The publish stage keeps the bar at its 99% floor while the job is still running');
  midRender.resolve();
  const {job: doneJob, file} = await downloadJob(base, jobId);
  assert.equal(file.status, 200);
  await file.arrayBuffer();
  assert.equal(doneJob.status, 'done', 'Only a completed job reports the done status');
  assert.equal(doneJob.progress, 1, 'A completed, downloadable master closes the bar at 100%');
  assert.equal(doneJob.renderedFrames, 30, 'Terminal renderedFrames is preserved on completion');
  assert.equal(doneJob.totalFrames, 30, 'Terminal totalFrames is preserved on completion');
  assert.equal(doneJob.etaMs, null, 'A completed job reports no remaining time');
  const gone = await fetch(`${base}/api/render/jobs/${jobId}`);
  assert.equal(gone.status, 404, 'A downloaded job must stop being pollable');
  await gone.json();
});

test('reports the render ETA as unknown unless it is a positive estimate', async (t) => {
  const entered = Promise.withResolvers();
  const held = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job);
    await held.promise;
    await render(job);
  }});
  const jobId = await startJob(base);
  const job = await entered.promise;
  job.report({phase: 'render', progress: 0.5, etaMs: 0});
  let view = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(view.etaMs, null, 'A zero render ETA must be reported as unknown, not zero');
  job.report({phase: 'render', progress: 0.5, etaMs: undefined});
  view = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(view.etaMs, null, 'An undefined render ETA must be reported as unknown');
  job.report({phase: 'render', progress: 0.5, etaMs: 4500});
  view = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(view.etaMs, 4500, 'A valid positive render ETA is preserved');
  held.resolve();
  const {file} = await downloadJob(base, jobId);
  assert.equal(file.status, 200);
  await file.arrayBuffer();
});

test('job reads stay inside the same local network boundary as renders', async (t) => {
  const base = await studio(t);
  const response = await new Promise((resolve, reject) => {
    const req = request(`${base}/api/render/jobs/00000000-0000-4000-8000-000000000000`, {headers: {Host: 'example.org:4317'}}, resolve);
    req.on('error', reject);
    req.end();
  });
  assert.equal(response.statusCode, 403);
  response.resume();
});

async function waitForRemoval(workspace) {
  for (let attempt = 0; attempt < 25; attempt++) {
    try {
      await access(workspace);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    await delay(10);
  }
  assert.fail('Render workspace was not removed');
}

test('rejects empty audio before a job is even created', async (t) => {
  const base = await studio(t, {render: () => assert.fail('Empty audio reached the renderer')});
  const response = await post(base, form(project, new Blob([], {type: 'audio/wav'})));
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /audio/i);
});

test('reports disguised audio as a failed job instead of rendering it', async (t) => {
  let renders = 0;
  const base = await studio(t, {render: async (job) => { renders++; await render(job); }});
  const jobId = await startJob(base, form(project, new Blob(['#EXTM3U\nhttps://example.org/audio.mp3\n'], {type: 'audio/wav'})));
  const job = await waitForStatus(base, jobId, 'failed');
  assert.match(job.error, /audio/i);
  assert.equal(renders, 0);
});

test('rejects malformed multipart, invalid projects, and client media URLs', async (t) => {
  let renders = 0;
  const base = await studio(t, {render: async (job) => { renders++; await render(job); }});
  const invalidAudio = form();
  invalidAudio.set('audio', 'https://example.org/beep.wav');
  const externalField = form();
  externalField.set('audioSrc', 'https://example.org/beep.wav');
  const duplicateProject = form();
  duplicateProject.append('project', JSON.stringify(project));
  const invalidVideo = form();
  invalidVideo.set('video', 'https://example.org/video.mp4');
  const externalVideo = form();
  externalVideo.set('videoSrc', 'https://example.org/video.mp4');
  const duplicateVideo = form(project, undefined, new Blob(['first']));
  duplicateVideo.append('video', new Blob(['second']), 'second.mp4');
  for (const response of [
    await post(base, 'not multipart'),
    await post(base, 'missing parts', {'Content-Type': 'multipart/form-data; boundary=test'}),
    await post(base, form({...project, durationInFrames: 216001})),
    await post(base, invalidAudio),
    await post(base, externalField),
    await post(base, duplicateProject),
    await post(base, invalidVideo),
    await post(base, externalVideo),
    await post(base, duplicateVideo),
  ]) {
    assert.ok(response.status === 400 || response.status === 415);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  assert.equal(renders, 0);
});

test('rejects empty video before a job is even created', async (t) => {
  const base = await studio(t, {render: () => assert.fail('Empty video reached the renderer')});
  const response = await post(base, form(project, undefined, new Blob([])));
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /video/i);
});

test('reports video disguises outside the demuxer allowlist as a failed job', async (t) => {
  const cases = {'disguised WAV': wav(), corrupt: new Blob(['not a video'], {type: 'video/mp4'})};
  for (const [name, video] of Object.entries(cases)) {
    await t.test(name, async (t) => {
      const base = await studio(t, {render: () => assert.fail('Invalid media reached the renderer')});
      const jobId = await startJob(base, form(project, undefined, video));
      const job = await waitForStatus(base, jobId, 'failed');
      assert.match(job.error, /video/i);
    });
  }
});

test('rejects oversized audio even when the multipart body fits', async (t) => {
  const base = await studio(t);
  const audio = (size) => new Blob([Buffer.alloc(size)], {type: 'audio/wav'});
  const maxAudio = 25 * 1024 * 1024;
  const overAudio = await post(base, form(project, audio(maxAudio + 1)));
  assert.equal(overAudio.status, 413);
  assert.match((await overAudio.json()).error, /25 MiB/);
});

test('rejects uploads above the video cap or the multipart parser cap', async (t) => {
  const base = await studio(t);
  const maxVideo = 100 * 1024 * 1024;
  const maxBody = 126 * 1024 * 1024;
  const overVideo = await post(base, form(project, undefined, new Blob([Buffer.alloc(maxVideo + 1)])));
  assert.equal(overVideo.status, 413);
  assert.match((await overVideo.json()).error, /100 MiB/);
  const overBody = await new Promise((resolve, reject) => {
    const req = request(`${base}/api/render`, {method: 'POST', headers: {
      'Content-Type': 'multipart/form-data; boundary=test', 'Content-Length': maxBody + 1,
    }}, resolve);
    req.on('error', reject);
    req.end();
  });
  assert.equal(overBody.statusCode, 413);
  overBody.resume();
});

test('rejects a second render until the first job finishes', async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job.workspace);
    await release.promise;
    await render(job);
  }});
  const jobId = await startJob(base);
  const workspace = await entered.promise;
  try {
    const second = await post(base);
    assert.equal(second.status, 409);
    assert.match((await second.json()).error, /progress/i);
  } finally {
    release.resolve();
  }
  const {file} = await downloadJob(base, jobId);
  await file.arrayBuffer();
  await waitForRemoval(workspace);
  const retry = await startJob(base);
  const retryFile = await downloadJob(base, retry);
  await retryFile.file.arrayBuffer();
});

test('a second render is rejected while the first project is still uploading', async (t) => {
  const base = await studio(t);
  const packed = new Response(form());
  const contentType = packed.headers.get('content-type');
  const body = Buffer.from(await packed.arrayBuffer());
  const half = Math.floor(body.length / 2);
  // Hold the first request inside the upload: half the body is sent and the
  // rest waits. The slot has to be claimed before the body is even read.
  let finishUpload;
  const first = new Promise((resolve, reject) => {
    const req = request(`${base}/api/render`, {method: 'POST', headers: {
      'content-type': contentType, 'content-length': String(body.length),
    }}, resolve);
    req.on('error', reject);
    req.write(body.subarray(0, half));
    finishUpload = () => req.end(body.subarray(half));
  });
  const second = await post(base);
  assert.equal(second.status, 409, 'An upload that has not finished must already hold the single render slot');
  assert.match((await second.json()).error, /progress/i);
  finishUpload();
  const firstResponse = await first;
  assert.equal(firstResponse.statusCode, 202, 'The upload that claimed the slot must still get its job');
  const {jobId} = JSON.parse(await new Response(firstResponse).text());
  const {file} = await downloadJob(base, jobId);
  await assertIs1080(Buffer.from(await file.arrayBuffer()));
});

test('a render keeps running after the client that started it goes away', async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job.workspace);
    await release.promise;
    await render(job);
  }});
  const controller = new AbortController();
  const started = await fetch(`${base}/api/render`, {method: 'POST', body: form(), signal: controller.signal});
  const jobId = (await started.json()).jobId;
  const workspace = await entered.promise;
  controller.abort();
  const still = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
  assert.equal(still.status, 'running', 'A reload or closed tab must not abandon a running render');
  release.resolve();
  const {file} = await downloadJob(base, jobId);
  await assertIs1080(Buffer.from(await file.arrayBuffer()));
  await waitForRemoval(workspace);
});

test('cancels a running render and frees the single render slot', async (t) => {
  const entered = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job.workspace);
    // A cancel must stop this render; a later render in the same test must not.
    await Promise.race([once(job.signal, 'abort'), delay(1500)]);
    if (job.signal.aborted) throw job.signal.reason;
    await render(job);
  }});
  const jobId = await startJob(base);
  const workspace = await entered.promise;
  const cancel = await fetch(`${base}/api/render/jobs/${jobId}/cancel`, {method: 'POST', headers: {Origin: base}});
  assert.equal(cancel.status, 200);
  assert.deepEqual(await cancel.json(), {id: jobId, status: 'cancelling'});
  const job = await waitForStatus(base, jobId, 'cancelled');
  assert.equal(job.error, undefined, 'A cancel is a decision, not an error');
  await waitForRemoval(workspace);
  const retry = await startJob(base);
  const {file} = await downloadJob(base, retry);
  await file.arrayBuffer();
});

test('serves the video only after the job is done, and only once', async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const base = await studio(t, {render: async (job) => {
    entered.resolve(job.workspace);
    await release.promise;
    await render(job);
  }});
  const jobId = await startJob(base);
  await entered.promise;
  const early = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(early.status, 409, 'A render that is still running has no video yet');
  await early.json();
  release.resolve();
  const {file} = await downloadJob(base, jobId);
  assert.equal(file.status, 200);
  await assertIs1080(Buffer.from(await file.arrayBuffer()));
  const again = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(again.status, 404, 'A downloaded video must not stay on the server');
  await again.json();
});

test('removes a finished video that nobody downloads', async (t) => {
  let workspace;
  const base = await studio(t, {outputTtlMs: 40, render: async (job) => {
    workspace = job.workspace;
    await render(job);
  }});
  const jobId = await startJob(base);
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(job.status, 'done');
  await delay(200);
  const gone = await fetch(`${base}/api/render/jobs/${jobId}`);
  assert.equal(gone.status, 404, 'An abandoned video must expire from the RAM-backed temp dir');
  await gone.json();
  await waitForRemoval(workspace);
});

test('a failed post-render cleanup cannot fail a successful render or delete its MP4', async (t) => {
  let workspace;
  const base = await studio(t, {render: async (job) => {
    workspace = job.workspace;
    await render(job); // writes clip.mp4
    // Simulate transient render artifacts (normalized media, bundle, job file).
    await writeFile(join(workspace, 'normalized-audio.wav'), Buffer.from('transient'));
    await writeFile(join(workspace, 'bundle.js'), Buffer.from('transient'));
    // A read-only directory with contents makes the cleanup's `rm` fail with
    // EACCES, without making the workspace read-only (which the 1080p upscale needs).
    await mkdir(join(workspace, 'cache'));
    await writeFile(join(workspace, 'cache', 'stale'), Buffer.from('transient'));
    await chmod(join(workspace, 'cache'), 0o555);
  }});
  const jobId = await startJob(base);
  const job = await waitForStatus(base, jobId, 'done');
  assert.equal(job.status, 'done', 'A cleanup failure must not mark a successful render as failed');
  assert.equal(job.error, undefined);
  const entries = await readdir(workspace);
  assert.ok(entries.includes('clip.mp4'), 'The produced MP4 must not be deleted by a failed cleanup');
  await assertIs1080(await readFile(join(workspace, 'clip.mp4')));
  // The server could not remove the read-only cache dir; clean it up ourselves.
  t.after(async () => {
    try { await chmod(join(workspace, 'cache'), 0o755); } catch { /* already gone */ }
    await rm(workspace, {recursive: true, force: true});
  });
});

test('refuses to cancel an unknown, finished, or cross-origin job', async (t) => {
  const base = await studio(t);
  const unknown = await fetch(`${base}/api/render/jobs/00000000-0000-4000-8000-000000000000/cancel`, {method: 'POST', headers: {Origin: base}});
  assert.equal(unknown.status, 404);
  await unknown.json();
  const jobId = await startJob(base);
  const {file} = await downloadJob(base, jobId);
  await file.arrayBuffer();
  const finished = await fetch(`${base}/api/render/jobs/${jobId}/cancel`, {method: 'POST', headers: {Origin: base}});
  assert.equal(finished.status, 404);
  await finished.json();
  const foreign = await post(base, form(), {Origin: 'https://example.org'});
  assert.equal(foreign.status, 403);
  await foreign.json();
});

// Regression: mediaEndSeconds must stay synchronous. Wrapping it in `async`
// makes it return a Promise; normalizeAudio/normalizeVideo pass that value into
// the ffmpeg timeout (30_000 + 250 * seconds), which becomes NaN and Node treats
// it as 1ms, so the subprocess is killed instantly and the job fails with
// "Audio/Video preparation timed out".
test('mediaEndSeconds returns a finite number so the ffmpeg timeout is not NaN', () => {
  assert.equal(typeof mediaEndSeconds({durationInFrames: 30}), 'number', 'must be a number, not a Promise');
  assert.ok(Number.isFinite(mediaEndSeconds({durationInFrames: 30})));
  assert.equal(mediaEndSeconds({durationInFrames: 30}), 1);
  assert.equal(mediaEndSeconds({durationInFrames: 30, renderRange: {startFrame: 959, endFrame: 960}}), 32);
});

// Regression: probeAudioCodec and assertIs1080Master must use the promisified
// execFile. In this Node build a bare `await execFile(...)` resolves to the
// ChildProcess instead of {stdout}, so `stdout.trim()` throws
// "stdout.trim is not a function" and every render job fails in the upscale step.
test('upscale probes read a resolved {stdout} so ffprobe output parses (execFile regression)', async (t) => {
  const noAudio = join(tmpdir(), `studio-audio-probe-${randomUUID()}.mp4`);
  const withAudio = join(tmpdir(), `studio-audio-probe-${randomUUID()}.mp4`);
  const ten80 = join(tmpdir(), `studio-audio-probe-${randomUUID()}.mp4`);
  const small = join(tmpdir(), `studio-audio-probe-${randomUUID()}.mp4`);
  try {
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:size=320x180:rate=30',
      '-t', '0.1', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-f', 'mp4', noAudio]);
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:size=320x180:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.1', '-t', '0.1',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-f', 'mp4', withAudio]);
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:size=320x180:rate=30',
      '-frames:v', '3', '-vf', 'scale=1920:1080:flags=lanczos:in_range=tv:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-f', 'mp4', ten80]);
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:size=320x180:rate=30',
      '-t', '0.1', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-f', 'mp4', small]);

    // probeAudioCodec must return the codec name (a string), not a stream.
    assert.equal(await probeAudioCodec(noAudio), '', 'a video with no audio reports an empty codec');
    assert.equal(await probeAudioCodec(withAudio), 'aac', 'an AAC audio stream reports "aac"');

    // assertIs1080Master must pass for 1920x1080 and reject otherwise.
    await assertIs1080Master(ten80);
    await assert.rejects(() => assertIs1080Master(small), /not 1920x1080/);
  } finally {
    for (const file of [noAudio, withAudio, ten80, small]) await rm(file, {force: true});
  }
});
