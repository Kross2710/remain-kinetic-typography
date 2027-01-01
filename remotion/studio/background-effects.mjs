export const BACKGROUND_EFFECT_KINDS = Object.freeze(['lyric-shade', 'whisper-atmosphere']);
export const BACKGROUND_EFFECT_LABELS = Object.freeze({
  'lyric-shade': 'Tối nền',
  'whisper-atmosphere': 'Không khí Whisper',
});

const MAX_BACKGROUND_EFFECTS = 1000;
const MAX_ID_LENGTH = 128;
// Standalone editor validation uses the same 2 h at 30 fps ceiling as project validation.
const DEFAULT_MAX_FRAME = 216_000;

// Validate against the project frame ceiling, not the current visible duration.
export function validateBackgroundEffects(input, maxFrame = DEFAULT_MAX_FRAME) {
  if (!Array.isArray(input) || input.length > MAX_BACKGROUND_EFFECTS) {
    throw Error(`Hiệu ứng nền không hợp lệ (tối đa ${MAX_BACKGROUND_EFFECTS} khối).`);
  }
  const ids = new Set();
  const effects = [];
  for (const effect of input) {
    if (!effect || typeof effect !== 'object' || Array.isArray(effect)) throw Error('Hiệu ứng nền không hợp lệ.');
    const {id, kind, startFrame, endFrame} = effect;
    if (typeof id !== 'string' || id.length > MAX_ID_LENGTH || !id.trim() || ids.has(id) || !BACKGROUND_EFFECT_KINDS.includes(kind)) {
      throw Error('Hiệu ứng nền có loại hoặc ID không hợp lệ.');
    }
    if (!Number.isSafeInteger(startFrame) || !Number.isSafeInteger(endFrame) ||
        startFrame < 0 || startFrame >= endFrame || endFrame > maxFrame) {
      throw Error('Mốc khung hình của hiệu ứng nền không hợp lệ.');
    }
    ids.add(id);
    effects.push({id, kind, startFrame, endFrame});
  }
  return effects;
}