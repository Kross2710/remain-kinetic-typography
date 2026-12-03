const smooth = (value) => {
  const p = Math.max(0, Math.min(1, value));
  return p * p * (3 - 2 * p);
};

// Kept separate from the legacy word-entry and outgoing-trail animations.
export function cueFade(offset, duration, entry = .4, exit = .4) {
  // Compress both phases together, preserving their ratio and a full-opacity
  // handoff. Independent clamps overlap and cap very short cues at 25%.
  const total = entry + exit;
  const compression = total > duration && total > 0 ? duration / total : 1;
  const entryDuration = entry * compression;
  const exitDuration = exit * compression;
  const incoming = entryDuration > 0 ? smooth(offset / entryDuration) : 1;
  const outgoing = exitDuration > 0 ? smooth((duration - offset) / exitDuration) : 1;
  return {entryDuration, exitDuration, opacity: incoming * outgoing};
}
