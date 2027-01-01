import type { BackgroundEffect } from './background-effects.mjs';
import type { SongSection } from './effects.mjs';
import type {
  CueAttachment,
  CuePerspective,
  CueTiming,
  RenderRange,
  VideoClip,
  Word,
} from './project.mjs';
import type { CueStyleOverride } from './style-resolve.mjs';
import type { ProjectStyle } from './style-templates.mjs';

export type ProjectVersion = 1 | 2;

export type ProjectMedia = {
  audio: string | null | undefined;
  video: string | null | undefined;
};

export type MediaInput = {
  audio?: string | null;
  video?: string | null;
};

export type CueV2 = {
  text: string;
  start: number;
  words: Word[];
  hook?: boolean;
  perspective?: CuePerspective;
  attachment?: CueAttachment;
  timing?: CueTiming;
  styleOverride?: CueStyleOverride;
};

export type ProjectV2 = {
  version: 2;
  width: 720 | 1280;
  height: 720 | 1280;
  durationInFrames: number;
  style: ProjectStyle;
  cues: CueV2[];
  videoTrack?: VideoClip[];
  videoDurationInFrames?: number;
  backgroundEffects?: BackgroundEffect[];
  renderRange?: RenderRange;
  sections?: SongSection[];
  showSections?: boolean;
};

export type LoadedProjectV2 = ProjectV2 & {
  media: ProjectMedia;
};

export declare const PROJECT_FILE_VERSION_V2: 2;

export declare const SUPPORTED_PROJECT_VERSIONS: readonly [1, 2];

export declare function parseMediaContainer(rawMedia: unknown): ProjectMedia;

export declare function validateProjectV2(input: unknown): ProjectV2;

export declare function detectProjectFileVersion(input: unknown): ProjectVersion;

export declare function serializeProjectV2(options: {
  project: ProjectV2 | LoadedProjectV2;
  renderRange?: RenderRange | null;
  media?: MediaInput | null;
}): string;

export declare function parseProjectFileV2(text: string): LoadedProjectV2;
