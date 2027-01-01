import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createWriteStream} from 'node:fs';
import {mkdtemp, readdir, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {BlockList, Server as NetServer} from 'node:net';
import {networkInterfaces, tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {assertMasterAvcConfig} from './master-avc.mjs';
import {FPS, MAX_SECONDS, clipCues, validateProject} from './project.mjs';
import {validateProjectV2} from './project-v2.mjs';
import {clipSpans, videoTrackFrames} from './video-track.mjs';
const host = '127.0.0.1';
const serverFile = fileURLToPath(import.meta.url);
const renderEntry = fileURLToPath(new URL('./render-entry.tsx', import.meta.url));
const studioRoot = dirname(serverFile);
const dist = join(studioRoot, 'dist');
const hmrPath = '/__studio_hmr';
const maxAudioBytes = 25 * 1024 * 1024;
const maxVideoBytes = 100 * 1024 * 1024;
// Normalized sources coexist until rendering ends. Cap their combined size
// independently of the upload limit and whether the workspace is RAM-backed.
const maxTrackStorageBytes = 512 * 1024 * 1024;
const maxBodyBytes = maxAudioBytes + maxVideoBytes + 1024 * 1024;
const parseBody = express.raw({type: () => true, limit: maxBodyBytes, inflate: false});
// The render worker reports progress on its stdout. Remotion logs to stdout
// too, so every progress line carries this marker.
const progressPrefix = '#remain-progress#';
// One bar for the whole job: each stage owns a slice, so the bar never walks
// backwards when a stage restarts its own 0-100 scale. prepare owns 3-15% (fed
// by FFmpeg -progress), render/encoding/muxing own 25-85%, and the 1080p master
// pipeline owns 85-100% — reserving 100% for a validated, published file.
const phaseFloor = {upload: 0, prepare: 3, bundle: 15, render: 25, encoding: 25, muxing: 25, upscale: 85, validate: 95, publish: 99, done: 100};
const phaseSpan = {prepare: 12, bundle: 10, render: 60, encoding: 60, muxing: 60, upscale: 10, validate: 4, publish: 1};
// A finished MP4 waits in the job directory until it is downloaded, or this long
// passes. The host keeps /tmp on tmpfs, so an abandoned video must not linger.
const jobOutputTtlMs = 30 * 60_000;
// A finished, failed or cancelled job stays readable for a short while, because
// a client that was reloading needs to learn how its render ended.
const jobRecordGraceMs = 60_000;
// A download that is open but makes no progress for this long is treated as
// stalled and the MP4 is released, instead of waiting for the full TTL. A slow
// but progressing client keeps resetting the timer while reading.
const downloadInactivityTimeoutMs = 10 * 1000;
// A POST holds the single render slot from the moment it arrives, while it is
// still reading the body. This placeholder is what a second tab sees.
const acceptingUpload = 'accepting-upload';
// Probes and the final master check must stop when the job is cancelled, and
// must not wait forever when ffprobe stalls.
const probeTimeoutMs = 15_000;
// The upscale is a full 1080p re-encode, so a fixed four-minute deadline
// rejects healthy long exports (a two-hour project is 216,000 frames and would
// need 900 fps to fit). The deadline scales with the frame count under the same
// 12-hour cap as the render. A subprocess that never emits its first meaningful
// progress is cut at the startup boundary, and one that goes silent after
// reporting progress is cut by the stall detector.
export const upscaleTimeMs = (frames) => Math.min(12 * 60 * 60_000, 4 * 60_000 + 10_000 * frames / FPS);
export const validateTimeMs = (frames) => Math.min(12 * 60 * 60_000, 1 * 60_000 + 30_000 * frames / FPS);
// A subprocess that has reported progress and then goes silent for this long
// is stalled, not slow. FFmpeg reports at most every second, so this is an
// order of magnitude past the normal cadence.
const upscaleStallMs = 60 * 1000;
// Task 05: one cumulative ceiling across every export phase (preparation,
// rendering, upscaling and validation). Accounting starts at job acceptance
// and phase transitions never reset it; the deadline is measured with a
// monotonic clock. Publication is the single exception: once the publication
// claim has been taken the watchdog stands down, so a committed master is
// never converted into a failure.
export const wholeJobBudgetMs = 12 * 60 * 60_000;
// Startup budgets: the maximum time an applicable subprocess may run before
// emitting its first meaningful progress. Only subprocesses with a
// machine-readable progress signal are supervised; ffprobe and track-clip
// preparation keep their bounded hard deadline alone. The values are generous
// on purpose — the Linux staging gate calibrates them against real exports.
export const mediaStartupTimeoutMs = 10 * 1000;
export const upscaleStartupTimeoutMs = 30 * 1000;
export const renderStartupTimeoutMs = 90 * 1000;
const mediaStallMs = 60 * 1000;
const frameCountSlack = 1;
const durationSlackSeconds = 2 / FPS;
const aacPaddingSeconds = 0.08;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class JobBudgetTimeout extends RequestError {
  constructor() {
    super(504, 'The export exceeded the whole-job time budget.');
  }
}

function validateRenderProject(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new RequestError(400, 'The project is invalid.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RequestError(400, 'The project is invalid.');
  }
  if (parsed.version === 2) {
    try {
      return validateProjectV2(parsed);
    } catch (error) {
      throw new RequestError(400, error?.message || 'The project is invalid.');
    }
  }
  if (parsed.version === undefined || parsed.version === 1) {
    try {
      return validateProject(parsed);
    } catch {
      throw new RequestError(400, 'The project is invalid.');
    }
  }
  throw new RequestError(400, `Unsupported project version: ${String(parsed.version)}.`);
}

async function parseUpload(req, res) {
  if (!req.is('multipart/form-data')) {
    throw new RequestError(415, 'Send the project as multipart form data.');
  }
  if (Number(req.headers['content-length']) > maxBodyBytes) {
    throw new RequestError(413, 'Upload is too large.');
  }
  try {
    await new Promise((resolve, reject) => {
      parseBody(req, res, (error) => error ? reject(error) : resolve());
    });
  } catch (error) {
    if (error.status === 413) throw new RequestError(413, 'Upload is too large.');
    throw new RequestError(400, 'Could not read the multipart upload.');
  }
  let form;
  try {
    const request = new Request('http://127.0.0.1/api/render', {
      method: 'POST',
      headers: {'content-type': req.headers['content-type']},
      body: req.body,
    });
    form = await request.formData();
  } catch {
    throw new RequestError(400, 'Malformed multipart upload.');
  } finally {
    req.body = undefined;
  }
  const fields = new Set();
  for (const key of form.keys()) {
    if (fields.has(key) || (!['project', 'audio', 'video', 'gpu'].includes(key) && !key.startsWith('clip-'))) {
      throw new RequestError(400, 'Send one project and at most one audio file and one video file.');
    }
    fields.add(key);
  }
  const rawProject = form.get('project');
  if (typeof rawProject !== 'string') throw new RequestError(400, 'A JSON project is required.');
  let project = validateRenderProject(rawProject);
  const audio = form.get('audio');
  if (audio !== null && !(audio instanceof File)) {
    throw new RequestError(400, 'Audio must be uploaded as a file.');
  }
  if (audio?.size > maxAudioBytes) throw new RequestError(413, 'Audio is limited to 25 MiB.');
  if (audio?.size === 0) throw new RequestError(422, 'The audio file is empty.');
  const video = form.get('video');
  if (video !== null && !(video instanceof File)) {
    throw new RequestError(400, 'Video must be uploaded as a file.');
  }
  if (video?.size > maxVideoBytes) throw new RequestError(413, 'Video is limited to 100 MiB.');
  if (video?.size === 0) throw new RequestError(422, 'The video file is empty.');
  const clipEnds = new Map();
  if (project.videoTrack !== undefined) {
    if (video) throw new RequestError(400, 'Use clip files instead of a legacy video for a video track.');
    const trackFrames = videoTrackFrames(project.videoTrack);
    if (trackFrames > 0) {
      if (project.renderRange?.endFrame > trackFrames) {
        throw new RequestError(400, 'The render range ends after the last video clip.');
      }
      if (project.durationInFrames !== trackFrames) {
        // A saved envelope may extend past the track to retain editable cues.
        // For the composition, use the same visible timeline as preview.
        const duration = trackFrames / FPS;
        const isWebMatch = project.version === 2
          ? project.style.strategy === 'web-match'
          : project.effect?.preset === 'web-match';
        project = {...project, durationInFrames: trackFrames, cues: isWebMatch ? clipCues(project.cues, duration) : project.cues,
          sections: project.sections?.filter(section => section.start < duration)};
      }
    }
    for (const {mediaId, outFrame} of project.videoTrack) {
      // A tiny trim must not bypass the legacy limit on decoded source length.
      if (outFrame > MAX_SECONDS * FPS) throw new RequestError(400, 'A video clip exceeds the source preparation limit.');
      clipEnds.set(mediaId, Math.max(clipEnds.get(mediaId) ?? 0, outFrame));
    }
  }
  const sourcePrepFrames = [...clipEnds.values()].reduce((total, endFrame) => total + endFrame, 0);
  if (sourcePrepFrames > MAX_SECONDS * FPS) {
    throw new RequestError(400, 'Video clips exceed the total source preparation limit (2 hours).');
  }
  for (const key of fields) {
    if (key.startsWith('clip-') && !clipEnds.has(key.slice(5))) throw new RequestError(400, 'Unexpected video clip file.');
  }
  const clipAssets = new Map();
  let clipBytes = 0;
  for (const [mediaId, endFrame] of clipEnds) {
    const file = form.get(`clip-${mediaId}`);
    if (!(file instanceof File)) throw new RequestError(400, `Missing video clip file for ${mediaId}.`);
    if (!file.size) throw new RequestError(422, 'A video clip file is empty.');
    clipBytes += file.size;
    if (clipBytes > maxVideoBytes) throw new RequestError(413, 'Video clips are limited to 100 MiB in total.');
    clipAssets.set(mediaId, {file, endFrame});
  }
  // Optional: draw the frames with the machine's iGPU. It is a flag, never a path
  // or an executable, so it cannot turn into an argument the server trusts.
  const gpuRaw = form.get('gpu');
  const gpu = gpuRaw === null ? false : ['1', 'true', 'yes'].includes(String(gpuRaw).toLowerCase());
  return {project, audio, video, clipAssets, sourcePrepFrames, gpu};
}

function sendFile(res, filename) {
  return new Promise((resolve, reject) => {
    const onClose = () => resolve();
    res.once('close', onClose);
    res.sendFile(basename(filename), {root: dirname(filename), cacheControl: false}, (error) => {
      res.off('close', onClose);
      if (error && !res.destroyed) reject(error);
      else resolve();
    });
  });
}

export function mediaProgress(seconds, onProgress) {
  let lastPercent = -1;
  return (line) => {
    line = line.trimEnd();
    // FFmpeg emits both out_time fields in microseconds, including out_time_ms.
    const clock = /^out_time_(?:us|ms)=(\d+)$/.exec(line);
    const timestamp = /^timestamp=(\d+(?:\.\d+)?)$/.exec(line);
    const elapsed = clock ? Number(clock[1]) / 1e6 : Number(timestamp?.[1]);
    if (!Number.isFinite(elapsed)) return;
    const ratio = seconds > 0 ? Math.min(1, elapsed / seconds) : 0;
    const percent = Math.round(ratio * 100);
    if (percent > lastPercent) {
      lastPercent = percent;
      onProgress(ratio);
    }
  };
}

// Task 05: a watchdog signal for FFmpeg -progress clock lines. The timestamp
// only refreshes when the clock actually advances, so repeated identical
// out_time values (a stuck encoder) cannot extend the stall window.
export function mediaProgressSignal() {
  let lastClock = -1;
  let lastProgressAt = -1;
  return {
    line(line) {
      const match = /^out_time_(?:us|ms)=(\d+)$/.exec(line.trimEnd());
      if (!match) return;
      const clock = Number(match[1]);
      if (clock > lastClock) {
        lastClock = clock;
        lastProgressAt = Date.now();
      }
    },
    at: () => lastProgressAt,
  };
}

async function normalizeAudio(audio, project, workspace, signal, onProgress) {
  if (audio.size === 0) throw new RequestError(422, 'The audio file is empty.');
  const source = join(workspace, 'audio-upload');
  const target = join(workspace, 'audio.wav');
  const seconds = mediaEndSeconds(project);
  await pipeline(audio.stream(), createWriteStream(source), {signal});
  try {
    // Ignore uploaded filenames and MIME types. Only decode local media formats,
    // then serve a known WAV instead of giving Chromium the uploaded bytes.
    // ffmpeg's -progress writes the output clock to stdout; map it onto the
    // prepare slice so the bar advances while the audio is being re-encoded,
    // and feed the same clock to the startup/stall watchdog.
    const progressSignal = onProgress ? mediaProgressSignal() : null;
    const clockMapper = progressSignal ? mediaProgress(seconds, onProgress) : null;
    await runProcess('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror',
      '-abort_on', 'empty_output', '-protocol_whitelist', 'file',
      '-format_whitelist', 'wav,mp3,mov,ogg,flac,aac,matroska,aiff',
      '-threads', '1', '-i', source, '-map', '0:a:0', '-map_metadata', '-1',
      '-t', String(seconds), '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le',
      '-progress', 'pipe:1', target,
    ], {workspace, signal, timeoutMs: Math.min(30 * 60_000, 30_000 + 250 * seconds),
      ...(progressSignal ? {
        startupTimeoutMs: mediaStartupTimeoutMs,
        stallMs: mediaStallMs,
        lastProgressAt: progressSignal.at,
        onStdoutLine: (line) => { progressSignal.line(line); clockMapper(line); },
      } : {})});
  } catch (error) {
    if (signal.aborted || error.code === 'ENOENT') throw error;
    if (error.code === 'JOB_TIMEOUT') throw new RequestError(504, 'Audio preparation timed out.');
    throw new RequestError(422, 'The audio file could not be decoded. Try WAV, MP3, M4A, Ogg, FLAC, AAC or WebM.');
  } finally {
    await rm(source, {force: true});
  }
  return target;
}

function expireJobBudget(job) {
  if (job.publishing || job.finalizing || job.controller.signal.aborted) return;
  job.finalizing = true;
  job.controller.abort(new JobBudgetTimeout());
}

// Publication and cancellation both enforce the deadline before accepting
// work, even if the event loop has yet to service the watchdog timer.
function claimPublication(job) {
  if (!job) return false;
  if (performance.now() >= job.budgetDeadlineMs) expireJobBudget(job);
  if (job.publishing || job.finalizing || job.status !== 'running' || job.controller.signal.aborted) return false;
  job.publishing = true;
  return true;
}

function parseRate(value) {
  if (typeof value !== 'string' || value === '' || value === 'N/A' || value === '0/0') return null;
  if (!value.includes('/')) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }
  const [num, den] = value.split('/').map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return num / den;
}

function probeOptions(file, options = {}) {
  return {
    workspace: dirname(file),
    signal: options.signal ?? new AbortController().signal,
    timeoutMs: options.timeoutMs ?? probeTimeoutMs,
    captureStdout: true,
    maxStdoutBytes: options.maxStdoutBytes,
  };
}

async function readProbe(file, args, options) {
  let stdout;
  try {
    stdout = await runProcess('ffprobe', ['-v', 'error', ...args, file], probeOptions(file, options));
  } catch (error) {
    if (options.signal?.aborted || error.code === 'JOB_TIMEOUT' || error.code === 'ENOENT') throw error;
    throw new RequestError(422, 'The rendered video could not be read.');
  }
  try {
    return JSON.parse(stdout);
  } catch {
    throw new RequestError(422, 'The rendered video could not be read.');
  }
}

// Best-effort probe of the first audio stream's codec. Returns the codec name,
// or an empty string when the source has no audio. The probe is a cancellable
// subprocess with a deadline; it never uses a bare execFile.
export async function probeAudioCodec(file, options = {}) {
  const stdout = await runProcess('ffprobe', [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name',
    '-of', 'default=noprint_wrappers=1:nokey=1', file,
  ], probeOptions(file, options));
  return stdout.trim();
}

// Whether the requested composition requires audio, derived from the validated
// export inputs and the effective selected range — never from the renderer's
// output. Mirrors the renderer's actual semantics (Scene.tsx, components/
// VideoTrack.tsx): a soundtrack is always played and trimmed to the selected
// range; the legacy video plays unmuted only without a soundtrack, while its
// sequence overlaps the range, and if its normalized file has audio. A track
// clip contributes audio only when unmuted, its source was uploaded, and its end-exclusive span
// meaningfully overlaps the selected range. An existing stream of silence is
// still an audio stream — presence is decided by codec, never by loudness.
// Probe failures propagate so the caller can fail loudly instead of guessing.
export async function expectedExportAudio(project, sources = {}, options = {}) {
  if (sources.audioPath) return true;
  const {videoPath, clipPaths = []} = sources;
  const probe = {signal: options.signal, timeoutMs: options.probeTimeoutMs ?? probeTimeoutMs};
  const start = project.renderRange?.startFrame ?? 0;
  const legacyEnd = project.videoDurationInFrames ?? project.durationInFrames;
  if (videoPath && start < legacyEnd && await probeAudioCodec(videoPath, probe)) return true;
  const clips = project.videoTrack ?? [];
  if (!clips.length) return false;
  const end = project.renderRange?.endFrame ?? project.durationInFrames;
  const paths = new Map(clipPaths);
  for (const clip of clipSpans(clips)) {
    // useVideoTrack drops clips without a resolved source; muted clips render
    // silently; a span that only touches the range boundary renders no frames.
    if (clip.muted) continue;
    const path = paths.get(clip.mediaId);
    if (!path) continue;
    if (clip.endFrame <= start || clip.startFrame >= end) continue;
    if (await probeAudioCodec(path, probe)) return true;
  }
  return false;
}

// The strict master metadata contract (R4.3, Round 5B Task 06). The final
// deliverable must DECLARE its geometry and color explicitly — ffprobe's JSON
// omits a stream field entirely when the container/bitstream carries no value,
// and an omitted field is NOT evidence of square pixels or BT.709. Pure
// function: it validates one ffprobe video-stream object and throws a 422
// RequestError naming the failed requirement. The container, codec, dimension,
// pixel-format, range, rate, count, duration and audio checks stay in
// assertIs1080Master, which runs this helper when `strict` is set.
//
// Task 07 activated this contract on every production export (see the
// `strict: true` argument in upscaleClip).
//
// MP4 carries colour in a `colr/nclx` box, and ffprobe reports that box when it is
// present. It falls back to the H.264 VUI when the box is absent. Strict
// validation also reads each SPS in the AVC configuration independently. Only the filter
// graph's output frame properties reach that box — the generic
// -color_primaries/-color_trc output options and -x264-params both write the VUI
// and neither touches `nclx`. That is why upscaleVideoFilter ends with setparams:
// it restates the frame properties the upscale produced so the container says
// what the pixels say. Do not weaken the contract to accommodate a build that
// drops the signaling; fix the filter graph and the encoder arguments instead.
export function assertStrictMasterMetadata(video) {
  const sar = video?.sample_aspect_ratio;
  if (sar == null || sar === 'N/A' || sar === '') {
    throw new RequestError(422, 'The upscaled video has no explicit sample aspect ratio; square pixels must be declared.');
  }
  const parts = String(sar).trim().replace('/', ':').split(':');
  if (parts.length !== 2 || !parts.every((part) => /^\d+$/.test(part))) {
    throw new RequestError(422, `The upscaled video has a malformed sample aspect ratio (${sar}).`);
  }
  const [num, den] = parts.map(Number);
  if (num === 0 || den === 0) {
    throw new RequestError(422, 'The upscaled video has an unspecified sample aspect ratio; square pixels must be declared.');
  }
  if (num !== den) {
    throw new RequestError(422, 'The upscaled video does not have square pixels.');
  }
  const colorFields = [
    ['color_space', 'color matrix'],
    ['color_primaries', 'color primaries'],
    ['color_transfer', 'transfer characteristic'],
  ];
  for (const [field, label] of colorFields) {
    const value = video?.[field];
    if (value == null || value === 'N/A' || value === '') {
      throw new RequestError(422, `The upscaled video is missing its ${label}; the master contract requires bt709.`);
    }
    if (value === 'unknown') {
      throw new RequestError(422, `The upscaled video has an unknown ${label}; the master contract requires bt709.`);
    }
    if (value !== 'bt709') {
      throw new RequestError(422, `The upscaled video has the wrong ${label} (${value}); the master contract requires bt709.`);
    }
  }
}

// A fresh master must match the render contract before it replaces clip.mp4.
// Missing counts and rational rates are read explicitly; dimensions alone are
// not treated as proof. With `strict: true` the full color and geometry
// metadata contract (assertStrictMasterMetadata) is enforced on top; see that
// helper's comment for the Task 07 activation point.
export async function assertIs1080Master(file, expected = {}, options = {}) {
  options.signal?.throwIfAborted();
  const strict = options.strict === true;
  const videoFields = 'codec_name,codec_type,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,sample_aspect_ratio,avg_frame_rate,r_frame_rate,nb_read_frames,duration';
  const avcFields = strict ? ',codec_tag_string,extradata_size,extradata' : '';
  const parsed = await readProbe(file, [
    ...(strict ? ['-show_data'] : []),
    '-count_frames', '-show_entries',
    `stream=${videoFields}${avcFields}:format=format_name,duration`,
    '-of', 'json',
  ], {signal: options.signal, timeoutMs: options.timeoutMs ?? validateTimeMs(expected.frames ?? 0),
    // Including extradata in the existing probe adds no second process or scan.
    maxStdoutBytes: strict ? 64 * 1024 : undefined});
  options.signal?.throwIfAborted();
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  if (!video || video.codec_name !== 'h264' || !Number.isFinite(Number(video.width)) || !Number.isFinite(Number(video.height))) {
    throw new RequestError(422, 'The upscaled video has no decodable H.264 stream.');
  }
  if (Number(video.width) !== 1920 || Number(video.height) !== 1080) {
    throw new RequestError(422, 'The upscaled video is not 1920x1080.');
  }
  if (video.pix_fmt !== 'yuv420p' || video.color_range !== 'tv') {
    throw new RequestError(422, 'The upscaled video is not limited-range yuv420p.');
  }
  if (strict) {
    // Strict mode replaces the lenient SAR check below: it rejects missing,
    // unspecified and malformed SAR as well as non-square ratios, and adds the
    // bt709 matrix/primaries/transfer requirements.
    assertStrictMasterMetadata(video);
    try {
      assertMasterAvcConfig(video);
    } catch (error) {
      throw new RequestError(422, error.message);
    }
  } else {
    const sar = video.sample_aspect_ratio;
    if (sar != null && sar !== 'N/A' && sar !== '1:1' && sar !== '1/1') {
      throw new RequestError(422, 'The upscaled video does not have square pixels.');
    }
  }
  if (!String(parsed.format?.format_name ?? '').split(',').includes('mp4')) {
    throw new RequestError(422, 'The upscaled video is not an MP4.');
  }
  const fps = parseRate(video.avg_frame_rate) ?? parseRate(video.r_frame_rate);
  if (expected.fps != null && (fps == null || Math.abs(fps - expected.fps) > 0.02)) {
    throw new RequestError(422, 'The upscaled video has the wrong frame rate.');
  }
  if (expected.frames != null) {
    const frames = Number(video.nb_read_frames);
    if (!Number.isInteger(frames) || Math.abs(frames - expected.frames) > frameCountSlack) {
      throw new RequestError(422, 'The upscaled video has the wrong frame count.');
    }
  }
  const videoDuration = Number(video.duration ?? parsed.format?.duration);
  if (expected.duration != null && (!Number.isFinite(videoDuration) || Math.abs(videoDuration - expected.duration) > durationSlackSeconds)) {
    throw new RequestError(422, 'The upscaled video has the wrong duration.');
  }
  if (expected.audio === true) {
    if (!audio || audio.codec_name !== 'aac') throw new RequestError(422, 'The upscaled video is missing AAC audio.');
    const audioDuration = Number(audio.duration);
    if (Number.isFinite(audioDuration) && Number.isFinite(videoDuration)) {
      if (audioDuration + durationSlackSeconds < videoDuration) throw new RequestError(422, 'The upscaled audio is shorter than the video.');
      if (audioDuration > videoDuration + aacPaddingSeconds) throw new RequestError(422, 'The upscaled audio is out of sync.');
    }
  } else if (expected.audio === false && audio) {
    throw new RequestError(422, 'The upscaled video has unexpected audio.');
  }
}

//
// Colour contract (Round 5B Task 07). A native Remotion render is limited-range
// yuv420p with sRGB transfer, BT.709 primaries, and the matrix left unspecified;
// the container carries no `colr` box at all, so ffprobe reads those values from
// the bitstream VUI. Three properties therefore have to change before the file
// can honestly be labelled BT.709: the transfer curve, the matrix, and the
// declaration itself. upscaleVideoFilter does all three.
//
// The transfer conversion is a pixel change, not a relabelling. The composition is
// authored and rasterised in sRGB; sRGB and Rec.709 share identical primaries but
// different curves, so a file that holds sRGB values while claiming Rec.709
// renders roughly 23% too bright at midtones. The Rec.709 OETF moves sRGB mid
// grey from 128 to 115 and dark grey from 64 to 48 — that is the intended shift,
// and it is why the master's pixels, the filter graph's frame properties, the x264
// VUI and the MP4 `nclx` box can all say bt709 at once.
//
// The matrix conversion must stay anchored by `scale`'s explicit
// `out_color_matrix=bt709`. Measured on a controlled patch sheet: with that hint
// present the chain lands within 1.34 code values of an independent sRGB-EOTF →
// Rec.709-OETF → BT.709-matrix → limited-range reference; with it removed the
// automatic RGB→YUV step falls back to BT.601 and red measures 81 instead of 62 —
// a 27.63-level error that the trailing setparams would still label bt709. That
// is precisely the metadata-only outcome this contract exists to prevent, so the
// anchor is load-bearing and `studio/test/color-master.test.mjs` pins the pixels
// rather than the arguments.
//
// The generic `-color_range tv -colorspace bt709` output options and the
// `-x264-params` VUI arguments are redundant while the filter graph is correct,
// and dropping any of them changes neither pixels nor `nclx`. They stay as
// defence in depth: the VUI is what a player reads when the box is missing, and a
// build whose scale filter ignores `out_color_matrix` would fall back to the
// output stream's tags. Nothing here depends on an optional library — `scale`,
// `format`, `lutrgb`, `pad`, `setsar` and `setparams` are all core filters, so
// this works on any FFmpeg with libavfilter, which the command already requires.
//
// sRGB transfer -> Rec.709 transfer as one lutrgb expression, evaluated per code
// value into a 256-entry table.
//
// Two knees, both from the defining standards, and both easy to get wrong:
//   - sRGB's EOTF is defined on NORMALIZED input, so the code value is divided by
//     255 before the 0.04045 test. Writing `val/12.92` instead of `val/255/12.92`
//     multiplies the linear segment by 19.74 and breaks the curve exactly at the
//     knee (code value 10) while leaving every brighter value correct.
//   - Rec.709's OETF switches from its 4.5L segment to the power segment at
//     L = 0.018 (BT.709 section 3). Using any other breakpoint leaves a step of up
//     to 2.5 code values around authored sRGB 24-36.
//
// The expression contains commas and semicolons, both of which are filter-graph
// separators, so it is always passed inside single quotes — see SRGB_TO_REC709_RGB.
const SRGB_TO_REC709 = 'st(0, if(lte(val/255, 0.04045), val/255/12.92, ' +
  'pow((val/255+0.055)/1.055, 2.4))); ' +
  'st(0, if(lt(ld(0), 0.018), 4.5*ld(0), ' +
  '1.099*pow(ld(0), 0.45)-0.099)); ' +
  '255*ld(0)';
const SRGB_TO_REC709_RGB = ['r', 'g', 'b']
  .map((channel) => `${channel}='${SRGB_TO_REC709}'`)
  .join(':');

// The upscale filtergraph as one comma-joined string. Exported so the regression
// tests drive the same chain production drives instead of a copy that can drift:
// a fixture that spells the chain differently silently stops exercising it.
//
// Order matters in three places:
//   - `scale` runs the Lanczos resize AND the matrix/range conversion, in one
//     explicit step, and sets the frame's colour properties for everything after.
//     Its `out_color_matrix=bt709` is what stops the later automatic RGB→YUV
//     conversion from defaulting to BT.601.
//   - The transfer conversion happens AFTER the resize. Converting first and then
//     resizing makes Lanczos ring on the converted RGB and measured 0.85 levels
//     worse on the saturated and cinematic-preset patches.
//   - `pad` runs after `format=yuv420p`, so the letterbox bars are filled with
//     limited-range black (Y=16), not full-range black, which would clip against
//     the master's own range.
// `setparams` converts nothing; it restates the properties so the MP4 `nclx` box
// agrees with the pixels and with the VUI.
export function upscaleVideoFilter({fullRange = false} = {}) {
  return [
    `scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos:in_range=${fullRange ? 'pc' : 'tv'}:out_range=tv:out_color_matrix=bt709`,
    'format=gbrp',
    `lutrgb=${SRGB_TO_REC709_RGB}`,
    'format=yuv420p',
    'pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black',
    'setsar=1',
    'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  ].join(',');
}

// The render happens at the project's native resolution so fonts and type stay
// sharp at the target size. The deliverable is a 1920x1080 master: scale up with
// Lanczos, keep the aspect ratio and pad to black when the project is not 16:9,
// then re-encode at a high-quality CRF so the extra resolution is not degraded.
// Full-range sources are converted into limited-range yuv420p; limited-range
// sources are not shifted again. AAC is copied when the render already has it.
// The temporary master is validated, then renamed over clip.mp4. The previous
// file is not unlinked first, so a failed rename keeps it.
async function upscaleClip(input, workspace, signal, job, hooks = {}) {
  const output = join(workspace, `master-${randomUUID()}.mp4`);
  const stage = hooks.onStage ?? (async () => {});
  const run = hooks.runProcess ?? runProcess;
  const report = hooks.report ?? (() => {});
  const totalFrames = job?.expectedFrames ?? null;
  const context = {input, output, signal, job};
  try {
    await stage('probe-audio', context);
    signal.throwIfAborted();
    const audioCodec = await probeAudioCodec(input, {signal, timeoutMs: hooks.probeTimeoutMs ?? probeTimeoutMs});
    // The composition — not this output — decides whether audio is required.
    // A native render that drops required audio must fail before anything is
    // encoded or published; it can never redefine a required-audio export as
    // an intentionally silent one.
    if (job?.expectedAudio === true && !audioCodec) {
      throw new RequestError(422, 'The rendered video is missing the expected audio.');
    }
    const audioArgs = audioCodec === 'aac'
      ? ['-c:a', 'copy']
      : audioCodec
        ? ['-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-ar', '48000']
        : [];
    await stage('probe-video', context);
    signal.throwIfAborted();
    const source = await readProbe(input, [
      '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt,color_range', '-of', 'json',
    ], {signal, timeoutMs: hooks.probeTimeoutMs ?? probeTimeoutMs});
    const sourceVideo = source.streams?.find((stream) => stream.pix_fmt || stream.color_range) ?? {};
    const fullRange = ['yuvj420p', 'yuvj422p', 'yuvj444p'].includes(sourceVideo.pix_fmt) || sourceVideo.color_range === 'pc';
    // FFmpeg's machine-readable progress (-progress pipe:1) reports one
    // `frame=N` line roughly every second, so the bar tracks the encode and the
    // ETA comes from the observed throughput instead of staying at zero.
    let lastFrame = -1;
    let lastFrameAt = -1;
    report({phase: 'upscale', progress: 0, renderedFrames: 0, totalFrames, etaMs: null});
    await stage('upscale', context);
    signal.throwIfAborted();
    const onStdoutLine = (line) => {
      const match = /^frame=\s*(\d+)$/.exec(line.trim());
      if (!match || totalFrames == null) return;
      const frame = Number(match[1]);
      if (frame <= lastFrame) return;
      const frameAt = Date.now();
      // Throughput from the delta between two progress lines: the frame counter
      // already includes frames encoded before the first line was printed.
      const fps = lastFrameAt >= 0 && frameAt > lastFrameAt
        ? (frame - lastFrame) / (frameAt - lastFrameAt) * 1000 : 0;
      lastFrame = frame;
      lastFrameAt = frameAt;
      const shownFrame = Math.min(frame, totalFrames);
      const remaining = Math.max(0, totalFrames - frame);
      report({
        phase: 'upscale',
        progress: shownFrame / totalFrames,
        renderedFrames: shownFrame,
        totalFrames,
        etaMs: remaining > 0 && fps > 0 ? Math.round((remaining / fps) * 1000) : null,
      });
    };
    await run('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror', '-abort_on', 'empty_output',
      '-protocol_whitelist', 'file',
      '-i', input, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', upscaleVideoFilter({fullRange}),
      '-c:v', 'libx264', '-tag:v', 'avc1', '-crf', '17', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      // The generic options above are silently dropped by libx264 on current
      // FFmpeg generations, which leaves the VUI with bt709 matrix but
      // unspecified primaries and transfer. -x264-params is the encoder-private
      // path that actually reaches the bitstream; it needs only libx264, which
      // this command already requires. Verified with `-bsf:v trace_headers`,
      // not just ffprobe. The generic options stay: on builds that honour them
      // both paths agree on bt709.
      // Keep SPS/PPS in avcC so the strict check covers the encoder's active
      // parameter sets without scanning samples for in-band changes.
      '-x264-params', 'colormatrix=bt709:colorprim=bt709:transfer=bt709:repeat-headers=0',
      ...audioArgs,
      '-movflags', '+faststart', output,
      '-progress', 'pipe:1',
    ], {workspace, signal, timeoutMs: hooks.upscaleTimeoutMs ?? upscaleTimeMs(totalFrames ?? 0),
      onStdoutLine, stallMs: hooks.stallMs ?? upscaleStallMs, lastProgressAt: () => lastFrameAt,
      // Without a known frame count the parser never advances, so neither the
      // startup nor the stall watchdog can distinguish slow from stuck; the
      // phase hard deadline bounds that case alone.
      ...(totalFrames != null
        ? {startupTimeoutMs: hooks.upscaleStartupTimeoutMs ?? upscaleStartupTimeoutMs}
        : {})});
    // Validation has no meaningful per-frame progress, so the bar holds at the
    // start of its slice while it runs; the phase name carries the status.
    report({phase: 'validate', progress: 0, renderedFrames: null, totalFrames: null, etaMs: null});
    await stage('validate', context);
    signal.throwIfAborted();
    // Strict master metadata contract (Round 5B Task 06/07). Activated now that
    // the upscale signals bt709 matrix, primaries and transfer into the x264 VUI
    // and declares square pixels. A master that fails here is never published:
    // the throw lands in the catch below, which removes the temporary file and
    // leaves the previous clip.mp4 untouched.
    await assertIs1080Master(output, {
      fps: FPS,
      frames: job?.expectedFrames,
      duration: job?.expectedFrames != null ? job.expectedFrames / FPS : undefined,
      // Required audio must survive the upscale; when the composition needs no
      // audio, the output's own streams stay authoritative (legacy behavior).
      audio: job?.expectedAudio === true || Boolean(audioCodec),
    }, {signal, strict: true, timeoutMs: hooks.validateTimeoutMs ?? validateTimeMs(totalFrames ?? 0)});
    await stage('before-publish', context);
    signal.throwIfAborted();
    if (job && !claimPublication(job)) {
      const reason = signal.reason ?? new Error('Render was cancelled');
      throw reason;
    }
    report({phase: 'publish', progress: 0, renderedFrames: null, totalFrames: null, etaMs: null});
    await stage('committed', context);
    // Same-directory rename replaces clip.mp4 atomically on Linux. Do this only
    // after the publication claim, and never unlink the previous file first.
    await rename(output, input);
  } catch (error) {
    await rm(output, {force: true}).catch((cleanupError) => {
      console.error('Studio master cleanup failed:', cleanupError);
    });
    if (signal.aborted || error?.name === 'AbortError' || error?.code === 'ENOENT') throw error;
    if (error?.code === 'JOB_TIMEOUT') throw new RequestError(504, 'Video upscaling timed out.');
    if (error instanceof RequestError) throw error;
    throw new RequestError(422, 'Could not upscale the rendered video.');
  }
}

// Returns a finite number of seconds; must stay synchronous. Callers use the
// value in a timeout calculation, so returning a Promise here would turn the
// timeout into NaN and kill the subprocess immediately.
export function mediaEndSeconds(project) {
  // Keep the source start at zero; Remotion renders against the original timeline.
  return (project.renderRange?.endFrame ?? project.durationInFrames) / FPS;
}

const trackStorageError = () => new RequestError(413,
  'Prepared video clips exceed the storage limit. Try shorter source clips.');
const videoPrepTimeout = () => new RequestError(504, 'Video preparation timed out.');
export const videoPrepTimeMs = (seconds) => Math.min(2 * 60 * 60_000, 120_000 + 4000 * seconds);

async function normalizeVideo(video, project, workspace, signal, {track, onProgress} = {}) {
  if (video.size === 0) throw new RequestError(422, 'The video file is empty.');
  const isTrack = track !== undefined;
  const name = isTrack ? `source-${randomUUID()}` : 'video';
  const source = join(workspace, `${name}-upload`);
  const target = join(workspace, `${name}.mp4`);
  const seconds = isTrack ? track.endFrame / FPS : mediaEndSeconds(project);
  if (track && track.budget.remaining === 0) throw trackStorageError();
  await pipeline(video.stream(), createWriteStream(source), {signal});
  try {
    const timeoutMs = Math.min(videoPrepTimeMs(seconds), track ? track.budget.deadline - performance.now() : Infinity);
    if (timeoutMs <= 0) throw videoPrepTimeout();
    // A fragmented MP4 can be streamed from FFmpeg. Charge every output byte
    // before writing it so even one oversized source cannot fill the workspace.
    const writeOutput = track ? stdout => pipeline(stdout, async function* (chunks) {
      for await (const chunk of chunks) {
        if (chunk.length > track.budget.remaining) throw trackStorageError();
        track.budget.remaining -= chunk.length;
        yield chunk;
      }
    }, createWriteStream(target, {flags: 'wx'}), {signal}) : undefined;
    // Track clips stream as fragmented MP4 with no -progress output, so only
    // the non-track preparation gets the startup/stall watchdog; track clips
    // keep their bounded hard deadline alone.
    const progressSignal = !isTrack && onProgress ? mediaProgressSignal() : null;
    const clockMapper = progressSignal ? mediaProgress(seconds, onProgress) : null;
    await runProcess('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror', '-abort_on', 'empty_output',
      '-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska',
      '-threads', '2', '-i', source, '-map', '0:v:0', '-map', '0:a:0?',
      '-map_metadata', '-1', '-map_chapters', '-1', '-t', String(seconds),
      '-filter_threads', '2', '-vf',
      "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1",
      // Keep the original presentation grid (including VFR). Remotion samples
      // it at composition time; resampling here can choose a different frame.
      ...(isTrack ? ['-fps_mode:v', 'passthrough', '-enc_time_base:v', 'demux'] : ['-fpsmax', String(FPS)]),
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-threads:v', '2',
      '-maxrate', '4M', '-bufsize', '8M', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
      ...(isTrack ? ['-movflags', '+delay_moov+frag_keyframe+default_base_moof', '-frag_duration', '1000000',
        '-f', 'mp4', 'pipe:1'] : ['-movflags', '+faststart', ...(onProgress ? ['-progress', 'pipe:1'] : []), target]),
    ], {workspace, signal, timeoutMs, writeOutput,
      ...(progressSignal ? {
        startupTimeoutMs: mediaStartupTimeoutMs,
        stallMs: mediaStallMs,
        lastProgressAt: progressSignal.at,
        onStdoutLine: (line) => { progressSignal.line(line); clockMapper(line); },
      } : {})});
  } catch (error) {
    if (signal.aborted || error.code === 'ENOENT' || error instanceof RequestError) throw error;
    if (error.code === 'JOB_TIMEOUT') throw videoPrepTimeout();
    throw new RequestError(422, 'The video file could not be decoded. Try MP4, MOV, WebM or MKV.');
  } finally {
    await rm(source, {force: true});
  }
  return target;
}

export async function startStudioServer({port = process.env.PORT ?? 4317,
  bindHost = process.env.STUDIO_BIND ?? host, lanHost = process.env.STUDIO_LAN_HOST,
  tailHost = process.env.STUDIO_TAILSCALE_HOST, render = runRenderer,
  staticRoot = dist, dev = false, outputTtlMs = Number(process.env.STUDIO_RENDER_TTL_MS ?? jobOutputTtlMs),
  trackStorageBytes = maxTrackStorageBytes, masterHooks = {}, cleanupJob = null,
  jobBudgetMs = wholeJobBudgetMs} = {}) {
  if (!Number.isSafeInteger(trackStorageBytes) || trackStorageBytes <= 0 || trackStorageBytes > maxTrackStorageBytes) {
    throw Error('trackStorageBytes must be a positive integer within the track storage limit.');
  }
  if (!Number.isFinite(outputTtlMs) || outputTtlMs < 0) throw Error('outputTtlMs must be a non-negative number.');
  if (!Number.isFinite(jobBudgetMs) || jobBudgetMs <= 0) throw Error('jobBudgetMs must be a positive number.');
  const scoped = bindHost === 'interfaces';
  if (bindHost !== host && bindHost !== '0.0.0.0' && !scoped) throw Error('STUDIO_BIND must be 127.0.0.1, 0.0.0.0, or interfaces.');
  if (scoped && dev) throw Error('Scoped interfaces require a production Studio build.');
  const interfaces = networkInterfaces();
  let lanPeers, tailPeers;
  if (bindHost === '0.0.0.0' || (scoped && lanHost)) {
    const iface = Object.values(interfaces).flat().find(n =>
      n.family === 'IPv4' && n.address === lanHost && !n.internal && n.cidr);
    if (!iface || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lanHost)) {
      throw Error('Set STUDIO_LAN_HOST to a private IPv4 address assigned to this machine.');
    }
    lanPeers = new BlockList();
    lanPeers.addSubnet(lanHost, Number(iface.cidr.split('/')[1]), 'ipv4');
  }
  if (scoped && tailHost) {
    tailPeers = new BlockList();
    tailPeers.addSubnet('100.64.0.0', 10, 'ipv4');
    if (!interfaces.tailscale0?.some(n => n.family === 'IPv4' && n.address === tailHost) || !tailPeers.check(tailHost, 'ipv4')) {
      throw Error('Set STUDIO_TAILSCALE_HOST to the IPv4 address assigned to tailscale0.');
    }
  }
  if (!/^\d+$/.test(String(port)) || Number(port) > 65535) {
    throw new Error('PORT must be an integer from 0 to 65535.');
  }
  const app = express();
  app.disable('x-powered-by');
  const allowedLocalRequest = req => {
    const authority = req.headers.host;
    const boundPort = req.socket.localPort;
    const permits = address => authority === `${address}:${boundPort}` || (boundPort === 80 && authority === address);
    const loopback = req.socket.remoteAddress === host && req.socket.localAddress === host && (permits(host) || permits('localhost'));
    const lan = lanPeers && req.socket.localAddress === lanHost && permits(lanHost) && lanPeers.check(req.socket.remoteAddress, 'ipv4');
    const tailnet = tailPeers && req.socket.localAddress === tailHost && permits(tailHost) && tailPeers.check(req.socket.remoteAddress, 'ipv4');
    return Boolean(loopback || lan || tailnet);
  };
  app.use((req, res, next) => {
    if (!allowedLocalRequest(req)) return res.status(403).json({error: 'Studio only accepts requests from its configured local network.'});
    next();
  });

  // A render is a job, not a request. Closing the tab must not kill it, and the
  // finished MP4 waits in the job directory until it is downloaded or expires.
  // Job ids are random UUIDs and are the only handle to a job; nothing a client
  // sends is ever used as a path.
  const jobs = new Map();
  let running = null;
  let media;

  const jobView = (job) => ({
    id: job.id,
    status: job.status,
    phase: job.phase,
    progress: job.progress,
    renderedFrames: job.renderedFrames,
    totalFrames: job.totalFrames,
    etaMs: job.etaMs,
    elapsedMs: (job.finishedAtMs ?? Date.now()) - job.createdAtMs,
    ...(job.error ? {error: job.error} : {}),
  });
  const sameOriginRequest = (req) => {
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    return !((origin !== undefined && origin !== `http://${req.headers.host}`)
      || (site !== undefined && site !== 'same-origin' && site !== 'none'));
  };
  const removeJobFiles = async (job) => {
    try {
      // `cleanupJob` replaces the workspace cleanup entirely; tests use it as a
      // deterministic barrier or to inject a cleanup failure.
      if (cleanupJob) await cleanupJob(job);
      else await rm(job.dir, {recursive: true, force: true});
    } catch (error) {
      console.error('Studio render cleanup failed:', error);
    }
  };
  const disposeJob = async (job) => {
    jobs.delete(job.id);
    if (job.timer) clearTimeout(job.timer);
    await removeJobFiles(job);
  };
  // The workspace is gone but the outcome stays readable, so a client that was
  // mid-reload can still report 'Đã huỷ' instead of losing the job entirely.
  const retireJob = (job) => {
    if (job.timer) clearTimeout(job.timer);
    job.timer = setTimeout(() => jobs.delete(job.id), jobRecordGraceMs);
    job.timer.unref?.();
  };

  const runJob = async (job, {project, audio, video, clipAssets, sourcePrepFrames, gpu, localPort}) => {
    const assets = new Map();
    media = assets;
    // Task 05: the cumulative whole-job ceiling. job.budgetDeadlineMs is set
    // at job acceptance (the POST that created the job) from a monotonic
    // clock; every phase shares the one deadline and transitions never reset
    // it. Once the publication claim is taken the watchdog stands down, so a
    // committed master is never converted into a failure. The abort reason is
    // a RequestError, so the failure keeps its 504 contract and settles as
    // 'failed', never as a user cancellation.
    const budgetTimer = setTimeout(() => expireJobBudget(job),
      Math.max(0, Math.ceil(job.budgetDeadlineMs - performance.now())));
    budgetTimer.unref?.();
    const report = (update) => {
      if (job.status !== 'running') return;
      const ratio = Math.min(1, Math.max(0, update.progress ?? job.progress));
      const nextProgress = ((phaseFloor[update.phase] ?? 0) + (phaseSpan[update.phase] ?? 0) * ratio) / 100;
      // A running job never closes the bar: 100% is reserved for the completion
      // transition, so a publish/validate report can't reach it before the master
      // is actually published and downloadable.
      const progress = Math.min(0.99, Math.max(job.progress, nextProgress));
      // An ETA that is not a positive finite estimate is "unknown", never zero.
      const etaMs = 'etaMs' in update
        ? (Number.isFinite(update.etaMs) && update.etaMs > 0 ? update.etaMs : null)
        : job.etaMs;
      Object.assign(job, update, {progress, etaMs});
    };
    try {
      const mediaCount = Number(Boolean(audio)) + Number(Boolean(video)) + clipAssets.size;
      let preparedCount = 0;
      const prepare = async (kind, file, normalize, track) => {
        if (!file) return null;
        const reportMedia = (ratio) => report({phase: 'prepare', progress: (preparedCount + ratio) / mediaCount});
        const path = track
          ? await normalize(file, project, job.dir, job.controller.signal, {track})
          : await normalize(file, project, job.dir, job.controller.signal, reportMedia);
        reportMedia(1);
        preparedCount++;
        const id = randomUUID();
        assets.set(id, {kind, path});
        return {url: `http://${host}:${localPort}/api/internal/${kind}/${id}`, path};
      };
      if (mediaCount) report({phase: 'prepare', progress: 0});
      const audioPrepared = await prepare('audio', audio, normalizeAudio);
      const audioSrc = audioPrepared?.url ?? null;
      const videoPrepared = await prepare('video', video, (file, proj, ws, sig, onProgress) => normalizeVideo(file, proj, ws, sig, {onProgress}));
      const videoSrc = videoPrepared?.url ?? null;
      const clipUrls = [];
      const clipPaths = [];
      const budget = {remaining: trackStorageBytes, deadline: performance.now() + videoPrepTimeMs(sourcePrepFrames / FPS)};
      for (const [id, {file, endFrame}] of clipAssets) {
        const preparedClip = await prepare('video', file, normalizeVideo, {endFrame, budget});
        clipUrls.push([id, preparedClip.url]);
        clipPaths.push([id, preparedClip.path]);
      }
      // The requested composition — not the renderer's output — decides whether
      // the export must contain audio. Derived from the validated export inputs
      // and the effective selected range before the native render exists, so a
      // faulty native output can never redefine the contract.
      try {
        job.expectedAudio = await expectedExportAudio(project, {
          audioPath: audioPrepared?.path,
          videoPath: videoPrepared?.path,
          clipPaths,
        }, {signal: job.controller.signal, probeTimeoutMs});
      } catch (error) {
        if (job.controller.signal.aborted || error?.name === 'AbortError' || error?.code === 'ENOENT') throw error;
        throw new RequestError(422, 'The uploaded media audio could not be inspected.');
      }
      const range = project.renderRange;
      job.expectedFrames = range ? range.endFrame - range.startFrame : project.durationInFrames;
      await render({inputProps: {project, audioSrc, videoSrc,
        ...(project.videoTrack === undefined ? {} : {videoSources: Object.fromEntries(clipUrls)})}, gpu,
        ...(range ? {frameRange: [range.startFrame, range.endFrame - 1]} : {}),
        outputLocation: job.outputLocation, workspace: job.dir,
        signal: job.controller.signal, report});
      // The render is at the project's native resolution; scale it up to the
      // 1920x1080 deliverable before the transient files are cleaned up.
      await upscaleClip(job.outputLocation, job.dir, job.controller.signal, job, {...masterHooks, report});
      if (!job.publishing || job.controller.signal.aborted) {
        throw job.controller.signal.reason ?? new Error('Render was cancelled before publication');
      }
      // Normalized media, the bundle and the worker job file are transient: only
      // the MP4 survives, and only until it is downloaded or the TTL expires.
      // Cleanup is best-effort: a failed `rm` must never fail an already
      // produced render or delete its output.
      try {
        for (const entry of await readdir(job.dir)) {
          if (entry !== 'clip.mp4') await rm(join(job.dir, entry), {recursive: true, force: true});
        }
      } catch (error) {
        console.error('Studio render cleanup failed:', error);
      }
      job.status = 'done';
      job.phase = 'done';
      job.progress = 1;
      job.renderedFrames = job.expectedFrames;
      job.totalFrames = job.expectedFrames;
      job.etaMs = null;
      job.finishedAtMs = Date.now();
      job.timer = setTimeout(() => void disposeJob(job), outputTtlMs);
      job.timer.unref?.();
    } catch (error) {
      clearTimeout(budgetTimer);
      // A budget expiry is a timeout, not a user cancellation: it keeps the
      // 'failed' status and its own error contract even though the signal was
      // aborted. The failure-finalization guard still closes cancellation
      // acceptance before cleanup starts.
      const reason = job.controller.signal.reason;
      const budgetExpired = reason instanceof JobBudgetTimeout;
      const failure = budgetExpired ? reason : error;
      const cancelled = job.controller.signal.aborted && !job.publishing && !budgetExpired;
      if (!cancelled && !(failure instanceof RequestError)) console.error('Studio render failed:', failure);
      // The outcome is decided now; close cancellation acceptance before
      // awaiting cleanup so a late cancel can't flip the job to `cancelled`
      // or keep the slot busy while the result is already settled.
      job.finalizing = true;
      await removeJobFiles(job);
      job.status = cancelled ? 'cancelled' : 'failed';
      job.phase = job.status;
      job.finishedAtMs = Date.now();
      if (!cancelled) {
        job.error = failure instanceof RequestError ? failure.message
          : 'Could not render the video. Check the Studio server logs.';
      }
      retireJob(job);
    } finally {
      // The watchdog belongs to this job alone: clearing it here guarantees no
      // timer outlives the job or can affect a later render on the same slot.
      clearTimeout(budgetTimer);
      media = undefined;
      if (running === job.id) running = null;
    }
  };

  app.get('/api/internal/:kind/:id', async (req, res) => {
    const {kind, id} = req.params;
    if (kind !== 'audio' && kind !== 'video') return res.sendStatus(404);
    if (req.socket.remoteAddress !== host || req.socket.localAddress !== host) return res.sendStatus(403);
    const asset = media?.get(id);
    if (!asset || kind !== asset.kind) return res.sendStatus(404);
    res.set({'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store'});
    try {
      await sendFile(res, asset.path);
    } catch (error) {
      if (res.headersSent) res.destroy();
      else res.sendStatus(error.status === 416 ? 416 : 404);
    }
  });

  app.get('/api/render/jobs/:id', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({error: 'That render job no longer exists.'});
    res.json(jobView(job));
  });

  app.get('/api/render/jobs/:id/file', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({error: 'That render job no longer exists.'});
    if (job.status !== 'done') return res.status(409).json({error: 'That render has no finished video yet.'});
    // HEAD only inspects the export: it never claims, streams, or disposes it,
    // so it cannot consume the single download nor disturb an active one.
    if (req.method === 'HEAD') {
      let size = 0;
      try { size = (await stat(job.outputLocation)).size; } catch { /* export gone */ }
      res.type('mp4').attachment('remain-studio.mp4').set('Content-Length', String(size));
      res.end();
      return;
    }
    // Range downloads are unsupported and must not consume the export: reject
    // before claiming so an ordinary full GET can still fetch the complete file.
    if (req.headers.range) {
      let size = 0;
      try { size = (await stat(job.outputLocation)).size; } catch { /* export gone */ }
      return res.status(416).set('Content-Range', `bytes */${size}`).end();
    }
    // Claim the export synchronously, before any async file work or streaming. A
    // second full GET while the claim is held is rejected, so the file stream can
    // never be started by two requests at once.
    if (job.downloadClaimed) return res.status(409).json({error: 'Another download is in progress.'});
    job.downloadClaimed = true;
    // Pause the TTL while streaming so a slow download can't be truncated by
    // expiry mid-stream: disposeJob removes the file the response is sending.
    if (job.timer) { clearTimeout(job.timer); job.timer = null; }
    let inactivityTimer;
    try {
      res.type('mp4').attachment('remain-studio.mp4');
      // A stalled connection (open but not consuming) would otherwise keep the
      // MP4 until the TTL: the file stream pauses on backpressure, so the
      // inactivity timer is the only thing that releases it. Reset the timer on
      // every chunk flushed to the client; a slow but progressing client keeps
      // it alive, while a stalled one lets it fire and tear the connection down.
      let lastActivity = Date.now();
      inactivityTimer = setInterval(() => {
        if (Date.now() - lastActivity > downloadInactivityTimeoutMs) {
          console.error('Studio video download stalled; releasing the file.');
          clearInterval(inactivityTimer);
          if (!res.destroyed) res.destroy();
        }
      }, 1_000);
      inactivityTimer.unref?.();
      const write = res.write.bind(res);
      const end = res.end.bind(res);
      res.write = (...args) => { lastActivity = Date.now(); return write(...args); };
      res.end = (...args) => { lastActivity = Date.now(); return end(...args); };
      res.on('drain', () => { lastActivity = Date.now(); });
      // Stream directly (not via the sendFile helper) so the callback distinguishes
      // a completed transfer (no error) from an interruption/failure (error, e.g.
      // ECONNABORTED). The helper resolves on res.close for both, so it cannot tell
      // an interrupted download apart from a successful one.
      await new Promise((resolve, reject) => {
        res.sendFile(basename(job.outputLocation), {root: dirname(job.outputLocation), acceptRanges: false, cacheControl: false}, (error) => {
          if (error) reject(error);
          else resolve();
        });
      });
      clearInterval(inactivityTimer);
      // The full response finished server-side: that is the success boundary. The
      // export is consumed exactly once (disposeJob removes the job and its file).
      await disposeJob(job);
    } catch (error) {
      clearInterval(inactivityTimer);
      console.error('Studio video download failed:', error);
      // The MP4 is still on disk: keep the job alive on the TTL and let the
      // client retry. Release the claim once the stream has stopped so the export
      // can be downloaded again.
      job.downloadClaimed = false;
      job.timer = setTimeout(() => void disposeJob(job), outputTtlMs);
      job.timer.unref?.();
      if (res.headersSent) res.destroy();
      else res.sendStatus(404);
    }
  });

  app.post('/api/render/jobs/:id/cancel', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!sameOriginRequest(req)) return res.status(403).json({error: 'Open Studio locally to cancel a render.'});
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({error: 'That render job no longer exists.'});
    if (performance.now() >= job.budgetDeadlineMs) expireJobBudget(job);
    if (job.publishing || job.status !== 'running' || job.finalizing) return res.status(409).json({error: 'That render already finished.'});
    job.controller.abort();
    res.json({id: job.id, status: 'cancelling'});
  });

  app.post('/api/render', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!sameOriginRequest(req)) return res.status(403).json({error: 'Open Studio locally to render a video.'});
    // The slot is claimed synchronously, before the first await. Reading a
    // 100 MiB upload takes time, and two tabs that both passed a later check
    // would render at once and overwrite each other's media on a machine that
    // only has room for one render.
    if (running) return res.status(409).json({error: 'A render is already in progress.'});
    running = acceptingUpload;
    const releaseClaim = () => { if (running === acceptingUpload) running = null; };
    // A client that hangs up mid-upload must not leave the slot held forever.
    req.once('close', () => { if (!req.complete) releaseClaim(); });
    let upload;
    try {
      upload = await parseUpload(req, res);
    } catch (error) {
      releaseClaim();
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      if (error instanceof RequestError) return res.status(error.status).json({error: error.message});
      console.error('Studio upload failed:', error);
      res.status(500).json({error: 'Could not read the upload. Check the Studio server logs.'});
      return;
    }
    let dir;
    try {
      dir = await mkdtemp(join(tmpdir(), 'remain-render-'));
    } catch (error) {
      releaseClaim();
      console.error('Studio render workspace failed:', error);
      return res.status(500).json({error: 'Could not create a render workspace.'});
    }
    const job = {id: randomUUID(), status: 'running', phase: 'upload', progress: 0,
      renderedFrames: 0, totalFrames: null, etaMs: null, createdAtMs: Date.now(),
      // Monotonic whole-job deadline anchored at job acceptance; internal,
      // never surfaced by jobView.
      budgetDeadlineMs: performance.now() + jobBudgetMs,
      finishedAtMs: null, error: null, dir, outputLocation: join(dir, 'clip.mp4'),
      controller: new AbortController(), timer: null, finalizing: false, downloadClaimed: false};
    jobs.set(job.id, job);
    // The placeholder becomes the real job before any other request can race for it.
    running = job.id;
    res.status(202).json({jobId: job.id});
    // The job outlives this request on purpose: a reload or a closed tab must
    // not abandon a render that is already spending CPU.
    void runJob(job, {...upload, localPort: req.socket.localPort});
  });

  const makeListener = () => createServer({headersTimeout: 10_000, requestTimeout: 120_000, connectionsCheckingInterval: 1000}, app);
  const server = makeListener();
  const extraListeners = [];
  server.once('close', () => {
    for (const listener of extraListeners) {
      listener.close();
      listener.closeAllConnections();
    }
    // A Studio that is going down must not leave Chromium or ffmpeg children of a
    // running job behind, because those jobs no longer have anyone to report to.
    for (const job of jobs.values()) {
      job.controller.abort();
      if (job.timer) clearTimeout(job.timer);
      void removeJobFiles(job);
    }
    jobs.clear();
  });
  const vite = dev ? await mountStudioVite(app, server, allowedLocalRequest) : null;
  if (!vite) app.use(express.static(staticRoot));
  try {
    server.listen(Number(port), scoped ? host : bindHost);
    await once(server, 'listening');
    if (scoped) {
      const addresses = [lanPeers ? lanHost : null, tailPeers ? tailHost : null].filter(Boolean);
      for (const address of addresses) {
        const listener = makeListener();
        extraListeners.push(listener);
        listener.listen(server.address().port, address);
        await once(listener, 'listening');
      }
    }
    return server;
  } catch (error) {
    if (server.listening) {
      server.close();
      server.closeAllConnections();
    }
    await vite?.close();
    throw error;
  }
}

async function mountStudioVite(app, server, allowedLocalRequest) {
  const {createServer: createViteServer} = await import('vite');
  // Vite attaches its upgrade handler to this unbound server. Forward only
  // requests that passed Studio's LAN and same-origin checks on the real port.
  const upgrades = createServer();
  const vite = await createViteServer({
    root: studioRoot,
    server: {
      middlewareMode: true,
      cors: false,
      hmr: {server: upgrades, path: hmrPath},
      fs: {
        allow: [studioRoot, join(studioRoot, '../node_modules')],
        deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/studio/server.mjs', '**/studio/test/**'],
      },
    },
  });
  app.use(vite.middlewares);
  server.on('upgrade', (req, socket, head) => {
    const acceptedProtocol = ['vite-hmr', 'vite-ping'].includes(req.headers['sec-websocket-protocol']);
    if (!allowedLocalRequest(req) || req.headers.origin !== `http://${req.headers.host}` || !acceptedProtocol || req.url?.split('?')[0] !== hmrPath) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    upgrades.emit('upgrade', req, socket, head);
  });
  server.once('close', () => { void vite.close().catch(error => console.error('Studio dev server cleanup failed:', error)); });
  return vite;
}

async function runRenderer({inputProps, frameRange, gpu, outputLocation, workspace, signal, report}) {
  const jobPath = join(workspace, 'render-job.json');
  await writeFile(jobPath, JSON.stringify({inputProps, frameRange, gpu}), {signal});
  const frames = frameRange ? frameRange[1] - frameRange[0] + 1 : inputProps.project.durationInFrames;
  // Chromium and the encoder can be much slower than playback on low-power hosts.
  const timeoutMs = Math.min(12 * 60 * 60_000, 5 * 60_000 + 10_000 * frames / FPS);
  // Task 05: startup detection only. The worker's progress is throttled to
  // integer-percent changes, so on long renders the gap between events can
  // legitimately exceed any safe stall window; the phase hard deadline and
  // the whole-job budget bound the rest of the render.
  let lastProgressAt = -1;
  const onProgressLine = (update) => {
    lastProgressAt = Date.now();
    report(update);
  };
  try {
    await runProcess(process.execPath, [serverFile, '--render-worker', workspace, jobPath, outputLocation], {
      workspace, signal, timeoutMs, onProgressLine,
      startupTimeoutMs: renderStartupTimeoutMs,
      lastProgressAt: () => lastProgressAt,
    });
  } catch (error) {
    if (error.code === 'JOB_TIMEOUT') throw new RequestError(504, 'Video rendering timed out.');
    throw error;
  }
}

export function runProcess(command, args, {workspace, signal, timeoutMs, onProgressLine, writeOutput, captureStdout = false,
  maxStdoutBytes = Infinity, onStdoutLine, stallMs, startupTimeoutMs, lastProgressAt}) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const detached = process.platform !== 'win32';
    const child = spawn(command, args, {
      detached,
      env: {...process.env, TMPDIR: workspace, TEMP: workspace, TMP: workspace},
      stdio: ['ignore', onProgressLine || writeOutput || captureStdout || onStdoutLine ? 'pipe' : 'ignore', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    let stdoutTail = '';
    let failure;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8192); });
    if (captureStdout) {
      let stdoutBytes = 0;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        if (failure) return;
        stdoutBytes += Buffer.byteLength(chunk);
        if (stdoutBytes > maxStdoutBytes) {
          stop(new Error('Studio subprocess exceeded the stdout capture limit'));
          return;
        }
        stdout += chunk;
      });
    }
    if (onProgressLine || onStdoutLine) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdoutTail = (stdoutTail + chunk).slice(-16_384);
        const lines = stdoutTail.split('\n');
        stdoutTail = lines.pop() ?? '';
        for (const line of lines) {
          if (onProgressLine && line.startsWith(progressPrefix)) {
            try {
              onProgressLine(JSON.parse(line.slice(progressPrefix.length)));
            } catch {
              // A malformed progress line must not fail an otherwise healthy render.
            }
          }
          if (onStdoutLine) onStdoutLine(line);
        }
      });
    }
    const stop = (error) => {
      if (failure) return;
      failure = error;
      if (stallTimer) clearInterval(stallTimer);
      try {
        if (child.pid && detached) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch (killError) {
        if (killError.code !== 'ESRCH') console.error('Studio worker termination failed:', killError);
      }
    };
    const abort = () => stop(signal.reason);
    const timer = setTimeout(() => stop(Object.assign(new Error('Studio subprocess timed out'),
      {code: 'JOB_TIMEOUT', timeoutKind: 'deadline'})), timeoutMs);
    // Task 05: startup and ongoing stall detection, armed only when the caller
    // supplies a meaningful progress signal. A subprocess that never emits its
    // first meaningful progress is cut at the startup boundary instead of
    // surviving to the hard deadline; one that goes silent after reporting is
    // cut by the stall window. Callers refresh the signal only on strictly
    // increasing progress, so repeated identical counters cannot extend the
    // deadline. Processes without a progress signal (probes, track streaming)
    // keep the bounded hard deadline alone. The poll interval tracks the
    // shorter of the two windows; stop() and the close handler clear every
    // timer, so none can affect a later subprocess.
    const startupArmed = startupTimeoutMs != null && lastProgressAt != null;
    const stallArmed = stallMs != null && lastProgressAt != null;
    let stallTimer;
    if (startupArmed || stallArmed) {
      const startedAt = Date.now();
      const shortest = Math.min(startupArmed ? startupTimeoutMs : Infinity, stallArmed ? stallMs : Infinity);
      stallTimer = setInterval(() => {
        const now = Date.now();
        const at = lastProgressAt();
        if (startupArmed && at < 0) {
          if (now - startedAt >= startupTimeoutMs) {
            stop(Object.assign(new Error('Studio subprocess stalled before its first progress'),
              {code: 'JOB_TIMEOUT', timeoutKind: 'startup'}));
          }
          return;
        }
        if (stallArmed && at >= 0 && now - at >= stallMs) {
          stop(Object.assign(new Error('Studio subprocess stalled'), {code: 'JOB_TIMEOUT', timeoutKind: 'stall'}));
        }
      }, Math.min(1000, Math.max(5, Math.floor(shortest / 4))));
      stallTimer.unref?.();
    }
    signal.addEventListener('abort', abort, {once: true});
    child.once('error', (error) => { failure ??= error; });
    const output = writeOutput?.(child.stdout).catch(stop);
    child.once('close', async (code) => {
      await output;
      clearTimeout(timer);
      if (stallTimer) clearInterval(stallTimer);
      signal.removeEventListener('abort', abort);
      if (failure) reject(failure);
      else if (code === 0) resolve(stdout);
      else reject(new Error(`Studio subprocess failed (${code}): ${stderr.trim()}`));
    });
  });
}

async function renderWorker(workspace, jobPath, outputLocation) {
  // This isolated worker also owns Remotion's transient HTTP servers. Remotion
  // 4 otherwise binds them to all interfaces, even when called by a local app.
  const listen = NetServer.prototype.listen;
  NetServer.prototype.listen = function (options, ...args) {
    if (options?.host === '0.0.0.0' || options?.host === '::') options = {...options, host};
    return listen.call(this, options, ...args);
  };
  const [{bundle}, {renderMedia, selectComposition}] = await Promise.all([
    import('@remotion/bundler'), import('@remotion/renderer'),
  ]);
  const {inputProps, frameRange, gpu} = JSON.parse(await readFile(jobPath, 'utf8'));
  // Remotion has no VAAPI encoder, so on an Intel/AMD machine the iGPU can only draw
  // the frames. Measured on the N100: 90 frames 3.84 fps -> 4.59 fps, PSNR 46.8 dB
  // against the CPU render. 'angle-egl' produced a byte-identical file, so it is a no-op here.
  const totalFrames = frameRange ? frameRange[1] - frameRange[0] + 1 : inputProps.project.durationInFrames;
  const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || undefined;
  const report = (update) => process.stdout.write(`${progressPrefix}${JSON.stringify(update)}\n`);
  // Bundlers and frame renderers report far more often than a UI needs.
  let lastPercent = -1;
  const emit = (update) => {
    const percent = Math.round((update.progress ?? 0) * 100);
    if (percent > lastPercent) { lastPercent = percent; report(update); }
  };
  // bundle() reports a 0-100 percentage, not a 0-1 ratio.
  const serveUrl = await bundle({entryPoint: renderEntry, outDir: join(workspace, 'bundle'),
    onProgress: (percent) => emit({phase: 'bundle', progress: percent / 100})});
  lastPercent = -1;
  const chromiumOptions = gpu ? {gl: 'vulkan'} : undefined;
  const composition = await selectComposition({serveUrl, id: 'StudioClip', inputProps, browserExecutable,
    ...(chromiumOptions ? {chromiumOptions} : {})});
  report({phase: 'render', progress: 0, renderedFrames: 0, totalFrames, etaMs: null});
  await renderMedia({serveUrl, composition, inputProps, outputLocation, codec: 'h264', concurrency: 1, browserExecutable,
    ...(chromiumOptions ? {chromiumOptions} : {}),
    onProgress: ({progress, renderedFrames, renderEstimatedTime, stitchStage}) =>
      emit({phase: stitchStage, progress, renderedFrames, totalFrames, etaMs: renderEstimatedTime}),
    ...(frameRange ? {frameRange} : {})});
}

if (process.argv[1] && resolve(process.argv[1]) === serverFile) {
  if (process.argv[2] === '--render-worker') {
    await renderWorker(...process.argv.slice(3));
  } else {
    const dev = process.argv.includes('--dev');
    // A crash or a restart can leave job directories in the RAM-backed temp dir,
    // and nothing else ever reclaims that memory. Only the real server process
    // sweeps, so test servers running side by side cannot delete each other.
    for (const entry of await readdir(tmpdir()).catch(() => [])) {
      if (entry.startsWith('remain-render-')) await rm(join(tmpdir(), entry), {recursive: true, force: true}).catch(() => {});
    }
    const server = await startStudioServer({dev});
    console.log(`Remain Studio${dev ? ' (dev)' : ''}: http://${host}:${server.address().port}`);
    if (server.address().address === '0.0.0.0' || process.env.STUDIO_BIND === 'interfaces') {
      if (process.env.STUDIO_LAN_HOST) console.log(`Remain Studio LAN: http://${process.env.STUDIO_LAN_HOST}:${server.address().port}`);
      if (process.env.STUDIO_BIND === 'interfaces' && process.env.STUDIO_TAILSCALE_HOST) {
        console.log(`Remain Studio Tailscale: http://${process.env.STUDIO_TAILSCALE_HOST}:${server.address().port}`);
      }
    }
    for (const signum of ['SIGINT', 'SIGTERM']) process.once(signum, () => {
      server.close();
      server.closeAllConnections();
    });
  }
}
