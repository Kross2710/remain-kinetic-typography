// UI-only workspace layout preferences (Phase 4, Task 7).
//
// Persisted under `remain-studio:layout:v2` in localStorage — panel percentages
// and the collapsed-Library flag ONLY. Project/session data never lives here, no
// IndexedDB schema is touched, and the mobile stacked layout ignores these prefs.
// Everything is pure and storage-injected so the module is unit-testable without
// a browser: parseLayoutPrefs validates untrusted JSON (version field, finite
// numbers, per-panel bounds, sum-to-100 rebalancing) and always returns usable
// prefs — invalid or outdated payloads fall back to defaults with `recovered`.
export const LAYOUT_STORAGE_KEY = 'remain-studio:layout:v2';
export const LAYOUT_PREFS_VERSION = 1;

// Panel size bounds in percent of the group, per the Phase 4 authorization.
// Every group stays satisfiable (mins sum ≤ 100, maxes sum ≥ 100) so clamping
// can always rebalance to 100.
export const PANEL_BOUNDS = Object.freeze({
  upper: [35, 78],
  timeline: [22, 65],
  library: [17, 36],
  preview: [32, 70],
  inspector: [20, 40],
});

const VERTICAL_KEYS = ['upper', 'timeline'];
const HORIZONTAL_KEYS = ['library', 'preview', 'inspector'];

export const DEFAULT_LAYOUT_PREFS = Object.freeze({
  version: LAYOUT_PREFS_VERSION,
  libraryCollapsed: false,
  vertical: Object.freeze({upper: 62, timeline: 38}),
  horizontal: Object.freeze({library: 24, preview: 48, inspector: 28}),
});

const cloneDefaults = () => ({
  version: LAYOUT_PREFS_VERSION,
  libraryCollapsed: false,
  vertical: {...DEFAULT_LAYOUT_PREFS.vertical},
  horizontal: {...DEFAULT_LAYOUT_PREFS.horizontal},
});

const isPlainObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

// Clamps each value into its bounds and redistributes the residual so the group
// sums to exactly 100. Returns null when the bounds cannot satisfy 100 (they
// always can with the shipped PANEL_BOUNDS, but malformed inputs must not hang).
function balanceGroup(values, keys) {
  const out = {};
  for (const key of keys) out[key] = Math.min(Math.max(values[key], PANEL_BOUNDS[key][0]), PANEL_BOUNDS[key][1]);
  for (let pass = 0; pass < 8; pass++) {
    const sum = keys.reduce((total, key) => total + out[key], 0);
    const diff = 100 - sum;
    if (Math.abs(diff) < 1e-9) return out;
    const adjustable = keys.filter(key => (diff > 0 ? out[key] < PANEL_BOUNDS[key][1] - 1e-9 : out[key] > PANEL_BOUNDS[key][0] + 1e-9));
    if (!adjustable.length) return null;
    const capacity = adjustable.reduce((total, key) => total + (diff > 0 ? PANEL_BOUNDS[key][1] - out[key] : out[key] - PANEL_BOUNDS[key][0]), 0);
    if (capacity < Math.abs(diff) - 1e-9) return null;
    for (const key of adjustable) {
      const room = diff > 0 ? PANEL_BOUNDS[key][1] - out[key] : out[key] - PANEL_BOUNDS[key][0];
      out[key] += diff > 0 ? (diff * room) / capacity : (-diff * room) / capacity;
    }
  }
  return null;
}

// Validates one group: every key must be a finite number; tiny float drift from
// the layout library (e.g. 61.99999999) is scaled away, everything else is
// clamped and rebalanced. Returns null when the group is unusable.
function parseGroup(input, keys) {
  if (!isPlainObject(input)) return null;
  const values = {};
  for (const key of keys) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    values[key] = value;
  }
  const sum = keys.reduce((total, key) => total + values[key], 0);
  if (Math.abs(sum - 100) <= 0.5) {
    const scaled = {};
    for (const key of keys) scaled[key] = (values[key] * 100) / sum;
    const clamped = balanceGroup(scaled, keys);
    return clamped ?? null;
  }
  return balanceGroup(values, keys);
}

// Parses untrusted stored JSON into usable prefs. `recovered` marks payloads that
// were outdated, corrupt, or unsalvageable (defaults were substituted). A
// non-boolean libraryCollapsed coerces to false without counting as recovery.
export function parseLayoutPrefs(input) {
  if (!isPlainObject(input)) return {prefs: cloneDefaults(), recovered: true};
  if (input.version !== LAYOUT_PREFS_VERSION) return {prefs: cloneDefaults(), recovered: true};
  const vertical = parseGroup(input.vertical, VERTICAL_KEYS);
  const horizontal = parseGroup(input.horizontal, HORIZONTAL_KEYS);
  if (!vertical || !horizontal) return {prefs: cloneDefaults(), recovered: true};
  return {
    prefs: {
      version: LAYOUT_PREFS_VERSION,
      libraryCollapsed: input.libraryCollapsed === true,
      vertical,
      horizontal,
    },
    recovered: false,
  };
}

// Serializes prefs for storage. Only the validated shape is written, so a
// serialize → parse round trip is stable.
export function serializeLayoutPrefs(prefs) {
  return JSON.stringify({
    version: LAYOUT_PREFS_VERSION,
    libraryCollapsed: prefs.libraryCollapsed === true,
    vertical: {upper: prefs.vertical.upper, timeline: prefs.vertical.timeline},
    horizontal: {library: prefs.horizontal.library, preview: prefs.horizontal.preview, inspector: prefs.horizontal.inspector},
  });
}

// Reads and validates stored prefs. `source` distinguishes first run ('default'),
// healthy stored data ('stored'), and corrupt/outdated data ('recovered').
export function readStoredLayoutPrefs(storage) {
  if (!storage) return {prefs: cloneDefaults(), source: 'default'};
  let raw;
  try {
    raw = storage.getItem(LAYOUT_STORAGE_KEY);
  } catch {
    return {prefs: cloneDefaults(), source: 'default'};
  }
  if (raw == null) return {prefs: cloneDefaults(), source: 'default'};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {prefs: cloneDefaults(), source: 'recovered'};
  }
  const {prefs, recovered} = parseLayoutPrefs(parsed);
  return {prefs, source: recovered ? 'recovered' : 'stored'};
}

// Persists prefs; storage failures (quota, privacy mode) are non-fatal — the
// workspace just won't remember the next time.
export function writeStoredLayoutPrefs(storage, prefs) {
  if (!storage) return false;
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, serializeLayoutPrefs(prefs));
    return true;
  } catch {
    return false;
  }
}