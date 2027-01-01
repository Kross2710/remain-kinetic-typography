/**
 * Typed effect registry, numeric parameter bounds, channel ownership metadata,
 * and complete-vs-sparse slot validators for REMAIN Studio V2.
 */

export const EFFECT_CATEGORIES = Object.freeze([
  'stage',
  'entrance',
  'exit',
  'wordAnim',
  'continuous',
]);

export const RENDER_STRATEGIES = Object.freeze(['native', 'web-match']);

export const FLOW_PARTICIPATION_MODES = Object.freeze(['auto', 'pinned']);

export const KARAOKE_EMPHASIS_TIMINGS = Object.freeze(['active', 'always']);

/** Deeply freezes plain objects and arrays used as immutable definitions. */
export function deepFreeze(value) {
  if (!value || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

/** Returns true for non-null, non-array plain objects. */
export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Validates that a value is a finite number within [min, max]. */
export function assertFiniteInRange(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(
      `Giá trị "${label}" không hợp lệ (cần số thực trong [${min}, ${max}], nhận ${String(value)}).`,
    );
  }
  return value;
}

export const DEFAULT_BACKGROUND_CONFIG = Object.freeze({
  implicitShade: true,
  implicitWhisperAtmosphere: false,
});

/** Validates explicit background defaults (replaces implicit template-name behavior). */
export function validateBackgroundDefaults(input) {
  if (!isPlainObject(input)) {
    throw new Error('Thiết lập nền (backgroundDefaults) phải là một đối tượng hợp lệ.');
  }
  for (const key of Object.keys(input)) {
    if (key !== 'implicitShade' && key !== 'implicitWhisperAtmosphere') {
      throw new Error(`Thuộc tính backgroundDefaults không hợp lệ: "${key}".`);
    }
  }
  if (typeof input.implicitShade !== 'boolean') {
    throw new Error('backgroundDefaults.implicitShade phải là boolean.');
  }
  if (typeof input.implicitWhisperAtmosphere !== 'boolean') {
    throw new Error('backgroundDefaults.implicitWhisperAtmosphere phải là boolean.');
  }
  return {
    implicitShade: input.implicitShade,
    implicitWhisperAtmosphere: input.implicitWhisperAtmosphere,
  };
}

const DURATION_BOUNDS = Object.freeze({ min: 0.05, max: 2 });
const STAGGER_BOUNDS = Object.freeze({ min: 0, max: 0.2 });
const DRIFT_AMOUNT_BOUNDS = Object.freeze({ min: -0.35, max: 0.35 });

function defineEffect({
  id,
  category,
  scope,
  label,
  defaultParams = {},
  paramBounds = {},
  defaultNormalizedParams = [],
  ownedChannels = [],
  strategies = ['native'],
  compatibility = {},
}) {
  return {
    id,
    category,
    scope,
    strategies,
    defaultParams,
    paramBounds,
    defaultNormalizedParams,
    ownedChannels,
    compatibility: {
      requiresHook: Boolean(compatibility.requiresHook),
      requiresNoExplicitTiming: Boolean(compatibility.requiresNoExplicitTiming),
      ...(compatibility.allowedStages ? { allowedStages: compatibility.allowedStages } : {}),
      diagnosticCodes: compatibility.diagnosticCodes ?? [],
    },
    label,
  };
}

export const EFFECT_REGISTRY = deepFreeze({
  stage: {
    single: defineEffect({
      id: 'single',
      category: 'stage',
      scope: 'project',
      ownedChannels: ['stage-mode'],
      label: 'Single Line · Từng câu đơn',
    }),
    'whisper-stack': defineEffect({
      id: 'whisper-stack',
      category: 'stage',
      scope: 'project',
      ownedChannels: ['stage-mode', 'line-stack', 'line-blur'],
      compatibility: {
        requiresNoExplicitTiming: true,
        diagnosticCodes: ['TIMING_OVERRIDES_STAGE_HISTORY'],
      },
      label: 'Whisper Stack · Chồng câu thì thầm',
    }),
    'lyric-flow': defineEffect({
      id: 'lyric-flow',
      category: 'stage',
      scope: 'project',
      ownedChannels: ['stage-mode', 'column-scroll', 'line-history'],
      compatibility: {
        diagnosticCodes: ['FLOW_AUTO_PINNED'],
      },
      label: 'Lyric Flow · Cuộn cột lời',
    }),
  },
  entrance: {
    none: defineEffect({
      id: 'none',
      category: 'entrance',
      scope: 'line',
      ownedChannels: [],
      label: 'None · Không vào',
    }),
    'classic-rise': defineEffect({
      id: 'classic-rise',
      category: 'entrance',
      scope: 'line',
      defaultParams: { duration: 0.28, stagger: 0 },
      paramBounds: { duration: DURATION_BOUNDS, stagger: STAGGER_BOUNDS },
      ownedChannels: ['word-translateY', 'word-clip'],
      label: 'Classic Rise · Trồi rõ chữ',
    }),
    'aurora-rise': defineEffect({
      id: 'aurora-rise',
      category: 'entrance',
      scope: 'line',
      defaultParams: { duration: 0.65, stagger: 0.045 },
      paramBounds: { duration: DURATION_BOUNDS, stagger: STAGGER_BOUNDS },
      ownedChannels: ['word-translateY', 'word-opacity', 'word-blur', 'line-translateY', 'word-clip'],
      label: 'Aurora Rise · Lên mượt có sương',
    }),
    'whisper-rise': defineEffect({
      id: 'whisper-rise',
      category: 'entrance',
      scope: 'line',
      defaultParams: { duration: 0.52, stagger: 0.025 },
      paramBounds: { duration: DURATION_BOUNDS, stagger: STAGGER_BOUNDS },
      ownedChannels: ['word-translateY', 'word-opacity', 'word-blur'],
      label: 'Whisper Rise · Lời thì thầm',
    }),
    'whisper-grapheme': defineEffect({
      id: 'whisper-grapheme',
      category: 'entrance',
      scope: 'line',
      defaultParams: { duration: 0.52 },
      paramBounds: { duration: DURATION_BOUNDS },
      ownedChannels: ['grapheme-opacity', 'grapheme-blur'],
      label: 'Whisper Grapheme · Từng ký tự thì thầm',
    }),
    'web-entry': defineEffect({
      id: 'web-entry',
      category: 'entrance',
      scope: 'line',
      ownedChannels: ['line-opacity', 'line-blur', 'line-translateY', 'line-scale', 'word-translateY'],
      label: 'Web Entry · Trồi và thu phóng',
    }),
    'ink-reveal': defineEffect({
      id: 'ink-reveal',
      category: 'entrance',
      scope: 'line',
      ownedChannels: ['grapheme-opacity', 'grapheme-blur'],
      compatibility: {
        requiresHook: true,
        diagnosticCodes: ['INK_REQUIRES_HOOK'],
      },
      label: 'Ink Reveal · Chữ thấm mực (Hook)',
    }),
    'fade-in': defineEffect({
      id: 'fade-in',
      category: 'entrance',
      scope: 'line',
      defaultParams: { duration: 0.4 },
      paramBounds: { duration: DURATION_BOUNDS },
      ownedChannels: ['line-opacity'],
      label: 'Fade In · Hiện dần điện ảnh',
    }),
  },
  exit: {
    none: defineEffect({
      id: 'none',
      category: 'exit',
      scope: 'line',
      ownedChannels: [],
      label: 'None · Tắt thoát',
    }),
    'fade-out': defineEffect({
      id: 'fade-out',
      category: 'exit',
      scope: 'line',
      defaultParams: { duration: 0.4 },
      paramBounds: { duration: DURATION_BOUNDS },
      ownedChannels: ['line-opacity'],
      label: 'Fade Out · Mờ dần cuối câu',
    }),
    'aurora-trail': defineEffect({
      id: 'aurora-trail',
      category: 'exit',
      scope: 'line',
      defaultParams: { duration: 0.9 },
      paramBounds: { duration: DURATION_BOUNDS },
      ownedChannels: ['line-opacity', 'line-blur', 'line-translateY', 'line-scale'],
      compatibility: {
        allowedStages: ['single'],
        requiresNoExplicitTiming: true,
        diagnosticCodes: ['STAGE_SUPERSEDES_TRAIL'],
      },
      label: 'Aurora Trail · Đuôi chữ tan dần',
    }),
  },
  wordAnim: {
    none: defineEffect({
      id: 'none',
      category: 'wordAnim',
      scope: 'line',
      ownedChannels: [],
      compatibility: {
        diagnosticCodes: ['WORD_EMPHASIS_INACTIVE'],
      },
      label: 'None · Không nhấn từ',
    }),
    'classic-snap': defineEffect({
      id: 'classic-snap',
      category: 'wordAnim',
      scope: 'line',
      ownedChannels: ['word-color', 'word-opacity', 'word-weight'],
      label: 'Classic Snap · Sáng dứt từng từ',
    }),
    'aurora-smooth': defineEffect({
      id: 'aurora-smooth',
      category: 'wordAnim',
      scope: 'line',
      ownedChannels: ['word-color', 'word-opacity', 'word-weight'],
      label: 'Aurora Smooth · Sáng mượt theo nhịp',
    }),
    'whisper-soft': defineEffect({
      id: 'whisper-soft',
      category: 'wordAnim',
      scope: 'line',
      ownedChannels: ['word-color', 'word-opacity', 'word-weight'],
      label: 'Whisper Soft · Sáng dịu nhấn mạnh',
    }),
    'karaoke-wipe': defineEffect({
      id: 'karaoke-wipe',
      category: 'wordAnim',
      scope: 'line',
      defaultParams: { emphasisTiming: 'active' },
      paramBounds: {
        emphasisTiming: { values: KARAOKE_EMPHASIS_TIMINGS },
      },
      defaultNormalizedParams: ['emphasisTiming'],
      ownedChannels: ['grapheme-color'],
      label: 'Karaoke Wipe · Sáng từng ký tự',
    }),
  },
  continuous: {
    none: defineEffect({
      id: 'none',
      category: 'continuous',
      scope: 'line',
      ownedChannels: [],
      label: 'None · Đứng yên',
    }),
    'hold-drift': defineEffect({
      id: 'hold-drift',
      category: 'continuous',
      scope: 'line',
      defaultParams: { amountEm: -0.18 },
      paramBounds: { amountEm: DRIFT_AMOUNT_BOUNDS },
      ownedChannels: ['line-translateY'],
      label: 'Hold Drift · Trôi nhẹ khi giữ',
    }),
    'whisper-drift': defineEffect({
      id: 'whisper-drift',
      category: 'continuous',
      scope: 'line',
      defaultParams: { amountEm: -0.16 },
      paramBounds: { amountEm: DRIFT_AMOUNT_BOUNDS },
      ownedChannels: ['line-translateY'],
      label: 'Whisper Drift · Trôi lên thì thầm',
    }),
  },
});

function assertValidCategory(category) {
  if (typeof category !== 'string' || !Object.hasOwn(EFFECT_REGISTRY, category)) {
    throw new Error(`Danh mục hiệu ứng không hợp lệ: "${String(category)}".`);
  }
  return category;
}

/** Type guard for effect category names. */
export function isEffectCategory(value) {
  return typeof value === 'string' && Object.hasOwn(EFFECT_REGISTRY, value);
}

/** Type guard for render strategy values. */
export function isRenderStrategy(value) {
  return value === 'native' || value === 'web-match';
}

/** Looks up the frozen definition for `(category, id)`, throwing if unknown. */
export function getEffectDefinition(category, id) {
  const validCategory = assertValidCategory(category);
  const group = EFFECT_REGISTRY[validCategory];
  if (typeof id !== 'string' || !Object.hasOwn(group, id)) {
    throw new Error(`Hiệu ứng "${String(id)}" không tồn tại trong nhóm "${validCategory}".`);
  }
  return group[id];
}

/** Lists frozen definitions belonging to a category. */
export function listCategoryEffects(category) {
  const validCategory = assertValidCategory(category);
  return Object.freeze(Object.values(EFFECT_REGISTRY[validCategory]));
}

function validateDefinedParams(def, params, rejectUnknownKeys) {
  const validated = {};
  if (params === undefined) {
    return validated;
  }
  if (!isPlainObject(params)) {
    throw new Error(`Tham số hiệu ứng "${def.id}" phải là đối tượng hợp lệ.`);
  }
  for (const [key, value] of Object.entries(params)) {
    if (key === 'id') {
      continue;
    }
    if (!Object.hasOwn(def.paramBounds, key)) {
      if (rejectUnknownKeys && value !== undefined) {
        throw new Error(
          `Tham số "${key}" không hợp lệ cho hiệu ứng "${def.id}" trong nhóm "${def.category}".`,
        );
      }
      continue;
    }
    if (value === undefined) {
      continue;
    }
    const constraint = def.paramBounds[key];
    if (Array.isArray(constraint.values)) {
      if (typeof value !== 'string' || !constraint.values.includes(value)) {
        throw new Error(
          `Giá trị "${def.id}.${key}" không hợp lệ (chấp nhận ${constraint.values.join(', ')}, nhận ${String(value)}).`,
        );
      }
      validated[key] = value;
    } else {
      const { min, max } = constraint;
      validated[key] = assertFiniteInRange(value, min, max, `${def.id}.${key}`);
    }
  }
  return validated;
}

/**
 * Constructs a complete validated slot object for `category` and `id`, merging
 * registry default parameters with optional validated parameter overrides and
 * rejecting unknown keys or out-of-bounds numbers.
 */
export function createCompleteSlot(category, id, params) {
  const def = getEffectDefinition(category, id);
  const overrides = validateDefinedParams(def, params, true);
  return {
    id: def.id,
    ...def.defaultParams,
    ...overrides,
  };
}

/**
 * Builds a complete validated slot from an input `{ id, ...partialParams }`,
 * rejecting unknown keys and filling missing parameters from defaults.
 */
export function buildCompleteSlot(category, input) {
  if (!isPlainObject(input) || typeof input.id !== 'string') {
    throw new Error(`Slot trong nhóm "${String(category)}" phải có thuộc tính "id" hợp lệ.`);
  }
  return createCompleteSlot(category, input.id, input);
}

/**
 * Validates that `slot` is a complete slot containing its `id` and every
 * required parameter within bounds, with no foreign keys.
 */
export function validateCompleteSlot(category, slot) {
  if (!isPlainObject(slot) || typeof slot.id !== 'string') {
    throw new Error(`Slot hoàn chỉnh trong nhóm "${String(category)}" phải có "id" hợp lệ.`);
  }
  const def = getEffectDefinition(category, slot.id);
  const validated = validateDefinedParams(def, slot, true);
  for (const requiredKey of Object.keys(def.defaultParams)) {
    if (!Object.hasOwn(validated, requiredKey)) {
      if (def.defaultNormalizedParams?.includes(requiredKey)) {
        validated[requiredKey] = def.defaultParams[requiredKey];
        continue;
      }
      throw new Error(
        `Slot hoàn chỉnh "${def.id}" thiếu tham số bắt buộc "${requiredKey}".`,
      );
    }
  }
  return {
    id: def.id,
    ...validated,
  };
}

/**
 * Validates a sparse slot override `{ id, ...partialParams }` strictly against
 * the schema of `input.id`, preserving omitted parameters and rejecting any
 * incompatible parameters from other effects.
 */
export function validateSlotOverride(category, input) {
  if (!isPlainObject(input) || typeof input.id !== 'string') {
    throw new Error(`Override hiệu ứng nhóm "${String(category)}" phải có "id" hợp lệ.`);
  }
  const def = getEffectDefinition(category, input.id);
  const validated = validateDefinedParams(def, input, true);
  return {
    id: def.id,
    ...validated,
  };
}
