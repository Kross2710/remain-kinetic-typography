import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_BACKGROUND_CONFIG,
  EFFECT_CATEGORIES,
  EFFECT_REGISTRY,
  buildCompleteSlot,
  createCompleteSlot,
  getEffectDefinition,
  listCategoryEffects,
  validateBackgroundDefaults,
  validateCompleteSlot,
  validateSlotOverride,
} from '../effect-registry.mjs';

test('EFFECT_REGISTRY exposes all categories and deeply freezes metadata', () => {
  assert.deepEqual(EFFECT_CATEGORIES, ['stage', 'entrance', 'exit', 'wordAnim', 'continuous']);
  assert.equal(Object.isFrozen(EFFECT_REGISTRY), true);
  assert.equal(Object.isFrozen(EFFECT_REGISTRY.entrance['aurora-rise'].paramBounds), true);
  assert.equal(Object.isFrozen(DEFAULT_BACKGROUND_CONFIG), true);

  const auroraDef = getEffectDefinition('entrance', 'aurora-rise');
  assert.equal(auroraDef.category, 'entrance');
  assert.equal(auroraDef.scope, 'line');
  assert.deepEqual(auroraDef.defaultParams, { duration: 0.65, stagger: 0.045 });

  const stageIds = listCategoryEffects('stage').map((item) => item.id);
  assert.deepEqual(stageIds, ['single', 'whisper-stack', 'lyric-flow']);
  assert.equal(getEffectDefinition('stage', 'whisper-stack').scope, 'project');
  assert.deepEqual(getEffectDefinition('exit', 'aurora-trail').compatibility, {
    allowedStages: ['single'],
    requiresHook: false,
    requiresNoExplicitTiming: true,
    diagnosticCodes: ['STAGE_SUPERSEDES_TRAIL'],
  });
  assert.equal(getEffectDefinition('entrance', 'ink-reveal').compatibility.requiresHook, true);
  assert.equal(getEffectDefinition('entrance', 'whisper-grapheme').compatibility.requiresHook, false);
  assert.deepEqual(getEffectDefinition('entrance', 'ink-reveal').ownedChannels, [
    'grapheme-opacity',
    'grapheme-blur',
  ]);
  assert.deepEqual(getEffectDefinition('entrance', 'whisper-grapheme').ownedChannels, [
    'grapheme-opacity',
    'grapheme-blur',
  ]);
  assert.deepEqual(getEffectDefinition('wordAnim', 'karaoke-wipe').ownedChannels, [
    'grapheme-color',
  ]);
  assert.deepEqual(getEffectDefinition('wordAnim', 'karaoke-wipe').defaultParams, {
    emphasisTiming: 'active',
  });

  assert.throws(() => getEffectDefinition('bogus', 'none'), /Danh mục/);
  assert.throws(() => getEffectDefinition('exit', 'aurora-rise'), /không tồn tại/);
});

test('createCompleteSlot and buildCompleteSlot hydrate defaults and reject foreign/out-of-range params', () => {
  const auroraDefault = createCompleteSlot('entrance', 'aurora-rise');
  assert.deepEqual(auroraDefault, {
    id: 'aurora-rise',
    duration: 0.65,
    stagger: 0.045,
  });

  const partialBuild = buildCompleteSlot('entrance', { id: 'classic-rise', duration: 0.45 });
  assert.deepEqual(partialBuild, {
    id: 'classic-rise',
    duration: 0.45,
    stagger: 0,
  });

  const holdDriftDefault = createCompleteSlot('continuous', 'hold-drift');
  assert.deepEqual(holdDriftDefault, { id: 'hold-drift', amountEm: -0.18 });

  const driftDefault = createCompleteSlot('continuous', 'whisper-drift');
  assert.deepEqual(driftDefault, { id: 'whisper-drift', amountEm: -0.16 });

  const wipeDefault = createCompleteSlot('wordAnim', 'karaoke-wipe');
  assert.deepEqual(wipeDefault, { id: 'karaoke-wipe', emphasisTiming: 'active' });

  const wipeAlways = createCompleteSlot('wordAnim', 'karaoke-wipe', { emphasisTiming: 'always' });
  assert.deepEqual(wipeAlways, { id: 'karaoke-wipe', emphasisTiming: 'always' });

  assert.throws(
    () => createCompleteSlot('wordAnim', 'karaoke-wipe', { emphasisTiming: 'invalid' }),
    /karaoke-wipe\.emphasisTiming/,
  );

  assert.throws(
    () => buildCompleteSlot('entrance', { id: 'fade-in', stagger: 0.05 }),
    /stagger/,
  );
  assert.throws(
    () => createCompleteSlot('continuous', 'none', { amountEm: 0.1 }),
    /amountEm/,
  );
  assert.throws(
    () => createCompleteSlot('entrance', 'fade-in', { duration: 2.01 }),
    /fade-in\.duration/,
  );
  assert.throws(
    () => createCompleteSlot('entrance', 'fade-in', { duration: 0.04 }),
    /fade-in\.duration/,
  );
  assert.throws(
    () => createCompleteSlot('entrance', 'classic-rise', { stagger: Number.NaN }),
    /stagger/,
  );
  assert.throws(
    () => createCompleteSlot('continuous', 'hold-drift', { amountEm: -0.4 }),
    /amountEm/,
  );
});

test('validateCompleteSlot and validateSlotOverride enforce strict complete vs sparse schemas', () => {
  assert.throws(
    () => validateCompleteSlot('entrance', { id: 'classic-rise', duration: 0.3 }),
    /thiếu tham số bắt buộc "stagger"/,
  );
  assert.deepEqual(
    validateCompleteSlot('entrance', { id: 'classic-rise', duration: 0.3, stagger: 0.02 }),
    { id: 'classic-rise', duration: 0.3, stagger: 0.02 },
  );

  const sparse = validateSlotOverride('entrance', { id: 'classic-rise', duration: 0.5 });
  assert.deepEqual(sparse, { id: 'classic-rise', duration: 0.5 });
  assert.equal('stagger' in sparse, false);

  assert.throws(
    () => validateSlotOverride('entrance', { id: 'fade-in', stagger: 0.02 }),
    /stagger/,
  );
  assert.throws(
    () => validateSlotOverride('exit', { id: 'aurora-trail', duration: 5 }),
    /duration/,
  );

  // Documented pre-release default normalization for newly added karaoke-wipe.emphasisTiming:
  assert.deepEqual(validateCompleteSlot('wordAnim', { id: 'karaoke-wipe' }), {
    id: 'karaoke-wipe',
    emphasisTiming: 'active',
  });
  const sparseWipe = validateSlotOverride('wordAnim', { id: 'karaoke-wipe' });
  assert.deepEqual(sparseWipe, { id: 'karaoke-wipe' });
  assert.equal('emphasisTiming' in sparseWipe, false);
  assert.throws(
    () => validateSlotOverride('wordAnim', { id: 'karaoke-wipe', emphasisTiming: 'bogus' }),
    /emphasisTiming/,
  );
});

test('validateBackgroundDefaults enforces explicit boolean configuration', () => {
  assert.deepEqual(
    validateBackgroundDefaults({ implicitShade: false, implicitWhisperAtmosphere: true }),
    { implicitShade: false, implicitWhisperAtmosphere: true },
  );
  assert.throws(
    () => validateBackgroundDefaults({ implicitShade: true }),
    /implicitWhisperAtmosphere/,
  );
  assert.throws(
    () =>
      validateBackgroundDefaults({
        implicitShade: true,
        implicitWhisperAtmosphere: false,
        extra: true,
      }),
    /extra/,
  );
});
