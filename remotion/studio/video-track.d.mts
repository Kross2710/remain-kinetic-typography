export type VideoClipEffects = {
  brightness?:number;
  contrast?:number;
  saturation?:number;
  hue?:number;
  temperature?:number;
  grayscale?:number;
  blur?:number;
  glow?:number;
  vignette?:number;
};

export type VideoClip = {id:string; mediaId:string; name:string; sourceFrames:number; inFrame:number; outFrame:number; muted:boolean; playbackRate?:number; effects?:VideoClipEffects};
export type VideoClipSpan = VideoClip & {startFrame:number; endFrame:number};

export function clipSpans(clips:readonly VideoClip[]):VideoClipSpan[];
export function videoTrackFrames(clips:readonly VideoClip[]):number;
export function trimClip(clips:VideoClip[], id:string, inFrame:number, outFrame:number):VideoClip[];
export function splitClip(clips:VideoClip[], id:string, timelineFrame:number, newId:string):VideoClip[];
export function moveClip(clips:VideoClip[], id:string, toIndex:number):VideoClip[];
export function removeClip(clips:VideoClip[], id:string):VideoClip[];
export function muteClip(clips:VideoClip[], id:string, muted:boolean):VideoClip[];
export function setClipSpeed(clips:VideoClip[], id:string, playbackRate:number):VideoClip[];
export function setClipEffects(clips:VideoClip[], id:string, effects:VideoClipEffects):VideoClip[];
export function validateVideoTrack(input:unknown):VideoClip[];
export function videoFilter(effects:VideoClipEffects|undefined):string|undefined;
