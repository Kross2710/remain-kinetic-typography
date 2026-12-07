import type { CueV2 } from './project-v2.mjs';
import type { ShadowPreset } from './style-templates.mjs';
import type { ResolveCueResult } from './style-resolve.mjs';

export type ComputedGlyphState = {
  glyph: string;
  opacity?: number;
  blur?: number;
  wipeFill?: number;
  held: boolean;
};

export type ComputedWordState = {
  text: string;
  active: boolean;
  emphasized: boolean;
  colorMix: number;
  opacity: number;
  risePct: number;
  blurPx: number;
  fontWeight?: 700;
  glyphs: ComputedGlyphState[] | null;
};

export type ComposableLineState = {
  size: number;
  entryEnd: number;
  driftEm: number;
  driftPx: number;
  hasDrift: boolean;
  inkActive: boolean;
  whisperGraphemeActive: boolean;
  clipOverflow: 'visible' | 'hidden';
  lineOpacity: number;
  transform?: string;
  filter?: string;
  textShadow?: string;
  bottomMarginPx?: number;
  color: string;
  accent: string;
  letterSpacing: string;
  lineHeight: number;
  fontStack: string;
  fontStyle: 'normal' | 'italic';
  fontWeight: number;
  width: string;
  textAlign: 'left' | 'center' | 'right';
  alignSelf?: 'end';
  words: ComputedWordState[];
};

export type AuroraTrailOutgoing = {
  index: number;
  lastTime: number;
  motion: number;
};

export declare function collectAuroraTrailOutgoing(options: {
  songCues: readonly CueV2[];
  resolvedSongCues: readonly ResolveCueResult[];
  line: number;
  time: number;
  fps: number;
}): AuroraTrailOutgoing[];

export declare function computeTextShadow(
  shadow: ShadowPreset,
  hasVideo: boolean,
): string | undefined;

export declare function computeComposableLineState(options: {
  cue: CueV2;
  resolvedCue: ResolveCueResult;
  time: number;
  end: number;
  fadeStart?: number;
  fps?: number;
  scale: number;
  height: number;
  hasVideo?: boolean;
  exitMotion?: number;
}): ComposableLineState;
