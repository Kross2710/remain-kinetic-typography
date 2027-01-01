/**
 * Single-source-of-truth style inheritance resolver and compatibility evaluator
 * for Studio V2. Evaluates font capabilities, sparse slot overrides, and
 * render/stage/timing constraints purely from explicit resolved configuration
 * (never branching on `templateId`).
 */

import { isFontId, isFontStyle, resolveFontCapability } from './font-capabilities.mjs';
import {
  FLOW_PARTICIPATION_MODES,
  assertFiniteInRange,
  createCompleteSlot,
  isPlainObject,
  validateCompleteSlot,
  validateSlotOverride,
} from './effect-registry.mjs';
import {
  POSITION_MODES,
  SHADOW_PRESETS,
  STYLE_BOUNDS,
  TEXT_ALIGNS,
  validateHexColor,
  validateProjectStyle,
} from './style-templates.mjs';

export const DIAGNOSTIC_CODES = Object.freeze({
  WEB_MATCH_STRATEGY: 'WEB_MATCH_STRATEGY',
  FONT_ITALIC_ONLY: 'FONT_ITALIC_ONLY',
  FLOW_AUTO_PINNED: 'FLOW_AUTO_PINNED',
  TIMING_OVERRIDES_STAGE_HISTORY: 'TIMING_OVERRIDES_STAGE_HISTORY',
  STAGE_SUPERSEDES_TRAIL: 'STAGE_SUPERSEDES_TRAIL',
  INK_REQUIRES_HOOK: 'INK_REQUIRES_HOOK',
  WORD_EMPHASIS_INACTIVE: 'WORD_EMPHASIS_INACTIVE',
});

const TOP_OVERRIDE_KEYS = ['flowParticipation', 'typography', 'appearance', 'layout', 'effects'];
const TYPOGRAPHY_KEYS = [
  'font',
  'fontStyle',
  'size',
  'sizeBaseRatio',
  'letterSpacingEm',
  'lineHeight',
];
const APPEARANCE_KEYS = ['color', 'accent', 'opacity', 'shadow'];
const LAYOUT_KEYS = ['position', 'align', 'maxWidthPct', 'bottomInsetPct'];
const EFFECT_OVERRIDE_KEYS = ['entrance', 'hookEntrance', 'exit', 'wordAnim', 'continuous'];

function assertOnlyAllowedKeys(obj, allowedKeys, contextName) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key) && obj[key] !== undefined) {
      throw new Error(`Thuộc tính "${key}" không hợp lệ trong ${contextName}.`);
    }
  }
}

function pruneEmptyObject(obj) {
  return Object.keys(obj).length > 0 ? obj : undefined;
}

function validatePartialTypography(input) {
  if (!isPlainObject(input)) {
    throw new Error('Override typography không hợp lệ.');
  }
  assertOnlyAllowedKeys(input, TYPOGRAPHY_KEYS, 'CueStyleOverride.typography');
  const next = {};
  if (input.font !== undefined) {
    if (!isFontId(input.font)) {
      throw new Error(`Font override không hợp lệ: "${String(input.font)}".`);
    }
    next.font = input.font;
  }
  if (input.fontStyle !== undefined) {
    if (!isFontStyle(input.fontStyle)) {
      throw new Error(`FontStyle override không hợp lệ: "${String(input.fontStyle)}".`);
    }
    next.fontStyle = input.fontStyle;
  }
  for (const key of ['size', 'sizeBaseRatio', 'letterSpacingEm', 'lineHeight']) {
    if (input[key] !== undefined) {
      const { min, max } = STYLE_BOUNDS[key];
      next[key] = assertFiniteInRange(input[key], min, max, `styleOverride.typography.${key}`);
    }
  }
  return pruneEmptyObject(next);
}

function validatePartialAppearance(input) {
  if (!isPlainObject(input)) {
    throw new Error('Override appearance không hợp lệ.');
  }
  assertOnlyAllowedKeys(input, APPEARANCE_KEYS, 'CueStyleOverride.appearance');
  const next = {};
  if (input.color !== undefined) {
    next.color = validateHexColor(input.color, 'styleOverride.appearance.color');
  }
  if (input.accent !== undefined) {
    next.accent = validateHexColor(input.accent, 'styleOverride.appearance.accent');
  }
  if (input.opacity !== undefined) {
    next.opacity = assertFiniteInRange(
      input.opacity,
      STYLE_BOUNDS.opacity.min,
      STYLE_BOUNDS.opacity.max,
      'styleOverride.appearance.opacity',
    );
  }
  if (input.shadow !== undefined) {
    if (!SHADOW_PRESETS.includes(input.shadow)) {
      throw new Error(`Kiểu đổ bóng override không hợp lệ: "${String(input.shadow)}".`);
    }
    next.shadow = input.shadow;
  }
  return pruneEmptyObject(next);
}

function validatePartialLayout(input) {
  if (!isPlainObject(input)) {
    throw new Error('Override layout không hợp lệ.');
  }
  assertOnlyAllowedKeys(input, LAYOUT_KEYS, 'CueStyleOverride.layout');
  const next = {};
  if (input.position !== undefined) {
    if (!POSITION_MODES.includes(input.position)) {
      throw new Error(`Vị trí override không hợp lệ: "${String(input.position)}".`);
    }
    next.position = input.position;
  }
  if (input.align !== undefined) {
    if (!TEXT_ALIGNS.includes(input.align)) {
      throw new Error(`Căn lề override không hợp lệ: "${String(input.align)}".`);
    }
    next.align = input.align;
  }
  for (const key of ['maxWidthPct', 'bottomInsetPct']) {
    if (input[key] !== undefined) {
      const { min, max } = STYLE_BOUNDS[key];
      next[key] = assertFiniteInRange(input[key], min, max, `styleOverride.layout.${key}`);
    }
  }
  return pruneEmptyObject(next);
}

function validatePartialEffects(input) {
  if (!isPlainObject(input)) {
    throw new Error('Override effects không hợp lệ.');
  }
  assertOnlyAllowedKeys(input, EFFECT_OVERRIDE_KEYS, 'CueStyleOverride.effects');
  const next = {};
  if (input.entrance !== undefined) {
    next.entrance = validateSlotOverride('entrance', input.entrance);
  }
  if (input.hookEntrance === null) {
    next.hookEntrance = null;
  } else if (input.hookEntrance !== undefined) {
    next.hookEntrance = validateSlotOverride('entrance', input.hookEntrance);
  }
  if (input.exit !== undefined) {
    next.exit = validateSlotOverride('exit', input.exit);
  }
  if (input.wordAnim !== undefined) {
    next.wordAnim = validateSlotOverride('wordAnim', input.wordAnim);
  }
  if (input.continuous !== undefined) {
    next.continuous = validateSlotOverride('continuous', input.continuous);
  }
  return pruneEmptyObject(next);
}

/**
 * Validates and normalizes a sparse CueStyleOverride without mutating input.
 * Returns `undefined` when input is `undefined`. Rejects unknown fields,
 * project-only fields (`stage`, `strategy`, `backgroundDefaults`), and invalid params.
 */
export function validateCueStyleOverride(override) {
  if (override === undefined) {
    return undefined;
  }
  if (!isPlainObject(override)) {
    throw new Error('CueStyleOverride phải là một đối tượng hợp lệ.');
  }
  assertOnlyAllowedKeys(override, TOP_OVERRIDE_KEYS, 'CueStyleOverride');
  const next = {};
  if (override.flowParticipation !== undefined) {
    if (!FLOW_PARTICIPATION_MODES.includes(override.flowParticipation)) {
      throw new Error(
        `flowParticipation không hợp lệ: "${String(override.flowParticipation)}".`,
      );
    }
    next.flowParticipation = override.flowParticipation;
  }
  const typography =
    override.typography !== undefined ? validatePartialTypography(override.typography) : undefined;
  if (typography) {
    next.typography = typography;
  }
  const appearance =
    override.appearance !== undefined ? validatePartialAppearance(override.appearance) : undefined;
  if (appearance) {
    next.appearance = appearance;
  }
  const layout =
    override.layout !== undefined ? validatePartialLayout(override.layout) : undefined;
  if (layout) {
    next.layout = layout;
  }
  const effects =
    override.effects !== undefined ? validatePartialEffects(override.effects) : undefined;
  if (effects) {
    next.effects = effects;
  }
  return next;
}

/**
 * Resolves a single slot (`projectSlot` + optional sparse `overrideSlot`).
 * - `undefined`: inherits `projectSlot`.
 * - matching `id`: merges override params into `projectSlot` (same-ID partial merge).
 * - different `id`: atomically builds a fresh complete slot from registry defaults
 *   and override params so stale params from `projectSlot` never leak across IDs.
 */
export function resolveSlot(category, projectSlot, overrideSlot) {
  const validProject = validateCompleteSlot(category, projectSlot);
  if (overrideSlot === undefined) {
    return {
      value: { ...validProject },
      source: 'inherited',
    };
  }
  const validOverride = validateSlotOverride(category, overrideSlot);
  if (validOverride.id !== validProject.id) {
    return {
      value: createCompleteSlot(category, validOverride.id, validOverride),
      source: 'replaced',
    };
  }
  return {
    value: validateCompleteSlot(category, { ...validProject, ...validOverride }),
    source: 'overridden',
  };
}

/**
 * Resolves the optional `hookEntrance` slot:
 * - `undefined`: inherits `projectHookSlot` (`undefined` if unconfigured).
 * - `null`: removes inherited hook-specific entrance so hook cues fall back to
 *   `effects.entrance` (`value: undefined, source: 'disabled'`).
 * - `{ id: 'none' }`: explicitly runs NO entrance on hook cues (`value: { id: 'none' }`).
 * - other `EntranceSlotOverride`: resolves via `resolveSlot('entrance', ...)`.
 */
export function resolveHookEntrance(projectHookSlot, overrideHookSlot) {
  const validProject =
    projectHookSlot !== undefined
      ? validateCompleteSlot('entrance', projectHookSlot)
      : undefined;

  if (overrideHookSlot === undefined) {
    return {
      value: validProject ? { ...validProject } : undefined,
      source: 'inherited',
    };
  }
  if (overrideHookSlot === null) {
    return {
      value: undefined,
      source: 'disabled',
    };
  }
  const validOverride = validateSlotOverride('entrance', overrideHookSlot);
  if (validProject === undefined && validOverride.id === 'none') {
    return {
      value: { id: 'none' },
      source: 'replaced',
    };
  }
  return resolveSlot('entrance', validProject ?? { id: 'none' }, validOverride);
}

function mergeGroup(projectGroup, overrideGroup, keys) {
  const value = {};
  const ownership = {};
  for (const key of keys) {
    const hasOverride = overrideGroup !== undefined && overrideGroup[key] !== undefined;
    value[key] = hasOverride ? overrideGroup[key] : projectGroup[key];
    ownership[key] = hasOverride ? 'overridden' : 'inherited';
  }
  return { value, ownership };
}

function hasExplicitWordEmphasis(cue, context) {
  if (context.cueHasEmphasis !== undefined) {
    return Boolean(context.cueHasEmphasis);
  }
  return Array.isArray(cue?.words) && cue.words.some((word) => word?.emphasis === true);
}

/**
 * Resolves effective style, per-field ownership map, compatibility flags, and
 * Inspector/renderer diagnostics for one cue. Never inspects `templateId`.
 */
export function resolveCueStyle(projectStyle, cue = {}, context = {}) {
  const base = validateProjectStyle(projectStyle);
  const override = validateCueStyleOverride(cue?.styleOverride) ?? {};

  const typography = mergeGroup(base.typography, override.typography, TYPOGRAPHY_KEYS);
  const appearance = mergeGroup(base.appearance, override.appearance, APPEARANCE_KEYS);
  const layout = mergeGroup(base.layout, override.layout, LAYOUT_KEYS);

  const entranceRes = resolveSlot('entrance', base.effects.entrance, override.effects?.entrance);
  const hookRes = resolveHookEntrance(base.effects.hookEntrance, override.effects?.hookEntrance);
  const exitRes = resolveSlot('exit', base.effects.exit, override.effects?.exit);
  const wordAnimRes = resolveSlot('wordAnim', base.effects.wordAnim, override.effects?.wordAnim);
  const continuousRes = resolveSlot(
    'continuous',
    base.effects.continuous,
    override.effects?.continuous,
  );

  const flowParticipation = override.flowParticipation ?? 'auto';
  const flowOwnership = override.flowParticipation !== undefined ? 'overridden' : 'inherited';

  const resolvedEffects = {
    entrance: entranceRes.value,
    exit: exitRes.value,
    wordAnim: wordAnimRes.value,
    continuous: continuousRes.value,
  };
  if (hookRes.value !== undefined) {
    resolvedEffects.hookEntrance = hookRes.value;
  }

  const resolved = {
    strategy: base.strategy,
    ...(base.templateId !== undefined ? { templateId: base.templateId } : {}),
    backgroundDefaults: { ...base.backgroundDefaults },
    typography: typography.value,
    appearance: appearance.value,
    layout: layout.value,
    stage: { ...base.stage },
    effects: resolvedEffects,
    flowParticipation,
  };

  const ownership = {
    flowParticipation: flowOwnership,
    typography: typography.ownership,
    appearance: appearance.ownership,
    layout: layout.ownership,
    effects: {
      entrance: entranceRes.source,
      hookEntrance: hookRes.source,
      exit: exitRes.source,
      wordAnim: wordAnimRes.source,
      continuous: continuousRes.source,
    },
  };

  const effectiveFont = resolveFontCapability(resolved.typography.font, resolved.typography.fontStyle);
  const diagnostics = [];

  if (resolved.strategy === 'web-match') {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.WEB_MATCH_STRATEGY,
        severity: 'info',
        field: 'strategy',
        message: 'Đang dùng chế độ Web Match (iframe); tùy chỉnh chữ native vẫn được giữ nguyên.',
      }),
    );

    const hookEntranceApplied = Boolean(
      cue?.hook && resolved.effects.hookEntrance !== undefined,
    );
    const effectiveEntrance = hookEntranceApplied
      ? { ...resolved.effects.hookEntrance }
      : { ...resolved.effects.entrance };

    return {
      resolved,
      ownership,
      effective: {
        strategy: resolved.strategy,
        nativeActive: false,
        font: effectiveFont,
        stage: resolved.stage.id,
        pinnedOutsideFlow: false,
        participatesInStageHistory: false,
        hookEntranceApplied,
        entrance: effectiveEntrance,
        exit: { ...resolved.effects.exit },
        wordAnim: { ...resolved.effects.wordAnim },
        continuous: { ...resolved.effects.continuous },
        background: { ...resolved.backgroundDefaults },
      },
      diagnostics: Object.freeze(diagnostics),
    };
  }

  if (effectiveFont.diagnostic) {
    diagnostics.push(effectiveFont.diagnostic);
  }

  const explicitSongTiming = Boolean(context.explicitSongTiming || cue?.timing);
  const effectiveStage =
    explicitSongTiming && resolved.stage.id === 'whisper-stack' ? 'single' : resolved.stage.id;

  if (explicitSongTiming && resolved.stage.id === 'whisper-stack') {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.TIMING_OVERRIDES_STAGE_HISTORY,
        severity: 'warning',
        field: 'stage',
        message:
          'Nhịp câu tự chỉnh đang bật nên sân khấu Whisper Stack lùi về hiển thị từng câu đơn.',
      }),
    );
  }

  const autoPinnedByLayoutOrPerspective =
    resolved.stage.id === 'lyric-flow' &&
    (resolved.layout.position === 'bottom' || Boolean(cue?.perspective));
  const pinnedOutsideFlow =
    resolved.stage.id === 'lyric-flow' &&
    (autoPinnedByLayoutOrPerspective || resolved.flowParticipation === 'pinned');

  if (autoPinnedByLayoutOrPerspective) {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.FLOW_AUTO_PINNED,
        severity: 'constraint',
        field: cue?.perspective ? 'perspective' : 'layout.position',
        message:
          'Câu có đặt ở đáy khung hoặc biến dạng 3D nên tự động ghim ngoài cột cuộn Lyric Flow.',
      }),
    );
  }

  const hookEntranceApplied = Boolean(
    cue?.hook && resolved.effects.hookEntrance !== undefined,
  );
  const effectiveEntrance = hookEntranceApplied
    ? { ...resolved.effects.hookEntrance }
    : { ...resolved.effects.entrance };

  if (!cue?.hook && effectiveEntrance.id === 'ink-reveal') {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.INK_REQUIRES_HOOK,
        severity: 'warning',
        field: 'effects.entrance',
        fixAction: 'mark-cue-hook',
        message: 'Hiệu ứng thấm mực (ink-reveal) chỉ kích hoạt trên câu được đánh dấu Hook.',
      }),
    );
  }

  const trailSuperseded =
    resolved.effects.exit.id === 'aurora-trail' &&
    (effectiveStage !== 'single' || explicitSongTiming);
  const effectiveExit = trailSuperseded ? { id: 'none' } : { ...resolved.effects.exit };

  if (trailSuperseded) {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.STAGE_SUPERSEDES_TRAIL,
        severity: 'warning',
        field: 'effects.exit',
        message:
          'Hiệu ứng đuôi chữ Aurora Trail chỉ hoạt động ở sân khấu Single Line không chỉnh timing từng câu.',
      }),
    );
  }

  if (
    hasExplicitWordEmphasis(cue, context) &&
    resolved.effects.wordAnim.id === 'none'
  ) {
    diagnostics.push(
      Object.freeze({
        code: DIAGNOSTIC_CODES.WORD_EMPHASIS_INACTIVE,
        severity: 'warning',
        field: 'effects.wordAnim',
        message: 'Câu có đánh dấu nhấn từ nhưng hiệu ứng từng từ đang tắt (none).',
      }),
    );
  }

  const participatesInStageHistory =
    effectiveStage === 'lyric-flow'
      ? resolved.flowParticipation !== 'pinned' && resolved.layout.position !== 'bottom'
      : effectiveStage === 'whisper-stack'
        ? resolved.flowParticipation !== 'pinned' && effectiveExit.id !== 'fade-out'
        : false;

  return {
    resolved,
    ownership,
    effective: {
      strategy: resolved.strategy,
      nativeActive: true,
      font: effectiveFont,
      stage: effectiveStage,
      pinnedOutsideFlow,
      participatesInStageHistory,
      hookEntranceApplied,
      entrance: effectiveEntrance,
      exit: effectiveExit,
      wordAnim: { ...resolved.effects.wordAnim },
      continuous: { ...resolved.effects.continuous },
      background: { ...resolved.backgroundDefaults },
    },
    diagnostics: Object.freeze(diagnostics),
  };
}

function diffGroup(projectGroup, targetGroup, keys, caseInsensitiveKeys = []) {
  const diff = {};
  for (const key of keys) {
    const a = projectGroup[key];
    const b = targetGroup[key];
    const equal = caseInsensitiveKeys.includes(key)
      ? String(a).toLowerCase() === String(b).toLowerCase()
      : a === b;
    if (!equal) {
      diff[key] = b;
    }
  }
  return pruneEmptyObject(diff);
}

function diffRegularSlot(projectSlot, targetSlot) {
  if (targetSlot.id !== projectSlot.id) {
    return { ...targetSlot };
  }
  const changed = {};
  for (const key of Object.keys(targetSlot)) {
    if (key !== 'id' && targetSlot[key] !== projectSlot[key]) {
      changed[key] = targetSlot[key];
    }
  }
  return Object.keys(changed).length > 0 ? { id: targetSlot.id, ...changed } : undefined;
}

function diffHookSlot(projectHook, targetHook) {
  if (projectHook === undefined && targetHook === undefined) {
    return undefined;
  }
  if (projectHook !== undefined && targetHook === undefined) {
    return null;
  }
  if (projectHook === undefined && targetHook !== undefined) {
    return { ...targetHook };
  }
  return diffRegularSlot(projectHook, targetHook);
}

/**
 * Computes a minimal sparse `CueStyleOverride` representing `targetStyle`
 * relative to `projectStyle`. Returns `undefined` if all overridable fields match.
 */
export function diffStyleToOverride(projectStyle, targetStyle, options = {}) {
  const base = validateProjectStyle(projectStyle);
  const target = validateProjectStyle(targetStyle);
  const next = {};

  if (options.flowParticipation !== undefined) {
    if (!FLOW_PARTICIPATION_MODES.includes(options.flowParticipation)) {
      throw new Error(
        `flowParticipation không hợp lệ: "${String(options.flowParticipation)}".`,
      );
    }
    if (options.flowParticipation !== 'auto') {
      next.flowParticipation = options.flowParticipation;
    }
  }

  const typography = diffGroup(base.typography, target.typography, TYPOGRAPHY_KEYS);
  if (typography) {
    next.typography = typography;
  }
  const appearance = diffGroup(base.appearance, target.appearance, APPEARANCE_KEYS, [
    'color',
    'accent',
  ]);
  if (appearance) {
    next.appearance = appearance;
  }
  const layout = diffGroup(base.layout, target.layout, LAYOUT_KEYS);
  if (layout) {
    next.layout = layout;
  }

  const effects = {};
  const entrance = diffRegularSlot(base.effects.entrance, target.effects.entrance);
  if (entrance) {
    effects.entrance = entrance;
  }
  const hookEntrance = diffHookSlot(base.effects.hookEntrance, target.effects.hookEntrance);
  if (hookEntrance !== undefined) {
    effects.hookEntrance = hookEntrance;
  }
  const exit = diffRegularSlot(base.effects.exit, target.effects.exit);
  if (exit) {
    effects.exit = exit;
  }
  const wordAnim = diffRegularSlot(base.effects.wordAnim, target.effects.wordAnim);
  if (wordAnim) {
    effects.wordAnim = wordAnim;
  }
  const continuous = diffRegularSlot(base.effects.continuous, target.effects.continuous);
  if (continuous) {
    effects.continuous = continuous;
  }
  if (Object.keys(effects).length > 0) {
    next.effects = effects;
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Removes one field, section, slot, or slot parameter at `path` from a
 * `CueStyleOverride` without mutating the input, pruning empty parent objects
 * and returning `undefined` when nothing remains.
 */
export function resetOverridePath(override, path) {
  if (override === undefined) {
    return undefined;
  }
  const segments = Array.isArray(path)
    ? path
    : typeof path === 'string' && path.length > 0
      ? path.split('.')
      : [];
  if (segments.length === 0 || (segments.length === 1 && segments[0] === '*')) {
    return undefined;
  }

  const cloned = validateCueStyleOverride(override);
  if (!cloned || Object.keys(cloned).length === 0) {
    return undefined;
  }

  const [head, middle, tail] = segments;
  if (!TOP_OVERRIDE_KEYS.includes(head)) {
    throw new Error(`Đường dẫn reset override không hợp lệ: "${segments.join('.')}".`);
  }
  if (segments.length > 3) {
    throw new Error(`Đường dẫn reset override quá sâu: "${segments.join('.')}".`);
  }

  if (segments.length === 1) {
    delete cloned[head];
    return Object.keys(cloned).length > 0 ? cloned : undefined;
  }

  const group = cloned[head];
  if (!isPlainObject(group)) {
    return Object.keys(cloned).length > 0 ? cloned : undefined;
  }

  if (segments.length === 2) {
    delete group[middle];
  } else {
    if (head !== 'effects' || !EFFECT_OVERRIDE_KEYS.includes(middle)) {
      throw new Error(`Đường dẫn reset override không hợp lệ: "${segments.join('.')}".`);
    }
    const slot = group[middle];
    if (isPlainObject(slot) && tail !== 'id') {
      delete slot[tail];
    }
  }

  if (Object.keys(group).length === 0) {
    delete cloned[head];
  }
  return Object.keys(cloned).length > 0 ? cloned : undefined;
}
