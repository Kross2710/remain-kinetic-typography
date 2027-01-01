import assert from 'node:assert/strict';
import test from 'node:test';

import { PRESETS } from '../effects.mjs';
import { serializeProject } from '../editor.mjs';
import {
  HISTORY_LIMIT,
  canRedoV2,
  canUndoV2,
  createEditorV2,
  editorReducerV2,
  parseAnyProjectFile,
  serializeProjectV2,
  toProjectV2,
} from '../editor-v2.mjs';
import { importLyrics, setCueStart, setWordStart } from '../project.mjs';
import { resolveCueStyle } from '../style-resolve.mjs';
import { cloneTemplateStyle, STYLE_TEMPLATES } from '../style-templates.mjs';

const makeCues = () =>
  importLyrics('[00:00.00]Một nhịp thở\n[00:05.00]Rồi chữ bắt đầu', 10);

function makeRichProject() {
  const cues = makeCues();
  cues[0].words[0].confirmed = true;
  cues[0].words[1].emphasis = true;
  cues[1].hook = true;
  cues[0].perspective = {
    aspect: 'tall',
    corners: [
      { x: 0.1, y: 0.2 },
      { x: 0.9, y: 0.2 },
      { x: 0.9, y: 0.8 },
      { x: 0.1, y: 0.8 },
    ],
  };
  cues[0].attachment = { end: 4.5, segments: [{ clipId: 'clip-1', offsetFrames: 12 }] };
  cues[1].timing = { startFrame: 150, endFrame: 270, offsetFrames: 0 };
  return {
    version: 2,
    width: 720,
    height: 1280,
    durationInFrames: 300,
    style: cloneTemplateStyle('aurora'),
    cues,
    videoTrack: [
      {
        id: 'clip-1',
        mediaId: 'm1',
        name: 'clip.mp4',
        sourceFrames: 600,
        inFrame: 0,
        outFrame: 300,
        muted: false,
      },
    ],
    videoDurationInFrames: 240,
    backgroundEffects: [{ id: 'bg-1', kind: 'lyric-shade', startFrame: 0, endFrame: 150 }],
    renderRange: { startFrame: 30, endFrame: 240 },
    sections: [{ start: 0, kind: 'verse' }],
    showSections: true,
    media: { audio: 'song.mp3', video: null },
  };
}

test('template apply, typography edits, undo/redo, and reset preserve sparse line overrides and retained fields', () => {
  const rich = makeRichProject();
  const initial = createEditorV2(rich);
  // Media references / Blobs must never enter editor history snapshots.
  assert.equal('media' in initial, false);
  assert.equal(Object.isFrozen(initial), true);
  assert.equal(Object.isFrozen(initial.style), true);

  // Override cue 0 font & entrance, then apply another template -> cue 0 override survives!
  const withCueFont = editorReducerV2(initial, {
    type: 'updateCueStyleOverride',
    cueIndex: 0,
    patch: {
      typography: { font: 'cormorant' },
      effects: { entrance: { id: 'aurora-rise', duration: 1.25 } },
    },
  });
  const withWhisper = editorReducerV2(withCueFont, {
    type: 'applyTemplate',
    templateId: 'whisper',
  });

  assert.equal(withWhisper.style.templateId, 'whisper');
  assert.equal(withWhisper.style.backgroundDefaults.implicitWhisperAtmosphere, true);
  assert.equal(withWhisper.cues[0].styleOverride.typography.font, 'cormorant');
  assert.deepEqual(withWhisper.cues[0].styleOverride.effects.entrance, {
    id: 'aurora-rise',
    duration: 1.25,
  });

  // Resetting project to template restores whisper defaults without deleting cue 0 override.
  const modifiedProject = editorReducerV2(withWhisper, {
    type: 'updateProjectStyle',
    patch: { typography: { font: 'mono', letterSpacingEm: 0.1 } },
  });
  assert.equal(modifiedProject.style.typography.font, 'mono');
  const resetProj = editorReducerV2(modifiedProject, { type: 'resetProjectToTemplate' });
  assert.deepEqual(resetProj.style, STYLE_TEMPLATES.whisper);
  assert.equal(resetProj.cues[0].styleOverride.typography.font, 'cormorant');

  // Undo & redo restore exact snapshots and retained timing/perspective/attachment/range/track.
  const undoneToModified = editorReducerV2(resetProj, { type: 'undo' });
  assert.equal(undoneToModified.style.typography.font, 'mono');
  const redoneReset = editorReducerV2(undoneToModified, { type: 'redo' });
  assert.equal(redoneReset.style.typography.font, 'serif');
  assert.deepEqual(redoneReset.renderRange, rich.renderRange);
  assert.deepEqual(redoneReset.videoTrack, rich.videoTrack);
  assert.equal(redoneReset.videoDurationInFrames, 240);
  assert.deepEqual(redoneReset.backgroundEffects, rich.backgroundEffects);
  assert.deepEqual(redoneReset.sections, rich.sections);
  assert.equal(redoneReset.showSections, true);
  assert.deepEqual(redoneReset.cues[0].perspective, rich.cues[0].perspective);
  assert.deepEqual(redoneReset.cues[0].attachment, rich.cues[0].attachment);
  assert.deepEqual(redoneReset.cues[1].timing, rich.cues[1].timing);
  assert.equal(redoneReset.cues[0].words[0].confirmed, true);
  assert.equal(redoneReset.cues[0].words[1].emphasis, true);

  // Explicit opt-out clears line overrides when applying template.
  const clearedOverrides = editorReducerV2(resetProj, {
    type: 'applyTemplate',
    templateId: 'classic',
    preserveLineOverrides: false,
  });
  assert.equal(clearedOverrides.cues[0].styleOverride, undefined);
});

test('atomic effect-slot replacement, explicit none/null hookEntrance, and property/line resets work across undo/redo', () => {
  const start = createEditorV2(makeRichProject()); // whisper-free aurora project

  // Give cue 1 an aurora-rise override with custom duration 1.1, then atomically swap to fade-in.
  const s1 = editorReducerV2(start, {
    type: 'updateCueStyleOverride',
    cueIndex: 1,
    patch: {
      typography: { font: 'times' },
      effects: {
        entrance: { id: 'aurora-rise', duration: 1.1, stagger: 0.1 },
        hookEntrance: { id: 'ink-reveal' },
        continuous: { id: 'none' },
      },
    },
  });
  const s2 = editorReducerV2(s1, {
    type: 'updateCueStyleOverride',
    cueIndex: 1,
    patch: {
      effects: {
        entrance: { id: 'fade-in' },
      },
    },
  });
  // Old duration/stagger must NOT leak onto fade-in!
  assert.deepEqual(s2.cues[1].styleOverride.effects.entrance, { id: 'fade-in' });

  // Apply Whisper at project level so project has whisper-grapheme hookEntrance, then compare null vs { id: 'none' }.
  const sWhisper = editorReducerV2(s2, { type: 'applyTemplate', templateId: 'whisper' });
  const sNullHook = editorReducerV2(sWhisper, {
    type: 'updateCueStyleOverride',
    cueIndex: 1,
    patch: { effects: { hookEntrance: null } },
  });
  assert.equal(sNullHook.cues[1].styleOverride.effects.hookEntrance, null);
  assert.equal(resolveCueStyle(sNullHook.style, sNullHook.cues[1]).effective.entrance.id, 'fade-in');

  const sNoneHook = editorReducerV2(sNullHook, {
    type: 'updateCueStyleOverride',
    cueIndex: 1,
    patch: { effects: { hookEntrance: { id: 'none' } } },
  });
  assert.deepEqual(sNoneHook.cues[1].styleOverride.effects.hookEntrance, { id: 'none' });
  assert.deepEqual(resolveCueStyle(sNoneHook.style, sNoneHook.cues[1]).effective.entrance, {
    id: 'none',
  });

  // Reset single path -> typography.font gone, other overrides intact.
  const sResetFont = editorReducerV2(sNoneHook, {
    type: 'resetCueOverridePath',
    cueIndex: 1,
    path: 'typography.font',
  });
  assert.equal(sResetFont.cues[1].styleOverride.typography, undefined);
  assert.deepEqual(sResetFont.cues[1].styleOverride.effects.hookEntrance, { id: 'none' });

  // Reset complete line -> styleOverride removed completely; undo brings back exact null/none state.
  const sResetLine = editorReducerV2(sResetFont, { type: 'resetCueStyle', cueIndex: 1 });
  assert.equal(sResetLine.cues[1].styleOverride, undefined);
  assert.equal(
    editorReducerV2(sResetLine, { type: 'undo' }).cues[1].styleOverride.effects.hookEntrance.id,
    'none',
  );
});

test('no-op guards, redo invalidation, HISTORY_LIMIT = 100, and lyric/video/background commits behave cleanly', () => {
  assert.equal(HISTORY_LIMIT, 100);
  let state = createEditorV2({ cues: makeCues() });

  // No-op actions return exact same state identity without creating history entries.
  assert.equal(editorReducerV2(state, { type: 'undo' }), state);
  assert.equal(editorReducerV2(state, { type: 'redo' }), state);
  assert.equal(editorReducerV2(state, { type: 'commit', cues: state.cues }), state);
  assert.equal(editorReducerV2(state, { type: 'resetCueStyle', cueIndex: 0 }), state);
  assert.equal(
    editorReducerV2(state, { type: 'applyTemplate', templateId: 'classic' }),
    state,
  );
  assert.equal(state.past.length, 0);

  // Redo stack clears on new edit.
  const tapped = editorReducerV2(state, {
    type: 'commit',
    cues: setWordStart(state.cues, 0, 1, 1.5, 10),
  });
  const undone = editorReducerV2(tapped, { type: 'undo' });
  assert.equal(canRedoV2(undone), true);
  const branched = editorReducerV2(undone, {
    type: 'commit',
    cues: setCueStart(undone.cues, 1, 6, 10),
  });
  assert.equal(canRedoV2(branched), false);
  assert.equal(canUndoV2(branched), true);

  // HISTORY_LIMIT = 100 enforced accurately across >100 commits.
  state = createEditorV2({ cues: makeCues() });
  for (let i = 0; i < HISTORY_LIMIT + 15; i += 1) {
    const startSec = Number((4 + (i % 40) * 0.05).toFixed(2));
    state = editorReducerV2(state, {
      type: 'commit',
      cues: setCueStart(state.cues, 1, startSec, 10),
    });
  }
  assert.equal(state.past.length, HISTORY_LIMIT);

  // Snapshot immutability & reset clearing history.
  assert.throws(() => {
    state.past[0].style.appearance.color = '#000000';
  });
  const exported = toProjectV2(state);
  exported.appearance = undefined;
  assert.equal(state.style.appearance.color, STYLE_TEMPLATES.classic.appearance.color);

  const resetSame = editorReducerV2(createEditorV2(toProjectV2(state)), {
    type: 'reset',
    project: toProjectV2(state),
  });
  assert.equal(resetSame.past.length, 0);
  const resetFresh = editorReducerV2(state, { type: 'reset', project: toProjectV2(state) });
  assert.equal(resetFresh.past.length, 0);
  assert.equal(resetFresh.future.length, 0);
});

test('project-level updateProjectStyle switches entrance atomically without parameter leak', () => {
  const start = createEditorV2({
    cues: makeCues(),
    style: cloneTemplateStyle('aurora'),
  });
  const replaced = editorReducerV2(start, {
    type: 'updateProjectStyle',
    patch: {
      effects: {
        entrance: { id: 'fade-in' },
      },
    },
  });
  assert.deepEqual(replaced.style.effects.entrance, { id: 'fade-in', duration: 0.4 });
  assert.equal('stagger' in replaced.style.effects.entrance, false);
});

test('parseAnyProjectFile handles V1 migration, V2 direct load, media tri-state, and rejects bad versions', () => {
  const v1Json = serializeProject({
    project: {
      width: 720,
      height: 1280,
      durationInFrames: 300,
      effect: { ...PRESETS.whisper, motion: { wipe: true } },
      cues: makeCues(),
    },
    media: { audio: 'remain.mp3', video: null },
  });

  const fromV1 = parseAnyProjectFile(v1Json);
  assert.equal(fromV1.sourceVersion, 1);
  assert.equal(fromV1.migrated, true);
  assert.equal(fromV1.v1Snapshot, v1Json);
  assert.equal(fromV1.project.version, 2);
  assert.equal(fromV1.project.style.backgroundDefaults.implicitWhisperAtmosphere, true);
  assert.equal(fromV1.project.style.effects.wordAnim.id, 'karaoke-wipe');
  assert.deepEqual(fromV1.project.media, { audio: 'remain.mp3', video: null });

  const v2Json = serializeProjectV2({
    project: fromV1.project,
    media: { audio: 'remain.mp3' },
  });
  const fromV2 = parseAnyProjectFile(v2Json);
  assert.equal(fromV2.sourceVersion, 2);
  assert.equal(fromV2.migrated, false);
  assert.equal(fromV2.v1Snapshot, undefined);
  assert.equal(fromV2.warnings.length, 0);
  assert.deepEqual(fromV2.project.media, { audio: 'remain.mp3', video: undefined });

  assert.throws(() => parseAnyProjectFile(JSON.stringify({ version: 0 })), /không được hỗ trợ/);
  assert.throws(() => parseAnyProjectFile(JSON.stringify({ version: 3 })), /không được hỗ trợ/);
  assert.throws(() => parseAnyProjectFile('invalid-json'), /JSON hợp lệ/);
});
