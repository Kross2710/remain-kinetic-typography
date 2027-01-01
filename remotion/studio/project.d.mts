import type {Effect,LineMotionSettings,SongSection} from './effects.mjs';
import type {PerspectiveCorners} from './perspective.mjs';
import type {VideoClip} from './video-track.mjs';
import type {BackgroundEffect} from './background-effects.mjs';
export type {VideoClip} from './video-track.mjs';
export type {BackgroundEffect, BackgroundEffectKind} from './background-effects.mjs';
export type Word = {text:string; start:number; confirmed?:boolean; emphasis?:boolean};
export type CuePerspective = {corners:PerspectiveCorners; aspect:'wide'|'tall'};
export type CueAttachment = {end:number; segments:{clipId:string; offsetFrames:number}[]};
/** Exclusive window in song frames, or in the attachment reference clock. Subtract the offset to obtain the karaoke frame. */
export type CueTiming = {startFrame:number; endFrame:number; offsetFrames:number};
export type Cue = {text:string; start:number; words:Word[]; effect?:Effect; hook?:boolean; motion?:LineMotionSettings; perspective?:CuePerspective; attachment?:CueAttachment; timing?:CueTiming};
export type RenderRange = {startFrame:number; endFrame:number};
/** Omit backgroundEffects for implicit legacy behavior; [] explicitly disables the track. */
export type Project = {width:number; height:number; durationInFrames:number; cues:Cue[]; videoTrack?:VideoClip[]; videoDurationInFrames?:number; backgroundEffects?:BackgroundEffect[]; renderRange?:RenderRange; effect?:Effect; sections?:SongSection[]; showSections?:boolean};
export const FPS:number;
export const MAX_SECONDS:number;
export const DEMO_SECONDS:number;
export const MAX_AUDIO_BYTES:number;
export const MAX_VIDEO_BYTES:number;
export function timelineLength(audioSeconds:number|null,videoSeconds:number|null):number;
export function legacyTimelineLength(options:{audioSeconds?:number|null; videoSeconds?:number|null; missingMedia?:boolean; storedLength?:number|null}):number;
export function rangeFromSeconds(start:string,end:string,length:number):RenderRange;
export function importLyrics(source:string,duration:number,limit?:number):Cue[];
export function clipCues(cues:Cue[],duration:number):Cue[];
export function setWordStart(cues:Cue[],line:number,word:number,start:number,duration:number):Cue[];
export function setCueStart(cues:Cue[],line:number,start:number,duration:number):Cue[];
export function activeAt(cues:Cue[],time:number):[number,number];
export function validateProject(input:unknown):Project;
