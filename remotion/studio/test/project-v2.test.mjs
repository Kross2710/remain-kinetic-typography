import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PROJECT_FILE_VERSION_V2,
  SUPPORTED_PROJECT_VERSIONS,
  detectProjectFileVersion,
  parseMediaContainer,
  parseProjectFileV2,
  serializeProjectV2,
  validateProjectV2,
} from '../project-v2.mjs';
import { resolveCueStyle } from '../style-resolve.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

function makeCue(text, start, end, opts = {}) {
  const parts = text.trim().split(/\s+/u);
  const words = parts.map((w, i) => ({
    text: w,
    start: Number((start + ((end - start) * i) / parts.length).toFixed(3)),
    ...(i === 0 && opts.confirmed ? { confirmed: true } : {}),
    ...(i === parts.length - 1 && opts.emphasis ? { emphasis: true } : {}),
  }));
  const cue = { text, start, words };
  if (opts.hook !== undefined) cue.hook = opts.hook;
  if (opts.perspective !== undefined) cue.perspective = opts.perspective;
  if (opts.attachment !== undefined) cue.attachment = opts.attachment;
  if (opts.timing !== undefined) cue.timing = opts.timing;
  if (opts.styleOverride !== undefined) cue.styleOverride = opts.styleOverride;
  return cue;
}

function makeBaseV2(template = 'aurora') {
  return {
    version: PROJECT_FILE_VERSION_V2,
    width: 720,
    height: 1280,
    durationInFrames: 300,
    style: cloneTemplateStyle(template),
    cues: [
      makeCue('dòng một hai', 0, 2, { confirmed: true, emphasis: true }),
      makeCue('dòng hook ba', 3, 5, { hook: true }),
    ],
  };
}

test('validateProjectV2 and round-trip serialization preserve canonical V2 schema and non-style data', () => {
  assert.equal(PROJECT_FILE_VERSION_V2, 2);
  assert.deepEqual(SUPPORTED_PROJECT_VERSIONS, [1, 2]);

  const project = makeBaseV2('whisper');
  project.width = 1280;
  project.height = 720;
  project.videoTrack = [
    {
      id: 'clip-1',
      mediaId: 'vid-1',
      name: 'clip.mp4',
      sourceFrames: 600,
      inFrame: 0,
      outFrame: 300,
      muted: false,
    },
  ];
  project.backgroundEffects = [
    { id: 'bg-1', kind: 'whisper-atmosphere', startFrame: 0, endFrame: 240 },
  ];
  project.sections = [
    { start: 0, kind: 'intro' },
    { start: 3, kind: 'chorus' },
  ];
  project.showSections = true;
  project.renderRange = { startFrame: 30, endFrame: 270 };
  project.cues[0].perspective = {
    aspect: 'wide',
    corners: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ],
  };
  project.cues[0].attachment = {
    end: 2.5,
    segments: [{ clipId: 'clip-1', offsetFrames: 15 }],
  };
  project.cues[1].timing = { startFrame: 90, endFrame: 180, offsetFrames: 0 };
  project.cues[0].styleOverride = {
    typography: { font: 'cormorant' },
    effects: { hookEntrance: null },
  };
  project.cues[1].styleOverride = {
    effects: {
      entrance: { id: 'none' },
      hookEntrance: { id: 'none' },
    },
  };

  const json = serializeProjectV2({
    project,
    media: { audio: 'song.mp3', video: null },
  });
  const parsed = parseProjectFileV2(json);

  assert.equal(detectProjectFileVersion(json), 2);
  assert.equal(parsed.version, 2);
  assert.deepEqual(parsed.media, { audio: 'song.mp3', video: null });
  assert.deepEqual(parsed.videoTrack, project.videoTrack);
  assert.deepEqual(parsed.backgroundEffects, project.backgroundEffects);
  assert.deepEqual(parsed.sections, project.sections);
  assert.equal(parsed.showSections, true);
  assert.deepEqual(parsed.renderRange, project.renderRange);
  assert.deepEqual(parsed.cues[0].words[0].confirmed, true);
  assert.deepEqual(parsed.cues[0].words[2].emphasis, true);
  assert.deepEqual(parsed.cues[0].perspective, project.cues[0].perspective);
  assert.deepEqual(parsed.cues[0].attachment, project.cues[0].attachment);
  assert.deepEqual(parsed.cues[1].timing, project.cues[1].timing);
  assert.equal(parsed.cues[0].hook, undefined);
  assert.equal(parsed.cues[1].hook, true);

  // Sparse omitted overrides stay omitted, while null vs { id: 'none' } stay distinct.
  assert.equal(Object.hasOwn(parsed.cues[0].styleOverride.typography, 'fontStyle'), false);
  assert.equal(parsed.cues[0].styleOverride.effects.hookEntrance, null);
  assert.deepEqual(parsed.cues[1].styleOverride.effects.entrance, { id: 'none' });
  assert.deepEqual(parsed.cues[1].styleOverride.effects.hookEntrance, { id: 'none' });
});

test('media tri-state preserves omitted, null, and explicit names and rejects invalid shapes', () => {
  const base = makeBaseV2('classic');

  const omittedJson = serializeProjectV2({ project: base });
  assert.equal(Object.hasOwn(JSON.parse(omittedJson), 'media'), false);
  assert.deepEqual(parseProjectFileV2(omittedJson).media, {
    audio: undefined,
    video: undefined,
  });

  const mixedJson = serializeProjectV2({
    project: base,
    media: { audio: 'remain.mp3' },
  });
  assert.deepEqual(parseProjectFileV2(mixedJson).media, {
    audio: 'remain.mp3',
    video: undefined,
  });

  const clearedJson = serializeProjectV2({
    project: base,
    media: { audio: null, video: null },
  });
  assert.deepEqual(parseProjectFileV2(clearedJson).media, {
    audio: null,
    video: null,
  });

  // Explicit backgroundEffects: [] is preserved distinctly from omitted undefined.
  const noBg = { ...base, backgroundEffects: [] };
  assert.deepEqual(parseProjectFileV2(serializeProjectV2({ project: noBg })).backgroundEffects, []);
  assert.equal(parseProjectFileV2(omittedJson).backgroundEffects, undefined);

  for (const badMedia of [null, 123, 'song.mp3', [], { audio: 42 }, { unknown: 'x' }]) {
    assert.throws(() => parseMediaContainer(badMedia), /media/i);
  }
});

test('strict validation rejects invalid versions, legacy shadow fields, bad params, and override violations', () => {
  const base = makeBaseV2('classic');

  assert.throws(() => parseProjectFileV2('not json'), /JSON hợp lệ/);
  assert.throws(() => parseProjectFileV2('[]'), /object JSON/);
  assert.throws(() => parseProjectFileV2(JSON.stringify({ ...base, version: 1 })), /migrate/);
  assert.throws(() => parseProjectFileV2(JSON.stringify({ ...base, version: 3 })), /không được hỗ trợ/);
  assert.throws(() => detectProjectFileVersion({ version: 99 }), /không được hỗ trợ/);

  // Legacy V1 fields must never be tolerated inside canonical V2.
  assert.throws(() => validateProjectV2({ ...base, effect: { preset: 'classic' } }), /effect/);
  assert.throws(() => validateProjectV2({ ...base, motion: { enter: true } }), /motion/);

  const withCueLegacyEffect = makeBaseV2('classic');
  withCueLegacyEffect.cues[0].effect = { preset: 'aurora' };
  assert.throws(() => validateProjectV2(withCueLegacyEffect), /effect/);

  const withCueLegacyMotion = makeBaseV2('classic');
  withCueLegacyMotion.cues[0].motion = { wipe: true };
  assert.throws(() => validateProjectV2(withCueLegacyMotion), /motion/);

  // Project-only fields rejected in cue.styleOverride.
  const badOverride = makeBaseV2('classic');
  badOverride.cues[0].styleOverride = { stage: { id: 'lyric-flow' } };
  assert.throws(() => validateProjectV2(badOverride), /stage/);

  // Unknown effect id, invalid params, non-finite numbers, invalid font rejected.
  const badEffectId = makeBaseV2('classic');
  badEffectId.style.effects.entrance = { id: 'sparkle-boom' };
  assert.throws(() => validateProjectV2(badEffectId), /không tồn tại/);

  const badDuration = makeBaseV2('classic');
  badEffectParamCheck(badDuration);

  const badFont = makeBaseV2('classic');
  badFont.style.typography.font = 'helvetica';
  assert.throws(() => validateProjectV2(badFont), /Font/);

  const badDimensions = makeBaseV2('classic');
  badDimensions.width = 800;
  assert.throws(() => validateProjectV2(badDimensions), /Project V2 không hợp lệ/);
});

function badEffectParamCheck(project) {
  project.style.effects.entrance = { id: 'classic-rise', duration: 99, stagger: 0 };
  assert.throws(() => validateProjectV2(project), /duration/);

  project.style.effects.entrance = { id: 'classic-rise', duration: Number.NaN, stagger: 0 };
  assert.throws(() => validateProjectV2(project), /duration/);
}

test('valid context-dependent style combinations and template metadata independence hold under V2', () => {
  const projectA = makeBaseV2('classic');
  projectA.style.typography.font = 'cormorant';
  projectA.style.typography.fontStyle = 'normal';
  const cleanA = validateProjectV2(projectA);

  const resA = resolveCueStyle(cleanA.style, cleanA.cues[0]);
  assert.equal(resA.effective.font.fontStyle, 'italic');
  assert.ok(resA.diagnostics.some((d) => d.code === 'FONT_ITALIC_ONLY'));

  // Swapping templateId metadata must not change effective rendering properties.
  const projectB = structuredClone(cleanA);
  projectB.style.templateId = 'whisper';
  const cleanB = validateProjectV2(projectB);
  const resB = resolveCueStyle(cleanB.style, cleanB.cues[0]);
  assert.deepEqual(resB.effective, resA.effective);
  assert.deepEqual(resB.diagnostics, resA.diagnostics);
});

test('validateProjectV2 and serializeProjectV2 never mutate frozen input objects', () => {
  const style = cloneTemplateStyle('classic');
  const frozenProject = Object.freeze({
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 180,
    style: Object.freeze({
      ...style,
      typography: Object.freeze({ ...style.typography }),
      appearance: Object.freeze({ ...style.appearance }),
      layout: Object.freeze({ ...style.layout }),
      backgroundDefaults: Object.freeze({ ...style.backgroundDefaults }),
      stage: Object.freeze({ ...style.stage }),
      effects: Object.freeze({ ...style.effects }),
    }),
    cues: Object.freeze([
      Object.freeze({
        text: 'lời hát',
        start: 0,
        words: Object.freeze([
          Object.freeze({ text: 'lời', start: 0 }),
          Object.freeze({ text: 'hát', start: 0.5 }),
        ]),
        styleOverride: Object.freeze({
          appearance: Object.freeze({ color: '#abcdef' }),
        }),
      }),
    ]),
  });

  const validated = validateProjectV2(frozenProject);
  const serialized = serializeProjectV2({ project: validated, media: { audio: 'track.mp3' } });
  assert.equal(parseProjectFileV2(serialized).cues[0].styleOverride.appearance.color, '#abcdef');
});
