import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FONT_CAPABILITIES,
  FONT_IDS,
  FONT_STYLES,
  getFontCapability,
  isBundledFontId,
  isFontId,
  isFontStyle,
  resolveFontCapability,
} from '../font-capabilities.mjs';
import {
  STYLE_TEMPLATES,
  TEMPLATE_IDS,
  TEMPLATE_LABELS,
  cloneStyle,
  cloneTemplateStyle,
  isTemplateCustomized,
  isTemplateId,
  validateProjectStyle,
} from '../style-templates.mjs';
import { PRESET_LABELS, PRESETS } from '../effects.mjs';

test('FONT_CAPABILITIES covers all canonical fonts and italic-only bundled rules', () => {
  assert.deepEqual(FONT_IDS, ['serif', 'sans', 'mono', 'cormorant', 'times']);
  assert.deepEqual(FONT_STYLES, ['normal', 'italic']);
  assert.equal(Object.isFrozen(FONT_CAPABILITIES), true);
  assert.equal(Object.isFrozen(FONT_CAPABILITIES.cormorant.bundled), true);

  assert.equal(isFontId('cormorant'), true);
  assert.equal(isFontId('times'), true);
  assert.equal(isFontId('unknown'), false);
  assert.equal(isFontStyle('normal'), true);
  assert.equal(isFontStyle('oblique'), false);
  assert.equal(isBundledFontId('cormorant'), true);
  assert.equal(isBundledFontId('times'), true);
  assert.equal(isBundledFontId('serif'), false);

  assert.equal(
    FONT_CAPABILITIES.cormorant.bundled.descriptor,
    'italic 500 16px "Cormorant Garamond"',
  );
  assert.equal(
    FONT_CAPABILITIES.times.bundled.descriptor,
    'italic 400 16px "HK97 Serif"',
  );
  assert.throws(() => getFontCapability('comic-sans'), /không hợp lệ/i);
  assert.throws(() => resolveFontCapability('serif', 'oblique'), /fontStyle/i);

  const serifItalic = resolveFontCapability('serif', 'italic');
  assert.equal(serifItalic.fontStyle, 'italic');
  assert.equal(serifItalic.coercedStyle, false);
  assert.equal(serifItalic.diagnostic, undefined);

  const cormorantCoerced = resolveFontCapability('cormorant', 'normal');
  assert.equal(cormorantCoerced.fontStyle, 'italic');
  assert.equal(cormorantCoerced.fontWeight, 500);
  assert.equal(cormorantCoerced.coercedStyle, true);
  assert.equal(cormorantCoerced.diagnostic?.code, 'FONT_ITALIC_ONLY');

  const hk97Default = resolveFontCapability('times');
  assert.equal(hk97Default.fontStyle, 'italic');
  assert.equal(hk97Default.fontWeight, 400);
  assert.equal(hk97Default.coercedStyle, false);
});

test('all 6 STYLE_TEMPLATES pass schema validation and reproduce baseline defaults', () => {
  assert.deepEqual(TEMPLATE_IDS, ['classic', 'aurora', 'whisper', 'indie-rnb', 'hk97', 'web-match']);
  for (const id of TEMPLATE_IDS) {
    assert.equal(isTemplateId(id), true);
    assert.equal(TEMPLATE_LABELS[id], PRESET_LABELS[id]);
    const validated = validateProjectStyle(STYLE_TEMPLATES[id]);
    assert.equal(validated.templateId, id);
  }

  assert.equal(STYLE_TEMPLATES.classic.typography.sizeBaseRatio, 0.105);
  assert.equal(STYLE_TEMPLATES.classic.typography.letterSpacingEm, -0.045);
  assert.equal(STYLE_TEMPLATES.classic.effects.entrance.id, 'classic-rise');
  assert.deepEqual(STYLE_TEMPLATES.classic.effects.entrance, {
    id: 'classic-rise',
    duration: PRESETS.classic.entry,
    stagger: PRESETS.classic.stagger,
  });

  assert.deepEqual(STYLE_TEMPLATES.aurora.effects.entrance, {
    id: 'aurora-rise',
    duration: PRESETS.aurora.entry,
    stagger: PRESETS.aurora.stagger,
  });
  assert.deepEqual(STYLE_TEMPLATES.aurora.effects.exit, {
    id: 'aurora-trail',
    duration: 0.9,
  });

  assert.deepEqual(STYLE_TEMPLATES.whisper.backgroundDefaults, {
    implicitShade: true,
    implicitWhisperAtmosphere: true,
  });
  assert.equal(STYLE_TEMPLATES.whisper.typography.sizeBaseRatio, 0.085);
  assert.equal(STYLE_TEMPLATES.whisper.typography.letterSpacingEm, -0.025);
  assert.equal(STYLE_TEMPLATES.whisper.typography.lineHeight, 1.16);
  assert.equal(STYLE_TEMPLATES.whisper.appearance.shadow, 'whisper');
  assert.equal(STYLE_TEMPLATES.whisper.stage.id, 'whisper-stack');
  assert.deepEqual(STYLE_TEMPLATES.whisper.effects.hookEntrance, {
    id: 'whisper-grapheme',
    duration: 0.52,
  });
  assert.deepEqual(STYLE_TEMPLATES.whisper.effects.continuous, {
    id: 'whisper-drift',
    amountEm: -0.16,
  });

  assert.equal(STYLE_TEMPLATES['indie-rnb'].typography.font, 'cormorant');
  assert.equal(STYLE_TEMPLATES['indie-rnb'].typography.fontStyle, 'italic');
  assert.equal(STYLE_TEMPLATES['indie-rnb'].typography.size, PRESETS['indie-rnb'].size);
  assert.equal(STYLE_TEMPLATES['indie-rnb'].layout.maxWidthPct, 85);

  assert.equal(STYLE_TEMPLATES.hk97.typography.font, 'times');
  assert.equal(STYLE_TEMPLATES.hk97.layout.position, 'bottom');
  assert.equal(STYLE_TEMPLATES.hk97.layout.bottomInsetPct, 8);
  assert.equal(STYLE_TEMPLATES.hk97.appearance.color, PRESETS.hk97.color);

  assert.equal(STYLE_TEMPLATES['web-match'].strategy, 'web-match');
  assert.deepEqual(STYLE_TEMPLATES['web-match'].backgroundDefaults, {
    implicitShade: false,
    implicitWhisperAtmosphere: false,
  });
});

test('STYLE_TEMPLATES are deeply frozen and cloning returns detached copies', () => {
  assert.equal(Object.isFrozen(STYLE_TEMPLATES), true);
  assert.equal(Object.isFrozen(STYLE_TEMPLATES.whisper.backgroundDefaults), true);
  assert.equal(Object.isFrozen(STYLE_TEMPLATES.whisper.effects.entrance), true);

  assert.throws(() => {
    STYLE_TEMPLATES.whisper.backgroundDefaults.implicitWhisperAtmosphere = false;
  });

  const cloned = cloneTemplateStyle('aurora');
  cloned.typography.font = 'sans';
  cloned.appearance.color = '#112233';
  cloned.effects.entrance.duration = 1.25;

  assert.equal(STYLE_TEMPLATES.aurora.typography.font, 'serif');
  assert.equal(STYLE_TEMPLATES.aurora.appearance.color, '#ece3d4');
  assert.equal(STYLE_TEMPLATES.aurora.effects.entrance.duration, 0.65);

  const secondClone = cloneStyle(cloned);
  secondClone.effects.exit.duration = 0.25;
  assert.equal(cloned.effects.exit.duration, 0.9);
});

test('isTemplateCustomized detects real changes while ignoring templateId metadata', () => {
  const classic = cloneTemplateStyle('classic');
  assert.equal(isTemplateCustomized(classic), false);

  const swappedTagOnly = cloneTemplateStyle('classic');
  swappedTagOnly.templateId = 'aurora';
  assert.equal(isTemplateCustomized(swappedTagOnly, 'classic'), false);
  assert.equal(isTemplateCustomized(swappedTagOnly), true);

  const withoutTemplateId = cloneTemplateStyle('aurora');
  delete withoutTemplateId.templateId;
  assert.equal(isTemplateCustomized(withoutTemplateId, 'aurora'), false);
  assert.equal(isTemplateCustomized(withoutTemplateId), true);

  const changedBackground = cloneTemplateStyle('classic');
  changedBackground.backgroundDefaults.implicitWhisperAtmosphere = true;
  assert.equal(isTemplateCustomized(changedBackground), true);

  const changedWhisperHook = cloneTemplateStyle('whisper');
  changedWhisperHook.effects.hookEntrance = { id: 'none' };
  assert.equal(isTemplateCustomized(changedWhisperHook), true);

  const classicWithExplicitNoneHook = cloneTemplateStyle('classic');
  classicWithExplicitNoneHook.effects.hookEntrance = { id: 'none' };
  assert.equal(isTemplateCustomized(classicWithExplicitNoneHook), false);
});

test('validateProjectStyle rejects invalid colors, fonts, or out-of-bounds numbers', () => {
  const invalidColor = cloneTemplateStyle('classic');
  invalidColor.appearance.color = 'red';
  assert.throws(() => validateProjectStyle(invalidColor), /hex/i);

  const invalidOpacity = cloneTemplateStyle('classic');
  invalidOpacity.appearance.opacity = 1.2;
  assert.throws(() => validateProjectStyle(invalidOpacity), /opacity/i);

  const unknownField = cloneTemplateStyle('classic');
  unknownField.extra = true;
  assert.throws(() => validateProjectStyle(unknownField), /không hợp lệ/i);
});

test('two projects cloned from the same template share zero mutable state and reset restores defaults', () => {
  const projectA = cloneTemplateStyle('whisper');
  const projectB = cloneTemplateStyle('whisper');

  projectA.backgroundDefaults.implicitWhisperAtmosphere = false;
  projectA.typography.font = 'mono';
  projectA.effects.continuous.amountEm = 0.2;

  assert.equal(projectB.backgroundDefaults.implicitWhisperAtmosphere, true);
  assert.equal(projectB.typography.font, 'serif');
  assert.equal(projectB.effects.continuous.amountEm, -0.16);

  const resetA = cloneTemplateStyle(projectA.templateId);
  assert.deepEqual(resetA, STYLE_TEMPLATES.whisper);
  assert.equal(isTemplateCustomized(resetA), false);
});
