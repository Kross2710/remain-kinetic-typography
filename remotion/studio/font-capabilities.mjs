/**
 * Pure font capability metadata and style resolution for Studio V2.
 * Ensures typography selections stay decoupled from template names while
 * guarding bundled italic-only faces against non-existent upright font loads.
 */

export const FONT_IDS = Object.freeze(['serif', 'sans', 'mono', 'cormorant', 'times']);

export const FONT_STYLES = Object.freeze(['normal', 'italic']);

function createFontEntry({
  id,
  label,
  stack,
  supportedStyles,
  defaultStyle,
  defaultWeight,
  bundled,
}) {
  return Object.freeze({
    id,
    label,
    stack,
    supportedStyles: Object.freeze([...supportedStyles]),
    defaultStyle,
    defaultWeight,
    bundled: bundled ? Object.freeze({ ...bundled }) : undefined,
  });
}

export const FONT_CAPABILITIES = Object.freeze({
  serif: createFontEntry({
    id: 'serif',
    label: 'Serif',
    stack: 'Georgia, Palatino, serif',
    supportedStyles: ['normal', 'italic'],
    defaultStyle: 'normal',
    defaultWeight: 400,
  }),
  sans: createFontEntry({
    id: 'sans',
    label: 'Sans',
    stack: 'Arial, sans-serif',
    supportedStyles: ['normal', 'italic'],
    defaultStyle: 'normal',
    defaultWeight: 400,
  }),
  mono: createFontEntry({
    id: 'mono',
    label: 'Mono',
    stack: 'Courier New, monospace',
    supportedStyles: ['normal', 'italic'],
    defaultStyle: 'normal',
    defaultWeight: 400,
  }),
  cormorant: createFontEntry({
    id: 'cormorant',
    label: 'Cormorant Garamond',
    stack: '"Cormorant Garamond", Georgia, serif',
    supportedStyles: ['italic'],
    defaultStyle: 'italic',
    defaultWeight: 500,
    bundled: {
      name: 'Cormorant Garamond',
      family: 'Cormorant Garamond',
      descriptor: 'italic 500 16px "Cormorant Garamond"',
      style: 'italic',
      weight: 500,
    },
  }),
  times: createFontEntry({
    id: 'times',
    label: 'HK97 Serif',
    stack: '"HK97 Serif", "Times New Roman", serif',
    supportedStyles: ['italic'],
    defaultStyle: 'italic',
    defaultWeight: 400,
    bundled: {
      name: 'HK97 Serif',
      family: 'HK97 Serif',
      descriptor: 'italic 400 16px "HK97 Serif"',
      style: 'italic',
      weight: 400,
    },
  }),
});

/** Type guard for canonical Studio font identifiers. */
export function isFontId(value) {
  return typeof value === 'string' && Object.hasOwn(FONT_CAPABILITIES, value);
}

/** Type guard for CSS font-style values supported by Studio typography. */
export function isFontStyle(value) {
  return value === 'normal' || value === 'italic';
}

/** Returns true when a font identifier maps to a bundled custom font file. */
export function isBundledFontId(font) {
  return isFontId(font) && FONT_CAPABILITIES[font].bundled !== undefined;
}

/** Looks up frozen capability metadata for a validated font identifier. */
export function getFontCapability(font) {
  if (!isFontId(font)) {
    throw new Error(`Font không hợp lệ: "${String(font)}".`);
  }
  return FONT_CAPABILITIES[font];
}

/**
 * Resolves effective font stack, style, weight, and bundled face descriptor.
 * Coerces unsupported styles (for example `'normal'` on italic-only bundled
 * fonts) back to the font's supported default and emits a constraint notice.
 */
export function resolveFontCapability(font, requestedStyle) {
  const capability = getFontCapability(font);
  if (requestedStyle !== undefined && !isFontStyle(requestedStyle)) {
    throw new Error(`Kiểu chữ (fontStyle) không hợp lệ: "${String(requestedStyle)}".`);
  }
  const desiredStyle = requestedStyle ?? capability.defaultStyle;
  const supported = capability.supportedStyles.includes(desiredStyle);
  const fontStyle = supported ? desiredStyle : capability.defaultStyle;
  const coercedStyle = !supported;
  const diagnostic = coercedStyle
    ? Object.freeze({
        code: 'FONT_ITALIC_ONLY',
        severity: 'constraint',
        field: 'typography.fontStyle',
        font,
        requestedStyle: desiredStyle,
        resolvedStyle: fontStyle,
        message: `Font "${capability.label}" chỉ hỗ trợ kiểu chữ nghiêng (${fontStyle}); hệ thống tự giữ nguyên nét nghiêng.`,
      })
    : undefined;

  return {
    font,
    stack: capability.stack,
    fontStyle,
    fontWeight: capability.defaultWeight,
    bundled: capability.bundled,
    supportedStyles: capability.supportedStyles,
    coercedStyle,
    diagnostic,
  };
}
