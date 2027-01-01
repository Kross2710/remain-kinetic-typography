import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectAuroraTrailOutgoing,
  computeComposableLineState,
  computeTextShadow,
} from '../composable-motion.mjs';
import { EFFECT_REGISTRY } from '../effect-registry.mjs';
import { validateProjectV2 } from '../project-v2.mjs';
import { resolveCueStyle } from '../style-resolve.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

const makeCue = (text = 'Love remains inside', start = 0, extra = {}) => {
  const words = text.split(/\s+/).map((w, i) => ({
    text: w,
    start: Math.round((start + i * 0.25) * 1000) / 1000,
    ...(i === 1 ? { emphasis: true } : {}),
  }));
  return { text, start, words, ...extra };
};

test('composable-motion composes fades cleanly on short cues without blocking aurora-rise', () => {
  const style = cloneTemplateStyle('aurora');
  style.effects.exit = { id: 'fade-out', duration: 0.4 };
  const cue = makeCue('Short glowing line', 0);
  const resolved = resolveCueStyle(style, cue);

  // Near start: fadeOpacity is 1 (fade-in not enabled), aurora-rise drives word entrance!
  const early = computeComposableLineState({
    cue,
    resolvedCue: resolved,
    time: 0.1,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(early.lineOpacity, 1);
  assert.ok(early.words[0].risePct > 0);
  assert.ok(early.words[0].opacity < 1);
  assert.ok(early.words[0].blurPx > 0);

  // Near end (1.8s of 2.0s cue): fade-out ramps line opacity down without outgoing trail.
  const late = computeComposableLineState({
    cue,
    resolvedCue: resolved,
    time: 1.8,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.ok(late.lineOpacity > 0 && late.lineOpacity < 1);

  // Both fade-in + fade-out on a short 0.4s cue compress symmetrically via cueFade.
  const fadeStyle = cloneTemplateStyle('indie-rnb');
  const shortMid = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(fadeStyle, cue),
    time: 0.2,
    end: 0.4,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(shortMid.lineOpacity, 1);
  const shortEnd = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(fadeStyle, cue),
    time: 0.35,
    end: 0.4,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.ok(shortEnd.lineOpacity > 0 && shortEnd.lineOpacity < 1);
});

test('ink-reveal + karaoke-wipe and whisper-grapheme + karaoke-wipe share graphemes without channel conflict', () => {
  const hookCue = makeCue('Love stays forever', 0, { hook: true });

  const inkWipeStyle = cloneTemplateStyle('indie-rnb');
  inkWipeStyle.typography.font = 'serif';
  inkWipeStyle.typography.fontStyle = 'normal';
  inkWipeStyle.effects.entrance = { id: 'ink-reveal' };
  inkWipeStyle.effects.wordAnim = { id: 'karaoke-wipe' };
  const inkState = computeComposableLineState({
    cue: hookCue,
    resolvedCue: resolveCueStyle(inkWipeStyle, hookCue),
    time: 0.2,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(inkState.inkActive, true);
  assert.equal(inkState.clipOverflow, 'visible');
  assert.ok(inkState.words[0].glyphs.every((g) => g.held === true && g.wipeFill !== undefined));
  assert.ok(inkState.words[1].glyphs.some((g) => g.opacity < 1 && g.blur > 0));
  assert.equal(inkState.words[0].opacity, 1);

  // Non-hook cue must NOT trigger ink-reveal grapheme splitting.
  const nonHookCue = makeCue('Plain line here', 0, { hook: false });
  const nonHookInk = computeComposableLineState({
    cue: nonHookCue,
    resolvedCue: resolveCueStyle(inkWipeStyle, nonHookCue),
    time: 0.2,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(nonHookInk.inkActive, false);
  // Graphemes only created for karaoke-wipe (no ink opacity/blur)
  assert.equal(nonHookInk.words[0].glyphs[0].opacity, undefined);
  assert.notEqual(nonHookInk.words[0].glyphs[0].wipeFill, undefined);

  // Whisper grapheme + karaoke wipe
  const whisperWipe = cloneTemplateStyle('whisper');
  whisperWipe.effects.wordAnim = { id: 'karaoke-wipe' };
  const wgState = computeComposableLineState({
    cue: hookCue,
    resolvedCue: resolveCueStyle(whisperWipe, hookCue),
    time: 0.25,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(wgState.whisperGraphemeActive, true);
  assert.ok(wgState.words[0].glyphs.every((g) => g.opacity !== undefined && g.wipeFill !== undefined));

  // Whisper grapheme + whisper-soft (without karaoke-wipe) retains word color highlighting
  const whisperSoftHook = cloneTemplateStyle('whisper');
  const wsHookState = computeComposableLineState({
    cue: hookCue,
    resolvedCue: resolveCueStyle(whisperSoftHook, hookCue),
    time: 0.2,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(wsHookState.whisperGraphemeActive, true);
  assert.ok(wsHookState.words[0].colorMix > 0.5);
  assert.ok(wsHookState.words[0].glyphs.every((g) => g.wipeFill === undefined));
});

test('bundled single-weight fonts never receive synthetic bold 700 while system fonts keep emphasis bold', () => {
  const cue = makeCue('Soft emphasized word', 0);

  const cormorantClassic = cloneTemplateStyle('classic');
  cormorantClassic.typography.font = 'cormorant';
  cormorantClassic.typography.fontStyle = 'italic';
  const cormorantState = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(cormorantClassic, cue),
    time: 0.3,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(cormorantState.fontWeight, 500);
  assert.equal(cormorantState.fontStyle, 'italic');
  assert.equal(cormorantState.words[1].emphasized, true);
  assert.equal(cormorantState.words[1].fontWeight, undefined);

  const timesAurora = cloneTemplateStyle('aurora');
  timesAurora.typography.font = 'times';
  timesAurora.typography.fontStyle = 'italic';
  const timesState = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(timesAurora, cue),
    time: 0.3,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(timesState.fontWeight, 400);
  assert.equal(timesState.words[1].fontWeight, undefined);

  const serifAurora = cloneTemplateStyle('aurora');
  const serifState = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(serifAurora, cue),
    time: 0.3,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(serifState.words[1].fontWeight, 700);
});

test('hold-drift composes additively with fade-in and aurora-trail without reading templateId', () => {
  const baseStyle = cloneTemplateStyle('indie-rnb');
  baseStyle.effects.continuous = { id: 'hold-drift', amountEm: -0.18 };
  const styleAltTemplateA = { ...baseStyle, templateId: 'classic' };
  const styleAltTemplateB = { ...baseStyle };
  delete styleAltTemplateB.templateId;

  const cue = makeCue('Floating cinema line', 0);
  const resA = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(styleAltTemplateA, cue),
    time: 2.5,
    end: 4.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  const resB = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(styleAltTemplateB, cue),
    time: 2.5,
    end: 4.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.deepEqual(resA, resB);
  assert.equal(resA.hasDrift, true);
  assert.ok(resA.driftPx < -1);
  assert.ok(resA.transform.includes('translateY('));

  // With outgoing aurora-trail motion = 0.5, scale/lift/blur/opacity compose additively
  const trailing = computeComposableLineState({
    cue,
    resolvedCue: resolveCueStyle(baseStyle, cue),
    time: 2.5,
    end: 4.0,
    fps: 30,
    scale: 720,
    height: 1280,
    exitMotion: 0.5,
  });
  assert.equal(trailing.lineOpacity, 0.5);
  assert.equal(trailing.filter, 'blur(2px)');
  assert.ok(trailing.transform.includes('scale('));
});

test('validateProjectV2 accepts canonical compositions and computeTextShadow handles all shadow presets', () => {
  const project = validateProjectV2({
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 90,
    style: cloneTemplateStyle('classic'),
    cues: [makeCue('Valid V2 cue', 0)],
  });
  assert.equal(project.version, 2);
  assert.equal(computeTextShadow('none', true), undefined);
  assert.equal(computeTextShadow('subtle', false), undefined);
  assert.equal(computeTextShadow('subtle', true), '0 2px 10px #000b');
  assert.equal(computeTextShadow('whisper', false), '0 1px 8px #140b14b3');
  assert.equal(computeTextShadow('whisper', true), '0 2px 12px #08060cdb');
});

test('collectAuroraTrailOutgoing handles mixed trail durations, intervening exits, and registry max bound', () => {
  const auroraStyle = cloneTemplateStyle('aurora');

  // 1. Reported 3-cue case: Cue 0 (1.5s trail) stays visible at t=1.3s (frame 39) while Cue 1 (0.2s) expired.
  const mixedCues = [
    makeCue('Long trail zero', 0, {
      styleOverride: { effects: { exit: { id: 'aurora-trail', duration: 1.5 } } },
    }),
    makeCue('Short trail one', 0.5, {
      styleOverride: { effects: { exit: { id: 'aurora-trail', duration: 0.2 } } },
    }),
    makeCue('Active line two', 1.0),
  ];
  const mixedResolved = mixedCues.map((cue) => resolveCueStyle(auroraStyle, cue));
  const atF39 = collectAuroraTrailOutgoing({
    songCues: mixedCues,
    resolvedSongCues: mixedResolved,
    line: 2,
    time: 39 / 30,
    fps: 30,
  });
  assert.equal(atF39.length, 1);
  assert.equal(atF39[0].index, 0);
  assert.equal(atF39[0].lastTime, 14 / 30);
  const p = 0.8 / 1.5;
  assert.ok(Math.abs(atF39[0].motion - p * p * (3 - 2 * p)) < 1e-6);

  // 2. Simultaneously active trails appear oldest-to-newest.
  const atF18 = collectAuroraTrailOutgoing({
    songCues: mixedCues,
    resolvedSongCues: mixedResolved,
    line: 1,
    time: 18 / 30,
    fps: 30,
  });
  assert.deepEqual(
    atF18.map((item) => item.index),
    [0],
  );
  const atF33 = collectAuroraTrailOutgoing({
    songCues: mixedCues,
    resolvedSongCues: mixedResolved,
    line: 2,
    time: 33 / 30,
    fps: 30,
  });
  assert.deepEqual(
    atF33.map((item) => item.index),
    [0, 1],
  );

  // 3. Intervening cues with exit: 'none' or 'fade-out' are skipped without stopping scan for Cue 0.
  const interveningCues = [
    makeCue('Max trail zero', 0, {
      styleOverride: { effects: { exit: { id: 'aurora-trail', duration: 2.0 } } },
    }),
    makeCue('Intervening none', 0.4, {
      styleOverride: { effects: { exit: { id: 'none' } } },
    }),
    makeCue('Intervening fade-out', 0.8, {
      styleOverride: { effects: { exit: { id: 'fade-out', duration: 0.4 } } },
    }),
    makeCue('Active line three', 1.2),
  ];
  const interveningResolved = interveningCues.map((cue) => resolveCueStyle(auroraStyle, cue));
  const atIntervening = collectAuroraTrailOutgoing({
    songCues: interveningCues,
    resolvedSongCues: interveningResolved,
    line: 3,
    time: 1.5,
    fps: 30,
  });
  assert.deepEqual(
    atIntervening.map((item) => item.index),
    [0],
  );

  // 4. Exact expiry boundary (`age === exitDur`) & authoritative registry duration max bound (`2s`).
  const maxDur = EFFECT_REGISTRY.exit['aurora-trail'].paramBounds.duration.max;
  assert.equal(
    collectAuroraTrailOutgoing({
      songCues: mixedCues,
      resolvedSongCues: mixedResolved,
      line: 2,
      time: 0.5 + maxDur,
      fps: 30,
    }).length,
    0,
  );
  const maxCues = [
    makeCue('Full bound cue', 0, {
      styleOverride: { effects: { exit: { id: 'aurora-trail', duration: maxDur } } },
    }),
    makeCue('Next cue', 0.5),
  ];
  const maxResolved = maxCues.map((cue) => resolveCueStyle(auroraStyle, cue));
  assert.equal(
    collectAuroraTrailOutgoing({
      songCues: maxCues,
      resolvedSongCues: maxResolved,
      line: 1,
      time: 0.5 + maxDur - 1 / 30,
      fps: 30,
    }).length,
    1,
  );
  assert.equal(
    collectAuroraTrailOutgoing({
      songCues: maxCues,
      resolvedSongCues: maxResolved,
      line: 1,
      time: 0.5 + maxDur,
      fps: 30,
    }).length,
    0,
  );
});

test('F3: direct whisper-grapheme animates non-hook cues while whisper hookEntrance stays conditional', () => {
  const nonHookCue = makeCue('Direct grapheme whisper', 0, { hook: false });
  const directStyle = cloneTemplateStyle('classic');
  directStyle.effects.entrance = { id: 'whisper-grapheme', duration: 0.52 };
  const directState = computeComposableLineState({
    cue: nonHookCue,
    resolvedCue: resolveCueStyle(directStyle, nonHookCue),
    time: 0.15,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(directState.whisperGraphemeActive, true);
  assert.equal(directState.clipOverflow, 'visible');
  assert.ok(directState.words[1].glyphs.some((g) => g.opacity < 1 && g.blur > 0));

  // Default whisper template has entrance whisper-rise & hookEntrance whisper-grapheme:
  // non-hook stays whisper-rise, hook: true + null -> whisper-rise, hook: true + none -> none.
  const whisperDefault = cloneTemplateStyle('whisper');
  const plainWhisper = computeComposableLineState({
    cue: nonHookCue,
    resolvedCue: resolveCueStyle(whisperDefault, nonHookCue),
    time: 0.15,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(plainWhisper.whisperGraphemeActive, false);
  assert.equal(plainWhisper.words[0].glyphs, null);

  const hookNullCue = makeCue('Hook null falls back', 0, {
    hook: true,
    styleOverride: { effects: { hookEntrance: null } },
  });
  assert.equal(
    computeComposableLineState({
      cue: hookNullCue,
      resolvedCue: resolveCueStyle(whisperDefault, hookNullCue),
      time: 0.15,
      end: 2.0,
      fps: 30,
      scale: 720,
      height: 1280,
    }).whisperGraphemeActive,
    false,
  );

  // Ink Reveal remains strictly hook-gated.
  const directInkStyle = cloneTemplateStyle('classic');
  directInkStyle.effects.entrance = { id: 'ink-reveal' };
  const nonHookInkState = computeComposableLineState({
    cue: nonHookCue,
    resolvedCue: resolveCueStyle(directInkStyle, nonHookCue),
    time: 0.15,
    end: 2.0,
    fps: 30,
    scale: 720,
    height: 1280,
  });
  assert.equal(nonHookInkState.inkActive, false);
});

test('F4: karaoke-wipe emphasisTiming controls before/during/after bold timing and preserves bundled faux-bold guard', () => {
  // words[0]=0.0, words[1]=0.25 (emphasis: true), words[2]=0.5
  const cue = makeCue('Before active after', 0);

  for (const templateId of ['classic', 'aurora']) {
    const activeStyle = cloneTemplateStyle(templateId);
    activeStyle.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'active' };
    const alwaysStyle = cloneTemplateStyle(templateId);
    alwaysStyle.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };

    const checkTiming = (style, t) =>
      computeComposableLineState({
        cue,
        resolvedCue: resolveCueStyle(style, cue),
        time: t,
        end: 2.0,
        fps: 30,
        scale: 720,
        height: 1280,
      }).words[1].fontWeight;

    // Before emphasized word starts (t=0.10): 'active' is unbolded, 'always' is bold 700.
    assert.equal(checkTiming(activeStyle, 0.1), undefined);
    assert.equal(checkTiming(alwaysStyle, 0.1), 700);
    // During emphasized word window (t=0.35): both bold 700.
    assert.equal(checkTiming(activeStyle, 0.35), 700);
    assert.equal(checkTiming(alwaysStyle, 0.35), 700);
    // After emphasized word passes (t=0.65, while words[2] is active; highlighted stays true):
    // both retain 700 matching V1 highlighted = i===active || (emphasized && time>=word.start).
    assert.equal(checkTiming(activeStyle, 0.65), 700);
    assert.equal(checkTiming(alwaysStyle, 0.65), 700);
  }

  // Bundled single-weight fonts never receive 700 bold regardless of emphasisTiming or templateId.
  for (const font of ['cormorant', 'times']) {
    const bundledStyle = cloneTemplateStyle('aurora');
    bundledStyle.typography.font = font;
    bundledStyle.typography.fontStyle = 'italic';
    bundledStyle.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };
    const state = computeComposableLineState({
      cue,
      resolvedCue: resolveCueStyle(bundledStyle, cue),
      time: 0.35,
      end: 2.0,
      fps: 30,
      scale: 720,
      height: 1280,
    });
    assert.equal(state.words[1].fontWeight, undefined);
  }
});
