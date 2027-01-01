import type { BackgroundEffect } from './background-effects.mjs';
import type { View } from './editor.mjs';
import type {
  ContinuousSlotOverride,
  EntranceSlotOverride,
  ExitSlotOverride,
  StageSlotOverride,
  WordAnimSlotOverride,
} from './effect-registry.mjs';
import type { SongSection } from './effects.mjs';
import type { MigrationWarning } from './migrate-v1-to-v2.mjs';
import type { RenderRange, VideoClip } from './project.mjs';
import type { CueV2, LoadedProjectV2, ProjectMedia, ProjectV2 } from './project-v2.mjs';
import type { CueStyleOverride } from './style-resolve.mjs';
import type {
  AppearanceSettings,
  LayoutSettings,
  ProjectStyle,
  TemplateId,
  TypographySettings,
} from './style-templates.mjs';

export {
  HISTORY_LIMIT,
  MAX_PROJECT_FILE_BYTES,
  MAX_PX_PER_SEC,
  MIN_PX_PER_SEC,
  clampView,
  contentWidth,
  createView,
  cuesToLrc,
  fitPxPerSec,
  maxScrollX,
  panView,
  timeToX,
  xToTime,
  zoomView,
} from './editor.mjs';
export type { View } from './editor.mjs';

export { serializeProjectV2 } from './project-v2.mjs';

export type EditorSnapshotV2 = ProjectV2;

export type EditorStateV2 = Readonly<ProjectV2> & {
  readonly past: readonly Readonly<ProjectV2>[];
  readonly future: readonly Readonly<ProjectV2>[];
};

export type EditorInitialV2 =
  | ProjectV2
  | LoadedProjectV2
  | (Omit<Partial<ProjectV2>, 'version' | 'cues'> & { cues: CueV2[] });

export type ProjectStylePatch = {
  strategy?: ProjectStyle['strategy'];
  templateId?: TemplateId | undefined;
  backgroundDefaults?: Partial<ProjectStyle['backgroundDefaults']>;
  typography?: Partial<TypographySettings>;
  appearance?: Partial<AppearanceSettings>;
  layout?: Partial<LayoutSettings>;
  stage?: StageSlotOverride;
  effects?: {
    entrance?: EntranceSlotOverride;
    hookEntrance?: EntranceSlotOverride | null;
    exit?: ExitSlotOverride;
    wordAnim?: WordAnimSlotOverride;
    continuous?: ContinuousSlotOverride;
  };
};

export type EditorActionV2 =
  | {
      type: 'commit';
      width?: 720 | 1280;
      height?: 720 | 1280;
      durationInFrames?: number;
      cues?: CueV2[];
      style?: ProjectStyle;
      videoTrack?: VideoClip[];
      clearVideoTrack?: boolean;
      backgroundEffects?: BackgroundEffect[];
      clearBackgroundEffects?: boolean;
      videoDurationInFrames?: number;
      clearVideoDurationInFrames?: boolean;
      renderRange?: RenderRange | null;
      sections?: SongSection[];
      clearSections?: boolean;
      showSections?: boolean;
    }
  | {
      type: 'applyTemplate';
      templateId: TemplateId;
      preserveLineOverrides?: boolean;
    }
  | {
      type: 'resetProjectToTemplate';
      templateId?: TemplateId;
    }
  | {
      type: 'setProjectStyle';
      style: ProjectStyle;
    }
  | {
      type: 'updateProjectStyle';
      patch: ProjectStylePatch;
    }
  | {
      type: 'setCueStyleOverride';
      cueIndex: number;
      styleOverride: CueStyleOverride | undefined;
    }
  | {
      type: 'updateCueStyleOverride';
      cueIndex: number;
      patch: CueStyleOverride;
    }
  | {
      type: 'resetCueOverridePath';
      cueIndex: number;
      path: string | readonly string[];
    }
  | {
      type: 'resetCueStyle';
      cueIndex: number;
    }
  | { type: 'undo' }
  | { type: 'redo' }
  | {
      type: 'reset';
      project: ProjectV2 | LoadedProjectV2;
    }
  | ({
      type: 'reset';
      project?: undefined;
    } & EditorInitialV2);

export type ParseAnyProjectResult =
  | {
      project: LoadedProjectV2;
      sourceVersion: 2;
      migrated: false;
      v1Snapshot: undefined;
      warnings: readonly [];
    }
  | {
      project: LoadedProjectV2;
      sourceVersion: 1;
      migrated: true;
      v1Snapshot: string;
      warnings: readonly MigrationWarning[];
    };

export type { ProjectMedia };

export declare function createEditorV2(initial: EditorInitialV2): EditorStateV2;

export declare function toProjectV2(state: EditorStateV2): ProjectV2;

export declare function canUndoV2(state: EditorStateV2): boolean;

export declare function canRedoV2(state: EditorStateV2): boolean;

export declare function editorReducerV2(state: EditorStateV2, action: EditorActionV2): EditorStateV2;

export declare function parseAnyProjectFile(text: string): ParseAnyProjectResult;
