import assert from 'node:assert/strict';
import test from 'node:test';
import {ETA_UNKNOWN, formatEta} from '../eta.mjs';

// The native-render ETA must never be displayed as "0 seconds" while work remains, and an
// unavailable estimate must be explicit about being unknown. A positive estimate keeps its
// millisecond precision below one second.
test('formatEta reports an unavailable estimate as unknown', () => {
  assert.equal(formatEta(null), ETA_UNKNOWN);
  assert.equal(formatEta(undefined), ETA_UNKNOWN);
  assert.equal(formatEta(NaN), ETA_UNKNOWN);
  assert.equal(formatEta(0), ETA_UNKNOWN, 'A zero estimate is not a real estimate');
  assert.equal(formatEta(-1), ETA_UNKNOWN);
});

test('formatEta keeps millisecond units for sub-second estimates', () => {
  assert.equal(formatEta(1), 'còn ~1ms');
  assert.equal(formatEta(300), 'còn ~300ms', 'Sub-second estimates must not round to 0 giây');
  assert.equal(formatEta(999), 'còn ~999ms');
});

test('formatEta shows seconds and minutes for reliable estimates', () => {
  assert.equal(formatEta(1000), 'còn ~1 giây');
  assert.equal(formatEta(45000), 'còn ~45 giây');
  assert.equal(formatEta(60000), 'còn ~1 phút 0 giây');
  assert.equal(formatEta(150000), 'còn ~2 phút 30 giây');
});
