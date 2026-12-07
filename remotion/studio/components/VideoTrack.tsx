import {useMemo,type CSSProperties} from 'react';
import {OffthreadVideo,Sequence} from 'remotion';
import {clipSpans,type VideoClip,videoFilter} from '../video-track.mjs';

type TrackEntry = ReturnType<typeof clipSpans>[number] & {src:string};

export function useVideoTrack(clips:VideoClip[]|undefined,sources:Record<string,string>|undefined) {
  return useMemo(()=>clips && sources ? clipSpans(clips).flatMap(clip=>{
    const src=Object.prototype.hasOwnProperty.call(sources,clip.mediaId) ? sources[clip.mediaId] : undefined;
    return src ? [{...clip,src}] : [];
  }) : [],[clips,sources]);
}

export function VideoTrack({entries,className,style}:{entries:TrackEntry[];className?:string;style?:CSSProperties}) {
  return <>{entries.map(({id,src,inFrame,outFrame,startFrame,endFrame,muted,name,playbackRate,effects})=>{
    const rate=playbackRate ?? 1;
    const filter=videoFilter(effects);
    const vignette=effects?.vignette ?? 0;
    return <Sequence key={id} name={name} from={startFrame} durationInFrames={endFrame-startFrame} premountFor={8}>
      <OffthreadVideo src={src} trimBefore={inFrame} trimAfter={outFrame} muted={muted}
        playbackRate={rate} preservePitch={true} pauseWhenBuffering className={className}
        style={{...style,filter:filter ? filter : undefined}}/>
      {vignette > 0 && (
        <div style={{position:'absolute',inset:0,pointerEvents:'none',opacity:vignette/100,
          background:'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.65) 100%)'}}/>
      )}
    </Sequence>
  })}</>;
}
