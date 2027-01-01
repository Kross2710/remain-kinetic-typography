/**
 * Pure V2 editor state/history reducer and version-aware project loader.
 * Stores canonical, deeply frozen ProjectV2 snapshots (excluding Media Blobs)
 * with HISTORY_LIMIT = 100, sparse cue override preservation, and atomic
 * effect-slot replacement.
 */

import {
  HISTORY_LIMIT,
  MAX_PROJECT_FILE_BYTES,
  MAX_PX_PER_SEC,
  MIN_PX_PER_SEC,
  clampView,
  contentWidth,
  createView,
  cuesToLrc,
  fitPxPerSec,
  maxScrollX,
  panView,
  timeToX,
  xToTime,
  zoomView,
} from './editor.mjs';
import { deepFreeze, isPlainObject, validateSlotOverride } from './effect-registry.mjs';
import { migrateV1ToV2 } from './migrate-v1-to-v2.mjs';
import {
  PROJECT_FILE_VERSION_V2,
  detectProjectFileVersion,
  parseProjectFileV2,
  serializeProjectV2,
  validateProjectV2,
} from './project-v2.mjs';
import {
  resetOverridePath,
  resolveHookEntrance,
  resolveSlot,
  validateCueStyleOverride,
} from './style-resolve.mjs';
import { cloneStyle, cloneTemplateStyle, validateProjectStyle } from './style-templates.mjs';

export {
  HISTORY_LIMIT,
  MAX_PROJECT_FILE_BYTES,
  MAX_PX_PER_SEC,
  MIN_PX_PER_SEC,
  clampView,
  contentWidth,
  createView,
  cuesToLrc,
  fitPxPerSec,
  maxScrollX,
  panView,
  serializeProjectV2,
  timeToX,
  xToTime,
  zoomView,
};

const SNAPSHOT_KEYS = [
  'version',
  'width',
  'height',
  'durationInFrames',
  'style',
  'cues',
  'videoTrack',
  'videoDurationInFrames',
  'backgroundEffects',
  'renderRange',
  'sections',
  'showSections',
];

const PATCH_STYLE_KEYS = [
  'strategy',
  'templateId',
  'backgroundDefaults',
  'typography',
  'appearance',
  'layout',
  'stage',
  'effects',
];

const PATCH_EFFECT_SLOTS = ['entrance', 'hookEntrance', 'exit', 'wordAnim', 'continuous'];
const PATCH_OVERRIDE_KEYS = ['flowParticipation', 'typography', 'appearance', 'layout', 'effects'];

function snapshotsEqual(a, b) {
  if (a === b) {
    return true;
  }
  if (a === null || b === null || typeof a !== typeof b) {
    return false;
  }
  if (typeof a !== 'object') {
    return a === b || (Number.isNaN(a) && Number.isNaN(b));
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!snapshotsEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((key) => Object.hasOwn(b, key) && snapshotsEqual(a[key], b[key]));
}

function extractProjectObject(source) {
  if (!isPlainObject(source)) {
    throw new Error('Dữ liệu khởi tạo editor V2 không hợp lệ.');
  }
  const hasExplicitVersion = source.version !== undefined;
  const candidate = {};
  for (const key of SNAPSHOT_KEYS) {
    if (source[key] !== undefined) {
      candidate[key] = source[key];
    }
  }
  if (!hasExplicitVersion) {
    candidate.version = PROJECT_FILE_VERSION_V2;
    candidate.width ??= 720;
    candidate.height ??= 1280;
    candidate.durationInFrames ??= 900;
    candidate.style ??= cloneTemplateStyle('classic');
  }
  return candidate;
}

function makeFrozenSnapshot(source) {
  return deepFreeze(validateProjectV2(extractProjectObject(source)));
}

function cloneSnapshotMutable(source) {
  return validateProjectV2(extractProjectObject(source));
}

function currentSnapshotFromState(state) {
  const snapshot = {};
  for (const key of SNAPSHOT_KEYS) {
    if (state[key] !== undefined) {
      snapshot[key] = state[key];
    }
  }
  return Object.freeze(snapshot);
}

/** Creates an immutable initial V2 editor state with empty undo/redo history. */
export function createEditorV2(initial) {
  const snapshot = makeFrozenSnapshot(initial);
  return Object.freeze({
    ...snapshot,
    past: Object.freeze([]),
    future: Object.freeze([]),
  });
}

/** Extracts a fresh, mutable canonical ProjectV2 from an editor state. */
export function toProjectV2(state) {
  return cloneSnapshotMutable(state);
}

export const canUndoV2 = (state) => state.past.length > 0;
export const canRedoV2 = (state) => state.future.length > 0;

function applyNextSnapshot(state, nextCandidate) {
  const validated = validateProjectV2(nextCandidate);
  const current = currentSnapshotFromState(state);
  if (snapshotsEqual(validated, current)) {
    return state;
  }
  const frozenNext = deepFreeze(validated);
  const past = Object.freeze([...state.past, current].slice(-HISTORY_LIMIT));
  return Object.freeze({
    ...frozenNext,
    past,
    future: Object.freeze([]),
  });
}

function assertAllowedKeys(obj, allowed, context) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key) && obj[key] !== undefined) {
      throw new Error(`Thuộc tính "${key}" không hợp lệ trong ${context}.`);
    }
  }
}

function assertCueIndex(state, cueIndex) {
  if (!Number.isInteger(cueIndex) || cueIndex < 0 || cueIndex >= state.cues.length) {
    throw new Error(`Chỉ số dòng lời (${String(cueIndex)}) nằm ngoài phạm vi.`);
  }
}

function buildCommittedCandidate(state, action) {
  const base = cloneSnapshotMutable(state);
  if (action.width !== undefined) base.width = action.width;
  if (action.height !== undefined) base.height = action.height;
  if (action.durationInFrames !== undefined) base.durationInFrames = action.durationInFrames;
  if (action.cues !== undefined) base.cues = action.cues;
  if (action.style !== undefined) base.style = action.style;

  if (action.clearVideoTrack) delete base.videoTrack;
  else if (action.videoTrack !== undefined) base.videoTrack = action.videoTrack;

  if (action.clearBackgroundEffects) delete base.backgroundEffects;
  else if (action.backgroundEffects !== undefined) base.backgroundEffects = action.backgroundEffects;

  if (action.clearVideoDurationInFrames) delete base.videoDurationInFrames;
  else if (action.videoDurationInFrames !== undefined) {
    base.videoDurationInFrames = action.videoDurationInFrames;
  }

  if (action.clearSections) delete base.sections;
  else if (action.sections !== undefined) base.sections = action.sections;

  if (action.showSections === false) delete base.showSections;
  else if (action.showSections === true) base.showSections = true;

  if (action.renderRange === null) delete base.renderRange;
  else if (action.renderRange !== undefined) base.renderRange = action.renderRange;

  return base;
}

function mergeProjectStylePatch(prevStyle, patch) {
  if (!isPlainObject(patch)) {
    throw new Error('Patch ProjectStyle phải là đối tượng hợp lệ.');
  }
  assertAllowedKeys(patch, PATCH_STYLE_KEYS, 'updateProjectStyle.patch');
  const next = cloneStyle(prevStyle);

  if (patch.strategy !== undefined) next.strategy = patch.strategy;
  if (Object.hasOwn(patch, 'templateId')) {
    if (patch.templateId === undefined) delete next.templateId;
    else next.templateId = patch.templateId;
  }
  if (patch.backgroundDefaults !== undefined) {
    if (!isPlainObject(patch.backgroundDefaults)) {
      throw new Error('patch.backgroundDefaults phải là đối tượng hợp lệ.');
    }
    next.backgroundDefaults = { ...next.backgroundDefaults, ...patch.backgroundDefaults };
  }
  if (patch.typography !== undefined) {
    if (!isPlainObject(patch.typography)) {
      throw new Error('patch.typography phải là đối tượng hợp lệ.');
    }
    next.typography = { ...next.typography, ...patch.typography };
  }
  if (patch.appearance !== undefined) {
    if (!isPlainObject(patch.appearance)) {
      throw new Error('patch.appearance phải là đối tượng hợp lệ.');
    }
    next.appearance = { ...next.appearance, ...patch.appearance };
  }
  if (patch.layout !== undefined) {
    if (!isPlainObject(patch.layout)) {
      throw new Error('patch.layout phải là đối tượng hợp lệ.');
    }
    next.layout = { ...next.layout, ...patch.layout };
  }
  if (patch.stage !== undefined) {
    next.stage = resolveSlot('stage', next.stage, patch.stage).value;
  }
  if (patch.effects !== undefined) {
    if (!isPlainObject(patch.effects)) {
      throw new Error('patch.effects phải là đối tượng hợp lệ.');
    }
    assertAllowedKeys(patch.effects, PATCH_EFFECT_SLOTS, 'updateProjectStyle.patch.effects');
    for (const slotKey of ['entrance', 'exit', 'wordAnim', 'continuous']) {
      if (patch.effects[slotKey] !== undefined) {
        next.effects[slotKey] = resolveSlot(slotKey, next.effects[slotKey], patch.effects[slotKey]).value;
      }
    }
    if (Object.hasOwn(patch.effects, 'hookEntrance')) {
      const hookPatch = patch.effects.hookEntrance;
      if (hookPatch === undefined) {
        // Explicit undefined inside patch means leave current project hookEntrance unchanged
      } else {
        const resolvedHook = resolveHookEntrance(next.effects.hookEntrance, hookPatch).value;
        if (resolvedHook === undefined) delete next.effects.hookEntrance;
        else next.effects.hookEntrance = resolvedHook;
      }
    }
  }

  return validateProjectStyle(next);
}

function mergeSparseGroup(prevGroup, patchGroup) {
  if (!isPlainObject(patchGroup)) {
    throw new Error('Patch nhóm thuộc tính dòng phải là đối tượng hợp lệ.');
  }
  const merged = { ...(prevGroup ?? {}) };
  for (const [key, value] of Object.entries(patchGroup)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeSparseSlotOverride(category, prevSlot, patchSlot) {
  const validPatch = validateSlotOverride(category, patchSlot);
  if (!isPlainObject(prevSlot) || prevSlot.id !== validPatch.id) {
    return validPatch;
  }
  return validateSlotOverride(category, { ...prevSlot, ...validPatch });
}

function mergeCueOverridePatch(prevOverride, patch) {
  if (!isPlainObject(patch)) {
    throw new Error('Patch CueStyleOverride phải là đối tượng hợp lệ.');
  }
  assertAllowedKeys(patch, PATCH_OVERRIDE_KEYS, 'updateCueStyleOverride.patch');
  const next = prevOverride ? structuredClone(prevOverride) : {};

  if (Object.hasOwn(patch, 'flowParticipation')) {
    if (patch.flowParticipation === undefined) delete next.flowParticipation;
    else next.flowParticipation = patch.flowParticipation;
  }
  for (const groupKey of ['typography', 'appearance', 'layout']) {
    if (patch[groupKey] !== undefined) {
      const merged = mergeSparseGroup(next[groupKey], patch[groupKey]);
      if (merged) next[groupKey] = merged;
      else delete next[groupKey];
    }
  }
  if (patch.effects !== undefined) {
    if (!isPlainObject(patch.effects)) {
      throw new Error('patch.effects phải là đối tượng hợp lệ.');
    }
    assertAllowedKeys(patch.effects, PATCH_EFFECT_SLOTS, 'updateCueStyleOverride.patch.effects');
    const nextEffects = { ...(next.effects ?? {}) };
    for (const slotKey of ['entrance', 'exit', 'wordAnim', 'continuous']) {
      if (Object.hasOwn(patch.effects, slotKey)) {
        const val = patch.effects[slotKey];
        if (val === undefined) delete nextEffects[slotKey];
        else nextEffects[slotKey] = mergeSparseSlotOverride(slotKey, nextEffects[slotKey], val);
      }
    }
    if (Object.hasOwn(patch.effects, 'hookEntrance')) {
      const val = patch.effects.hookEntrance;
      if (val === undefined) delete nextEffects.hookEntrance;
      else if (val === null) nextEffects.hookEntrance = null;
      else nextEffects.hookEntrance = mergeSparseSlotOverride('entrance', nextEffects.hookEntrance, val);
    }
    if (Object.keys(nextEffects).length > 0) next.effects = nextEffects;
    else delete next.effects;
  }

  return validateCueStyleOverride(next);
}

function updateCueAtIndex(state, cueIndex, transformOverride) {
  assertCueIndex(state, cueIndex);
  const next = cloneSnapshotMutable(state);
  const cue = next.cues[cueIndex];
  const nextOverride = transformOverride(cue.styleOverride, cue);
  if (nextOverride && Object.keys(nextOverride).length > 0) {
    cue.styleOverride = nextOverride;
  } else {
    delete cue.styleOverride;
  }
  return applyNextSnapshot(state, next);
}

/** Pure, deterministic reducer for canonical V2 editor history (HISTORY_LIMIT = 100). */
export function editorReducerV2(state, action) {
  if (!isPlainObject(action) || typeof action.type !== 'string') {
    throw new Error('Action editor V2 không hợp lệ.');
  }

  switch (action.type) {
    case 'undo': {
      if (!state.past.length) {
        return state;
      }
      const previous = state.past.at(-1);
      const current = currentSnapshotFromState(state);
      return Object.freeze({
        ...previous,
        past: Object.freeze(state.past.slice(0, -1)),
        future: Object.freeze([current, ...state.future].slice(0, HISTORY_LIMIT)),
      });
    }
    case 'redo': {
      if (!state.future.length) {
        return state;
      }
      const [next, ...remainingFuture] = state.future;
      const current = currentSnapshotFromState(state);
      return Object.freeze({
        ...next,
        past: Object.freeze([...state.past, current].slice(-HISTORY_LIMIT)),
        future: Object.freeze(remainingFuture),
      });
    }
    case 'reset': {
      const targetSource = action.project !== undefined ? action.project : action;
      const validated = validateProjectV2(extractProjectObject(targetSource));
      const current = currentSnapshotFromState(state);
      if (snapshotsEqual(validated, current) && !canUndoV2(state) && !canRedoV2(state)) {
        return state;
      }
      return createEditorV2(validated);
    }
    case 'commit': {
      return applyNextSnapshot(state, buildCommittedCandidate(state, action));
    }
    case 'applyTemplate': {
      const next = cloneSnapshotMutable(state);
      next.style = cloneTemplateStyle(action.templateId);
      if (action.preserveLineOverrides === false) {
        for (const cue of next.cues) {
          delete cue.styleOverride;
        }
      }
      return applyNextSnapshot(state, next);
    }
    case 'resetProjectToTemplate': {
      const targetId = action.templateId ?? state.style.templateId ?? 'classic';
      const next = cloneSnapshotMutable(state);
      next.style = cloneTemplateStyle(targetId);
      return applyNextSnapshot(state, next);
    }
    case 'setProjectStyle': {
      const next = cloneSnapshotMutable(state);
      next.style = validateProjectStyle(action.style);
      return applyNextSnapshot(state, next);
    }
    case 'updateProjectStyle': {
      const next = cloneSnapshotMutable(state);
      next.style = mergeProjectStylePatch(state.style, action.patch);
      return applyNextSnapshot(state, next);
    }
    case 'setCueStyleOverride': {
      return updateCueAtIndex(state, action.cueIndex, () =>
        action.styleOverride === undefined ? undefined : validateCueStyleOverride(action.styleOverride),
      );
    }
    case 'updateCueStyleOverride': {
      return updateCueAtIndex(state, action.cueIndex, (prev) =>
        mergeCueOverridePatch(prev, action.patch),
      );
    }
    case 'resetCueOverridePath': {
      return updateCueAtIndex(state, action.cueIndex, (prev) =>
        resetOverridePath(prev, action.path),
      );
    }
    case 'resetCueStyle': {
      return updateCueAtIndex(state, action.cueIndex, () => undefined);
    }
    default:
      throw new Error(`Action editor V2 không được biết: "${action.type}".`);
  }
}

/**
 * Version-aware project loader accepting canonical V2 files directly and
 * importing validated V1 files via one-way `migrateV1ToV2` (retaining raw V1 backup).
 * Unsupported or future versions reject explicitly.
 */
export function parseAnyProjectFile(text) {
  if (typeof text !== 'string') {
    throw new Error('Dữ liệu file project phải là chuỗi JSON.');
  }
  const version = detectProjectFileVersion(text);
  if (version === PROJECT_FILE_VERSION_V2) {
    return {
      project: parseProjectFileV2(text),
      sourceVersion: 2,
      migrated: false,
      v1Snapshot: undefined,
      warnings: Object.freeze([]),
    };
  }
  const migrated = migrateV1ToV2(text);
  return {
    project: migrated.project,
    sourceVersion: 1,
    migrated: true,
    v1Snapshot: migrated.v1Snapshot,
    warnings: migrated.warnings,
  };
}
