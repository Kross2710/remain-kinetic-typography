import test from 'node:test';
import assert from 'node:assert/strict';

import {clipSpans, videoTrackFrames, validateVideoTrack, trimClip, splitClip, moveClip, removeClip, muteClip, setClipSpeed, setClipEffects, videoFilter} from '../video-track.mjs';
const clip = (overrides = {}) => ({id:'a', mediaId:'asset-a', name:'A.mp4', sourceFrames:100, inFrame:10, outFrame:40, muted:false, ...overrides});

test('clip spans are contiguous and use exclusive ends, independent of source offsets', () => {
  const a = Object.freeze(clip());
  const b = Object.freeze(clip({id:'b', mediaId:'asset-b', inFrame:50, outFrame:70}));
  const clips = Object.freeze([a, b]);
  assert.deepEqual(clipSpans(clips), [{...a, startFrame:0, endFrame:30}, {...b, startFrame:30, endFrame:50}]);
  assert.equal(videoTrackFrames(clips), 50);
  assert.deepEqual(clipSpans([]), []);
  assert.equal(videoTrackFrames([]), 0);
});

test('track validation checks unique clip IDs and absolute source frame bounds', () => {
  assert.deepEqual(validateVideoTrack([]), []);
  const a = clip();
  const b = clip({id:'b', inFrame:0, outFrame:100, muted:true});
  assert.deepEqual(validateVideoTrack([{...a, sourceUrl:'blob:ignored'}, b]), [a, b]);
  for (const invalid of [null, {}, Array(1), [null], [a, a], ...[
    {id:' '}, {mediaId:''}, {name:42}, {sourceFrames:0}, {sourceFrames:Infinity},
    {inFrame:-1}, {inFrame:10.5}, {outFrame:10}, {outFrame:101}, {muted:0},
  ].map(overrides => [clip(overrides)])]) {
    assert.throws(() => validateVideoTrack(invalid), Error);
  }
});

test('trimming uses absolute source frames without mutating the track', () => {
  const a = Object.freeze(clip());
  const b = Object.freeze(clip({id:'b'}));
  const clips = Object.freeze([a, b]);
  const trimmed = trimClip(clips, 'a', 0, 100);
  assert.deepEqual(trimmed[0], {...a, inFrame:0, outFrame:100});
  assert.equal(trimmed[1], b);
  assert.equal(trimClip(clips, 'a', 10, 40), clips);
  assert.throws(() => trimClip(clips, 'a', 40, 40));
  assert.throws(() => trimClip(clips, 'a', 0, 101));
});

test('splitting in timeline coordinates retains both halves’ media identity', () => {
  const a = Object.freeze(clip());
  const b = Object.freeze(clip({id:'b', mediaId:'asset-b', inFrame:60, outFrame:90, muted:true}));
  const clips = Object.freeze([a, b]);
  const split = splitClip(clips, 'b', 45, 'c');
  assert.equal(split[0], a);
  assert.deepEqual(split.slice(1), [{...b, outFrame:75}, {...b, id:'c', inFrame:75}]);
  assert.equal(videoTrackFrames(split), videoTrackFrames(clips));
  for (const frame of [29, 30, 45.5, 60]) assert.throws(() => splitClip(clips, 'b', frame, 'c'));
  assert.throws(() => splitClip(clips, 'b', 45, 'a'));
  assert.throws(() => splitClip(clips, 'b', 45, ' '));
});

test('moving a clip treats the destination as its final zero-based index', () => {
  const clips = Object.freeze([clip(), clip({id:'b'}), clip({id:'c'})]);
  assert.deepEqual(moveClip(clips, 'a', 1), [clips[1], clips[0], clips[2]]);
  assert.deepEqual(moveClip(clips, 'c', 0), [clips[2], clips[0], clips[1]]);
  assert.equal(moveClip(clips, 'b', 1), clips);
  assert.throws(() => moveClip(clips, 'b', 3));
  assert.throws(() => moveClip(clips, 'b', 0.5));
});

test('removing a clip only removes that instance of its source', () => {
  const clips = Object.freeze([clip(), clip({id:'b'})]);
  assert.deepEqual(removeClip(clips, 'a'), [clips[1]]);
  assert.deepEqual(removeClip([clips[0]], 'a'), []);
});

test('muting a clip only affects that instance of its source', () => {
  const clips = Object.freeze([Object.freeze(clip()), Object.freeze(clip({id:'b'}))]);
  const muted = muteClip(clips, 'a', true);
  assert.deepEqual(muted[0], {...clips[0], muted:true});
  assert.equal(muted[1], clips[1]);
  assert.equal(muteClip(muted, 'a', true), muted);
  assert.deepEqual(muteClip(muted, 'a', false), clips);
  assert.throws(() => muteClip(clips, 'a', 1));
});

test('editing a clip that is not on the track rejects the stale ID', () => {
  const clips = [clip()];
  assert.throws(() => trimClip(clips, 'missing', 10, 40), /Không tìm thấy clip/);
  assert.throws(() => splitClip(clips, 'missing', 10, 'c'), /Không tìm thấy clip/);
  assert.throws(() => moveClip(clips, 'missing', 0), /Không tìm thấy clip/);
  assert.throws(() => removeClip(clips, 'missing'), /Không tìm thấy clip/);
  assert.throws(() => muteClip(clips, 'missing', true), /Không tìm thấy clip/);
  assert.throws(() => setClipSpeed(clips, 'missing', 2), /Không tìm thấy clip/);
  assert.throws(() => setClipEffects(clips, 'missing', {}), /Không tìm thấy clip/);
});

test('clip length shrinks or grows with playback rate, and spans stay contiguous', () => {
  assert.equal(clipSpans([clip({playbackRate:2})])[0].endFrame, 15);   // (40-10)/2
  assert.equal(clipSpans([clip({playbackRate:0.5})])[0].endFrame, 60); // (40-10)/0.5
  assert.equal(clipSpans([clip()])[0].endFrame, 30);
  assert.equal(videoTrackFrames([clip({playbackRate:2})]), 15);
  assert.equal(videoTrackFrames([clip({playbackRate:0.5})]), 60);
  const a = Object.freeze(clip({playbackRate:2}));
  const b = Object.freeze(clip({id:'b', mediaId:'asset-b', inFrame:50, outFrame:70, playbackRate:1}));
  assert.deepEqual(clipSpans([a, b]), [{...a, startFrame:0, endFrame:15}, {...b, startFrame:15, endFrame:35}]);
});

test('track validation accepts and normalizes playbackRate and effects', () => {
  assert.deepEqual(validateVideoTrack([clip({playbackRate:2})]), [{...clip(), playbackRate:2}]);
  assert.deepEqual(validateVideoTrack([clip({effects:{brightness:1.5, hue:180}})]), [{...clip(), effects:{brightness:1.5, hue:180}}]);
  assert.deepEqual(validateVideoTrack([clip({effects:{brightness:1.5, unknown:123}})]), [{...clip(), effects:{brightness:1.5}}]);
  assert.deepEqual(validateVideoTrack([clip({playbackRate:1})]), [{...clip(), playbackRate:1}]);
  for (const rate of [0.24, 4.01, 0, 5, NaN, Infinity]) assert.throws(() => validateVideoTrack([clip({playbackRate:rate})]), Error);
  for (const effects of [null, [1], {brightness:0}, {hue:361}, {blur:-1}, {temperature:11}]) assert.throws(() => validateVideoTrack([clip({effects})]), Error);
});

test('setClipSpeed updates the rate, rejects out-of-range, and is idempotent', () => {
  const clips = [clip()];
  assert.deepEqual(setClipSpeed(clips, 'a', 2), [{...clip(), playbackRate:2}]);
  assert.deepEqual(setClipSpeed(clips, 'a', 0.5), [{...clip(), playbackRate:0.5}]);
  assert.equal(setClipSpeed(clips, 'a', 1), clips); // default rate is 1, so no change
  const changed = setClipSpeed(clips, 'a', 3);
  assert.equal(setClipSpeed(changed, 'a', 3), changed);
  assert.deepEqual(setClipSpeed(changed, 'a', 1), clips); // back to default
  for (const rate of [0.24, 4.01, NaN, Infinity, 5]) assert.throws(() => setClipSpeed(clips, 'a', rate), Error);
});

test('setClipEffects normalizes and is idempotent', () => {
  const clips = [clip()];
  assert.deepEqual(setClipEffects(clips, 'a', {brightness:1.5}), [{...clip(), effects:{brightness:1.5}}]);
  assert.deepEqual(setClipEffects(clips, 'a', {brightness:1.5, hue:180}), [{...clip(), effects:{brightness:1.5, hue:180}}]);
  const changed = setClipEffects(clips, 'a', {brightness:1.5});
  assert.equal(setClipEffects(changed, 'a', {brightness:1.5}), changed); // already applied
  assert.equal(setClipEffects(clips, 'a', {}), clips); // empty effects is a no-op
  assert.deepEqual(setClipEffects(changed, 'a', {}), clips); // clearing all effects removes the field
  for (const effects of [null, [1], {brightness:0}, {hue:361}]) assert.throws(() => setClipEffects(clips, 'a', effects), Error);
});

test('splitting a sped-up clip maps the timeline frame to source frames by rate', () => {
  const a = Object.freeze(clip());
  const b = Object.freeze(clip({id:'b', mediaId:'asset-b', inFrame:60, outFrame:100, muted:true, playbackRate:2}));
  const clips = Object.freeze([a, b]);
  // b occupies (100-60)/2 = 20 timeline frames; b starts at frame 30 (after a).
  // Split at timeline frame 40 -> offset (40-30)=10 -> source = 60 + 10*2 = 80.
  const split = splitClip(clips, 'b', 40, 'c');
  assert.deepEqual(split.slice(1), [{...b, outFrame:80}, {...b, id:'c', inFrame:80}]);
  assert.equal(videoTrackFrames(split), videoTrackFrames(clips));
});

test('videoFilter builds a CSS filter only from non-neutral effects', () => {
  assert.equal(videoFilter(undefined), undefined);
  assert.equal(videoFilter({}), undefined);
  assert.equal(videoFilter({brightness:1, contrast:1, saturation:1}), undefined);
  assert.equal(videoFilter({brightness:1.5}), 'brightness(1.5)');
  assert.equal(videoFilter({hue:180, grayscale:1}), 'hue-rotate(180deg) grayscale(1)');
  assert.equal(videoFilter({blur:3}), 'blur(3px)');
  assert.ok(videoFilter({temperature:5}).includes('sepia('));
  assert.ok(videoFilter({glow:5}).includes('blur('));
  assert.ok(videoFilter({vignette:50}) === undefined); // vignette is an overlay, not a CSS filter
});
