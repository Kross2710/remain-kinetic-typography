/**
 * Pure frame-derived state calculator for REMAIN Studio V2 composable lyrics.
 * Combines resolved typography, appearance, layout, entrance, hook entrance,
 * exit, word animation, and continuous drift channels with zero dependency on
 * `templateId` metadata.
 */

import { cueFade } from './cue-fade.mjs';
import { EFFECT_REGISTRY } from './effect-registry.mjs';
import { activeAt } from './project.mjs';
import {
  holdDrift,
  inkFrame,
  karaokeFill,
  webEntry,
  wordRise,
} from './shared-motion.mjs';
import { whisperEase, whisperGraphemes } from './whisper.mjs';

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smoothstep = (value) => {
  const p = clamp01(value);
  return p * p * (3 - 2 * p);
};

/**
 * Collects active outgoing `aurora-trail` cues preceding `line`, ordered oldest-to-newest.
 * Scans up to the registry maximum duration bound so shorter per-line trails do not cut off
 * still-active longer predecessor trails.
 */
export function collectAuroraTrailOutgoing({ songCues, resolvedSongCues, line, time, fps }) {
  const maxTrailDuration = EFFECT_REGISTRY.exit['aurora-trail'].paramBounds.duration.max;
  const outgoing = [];
  for (let i = line - 1; i >= 0; i--) {
    const nextStart = songCues[i + 1].start;
    const age = time - nextStart;
    if (age >= maxTrailDuration) {
      break;
    }
    const pastExit = resolvedSongCues[i]?.effective.exit;
    if (pastExit?.id !== 'aurora-trail') {
      continue;
    }
    const exitDur = pastExit.duration;
    if (age < 0 || age >= exitDur) {
      continue;
    }
    const past = songCues[i];
    const lastFrame = Math.ceil(nextStart * fps) - 1;
    outgoing.unshift({
      index: i,
      lastTime: Math.max(past.start, lastFrame / fps),
      motion: smoothstep(age / exitDur),
    });
  }
  return outgoing;
}

/** Computes CSS textShadow for the normalized shadow preset and background video state. */
export function computeTextShadow(shadow, hasVideo) {
  if (shadow === 'none') {
    return undefined;
  }
  if (shadow === 'whisper') {
    return hasVideo ? '0 2px 12px #08060cdb' : '0 1px 8px #140b14b3';
  }
  return hasVideo ? '0 2px 10px #000b' : undefined;
}

function computeLineFade({ entrance, exit, time, fadeStart, end, fps }) {
  const fadeInDur = entrance.id === 'fade-in' ? entrance.duration : 0;
  const fadeOutDur = exit.id === 'fade-out' ? exit.duration : 0;
  if (fadeInDur <= 0 && fadeOutDur <= 0) {
    return { hasFade: false, opacity: 1 };
  }
  const duration = Math.max(end - fadeStart, 1 / fps);
  return {
    hasFade: true,
    opacity: cueFade(time - fadeStart, duration, fadeInDur, fadeOutDur).opacity,
  };
}

function mixFloat(light) {
  return Math.max(0, Math.min(1, light));
}

/**
 * Evaluates all per-line, per-word, and per-grapheme animation channels
 * from a resolved cue style and frame clock. Never reads `templateId`.
 */
export function computeComposableLineState({
  cue,
  resolvedCue,
  time,
  end,
  fadeStart = cue.start,
  fps = 30,
  scale,
  height,
  hasVideo = false,
  exitMotion,
}) {
  const { resolved, effective } = resolvedCue;
  const { typography, appearance, layout } = resolved;
  const { entrance, exit, wordAnim, continuous, font } = effective;

  const offset = time - cue.start;
  const longTextFactor =
    cue.text.length > 60 ? (typography.sizeBaseRatio <= 0.09 ? 0.82 : 0.8) : 1;
  const size = scale * typography.sizeBaseRatio * longTextFactor * typography.size;

  const { opacity: fadeOpacity } = computeLineFade({
    entrance,
    exit,
    time,
    fadeStart,
    end,
    fps,
  });

  const words = cue.words ?? [];
  const wordCount = words.length;
  const activeWordIndex = activeAt([cue], time)[1];

  // 1. Entrance channel resolution (mutually exclusive entrance module per cue).
  const isHook = cue.hook === true;
  const inkActive = entrance.id === 'ink-reveal' && isHook;
  const whisperGraphemeActive = entrance.id === 'whisper-grapheme';

  let entryEnd = 0;
  let entranceOpacity = 1;
  let entranceBlur = 0;
  let entranceLiftPx = 0;
  let entranceZoom = 1;

  let graphemeArrays = null;
  let inkHeld = null;
  let inkOrders = null;
  let whisperGap = 0;

  if (entrance.id === 'fade-in') {
    entryEnd = entrance.duration;
  } else if (entrance.id === 'classic-rise') {
    entryEnd = entrance.duration + Math.max(0, wordCount - 1) * entrance.stagger;
  } else if (entrance.id === 'aurora-rise') {
    const incoming = smoothstep(offset / entrance.duration);
    entranceLiftPx = (1 - incoming) * 0.14 * size;
    entryEnd = entrance.duration + Math.max(0, wordCount - 1) * entrance.stagger;
  } else if (entrance.id === 'whisper-rise') {
    const cappedStagger =
      wordCount > 1 ? Math.min(entrance.stagger, 0.4 / (wordCount - 1)) : 0;
    const incoming = whisperEase(offset / entrance.duration);
    entranceLiftPx = (1 - incoming) * 0.11 * size;
    entryEnd = entrance.duration + Math.max(0, wordCount - 1) * cappedStagger;
  } else if (whisperGraphemeActive) {
    graphemeArrays = words.map((w) => whisperGraphemes(w.text));
    const totalGlyphs = graphemeArrays.reduce((sum, list) => sum + list.length, 0);
    whisperGap = totalGlyphs > 1 ? Math.min(0.042, 0.48 / (totalGlyphs - 1)) : 0;
    const incoming = whisperEase(offset / entrance.duration);
    entranceLiftPx = (1 - incoming) * 0.11 * size;
    entryEnd = entrance.duration + Math.max(0, totalGlyphs - 1) * whisperGap;
  } else if (entrance.id === 'web-entry') {
    const web = webEntry(offset);
    entranceOpacity = web.opacity;
    entranceLiftPx = web.lift;
    entranceZoom = web.zoom;
    entranceBlur = web.blur;
    entryEnd = Math.max(1.25, 1.1 + Math.max(0, wordCount - 1) * 0.05);
  } else if (inkActive) {
    graphemeArrays = words.map((w) => whisperGraphemes(w.text));
    inkHeld = words.map((w) => w.text.toLowerCase().replace(/[^a-z']/g, '') === 'love');
    inkOrders = [];
    let count = 0;
    graphemeArrays.forEach((glyphs, i) => {
      inkOrders[i] = count;
      if (!inkHeld[i]) {
        count += glyphs.length;
      }
    });
    entryEnd = 0.95 + Math.max(0, count - 1) * 0.05;
  }

  // Ensure grapheme array exists if karaoke-wipe is active without a grapheme entrance.
  const needsGraphemes =
    inkActive || whisperGraphemeActive || wordAnim.id === 'karaoke-wipe';
  if (needsGraphemes && !graphemeArrays) {
    graphemeArrays = words.map((w) => whisperGraphemes(w.text));
  }

  // 2. Continuous drift channel (frame-derived, anchored after entryEnd).
  let driftEm = 0;
  const hasDrift = continuous.id === 'hold-drift' || continuous.id === 'whisper-drift';
  if (continuous.id === 'hold-drift') {
    driftEm = holdDrift(offset, entryEnd, continuous.amountEm);
  } else if (continuous.id === 'whisper-drift') {
    driftEm = offset <= entryEnd ? 0 : continuous.amountEm * whisperEase((offset - entryEnd) / 6);
  }
  const driftPx = driftEm * size;

  // 3. Outgoing trail composition (`aurora-trail` motion in [0, 1]).
  const motion = exitMotion ?? 0;
  const lineOpacity = appearance.opacity * (1 - motion) * entranceOpacity * fadeOpacity;
  const totalLiftPx = entranceLiftPx - motion * 0.9 * size + driftPx;
  const totalScale = entranceZoom * (1 - motion * 0.09);
  const totalBlur = entranceBlur + motion * 4;

  let transform;
  if (Math.abs(totalScale - 1) > 1e-6) {
    transform = `translateY(${totalLiftPx}px) scale(${totalScale})`;
  } else if (Math.abs(totalLiftPx) > 1e-6) {
    transform = `translateY(${totalLiftPx}px)`;
  }

  const filter = totalBlur > 1e-6 ? `blur(${totalBlur}px)` : undefined;

  // 4. Per-word and per-grapheme channel composition.
  const whisperWordStagger =
    entrance.id === 'whisper-rise' && wordCount > 1
      ? Math.min(entrance.stagger, 0.4 / (wordCount - 1))
      : 0;
  const clipOverflow =
    inkActive || (whisperGraphemeActive && entrance.id !== 'web-entry') ? 'visible' : 'hidden';

  let whisperGlyphCursor = 0;

  const renderedWords = words.map((word, i) => {
    const next = words[i + 1];
    const emphasized = word.emphasis === true;
    const highlighted = i === activeWordIndex || (emphasized && time >= word.start);

    // Entrance per-word offset & fade/blur:
    let wordRisePct = 0;
    let wordEntranceOpacity = 1;
    let wordBlurPx = 0;

    if (entrance.id === 'classic-rise') {
      const p = clamp01((offset - i * entrance.stagger) / entrance.duration);
      wordRisePct = (1 - p) * 76.5;
    } else if (entrance.id === 'aurora-rise') {
      const p = clamp01((offset - i * entrance.stagger) / entrance.duration);
      const easing = smoothstep(p);
      wordRisePct = (1 - easing) * 56;
      wordEntranceOpacity = easing;
      wordBlurPx = easing < 1 ? (1 - easing) * 4 : 0;
    } else if (entrance.id === 'whisper-rise') {
      const easing = whisperEase((offset - i * whisperWordStagger) / entrance.duration);
      wordRisePct = (1 - easing) * 55;
      wordEntranceOpacity = easing;
    } else if (entrance.id === 'web-entry') {
      wordRisePct = wordRise(offset, i);
    }

    // Word animation channel (`word-color`, `word-opacity`, `word-weight`):
    let colorMix = 0;
    let wordActiveOpacity = 1;
    let boldEmphasis = false;

    if (wordAnim.id === 'none') {
      colorMix = 0;
      wordActiveOpacity = 1;
      boldEmphasis = false;
    } else if (wordAnim.id === 'classic-snap') {
      colorMix = highlighted ? 1 : 0;
      wordActiveOpacity = 0.56 + 0.44 * colorMix;
      boldEmphasis = emphasized && highlighted;
    } else if (wordAnim.id === 'aurora-smooth') {
      if (time >= word.start) {
        const attack = smoothstep((time - word.start) / 0.14);
        const release =
          next && time >= next.start && !emphasized
            ? 1 - smoothstep((time - next.start) / 0.16)
            : 1;
        colorMix = mixFloat(attack * release);
      }
      wordActiveOpacity = 0.56 + 0.44 * colorMix;
      boldEmphasis = emphasized;
    } else if (wordAnim.id === 'whisper-soft') {
      const attack = whisperEase((time - word.start) / 0.13);
      const release =
        emphasized || !next ? 1 : 1 - whisperEase((time - next.start) / 0.18);
      colorMix = mixFloat(attack * release);
      wordActiveOpacity = 0.62 + 0.38 * colorMix;
      boldEmphasis = emphasized;
    } else if (wordAnim.id === 'karaoke-wipe') {
      colorMix = 0;
      wordActiveOpacity = 1;
      boldEmphasis =
        wordAnim.emphasisTiming === 'always' ? emphasized : emphasized && highlighted;
    }

    // Single-weight bundled fonts (Cormorant Garamond 500 italic, HK97 Serif 400 italic)
    // must never receive synthetic bold (700) weight overrides.
    const wordFontWeight = boldEmphasis && !font.bundled ? 700 : undefined;
    const wordOpacity = wordActiveOpacity * wordEntranceOpacity;

    let glyphs = null;
    if (graphemeArrays) {
      const wordGlyphs = graphemeArrays[i];
      const wordEnd = next?.start ?? end;
      glyphs = wordGlyphs.map((glyph, j) => {
        const glyphIndex = whisperGlyphCursor++;
        let glyphOpacity;
        let glyphBlur;
        if (inkActive) {
          const isHeld = inkHeld[i];
          const age = isHeld ? time - word.start : offset;
          const gap = isHeld ? 0.06 : 0.05;
          const stepIndex = isHeld ? j : inkOrders[i] + j;
          const reveal = inkFrame(age, gap, stepIndex, isHeld);
          glyphOpacity = isHeld && time < word.start ? 0 : reveal.opacity;
          glyphBlur = reveal.blur > 1e-6 ? reveal.blur : undefined;
        } else if (whisperGraphemeActive) {
          const progress = whisperEase((offset - glyphIndex * whisperGap) / entrance.duration);
          glyphOpacity = progress;
          glyphBlur = progress < 1 ? (1 - progress) * 3 : undefined;
        }

        const wipeFill =
          wordAnim.id === 'karaoke-wipe'
            ? karaokeFill(time, word.start, wordEnd, wordGlyphs.length, j)
            : undefined;

        return {
          glyph,
          opacity: glyphOpacity,
          blur: glyphBlur,
          wipeFill,
          held: inkActive ? Boolean(inkHeld[i]) : false,
        };
      });
    }

    return {
      text: word.text,
      active: exitMotion === undefined && i === activeWordIndex,
      emphasized,
      colorMix,
      opacity: wordOpacity,
      risePct: wordRisePct,
      blurPx: wordBlurPx,
      fontWeight: wordFontWeight,
      glyphs,
    };
  });

  const textShadow = computeTextShadow(appearance.shadow, hasVideo);
  const bottomMarginPx =
    layout.position === 'bottom' ? Math.round(height * (layout.bottomInsetPct / 100)) : undefined;

  return {
    size,
    entryEnd,
    driftEm,
    driftPx,
    hasDrift,
    inkActive,
    whisperGraphemeActive,
    clipOverflow,
    lineOpacity,
    transform,
    filter,
    textShadow,
    bottomMarginPx,
    color: appearance.color,
    accent: appearance.accent,
    letterSpacing: typography.letterSpacingEm === 0 ? '0px' : `${typography.letterSpacingEm}em`,
    lineHeight: typography.lineHeight,
    fontStack: font.stack,
    fontStyle: font.fontStyle,
    fontWeight: font.fontWeight,
    width: `${layout.maxWidthPct}%`,
    textAlign: layout.align,
    alignSelf: layout.position === 'bottom' ? 'end' : undefined,
    words: renderedWords,
  };
}
