// Phase 5: pure catalog derivation for the Library dock.
//
// Read-only presentation metadata derived from the accepted V2 registry, style
// templates, background effects and font capabilities. Nothing here is
// persisted or wired into the V1 runtime: template cards apply through the
// existing V1 preset semantics (App -> editEffect), and registry-derived effect
// entries are preview-only until the authorized runtime activation checkpoint.
import { BACKGROUND_EFFECT_KINDS, BACKGROUND_EFFECT_LABELS } from './background-effects.mjs';
import { EFFECT_CATEGORIES, listCategoryEffects } from './effect-registry.mjs';
import { FONT_CAPABILITIES } from './font-capabilities.mjs';
import { STYLE_TEMPLATES, TEMPLATE_IDS, TEMPLATE_LABELS } from './style-templates.mjs';

export const EFFECT_GROUP_LABELS = Object.freeze({
  stage: 'Sân khấu',
  entrance: 'Vào câu',
  hook: 'Hook vào câu',
  exit: 'Thoát câu',
  wordAnim: 'Nhấn từ',
  continuous: 'Chuyển động liên tục',
  background: 'Hiệu ứng nền',
});

export const EFFECT_CATEGORY_LABELS = Object.freeze({
  stage: 'Sân khấu',
  entrance: 'Vào câu',
  exit: 'Thoát câu',
  wordAnim: 'Nhấn từ',
  continuous: 'Liên tục',
});

const STAGE_LABELS = Object.freeze({
  single: 'Single Line',
  'whisper-stack': 'Whisper Stack',
  'lyric-flow': 'Lyric Flow',
});

const BACKGROUND_DESCRIPTIONS = Object.freeze({
  'lyric-shade': 'Phủ tối nền sau dòng chữ.',
  'whisper-atmosphere': 'Phủ không khí mờ theo lời thì thầm.',
});

// Representative card width in px used to scale preview glyphs; tiny template
// sizes (hk97) clamp to a legible minimum instead of shrinking to nothing.
const PREVIEW_STAGE_PX = 150;
const PREVIEW_MIN_PX = 10;

function splitLabel(label) {
  const at = label.indexOf(' · ');
  return at < 0
    ? { name: label, description: '' }
    : { name: label.slice(0, at), description: label.slice(at + 3) };
}

function timingChip(category) {
  return category === 'stage'
    ? 'Timing tự chỉnh hạ sân khấu về từng câu đơn'
    : 'Chỉ chạy khi câu không chỉnh timing';
}

// Compatibility restrictions exactly as the registry declares them; no preset
// name restrictions are ever added to the catalog.
export function compatibilityChips(definition) {
  const chips = [];
  const compat = definition.compatibility;
  if (compat.requiresHook) chips.push('Chỉ chạy trên câu Hook');
  if (compat.requiresNoExplicitTiming) chips.push(timingChip(definition.category));
  for (const stage of compat.allowedStages ?? []) {
    chips.push(`Chỉ sân khấu ${STAGE_LABELS[stage] ?? stage}`);
  }
  return chips;
}

// Hook-only effects = registry entries flagged requiresHook ∪ templates whose
// hookEntrance slot is not 'none' (currently ink-reveal + whisper-grapheme).
export function hookEffectIds() {
  const ids = new Set();
  for (const category of EFFECT_CATEGORIES) {
    for (const definition of listCategoryEffects(category)) {
      if (definition.compatibility.requiresHook) ids.add(definition.id);
    }
  }
  for (const style of Object.values(STYLE_TEMPLATES)) {
    const hook = style.effects.hookEntrance;
    if (hook && hook.id !== 'none') ids.add(hook.id);
  }
  return [...ids];
}

// Display catalog: six preview-only registry groups (entrance split into a
// plain group plus the Hook group) followed by one functional background group.
// 'none' slots are display-excluded — they disable effects, they are not
// effects to discover.
export function effectCatalog() {
  const hooks = new Set(hookEffectIds());
  const entry = definition => {
    const { name, description } = splitLabel(definition.label);
    return Object.freeze({
      id: definition.id,
      name,
      description,
      category: definition.category,
      channels: Object.freeze([...definition.ownedChannels]),
      chips: Object.freeze(compatibilityChips(definition)),
      hook: hooks.has(definition.id),
    });
  };
  const groups = [];
  for (const category of EFFECT_CATEGORIES) {
    const effects = listCategoryEffects(category)
      .filter(definition => definition.id !== 'none')
      .map(entry);
    if (category === 'entrance') {
      groups.push(Object.freeze({
        id: 'entrance', label: EFFECT_GROUP_LABELS.entrance, previewOnly: true,
        effects: Object.freeze(effects.filter(item => !hooks.has(item.id))),
      }));
      groups.push(Object.freeze({
        id: 'hook', label: EFFECT_GROUP_LABELS.hook, previewOnly: true,
        effects: Object.freeze(effects.filter(item => hooks.has(item.id))),
      }));
    } else {
      groups.push(Object.freeze({
        id: category, label: EFFECT_GROUP_LABELS[category], previewOnly: true,
        effects: Object.freeze(effects),
      }));
    }
  }
  groups.push(Object.freeze({
    id: 'background', label: EFFECT_GROUP_LABELS.background, previewOnly: false,
    effects: Object.freeze(BACKGROUND_EFFECT_KINDS.map(kind => {
      const { name, description } = splitLabel(BACKGROUND_EFFECT_LABELS[kind]);
      return Object.freeze({
        id: kind, name, description: description || BACKGROUND_DESCRIPTIONS[kind] || '',
        category: 'background', channels: Object.freeze([]), chips: Object.freeze([]), hook: false,
      });
    })),
  }));
  return Object.freeze(groups);
}

// Representative (static, non-animated) style previews derived from template
// metadata; card copy comes from TEMPLATE_LABELS so the definitions stay the
// single source of truth.
export function templateCards() {
  return TEMPLATE_IDS.map(id => {
    const style = STYLE_TEMPLATES[id];
    const { name, description } = splitLabel(TEMPLATE_LABELS[id]);
    const font = FONT_CAPABILITIES[style.typography.font];
    const size = Math.max(
      PREVIEW_MIN_PX,
      Math.round(style.typography.size * style.typography.sizeBaseRatio * PREVIEW_STAGE_PX),
    );
    return Object.freeze({
      id,
      name,
      description: description || (id === 'web-match'
        ? 'Kết xuất theo player web gốc trong iframe riêng.'
        : ''),
      strategy: style.strategy,
      preview: Object.freeze({
        fontFamily: font.stack,
        fontStyle: style.typography.fontStyle,
        fontSize: `${size}px`,
        lineHeight: String(style.typography.lineHeight),
        letterSpacing: `${style.typography.letterSpacingEm}em`,
        color: style.appearance.color,
        accent: style.appearance.accent,
        opacity: style.appearance.opacity,
        align: style.layout.align,
        position: style.layout.position,
        shadow: style.appearance.shadow,
      }),
    });
  });
}