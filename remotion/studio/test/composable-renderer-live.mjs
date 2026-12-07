// Phase 2A Tasks 9 & 10: Cross-template live Scene V2 verification (15 cases)
// + preliminary pixel-by-pixel V1-vs-V2 visual equivalence report against Task 1 baseline.
// Run from remotion/: node studio/test/composable-renderer-live.mjs [phase2a-dir]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { migrateV1ToV2 } from '../migrate-v1-to-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';
import { validateProjectV2 } from '../project-v2.mjs';
import { startV2PreviewBrowser } from './v2-browser.mjs';

const outRoot = process.argv[2] ?? join(tmpdir(), 'remain-phase2a-live');
const baselineDir = join(outRoot, 'baseline');
const v2EquivDir = join(outRoot, 'v2-equiv');
const crossDir = join(outRoot, 'cross-template');
await mkdir(v2EquivDir, { recursive: true });
await mkdir(crossDir, { recursive: true });

function makeWords(text, start, step = 0.25, emphasisIndex = 1) {
  const tokens = text.trim().split(/\s+/);
  return tokens.map((token, idx) => ({
    text: token,
    start: Math.round((start + idx * step) * 1000) / 1000,
    ...(idx === emphasisIndex ? { emphasis: true } : {}),
  }));
}

function makeCue(text, start, options = {}) {
  const { step = 0.25, emphasisIndex = 1, ...rest } = options;
  return {
    text,
    start,
    words: makeWords(text, start, step, emphasisIndex),
    ...rest,
  };
}

function v2Project({
  templateId = 'classic',
  width = 720,
  height = 1280,
  durationInFrames = 180,
  cues,
  mutateStyle,
  videoTrack,
  renderRange,
  backgroundEffects,
}) {
  const style = cloneTemplateStyle(templateId);
  if (mutateStyle) mutateStyle(style);
  return validateProjectV2({
    version: 2,
    width,
    height,
    durationInFrames,
    style,
    cues,
    ...(videoTrack !== undefined ? { videoTrack } : {}),
    ...(renderRange !== undefined ? { renderRange } : {}),
    ...(backgroundEffects !== undefined ? { backgroundEffects } : {}),
  });
}

function measureBrightInkBox(pngPath, width, height, predicate = (r, g, b) => r > 150 && g > 130 && b > 60) {
  const rgb = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', pngPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { maxBuffer: width * height * 3 + 65536 },
  );
  assert.equal(rgb.length, width * height * 3);
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  let pixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      if (predicate(rgb[idx], rgb[idx + 1], rgb[idx + 2])) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        pixels++;
      }
    }
  }
  return { left, top, right, bottom, pixels };
}

function comparePngRgb(pngA, pngB, width, height) {
  const decode = (p) =>
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', p, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { maxBuffer: width * height * 3 + 65536 },
    );
  const a = decode(pngA);
  const b = decode(pngB);
  assert.equal(a.length, width * height * 3);
  assert.equal(b.length, width * height * 3);
  const totalPixels = width * height;
  let differingPixels = 0;
  let maxChannelDelta = 0;
  let sumAbsDelta = 0;
  for (let i = 0; i < a.length; i += 3) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    const m = Math.max(dr, dg, db);
    if (m > 0) {
      differingPixels++;
      if (m > maxChannelDelta) maxChannelDelta = m;
      sumAbsDelta += dr + dg + db;
    }
  }
  return {
    totalPixels,
    differingPixels,
    differingPct: Math.round((differingPixels / totalPixels) * 100000) / 1000,
    maxChannelDelta,
    meanAbsDelta: Math.round((sumAbsDelta / (totalPixels * 3)) * 10000) / 10000,
  };
}

const workspace = await mkdtemp(join(tmpdir(), 'remain-p2a-live-'));
let browser;
const app = await startV2PreviewBrowser(crossDir);
const crossResults = [];

try {
  // Inspect live Scene DOM in Playwright Player for cross-template cases.
  const inspectDom = () =>
    app.page.evaluate(() => {
      const line = document.querySelector('[data-lyric-preset]');
      const cs = line ? getComputedStyle(line) : null;
      const words = line ? [...line.querySelectorAll('[data-word-active]')] : [];
      const glyphs = line ? [...line.querySelectorAll('[data-shared-glyph]')] : [];
      const flow = document.querySelector('[data-shared-flow]');
      return {
        lineCount: document.querySelectorAll('[data-composable-line]').length,
        outgoingCount: document.querySelectorAll('[data-outgoing-lyric]').length,
        standaloneOutgoingCount: [...document.querySelectorAll('[data-outgoing-lyric]')].filter(
          (el) => !el.closest('[data-flow-past],[data-whisper-past]'),
        ).length,
        whisperPastCount: document.querySelectorAll('[data-whisper-past]').length,
        whisperAtmosphereCount: document.querySelectorAll('[data-whisper-atmosphere]').length,
        flowCount: document.querySelectorAll('[data-shared-flow]').length,
        flowPastCount: flow ? flow.querySelectorAll('[data-flow-past]').length : 0,
        preset: line?.getAttribute('data-lyric-preset') ?? null,
        entranceId: line?.getAttribute('data-entrance-id') ?? null,
        exitId: line?.getAttribute('data-exit-id') ?? null,
        wordAnimId: line?.getAttribute('data-word-anim-id') ?? null,
        continuousId: line?.getAttribute('data-continuous-id') ?? null,
        drift: line?.getAttribute('data-motion-drift') ?? null,
        fontFamily: cs?.fontFamily ?? null,
        fontStyle: cs?.fontStyle ?? null,
        fontWeight: cs?.fontWeight ?? null,
        color: cs?.color ?? null,
        opacity: cs?.opacity ?? null,
        transform: line?.style.transform ?? null,
        computedTransform: cs?.transform ?? null,
        parentTransform: line?.parentElement ? getComputedStyle(line.parentElement).transform : null,
        alignSelf: line?.style.alignSelf ?? null,
        wordStyles: words.map((w) => ({
          fontWeight: w.style.fontWeight,
          computedFontWeight: getComputedStyle(w).fontWeight,
          color: w.style.color,
          opacity: w.style.opacity,
          emphasis: w.getAttribute('data-word-emphasis'),
        })),
        glyphStats: {
          total: glyphs.length,
          ink: glyphs.filter((g) => g.hasAttribute('data-motion-ink')).length,
          whisperLetter: glyphs.filter((g) => g.hasAttribute('data-whisper-letter')).length,
          wipe: glyphs.filter((g) => g.hasAttribute('data-motion-wipe')).length,
          nonOneOpacity: glyphs.filter((g) => g.style.opacity && Number(g.style.opacity) < 1).length,
          blurred: glyphs.filter((g) => g.style.filter && g.style.filter.includes('blur(')).length,
        },
        cormorantLoaded: document.fonts.check('italic 500 16px "Cormorant Garamond"'),
        timesLoaded: document.fonts.check('italic 400 16px "HK97 Serif"'),
        iframeCount: document.querySelectorAll('iframe[data-web-match]').length,
        whisperLayout: (() => {
          const canvas = document.getElementById('v2-canvas')?.getBoundingClientRect();
          const pastEls = [...document.querySelectorAll('[data-whisper-past] [data-composable-line]')];
          return {
            canvasTop: canvas?.top ?? null,
            canvasBottom: canvas?.bottom ?? null,
            activeRect: line ? line.getBoundingClientRect().toJSON() : null,
            pastRects: pastEls.map((el) => el.getBoundingClientRect().toJSON()),
          };
        })(),
      };
    });

  // Case 1: Indie R&B + Hold Drift
  const indieDrift = v2Project({
    templateId: 'indie-rnb',
    cues: [makeCue('Floating indie midnight', 0)],
    mutateStyle: (s) => {
      s.effects.continuous = { id: 'hold-drift', amountEm: -0.18 };
    },
  });
  await app.show(indieDrift, 120);
  const c1 = await inspectDom();
  assert.equal(c1.drift, 'true');
  assert.ok(c1.transform.includes('translateY(') && !c1.transform.includes('translateY(0px)'));
  crossResults.push({ id: 'case-01-indie-hold-drift', pass: true });

  // Case 2: HK97 + Karaoke Wipe
  const hk97Wipe = v2Project({
    templateId: 'hk97',
    cues: [makeCue('Midnight wipe chorus', 0)],
    mutateStyle: (s) => {
      s.appearance.accent = '#ff5555';
      s.effects.wordAnim = { id: 'karaoke-wipe' };
    },
  });
  await app.show(hk97Wipe, 10);
  const c2 = await inspectDom();
  assert.equal(c2.alignSelf, 'end');
  assert.equal(c2.timesLoaded, true);
  assert.ok(c2.glyphStats.wipe > 0);
  crossResults.push({ id: 'case-02-hk97-karaoke-wipe', pass: true });

  // Case 3: Classic + Cormorant Garamond (italic 500, NO faux-bold 700 on emphasized word)
  const classicCormorant = v2Project({
    templateId: 'classic',
    cues: [makeCue('Classic cormorant voice', 0)],
    mutateStyle: (s) => {
      s.typography.font = 'cormorant';
      s.typography.fontStyle = 'italic';
    },
  });
  await app.show(classicCormorant, 12);
  const c3 = await inspectDom();
  assert.match(c3.fontFamily, /Cormorant Garamond/);
  assert.equal(c3.fontStyle, 'italic');
  assert.equal(c3.fontWeight, '500');
  assert.equal(c3.cormorantLoaded, true);
  assert.equal(c3.wordStyles[1].fontWeight, '');
  assert.equal(c3.wordStyles[1].computedFontWeight, '500');
  crossResults.push({ id: 'case-03-classic-cormorant-no-faux-bold', pass: true });

  // Case 4: Whisper + HK97 Serif + custom color
  const whisperTimes = v2Project({
    templateId: 'whisper',
    cues: [
      makeCue('First whispered memory', 0),
      makeCue('Second cyan echo stays', 1.2),
    ],
    mutateStyle: (s) => {
      s.typography.font = 'times';
      s.typography.fontStyle = 'italic';
      s.appearance.color = '#8be9fd';
    },
  });
  await app.show(whisperTimes, 45);
  const c4 = await inspectDom();
  assert.match(c4.fontFamily, /HK97 Serif/);
  assert.equal(c4.fontWeight, '400');
  assert.equal(c4.timesLoaded, true);
  assert.equal(c4.whisperPastCount, 1);
  assert.equal(c4.wordStyles[1].fontWeight, '');
  assert.equal(c4.wordStyles[1].computedFontWeight, '400');
  assert.ok(c4.wordStyles.some((w) => w.color.includes('139, 233, 253')));
  crossResults.push({ id: 'case-04-whisper-times-custom-color', pass: true });

  // Case 5: Aurora + fade-out (early entrance, late fade-out, no outgoing trail ghost)
  const auroraFadeOut = v2Project({
    templateId: 'aurora',
    cues: [makeCue('Aurora fades cleanly', 0), makeCue('Next clean cue', 2.0)],
    mutateStyle: (s) => {
      s.effects.exit = { id: 'fade-out', duration: 0.4 };
    },
  });
  await app.show(auroraFadeOut, 54);
  const c5fade = await inspectDom();
  assert.ok(Number(c5fade.opacity) < 1 && Number(c5fade.opacity) > 0);
  await app.show(auroraFadeOut, 65);
  const c5next = await inspectDom();
  assert.equal(c5next.outgoingCount, 0);
  crossResults.push({ id: 'case-05-aurora-fade-out', pass: true });

  // Case 6: Indie R&B + Ink Reveal on hook: true (and ignored on hook: false)
  const indieInk = v2Project({
    templateId: 'indie-rnb',
    cues: [
      makeCue('Love remains unspoken', 0, { hook: true }),
      makeCue('Regular second line', 2.5, { hook: false }),
    ],
    mutateStyle: (s) => {
      s.effects.hookEntrance = { id: 'ink-reveal' };
    },
  });
  await app.show(indieInk, 6);
  const c6hook = await inspectDom();
  assert.ok(c6hook.glyphStats.ink > 0);
  await app.show(indieInk, 82);
  const c6plain = await inspectDom();
  assert.equal(c6plain.glyphStats.ink, 0);
  crossResults.push({ id: 'case-06-indie-ink-hook', pass: true });

  // Case 7: Classic + Ink Reveal + Karaoke Wipe simultaneous on hook: true
  const inkAndWipe = v2Project({
    templateId: 'classic',
    cues: [makeCue('Love burns bright', 0, { hook: true })],
    mutateStyle: (s) => {
      s.effects.hookEntrance = { id: 'ink-reveal' };
      s.effects.wordAnim = { id: 'karaoke-wipe' };
    },
  });
  await app.show(inkAndWipe, 8);
  const c7 = await inspectDom();
  assert.ok(c7.glyphStats.ink > 0 && c7.glyphStats.wipe > 0);
  assert.ok(c7.glyphStats.nonOneOpacity > 0 && c7.glyphStats.blurred > 0);
  crossResults.push({ id: 'case-07-ink-plus-karaoke-wipe', pass: true });

  // Case 8: hookEntrance: null vs hookEntrance: { id: 'none' }
  const hookDiff = v2Project({
    templateId: 'aurora',
    cues: [
      makeCue('Hook fallback line', 0, {
        hook: true,
        styleOverride: { effects: { hookEntrance: null } },
      }),
      makeCue('Hook suppressed line', 2.0, {
        hook: true,
        styleOverride: { effects: { hookEntrance: { id: 'none' } } },
      }),
    ],
    mutateStyle: (s) => {
      s.effects.hookEntrance = { id: 'ink-reveal' };
    },
  });
  await app.show(hookDiff, 5);
  const c8null = await inspectDom();
  assert.equal(c8null.entranceId, 'aurora-rise');
  assert.equal(c8null.glyphStats.ink, 0);
  await app.show(hookDiff, 65);
  const c8none = await inspectDom();
  assert.equal(c8none.entranceId, 'none');
  crossResults.push({ id: 'case-08-hook-null-vs-none', pass: true });

  // Case 9: backgroundDefaults independence from templateId
  const bgClassicWithWhisperAtmo = v2Project({
    templateId: 'classic',
    cues: [makeCue('Classic with whisper mist', 0)],
    mutateStyle: (s) => {
      s.backgroundDefaults.implicitWhisperAtmosphere = true;
    },
  });
  await app.show(bgClassicWithWhisperAtmo, 15);
  assert.equal((await inspectDom()).whisperAtmosphereCount, 1);

  const bgWhisperWithoutAtmo = v2Project({
    templateId: 'whisper',
    cues: [makeCue('Whisper without mist', 0)],
    mutateStyle: (s) => {
      s.backgroundDefaults.implicitWhisperAtmosphere = false;
    },
  });
  await app.show(bgWhisperWithoutAtmo, 15);
  assert.equal((await inspectDom()).whisperAtmosphereCount, 0);

  const bgNoTemplate = v2Project({
    templateId: 'whisper',
    cues: [makeCue('Whisper without mist', 0)],
    mutateStyle: (s) => {
      delete s.templateId;
      s.backgroundDefaults.implicitWhisperAtmosphere = false;
    },
  });
  await app.show(bgNoTemplate, 15);
  assert.equal((await inspectDom()).whisperAtmosphereCount, 0);
  crossResults.push({ id: 'case-09-background-defaults-template-independent', pass: true });

  // Case 10: Lyric Flow + pinned line + perspective line
  const corners = [
    { x: 0.1, y: 0.37 },
    { x: 0.88, y: 0.4 },
    { x: 0.86, y: 0.61 },
    { x: 0.08, y: 0.63 },
  ];
  const flowMixed = v2Project({
    templateId: 'classic',
    cues: [
      makeCue('Flow row zero', 0),
      makeCue('Pinned line one', 1.2, { styleOverride: { flowParticipation: 'pinned' } }),
      makeCue('Perspective line two', 2.4, { perspective: { corners, aspect: 'tall' } }),
      makeCue('Flow row three', 3.6),
    ],
    mutateStyle: (s) => {
      s.stage = { id: 'lyric-flow' };
    },
  });
  await app.show(flowMixed, 45);
  const c10pinned = await inspectDom();
  assert.equal(c10pinned.lineCount, 2); // cue 0 (flow past) + cue 1 (pinned overlay), NOT duplicated!
  await app.show(flowMixed, 80);
  const c10persp = await inspectDom();
  assert.match(c10persp.parentTransform, /^matrix3d\(/);
  await app.show(flowMixed, 118);
  const c10resumed = await inspectDom();
  // Active row 3 + past row 0 + past perspective row 2 (pinned row 1 excluded from flow history!)
  assert.equal(c10resumed.flowPastCount, 2);
  crossResults.push({ id: 'case-10-flow-pinned-and-perspective', pass: true });

  // Case 11: Whisper Stack downgraded by explicit cue.timing
  const whisperTimed = v2Project({
    templateId: 'whisper',
    cues: [
      makeCue('Timed line one', 0, { timing: { startFrame: 0, endFrame: 30, offsetFrames: 0 } }),
      makeCue('Timed line two', 1.0, { timing: { startFrame: 30, endFrame: 90, offsetFrames: 0 } }),
    ],
  });
  await app.show(whisperTimed, 45);
  assert.equal((await inspectDom()).whisperPastCount, 0);
  crossResults.push({ id: 'case-11-whisper-stack-timed-downgrade', pass: true });

  // Case 12: Aurora Trail superseded by Lyric Flow and Whisper Stack
  const auroraInFlow = v2Project({
    templateId: 'aurora',
    cues: [makeCue('Flow cue one', 0), makeCue('Flow cue two', 1.2)],
    mutateStyle: (s) => {
      s.stage = { id: 'lyric-flow' };
    },
  });
  await app.show(auroraInFlow, 45);
  const c12a = await inspectDom();
  assert.equal(c12a.exitId, 'none');
  assert.equal(c12a.standaloneOutgoingCount, 0);

  const auroraInWhisperStack = v2Project({
    templateId: 'aurora',
    cues: [makeCue('Stack cue one', 0), makeCue('Stack cue two', 1.2)],
    mutateStyle: (s) => {
      s.stage = { id: 'whisper-stack' };
    },
  });
  await app.show(auroraInWhisperStack, 45);
  const c12b = await inspectDom();
  assert.equal(c12b.exitId, 'none');
  assert.equal(c12b.standaloneOutgoingCount, 0);
  crossResults.push({ id: 'case-12-aurora-trail-superseded-by-stage', pass: true });

  // Case 15 (Preview): Web Match strategy boots iframe cleanly under V2
  const webMatchPreview = v2Project({
    templateId: 'web-match',
    cues: [makeCue('Web match preview stays', 0)],
  });
  await app.show(webMatchPreview, 30);
  assert.equal((await inspectDom()).iframeCount, 1);
  crossResults.push({ id: 'case-15a-web-match-preview', pass: true });

  // Case 16 (F1): Whisper Stack + bottom alignment (portrait & landscape, mixed positions, pinned cue)
  for (const [label, dims] of [
    ['portrait', { width: 720, height: 1280 }],
    ['landscape', { width: 1280, height: 720 }],
  ]) {
    const whisperBottom = v2Project({
      templateId: 'whisper',
      ...dims,
      cues: [
        makeCue('Past line zero', 0),
        makeCue('Past line one', 1.2),
        makeCue('Active bottom line two', 2.4),
      ],
      mutateStyle: (s) => {
        s.layout.position = 'bottom';
        s.layout.bottomInsetPct = 8;
      },
    });
    await app.show(whisperBottom, 92);
    const wb = await inspectDom();
    assert.equal(wb.whisperPastCount, 2, `${label}: both WhisperPast rows must render`);
    assert.equal(wb.alignSelf, 'end', `${label}: active cue stays bottom-aligned`);
    const activeRect = wb.whisperLayout.activeRect;
    const pastRects = wb.whisperLayout.pastRects;
    const expectedInset = Math.round(dims.height * 0.08) / 2;
    assert.ok(
      Math.abs(wb.whisperLayout.canvasBottom - activeRect.bottom - expectedInset) <= 2,
      `${label}: active bottom inset preserved`,
    );
    assert.ok(pastRects[0].top >= wb.whisperLayout.canvasTop, `${label}: depth 2 not clipped above`);
    assert.ok(pastRects[0].bottom <= pastRects[1].top + 1, `${label}: depth 2 above depth 1`);
    assert.ok(pastRects[1].bottom <= activeRect.top + 1, `${label}: depth 1 above active`);
  }

  // F1 mixed line positions + pinned cue exclusion in Whisper Stack + perspective & attachment
  const whisperMixed = v2Project({
    templateId: 'whisper',
    videoTrack: [
      { id: 'c1', mediaId: 'm1', name: 'c1.mp4', sourceFrames: 180, inFrame: 0, outFrame: 180, muted: true },
    ],
    cues: [
      makeCue('Centered past zero', 0, {
        step: 0.15,
        styleOverride: { layout: { position: 'center' } },
      }),
      makeCue('Pinned one skipped in history', 1.0, {
        step: 0.15,
        styleOverride: { flowParticipation: 'pinned' },
      }),
      makeCue('Bottom past two', 2.0, {
        step: 0.15,
        styleOverride: { layout: { position: 'bottom' } },
      }),
      makeCue('Active bottom three', 3.0, {
        step: 0.15,
        perspective: { corners, aspect: 'tall' },
        styleOverride: { layout: { position: 'bottom' } },
      }),
      makeCue('Attached bottom scene', 3.5, {
        step: 0.15,
        attachment: { end: 5.0, segments: [{ clipId: 'c1', offsetFrames: 0 }] },
      }),
    ],
  });
  await app.show(whisperMixed, 75); // frame 75 = cue 2 active; cue 1 is pinned so excluded!
  const wmPinnedExcluded = await inspectDom();
  assert.equal(wmPinnedExcluded.whisperPastCount, 1);
  assert.equal(
    wmPinnedExcluded.whisperLayout.pastRects[0].bottom <= wmPinnedExcluded.whisperLayout.activeRect.top + 1,
    true,
  );
  await app.show(whisperMixed, 110); // frame 110 = cue 3 bottom+perspective active + attached scene cue + cue 2 history!
  const wmAligned = await inspectDom();
  assert.equal(wmAligned.whisperPastCount, 1);
  assert.match(wmAligned.parentTransform, /^matrix3d\(/);
  assert.ok(wmAligned.lineCount >= 3); // cue 2 past + cue 3 active perspective + attached scene cue

  // Case 17 (F2): Mixed Aurora Trail per-line durations (Cue 0 1.5s remains visible after Cue 1 0.2s expires)
  const mixedTrails = v2Project({
    templateId: 'aurora',
    cues: [
      makeCue('Long trail survives', 0, {
        step: 0.15,
        styleOverride: { effects: { exit: { id: 'aurora-trail', duration: 1.5 } } },
      }),
      makeCue('Short trail expires', 0.5, {
        step: 0.15,
        styleOverride: { effects: { exit: { id: 'aurora-trail', duration: 0.2 } } },
      }),
      makeCue('Current active cue', 1.0, { step: 0.15 }),
    ],
  });
  await app.show(mixedTrails, 39); // t = 1.3s: cue 0 age=0.8s (<1.5s), cue 1 age=0.3s (>=0.2s)
  const f2Dom = await inspectDom();
  assert.equal(f2Dom.outgoingCount, 1, 'Cue 0 long trail must stay outgoing after Cue 1 expires');
  crossResults.push({ id: 'case-16-f1-whisper-bottom-and-f2-mixed-trails', pass: true });

  // Case 18 (F3): whisper-grapheme directly animates ordinary non-hook cue while whisper hookEntrance stays conditional
  const directGrapheme = v2Project({
    templateId: 'classic',
    cues: [makeCue('Direct grapheme non hook', 0, { hook: false })],
    mutateStyle: (s) => {
      s.effects.entrance = { id: 'whisper-grapheme', duration: 0.52 };
    },
  });
  await app.show(directGrapheme, 5);
  const f3Direct = await inspectDom();
  assert.equal(f3Direct.entranceId, 'whisper-grapheme');
  assert.ok(f3Direct.glyphStats.whisperLetter > 0, 'non-hook direct whisper-grapheme splits letters');
  assert.ok(f3Direct.glyphStats.nonOneOpacity > 0 && f3Direct.glyphStats.blurred > 0);

  const conditionalHook = v2Project({
    templateId: 'whisper',
    cues: [
      makeCue('Non hook uses rise', 0, { hook: false, step: 0.15 }),
      makeCue('Hook cue uses grapheme', 1.0, { hook: true, step: 0.15 }),
      makeCue('Hook null uses rise', 2.0, {
        hook: true,
        step: 0.15,
        styleOverride: { effects: { hookEntrance: null } },
      }),
      makeCue('Hook none disables entry', 3.0, {
        hook: true,
        step: 0.15,
        styleOverride: { effects: { hookEntrance: { id: 'none' } } },
      }),
    ],
  });
  await app.show(conditionalHook, 4);
  assert.equal((await inspectDom()).glyphStats.whisperLetter, 0);
  await app.show(conditionalHook, 34);
  assert.ok((await inspectDom()).glyphStats.whisperLetter > 0);
  await app.show(conditionalHook, 64);
  assert.equal((await inspectDom()).entranceId, 'whisper-rise');
  await app.show(conditionalHook, 94);
  assert.equal((await inspectDom()).entranceId, 'none');

  // Case 19 (F4): karaoke-wipe emphasisTiming ('always' vs 'active') before/during/after active window + bundled guard
  const wipeTimingCues = [
    makeCue('Before emphasized word after', 0, { step: 0.5, emphasisIndex: 1 }),
  ];
  const wipeActiveProj = v2Project({
    templateId: 'classic',
    width: 1280,
    height: 720,
    cues: wipeTimingCues,
    mutateStyle: (s) => {
      s.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'active' };
    },
  });
  const wipeAlwaysProj = v2Project({
    templateId: 'classic',
    width: 1280,
    height: 720,
    cues: wipeTimingCues,
    mutateStyle: (s) => {
      s.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };
    },
  });
  const wipeCormorantAlways = v2Project({
    templateId: 'classic',
    width: 1280,
    height: 720,
    cues: wipeTimingCues,
    mutateStyle: (s) => {
      s.typography.font = 'cormorant';
      s.typography.fontStyle = 'italic';
      s.effects.wordAnim = { id: 'karaoke-wipe', emphasisTiming: 'always' };
    },
  });
  await app.show(wipeActiveProj, 3); // t=0.1s < word[1].start=0.5s
  assert.equal((await inspectDom()).wordStyles[1].computedFontWeight, '400');
  await app.show(wipeAlwaysProj, 3);
  assert.equal((await inspectDom()).wordStyles[1].computedFontWeight, '700');
  await app.show(wipeActiveProj, 18); // t=0.6s (during word[1])
  assert.equal((await inspectDom()).wordStyles[1].computedFontWeight, '700');
  await app.show(wipeAlwaysProj, 36); // t=1.2s (after word[1], during word[2])
  assert.equal((await inspectDom()).wordStyles[1].computedFontWeight, '700');
  await app.show(wipeCormorantAlways, 3); // Cormorant bundled italic 500 never faux-bolds
  assert.equal((await inspectDom()).wordStyles[1].computedFontWeight, '500');
  crossResults.push({ id: 'case-17-f3-grapheme-and-f4-wipe-emphasis', pass: true });

  await app.close();

  // Now bundle once and run real renderStill verification for:
  // - Case 1b (Indie R&B + Hold Drift real pixels move upward)
  // - Case 13 (renderRange + history/outgoing/attached bundled font gating)
  // - Case 14 (Vietnamese diacritics unclipped in italic Cormorant & HK97)
  // - Case 15b (Web Match real renderStill pixels)
  // - Task 10: All 27 Task 1 baseline comparisons
  const serveUrl = await bundle({
    entryPoint: fileURLToPath(new URL('../render-entry.tsx', import.meta.url)),
    outDir: join(workspace, 'bundle'),
  });
  const browserInfo = await ensureBrowser();
  browser = await openBrowser('chrome', {
    ...(browserInfo?.path ? { browserExecutable: browserInfo.path } : {}),
  });

  async function renderToPng(project, frame, outPath) {
    const inputProps = { project, audioSrc: null, videoSrc: null };
    const composition = await selectComposition({
      serveUrl,
      id: 'StudioClip',
      inputProps,
      puppeteerInstance: browser,
    });
    await renderStill({
      serveUrl,
      composition,
      inputProps,
      frame,
      output: outPath,
      imageFormat: 'png',
      puppeteerInstance: browser,
    });
  }

  // Case 1b: Indie + Hold Drift upward pixel motion between frame 18 and frame 135
  const driftPngEarly = join(crossDir, 'indie-drift-f18.png');
  const driftPngLate = join(crossDir, 'indie-drift-f135.png');
  await renderToPng(indieDrift, 18, driftPngEarly);
  await renderToPng(indieDrift, 135, driftPngLate);
  const driftBoxEarly = measureBrightInkBox(driftPngEarly, 720, 1280);
  const driftBoxLate = measureBrightInkBox(driftPngLate, 720, 1280);
  assert.ok(driftBoxEarly.pixels > 50 && driftBoxLate.pixels > 50);
  assert.ok(driftBoxLate.top < driftBoxEarly.top - 2, 'Indie Hold Drift must move glyph ink upward');
  crossResults.push({
    id: 'case-01b-indie-hold-drift-pixels',
    pass: true,
    topEarly: driftBoxEarly.top,
    topLate: driftBoxLate.top,
  });

  // Case 13: Bundled font loading for history/outgoing/attached + renderRange gating
  const attachedTrack = [
    { id: 'c1', mediaId: 'm1', name: 'c1.mp4', sourceFrames: 120, inFrame: 0, outFrame: 120, muted: true },
  ];
  const gatedProj = v2Project({
    templateId: 'whisper',
    durationInFrames: 120,
    videoTrack: attachedTrack,
    renderRange: { startFrame: 30, endFrame: 90 },
    cues: [
      makeCue('History HK97 line', 0, {
        styleOverride: { typography: { font: 'times', fontStyle: 'italic' } },
      }),
      makeCue('Active cormorant line', 1.2, {
        step: 0.05,
        styleOverride: { typography: { font: 'cormorant', fontStyle: 'italic' } },
      }),
      makeCue('Attached serif line', 1.35, {
        step: 0.1,
        attachment: { end: 3.0, segments: [{ clipId: 'c1', offsetFrames: 0 }] },
      }),
    ],
  });
  const gatedPng = join(crossDir, 'case13-gated-fonts.png');
  await renderToPng(gatedProj, 45, gatedPng);
  const gatedBox = measureBrightInkBox(gatedPng, 720, 1280);
  assert.ok(gatedBox.pixels > 80);
  crossResults.push({ id: 'case-13-history-attached-renderrange-fonts', pass: true, pixels: gatedBox.pixels });

  // Case 14: Vietnamese italic diacritics unclipped in Cormorant & HK97
  const vnCormorant = v2Project({
    templateId: 'indie-rnb',
    cues: [makeCue('Một đêm mưa rơi, nỗi nhớ ở lại', 0)],
  });
  const vnTimes = v2Project({
    templateId: 'hk97',
    cues: [makeCue('Ánh đèn khuya lặng lẽ trôi qua phố', 0)],
  });
  const vnCormorantPng = join(crossDir, 'case14-vn-cormorant.png');
  const vnTimesPng = join(crossDir, 'case14-vn-times.png');
  await renderToPng(vnCormorant, 20, vnCormorantPng);
  await renderToPng(vnTimes, 20, vnTimesPng);
  const vnBoxA = measureBrightInkBox(vnCormorantPng, 720, 1280);
  const vnBoxB = measureBrightInkBox(vnTimesPng, 720, 1280);
  assert.ok(vnBoxA.pixels > 100 && vnBoxA.top > 50 && vnBoxA.bottom < 1230);
  assert.ok(vnBoxB.pixels > 80 && vnBoxB.top > 50 && vnBoxB.bottom < 1260);
  crossResults.push({ id: 'case-14-vietnamese-italic-diacritics', pass: true, vnBoxA, vnBoxB });

  // Case 15b: Web Match real renderStill pixels
  const wmPng = join(crossDir, 'case15-web-match.png');
  await renderToPng(webMatchPreview, 30, wmPng);
  const wmBox = measureBrightInkBox(wmPng, 720, 1280, (r, g, b) => r > 180 && g > 180 && b > 180);
  assert.ok(wmBox.pixels > 40, 'Web Match V2 must render bright lyric ink');
  crossResults.push({ id: 'case-15b-web-match-render-still', pass: true, pixels: wmBox.pixels });

  // Task 10: Preliminary Visual Equivalence vs Task 1 Baseline
  const manifest = JSON.parse(await readFile(join(baselineDir, 'manifest.json'), 'utf8'));
  const equivalenceCases = [];
  for (const entry of manifest.entries) {
    const migrated = migrateV1ToV2(entry.v1Project);
    const v1Path = join(baselineDir, entry.file);
    const v2Path = join(v2EquivDir, entry.file);
    await renderToPng(migrated.project, entry.frame, v2Path);

    const v1Sha = entry.sha256;
    const v2Sha = createHash('sha256').update(await readFile(v2Path)).digest('hex');
    const diff = comparePngRgb(v1Path, v2Path, entry.width, entry.height);
    const exactMatch = v1Sha === v2Sha || diff.differingPixels === 0;
    equivalenceCases.push({
      id: entry.id,
      width: entry.width,
      height: entry.height,
      frame: entry.frame,
      exactMatch,
      v1Sha256: v1Sha,
      v2Sha256: v2Sha,
      ...diff,
    });
  }

  const exactMatches = equivalenceCases.filter((c) => c.exactMatch).length;
  const maxDiffPct = Math.max(...equivalenceCases.map((c) => c.differingPct));
  const report = {
    generatedAt: new Date().toISOString(),
    crossTemplateCount: crossResults.length,
    crossTemplateResults: crossResults,
    equivalenceSummary: {
      total: equivalenceCases.length,
      exactMatches,
      maxDifferingPct: maxDiffPct,
    },
    equivalenceCases,
  };
  await writeFile(join(outRoot, 'equivalence-report.json'), JSON.stringify(report, null, 2) + '\n');

  console.log(`\nCross-template live checks passed: ${crossResults.length}/${crossResults.length}`);
  console.log(`\nPreliminary V1 vs V2 Equivalence (${exactMatches}/${equivalenceCases.length} exact RGB match, max diff ${maxDiffPct}%):`);
  for (const row of equivalenceCases) {
    console.log(
      `  ${row.id.padEnd(40)} ${String(row.width + 'x' + row.height).padEnd(10)} f=${String(row.frame).padEnd(4)} exact=${String(row.exactMatch).padEnd(6)} diffPx=${String(row.differingPixels).padEnd(7)} (${row.differingPct}%) maxDelta=${row.maxChannelDelta} meanDelta=${row.meanAbsDelta}`,
    );
  }
} finally {
  try {
    await browser?.close({ silent: true });
  } catch {
    /* already closed */
  }
  try {
    await app?.close();
  } catch {
    /* already closed */
  }
  await rm(workspace, { recursive: true, force: true });
}
