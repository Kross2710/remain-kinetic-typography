export type EffectCategory = 'stage' | 'entrance' | 'exit' | 'wordAnim' | 'continuous';

export type EffectScope = 'project' | 'line';

export type RenderStrategy = 'native' | 'web-match';

export type FlowParticipation = 'auto' | 'pinned';

export type KaraokeEmphasisTiming = 'always' | 'active';

export type BackgroundDefaults = {
  implicitShade: boolean;
  implicitWhisperAtmosphere: boolean;
};

export type StageSlot =
  | { id: 'single' }
  | { id: 'whisper-stack' }
  | { id: 'lyric-flow' };

export type EntranceSlot =
  | { id: 'none' }
  | { id: 'classic-rise'; duration: number; stagger: number }
  | { id: 'aurora-rise'; duration: number; stagger: number }
  | { id: 'whisper-rise'; duration: number; stagger: number }
  | { id: 'whisper-grapheme'; duration: number }
  | { id: 'web-entry' }
  | { id: 'ink-reveal' }
  | { id: 'fade-in'; duration: number };

export type ExitSlot =
  | { id: 'none' }
  | { id: 'fade-out'; duration: number }
  | { id: 'aurora-trail'; duration: number };

export type WordAnimSlot =
  | { id: 'none' }
  | { id: 'classic-snap' }
  | { id: 'aurora-smooth' }
  | { id: 'whisper-soft' }
  | { id: 'karaoke-wipe'; emphasisTiming: KaraokeEmphasisTiming };

export type ContinuousSlot =
  | { id: 'none' }
  | { id: 'hold-drift'; amountEm: number }
  | { id: 'whisper-drift'; amountEm: number };

export type SlotByCategory = {
  stage: StageSlot;
  entrance: EntranceSlot;
  exit: ExitSlot;
  wordAnim: WordAnimSlot;
  continuous: ContinuousSlot;
};

export type SlotOverride<T extends { id: string }> =
  T extends { id: infer K } ? ({ id: K } & Partial<Omit<T, 'id'>>) : never;

export type StageSlotOverride = SlotOverride<StageSlot>;
export type EntranceSlotOverride = SlotOverride<EntranceSlot>;
export type ExitSlotOverride = SlotOverride<ExitSlot>;
export type WordAnimSlotOverride = SlotOverride<WordAnimSlot>;
export type ContinuousSlotOverride = SlotOverride<ContinuousSlot>;

export type SlotOverrideByCategory = {
  stage: StageSlotOverride;
  entrance: EntranceSlotOverride;
  exit: ExitSlotOverride;
  wordAnim: WordAnimSlotOverride;
  continuous: ContinuousSlotOverride;
};

export type ParamBounds = {
  readonly min: number;
  readonly max: number;
};

export type EnumParamBounds<T extends string = string> = {
  readonly values: readonly T[];
};

export type ParamConstraint<T = unknown> = [T] extends [number]
  ? ParamBounds
  : [T] extends [string]
    ? EnumParamBounds<T>
    : ParamBounds | EnumParamBounds;

export type EffectCompatibility = {
  readonly requiresHook: boolean;
  readonly requiresNoExplicitTiming: boolean;
  readonly allowedStages?: readonly StageSlot['id'][];
  readonly diagnosticCodes: readonly string[];
};

export type EffectDefinition<
  TCategory extends EffectCategory = EffectCategory,
  TSlot extends { id: string } = { id: string },
> = {
  readonly id: TSlot['id'];
  readonly category: TCategory;
  readonly scope: TCategory extends 'stage' ? 'project' : 'line';
  readonly strategies: readonly RenderStrategy[];
  readonly defaultParams: Readonly<Omit<TSlot, 'id'>>;
  readonly paramBounds: Readonly<{
    [K in keyof Omit<TSlot, 'id'>]: ParamConstraint<Omit<TSlot, 'id'>[K]>;
  }>;
  readonly defaultNormalizedParams: readonly (keyof Omit<TSlot, 'id'>)[];
  readonly ownedChannels: readonly string[];
  readonly compatibility: EffectCompatibility;
  readonly label: string;
};

export declare const EFFECT_CATEGORIES: readonly [
  'stage',
  'entrance',
  'exit',
  'wordAnim',
  'continuous',
];

export declare const RENDER_STRATEGIES: readonly ['native', 'web-match'];

export declare const FLOW_PARTICIPATION_MODES: readonly ['auto', 'pinned'];

export declare const KARAOKE_EMPHASIS_TIMINGS: readonly ['active', 'always'];

export declare const DEFAULT_BACKGROUND_CONFIG: Readonly<BackgroundDefaults>;

export declare const EFFECT_REGISTRY: {
  readonly [C in EffectCategory]: {
    readonly [S in SlotByCategory[C] as S['id']]: EffectDefinition<C, S>;
  };
};

export declare function deepFreeze<T>(value: T): T;

export declare function isPlainObject(value: unknown): value is Record<string, unknown>;

export declare function assertFiniteInRange(
  value: unknown,
  min: number,
  max: number,
  label: string,
): number;

export declare function validateBackgroundDefaults(input: unknown): BackgroundDefaults;

export declare function isEffectCategory(value: unknown): value is EffectCategory;

export declare function isRenderStrategy(value: unknown): value is RenderStrategy;

export declare function getEffectDefinition<
  C extends EffectCategory,
  TId extends SlotByCategory[C]['id'] = SlotByCategory[C]['id'],
>(
  category: C,
  id: TId,
): EffectDefinition<C, Extract<SlotByCategory[C], { id: TId }>>;

export declare function listCategoryEffects<C extends EffectCategory>(
  category: C,
): readonly EffectDefinition<C, SlotByCategory[C]>[];

export declare function createCompleteSlot<
  C extends EffectCategory,
  TId extends SlotByCategory[C]['id'],
>(
  category: C,
  id: TId,
  params?: Partial<Omit<Extract<SlotByCategory[C], { id: TId }>, 'id'>>,
): Extract<SlotByCategory[C], { id: TId }>;

export declare function buildCompleteSlot<C extends EffectCategory>(
  category: C,
  input: SlotOverrideByCategory[C],
): SlotByCategory[C];

export declare function validateCompleteSlot<C extends EffectCategory>(
  category: C,
  slot: unknown,
): SlotByCategory[C];

export declare function validateSlotOverride<C extends EffectCategory>(
  category: C,
  input: unknown,
): SlotOverrideByCategory[C];
