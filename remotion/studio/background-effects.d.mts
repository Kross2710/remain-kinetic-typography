export const BACKGROUND_EFFECT_KINDS:readonly ['lyric-shade', 'whisper-atmosphere'];
export type BackgroundEffectKind = typeof BACKGROUND_EFFECT_KINDS[number];
export const BACKGROUND_EFFECT_LABELS:Readonly<Record<BackgroundEffectKind,string>>;
/** An effect's window in project frames, with an exclusive end. */
export type BackgroundEffect = {id:string; kind:BackgroundEffectKind; startFrame:number; endFrame:number};
export function validateBackgroundEffects(input:unknown, maxFrame?:number):BackgroundEffect[];