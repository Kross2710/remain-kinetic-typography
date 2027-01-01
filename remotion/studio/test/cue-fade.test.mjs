import test from 'node:test';
import assert from 'node:assert/strict';
import {cueFade} from '../cue-fade.mjs';

for (const duration of [.17, .3, .5, .8, 2]) {
  test(`cinematic fade ${duration}s reaches full opacity without crossing cue bounds`, () => {
    const peak = cueFade(duration / 2, duration);
    assert.ok(Math.abs(peak.opacity - 1) < 1e-12, `peak ${peak.opacity}`);
    assert.ok(peak.entryDuration + peak.exitDuration <= duration + 1e-12);
    assert.equal(cueFade(0, duration).opacity, 0);
    assert.equal(cueFade(duration, duration).opacity, 0);
    assert.equal(cueFade(-.1, duration).opacity, 0);
    assert.equal(cueFade(duration + .1, duration).opacity, 0);
    let previous = 0;
    for (let i = 0; i <= 50; i++) {
      const offset = duration * i / 100;
      const opacity = cueFade(offset, duration).opacity;
      assert.ok(opacity >= previous - 1e-12);
      assert.ok(Math.abs(opacity - cueFade(duration - offset, duration).opacity) < 1e-12);
      previous = opacity;
    }
    // At 30fps even a 0.17s cue must have a clearly visible sampled peak.
    const samples = Array.from({length: Math.ceil(duration * 30)}, (_, frame) => cueFade(frame / 30, duration).opacity);
    assert.ok(Math.max(...samples) > .85);
  });
}

test('normal cues keep 0.4s at each end and a full-opacity plateau', () => {
  assert.deepEqual(cueFade(1, 2), {entryDuration: .4, exitDuration: .4, opacity: 1});
  assert.equal(cueFade(.2, 2).opacity, .5);
  assert.ok(Math.abs(cueFade(1.8, 2).opacity - .5) < 1e-12);
});

test('compression preserves an asymmetric entry/exit ratio', () => {
  const fade = cueFade(.1, .3, .2, .4);
  assert.ok(Math.abs(fade.entryDuration - .1) < 1e-12);
  assert.ok(Math.abs(fade.exitDuration - .2) < 1e-12);
  assert.ok(Math.abs(fade.opacity - 1) < 1e-12);
});

test('zero-length entry or exit does not divide by zero', () => {
  assert.equal(cueFade(0, 1, 0, .4).opacity, 1);
  assert.equal(cueFade(1, 1, .4, 0).opacity, 1);
  assert.equal(cueFade(.5, 1, 0, 0).opacity, 1);
});
