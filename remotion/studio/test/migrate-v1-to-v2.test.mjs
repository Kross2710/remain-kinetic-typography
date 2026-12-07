import assert from 'node:assert/strict';
import test from 'node:test';

import { PRESETS } from '../effects.mjs';
import { serializeProject } from '../editor.mjs';
import {
  MIGRATION_WARNING_CODES,
  migrateV1ToV2,
} from '../migrate-v1-to-v2.mjs';
import { parseProjectFileV2, serializeProjectV2 } from '../project-v2.mjs';
import { resolveCueStyle } from '../style-resolve.mjs';
import { STYLE_TEMPLATES } from '../style-templates.mjs';

function makeCue(text, start, duration, opts = {}) {
  const parts = text.trim().split(/\s+/u);
  const words = parts.map((word, idx) => ({
    text: word,
    start: Number((start + (duration * idx) / parts.length).toFixed(3)),
    ...(idx === parts.length - 1 && opts.emphasis ? { emphasis: true } : {}),
    ...(idx === 0 && opts.confirmed ? { confirmed: true } : {}),
  }));
  const cue = { text, start, words };
  if (opts.hook !== undefined) cue.hook = opts.hook;
  if (opts.effect !== undefined) cue.effect = opts.effect;
  if (opts.motion !== undefined) cue.motion = opts.motion;
  if (opts.perspective !== undefined) cue.perspective = opts.perspective;
  if (opts.attachment !== undefined) cue.attachment = opts.attachment;
  if (opts.timing !== undefined) cue.timing = opts.timing;
  return cue;
}

function makeBaseV1(preset = 'classic', motion = undefined) {
  const effect = preset ? { ...PRESETS[preset], ...(motion ? { motion } : {}) } : undefined;
  return {
    version: 1,
    width: 720,
    height: 1280,
    durationInFrames: 300,
    ...(effect ? { effect } : {}),
    cues: [
      makeCue('dòng thứ nhất', 0, 2, { confirmed: true, emphasis: true }),
      makeCue('I will remain', 3, 2, { hook: true }),
    ],
  };
}

test('migrates all 6 legacy presets accurately and defaults omitted project.effect to classic', () => {
  for (const presetId of ['classic', 'aurora', 'whisper', 'indie-rnb', 'hk97', 'web-match']) {
    const { project, warnings } = migrateV1ToV2(makeBaseV1(presetId));
    assert.equal(warnings.length, 0);
    assert.equal(project.version, 2);
    assert.deepEqual(project.style, STYLE_TEMPLATES[presetId]);
  }

  const omittedEffect = makeBaseV1(null);
  assert.deepEqual(migrateV1ToV2(omittedEffect).project.style, STYLE_TEMPLATES.classic);
});

test('migrates all 32 Boolean combinations of shared motion accurately for classic, aurora, and whisper', () => {
  for (const preset of ['classic', 'aurora', 'whisper']) {
    for (let mask = 0; mask < 32; mask += 1) {
      const motion = {
        enter: Boolean(mask & 1),
        wipe: Boolean(mask & 2),
        ink: Boolean(mask & 4),
        drift: Boolean(mask & 8),
        flow: Boolean(mask & 16),
      };
      const { project, warnings } = migrateV1ToV2(makeBaseV1(preset, motion));

      const expectedStage = motion.flow
        ? 'lyric-flow'
        : preset === 'whisper'
          ? 'whisper-stack'
          : 'single';
      assert.equal(project.style.stage.id, expectedStage);

      if (motion.enter) {
        assert.equal(project.style.effects.entrance.id, 'web-entry');
      } else {
        assert.equal(project.style.effects.entrance.id, `${preset}-rise`);
      }

      if (motion.ink) {
        assert.deepEqual(project.style.effects.hookEntrance, { id: 'ink-reveal' });
      } else if (preset === 'whisper') {
        assert.deepEqual(project.style.effects.hookEntrance, {
          id: 'whisper-grapheme',
          duration: PRESETS.whisper.entry,
        });
      } else {
        assert.equal(project.style.effects.hookEntrance, undefined);
      }

      if (motion.wipe) {
        assert.deepEqual(project.style.effects.wordAnim, {
          id: 'karaoke-wipe',
          emphasisTiming: preset === 'classic' ? 'active' : 'always',
        });
      } else {
        const defaultWord = {
          classic: 'classic-snap',
          aurora: 'aurora-smooth',
          whisper: 'whisper-soft',
        }[preset];
        assert.equal(project.style.effects.wordAnim.id, defaultWord);
      }

      if (preset === 'whisper') {
        assert.deepEqual(project.style.effects.continuous, {
          id: 'whisper-drift',
          amountEm: -0.16,
        });
        assert.ok(
          warnings.some((w) => w.code === MIGRATION_WARNING_CODES.WHISPER_LINE_DRIFT_IGNORED),
        );
      } else if (motion.drift) {
        assert.deepEqual(project.style.effects.continuous, {
          id: 'hold-drift',
          amountEm: -0.18,
        });
      } else {
        assert.deepEqual(project.style.effects.continuous, { id: 'none' });
      }

      const hookRes = resolveCueStyle(project.style, project.cues[1]);
      if (motion.ink) {
        assert.equal(hookRes.effective.entrance.id, 'ink-reveal');
      } else if (preset === 'whisper') {
        assert.equal(hookRes.effective.entrance.id, 'whisper-grapheme');
      } else {
        assert.equal(hookRes.effective.entrance.id, project.style.effects.entrance.id);
      }
    }
  }
});

test('suppresses stale cinematic motion flags while keeping legacy line overrides on cinematic projects active', () => {
  const staleMotion = { enter: true, wipe: true, ink: true, drift: true, flow: true };
  for (const preset of ['indie-rnb', 'hk97']) {
    const v1 = makeBaseV1(preset, staleMotion);
    v1.cues[0].motion = { enter: true, wipe: true };
    v1.cues[1].effect = { ...PRESETS.classic };

    const { project, warnings } = migrateV1ToV2(v1);
    assert.equal(project.style.stage.id, 'single');
    assert.equal(project.style.effects.entrance.id, 'fade-in');
    assert.equal(project.style.effects.wordAnim.id, 'none');
    assert.equal(project.style.effects.continuous.id, 'none');
    assert.equal(project.cues[0].styleOverride, undefined);
    assert.ok(
      warnings.some((w) => w.code === MIGRATION_WARNING_CODES.STALE_CINEMATIC_MOTION_SUPPRESSED),
    );

    // Legacy classic line inside cinematic project preserves saved V1 shared motion flags.
    const resolvedClassicLine = resolveCueStyle(project.style, project.cues[1]);
    assert.equal(resolvedClassicLine.effective.entrance.id, 'ink-reveal');
    assert.equal(resolvedClassicLine.effective.wordAnim.id, 'karaoke-wipe');
    assert.deepEqual(resolvedClassicLine.effective.continuous, { id: 'hold-drift', amountEm: -0.18 });
  }
});

test('preserves full ownership for cue.effect overrides and sparse inheritance for cue.motion overrides', () => {
  const v1 = makeBaseV1('classic', { wipe: false, drift: true });
  v1.effect.font = 'sans';
  v1.effect.color = '#112233';
  v1.effect.accent = '#445566';
  v1.effect.letterSpacing = 4;
  // Cue 0 has complete legacy effect snapshot; Cue 1 has sparse motion override only.
  v1.cues[0].effect = { ...PRESETS.aurora };
  v1.cues[1].motion = { wipe: true, ink: false, drift: false };

  const { project, warnings } = migrateV1ToV2(v1);
  assert.ok(
    warnings.some((w) => w.code === MIGRATION_WARNING_CODES.LETTER_SPACING_PX_CONVERTED),
  );
  assert.ok(
    warnings.some((w) => w.code === MIGRATION_WARNING_CODES.LEGACY_FULL_CUE_OVERRIDE_PRESERVED),
  );

  // Subsequent project-level color changes must NOT clobber Cue 0 (full V1 snapshot)
  // but MUST propagate to Cue 1 (motion-only V1 override).
  project.style.appearance.color = '#ffffff';
  const resCue0 = resolveCueStyle(project.style, project.cues[0]);
  const resCue1 = resolveCueStyle(project.style, project.cues[1]);

  assert.equal(resCue0.resolved.appearance.color, PRESETS.aurora.color);
  assert.equal(resCue0.resolved.effects.exit.id, 'aurora-trail');
  assert.equal(resCue1.resolved.appearance.color, '#ffffff');
  assert.deepEqual(resCue1.resolved.effects.wordAnim, {
    id: 'karaoke-wipe',
    emphasisTiming: 'active',
  });
  assert.equal(resCue1.resolved.effects.hookEntrance, undefined);
  assert.equal(resCue1.resolved.effects.continuous.id, 'none');

  // Cue-level motion.wipe inside Aurora & Whisper migrates to emphasisTiming: 'always'.
  const auroraCueWipe = makeBaseV1('aurora', { wipe: false });
  auroraCueWipe.cues[1].motion = { wipe: true };
  assert.deepEqual(migrateV1ToV2(auroraCueWipe).project.cues[1].styleOverride.effects.wordAnim, {
    id: 'karaoke-wipe',
    emphasisTiming: 'always',
  });

  const whisperCueWipe = makeBaseV1('whisper', { wipe: false });
  whisperCueWipe.cues[1].motion = { wipe: true };
  assert.deepEqual(migrateV1ToV2(whisperCueWipe).project.cues[1].styleOverride.effects.wordAnim, {
    id: 'karaoke-wipe',
    emphasisTiming: 'always',
  });
});

test('pins mixed Flow + cinematic lines and preserves background, media tri-state, attachments, ranges, and Web Match', () => {
  const flowV1 = makeBaseV1('classic', { flow: true });
  flowV1.cues[1].effect = { ...PRESETS['indie-rnb'] };
  flowV1.cues[1].hook = true;
  flowV1.videoTrack = [
    {
      id: 'c1',
      mediaId: 'm1',
      name: 'bg.mp4',
      sourceFrames: 500,
      inFrame: 0,
      outFrame: 300,
      muted: true,
    },
  ];
  flowV1.cues[0].attachment = { end: 2.2, segments: [{ clipId: 'c1', offsetFrames: 0 }] };
  flowV1.cues[0].timing = { startFrame: 0, endFrame: 70, offsetFrames: 0 };
  flowV1.renderRange = { startFrame: 0, endFrame: 250 };
  flowV1.sections = [{ start: 0, kind: 'verse' }];
  flowV1.showSections = true;
  flowV1.backgroundEffects = [];

  const serializedV1 = serializeProject({
    project: flowV1,
    media: { audio: 'song.mp3', video: null },
  });
  const migrated = migrateV1ToV2(serializedV1);
  assert.equal(migrated.v1Snapshot, serializedV1);
  assert.equal(migrated.project.cues[1].styleOverride.flowParticipation, 'pinned');
  assert.equal(
    resolveCueStyle(migrated.project.style, migrated.project.cues[1]).effective.pinnedOutsideFlow,
    true,
  );
  assert.deepEqual(migrated.project.backgroundEffects, []);
  assert.deepEqual(migrated.project.videoTrack, flowV1.videoTrack);
  assert.deepEqual(migrated.project.cues[0].attachment, flowV1.cues[0].attachment);
  assert.deepEqual(migrated.project.cues[0].timing, flowV1.cues[0].timing);
  assert.deepEqual(migrated.project.renderRange, flowV1.renderRange);
  assert.deepEqual(migrated.project.sections, flowV1.sections);
  assert.equal(migrated.project.showSections, true);
  assert.deepEqual(migrated.project.media, { audio: 'song.mp3', video: null });

  // V1 JSON -> migrateV1ToV2 -> serializeProjectV2 -> parseProjectFileV2 round-trip.
  const v2Json = serializeProjectV2({ project: migrated.project });
  const reparsed = parseProjectFileV2(v2Json);
  assert.deepEqual(reparsed, migrated.project);

  // Omitted media & omitted backgroundEffects stay omitted through V1 -> V2 migration.
  const minimalV1 = makeBaseV1('whisper');
  delete minimalV1.backgroundEffects;
  const minRes = migrateV1ToV2(minimalV1);
  assert.equal(minRes.project.backgroundEffects, undefined);
  assert.deepEqual(minRes.project.style.backgroundDefaults, {
    implicitShade: true,
    implicitWhisperAtmosphere: true,
  });
  assert.deepEqual(minRes.project.media, { audio: undefined, video: undefined });

  // Web Match migration ignores stale motion and records warning.
  const webV1 = makeBaseV1('web-match', { wipe: true });
  const webRes = migrateV1ToV2(webV1);
  assert.equal(webRes.project.style.strategy, 'web-match');
  assert.ok(webRes.warnings.some((w) => w.code === MIGRATION_WARNING_CODES.WEB_MATCH_MOTION_IGNORED));
});

test('migration is deterministic, non-mutating, and rejects V2 or invalid V1 inputs', () => {
  const input = Object.freeze({
    version: 1,
    width: 720,
    height: 1280,
    durationInFrames: 180,
    effect: Object.freeze({ ...PRESETS.aurora, motion: Object.freeze({ drift: true, flow: true }) }),
    cues: Object.freeze([
      Object.freeze({
        text: 'hello world',
        start: 0,
        words: Object.freeze([
          Object.freeze({ text: 'hello', start: 0 }),
          Object.freeze({ text: 'world', start: 1 }),
        ]),
      }),
    ]),
  });

  const first = migrateV1ToV2(input);
  const second = migrateV1ToV2(input);
  assert.deepEqual(first, second);

  assert.throws(() => migrateV1ToV2({ ...input, version: 2 }), /version 2/);
  assert.throws(() => migrateV1ToV2(JSON.stringify({ ...input, version: 2 })), /version 2/);
  assert.throws(() => migrateV1ToV2(JSON.stringify({ ...input, version: 99 })), /version 1/);
  assert.throws(() => migrateV1ToV2('not json'), /JSON hợp lệ/);
});
