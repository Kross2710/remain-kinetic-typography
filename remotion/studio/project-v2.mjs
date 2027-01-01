/**
 * Canonical version-2 project schema, strict validator, and JSON serializer/parser
 * for REMAIN Studio V2. Preserves all media, track, timing, attachment, perspective,
 * background-clip, and section guarantees without activating V2 in runtime files.
 */

import { validateBackgroundEffects } from './background-effects.mjs';
import { isPlainObject } from './effect-registry.mjs';
import { validateSections } from './effects.mjs';
import { isValidPerspectiveCorners } from './perspective.mjs';
import { FPS, MAX_SECONDS } from './project.mjs';
import { validateCueStyleOverride } from './style-resolve.mjs';
import { validateProjectStyle } from './style-templates.mjs';
import { validateVideoTrack, videoTrackFrames } from './video-track.mjs';

export const PROJECT_FILE_VERSION_V2 = 2;
export const SUPPORTED_PROJECT_VERSIONS = Object.freeze([1, 2]);

const MAX_CUES = 1000;
const MAX_CUE_TEXT_LENGTH = 90;

const PROJECT_TOP_KEYS = [
  'version',
  'width',
  'height',
  'durationInFrames',
  'cues',
  'style',
  'videoTrack',
  'videoDurationInFrames',
  'backgroundEffects',
  'renderRange',
  'sections',
  'showSections',
];

const CUE_KEYS = [
  'text',
  'start',
  'words',
  'hook',
  'perspective',
  'attachment',
  'timing',
  'styleOverride',
];

const WORD_KEYS = ['text', 'start', 'confirmed', 'emphasis'];
const MEDIA_KEYS = ['audio', 'video'];

const tokenizeText = (text) => text.trim().split(/\s+/u);

function assertAllowedKeys(obj, allowedKeys, contextName) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key) && obj[key] !== undefined) {
      throw new Error(`Thuộc tính "${key}" không hợp lệ trong ${contextName}.`);
    }
  }
}

function parseMediaField(value, kind) {
  if (value === undefined || value === null || typeof value === 'string') {
    return value;
  }
  throw new Error(`Media.${kind} phải là tên file hoặc null.`);
}

/**
 * Parses and validates project `media` metadata while preserving the tri-state
 * contract: `undefined` (omitted), `null` (intentional removal), or `string` (relink name).
 */
export function parseMediaContainer(rawMedia) {
  if (rawMedia === undefined) {
    return { audio: undefined, video: undefined };
  }
  if (!isPlainObject(rawMedia)) {
    throw new Error('Media phải là một object JSON.');
  }
  assertAllowedKeys(rawMedia, MEDIA_KEYS, 'media');
  return {
    audio: parseMediaField(rawMedia.audio, 'audio'),
    video: parseMediaField(rawMedia.video, 'video'),
  };
}

function validateRenderRange(range, length) {
  if (!isPlainObject(range)) {
    throw new Error('Mốc bắt đầu phải trước mốc kết thúc và cả hai phải nằm trong timeline.');
  }
  assertAllowedKeys(range, ['startFrame', 'endFrame'], 'renderRange');
  if (
    !Number.isSafeInteger(range.startFrame) ||
    !Number.isSafeInteger(range.endFrame) ||
    range.startFrame < 0 ||
    range.endFrame > length ||
    range.startFrame >= range.endFrame
  ) {
    throw new Error('Mốc bắt đầu phải trước mốc kết thúc và cả hai phải nằm trong timeline.');
  }
  return { startFrame: range.startFrame, endFrame: range.endFrame };
}

function validateCuePerspective(perspective) {
  if (!isPlainObject(perspective)) {
    throw new Error('Phối cảnh của dòng lời không hợp lệ.');
  }
  assertAllowedKeys(perspective, ['corners', 'aspect'], 'cue.perspective');
  const { corners, aspect } = perspective;
  if ((aspect !== 'wide' && aspect !== 'tall') || !isValidPerspectiveCorners(corners)) {
    throw new Error('Phối cảnh của dòng lời không hợp lệ.');
  }
  return {
    corners: corners.map((corner) => {
      if (!isPlainObject(corner)) {
        throw new Error('Phối cảnh của dòng lời không hợp lệ.');
      }
      assertAllowedKeys(corner, ['x', 'y'], 'cue.perspective.corner');
      return { x: corner.x, y: corner.y };
    }),
    aspect,
  };
}

function validateCueAttachment(attachment, start, clipIds) {
  if (!isPlainObject(attachment)) {
    throw new Error('Liên kết giữa dòng lời và clip không hợp lệ.');
  }
  assertAllowedKeys(attachment, ['end', 'segments'], 'cue.attachment');
  const { end, segments } = attachment;
  const invalid = () => new Error('Liên kết giữa dòng lời và clip không hợp lệ.');
  if (
    !Number.isFinite(end) ||
    end <= start ||
    end > MAX_SECONDS ||
    !Array.isArray(segments) ||
    segments.length === 0 ||
    segments.length > clipIds.size
  ) {
    throw invalid();
  }
  const seen = new Set();
  const clean = [];
  for (const segment of segments) {
    if (!isPlainObject(segment)) {
      throw invalid();
    }
    assertAllowedKeys(segment, ['clipId', 'offsetFrames'], 'cue.attachment.segment');
    const { clipId, offsetFrames } = segment;
    if (!clipIds.has(clipId) || seen.has(clipId) || !Number.isSafeInteger(offsetFrames)) {
      throw invalid();
    }
    seen.add(clipId);
    clean.push({ clipId, offsetFrames });
  }
  return { end, segments: clean };
}

function validateCueTiming(timing) {
  if (!isPlainObject(timing)) {
    throw new Error('Mốc khung hình của khối lời không hợp lệ.');
  }
  assertAllowedKeys(timing, ['startFrame', 'endFrame', 'offsetFrames'], 'cue.timing');
  const { startFrame, endFrame, offsetFrames } = timing;
  if (
    !Number.isSafeInteger(startFrame) ||
    !Number.isSafeInteger(endFrame) ||
    !Number.isSafeInteger(offsetFrames) ||
    startFrame < 0 ||
    startFrame >= endFrame ||
    endFrame > MAX_SECONDS * FPS ||
    Math.abs(offsetFrames) > MAX_SECONDS * FPS
  ) {
    throw new Error('Mốc khung hình của khối lời không hợp lệ.');
  }
  return { startFrame, endFrame, offsetFrames };
}

function validateWords(rawWords, tokens, cueStart, end, cueText) {
  if (!Array.isArray(rawWords) || tokens.length !== rawWords.length) {
    throw new Error(`Số từ không khớp với lời ("${cueText}").`);
  }
  return rawWords.map((word, j) => {
    if (!isPlainObject(word)) {
      throw new Error('Mốc từ không hợp lệ.');
    }
    assertAllowedKeys(word, WORD_KEYS, 'cue.word');
    if (
      word.text !== tokens[j] ||
      typeof word.start !== 'number' ||
      !Number.isFinite(word.start) ||
      word.start < cueStart ||
      (j > 0 && word.start < rawWords[j - 1]?.start) ||
      word.start >= end
    ) {
      throw new Error('Mốc từ không đúng thứ tự hoặc nằm ngoài dòng.');
    }
    if (word.confirmed !== undefined && typeof word.confirmed !== 'boolean') {
      throw new Error('Cờ confirmed của từ phải là boolean.');
    }
    if (word.emphasis !== undefined && typeof word.emphasis !== 'boolean') {
      throw new Error('Cờ emphasis của từ phải là boolean.');
    }
    const cleanWord = { text: word.text, start: word.start };
    if (word.confirmed === true) {
      cleanWord.confirmed = true;
    }
    if (word.emphasis === true) {
      cleanWord.emphasis = true;
    }
    return cleanWord;
  });
}

/**
 * Strictly validates a canonical V2 project object (`version: 2`, `style`, sparse
 * `cue.styleOverride`) without mutating the input or discarding unknown/legacy keys.
 */
export function validateProjectV2(input) {
  if (!isPlainObject(input)) {
    throw new Error('Project V2 phải là một đối tượng hợp lệ.');
  }
  if (input.version !== PROJECT_FILE_VERSION_V2) {
    if (input.version === 1) {
      throw new Error('File project version 1 cần được migrate sang version 2 trước.');
    }
    throw new Error(
      `Phiên bản project không được hỗ trợ: "${String(input.version)}" (cần version ${PROJECT_FILE_VERSION_V2}).`,
    );
  }
  if (input.effect !== undefined || input.motion !== undefined) {
    throw new Error('Project V2 không sử dụng trường "effect" hoặc "motion" của V1; hãy dùng "style".');
  }
  assertAllowedKeys(input, PROJECT_TOP_KEYS, 'ProjectV2');

  const validDimensions =
    (input.width === 720 && input.height === 1280) ||
    (input.width === 1280 && input.height === 720);
  if (
    !validDimensions ||
    !Number.isSafeInteger(input.durationInFrames) ||
    input.durationInFrames < 1 ||
    input.durationInFrames > MAX_SECONDS * FPS ||
    !Array.isArray(input.cues) ||
    input.cues.length > MAX_CUES
  ) {
    throw new Error('Project V2 không hợp lệ (khung hình, thời lượng tối đa 2 giờ, tối đa 1000 dòng).');
  }

  const style = validateProjectStyle(input.style);
  const videoTrack =
    input.videoTrack === undefined ? undefined : validateVideoTrack(input.videoTrack);
  if (videoTrack && videoTrackFrames(videoTrack) > input.durationInFrames) {
    throw new Error('Track video dài hơn thời lượng project.');
  }
  const clipIds = new Set(videoTrack?.map((clip) => clip.id));

  const preservesClock =
    videoTrack !== undefined || input.cues.some((cue) => cue?.timing !== undefined);
  const cueLimit = preservesClock ? MAX_SECONDS : input.durationInFrames / FPS;

  const cues = input.cues.map((cue, index) => {
    if (!isPlainObject(cue)) {
      throw new Error('Dòng lời trong project V2 không hợp lệ.');
    }
    if (cue.effect !== undefined || cue.motion !== undefined) {
      throw new Error(
        `Dòng ${index + 1} chứa trường "effect"/"motion" của V1; V2 chỉ cho phép "styleOverride".`,
      );
    }
    assertAllowedKeys(cue, CUE_KEYS, `ProjectV2.cues[${index}]`);

    if (
      typeof cue.text !== 'string' ||
      !cue.text.trim() ||
      cue.text.length > MAX_CUE_TEXT_LENGTH ||
      typeof cue.start !== 'number' ||
      !Number.isFinite(cue.start) ||
      cue.start < 0 ||
      cue.start >= cueLimit ||
      (index > 0 && !(input.cues[index - 1]?.start < cue.start))
    ) {
      throw new Error('Dòng chưa hợp lệ: tối đa 90 ký tự, các mốc dòng phải tăng dần.');
    }
    if (cue.hook !== undefined && typeof cue.hook !== 'boolean') {
      throw new Error('Dấu hook không hợp lệ.');
    }
    if (cue.showSections !== undefined) {
      throw new Error('Thuộc tính "showSections" không hợp lệ trong cue.');
    }

    const tokens = tokenizeText(cue.text);
    const end = input.cues[index + 1]?.start ?? cueLimit;
    const words = validateWords(cue.words, tokens, cue.start, end, cue.text);

    const cleanCue = {
      text: tokens.join(' '),
      start: cue.start,
      words,
    };
    if (cue.perspective !== undefined) {
      cleanCue.perspective = validateCuePerspective(cue.perspective);
    }
    if (cue.attachment !== undefined) {
      cleanCue.attachment = validateCueAttachment(cue.attachment, cue.start, clipIds);
    }
    if (cue.timing !== undefined) {
      cleanCue.timing = validateCueTiming(cue.timing);
    }
    if (cue.hook === true) {
      cleanCue.hook = true;
    }
    if (cue.styleOverride !== undefined) {
      const cleanOverride = validateCueStyleOverride(cue.styleOverride);
      if (cleanOverride && Object.keys(cleanOverride).length > 0) {
        cleanCue.styleOverride = cleanOverride;
      }
    }
    return cleanCue;
  });

  const clean = {
    version: PROJECT_FILE_VERSION_V2,
    width: input.width,
    height: input.height,
    durationInFrames: input.durationInFrames,
    style,
    cues,
  };

  if (videoTrack !== undefined) {
    clean.videoTrack = videoTrack;
  }
  if (input.backgroundEffects !== undefined) {
    clean.backgroundEffects = validateBackgroundEffects(
      input.backgroundEffects,
      MAX_SECONDS * FPS,
    );
  }
  if (input.videoDurationInFrames !== undefined) {
    if (
      !Number.isSafeInteger(input.videoDurationInFrames) ||
      input.videoDurationInFrames < 1 ||
      input.videoDurationInFrames > input.durationInFrames
    ) {
      throw new Error('Thời lượng lớp video không hợp lệ.');
    }
    clean.videoDurationInFrames = input.videoDurationInFrames;
  }
  if (input.sections !== undefined) {
    clean.sections = validateSections(input.sections, MAX_SECONDS);
  }
  if (input.showSections !== undefined) {
    if (typeof input.showSections !== 'boolean') {
      throw new Error('showSections phải là boolean.');
    }
    if (input.showSections === true) {
      clean.showSections = true;
    }
  }
  if (input.renderRange !== undefined) {
    clean.renderRange = validateRenderRange(input.renderRange, input.durationInFrames);
  }

  return clean;
}

/**
 * Inspects a project JSON string or object and returns its supported schema
 * version (`1 | 2`), throwing clearly for malformed input or unsupported versions.
 */
export function detectProjectFileVersion(input) {
  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('File project không phải JSON hợp lệ.');
    }
  }
  if (!isPlainObject(raw)) {
    throw new Error('File project phải là một object JSON.');
  }
  if (raw.version === 1 || raw.version === 2) {
    return raw.version;
  }
  throw new Error(
    `Phiên bản file project không được hỗ trợ: "${String(raw.version)}" (hỗ trợ version 1 hoặc 2).`,
  );
}

/**
 * Serializes a canonical V2 project to JSON without mutating inputs, preserving
 * optional/omitted overrides, `null` vs `{ id: 'none' }`, and media tri-state.
 */
export function serializeProjectV2({ project, renderRange, media }) {
  if (!isPlainObject(project)) {
    throw new Error('Project V2 cần serialize phải là một đối tượng hợp lệ.');
  }
  const { media: embeddedMedia, renderRange: projectRenderRange, ...projectRest } = project;
  const candidate = {
    ...projectRest,
    ...(renderRange === null
      ? {}
      : renderRange !== undefined
        ? { renderRange }
        : projectRenderRange !== undefined
          ? { renderRange: projectRenderRange }
          : {}),
  };

  const clean = validateProjectV2(candidate);
  const resolvedMediaSource = media !== undefined ? media : embeddedMedia;
  const parsedMedia =
    resolvedMediaSource === null
      ? { audio: undefined, video: undefined }
      : parseMediaContainer(resolvedMediaSource);

  const file = { ...clean };
  if (parsedMedia.audio !== undefined || parsedMedia.video !== undefined) {
    const serializedMedia = {};
    if (parsedMedia.audio !== undefined) {
      serializedMedia.audio = parsedMedia.audio;
    }
    if (parsedMedia.video !== undefined) {
      serializedMedia.video = parsedMedia.video;
    }
    file.media = serializedMedia;
  }

  return JSON.stringify(file, null, 2);
}

/**
 * Parses and validates a serialized V2 JSON file, returning `LoadedProjectV2`
 * with normalized `media` tri-state and strict rejection of wrong versions.
 */
export function parseProjectFileV2(text) {
  if (typeof text !== 'string') {
    throw new Error('Dữ liệu file project V2 phải là chuỗi JSON.');
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('File project không phải JSON hợp lệ.');
  }
  if (!isPlainObject(raw)) {
    throw new Error('File project phải là một object JSON.');
  }
  if (raw.version === 1) {
    throw new Error('File project version 1 cần được migrate sang version 2 trước khi mở.');
  }
  if (raw.version !== PROJECT_FILE_VERSION_V2) {
    throw new Error(
      `Phiên bản file project không được hỗ trợ: "${String(raw.version)}" (cần version ${PROJECT_FILE_VERSION_V2}).`,
    );
  }

  const media = parseMediaContainer(raw.media);
  const { media: _ignoredMedia, ...projectFields } = raw;
  const project = validateProjectV2(projectFields);
  return {
    ...project,
    media,
  };
}
