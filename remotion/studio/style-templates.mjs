/**
 * Initial editable style templates and ProjectStyle validation for Studio V2.
 * Each template initializes explicit composable fields including backgroundDefaults
 * so `templateId` remains pure metadata and never drives rendering branches.
 */

import { FONT_CAPABILITIES, FONT_STYLES, isFontId, isFontStyle } from './font-capabilities.mjs';
import {
  DEFAULT_BACKGROUND_CONFIG,
  assertFiniteInRange,
  createCompleteSlot,
  deepFreeze,
  isPlainObject,
  isRenderStrategy,
  validateBackgroundDefaults,
  validateCompleteSlot,
} from './effect-registry.mjs';

export const TEMPLATE_IDS = Object.freeze([
  'classic',
  'aurora',
  'whisper',
  'indie-rnb',
  'hk97',
  'web-match',
]);

export const TEMPLATE_LABELS = Object.freeze({
  classic: 'Classic · kiểu cũ',
  aurora: 'Aurora · chữ lên theo nhịp',
  whisper: 'Whisper · lời thì thầm',
  'web-match': 'Web Match',
  'indie-rnb': 'Indie R&B · cinematic',
  hk97: 'Hong Kong 97 · điện ảnh',
});

export const POSITION_MODES = Object.freeze(['center', 'bottom']);
export const TEXT_ALIGNS = Object.freeze(['left', 'center', 'right']);
export const SHADOW_PRESETS = Object.freeze(['none', 'subtle', 'whisper']);

export const STYLE_BOUNDS = deepFreeze({
  size: { min: 0.5, max: 1.5 },
  sizeBaseRatio: { min: 0.04, max: 0.25 },
  letterSpacingEm: { min: -0.15, max: 0.5 },
  lineHeight: { min: 0.8, max: 2.2 },
  opacity: { min: 0, max: 1 },
  maxWidthPct: { min: 30, max: 100 },
  bottomInsetPct: { min: 0, max: 35 },
});

const HEX_COLOR_RE = /^#[a-f0-9]{6}$/i;

function assertAllowedKeys(obj, allowedKeys, contextName) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key) && obj[key] !== undefined) {
      throw new Error(`Thuộc tính "${key}" không hợp lệ trong ${contextName}.`);
    }
  }
}

export function validateHexColor(value, label) {
  if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
    throw new Error(`Mã màu "${label}" phải có dạng hex #rrggbb (nhận "${String(value)}").`);
  }
  return value;
}

export function validateTypography(input) {
  if (!isPlainObject(input)) {
    throw new Error('Thiết lập typography không hợp lệ.');
  }
  assertAllowedKeys(
    input,
    ['font', 'fontStyle', 'size', 'sizeBaseRatio', 'letterSpacingEm', 'lineHeight'],
    'typography',
  );
  if (!isFontId(input.font)) {
    throw new Error(`Font chữ không hợp lệ: "${String(input.font)}".`);
  }
  if (!isFontStyle(input.fontStyle)) {
    throw new Error(`Kiểu chữ không hợp lệ: "${String(input.fontStyle)}".`);
  }
  return {
    font: input.font,
    fontStyle: input.fontStyle,
    size: assertFiniteInRange(
      input.size,
      STYLE_BOUNDS.size.min,
      STYLE_BOUNDS.size.max,
      'typography.size',
    ),
    sizeBaseRatio: assertFiniteInRange(
      input.sizeBaseRatio,
      STYLE_BOUNDS.sizeBaseRatio.min,
      STYLE_BOUNDS.sizeBaseRatio.max,
      'typography.sizeBaseRatio',
    ),
    letterSpacingEm: assertFiniteInRange(
      input.letterSpacingEm,
      STYLE_BOUNDS.letterSpacingEm.min,
      STYLE_BOUNDS.letterSpacingEm.max,
      'typography.letterSpacingEm',
    ),
    lineHeight: assertFiniteInRange(
      input.lineHeight,
      STYLE_BOUNDS.lineHeight.min,
      STYLE_BOUNDS.lineHeight.max,
      'typography.lineHeight',
    ),
  };
}

export function validateAppearance(input) {
  if (!isPlainObject(input)) {
    throw new Error('Thiết lập appearance không hợp lệ.');
  }
  assertAllowedKeys(input, ['color', 'accent', 'opacity', 'shadow'], 'appearance');
  if (!SHADOW_PRESETS.includes(input.shadow)) {
    throw new Error(`Kiểu đổ bóng không hợp lệ: "${String(input.shadow)}".`);
  }
  return {
    color: validateHexColor(input.color, 'appearance.color'),
    accent: validateHexColor(input.accent, 'appearance.accent'),
    opacity: assertFiniteInRange(
      input.opacity,
      STYLE_BOUNDS.opacity.min,
      STYLE_BOUNDS.opacity.max,
      'appearance.opacity',
    ),
    shadow: input.shadow,
  };
}

export function validateLayout(input) {
  if (!isPlainObject(input)) {
    throw new Error('Thiết lập layout không hợp lệ.');
  }
  assertAllowedKeys(
    input,
    ['position', 'align', 'maxWidthPct', 'bottomInsetPct'],
    'layout',
  );
  if (!POSITION_MODES.includes(input.position)) {
    throw new Error(`Vị trí hiển thị không hợp lệ: "${String(input.position)}".`);
  }
  if (!TEXT_ALIGNS.includes(input.align)) {
    throw new Error(`Căn lề không hợp lệ: "${String(input.align)}".`);
  }
  return {
    position: input.position,
    align: input.align,
    maxWidthPct: assertFiniteInRange(
      input.maxWidthPct,
      STYLE_BOUNDS.maxWidthPct.min,
      STYLE_BOUNDS.maxWidthPct.max,
      'layout.maxWidthPct',
    ),
    bottomInsetPct: assertFiniteInRange(
      input.bottomInsetPct,
      STYLE_BOUNDS.bottomInsetPct.min,
      STYLE_BOUNDS.bottomInsetPct.max,
      'layout.bottomInsetPct',
    ),
  };
}

export const STYLE_TEMPLATES = deepFreeze({
  classic: {
    strategy: 'native',
    templateId: 'classic',
    backgroundDefaults: { ...DEFAULT_BACKGROUND_CONFIG },
    typography: {
      font: 'serif',
      fontStyle: FONT_CAPABILITIES.serif.defaultStyle,
      size: 1,
      sizeBaseRatio: 0.105,
      letterSpacingEm: -0.045,
      lineHeight: 1.12,
    },
    appearance: {
      color: '#ece3d4',
      accent: '#f0b15c',
      opacity: 1,
      shadow: 'subtle',
    },
    layout: {
      position: 'center',
      align: 'center',
      maxWidthPct: 88,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'single'),
    effects: {
      entrance: createCompleteSlot('entrance', 'classic-rise', { duration: 0.28, stagger: 0 }),
      exit: createCompleteSlot('exit', 'none'),
      wordAnim: createCompleteSlot('wordAnim', 'classic-snap'),
      continuous: createCompleteSlot('continuous', 'none'),
    },
  },
  aurora: {
    strategy: 'native',
    templateId: 'aurora',
    backgroundDefaults: { ...DEFAULT_BACKGROUND_CONFIG },
    typography: {
      font: 'serif',
      fontStyle: FONT_CAPABILITIES.serif.defaultStyle,
      size: 1,
      sizeBaseRatio: 0.105,
      letterSpacingEm: -0.045,
      lineHeight: 1.12,
    },
    appearance: {
      color: '#ece3d4',
      accent: '#f0b15c',
      opacity: 1,
      shadow: 'subtle',
    },
    layout: {
      position: 'center',
      align: 'center',
      maxWidthPct: 88,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'single'),
    effects: {
      entrance: createCompleteSlot('entrance', 'aurora-rise', { duration: 0.65, stagger: 0.045 }),
      exit: createCompleteSlot('exit', 'aurora-trail', { duration: 0.9 }),
      wordAnim: createCompleteSlot('wordAnim', 'aurora-smooth'),
      continuous: createCompleteSlot('continuous', 'none'),
    },
  },
  whisper: {
    strategy: 'native',
    templateId: 'whisper',
    backgroundDefaults: {
      implicitShade: true,
      implicitWhisperAtmosphere: true,
    },
    typography: {
      font: 'serif',
      fontStyle: FONT_CAPABILITIES.serif.defaultStyle,
      size: 1,
      sizeBaseRatio: 0.085,
      letterSpacingEm: -0.025,
      lineHeight: 1.16,
    },
    appearance: {
      color: '#f1e7da',
      accent: '#f4c28b',
      opacity: 1,
      shadow: 'whisper',
    },
    layout: {
      position: 'center',
      align: 'center',
      maxWidthPct: 88,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'whisper-stack'),
    effects: {
      entrance: createCompleteSlot('entrance', 'whisper-rise', { duration: 0.52, stagger: 0.025 }),
      hookEntrance: createCompleteSlot('entrance', 'whisper-grapheme', { duration: 0.52 }),
      exit: createCompleteSlot('exit', 'none'),
      wordAnim: createCompleteSlot('wordAnim', 'whisper-soft'),
      continuous: createCompleteSlot('continuous', 'whisper-drift', { amountEm: -0.16 }),
    },
  },
  'indie-rnb': {
    strategy: 'native',
    templateId: 'indie-rnb',
    backgroundDefaults: { ...DEFAULT_BACKGROUND_CONFIG },
    typography: {
      font: 'cormorant',
      fontStyle: FONT_CAPABILITIES.cormorant.defaultStyle,
      size: 0.78,
      sizeBaseRatio: 0.105,
      letterSpacingEm: 0,
      lineHeight: 1.12,
    },
    appearance: {
      color: '#F1DFB5',
      accent: '#F1DFB5',
      opacity: 1,
      shadow: 'subtle',
    },
    layout: {
      position: 'center',
      align: 'center',
      maxWidthPct: 85,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'single'),
    effects: {
      entrance: createCompleteSlot('entrance', 'fade-in', { duration: 0.4 }),
      exit: createCompleteSlot('exit', 'fade-out', { duration: 0.4 }),
      wordAnim: createCompleteSlot('wordAnim', 'none'),
      continuous: createCompleteSlot('continuous', 'none'),
    },
  },
  hk97: {
    strategy: 'native',
    templateId: 'hk97',
    backgroundDefaults: { ...DEFAULT_BACKGROUND_CONFIG },
    typography: {
      font: 'times',
      fontStyle: FONT_CAPABILITIES.times.defaultStyle,
      size: 0.56,
      sizeBaseRatio: 0.105,
      letterSpacingEm: 0,
      lineHeight: 1.12,
    },
    appearance: {
      color: '#DFC44F',
      accent: '#DFC44F',
      opacity: 1,
      shadow: 'subtle',
    },
    layout: {
      position: 'bottom',
      align: 'center',
      maxWidthPct: 85,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'single'),
    effects: {
      entrance: createCompleteSlot('entrance', 'fade-in', { duration: 0.4 }),
      exit: createCompleteSlot('exit', 'fade-out', { duration: 0.4 }),
      wordAnim: createCompleteSlot('wordAnim', 'none'),
      continuous: createCompleteSlot('continuous', 'none'),
    },
  },
  'web-match': {
    strategy: 'web-match',
    templateId: 'web-match',
    backgroundDefaults: {
      implicitShade: false,
      implicitWhisperAtmosphere: false,
    },
    typography: {
      font: 'serif',
      fontStyle: FONT_STYLES[0],
      size: 1,
      sizeBaseRatio: 0.105,
      letterSpacingEm: -0.045,
      lineHeight: 1.12,
    },
    appearance: {
      color: '#ffffff',
      accent: '#cbd8e6',
      opacity: 1,
      shadow: 'none',
    },
    layout: {
      position: 'center',
      align: 'center',
      maxWidthPct: 88,
      bottomInsetPct: 8,
    },
    stage: createCompleteSlot('stage', 'single'),
    effects: {
      entrance: createCompleteSlot('entrance', 'none'),
      exit: createCompleteSlot('exit', 'none'),
      wordAnim: createCompleteSlot('wordAnim', 'none'),
      continuous: createCompleteSlot('continuous', 'none'),
    },
  },
});

/** Type guard for canonical template identifiers. */
export function isTemplateId(value) {
  return typeof value === 'string' && Object.hasOwn(STYLE_TEMPLATES, value);
}

/** Validates a complete ProjectStyle and returns a detached canonical clone. */
export function validateProjectStyle(style) {
  if (!isPlainObject(style)) {
    throw new Error('Thiết lập ProjectStyle không hợp lệ.');
  }
  assertAllowedKeys(
    style,
    [
      'strategy',
      'templateId',
      'backgroundDefaults',
      'typography',
      'appearance',
      'layout',
      'stage',
      'effects',
    ],
    'ProjectStyle',
  );
  if (!isRenderStrategy(style.strategy)) {
    throw new Error(`Chiến lược dựng không hợp lệ: "${String(style.strategy)}".`);
  }
  if (style.templateId !== undefined && !isTemplateId(style.templateId)) {
    throw new Error(`Template ID không hợp lệ: "${String(style.templateId)}".`);
  }
  if (!isPlainObject(style.effects)) {
    throw new Error('Thiết lập ProjectStyle.effects không hợp lệ.');
  }
  assertAllowedKeys(
    style.effects,
    ['entrance', 'hookEntrance', 'exit', 'wordAnim', 'continuous'],
    'ProjectStyle.effects',
  );

  const normalized = {
    strategy: style.strategy,
    backgroundDefaults: validateBackgroundDefaults(style.backgroundDefaults),
    typography: validateTypography(style.typography),
    appearance: validateAppearance(style.appearance),
    layout: validateLayout(style.layout),
    stage: validateCompleteSlot('stage', style.stage),
    effects: {
      entrance: validateCompleteSlot('entrance', style.effects.entrance),
      exit: validateCompleteSlot('exit', style.effects.exit),
      wordAnim: validateCompleteSlot('wordAnim', style.effects.wordAnim),
      continuous: validateCompleteSlot('continuous', style.effects.continuous),
    },
  };

  if (style.templateId !== undefined) {
    normalized.templateId = style.templateId;
  }
  if (style.effects.hookEntrance !== undefined) {
    normalized.effects.hookEntrance = validateCompleteSlot('entrance', style.effects.hookEntrance);
  }
  return normalized;
}

/** Returns a fresh, mutable deep clone of a validated ProjectStyle. */
export function cloneStyle(style) {
  return validateProjectStyle(style);
}

/** Returns a fresh, mutable ProjectStyle initialized from a template ID. */
export function cloneTemplateStyle(templateId) {
  if (!isTemplateId(templateId)) {
    throw new Error(`Không tìm thấy template: "${String(templateId)}".`);
  }
  return validateProjectStyle(STYLE_TEMPLATES[templateId]);
}

function slotsEqual(a, b) {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((key) => a[key] === b[key]);
}

function shallowEqualNormalized(a, b, caseInsensitiveKeys = []) {
  return Object.keys(a).every((key) => {
    const valA = a[key];
    const valB = b[key];
    if (caseInsensitiveKeys.includes(key)) {
      return String(valA).toLowerCase() === String(valB).toLowerCase();
    }
    return valA === valB;
  });
}

function normalizeHookForComparison(hookEntrance) {
  if (!hookEntrance || hookEntrance.id === 'none') {
    return undefined;
  }
  return hookEntrance;
}

/**
 * Compares a normalized ProjectStyle (ignoring its `templateId` field) against
 * `STYLE_TEMPLATES[baselineTemplateId]` to drive `"· Đã tùy chỉnh"` indicators.
 */
export function isTemplateCustomized(projectStyle, baselineTemplateId = projectStyle?.templateId) {
  const normalized = validateProjectStyle(projectStyle);
  if (baselineTemplateId === undefined) {
    return true;
  }
  if (!isTemplateId(baselineTemplateId)) {
    throw new Error(`Template so sánh không hợp lệ: "${String(baselineTemplateId)}".`);
  }
  const template = STYLE_TEMPLATES[baselineTemplateId];

  if (normalized.strategy !== template.strategy) {
    return true;
  }
  if (!shallowEqualNormalized(normalized.backgroundDefaults, template.backgroundDefaults)) {
    return true;
  }
  if (!shallowEqualNormalized(normalized.typography, template.typography)) {
    return true;
  }
  if (!shallowEqualNormalized(normalized.appearance, template.appearance, ['color', 'accent'])) {
    return true;
  }
  if (!shallowEqualNormalized(normalized.layout, template.layout)) {
    return true;
  }
  if (!slotsEqual(normalized.stage, template.stage)) {
    return true;
  }
  if (
    !slotsEqual(normalized.effects.entrance, template.effects.entrance) ||
    !slotsEqual(
      normalizeHookForComparison(normalized.effects.hookEntrance),
      normalizeHookForComparison(template.effects.hookEntrance),
    ) ||
    !slotsEqual(normalized.effects.exit, template.effects.exit) ||
    !slotsEqual(normalized.effects.wordAnim, template.effects.wordAnim) ||
    !slotsEqual(normalized.effects.continuous, template.effects.continuous)
  ) {
    return true;
  }
  return false;
}
