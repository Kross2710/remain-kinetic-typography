import { interpolateColors } from 'remotion';
import { computeComposableLineState } from '../composable-motion.mjs';
import type { CueV2 } from '../project-v2.mjs';
import type { ResolveCueResult } from '../style-resolve.mjs';

export type ComposableLyricLineProps = {
  cue: CueV2;
  resolvedCue: ResolveCueResult;
  time: number;
  end: number;
  fadeStart?: number;
  fps: number;
  scale: number;
  height: number;
  hasVideo: boolean;
  exitMotion?: number;
};

/**
 * Unified native composable lyric renderer for Studio V2.
 * Consumes pre-resolved styles and effect slots with zero `templateId` branches.
 */
export function ComposableLyricLine({
  cue,
  resolvedCue,
  time,
  end,
  fadeStart = cue.start,
  fps,
  scale,
  height,
  hasVideo,
  exitMotion,
}: ComposableLyricLineProps) {
  const past = exitMotion !== undefined;
  const { resolved, effective } = resolvedCue;
  const state = computeComposableLineState({
    cue,
    resolvedCue,
    time,
    end,
    fadeStart,
    fps,
    scale,
    height,
    hasVideo,
    exitMotion,
  });

  const colorRange: [string, string] = [state.color, state.accent];
  const colorDiscrete = effective.wordAnim.id === 'classic-snap';
  const isKaraokeWipe = effective.wordAnim.id === 'karaoke-wipe';

  return (
    <div
      data-composable-line="true"
      data-lyric-preset={past ? undefined : (resolved.templateId ?? 'custom')}
      data-outgoing-lyric={past ? true : undefined}
      data-shared-entry={effective.entrance.id === 'web-entry' ? true : undefined}
      data-motion-drift={state.hasDrift ? true : undefined}
      data-entrance-id={effective.entrance.id}
      data-exit-id={effective.exit.id}
      data-word-anim-id={effective.wordAnim.id}
      data-continuous-id={effective.continuous.id}
      aria-label={past ? undefined : cue.text}
      aria-hidden={past ? true : undefined}
      style={{
        gridArea: '1 / 1',
        position: 'relative',
        zIndex: past ? 0 : 1,
        width: state.width,
        textAlign: state.textAlign,
        fontSize: state.size,
        fontFamily: state.fontStack,
        fontStyle: state.fontStyle,
        fontWeight: state.fontWeight,
        lineHeight: state.lineHeight,
        letterSpacing: state.letterSpacing,
        overflowWrap: 'anywhere',
        alignSelf: state.alignSelf,
        marginBottom: state.bottomMarginPx,
        textShadow: state.textShadow,
        opacity: state.lineOpacity,
        filter: state.filter,
        transform: state.transform,
      }}
    >
      {state.words.map((word, i) => {
        const wordColor = isKaraokeWipe
          ? state.color
          : colorDiscrete
            ? word.colorMix >= 0.5
              ? state.accent
              : state.color
            : word.colorMix > 0
              ? interpolateColors(word.colorMix, [0, 1], colorRange)
              : state.color;

        const wordTransform =
          Math.abs(word.risePct) > 1e-6 ? `translateY(${word.risePct}%)` : undefined;
        const wordFilter = word.blurPx > 1e-6 ? `blur(${word.blurPx}px)` : undefined;

        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              overflow: state.clipOverflow,
              verticalAlign: 'bottom',
              maxWidth: '100%',
              padding: '0 .115em',
            }}
          >
            <span
              data-word-active={past ? undefined : word.active}
              data-word-emphasis={word.emphasized || undefined}
              style={{
                display: 'inline-block',
                transform: wordTransform,
                opacity: word.opacity,
                filter: wordFilter,
                color: wordColor,
                fontWeight: word.fontWeight,
              }}
            >
              {word.glyphs
                ? word.glyphs.map((item, j) => (
                    <span
                      key={j}
                      data-shared-glyph
                      data-motion-wipe={item.wipeFill ?? undefined}
                      data-motion-ink={state.inkActive || undefined}
                      data-held-glyph={item.held || undefined}
                      data-whisper-letter={state.whisperGraphemeActive || undefined}
                      style={{
                        display: 'inline-block',
                        opacity: item.opacity,
                        filter: item.blur !== undefined ? `blur(${item.blur}px)` : undefined,
                        color:
                          item.wipeFill === undefined
                            ? undefined
                            : interpolateColors(item.wipeFill, [0, 1], colorRange),
                      }}
                    >
                      {item.glyph}
                    </span>
                  ))
                : word.text}
            </span>
          </span>
        );
      })}
    </div>
  );
}
