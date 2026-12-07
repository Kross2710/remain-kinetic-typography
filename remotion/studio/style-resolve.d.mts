import type {
  BackgroundDefaults,
  ContinuousSlot,
  ContinuousSlotOverride,
  EffectCategory,
  EntranceSlot,
  EntranceSlotOverride,
  ExitSlot,
  ExitSlotOverride,
  FlowParticipation,
  RenderStrategy,
  SlotByCategory,
  SlotOverrideByCategory,
  StageSlot,
  WordAnimSlot,
  WordAnimSlotOverride,
} from './effect-registry.mjs';
import type {
  FontResolutionDiagnostic,
  ResolvedFontCapability,
} from './font-capabilities.mjs';
import type {
  AppearanceSettings,
  LayoutSettings,
  ProjectStyle,
  TypographySettings,
} from './style-templates.mjs';

export type DiagnosticCode =
  | 'WEB_MATCH_STRATEGY'
  | 'FONT_ITALIC_ONLY'
  | 'FLOW_AUTO_PINNED'
  | 'TIMING_OVERRIDES_STAGE_HISTORY'
  | 'STAGE_SUPERSEDES_TRAIL'
  | 'INK_REQUIRES_HOOK'
  | 'WORD_EMPHASIS_INACTIVE';

export type StyleDiagnostic =
  | FontResolutionDiagnostic
  | {
      readonly code: Exclude<DiagnosticCode, 'FONT_ITALIC_ONLY'>;
      readonly severity: 'info' | 'warning' | 'constraint';
      readonly field: string;
      readonly fixAction?: string;
      readonly message: string;
    };

export type CueEffectsOverride = {
  entrance?: EntranceSlotOverride;
  hookEntrance?: EntranceSlotOverride | null;
  exit?: ExitSlotOverride;
  wordAnim?: WordAnimSlotOverride;
  continuous?: ContinuousSlotOverride;
};

export type CueStyleOverride = {
  flowParticipation?: FlowParticipation;
  typography?: Partial<TypographySettings>;
  appearance?: Partial<AppearanceSettings>;
  layout?: Partial<LayoutSettings>;
  effects?: CueEffectsOverride;
};

export type FieldOwnership = 'inherited' | 'overridden';
export type SlotOwnership = 'inherited' | 'overridden' | 'replaced' | 'disabled';

export type SlotResolution<TSlot> = {
  value: TSlot;
  source: SlotOwnership;
};

export type CueStyleOwnership = {
  flowParticipation: FieldOwnership;
  typography: Record<keyof TypographySettings, FieldOwnership>;
  appearance: Record<keyof AppearanceSettings, FieldOwnership>;
  layout: Record<keyof LayoutSettings, FieldOwnership>;
  effects: {
    entrance: SlotOwnership;
    hookEntrance: SlotOwnership;
    exit: SlotOwnership;
    wordAnim: SlotOwnership;
    continuous: SlotOwnership;
  };
};

export type ResolvedCueStyleData = ProjectStyle & {
  flowParticipation: FlowParticipation;
};

export type EffectiveCueStyle = {
  strategy: RenderStrategy;
  nativeActive: boolean;
  font: ResolvedFontCapability;
  stage: StageSlot['id'];
  pinnedOutsideFlow: boolean;
  participatesInStageHistory: boolean;
  hookEntranceApplied: boolean;
  entrance: EntranceSlot;
  exit: ExitSlot;
  wordAnim: WordAnimSlot;
  continuous: ContinuousSlot;
  background: BackgroundDefaults;
};

export type ResolveCueContext = {
  explicitSongTiming?: boolean;
  hasVideo?: boolean;
  cueHasAttachment?: boolean;
  cueHasEmphasis?: boolean;
};

export type ResolveCueInput = {
  hook?: boolean;
  timing?: unknown;
  perspective?: unknown;
  attachment?: unknown;
  words?: ReadonlyArray<{ emphasis?: boolean }>;
  styleOverride?: CueStyleOverride;
};

export type ResolveCueResult = {
  resolved: ResolvedCueStyleData;
  ownership: CueStyleOwnership;
  effective: EffectiveCueStyle;
  diagnostics: readonly StyleDiagnostic[];
};

export type DiffStyleOptions = {
  flowParticipation?: FlowParticipation;
};

export declare const DIAGNOSTIC_CODES: Readonly<Record<DiagnosticCode, DiagnosticCode>>;

export declare function validateCueStyleOverride(override: undefined): undefined;
export declare function validateCueStyleOverride(override: CueStyleOverride): CueStyleOverride;
export declare function validateCueStyleOverride(override: unknown): CueStyleOverride | undefined;

export declare function resolveSlot<C extends EffectCategory>(
  category: C,
  projectSlot: SlotByCategory[C],
  overrideSlot?: SlotOverrideByCategory[C],
): SlotResolution<SlotByCategory[C]>;

export declare function resolveHookEntrance(
  projectHookSlot: EntranceSlot | undefined,
  overrideHookSlot?: EntranceSlotOverride | null,
): SlotResolution<EntranceSlot | undefined>;

export declare function resolveCueStyle(
  projectStyle: ProjectStyle,
  cue?: ResolveCueInput,
  context?: ResolveCueContext,
): ResolveCueResult;

export declare function diffStyleToOverride(
  projectStyle: ProjectStyle,
  targetStyle: ProjectStyle,
  options?: DiffStyleOptions,
): CueStyleOverride | undefined;

export declare function resetOverridePath(
  override: CueStyleOverride | undefined,
  path: string | readonly string[],
): CueStyleOverride | undefined;
