import type {Cue} from './project.mjs';
import type {VideoClip} from './video-track.mjs';

export type LyricBlock = {index:number;startFrame:number;endFrame:number;clipId?:string;canTrimStart:boolean;canTrimEnd:boolean};
export type LyricBlockAction = 'move' | 'start' | 'end';
export type ActiveSongCue = {cue:Cue;index:number;time:number;end:number};
export function lyricBlocks(cues:readonly Cue[], clips:readonly VideoClip[] | undefined, length:number, legacy?:boolean):LyricBlock[];
export function editLyricBlock(cues:Cue[], clips:readonly VideoClip[] | undefined, length:number, block:LyricBlock, action:LyricBlockAction, deltaFrames:number):Cue[];
/** `time` and `end` are seconds on the original cue/word animation clock. */
export function activeSongCue(cues:readonly Cue[], frame:number, fps:number):ActiveSongCue | null;
export function attachmentFrameDelta(span:{inFrame:number;startFrame:number}, segment:{offsetFrames:number}):number;
