import type {
  ContinuousSlot,
  ContinuousSlotOverride,
  EntranceSlot,
  EntranceSlotOverride,
  ExitSlot,
  ExitSlotOverride,
  StageSlot,
  WordAnimSlot,
  WordAnimSlotOverride,
} from '../effect-registry.mjs';
import type { FontId, FontStyle } from '../font-capabilities.mjs';
import type { ProjectStyle } from '../style-templates.mjs';
import type { CueStyleOverride } from '../style-resolve.mjs';
import {
  cloneTemplateStyle,
  STYLE_TEMPLATES,
} from '../style-templates.mjs';
import {
  diffStyleToOverride,
  resetOverridePath,
  resolveCueStyle,
  resolveHookEntrance,
  resolveSlot,
} from '../style-resolve.mjs';

// Complete slots require all parameters when constructed.
const validAurora: EntranceSlot = { id: 'aurora-rise', duration: 0.65, stagger: 0.045 };
// @ts-expect-error Complete EntranceSlot requires both duration and stagger on aurora-rise.
const incompleteAurora: EntranceSlot = { id: 'aurora-rise', duration: 0.8 };

// Sparse slot overrides allow partial parameters on matching discriminated id.
const validPartialOverride: EntranceSlotOverride = { id: 'aurora-rise', duration: 0.9 };
const validIdOnlyOverride: EntranceSlotOverride = { id: 'classic-rise' };

// @ts-expect-error fade-in override must reject stagger from rise effects.
const badFadeOverride: EntranceSlotOverride = { id: 'fade-in', stagger: 0.05 };

// @ts-expect-error none override must reject numeric parameters.
const badNoneOverride: ExitSlotOverride = { id: 'none', duration: 0.4 };

// @ts-expect-error hold-drift accepts amountEm, never duration.
const badContinuousOverride: ContinuousSlotOverride = { id: 'hold-drift', duration: 0.5 };

const validWipeSlot: WordAnimSlot = { id: 'karaoke-wipe', emphasisTiming: 'always' };
const validWipeOverrideIdOnly: WordAnimSlotOverride = { id: 'karaoke-wipe' };
const validWipeOverrideExplicit: WordAnimSlotOverride = {
  id: 'karaoke-wipe',
  emphasisTiming: 'active',
};
// @ts-expect-error Complete WordAnimSlot for karaoke-wipe requires emphasisTiming.
const incompleteWipeSlot: WordAnimSlot = { id: 'karaoke-wipe' };
// @ts-expect-error Invalid emphasisTiming literal must be rejected.
const badWipeTiming: WordAnimSlotOverride = { id: 'karaoke-wipe', emphasisTiming: 'never' };
// @ts-expect-error Foreign duration param on karaoke-wipe must be rejected.
const badWipeParam: WordAnimSlotOverride = { id: 'karaoke-wipe', duration: 0.5 };

const validOverride: CueStyleOverride = {
  flowParticipation: 'pinned',
  typography: { font: 'cormorant', fontStyle: 'italic' },
  effects: {
    entrance: validPartialOverride,
    hookEntrance: null,
  },
};

// @ts-expect-error CueStyleOverride cannot override project-level stage or backgroundDefaults.
const forbiddenProjectFieldInOverride: CueStyleOverride = { stage: { id: 'lyric-flow' } };

const project: ProjectStyle = cloneTemplateStyle('whisper');
const slotRes = resolveSlot('entrance', STYLE_TEMPLATES.classic.effects.entrance, validIdOnlyOverride);
const hookRes = resolveHookEntrance(project.effects.hookEntrance, null);
const cueRes = resolveCueStyle(project, { hook: true, styleOverride: validOverride });
const fontCheck: FontId = cueRes.effective.font.font;
const styleCheck: FontStyle = cueRes.effective.font.fontStyle;
const stageCheck: StageSlot['id'] = cueRes.effective.stage;
const wordCheck: WordAnimSlot = cueRes.effective.wordAnim;
const contCheck: ContinuousSlot = cueRes.effective.continuous;
const diffCheck = diffStyleToOverride(project, cloneTemplateStyle('classic'));
const resetCheck = resetOverridePath(diffCheck, 'effects.entrance');

void incompleteAurora;
void badFadeOverride;
void badNoneOverride;
void badContinuousOverride;
void forbiddenProjectFieldInOverride;
void slotRes;
void hookRes;
void fontCheck;
void styleCheck;
void stageCheck;
void wordCheck;
void contCheck;
void resetCheck;
void validWipeSlot;
void validWipeOverrideIdOnly;
void validWipeOverrideExplicit;
void incompleteWipeSlot;
void badWipeTiming;
void badWipeParam;
