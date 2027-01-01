// Phase 2A Task 11: Real end-to-end V2 MP4 export verification through POST /api/render
// WITHOUT mock renderer (real Remotion bundle + Chromium render + FFmpeg 1080p BT.709 master).
// Run from remotion/: node studio/test/export-v2-live.mjs [evidence-dir]
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { validateProjectV2 } from '../project-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

const exec = promisify(execFile);
const tmpRoot = await mkdtemp('/tmp/remain-v2-export-');
process.env.TMPDIR = tmpRoot;

const { assertIs1080Master, probeAudioCodec, startStudioServer } = await import('../server.mjs');
const evidenceDir = process.argv[2] ?? join(tmpRoot, 'evidence');
await mkdir(evidenceDir, { recursive: true });

function makeCue(text, start, step = 0.18, extra = {}) {
  const words = text.trim().split(/\s+/).map((w, i) => ({
    text: w,
    start: Math.round((start + i * step) * 1000) / 1000,
    ...(i === 1 ? { emphasis: true } : {}),
  }));
  return { text, start, words, ...extra };
}

async function generateSyntheticAssets() {
  const wavPath = join(tmpRoot, 'synthetic-440hz.wav');
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '1.6', '-ac', '2', '-f', 'wav', wavPath,
  ]);
  const clipPath = join(tmpRoot, 'synthetic-clip.mp4');
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=0x162038:size=640x360:rate=30',
    '-frames:v', '48', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-f', 'mp4', clipPath,
  ]);
  return {
    wavBytes: await readFile(wavPath),
    clipBytes: await readFile(clipPath),
  };
}

async function probeMp4Summary(mp4Path) {
  const { stdout } = await exec('ffprobe', [
    '-v', 'error',
    '-count_frames',
    '-show_entries',
    'stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,sample_aspect_ratio,nb_read_frames,duration:format=format_name,duration',
    '-of', 'json',
    mp4Path,
  ]);
  return JSON.parse(stdout);
}

async function checkVisibleLyricInk(mp4Path, frameIndex = 10, threshold = (r, g, b) => r > 150 && g > 130 && b > 60) {
  const pngPath = `${mp4Path}.frame.png`;
  await exec('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', mp4Path, '-vf', `select=eq(n\\,${frameIndex})`, '-vframes', '1', pngPath,
  ]);
  const { stdout: rgb } = await exec(
    'ffmpeg',
    ['-v', 'error', '-i', pngPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 1920 * 1080 * 3 + 65536 },
  );
  let brightPixels = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (threshold(rgb[i], rgb[i + 1], rgb[i + 2])) brightPixels++;
  }
  await rm(pngPath, { force: true });
  return brightPixels;
}

async function exportThroughRealServer(base, { name, project, audioBytes, clips, expected, sampleFrame, inkThreshold }) {
  const fd = new FormData();
  fd.set('project', JSON.stringify(validateProjectV2(project)));
  if (audioBytes) {
    fd.set('audio', new File([audioBytes], 'song.wav', { type: 'audio/wav' }));
  }
  if (clips) {
    for (const [mediaId, bytes] of Object.entries(clips)) {
      fd.set(`clip-${mediaId}`, new File([bytes], `${mediaId}.mp4`, { type: 'video/mp4' }));
    }
  }

  const postRes = await fetch(`${base}/api/render`, {
    method: 'POST',
    body: fd,
    headers: { Origin: base },
  });
  assert.equal(postRes.status, 202, `${name}: POST /api/render must return 202`);
  const { jobId } = await postRes.json();

  let job;
  for (let attempt = 0; attempt < 600; attempt++) {
    job = await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    if (job.status === 'done') break;
    assert.equal(job.status, 'running', `${name}: job failed: ${job.status} (${job.error})`);
    await delay(250);
  }
  assert.equal(job?.status, 'done', `${name}: export timed out`);

  const fileRes = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(fileRes.status, 200, `${name}: file download must succeed`);
  const mp4Bytes = Buffer.from(await fileRes.arrayBuffer());
  assert.ok(mp4Bytes.length > 5000, `${name}: MP4 must be non-empty`);

  // Verify single-use download cleanup returns 404 on retry.
  const secondRes = await fetch(`${base}/api/render/jobs/${jobId}/file`);
  assert.equal(secondRes.status, 404, `${name}: second download must return 404`);

  const outMp4 = join(evidenceDir, `${name}.mp4`);
  await writeFile(outMp4, mp4Bytes);

  await assertIs1080Master(outMp4, expected, { strict: true });
  const audioCodec = await probeAudioCodec(outMp4);
  assert.equal(Boolean(audioCodec), expected.audio, `${name}: audio stream presence mismatch`);

  const probe = await probeMp4Summary(outMp4);
  const brightPixels = await checkVisibleLyricInk(outMp4, sampleFrame, inkThreshold);
  assert.ok(brightPixels > 40, `${name}: exported video frame must show visible lyric ink (got ${brightPixels})`);

  return {
    name,
    jobId,
    mp4Bytes: mp4Bytes.length,
    brightPixels,
    probe,
  };
}

const server = await startStudioServer({ port: 0 });
try {
  const { address, port } = server.address();
  const base = `http://${address}:${port}`;
  const { wavBytes, clipBytes } = await generateSyntheticAssets();

  const results = [];

  // 1. Portrait 720x1280 -> 1920x1080 BT.709 master, WITH audio, cross-template native V2
  const indieBase = cloneTemplateStyle('indie-rnb');
  indieBase.effects.continuous = { id: 'hold-drift', amountEm: -0.18 };
  const portraitAudioProj = {
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 45,
    style: indieBase,
    cues: [
      makeCue('Một đêm mưa rơi', 0, 0.15),
      makeCue('Ánh đèn khuya trôi', 0.7, 0.15, {
        styleOverride: {
          typography: { font: 'times', fontStyle: 'italic', size: 0.65 },
          appearance: { color: '#DFC44F', accent: '#ffffff' },
          layout: { position: 'bottom' },
          effects: { wordAnim: { id: 'karaoke-wipe' } },
        },
      }),
    ],
  };
  results.push(
    await exportThroughRealServer(base, {
      name: 'export-01-portrait-native-audio',
      project: portraitAudioProj,
      audioBytes: wavBytes,
      expected: { fps: 30, frames: 45, duration: 1.5, audio: true },
      sampleFrame: 28,
    }),
  );

  // 2. Landscape 1280x720 -> 1920x1080 BT.709 master, SILENT, renderRange + perspective + attached cue
  const auroraStyle = cloneTemplateStyle('aurora');
  const corners = [
    { x: 0.1, y: 0.37 },
    { x: 0.88, y: 0.4 },
    { x: 0.86, y: 0.61 },
    { x: 0.08, y: 0.63 },
  ];
  const landscapeClippedProj = {
    version: 2,
    width: 1280,
    height: 720,
    durationInFrames: 45,
    renderRange: { startFrame: 15, endFrame: 45 },
    videoTrack: [
      { id: 'v1', mediaId: 'clipm1', name: 'synthetic-clip.mp4', sourceFrames: 45, inFrame: 0, outFrame: 45, muted: true },
    ],
    style: auroraStyle,
    cues: [
      makeCue('Perspective verse line', 0, 0.12, { perspective: { corners, aspect: 'wide' } }),
      makeCue('Attached subtitle line', 0.5, 0.15, {
        attachment: { end: 1.5, segments: [{ clipId: 'v1', offsetFrames: 0 }] },
      }),
    ],
  };
  results.push(
    await exportThroughRealServer(base, {
      name: 'export-02-landscape-silent-renderrange-attached',
      project: landscapeClippedProj,
      clips: { clipm1: clipBytes },
      expected: { fps: 30, frames: 30, duration: 1.0, audio: false },
      sampleFrame: 15,
    }),
  );

  // 3. Portrait 720x1280 -> 1920x1080 BT.709 master, SILENT, V2 web-match strategy
  const webMatchProj = {
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 30,
    style: cloneTemplateStyle('web-match'),
    cues: [makeCue('Web Match Strategy Export', 0, 0.18)],
  };
  results.push(
    await exportThroughRealServer(base, {
      name: 'export-03-portrait-webmatch-silent',
      project: webMatchProj,
      expected: { fps: 30, frames: 30, duration: 1.0, audio: false },
      sampleFrame: 20,
      inkThreshold: (r, g, b) => r > 170 && g > 170 && b > 170,
    }),
  );

  await writeFile(join(evidenceDir, 'export-report.json'), JSON.stringify({ results }, null, 2) + '\n');
  console.log(`\nReal V2 MP4 exports verified: ${results.length}/${results.length}`);
  for (const r of results) {
    const v = r.probe.streams.find((s) => s.codec_type === 'video');
    const a = r.probe.streams.find((s) => s.codec_type === 'audio');
    console.log(
      `  ${r.name}: ${v.width}x${v.height} ${v.codec_name} ${v.pix_fmt} cs=${v.color_space}/${v.color_primaries}/${v.color_transfer} frames=${v.nb_read_frames} audio=${a ? a.codec_name : 'none'} inkPx=${r.brightPixels} bytes=${r.mp4Bytes}`,
    );
  }
} finally {
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
  await rm(tmpRoot, { recursive: true, force: true });
}
