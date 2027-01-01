# REMAIN Studio V2 — Phase 1A Implementation Plan (Pure Style Registry & Resolution Modules)

> **Scope:** Phase 1A ONLY. Introduce pure, side-effect-free TypeScript/ESM modules and unit/type tests for composable fonts, effects, templates, inheritance resolution, and compatibility diagnostics.
>
> **Strict Isolation:** Zero modifications to `Scene.tsx`, `effects.mjs`, `project.mjs`, `editor.mjs`, `session.mjs`, `server.mjs`, `master-avc.mjs`, `App.tsx`, UI components, or any of the 318 existing baseline tests.

---

## 1. Deliverables & File Inventory

All new files live under `remotion/studio/`:

1. **`remotion/studio/font-capabilities.mjs` + `font-capabilities.d.mts`**
2. **`remotion/studio/effect-registry.mjs` + `effect-registry.d.mts`**
3. **`remotion/studio/style-templates.mjs` + `style-templates.d.mts`**
4. **`remotion/studio/style-resolve.mjs` + `style-resolve.d.mts`**
5. **Phase 1A Unit & Type Tests:**
   - `remotion/studio/test/style-templates.test.mjs`
   - `remotion/studio/test/effect-registry.test.mjs`
   - `remotion/studio/test/style-resolve.test.mjs`
   - `remotion/studio/test/style-types.test.ts` (checked by `tsc --noEmit` inside `npm run studio:check`)

---

## 2. Module Specifications & TypeScript Contracts

### 2.1 `font-capabilities.mjs` / `.d.mts`

Defines canonical font metadata and style/weight constraints without hard-coding preset names:

- **Supported IDs:** `'serif' | 'sans' | 'mono' | 'cormorant' | 'times'`
- **`FONT_CAPABILITIES` entries:**
  - `serif`: `stack: 'Georgia, Palatino, serif'`, `supportedStyles: ['normal', 'italic']`, `defaultStyle: 'normal'`, `defaultWeight: 400`, `bundled: undefined`
  - `sans`: `stack: 'Arial, sans-serif'`, `supportedStyles: ['normal', 'italic']`, `defaultStyle: 'normal'`, `defaultWeight: 400`, `bundled: undefined`
  - `mono`: `stack: 'Courier New, monospace'`, `supportedStyles: ['normal', 'italic']`, `defaultStyle: 'normal'`, `defaultWeight: 400`, `bundled: undefined`
  - `cormorant`: `stack: '"Cormorant Garamond", Georgia, serif'`, `supportedStyles: ['italic']`, `defaultStyle: 'italic'`, `defaultWeight: 500`, `bundled: { family: 'Cormorant Garamond', descriptor: 'italic 500 16px "Cormorant Garamond"', weight: 500 }`
  - `times`: `stack: '"HK97 Serif", "Times New Roman", serif'`, `supportedStyles: ['italic']`, `defaultStyle: 'italic'`, `defaultWeight: 400`, `bundled: { family: 'HK97 Serif', descriptor: 'italic 400 16px "HK97 Serif"', weight: 400 }`
- **Pure Helper:** `resolveFontCapability(font, requestedStyle)` → returns `{ font, stack, fontStyle, fontWeight, bundled, coercedStyle: boolean }` so `Cormorant` and `HK97 Serif` never request non-existent upright faces during preview/export.

### 2.2 `effect-registry.mjs` / `.d.mts`

Defines typed discriminated slot schemas, parameter constraints, channel ownership, and normalization helpers.

#### Complete Slot Types (used in `ProjectStyle` and `ResolvedStyle`)

```ts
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
  | { id: 'karaoke-wipe' };

export type ContinuousSlot =
  | { id: 'none' }
  | { id: 'hold-drift'; amountEm: number }
  | { id: 'whisper-drift'; amountEm: number };
```

#### Slot Override Types (used strictly in `CueStyleOverride`)

Explicitly distinct from Complete Slot Types:

```ts
export type SlotOverride<T extends { id: string }> =
  T extends { id: infer K } ? ({ id: K } & Partial<Omit<T, 'id'>>) : never;

export type EntranceSlotOverride = SlotOverride<EntranceSlot>;
export type ExitSlotOverride = SlotOverride<ExitSlot>;
export type WordAnimSlotOverride = SlotOverride<WordAnimSlot>;
export type ContinuousSlotOverride = SlotOverride<ContinuousSlot>;
```

- **Registry metadata (`EFFECT_REGISTRY`):** Each effect declares `id`, `category` (`'stage' | 'entrance' | 'exit' | 'wordAnim' | 'continuous'`), `scope` (`'project' | 'line'`), `strategies` (`['native']`), `defaultParams`, `paramBounds`, `ownedChannels`, and `label`.
- **Validation & Construction Helpers:**
  - `buildCompleteSlot(category, input)` → verifies `input.id` belongs to `category`, strips foreign keys, merges `EFFECT_REGISTRY[id].defaultParams` with valid partial params, and validates numeric bounds (`duration` in `[0.05, 2]`, `stagger` in `[0, 0.2]`, `amountEm` in `[-0.35, 0.35]`).
  - `validateSlotOverride(category, input)` → validates `{ id }` + only parameter keys valid for `input.id` (rejects incompatible parameters from another effect ID).

### 2.3 `style-templates.mjs` / `.d.mts`

Defines `TEMPLATE_IDS`, `TEMPLATE_LABELS`, `STYLE_TEMPLATES`, and `cloneTemplateStyle(templateId)`.

**Mandatory Architectural Rule:** `templateId` is **metadata only**. Each template initializes an explicit, self-contained `ProjectStyle` including explicit `backgroundDefaults`:

```ts
export type BackgroundDefaults = {
  implicitShade: boolean;
  implicitWhisperAtmosphere: boolean;
};

export type ProjectStyle = {
  strategy: 'native' | 'web-match';
  templateId?: TemplateId; // Metadata only; never inspected for rendering
  backgroundDefaults: BackgroundDefaults;
  typography: {
    font: FontId;
    fontStyle: 'normal' | 'italic';
    size: number;
    sizeBaseRatio: number;
    letterSpacingEm: number;
    lineHeight: number;
  };
  appearance: {
    color: string;
    accent: string;
    opacity: number;
    shadow: 'none' | 'subtle' | 'whisper';
  };
  layout: {
    position: 'center' | 'bottom';
    align: 'left' | 'center' | 'right';
    maxWidthPct: number;
    bottomInsetPct: number;
  };
  stage: StageSlot;
  effects: {
    entrance: EntranceSlot;
    hookEntrance?: EntranceSlot;
    exit: ExitSlot;
    wordAnim: WordAnimSlot;
    continuous: ContinuousSlot;
  };
};
```

Template defaults reproduce exact baseline appearances:

| Template | `strategy` | `backgroundDefaults` (`shade`, `whisperAtmos`) | `typography` (`font`, `style`, `size`, `baseRatio`, `letterEm`, `lh`) | `appearance` (`color`, `accent`, `shadow`) | `layout` (`pos`, `maxW%`) | `stage` | `effects` (`entrance`, `hookEntrance`, `exit`, `wordAnim`, `continuous`) |
|---|---|---|---|---|---|---|---|
| `classic` | `native` | `true`, `false` | `serif`, `normal`, `1`, `0.105`, `-0.045`, `1.12` | `#ece3d4`, `#f0b15c`, `subtle` | `center`, `88` | `single` | `classic-rise(0.28,0)`, `—`, `none`, `classic-snap`, `none` |
| `aurora` | `native` | `true`, `false` | `serif`, `normal`, `1`, `0.105`, `-0.045`, `1.12` | `#ece3d4`, `#f0b15c`, `subtle` | `center`, `88` | `single` | `aurora-rise(0.65,0.045)`, `—`, `aurora-trail(0.9)`, `aurora-smooth`, `none` |
| `whisper` | `native` | `true`, **`true`** | `serif`, `normal`, `1`, `0.085`, `-0.025`, `1.16` | `#f1e7da`, `#f4c28b`, `whisper` | `center`, `88` | `whisper-stack` | `whisper-rise(0.52,0.025)`, `whisper-grapheme(0.52)`, `none`, `whisper-soft`, `whisper-drift(-0.16)` |
| `indie-rnb` | `native` | `true`, `false` | `cormorant`, `italic`, `0.78`, `0.105`, `0`, `1.12` | `#F1DFB5`, `#F1DFB5`, `subtle` | `center`, `85` | `single` | `fade-in(0.4)`, `—`, `fade-out(0.4)`, `none`, `none` |
| `hk97` | `native` | `true`, `false` | `times`, `italic`, `0.56`, `0.105`, `0`, `1.12` | `#DFC44F`, `#DFC44F`, `subtle` | `bottom (8%)`, `85` | `single` | `fade-in(0.4)`, `—`, `fade-out(0.4)`, `none`, `none` |
| `web-match` | `web-match` | `false`, `false` | *(native defaults preserved for return-to-native)* | `#ffffff`, `#cbd8e6`, `none` | `center`, `88` | `single` | `none`, `—`, `none`, `none`, `none` |

### 2.4 `style-resolve.mjs` / `.d.mts`

Implements single-source-of-truth resolution and compatibility evaluation shared identically by both Renderer (Phase 2A) and Inspector UI (Phase 6):

1. **`resolveSlot(projectSlot, overrideSlot)`:**
   - `overrideSlot === undefined` → `{ value: projectSlot, source: 'inherited' }`.
   - `overrideSlot.id !== projectSlot.id` → **atomic replacement**: `{ value: buildCompleteSlot(cat, overrideSlot), source: 'replaced' }` (never merges params from `projectSlot`!).
   - `overrideSlot.id === projectSlot.id` → **same-ID parameter merge**: `{ value: { ...projectSlot, ...overrideSlot }, source: 'overridden' }`.
2. **`resolveHookEntrance(projectHookSlot, overrideHookSlot)`:**
   - `overrideHookSlot === undefined` → inherits `projectHookSlot` (`undefined` if project has none).
   - `overrideHookSlot === null` → **explicitly disabled** (`undefined` effective `hookEntrance`, `source: 'disabled'`).
   - Otherwise applies `resolveSlot(projectHookSlot ?? { id: 'none' }, overrideHookSlot)` (`{ id: 'none' }` also disables cleanly).
3. **`resolveCueStyle(projectStyle, cue, context)`:**
   - Context: `{ explicitSongTiming?: boolean; hasVideo?: boolean; cueHasAttachment?: boolean; cueHasEmphasis?: boolean }`.
   - Outputs:
     - `resolved`: complete `ProjectStyle` merged with sparse `cue?.styleOverride` + `flowParticipation: 'auto' | 'pinned'`.
     - `origin`: per-field `'inherited' | 'overridden' | 'disabled'` map (powers Inspector dots and `↺` reset buttons).
     - `effectiveFont`: output of `resolveFontCapability(resolved.typography.font, resolved.typography.fontStyle)`.
     - `effectiveEntrance`: `(cue?.hook && resolved.effects.hookEntrance) ? resolved.effects.hookEntrance : resolved.effects.entrance`.
     - `effectiveStage`: `context.explicitSongTiming && resolved.stage.id === 'whisper-stack' ? 'single' : resolved.stage.id`.
     - `pinnedOutsideFlow`: `resolved.stage.id === 'lyric-flow' && (resolved.layout.position === 'bottom' || Boolean(cue?.perspective) || resolved.flowParticipation === 'pinned')`.
     - `effectiveExit`: resolves `aurora-trail` degradation if `effectiveStage !== 'single'` or `context.explicitSongTiming`.
     - `diagnostics`: array of `{ code, severity: 'info' | 'warning' | 'constraint', field?, fixAction? }` including `WEB_MATCH_STRATEGY`, `FONT_ITALIC_ONLY`, `FLOW_AUTO_PINNED`, `TIMING_OVERRIDES_STAGE_HISTORY`, `STAGE_SUPERSEDES_TRAIL`, `INK_REQUIRES_HOOK`, `WORD_EMPHASIS_INACTIVE`.
4. **Mutation & Utility Helpers:**
   - `diffStyleToOverride(projectStyle, targetStyle, options)` → creates minimal sparse `CueStyleOverride` (used when applying a template to a single line).
   - `resetOverridePath(override, path)` → removes one property/slot or entire `effects.<slot>`, pruning empty parent objects and returning `undefined` when empty.
   - `isTemplateCustomized(projectStyle)` → compares normalized `projectStyle` (excluding `templateId`) against `STYLE_TEMPLATES[projectStyle.templateId]` to drive `"· Đã tùy chỉnh"` badge without altering behavior.

---

## 3. Phase 1A Verification Plan

1. **Automated Unit & Type Tests:**
   - `style-templates.test.mjs`: all 6 templates pass schema sanity, `backgroundDefaults` is explicit (`whisper.backgroundDefaults.implicitWhisperAtmosphere === true`), cloning prevents shared mutation, and `isTemplateCustomized` detects changes while ignoring `templateId`.
   - `effect-registry.test.mjs`: atomic replacement strips foreign params when ID changes, rejects invalid params (`duration > 2`, invalid `id`), and preserves same-ID partial overrides.
   - `style-resolve.test.mjs`:
     - Property inheritance (`undefined` tracks project changes; sparse font override survives project color/motion updates).
     - Explicit disable (`{ id: 'none' }` and `hookEntrance: null`) beats project default while `undefined` inherits.
     - `resolveFontCapability` coerces `normal` → `italic` on `cormorant`/`times` and emits `FONT_ITALIC_ONLY`.
     - `resolveCueStyle` emits identical effective renderer flags and diagnostics for `FLOW_AUTO_PINNED`, `TIMING_OVERRIDES_STAGE_HISTORY`, `STAGE_SUPERSEDES_TRAIL`, `INK_REQUIRES_HOOK`, and `WORD_EMPHASIS_INACTIVE`.
     - `diffStyleToOverride` + `resetOverridePath` round-trip cleanly back to `undefined`.
   - `style-types.test.ts`: compile-time `@ts-expect-error` checks ensuring `SlotOverride` allows partial params on matching `id` while rejecting mismatched parameters across discriminated `id`s.
2. **Exit Gate Command (from `remotion/`):**
   - `npm run studio:build && npm run studio:check`
   - Must pass `tsc --noEmit` + **all 318 existing standard tests untouched** + all new Phase 1A unit tests with 0 failures and 0 skips.
