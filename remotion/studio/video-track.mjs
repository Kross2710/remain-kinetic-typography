// Source and timeline offsets are integer project frames; all ends are exclusive.
// A clip's source range is [inFrame, outFrame]; on the timeline it occupies
// round((outFrame - inFrame) / playbackRate) frames, so speed changes the length.
const clipFrames = ({inFrame, outFrame, playbackRate}) => Math.round((outFrame - inFrame) / (playbackRate ?? 1));
const nonBlank = value => typeof value === 'string' && value.trim().length > 0;

function validateBounds(sourceFrames, inFrame, outFrame) {
  if (!Number.isSafeInteger(sourceFrames) || !Number.isSafeInteger(inFrame) || !Number.isSafeInteger(outFrame) ||
      inFrame < 0 || inFrame >= outFrame || outFrame > sourceFrames) {
    throw Error('Mốc cắt clip phải là các khung hình hợp lệ trong video nguồn.');
  }
}

const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 4;
// Allowed range for each per-clip video effect. Neutral values are omitted from the
// normalized object so existing projects round-trip unchanged.
const EFFECT_RANGES = {
  brightness: [0.1, 3],
  contrast: [0.1, 3],
  saturation: [0, 3],
  hue: [0, 360],
  temperature: [-10, 10],
  grayscale: [0, 1],
  blur: [0, 20],
  glow: [0, 10],
  vignette: [0, 100],
};

function validateClipEffects(effects) {
  if (!effects || typeof effects !== 'object' || Array.isArray(effects)) throw Error('Hiệu ứng clip không hợp lệ.');
  const clean = {};
  for (const key of Object.keys(EFFECT_RANGES)) {
    const value = effects[key];
    if (value === undefined) continue;
    const [min, max] = EFFECT_RANGES[key];
    if (!Number.isFinite(value) || value < min || value > max) throw Error(`Hiệu ứng ${key} không hợp lệ.`);
    clean[key] = value;
  }
  return clean;
}

function validatePlaybackRate(playbackRate) {
  if (!Number.isFinite(playbackRate) || playbackRate < MIN_PLAYBACK_RATE || playbackRate > MAX_PLAYBACK_RATE) {
    throw Error(`Tốc độ clip phải nằm trong phạm vi ${MIN_PLAYBACK_RATE}x đến ${MAX_PLAYBACK_RATE}x.`);
  }
}

export function validateVideoTrack(input) {
  if (!Array.isArray(input)) throw Error('Track video không hợp lệ.');
  const ids = new Set();
  const clips = [];
  for (const clip of input) {
    if (!clip || typeof clip !== 'object' || Array.isArray(clip)) throw Error('Clip video không hợp lệ.');
    const {id, mediaId, name, sourceFrames, inFrame, outFrame, muted, playbackRate, effects} = clip;
    if (!nonBlank(id) || ids.has(id) || !nonBlank(mediaId) || !nonBlank(name) || typeof muted !== 'boolean') {
      throw Error('Thông tin clip video không hợp lệ.');
    }
    validateBounds(sourceFrames, inFrame, outFrame);
    const clean = {id, mediaId, name, sourceFrames, inFrame, outFrame, muted};
    if (playbackRate !== undefined) {
      validatePlaybackRate(playbackRate);
      clean.playbackRate = playbackRate;
    }
    if (effects !== undefined) clean.effects = validateClipEffects(effects);
    ids.add(id);
    clips.push(clean);
  }
  return clips;
}

export function clipSpans(clips) {
  let endFrame = 0;
  return clips.map(clip => {
    const startFrame = endFrame;
    endFrame += clipFrames(clip);
    return {...clip, startFrame, endFrame};
  });
}

export function videoTrackFrames(clips) {
  return clips.reduce((frames, clip) => frames + clipFrames(clip), 0);
}

function findClipIndex(clips, id) {
  const index = clips.findIndex(clip => clip.id === id);
  if (index === -1) throw Error('Không tìm thấy clip video.');
  return index;
}

function replaceClip(clips, index, ...replacement) {
  const next = clips.slice();
  next.splice(index, 1, ...replacement);
  return next;
}

export function trimClip(clips, id, inFrame, outFrame) {
  const index = findClipIndex(clips, id);
  const clip = clips[index];
  validateBounds(clip.sourceFrames, inFrame, outFrame);
  if (inFrame === clip.inFrame && outFrame === clip.outFrame) return clips;
  return replaceClip(clips, index, {...clip, inFrame, outFrame});
}

export function splitClip(clips, id, timelineFrame, newId) {
  const index = findClipIndex(clips, id);
  const clip = clips[index];
  const startFrame = videoTrackFrames(clips.slice(0, index));
  if (!Number.isSafeInteger(timelineFrame) || timelineFrame <= startFrame || timelineFrame >= startFrame + clipFrames(clip)) {
    throw Error('Mốc tách phải nằm bên trong clip video.');
  }
  if (!nonBlank(newId) || clips.some(other => other.id === newId)) throw Error('ID clip mới không hợp lệ.');
  const rate = clip.playbackRate ?? 1;
  const sourceFrame = Math.round(clip.inFrame + (timelineFrame - startFrame) * rate);
  if (sourceFrame <= clip.inFrame || sourceFrame >= clip.outFrame) throw Error('Mốc tách clip phải nằm bên trong clip video.');
  return replaceClip(clips, index, {...clip, outFrame:sourceFrame}, {...clip, id:newId, inFrame:sourceFrame});
}

export function moveClip(clips, id, toIndex) {
  const fromIndex = findClipIndex(clips, id);
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= clips.length) throw Error('Vị trí clip không hợp lệ.');
  if (fromIndex === toIndex) return clips;
  const next = clips.slice();
  next.splice(fromIndex, 1);
  next.splice(toIndex, 0, clips[fromIndex]);
  return next;
}

export function removeClip(clips, id) {
  return replaceClip(clips, findClipIndex(clips, id));
}

export function muteClip(clips, id, muted) {
  const index = findClipIndex(clips, id);
  const clip = clips[index];
  if (typeof muted !== 'boolean') throw Error('Trạng thái tắt tiếng của clip không hợp lệ.');
  if (muted === clip.muted) return clips;
  return replaceClip(clips, index, {...clip, muted});
}

const effectsEqual = (a, b) => {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const key of keys) if ((a ?? {})[key] !== (b ?? {})[key]) return false;
  return true;
};

export function setClipSpeed(clips, id, playbackRate) {
  const index = findClipIndex(clips, id);
  const clip = clips[index];
  validatePlaybackRate(playbackRate);
  if (playbackRate === (clip.playbackRate ?? 1)) return clips;
  const next = {...clip};
  if (playbackRate === 1) delete next.playbackRate;
  else next.playbackRate = playbackRate;
  return replaceClip(clips, index, next);
}

export function setClipEffects(clips, id, effects) {
  const index = findClipIndex(clips, id);
  const clip = clips[index];
  const clean = validateClipEffects(effects);
  if (effectsEqual(clip.effects, clean)) return clips;
  const next = {...clip};
  if (Object.keys(clean).length === 0) delete next.effects;
  else next.effects = clean;
  return replaceClip(clips, index, next);
}

// Maps a clip's normalized effects to a single CSS `filter` string. Neutral/absent
// effects are omitted so the rendered <video> keeps the browser default when clean.
export function videoFilter(effects) {
  const e = effects ?? {};
  const parts = [];
  if (typeof e.brightness === 'number' && e.brightness !== 1) parts.push(`brightness(${e.brightness})`);
  if (typeof e.contrast === 'number' && e.contrast !== 1) parts.push(`contrast(${e.contrast})`);
  if (typeof e.saturation === 'number' && e.saturation !== 1) parts.push(`saturate(${e.saturation})`);
  if (typeof e.hue === 'number' && e.hue !== 0) parts.push(`hue-rotate(${e.hue}deg)`);
  if (typeof e.temperature === 'number' && e.temperature !== 0) {
    const sepia = Math.min(1, Math.abs(e.temperature) / 20) * 0.35;
    parts.push(`sepia(${sepia})`);
    parts.push(`hue-rotate(${e.temperature * 2}deg)`);
    parts.push(`saturate(${1 + (Math.abs(e.temperature) / 10) * 0.2})`);
  }
  if (typeof e.grayscale === 'number' && e.grayscale !== 0) parts.push(`grayscale(${e.grayscale})`);
  if (typeof e.blur === 'number' && e.blur !== 0) parts.push(`blur(${e.blur}px)`);
  if (typeof e.glow === 'number' && e.glow !== 0) {
    parts.push(`brightness(${1 + e.glow * 0.05})`);
    parts.push(`saturate(${1 + e.glow * 0.05})`);
    parts.push(`blur(${e.glow * 0.3}px)`);
  }
  return parts.length ? parts.join(' ') : undefined;
}