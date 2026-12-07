import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LAYOUT_PREFS,
  LAYOUT_PREFS_VERSION,
  LAYOUT_STORAGE_KEY,
  PANEL_BOUNDS,
  parseLayoutPrefs,
  readStoredLayoutPrefs,
  serializeLayoutPrefs,
  writeStoredLayoutPrefs,
} from '../layout-prefs.mjs';

// Layout prefs are UI-only: the parser must never throw and never hand back
// unusable numbers, because the workspace applies whatever it returns directly
// to the panel library. Every failure mode has to degrade to defaults.

const sum = group => Object.values(group).reduce((total, value) => total + value, 0);

test('defaults are valid and satisfy every panel bound', () => {
  assert.equal(DEFAULT_LAYOUT_PREFS.version, LAYOUT_PREFS_VERSION);
  assert.equal(DEFAULT_LAYOUT_PREFS.vertical.upper, 62);
  assert.equal(DEFAULT_LAYOUT_PREFS.vertical.timeline, 38);
  assert.equal(DEFAULT_LAYOUT_PREFS.horizontal.library, 24);
  assert.equal(DEFAULT_LAYOUT_PREFS.horizontal.preview, 48);
  assert.equal(DEFAULT_LAYOUT_PREFS.horizontal.inspector, 28);
  assert.equal(sum(DEFAULT_LAYOUT_PREFS.vertical), 100);
  assert.equal(sum(DEFAULT_LAYOUT_PREFS.horizontal), 100);
  for (const [key, value] of Object.entries(DEFAULT_LAYOUT_PREFS.vertical)) {
    const [min, max] = PANEL_BOUNDS[key];
    assert.ok(value >= min && value <= max, `${key} default ${value} outside [${min}, ${max}]`);
  }
  for (const [key, value] of Object.entries(DEFAULT_LAYOUT_PREFS.horizontal)) {
    const [min, max] = PANEL_BOUNDS[key];
    assert.ok(value >= min && value <= max, `${key} default ${value} outside [${min}, ${max}]`);
  }
  // Bounds must be satisfiable: mins sum ≤ 100 and maxes sum ≥ 100 per group.
  assert.ok(PANEL_BOUNDS.upper[0] + PANEL_BOUNDS.timeline[0] <= 100);
  assert.ok(PANEL_BOUNDS.upper[1] + PANEL_BOUNDS.timeline[1] >= 100);
  const minSum = ['library', 'preview', 'inspector'].reduce((total, key) => total + PANEL_BOUNDS[key][0], 0);
  const maxSum = ['library', 'preview', 'inspector'].reduce((total, key) => total + PANEL_BOUNDS[key][1], 0);
  assert.ok(minSum <= 100 && maxSum >= 100);
});

test('parse accepts a healthy payload unchanged', () => {
  const {prefs, recovered} = parseLayoutPrefs({
    version: 1,
    libraryCollapsed: true,
    vertical: {upper: 55, timeline: 45},
    horizontal: {library: 20, preview: 50, inspector: 30},
  });
  assert.equal(recovered, false);
  assert.equal(prefs.libraryCollapsed, true);
  assert.deepEqual(prefs.vertical, {upper: 55, timeline: 45});
  assert.deepEqual(prefs.horizontal, {library: 20, preview: 50, inspector: 30});
});

test('parse absorbs tiny float drift from the layout library', () => {
  const {prefs, recovered} = parseLayoutPrefs({
    version: 1,
    vertical: {upper: 61.99999999999999, timeline: 38.00000000000001},
    horizontal: {library: 23.999999999, preview: 48.000000001, inspector: 28.000000000},
  });
  assert.equal(recovered, false);
  assert.ok(Math.abs(sum(prefs.vertical) - 100) < 1e-6);
  assert.ok(Math.abs(sum(prefs.horizontal) - 100) < 1e-6);
});

test('parse clamps out-of-bounds panels and rebalances to 100', () => {
  const {prefs, recovered} = parseLayoutPrefs({
    version: 1,
    vertical: {upper: 90, timeline: 10}, // upper above max, timeline below min
    horizontal: {library: 50, preview: 30, inspector: 20},
  });
  assert.equal(recovered, false);
  assert.ok(prefs.vertical.upper <= PANEL_BOUNDS.upper[1]);
  assert.ok(prefs.vertical.timeline >= PANEL_BOUNDS.timeline[0]);
  assert.ok(Math.abs(sum(prefs.vertical) - 100) < 1e-6);
  assert.ok(prefs.horizontal.library <= PANEL_BOUNDS.library[1]);
  assert.ok(Math.abs(sum(prefs.horizontal) - 100) < 1e-6);

  // Extreme-but-finite values clamp into the largest satisfiable spread, not recovery.
  const extreme = parseLayoutPrefs({
    version: 1,
    vertical: {upper: 100, timeline: 0},
    horizontal: {library: 100, preview: 0, inspector: 0},
  });
  assert.equal(extreme.recovered, false);
  assert.deepEqual(extreme.prefs.vertical, {upper: 78, timeline: 22});
  assert.equal(extreme.prefs.horizontal.library, 36);
  assert.ok(Math.abs(sum(extreme.prefs.horizontal) - 100) < 1e-6);
  for (const key of ['library', 'preview', 'inspector']) {
    const [min, max] = PANEL_BOUNDS[key];
    assert.ok(extreme.prefs.horizontal[key] >= min && extreme.prefs.horizontal[key] <= max);
  }
});

test('parse rebalances groups whose sizes no longer sum to 100', () => {
  const {prefs, recovered} = parseLayoutPrefs({
    version: 1,
    vertical: {upper: 50, timeline: 30}, // sums to 80
    horizontal: {library: 10, preview: 40, inspector: 20}, // sums to 70
  });
  assert.equal(recovered, false);
  assert.ok(Math.abs(sum(prefs.vertical) - 100) < 1e-6);
  assert.ok(Math.abs(sum(prefs.horizontal) - 100) < 1e-6);
});

test('parse recovers to defaults on version mismatch, garbage, or missing groups', () => {
  for (const input of [
    null,
    undefined,
    'not json',
    42,
    [],
    {version: 2, vertical: {upper: 50, timeline: 50}, horizontal: {library: 24, preview: 48, inspector: 28}},
    {version: 1, vertical: {upper: 50, timeline: 50}}, // horizontal missing
    {version: 1, horizontal: {library: 24, preview: 48, inspector: 28}}, // vertical missing
    {version: 1, vertical: {upper: 50, timeline: 'fifty'}, horizontal: {library: 24, preview: 48, inspector: 28}},
    {version: 1, vertical: {upper: NaN, timeline: 50}, horizontal: {library: 24, preview: 48, inspector: 28}},
    {version: 1, vertical: {upper: Infinity, timeline: 50}, horizontal: {library: 24, preview: 48, inspector: 28}},
  ]) {
    const {prefs, recovered} = parseLayoutPrefs(input);
    assert.equal(recovered, true, `expected recovery for ${JSON.stringify(input)}`);
    assert.deepEqual(prefs, DEFAULT_LAYOUT_PREFS);
  }
});

test('parse coerces a non-boolean libraryCollapsed without flagging recovery', () => {
  const {prefs, recovered} = parseLayoutPrefs({
    version: 1,
    libraryCollapsed: 'yes please',
    vertical: {upper: 62, timeline: 38},
    horizontal: {library: 24, preview: 48, inspector: 28},
  });
  assert.equal(recovered, false);
  assert.equal(prefs.libraryCollapsed, false);
});

test('serialize output round-trips through parse byte-for-byte', () => {
  const prefs = {
    version: 1,
    libraryCollapsed: true,
    vertical: {upper: 55.5, timeline: 44.5},
    horizontal: {library: 20, preview: 50, inspector: 30},
  };
  const reparsed = parseLayoutPrefs(JSON.parse(serializeLayoutPrefs(prefs)));
  assert.equal(reparsed.recovered, false);
  assert.equal(serializeLayoutPrefs(reparsed.prefs), serializeLayoutPrefs(prefs));
});

const fakeStorage = initial => {
  const map = new Map(Object.entries(initial ?? {}));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    map,
  };
};

test('readStored distinguishes first run, healthy storage, and corrupt storage', () => {
  assert.deepEqual(readStoredLayoutPrefs(undefined), {prefs: DEFAULT_LAYOUT_PREFS, source: 'default'});
  assert.deepEqual(readStoredLayoutPrefs(fakeStorage()), {prefs: DEFAULT_LAYOUT_PREFS, source: 'default'});

  const healthy = fakeStorage({
    [LAYOUT_STORAGE_KEY]: serializeLayoutPrefs({
      version: 1,
      libraryCollapsed: false,
      vertical: {upper: 60, timeline: 40},
      horizontal: {library: 24, preview: 48, inspector: 28},
    }),
  });
  const stored = readStoredLayoutPrefs(healthy);
  assert.equal(stored.source, 'stored');
  assert.deepEqual(stored.prefs.vertical, {upper: 60, timeline: 40});

  for (const raw of ['{', 'null', '{"version":9}', '[]']) {
    const result = readStoredLayoutPrefs(fakeStorage({[LAYOUT_STORAGE_KEY]: raw}));
    assert.equal(result.source, 'recovered', `expected recovery for raw ${raw}`);
    assert.deepEqual(result.prefs, DEFAULT_LAYOUT_PREFS);
  }
});

test('writeStored round-trips and survives a hostile storage', () => {
  const storage = fakeStorage();
  const prefs = {
    version: 1,
    libraryCollapsed: true,
    vertical: {upper: 65, timeline: 35},
    horizontal: {library: 24, preview: 48, inspector: 28},
  };
  assert.equal(writeStoredLayoutPrefs(storage, prefs), true);
  const read = readStoredLayoutPrefs(storage);
  assert.equal(read.source, 'stored');
  assert.deepEqual(read.prefs, prefs);

  const hostile = {
    getItem() {
      throw new Error('privacy mode');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  assert.equal(writeStoredLayoutPrefs(hostile, prefs), false);
  assert.deepEqual(readStoredLayoutPrefs(hostile), {prefs: DEFAULT_LAYOUT_PREFS, source: 'default'});
});