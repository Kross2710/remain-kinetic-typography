import assert from 'node:assert/strict';
import test from 'node:test';
import { computeComposableLineState, computeTextShadow } from '../composable-motion.mjs';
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

  // Non-hook cue must NOT trigger ink-reveal or whisper-grapheme grapheme splitting.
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
