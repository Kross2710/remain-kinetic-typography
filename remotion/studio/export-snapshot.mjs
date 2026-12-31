import {deepFreeze} from './effect-registry.mjs';
import {parseMediaContainer, validateProjectV2} from './project-v2.mjs';
import {FPS, MAX_AUDIO_BYTES, MAX_SECONDS, MAX_VIDEO_BYTES} from './project.mjs';
import {videoTrackFrames} from './video-track.mjs';

const pathOrObjectUrl = /[\\/]|^\s*(blob|file):/i;

function checkName(name) {
  if (typeof name !== 'string' || !name.trim() || /[\r\n\0]/.test(name) || pathOrObjectUrl.test(name)) {
    throw Error('Tên tệp media không được chứa đường dẫn hoặc URL.');
  }
}

function captureFile(source, label, expected) {
  if (!source) {
    if (typeof expected === 'string') throw Error(`Hãy chọn lại ${label} "${expected}".`);
    return null;
  }
  const {name, blob, version} = source;
  checkName(name);
  if (!(blob instanceof Blob) || !blob.size || !version ||
      expected === null || (expected !== undefined && expected !== name)) {
    throw Error(`Hãy kiểm tra và gắn lại ${label} "${expected ?? name}".`);
  }
  // Freeze our descriptor only. The source and its immutable bytes belong to the caller.
  return Object.freeze({name, blob, version});
}

function resolveExportAttachments(project, bindings, media) {
  const audio = captureFile(bindings.audio, 'nhạc', media.audio);
  const video = project.videoTrack === undefined
    ? captureFile(bindings.video, 'video nền', media.video) : null;
  const ends = new Map();
  for (const {id, name, mediaId, outFrame} of project.videoTrack ?? []) {
    if (pathOrObjectUrl.test(id)) throw Error('Hãy dùng mã clip không chứa đường dẫn hoặc URL.');
    checkName(name);
    checkName(mediaId);
    // Node decodes %22, %0D and %0A in field names. Only allow a literal trailing percent.
    if (/["\x00-\x1f\x7f]|%(?!$)/.test(mediaId)) {
      throw Error('Mã media không an toàn cho multipart.');
    }
    ends.set(mediaId, Math.max(ends.get(mediaId) ?? 0, outFrame));
  }
  const clips = [];
  let bytes = 0, frames = 0;
  for (const [mediaId, end] of ends) {
    const source = Object.hasOwn(bindings.sources, mediaId) && bindings.sources[mediaId];
    if (!source) throw Error(`Hãy gắn lại video cho mediaId "${mediaId}".`);
    const file = captureFile(source, `video "${mediaId}"`);
    clips.push(Object.freeze({mediaId, file}));
    bytes += file.blob.size;
    frames += end;
  }
  if (audio?.blob.size > MAX_AUDIO_BYTES || video?.blob.size > MAX_VIDEO_BYTES ||
      bytes > MAX_VIDEO_BYTES || frames > MAX_SECONDS * FPS) {
    throw Error('Media vượt giới hạn dung lượng hoặc thời lượng của máy dựng.');
  }
  return Object.freeze({audio, video, clips: Object.freeze(clips)});
}

// Bindings are from one committed render. Compare both document identity and the
// App's sessionContent token because replacing a File need not change the document.
export function prepareExportSnapshot({project, sessionContent, projectGeneration, pendingFileReads,
  bindings, exportRange, gpu = false}) {
  if (pendingFileReads !== 0) throw Error('Hãy chờ đọc xong tệp trước khi xuất.');
  if (bindings.project !== project || typeof sessionContent !== 'symbol' ||
      bindings.sessionContent !== sessionContent || !Number.isSafeInteger(projectGeneration) ||
      bindings.committedGeneration !== projectGeneration) {
    throw Error('Dự án hoặc media đã thay đổi. Hãy thử xuất lại.');
  }
  const {media, ...canonical} = project;
  const expected = parseMediaContainer(media);
  const current = parseMediaContainer(bindings.expectedMedia);
  for (const kind of ['audio', 'video']) {
    if (current[kind] === undefined) continue;
    if (expected[kind] !== undefined && current[kind] !== expected[kind]) {
      throw Error('Thông tin media không khớp với dự án.');
    }
    expected[kind] = current[kind];
  }
  // Validate before applying a transient selection, then validate the wire document.
  const document = validateProjectV2(canonical);
  if (exportRange === null) delete document.renderRange;
  else if (exportRange !== undefined) document.renderRange = exportRange;
  const validated = validateProjectV2(document);
  const trackFrames = videoTrackFrames(validated.videoTrack ?? []);
  if (trackFrames && validated.renderRange?.endFrame > trackFrames) {
    throw Error('Mốc kết thúc vượt quá clip video cuối cùng.');
  }
  return Object.freeze({
    project: deepFreeze(validated),
    attachments: resolveExportAttachments(validated, bindings, expected),
    options: Object.freeze({gpu: gpu === true}),
  });
}

export function buildRenderRequest({project, attachments, options}) {
  const json = JSON.stringify(project);
  validateProjectV2(JSON.parse(json));
  const form = new FormData();
  form.append('project', json);
  const append = (key, file) => {
    if (file) form.append(key, file.blob, file.name);
  };
  append('audio', attachments.audio);
  append('video', attachments.video);
  for (const {mediaId, file} of attachments.clips) append(`clip-${mediaId}`, file);
  if (options.gpu) form.append('gpu', '1');
  return form;
}
