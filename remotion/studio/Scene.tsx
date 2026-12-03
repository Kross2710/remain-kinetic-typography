import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {AbsoluteFill,Html5Audio,OffthreadVideo,Sequence,interpolate,interpolateColors,useCurrentFrame,useDelayRender,useRemotionEnvironment,useVideoConfig} from 'remotion';
import {activeAt,type Cue,type Project} from './project.mjs';
import {FONT_STACKS,PRESETS,resolveMotion} from './effects.mjs';
import {SongChrome} from './components/SongChrome';
import {WhisperAtmosphere,WhisperLine,WhisperPast} from './components/Whisper';
import {WebMatch} from './components/WebMatch';
import {composeWebText} from './components/SharedTextMotion';
import {SharedLyricFlow,type TimedFlowRow} from './components/SharedLyricFlow';
import {PreviewLyric,type LyricPicking} from './components/PreviewLyric';
import {VideoTrack,useVideoTrack} from './components/VideoTrack';
import {activeSceneCues} from './lyric-attachment.mjs';
import {activeSongCue,lyricBlocks} from './lyric-blocks.mjs';
import {perspectiveMatrix3d,type PerspectiveCorners} from './perspective.mjs';
import {firstWhisperFrame,whisperStack} from './whisper.mjs';

export type SceneProps = {project:Project; audioSrc:string|null; videoSrc:string|null; videoSources?:Record<string,string>} & LyricPicking;
const cover={width:'100%',height:'100%',objectFit:'cover'} as const;
const lyricGrid={position:'absolute',inset:0,display:'grid',placeItems:'center',pointerEvents:'none'} as const;
const lyricShade={pointerEvents:'none',background:'linear-gradient(transparent, #100a1066, transparent)'} as const;
const smooth=(x:number)=>{const p=Math.max(0,Math.min(1,x));return p*p*(3-2*p);};
const lyricPlane={left:.06,top:.37,right:.94,bottom:.63};

// Self-hosted movie fonts (OFL). Declared with exact weight/style via @font-face
// below; never referenced through local(). The font is registered before the
// first frame so the renderer never falls back to a system serif.
const CORMORANT_URL=new URL('./assets/fonts/cormorant-garamond-medium-italic.ttf',import.meta.url).href;
const HK97_SERIF_URL=new URL('./assets/fonts/liberation-serif-italic.ttf',import.meta.url).href;
const FONT_FACE=`@font-face{font-family:'Cormorant Garamond';src:url('${CORMORANT_URL}') format('truetype');font-style:italic;font-weight:500;font-display:block}
@font-face{font-family:'HK97 Serif';src:url('${HK97_SERIF_URL}') format('truetype');font-style:italic;font-weight:400;font-display:block}`;
const BUNDLED_FONT_KEYS=new Set(['cormorant','times']);

export function defaultLyricCorners():PerspectiveCorners {
  const {left,top,right,bottom}=lyricPlane;
  return [{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
}

function LyricLine({cue,project,time,sizeBase,hasVideo,exit,shared,height,cueDuration}:{cue:Cue;project:Project;time:number;sizeBase:number;hasVideo:boolean;exit?:number;shared?:ReturnType<typeof composeWebText>;height:number;cueDuration:number}) {
  const effect=cue.effect ?? project.effect ?? PRESETS.classic;
  const aurora=effect.preset==='aurora';
  const fade=effect.fade===true;
  const offset=time-cue.start;
  const size=sizeBase*(cue.text.length>60 ? .8 : 1)*effect.size;
  // Clamp the entry to the cue duration so very short lines still reach full
  // opacity before the line ends (instead of fading in across a gap).
  const entryDur=fade?Math.min(effect.entry,cueDuration):effect.entry;
  const incoming=fade?smooth(offset/entryDur):(aurora?smooth(offset/effect.entry):1);
  const word=activeAt([cue],time)[1];
  const motion=exit ?? 0;
  const driftPx=shared?.drift!=null?shared.drift*size:0;
  const entry=shared?.entry;
  const replacesEntry=Boolean(entry || shared?.ink);
  const blur=(entry?.blur ?? 0)+(fade?0:motion*4);
  return <div data-motion-drift={shared?.drift!=null?true:undefined} data-shared-entry={entry?true:undefined} data-lyric-preset={exit===undefined?effect.preset:undefined} data-outgoing-lyric={exit!==undefined?true:undefined} aria-label={exit===undefined?cue.text:undefined} aria-hidden={exit!==undefined?true:undefined}
    style={{gridArea:'1 / 1',position:'relative',zIndex:exit!==undefined?0:1,width:fade?'85%':'88%',textAlign:'center',fontSize:size,fontFamily:FONT_STACKS[effect.font],fontStyle:effect.font==='cormorant'||effect.font==='times'?'italic':undefined,lineHeight:1.12,letterSpacing:effect.letterSpacing!==undefined?`${effect.letterSpacing}px`:'-.045em',overflowWrap:'anywhere',alignSelf:fade&&effect.position==='bottom'?'end':undefined,marginBottom:fade&&effect.position==='bottom'?Math.round(height*.08):undefined,textShadow:hasVideo?'0 2px 10px #000b':undefined,opacity:(1-motion)*(entry?.opacity ?? 1)*(fade?incoming:1),filter:blur?`blur(${blur}px)`:undefined,transform:replacesEntry?`translateY(${(entry?.lift ?? 0)-motion*.9*size+driftPx}px) scale(${(entry?.zoom ?? 1)*(1-motion*.09)})`:fade?undefined:aurora||motion?`translateY(${((1-incoming)*.14-motion*.9)*size+driftPx}px) scale(${1-motion*.09})`:driftPx?`translateY(${driftPx}px)`:undefined}}>
    {cue.words.map((w,i)=>{
      const p=interpolate(offset-i*effect.stagger,[0,effect.entry],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
      const easing=aurora?smooth(p):p;
      const emphasized=w.emphasis===true;
      const highlighted=i===word || (emphasized && time>=w.start);
      const next=cue.words[i+1];
      let light=highlighted?1:0;
      if(aurora && time>=w.start){
        const attack=smooth((time-w.start)/.14);
        const release=next && time>=next.start && !emphasized ? 1-smooth((time-next.start)/.16) : 1;
        light=attack*release;
      }
      return <span key={i} style={{display:'inline-block',overflow:shared?.ink?'visible':'hidden',verticalAlign:'bottom',maxWidth:'100%',padding:'0 .115em'}}>
        <span data-word-active={exit===undefined && i===word} data-word-emphasis={emphasized || undefined}
          style={{display:'inline-block',transform:replacesEntry?(shared?.entry?`translateY(${shared.rise(i)}%)`:undefined):(fade?undefined:`translateY(${(1-easing)*(aurora?56:76.5)}%)`),opacity:(shared?.wipe?1:(fade?1:(.56+.44*light)))*(aurora&&!replacesEntry?easing:1),filter:aurora && easing<1&&!replacesEntry?`blur(${(1-easing)*4}px)`:undefined,color:aurora?interpolateColors(light,[0,1],[effect.color,effect.accent]):fade?effect.color:highlighted?effect.accent:effect.color,fontWeight:emphasized && (aurora || (!fade && highlighted))?700:undefined}}>{shared?.glyphs(i) ?? w.text}</span>
      </span>;
    })}
  </div>;
}

export function Scene({project,audioSrc,videoSrc,videoSources,onPickLyric,onLyricPointerDown}:SceneProps) {
  const frame=useCurrentFrame();
  const {fps,width,height}=useVideoConfig();
  const t=frame/fps;
  // Only self-hosted fonts need to be awaited; legacy presets use system fonts.
  const usesBundled=Boolean(
    (project.effect?.font && BUNDLED_FONT_KEYS.has(project.effect.font)) ||
    project.cues.some(c=>c.effect?.font && BUNDLED_FONT_KEYS.has(c.effect.font))
  );
  const {delayRender,continueRender,cancelRender}=useDelayRender();
  const {isRendering}=useRemotionEnvironment();
  const fontHandle=useRef<number|null>(null);
  const [fontFailure,setFontFailure]=useState('');
  const releaseFont=useCallback(()=>{
    if(fontHandle.current!==null){continueRender(fontHandle.current);fontHandle.current=null;}
  },[continueRender]);
  const reportFontFailure=useCallback((error:unknown)=>{
    setFontFailure(error instanceof Error?error.message:String(error));
    if(isRendering)cancelRender(error);
    releaseFont();
  },[isRendering,cancelRender,releaseFont]);
  useLayoutEffect(()=>{
    if(!usesBundled)return;
    const handle=delayRender('Loading fonts');
    fontHandle.current=handle;
    Promise.all([
      document.fonts.load('italic 500 16px "Cormorant Garamond"'),
      document.fonts.load('italic 400 16px "HK97 Serif"'),
    ]).then(()=>{releaseFont();}).catch(error=>{reportFontFailure(error);});
    return ()=>releaseFont();
  },[usesBundled,delayRender,releaseFont,reportFontFailure]);

  const entries=useVideoTrack(project.videoTrack,videoSources);
  const legacyVideo=project.videoTrack===undefined ? videoSrc : null;
  const trackVisible=entries.some(({startFrame,endFrame})=>frame>=startFrame && frame<endFrame);
  const songCues=useMemo(()=>project.cues.some(cue=>cue.attachment) ? project.cues.filter(cue=>!cue.attachment) : project.cues,[project.cues]);
  const explicitSongTiming=useMemo(()=>songCues.some(cue=>cue.timing),[songCues]);
  const flow=project.effect?.preset!=='web-match' && project.effect?.motion?.flow===true;
  const timedFlow=useMemo(():TimedFlowRow[] | undefined=>explicitSongTiming && flow
    ? lyricBlocks(songCues,undefined,project.durationInFrames).map(({index,startFrame,endFrame})=>
      ({index,startFrame,endFrame,offsetFrames:songCues[index].timing?.offsetFrames ?? 0}))
    : undefined,[explicitSongTiming,flow,project.durationInFrames,songCues]);
  const background=project.backgroundEffects?.filter(effect=>frame>=effect.startFrame && frame<effect.endFrame).map(({id,kind})=>
    kind==='lyric-shade' ? <AbsoluteFill key={id} style={lyricShade}/> : <WhisperAtmosphere key={id} frame={frame} time={t}/>);
  if(project.effect?.preset==='web-match')return <WebMatch project={project} audioSrc={audioSrc} videoSrc={legacyVideo}
    trackVisible={trackVisible} hasTrackMedia={entries.length>0} trackLayer={<VideoTrack entries={entries} className="bgvideo"/>} backgroundLayer={background}/>;
  const timedSong=explicitSongTiming ? activeSongCue(project.cues,frame,fps) : null;
  const line=explicitSongTiming ? (timedSong?songCues.indexOf(timedSong.cue):-1) : activeAt(songCues,t)[0];
  const cue=songCues[line];
  const sceneCues=project.videoTrack && songCues!==project.cues
    ? activeSceneCues(project.cues,project.videoTrack,frame,fps).filter(item=>item.cue.attachment) : [];
  const hasLyric=Boolean(cue)||sceneCues.length>0;
  const implicitBackground=project.backgroundEffects===undefined;
  const effect=cue?.effect ?? project.effect ?? PRESETS.classic;
  const projectWhisper=project.effect?.preset==='whisper';
  const whisper=projectWhisper;
  const scale=Math.min(width,height);
  const pinActive=flow&&Boolean(cue?.perspective);
  const stack=!explicitSongTiming&&!flow&&whisper&&cue?whisperStack(songCues,line,frame,fps):[];
  const sizeBase=scale*.105;
  const duration=project.durationInFrames/fps;
  const glow=25+Math.sin(t*.45)*12;
  const hasVideo=Boolean(legacyVideo)||trackVisible;
  function draw(index:number,time:number,exit?:number){
    const target=songCues[index];
    const originalIndex=exit!==undefined || !(onPickLyric || onLyricPointerDown) ? undefined : songCues===project.cues ? index : project.cues.indexOf(target);
    const timing=target.timing;
    const end=timing?(timing.endFrame-timing.offsetFrames)/fps:songCues[index+1]?.start ?? duration;
    return drawCue(target,time,end,exit,originalIndex);
  }
  function drawCue(target:Cue,time:number,end:number,exit?:number,originalIndex?:number){
    const style=target.effect ?? project.effect ?? PRESETS.classic;
    const settings=resolveMotion(project.effect,target.motion);
    const cueDuration=Math.max(end-target.start,0.05);
    const shared=settings.enter||settings.wipe||settings.ink||settings.drift
      ? composeWebText(target,style,time,end,settings):undefined;
    const native=style.preset==='whisper'
      ? <WhisperLine key={target.start} cue={target} effect={style} time={time} scale={scale} hasVideo={hasVideo} past={exit!==undefined} shared={shared}/>
      : <LyricLine key={target.start} cue={target} project={project} time={time} sizeBase={sizeBase} hasVideo={hasVideo} exit={exit} shared={shared} height={height} cueDuration={cueDuration}/>;
    const lyric=originalIndex!==undefined && (onPickLyric || onLyricPointerDown)
      ? <PreviewLyric key={target.start} index={originalIndex} text={target.text} onPickLyric={onPickLyric} onLyricPointerDown={onLyricPointerDown}>{native}</PreviewLyric>
      : native;
    const perspective=target.perspective;
    if(!perspective)return lyric;
    const {left,top,right,bottom}=lyricPlane;
    const transform=perspectiveMatrix3d(perspective.corners.map(p=>({
      x:(p.x-left)/(right-left),y:(p.y-top)/(bottom-top),
    })),width*(right-left),height*(bottom-top));
    if(!transform)return lyric;
    // Keep the native line's layout (including its measured flow row height).
    // Solve in the centered lyric plane, not the surrounding full-frame grid.
    return <div key={target.start} style={{display:'grid',placeItems:'center',gridArea:'1 / 1',width:'100%',position:'relative',
      zIndex:exit===undefined?1:0,transform,transformOrigin:`${width*left}px calc(50% - ${height*(bottom-top)/2}px)`}}>{lyric}</div>;
  }
  const outgoing: {index:number;lastTime:number;motion:number}[]=[];
  if(!explicitSongTiming && !flow && !whisper && cue && (effect.preset==='aurora' || effect.fade===true)){
    // Continue the previous line's last rendered pose, not a new plain text line.
    const whisperHandoff=project.effect?.preset==='whisper' || songCues.slice(Math.max(0,line-2),line).some(past=>past.effect?.preset==='whisper');
    for(let i=line-1;i>=0;i--){
      const nextStart=songCues[i+1].start;
      const age=t-nextStart;
      const past=songCues[i];
      const pastEffect=past.effect ?? project.effect ?? PRESETS.classic;
      const pastDuration=Math.max(nextStart-past.start,0.05);
      // Fade presets clamp the exit to the cue duration; legacy aurora keeps .9s.
      const exitDur=pastEffect.fade===true?Math.min(pastEffect.exit ?? .4, pastDuration):.9;
      if(age>=exitDur)break;
      const wasWhisper=pastEffect.preset==='whisper';
      if(i<line-2 && (whisperHandoff || wasWhisper))continue;
      const lastFrame=wasWhisper?firstWhisperFrame(nextStart,fps)-1:Math.ceil(nextStart*fps)-1;
      if(wasWhisper && lastFrame<firstWhisperFrame(past.start,fps))continue;
      outgoing.unshift({index:i,lastTime:Math.max(past.start,lastFrame/fps),motion:smooth(age/exitDur)});
    }
  }
  return <AbsoluteFill style={{background:`radial-gradient(ellipse at ${glow}% 15%, #493044 0%, transparent 53%), radial-gradient(ellipse at 92% 92%, #3a211f 0%, transparent 61%), #140f12`,fontFamily:FONT_STACKS.serif,color:'#ece3d4',display:'grid',placeItems:'center',overflow:'hidden'}}>
    <style>{FONT_FACE}</style>
    {legacyVideo && <Sequence durationInFrames={project.videoDurationInFrames ?? project.durationInFrames}>
      <OffthreadVideo src={legacyVideo} muted={Boolean(audioSrc)} pauseWhenBuffering style={cover}/>
      {implicitBackground && hasLyric && <AbsoluteFill style={lyricShade}/>}
    </Sequence>}
    <VideoTrack entries={entries} style={cover}/>
    {implicitBackground && trackVisible && hasLyric && <AbsoluteFill style={lyricShade}/>}
    {implicitBackground && whisper && <WhisperAtmosphere frame={frame} time={t}/>}
    {background}
    {project.showSections && <SongChrome sections={project.sections ?? []} time={t} duration={duration} scale={scale}/>}
    {flow && cue ? <SharedLyricFlow cues={songCues} line={line} frame={frame} fps={fps} height={height} timedRows={timedFlow} draw={(index,time,past)=>
      // A pinned line still takes up its original row for history measurements.
      pinActive&&!past ? <div aria-hidden style={{display:'grid',placeItems:'center',visibility:'hidden'}}>{draw(index,time,0)}</div> : draw(index,time,past?0:undefined)}/> :
    <div style={lyricGrid}>
      {outgoing.map(({index,lastTime,motion})=>{
        const past=songCues[index];
        const pastEffect=past.effect ?? project.effect ?? PRESETS.classic;
        return pastEffect.preset==='whisper'
          ? <WhisperPast key={past.start} scale={scale} pose={{rise:motion*.09,scale:1-motion*.09,opacity:1-motion,blur:motion*4}}>{draw(index,lastTime,0)}</WhisperPast>
          : draw(index,lastTime,motion);
      })}
      {stack.map(({index,time,pose})=><WhisperPast key={songCues[index].start} pose={pose} scale={scale}>{draw(index,time,0)}</WhisperPast>)}
      {cue && draw(line,timedSong?.time ?? t)}
    </div>}
    {pinActive && <div style={lyricGrid}>{draw(line,timedSong?.time ?? t)}</div>}
    {sceneCues.map(({cue,index,time,end})=><div key={index} style={lyricGrid}>{drawCue(cue,time,end,undefined,index)}</div>)}
    {audioSrc && <Html5Audio src={audioSrc}/>}
    {fontFailure && <div role="alert" style={{color:'white',padding:16,position:'absolute',inset:0,display:'grid',placeItems:'center'}}>{fontFailure}</div>}
  </AbsoluteFill>;
}
