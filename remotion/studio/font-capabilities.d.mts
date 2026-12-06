export type FontId = 'serif' | 'sans' | 'mono' | 'cormorant' | 'times';

export type FontStyle = 'normal' | 'italic';

export type BundledFontId = 'cormorant' | 'times';

export type BundledFontMetadata = {
  readonly name: string;
  readonly family: string;
  readonly descriptor: string;
  readonly style: 'italic';
  readonly weight: number;
};

export type FontCapability<
  TId extends FontId = FontId,
  TStyles extends readonly FontStyle[] = readonly FontStyle[],
  TBundled extends BundledFontMetadata | undefined = BundledFontMetadata | undefined,
> = {
  readonly id: TId;
  readonly label: string;
  readonly stack: string;
  readonly supportedStyles: TStyles;
  readonly defaultStyle: TStyles[number];
  readonly defaultWeight: number;
  readonly bundled: TBundled;
};

export type FontResolutionDiagnostic = {
  readonly code: 'FONT_ITALIC_ONLY';
  readonly severity: 'constraint';
  readonly field: 'typography.fontStyle';
  readonly font: FontId;
  readonly requestedStyle: FontStyle;
  readonly resolvedStyle: FontStyle;
  readonly message: string;
};

export type ResolvedFontCapability = {
  font: FontId;
  stack: string;
  fontStyle: FontStyle;
  fontWeight: number;
  bundled: BundledFontMetadata | undefined;
  supportedStyles: readonly FontStyle[];
  coercedStyle: boolean;
  diagnostic: FontResolutionDiagnostic | undefined;
};

export declare const FONT_IDS: readonly ['serif', 'sans', 'mono', 'cormorant', 'times'];

export declare const FONT_STYLES: readonly ['normal', 'italic'];

export declare const FONT_CAPABILITIES: {
  readonly serif: FontCapability<'serif', readonly ['normal', 'italic'], undefined>;
  readonly sans: FontCapability<'sans', readonly ['normal', 'italic'], undefined>;
  readonly mono: FontCapability<'mono', readonly ['normal', 'italic'], undefined>;
  readonly cormorant: FontCapability<'cormorant', readonly ['italic'], BundledFontMetadata>;
  readonly times: FontCapability<'times', readonly ['italic'], BundledFontMetadata>;
};

export declare function isFontId(value: unknown): value is FontId;

export declare function isFontStyle(value: unknown): value is FontStyle;

export declare function isBundledFontId(font: unknown): font is BundledFontId;

export declare function getFontCapability<T extends FontId>(
  font: T,
): (typeof FONT_CAPABILITIES)[T];

export declare function resolveFontCapability(
  font: FontId,
  requestedStyle?: FontStyle,
): ResolvedFontCapability;
