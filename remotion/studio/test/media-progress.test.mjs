import assert from 'node:assert/strict';
import test from 'node:test';
import {mediaProgress} from '../server.mjs';

test('reports intermediate FFmpeg progress from both microsecond clocks', () => {
  const ratios = [];
  const report = mediaProgress(8, ratio => ratios.push(ratio));
  report('out_time_us=N/A');
  report('out_time_us=2000000');
  report('out_time_ms=2000000');
  report('out_time_us=1000000');
  report('out_time_ms=4000000\r');
  assert.deepEqual(ratios, [0.25, 0.5]);

  report('timestamp=6.0');
  report('out_time_us=9000000');
  assert.deepEqual(ratios, [0.25, 0.5, 0.75, 1]);
});
