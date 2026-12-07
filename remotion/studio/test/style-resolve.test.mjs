import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DIAGNOSTIC_CODES,
  diffStyleToOverride,
  resetOverridePath,
  resolveCueStyle,
  resolveHookEntrance,
  resolveSlot,
  validateCueStyleOverride,
} from '../style-resolve.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

test('resolveSlot distinguishes inherited, same-ID merge, and atomic cross-ID replacement', () => {
  const projectEntrance = { id: 'aurora-rise', duration: 0.65, stagger: 0.045 };

  const inherited = resolveSlot('entrance', projectEntrance, undefined);
  assert.equal(inherited.source, 'inherited');
  assert.deepEqual(inherited.value, projectEntrance);

  const partialMerge = resolveSlot('entrance', projectEntrance, {
    id: 'aurora-rise',
    duration: 1.1,
  });
  assert.equal(partialMerge.source, 'overridden');
  assert.deepEqual(partialMerge.value, { id: 'aurora-rise', duration: 1.1, stagger: 0.045 });

  // Switching ID atomically resets defaults and never leaks previous duration/stagger.
  const replaced = resolveSlot('entrance', projectEntrance, { id: 'fade-in' });
  assert.equal(replaced.source, 'replaced');
  assert.deepEqual(replaced.value, { id: 'fade-in', duration: 0.4 });
  assert.equal('stagger' in replaced.value, false);

  const replacedToClassic = resolveSlot('entrance', projectEntrance, {
    id: 'classic-rise',
    duration: 0.5,
  });
  assert.equal(replacedToClassic.source, 'replaced');
  assert.deepEqual(replacedToClassic.value, { id: 'classic-rise', duration: 0.5, stagger: 0 });
});

test('resolveHookEntrance handles undefined inheritance vs null and none explicit disable', () => {
  const whisperHook = { id: 'whisper-grapheme', duration: 0.52 };

  assert.deepEqual(resolveHookEntrance(whisperHook, undefined), {
    value: whisperHook,
    source: 'inherited',
  });
  assert.deepEqual(resolveHookEntrance(undefined, undefined), {
    value: undefined,
    source: 'inherited',
  });
  assert.deepEqual(resolveHookEntrance(whisperHook, null), {
    value: undefined,
    source: 'disabled',
  });
  assert.deepEqual(resolveHookEntrance(whisperHook, { id: 'none' }), {
    value: { id: 'none' },
    source: 'replaced',
  });
  assert.deepEqual(resolveHookEntrance(undefined, { id: 'none' }), {
    value: { id: 'none' },
    source: 'replaced',
  });
});

test('sparse cue override preserves unrelated project-level changes cleanly', () => {
  const project = cloneTemplateStyle('aurora');
  const cue = {
    styleOverride: {
      typography: { font: 'cormorant' },
    },
  };

  let res = resolveCueStyle(project, cue);
  assert.equal(res.resolved.typography.font, 'cormorant');
  assert.equal(res.ownership.typography.font, 'overridden');
  assert.equal(res.ownership.appearance.color, 'inherited');
  assert.equal(res.ownership.effects.entrance, 'inherited');
  // Coerced because project fontStyle is 'normal' while cormorant is italic-only.
  assert.equal(res.effective.font.fontStyle, 'italic');
  assert.equal(res.effective.font.coercedStyle, true);
  assert.ok(res.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.FONT_ITALIC_ONLY));

  // Mutating project defaults propagates everywhere EXCEPT overridden font.
  project.appearance.color = '#123456';
  project.effects.entrance = { id: 'classic-rise', duration: 0.3, stagger: 0.01 };
  res = resolveCueStyle(project, cue);
  assert.equal(res.resolved.typography.font, 'cormorant');
  assert.equal(res.resolved.appearance.color, '#123456');
  assert.deepEqual(res.effective.entrance, { id: 'classic-rise', duration: 0.3, stagger: 0.01 });
});

test('background atmosphere and rendering never inspect templateId metadata', () => {
  const classicWithWhisperBg = cloneTemplateStyle('classic');
  classicWithWhisperBg.backgroundDefaults.implicitWhisperAtmosphere = true;

  const classicWithFakeTemplateId = cloneTemplateStyle('classic');
  classicWithFakeTemplateId.templateId = 'whisper';

  const whisperWithoutBg = cloneTemplateStyle('whisper');
  whisperWithoutBg.backgroundDefaults.implicitWhisperAtmosphere = false;

  const resA = resolveCueStyle(classicWithWhisperBg, {});
  const resB = resolveCueStyle(classicWithFakeTemplateId, {});
  const resC = resolveCueStyle(whisperWithoutBg, {});

  assert.equal(resA.effective.background.implicitWhisperAtmosphere, true);
  assert.equal(resB.effective.background.implicitWhisperAtmosphere, false);
  assert.equal(resC.effective.background.implicitWhisperAtmosphere, false);

  // Swapping templateId metadata alone must yield identical effective output & diagnostics.
  const classicPlain = cloneTemplateStyle('classic');
  const resPlain = resolveCueStyle(classicPlain, {});
  assert.deepEqual(resB.effective, resPlain.effective);
  assert.deepEqual(resB.diagnostics, resPlain.diagnostics);
});

test('resolveCueStyle handles hookEntrance fallbacks, stage constraints, and diagnostics', () => {
  const whisper = cloneTemplateStyle('whisper');

  const hookActive = resolveCueStyle(whisper, { hook: true });
  assert.equal(hookActive.effective.hookEntranceApplied, true);
  assert.equal(hookActive.effective.entrance.id, 'whisper-grapheme');

  const hookDisabledNull = resolveCueStyle(whisper, {
    hook: true,
    styleOverride: { effects: { hookEntrance: null } },
  });
  assert.equal(hookDisabledNull.ownership.effects.hookEntrance, 'disabled');
  assert.equal(hookDisabledNull.effective.hookEntranceApplied, false);
  assert.equal(hookDisabledNull.effective.entrance.id, 'whisper-rise');

  const hookDisabledNone = resolveCueStyle(whisper, {
    hook: true,
    styleOverride: { effects: { hookEntrance: { id: 'none' } } },
  });
  assert.equal(hookDisabledNone.ownership.effects.hookEntrance, 'replaced');
  assert.equal(hookDisabledNone.effective.hookEntranceApplied, true);
  assert.deepEqual(hookDisabledNone.effective.entrance, { id: 'none' });

  const nonHookWithNoneHook = resolveCueStyle(whisper, {
    hook: false,
    styleOverride: { effects: { hookEntrance: { id: 'none' } } },
  });
  assert.equal(nonHookWithNoneHook.effective.hookEntranceApplied, false);
  assert.equal(nonHookWithNoneHook.effective.entrance.id, 'whisper-rise');

  // Explicit song timing overrides whisper-stack -> single AND supersedes aurora-trail.
  whisper.effects.exit = { id: 'aurora-trail', duration: 0.9 };
  const timingRes = resolveCueStyle(whisper, {}, { explicitSongTiming: true });
  assert.equal(timingRes.effective.stage, 'single');
  assert.deepEqual(timingRes.effective.exit, { id: 'none' });
  assert.ok(
    timingRes.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.TIMING_OVERRIDES_STAGE_HISTORY),
  );
  assert.ok(
    timingRes.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.STAGE_SUPERSEDES_TRAIL),
  );

  // Lyric flow + bottom/perspective auto-pins line outside flow + degrades aurora-trail.
  const flowAurora = cloneTemplateStyle('aurora');
  flowAurora.stage = { id: 'lyric-flow' };
  const bottomFlow = resolveCueStyle(flowAurora, {
    styleOverride: { layout: { position: 'bottom' } },
  });
  assert.equal(bottomFlow.effective.pinnedOutsideFlow, true);
  assert.deepEqual(bottomFlow.effective.exit, { id: 'none' });
  assert.ok(bottomFlow.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.FLOW_AUTO_PINNED));
  assert.ok(bottomFlow.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.STAGE_SUPERSEDES_TRAIL));

  // Manual flowParticipation: 'pinned' pins cleanly without auto-pinned constraint warning.
  const manualPinned = resolveCueStyle(flowAurora, {
    styleOverride: { flowParticipation: 'pinned' },
  });
  assert.equal(manualPinned.effective.pinnedOutsideFlow, true);
  assert.equal(
    manualPinned.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.FLOW_AUTO_PINNED),
    false,
  );

  // Ink reveal on non-hook line + emphasized word with wordAnim: none emit warnings.
  const classicInk = cloneTemplateStyle('classic');
  classicInk.effects.entrance = { id: 'ink-reveal' };
  classicInk.effects.wordAnim = { id: 'none' };
  const inkWordRes = resolveCueStyle(classicInk, {
    hook: false,
    words: [{ text: 're-main', emphasis: true }],
  });
  assert.ok(inkWordRes.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.INK_REQUIRES_HOOK));
  assert.ok(inkWordRes.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.WORD_EMPHASIS_INACTIVE));

  // Web Match emits info diagnostic and reports nativeActive: false.
  const webMatch = cloneTemplateStyle('web-match');
  const webRes = resolveCueStyle(webMatch, {});
  assert.equal(webRes.effective.nativeActive, false);
  assert.ok(webRes.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.WEB_MATCH_STRATEGY));
});

test('diffStyleToOverride and resetOverridePath compute minimal overrides and round-trip to undefined', () => {
  const project = cloneTemplateStyle('aurora');
  const target = cloneTemplateStyle('hk97');

  // Same style -> undefined override
  assert.equal(diffStyleToOverride(project, cloneTemplateStyle('aurora')), undefined);

  const sparse = diffStyleToOverride(project, target);
  assert.ok(sparse);
  assert.equal(sparse.typography.font, 'times');
  assert.equal(sparse.layout.position, 'bottom');
  assert.deepEqual(sparse.effects.entrance, { id: 'fade-in', duration: 0.4 });
  assert.deepEqual(sparse.effects.exit, { id: 'fade-out', duration: 0.4 });
  assert.deepEqual(sparse.effects.wordAnim, { id: 'none' });
  // Continuous matches ('none' on both) so it must not appear in sparse override.
  assert.equal('continuous' in sparse.effects, false);

  // Resolving project + sparse matches target's line-overridable fields.
  const resolved = resolveCueStyle(project, { styleOverride: sparse });
  assert.deepEqual(resolved.resolved.typography, target.typography);
  assert.deepEqual(resolved.resolved.appearance, target.appearance);
  assert.deepEqual(resolved.resolved.layout, target.layout);
  assert.deepEqual(resolved.resolved.effects, target.effects);

  // Same-ID param diff emits only changed param, not unchanged sibling params.
  const modifiedAurora = cloneTemplateStyle('aurora');
  modifiedAurora.effects.entrance.duration = 1.25;
  const smallDiff = diffStyleToOverride(project, modifiedAurora);
  assert.deepEqual(smallDiff, {
    effects: { entrance: { id: 'aurora-rise', duration: 1.25 } },
  });

  // Step-by-step reset prunes parents and returns undefined when empty.
  const withoutDuration = resetOverridePath(smallDiff, 'effects.entrance.duration');
  assert.deepEqual(withoutDuration, { effects: { entrance: { id: 'aurora-rise' } } });
  const cleared = resetOverridePath(withoutDuration, 'effects.entrance');
  assert.equal(cleared, undefined);

  // Input must remain unmutated.
  assert.equal(smallDiff.effects.entrance.duration, 1.25);

  // hookEntrance: undefined vs null vs { id: 'none' } diff semantics.
  const whisperBase = cloneTemplateStyle('whisper');
  const whisperNoHookSlot = cloneTemplateStyle('whisper');
  delete whisperNoHookSlot.effects.hookEntrance;
  assert.equal(diffStyleToOverride(whisperBase, whisperNoHookSlot).effects.hookEntrance, null);

  const whisperExplicitNoneHook = cloneTemplateStyle('whisper');
  whisperExplicitNoneHook.effects.hookEntrance = { id: 'none' };
  assert.deepEqual(diffStyleToOverride(whisperBase, whisperExplicitNoneHook).effects.hookEntrance, {
    id: 'none',
  });

  // Project-only fields are rejected on CueStyleOverride.
  assert.throws(() => validateCueStyleOverride({ stage: { id: 'single' } }), /stage/);
  assert.throws(() => validateCueStyleOverride({ strategy: 'web-match' }), /strategy/);
});

test('supports all approved creative compositions, continuous disable, and strict input purity', () => {
  // 1. Classic with all five historical shared motions active simultaneously.
  const classicShared = cloneTemplateStyle('classic');
  classicShared.stage = { id: 'lyric-flow' };
  classicShared.effects.entrance = { id: 'web-entry' };
  classicShared.effects.hookEntrance = { id: 'ink-reveal' };
  classicShared.effects.wordAnim = { id: 'karaoke-wipe' };
  classicShared.effects.continuous = { id: 'hold-drift', amountEm: -0.18 };

  const classicHookRes = resolveCueStyle(classicShared, { hook: true });
  assert.equal(classicHookRes.effective.stage, 'lyric-flow');
  assert.equal(classicHookRes.effective.pinnedOutsideFlow, false);
  assert.equal(classicHookRes.effective.hookEntranceApplied, true);
  assert.equal(classicHookRes.effective.entrance.id, 'ink-reveal');
  assert.equal(classicHookRes.effective.wordAnim.id, 'karaoke-wipe');
  assert.deepEqual(classicHookRes.effective.continuous, { id: 'hold-drift', amountEm: -0.18 });
  assert.equal(classicHookRes.diagnostics.length, 0);

  // Classic Flow with pinned cinematic line (perspective overrides flow column participation).
  const pinnedPerspective = resolveCueStyle(classicShared, {
    perspective: { corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] },
  });
  assert.equal(pinnedPerspective.effective.pinnedOutsideFlow, true);
  assert.ok(pinnedPerspective.diagnostics.some((d) => d.code === DIAGNOSTIC_CODES.FLOW_AUTO_PINNED));

  // 2. Aurora with aurora-trail AND intentional hold-drift.
  const auroraDrift = cloneTemplateStyle('aurora');
  auroraDrift.effects.continuous = { id: 'hold-drift', amountEm: 0.1 };
  const auroraRes = resolveCueStyle(auroraDrift, {});
  assert.equal(auroraRes.effective.exit.id, 'aurora-trail');
  assert.equal(auroraRes.effective.continuous.id, 'hold-drift');

  // Line explicitly disabling inherited continuous motion returns 'none' while preserving project.
  const lineNoDrift = resolveCueStyle(auroraDrift, {
    styleOverride: { effects: { continuous: { id: 'none' } } },
  });
  assert.deepEqual(lineNoDrift.effective.continuous, { id: 'none' });
  assert.equal(lineNoDrift.ownership.effects.continuous, 'replaced');
  assert.equal(auroraDrift.effects.continuous.id, 'hold-drift');

  // 3. Indie R&B with intentional Hold Drift (no preset-name restriction).
  const indieDrift = cloneTemplateStyle('indie-rnb');
  indieDrift.effects.continuous = { id: 'hold-drift', amountEm: 0.08 };
  const indieRes = resolveCueStyle(indieDrift, {});
  assert.equal(indieRes.effective.font.font, 'cormorant');
  assert.equal(indieRes.effective.entrance.id, 'fade-in');
  assert.equal(indieRes.effective.continuous.id, 'hold-drift');
  assert.equal(indieRes.diagnostics.length, 0);

  // 4. HK97 with intentional Karaoke Wipe (no preset-name restriction).
  const hk97Wipe = cloneTemplateStyle('hk97');
  hk97Wipe.effects.wordAnim = { id: 'karaoke-wipe' };
  const hk97Res = resolveCueStyle(hk97Wipe, { words: [{ text: 'mưa', emphasis: true }] });
  assert.equal(hk97Res.effective.font.font, 'times');
  assert.equal(hk97Res.effective.wordAnim.id, 'karaoke-wipe');
  assert.equal(hk97Res.diagnostics.length, 0);

  // 5. Frozen inputs prove zero mutation across resolveCueStyle & resetOverridePath.
  const frozenProject = Object.freeze({
    ...cloneTemplateStyle('whisper'),
    backgroundDefaults: Object.freeze({ implicitShade: true, implicitWhisperAtmosphere: true }),
  });
  const frozenCue = Object.freeze({
    hook: true,
    styleOverride: Object.freeze({
      typography: Object.freeze({ font: 'sans', fontStyle: undefined }),
    }),
  });
  const frozenCtx = Object.freeze({ explicitSongTiming: false, hasVideo: true });
  const pureRes = resolveCueStyle(frozenProject, frozenCue, frozenCtx);
  assert.equal(pureRes.effective.font.font, 'sans');
  assert.equal(resetOverridePath(frozenCue.styleOverride, 'typography.font'), undefined);
});

test('resolveCueStyle reports accurate participatesInStageHistory across stages and cue modes', () => {
  const single = cloneTemplateStyle('aurora');
  assert.equal(resolveCueStyle(single, {}).effective.participatesInStageHistory, false);

  const flow = cloneTemplateStyle('classic');
  flow.stage = { id: 'lyric-flow' };
  assert.equal(resolveCueStyle(flow, {}).effective.participatesInStageHistory, true);
  assert.equal(
    resolveCueStyle(flow, { styleOverride: { flowParticipation: 'pinned' } }).effective
      .participatesInStageHistory,
    false,
  );
  assert.equal(
    resolveCueStyle(flow, { styleOverride: { layout: { position: 'bottom' } } }).effective
      .participatesInStageHistory,
    false,
  );
  // Perspective-only cues keep Flow history rows while pinning outside flow when active.
  const perspFlow = resolveCueStyle(flow, {
    perspective: { corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] },
  });
  assert.equal(perspFlow.effective.pinnedOutsideFlow, true);
  assert.equal(perspFlow.effective.participatesInStageHistory, true);

  const whisper = cloneTemplateStyle('whisper');
  assert.equal(resolveCueStyle(whisper, {}).effective.participatesInStageHistory, true);
  assert.equal(
    resolveCueStyle(whisper, { styleOverride: { layout: { position: 'bottom' } } }).effective
      .participatesInStageHistory,
    true,
  );
  assert.equal(
    resolveCueStyle(whisper, { styleOverride: { flowParticipation: 'pinned' } }).effective
      .participatesInStageHistory,
    false,
  );
  assert.equal(
    resolveCueStyle(whisper, { styleOverride: { effects: { exit: { id: 'fade-out' } } } }).effective
      .participatesInStageHistory,
    false,
  );
  assert.equal(
    resolveCueStyle(whisper, {}, { explicitSongTiming: true }).effective.participatesInStageHistory,
    false,
  );

  const webMatch = cloneTemplateStyle('web-match');
  assert.equal(resolveCueStyle(webMatch, {}).effective.participatesInStageHistory, false);
});

test('F3 & F4: whisper-grapheme requires no hook when selected directly and karaoke-wipe inherits emphasisTiming', () => {
  const directGrapheme = cloneTemplateStyle('classic');
  directGrapheme.effects.entrance = { id: 'whisper-grapheme', duration: 0.52 };
  const nonHookDirect = resolveCueStyle(directGrapheme, { hook: false });
  assert.equal(nonHookDirect.effective.entrance.id, 'whisper-grapheme');
  assert.equal(nonHookDirect.diagnostics.length, 0);

  // Project karaoke-wipe with always timing inherits across { id: 'karaoke-wipe' } cue override;
  // switching from another wordAnim to karaoke-wipe hydrates documented default 'active'.
  const projectAlwaysWipe = cloneTemplateStyle('aurora');
  projectAlwaysWipe.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };
  const sameIdCue = resolveCueStyle(projectAlwaysWipe, {
    styleOverride: { effects: { wordAnim: { id: 'karaoke-wipe' } } },
  });
  assert.deepEqual(sameIdCue.effective.wordAnim, {
    id: 'karaoke-wipe',
    emphasisTiming: 'always',
  });

  const switchedToWipe = resolveCueStyle(cloneTemplateStyle('indie-rnb'), {
    styleOverride: { effects: { wordAnim: { id: 'karaoke-wipe' } } },
  });
  assert.deepEqual(switchedToWipe.effective.wordAnim, {
    id: 'karaoke-wipe',
    emphasisTiming: 'active',
  });

  const targetAlways = cloneTemplateStyle('aurora');
  targetAlways.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };
  const diff = diffStyleToOverride(projectAlwaysWipe, targetAlways);
  assert.equal(diff, undefined);

  const overrideWithTiming = {
    effects: { wordAnim: { id: 'karaoke-wipe', emphasisTiming: 'always' } },
  };
  assert.deepEqual(resetOverridePath(overrideWithTiming, 'effects.wordAnim.emphasisTiming'), {
    effects: { wordAnim: { id: 'karaoke-wipe' } },
  });
});
