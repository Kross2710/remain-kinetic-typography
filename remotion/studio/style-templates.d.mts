import type { FontId, FontStyle } from './font-capabilities.mjs';
import type {
  BackgroundDefaults,
  ContinuousSlot,
  EntranceSlot,
  ExitSlot,
  RenderStrategy,
  StageSlot,
  WordAnimSlot,
} from './effect-registry.mjs';

export type TemplateId =
  | 'classic'
  | 'aurora'
  | 'whisper'
  | 'indie-rnb'
  | 'hk97'
  | 'web-match';

export type PositionMode = 'center' | 'bottom';
export type TextAlign = 'left' | 'center' | 'right';
export type ShadowPreset = 'none' | 'subtle' | 'whisper';

export type TypographySettings = {
  font: FontId;
  fontStyle: FontStyle;
  size: number;
  sizeBaseRatio: number;
  letterSpacingEm: number;
  lineHeight: number;
};

export type AppearanceSettings = {
  color: string;
  accent: string;
  opacity: number;
  shadow: ShadowPreset;
};

export type LayoutSettings = {
  position: PositionMode;
  align: TextAlign;
  maxWidthPct: number;
  bottomInsetPct: number;
};

export type ProjectEffectsSettings = {
  entrance: EntranceSlot;
  hookEntrance?: EntranceSlot;
  exit: ExitSlot;
  wordAnim: WordAnimSlot;
  continuous: ContinuousSlot;
};

export type ProjectStyle = {
  strategy: RenderStrategy;
  templateId?: TemplateId;
  backgroundDefaults: BackgroundDefaults;
  typography: TypographySettings;
  appearance: AppearanceSettings;
  layout: LayoutSettings;
  stage: StageSlot;
  effects: ProjectEffectsSettings;
};

export type NumericBounds = {
  readonly min: number;
  readonly max: number;
};

export declare const TEMPLATE_IDS: readonly [
  'classic',
  'aurora',
  'whisper',
  'indie-rnb',
  'hk97',
  'web-match',
];

export declare const TEMPLATE_LABELS: Readonly<Record<TemplateId, string>>;

export declare const POSITION_MODES: readonly ['center', 'bottom'];

export declare const TEXT_ALIGNS: readonly ['left', 'center', 'right'];

export declare const SHADOW_PRESETS: readonly ['none', 'subtle', 'whisper'];

export declare const STYLE_BOUNDS: Readonly<{
  size: NumericBounds;
  sizeBaseRatio: NumericBounds;
  letterSpacingEm: NumericBounds;
  lineHeight: NumericBounds;
  opacity: NumericBounds;
  maxWidthPct: NumericBounds;
  bottomInsetPct: NumericBounds;
}>;

export declare const STYLE_TEMPLATES: Readonly<Record<TemplateId, Readonly<ProjectStyle>>>;

export declare function isTemplateId(value: unknown): value is TemplateId;

export declare function validateHexColor(value: unknown, label: string): string;

export declare function validateTypography(input: unknown): TypographySettings;

export declare function validateAppearance(input: unknown): AppearanceSettings;

export declare function validateLayout(input: unknown): LayoutSettings;

export declare function validateProjectStyle(style: unknown): ProjectStyle;

export declare function cloneStyle(style: ProjectStyle): ProjectStyle;

export declare function cloneTemplateStyle(templateId: TemplateId): ProjectStyle;

export declare function isTemplateCustomized(
  projectStyle: ProjectStyle,
  baselineTemplateId?: TemplateId,
): boolean;
