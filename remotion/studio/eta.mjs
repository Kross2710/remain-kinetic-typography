// Formats a native-render ETA (in milliseconds) for display.
//
// A missing, non-finite, or non-positive estimate is not a real estimate, so it is
// reported as unknown. Sub-second estimates keep their millisecond units so they are
// never shown as "~0 giây". Larger estimates show seconds and minutes.
export const ETA_UNKNOWN = 'Chưa biết';

export function formatEta(etaMs) {
  if (!Number.isFinite(etaMs) || etaMs <= 0) return ETA_UNKNOWN;
  if (etaMs < 1000) return `còn ~${Math.round(etaMs)}ms`;
  const seconds = Math.round(etaMs / 1000);
  if (seconds < 60) return `còn ~${seconds} giây`;
  return `còn ~${Math.floor(seconds / 60)} phút ${seconds % 60} giây`;
}
