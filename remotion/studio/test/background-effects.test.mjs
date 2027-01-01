import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKGROUND_EFFECT_KINDS, BACKGROUND_EFFECT_LABELS, validateBackgroundEffects} from '../background-effects.mjs';
import {canRedo, canUndo, createEditor, editorReducer, parseProjectFile, serializeProject} from '../editor.mjs';
import {FPS, MAX_SECONDS, validateProject} from '../project.mjs';

const shortProject = {width:720, height:1280, durationInFrames:30, cues:[]};
const shade = {id:'shade-1', kind:'lyric-shade', startFrame:0, endFrame:60};
const atmosphere = {id:'whisper-1', kind:'whisper-atmosphere', startFrame:45, endFrame:MAX_SECONDS * FPS};

test('effect kinds have Vietnamese timeline labels', () => {
  assert.deepEqual(BACKGROUND_EFFECT_KINDS, ['lyric-shade', 'whisper-atmosphere']);
  assert.deepEqual(BACKGROUND_EFFECT_KINDS.map(kind => BACKGROUND_EFFECT_LABELS[kind]), ['Tối nền', 'Không khí Whisper']);
});

test('background effects survive project JSON round trips beyond the shortened duration', () => {
  const project = {...shortProject, backgroundEffects:[atmosphere, shade]};
  assert.deepEqual(validateProject(project).backgroundEffects, [atmosphere, shade]);
  assert.deepEqual(parseProjectFile(serializeProject({project})).backgroundEffects, [atmosphere, shade]);
});

test('project JSON preserves the distinction between legacy omission and an empty effects track', () => {
  const legacy = serializeProject({project:shortProject});
  assert.equal(Object.hasOwn(JSON.parse(legacy), 'backgroundEffects'), false);
  assert.equal(Object.hasOwn(parseProjectFile(legacy), 'backgroundEffects'), false);
  const empty = serializeProject({project:{...shortProject, backgroundEffects:[]}});
  assert.deepEqual(JSON.parse(empty).backgroundEffects, []);
  assert.deepEqual(parseProjectFile(empty).backgroundEffects, []);
});

test('project validation rejects invalid effect ranges', () => {
  for (const range of [
    {startFrame:-1}, {startFrame:1.5}, {endFrame:1.5}, {startFrame:'0'}, {endFrame:Infinity},
    {endFrame:null}, {endFrame:0}, {startFrame:61}, {endFrame:MAX_SECONDS * FPS + 1},
  ]) {
    assert.throws(() => validateProject({...shortProject, backgroundEffects:[{...shade, ...range}]}), /khung hình/);
  }
});

test('standalone effect validation uses the same frame ceiling as projects', () => {
  assert.deepEqual(validateBackgroundEffects([atmosphere]), [atmosphere]);
  assert.throws(() => validateBackgroundEffects([{...atmosphere, endFrame:MAX_SECONDS * FPS + 1}]), /khung hình/);
});

test('project validation rejects malformed effects and duplicate IDs', () => {
  for (const backgroundEffects of [null, {}, [null], Array(1), [{...shade, id:' '}], [{...shade, id:'x'.repeat(129)}],
    [{...shade, kind:'unknown'}], [shade, {...atmosphere, id:shade.id}]]) {
    assert.throws(() => validateProject({...shortProject, backgroundEffects}), /Hiệu ứng nền/);
  }
  const malformedJson = JSON.stringify({version:1, ...shortProject, backgroundEffects:[{...shade, endFrame:-1}]});
  assert.throws(() => parseProjectFile(malformedJson), /khung hình/);
});

test('project validation caps the effects count at 1000', () => {
  const backgroundEffects = Array.from({length:1000}, (_, i) => ({...shade, id:`shade-${i}`}));
  assert.deepEqual(validateProject({...shortProject, backgroundEffects}).backgroundEffects, backgroundEffects);
  assert.throws(() => validateProject({...shortProject, backgroundEffects:[...backgroundEffects, atmosphere]}), /Hiệu ứng nền/);
});

test('undo and redo preserve implicit, empty and populated background effects snapshots', () => {
  const cues = [];
  const implicit = createEditor(cues);
  const empty = editorReducer(implicit, {type:'commit', cues, backgroundEffects:[]});
  assert.deepEqual(empty.backgroundEffects, []);
  assert.equal(editorReducer(empty, {type:'commit', cues}), empty);
  const populated = editorReducer(empty, {type:'commit', cues, backgroundEffects:[shade]});
  const undone = editorReducer(populated, {type:'undo'});
  assert.deepEqual(undone.backgroundEffects, []);
  assert.equal(Object.hasOwn(editorReducer(undone, {type:'undo'}), 'backgroundEffects'), false);
  assert.deepEqual(editorReducer(undone, {type:'redo'}).backgroundEffects, [shade]);
});

test('video-only and cue-only commits retain the effects track', () => {
  const cues = [];
  const backgroundEffects = [shade];
  const state = createEditor(cues, undefined, backgroundEffects);
  const withVideo = editorReducer(state, {type:'commit', cues, videoTrack:[]});
  assert.equal(withVideo.backgroundEffects, backgroundEffects);
  const withCues = editorReducer(withVideo, {type:'commit', cues:[]});
  assert.equal(withCues.backgroundEffects, backgroundEffects);
  assert.equal(withCues.videoTrack, withVideo.videoTrack);
});

test('reset replaces the effects track and resets history even with unchanged cues', () => {
  const cues = [];
  const loaded = createEditor(cues, undefined, [shade]);
  assert.deepEqual(loaded.backgroundEffects, [shade]);
  const legacy = editorReducer(loaded, {type:'reset', cues});
  assert.equal(Object.hasOwn(legacy, 'backgroundEffects'), false);
  const edited = editorReducer(legacy, {type:'commit', cues, backgroundEffects:[atmosphere]});
  const stateWithRedo = editorReducer(edited, {type:'undo'});
  const reset = editorReducer(stateWithRedo, {type:'reset', cues, backgroundEffects:[]});
  assert.deepEqual(reset.backgroundEffects, []);
  assert.equal(canUndo(reset), false);
  assert.equal(canRedo(reset), false);
});
