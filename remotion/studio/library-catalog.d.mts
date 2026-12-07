import type { EffectCategory } from './effect-registry.mjs';
import type { TemplateId } from './style-templates.mjs';

/** Display group ids: the five registry categories plus the split Hook group
 *  and the functional background group. */
export type EffectGroupId = EffectCategory | 'hook' | 'background';

export type CatalogEffectCategory = EffectCategory | 'background';

export type CatalogEffect = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: CatalogEffectCategory;
  readonly channels: readonly string[];
  readonly chips: readonly string[];
  readonly hook: boolean;
};

export type CatalogGroup = {
  readonly id: EffectGroupId;
  readonly label: string;
  readonly previewOnly: boolean;
  readonly effects: readonly CatalogEffect[];
};

export type TemplatePreview = {
  readonly fontFamily: string;
  readonly fontStyle: 'normal' | 'italic';
  readonly fontSize: string;
  readonly lineHeight: string;
  readonly letterSpacing: string;
  readonly color: string;
  readonly accent: string;
  readonly opacity: number;
  readonly align: 'left' | 'center' | 'right';
  readonly position: 'center' | 'bottom';
  readonly shadow: 'none' | 'subtle' | 'whisper';
};

export type TemplateCard = {
  readonly id: TemplateId;
  readonly name: string;
  readonly description: string;
  readonly strategy: 'native' | 'web-match';
  readonly preview: TemplatePreview;
};

export type CompatibilityInput = {
  readonly category: EffectCategory;
  readonly compatibility: {
    readonly requiresHook: boolean;
    readonly requiresNoExplicitTiming: boolean;
    readonly allowedStages?: readonly ('single' | 'whisper-stack' | 'lyric-flow')[];
  };
};

export declare const EFFECT_GROUP_LABELS: Readonly<Record<EffectGroupId, string>>;
export declare const EFFECT_CATEGORY_LABELS: Readonly<Record<EffectCategory, string>>;
export declare function compatibilityChips(definition: CompatibilityInput): readonly string[];
export declare function hookEffectIds(): string[];
export declare function effectCatalog(): readonly CatalogGroup[];
export declare function templateCards(): readonly TemplateCard[];