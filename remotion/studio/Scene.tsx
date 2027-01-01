import {useLayoutEffect,useMemo,useState,type ReactElement} from 'react';
import {AbsoluteFill,Html5Audio,OffthreadVideo,Sequence,interpolate,interpolateColors,useCurrentFrame,useDelayRender,useRemotionEnvironment,useVideoConfig} from 'remotion';
import {activeAt,type Cue,type Project} from './project.mjs';
import {type CueV2,type ProjectV2} from './project-v2.mjs';
import {FONT_STACKS,PRESETS,opacityOnlyPreset,resolveMotion,type Font} from './effects.mjs';
import {FONT_CAPABILITIES,FONT_IDS,type FontId} from './font-capabilities.mjs';
import {resolveCueStyle,type ResolveCueResult} from './style-resolve.mjs';
import {SongChrome} from './components/SongChrome';
import {WhisperAtmosphere,WhisperLine,WhisperPast} from './components/Whisper';
import {WebMatch} from './components/WebMatch';
import {ComposableLyricLine} from './components/ComposableLyricLine';
import {collectAuroraTrailOutgoing} from './composable-motion.mjs';
import {composeWebText} from './components/SharedTextMotion';
import {SharedLyricFlow,type TimedFlowRow} from './components/SharedLyricFlow';
import {PreviewLyric,type LyricPicking} from './components/PreviewLyric';
import {VideoTrack,useVideoTrack} from './components/VideoTrack';
import {activeSceneCues} from './lyric-attachment.mjs';
import {activeSongCue,lyricBlocks} from './lyric-blocks.mjs';
import {perspectiveMatrix3d,type PerspectiveCorners} from './perspective.mjs';
import {cueFade} from './cue-fade.mjs';
import {firstWhisperFrame,whisperStack} from './whisper.mjs';

export type SceneProject = Project | ProjectV2;
export type SceneProps = {project:SceneProject; audioSrc:string|null; videoSrc:string|null; videoSources?:Record<string,string>} & LyricPicking;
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

type BundledFontEntry={descriptor:string;name:string};
const BUNDLED_FONT_MAP=new Map<FontId,BundledFontEntry>(
  FONT_IDS.flatMap((fontId)=>{
    const cap=FONT_CAPABILITIES[fontId];
    return cap.bundled ? [[fontId,{descriptor:cap.bundled.descriptor,name:cap.bundled.name}]] : [];
  }),
);
const SINGLE_BUNDLED_FONT=new Map<FontId,readonly FontId[]>(
  FONT_IDS.map((fontId)=>[fontId,BUNDLED_FONT_MAP.has(fontId)?[fontId]:[]]),
);
const EMPTY_FONTS:readonly FontId[]=[];

const isBundledFont=(font:Font|FontId):font is FontId => BUNDLED_FONT_MAP.has(font as FontId);

function alignWhisperPastCue(
  pastResolved:ResolveCueResult,
  activeLayout:ResolveCueResult['resolved']['layout'],
  hasPerspective:boolean,
):ResolveCueResult {
  if(hasPerspective)return pastResolved;
  const pastLayout=pastResolved.resolved.layout;
  if(
    pastLayout.position===activeLayout.position &&
    (activeLayout.position!=='bottom' || pastLayout.bottomInsetPct===activeLayout.bottomInsetPct)
  ){
    return pastResolved;
  }
  return {
    ...pastResolved,
    resolved:{
      ...pastResolved.resolved,
      layout:{
        ...pastLayout,
        position:activeLayout.position,
        bottomInsetPct:activeLayout.bottomInsetPct,
      },
    },
  };
}

export function isProjectV2(project:SceneProject):project is ProjectV2 {
  return (project as {version?:unknown}).version===2;
}

export function defaultLyricCorners():PerspectiveCorners {
  const {left,top,right,bottom}=lyricPlane;
  return [{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
}

function LyricLine({cue,project,time,sizeBase,hasVideo,exit,shared,height,fadeOpacity}:{cue:Cue;project:Project;time:number;sizeBase:number;hasVideo:boolean;exit?:number;shared?:ReturnType<typeof composeWebText>;height:number;fadeOpacity:number}) {
  const effect=cue.effect ?? project.effect ?? PRESETS.classic;
  // Cinematic lyrics stay opacity-only even if a caller still passes shared motion.
  const painted=opacityOnlyPreset(effect.preset)?undefined:shared;
  const aurora=effect.preset==='aurora';
  const fade=effect.fade===true;
  const offset=time-cue.start;
  const size=sizeBase*(cue.text.length>60 ? .8 : 1)*effect.size;
  const incoming=aurora?smooth(offset/effect.entry):1;
  const word=activeAt([cue],time)[1];
  const motion=exit ?? 0;
  const driftPx=painted?.drift!=null?painted.drift*size:0;
  const entry=painted?.entry;
  const replacesEntry=Boolean(entry || painted?.ink);
  const blur=(entry?.blur ?? 0)+(fade?0:motion*4);
  return <div data-motion-drift={painted?.drift!=null?true:undefined} data-shared-entry={entry?true:undefined} data-lyric-preset={exit===undefined?effect.preset:undefined} data-outgoing-lyric={exit!==undefined?true:undefined} aria-label={exit===undefined?cue.text:undefined} aria-hidden={exit!==undefined?true:undefined}
    style={{gridArea:'1 / 1',position:'relative',zIndex:exit!==undefined?0:1,width:fade?'85%':'88%',textAlign:'center',fontSize:size,fontFamily:FONT_STACKS[effect.font],fontStyle:effect.font==='cormorant'||effect.font==='times'?'italic':undefined,lineHeight:1.12,letterSpacing:effect.letterSpacing!==undefined?`${effect.letterSpacing}px`:'-.045em',overflowWrap:'anywhere',alignSelf:fade&&effect.position==='bottom'?'end':undefined,marginBottom:fade&&effect.position==='bottom'?Math.round(height*.08):undefined,textShadow:hasVideo?'0 2px 10px #000b':undefined,opacity:(1-motion)*(entry?.opacity ?? 1)*fadeOpacity,filter:blur?`blur(${blur}px)`:undefined,transform:replacesEntry?`translateY(${(entry?.lift ?? 0)-motion*.9*size+driftPx}px) scale(${(entry?.zoom ?? 1)*(1-motion*.09)})`:fade?undefined:aurora||motion?`translateY(${((1-incoming)*.14-motion*.9)*size+driftPx}px) scale(${1-motion*.09})`:driftPx?`translateY(${driftPx}px)`:undefined}}>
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
      return <span key={i} style={{display:'inline-block',overflow:painted?.ink?'visible':'hidden',verticalAlign:'bottom',maxWidth:'100%',padding:'0 .115em'}}>
        <span data-word-active={exit===undefined && i===word} data-word-emphasis={emphasized || undefined}
          style={{display:'inline-block',transform:replacesEntry?(painted?.entry?`translateY(${painted.rise(i)}%)`:undefined):(fade?undefined:`translateY(${(1-easing)*(aurora?56:76.5)}%)`),opacity:(painted?.wipe?1:(fade?1:(.56+.44*light)))*(aurora&&!replacesEntry?easing:1),filter:aurora && easing<1&&!replacesEntry?`blur(${(1-easing)*4}px)`:undefined,color:aurora?interpolateColors(light,[0,1],[effect.color,effect.accent]):fade?effect.color:highlighted?effect.accent:effect.color,fontWeight:emphasized && (aurora || (!fade && highlighted))?700:undefined}}>{painted?.glyphs(i) ?? w.text}</span>
      </span>;
    })}
  </div>;
}

function useBundledFonts(fonts:readonly FontId[],isRendering:boolean) {
  const {delayRender,continueRender,cancelRender}=useDelayRender();
  const [fontFailure,setFontFailure]=useState('');
  useLayoutEffect(()=>{
    setFontFailure('');
    if(!fonts.length)return;
    const handle=delayRender('Loading fonts');
    let disposed=false;
    let released=false;
    // A completion can only release its own generation, once. Cleanup may
    // already have released it while a later generation is still loading.
    const releaseFont=()=>{
      if(released)return;
      released=true;
      continueRender(handle);
    };
    // Await only the fonts this project uses, one at a time, so a failure
    // report names the exact bundled font that is missing or corrupt.
    (async()=>{
      for(const key of fonts){
        const entry=BUNDLED_FONT_MAP.get(key);
        if(!entry)continue;
        const {descriptor,name}=entry;
        try{
          await document.fonts.load(descriptor);
          if(disposed)return;
        }catch(error){
          if(disposed)return;
          const message=`Could not load bundled font "${name}": ${error instanceof Error ? error.message : String(error)}`;
          const failure=new Error(message);
          setFontFailure(failure.message);
          if(isRendering)cancelRender(failure);
          releaseFont();
          return;
        }
      }
      releaseFont();
    })();
    return ()=>{disposed=true;releaseFont();};
  },[fonts,delayRender,continueRender,cancelRender,isRendering]);
  return fontFailure;
}

function RequireLyricFont({font,children}:{font:FontId;children:ReactElement}) {
  useBundledFonts(SINGLE_BUNDLED_FONT.get(font) ?? EMPTY_FONTS,true);
  return children;
}

function SceneV1({project,audioSrc,videoSrc,videoSources,onPickLyric,onLyricPointerDown}:Omit<SceneProps,'project'> & {project:Project}) {
  const frame=useCurrentFrame();
  const {fps,width,height}=useVideoConfig();
  const t=frame/fps;
  const {isRendering}=useRemotionEnvironment();
  // A preview can seek anywhere. During export, the same draw calls that select
  // visible lyrics and history also select their fonts, frame by frame.
  const previewFonts=useMemo(()=>{
    if(isRendering||project.effect?.preset==='web-match')return [];
    return [...new Set(project.cues.map(cue=>(cue.effect ?? project.effect ?? PRESETS.classic).font).filter(isBundledFont))];
  },[isRendering,project.effect,project.cues]);
  const fontFailure=useBundledFonts(previewFonts,isRendering);
  const {renderRange}=project;
  const requireRenderFonts=isRendering&&(!renderRange||frame>=renderRange.startFrame&&frame<renderRange.endFrame);

  const entries=useVideoTrack(project.videoTrack,videoSources);
  const legacyVideo=project.videoTrack===undefined ? videoSrc : null;
  const trackVisible=entries.some(({startFrame,endFrame})=>frame>=startFrame && frame<endFrame);
  const songCues=useMemo(()=>project.cues.some(cue=>cue.attachment) ? project.cues.filter(cue=>!cue.attachment) : project.cues,[project.cues]);
  const explicitSongTiming=useMemo(()=>songCues.some(cue=>cue.timing),[songCues]);
  const flow=resolveMotion(project.effect).flow;
  const cinematicLines=useMemo(()=>new Set(songCues.flatMap((cue,index)=>
    opacityOnlyPreset((cue.effect ?? project.effect)?.preset)?[index]:[])),[songCues,project.effect]);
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
  const cinematicLine=cinematicLines.has(line);
  const pinActive=flow&&(cinematicLine||Boolean(cue?.perspective));
  const stack=!explicitSongTiming&&!flow&&whisper&&cue?whisperStack(songCues,line,frame,fps):[];
  const sizeBase=scale*.105;
  const duration=project.durationInFrames/fps;
  const glow=25+Math.sin(t*.45)*12;
  const hasVideo=Boolean(legacyVideo)||trackVisible;
  function draw(index:number,time:number,exit?:number,visible=true){
    const target=songCues[index];
    const originalIndex=exit!==undefined || !(onPickLyric || onLyricPointerDown) ? undefined : songCues===project.cues ? index : project.cues.indexOf(target);
    const timing=target.timing;
    const end=timing?(timing.endFrame-timing.offsetFrames)/fps:songCues[index+1]?.start ?? duration;
    return drawCue(target,time,end,exit,originalIndex,visible);
  }
  function drawCue(target:Cue,time:number,end:number,exit?:number,originalIndex?:number,visible=true){
    const style=target.effect ?? project.effect ?? PRESETS.classic;
    const settings=resolveMotion(project.effect,target.motion,style);
    // Independent block trims affect the fade window, not karaoke timestamps.
    const fadeStart=target.timing?(target.timing.startFrame-target.timing.offsetFrames)/fps:target.start;
    const fadeOpacity=style.fade===true
      ? cueFade(time-fadeStart,Math.max(end-fadeStart,1/fps),style.entry,style.exit ?? .4).opacity : 1;
    const shared=settings.enter||settings.wipe||settings.ink||settings.drift
      ? composeWebText(target,style,time,end,settings):undefined;
    const text=style.preset==='whisper'
      ? <WhisperLine key={target.start} cue={target} effect={style} time={time} scale={scale} hasVideo={hasVideo} past={exit!==undefined} shared={shared}/>
      : <LyricLine key={target.start} cue={target} project={project} time={time} sizeBase={sizeBase} hasVideo={hasVideo} exit={exit} shared={shared} height={height} fadeOpacity={fadeOpacity}/>;
    const native=requireRenderFonts&&visible&&(style.preset==='whisper'||fadeOpacity>0)&&isBundledFont(style.font)
      ? <RequireLyricFont key={target.start} font={style.font}>{text}</RequireLyricFont> : text;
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
      // Fade presets now fade out within their own window (handled by the
      // current cue), so they must not be rendered as outgoing lines again —
      // that would re-fade a line that is already fully gone.
      if(pastEffect.fade===true||cinematicLines.has(i))continue;
      // Legacy aurora keeps a .9s exit after the cue ends.
      const exitDur=.9;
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
    {flow && cue ? <SharedLyricFlow cues={songCues} line={line} frame={frame} fps={fps} height={height} timedRows={timedFlow} cinematicLines={cinematicLines}
      draw={(index,time,past,visible)=>{
        // The current cinematic cue marks the transition for legacy history.
        // Its text lives only in the full-canvas grid, outside the scrolling column.
        if(cinematicLine&&!past)return null;
        // A perspective-pinned legacy line keeps its measured flow row.
        return pinActive&&!past ? <div aria-hidden style={{display:'grid',placeItems:'center',visibility:'hidden'}}>{draw(index,time,0,false)}</div> : draw(index,time,past?0:undefined,visible);
      }}/> :
    <div style={lyricGrid}>
      {outgoing.map(({index,lastTime,motion})=>{
        const past=songCues[index];
        const pastEffect=past.effect ?? project.effect ?? PRESETS.classic;
        return pastEffect.preset==='whisper'
          ? <WhisperPast key={past.start} scale={scale} pose={{rise:motion*.09,scale:1-motion*.09,opacity:1-motion,blur:motion*4}}>{draw(index,lastTime,0)}</WhisperPast>
          : draw(index,lastTime,motion);
      })}
      {stack.filter(({index})=>!cinematicLines.has(index)).map(({index,time,pose})=><WhisperPast key={songCues[index].start} pose={pose} scale={scale}>{draw(index,time,0,pose.opacity>0)}</WhisperPast>)}
      {cue && draw(line,timedSong?.time ?? t)}
    </div>}
    {pinActive && <div style={lyricGrid}>{draw(line,timedSong?.time ?? t)}</div>}
    {sceneCues.map(({cue,index,time,end})=><div key={index} style={lyricGrid}>{drawCue(cue,time,end,undefined,index)}</div>)}
    {audioSrc && <Html5Audio src={audioSrc}/>}
    {fontFailure && <div role="alert" style={{color:'white',padding:16,position:'absolute',inset:0,display:'grid',placeItems:'center'}}>{fontFailure}</div>}
  </AbsoluteFill>;
}

function SceneV2({project,audioSrc,videoSrc,videoSources,onPickLyric,onLyricPointerDown}:Omit<SceneProps,'project'> & {project:ProjectV2}) {
  const frame=useCurrentFrame();
  const {fps,width,height}=useVideoConfig();
  const t=frame/fps;
  const {isRendering}=useRemotionEnvironment();

  const entries=useVideoTrack(project.videoTrack,videoSources);
  const legacyVideo=project.videoTrack===undefined ? videoSrc : null;
  const trackVisible=entries.some(({startFrame,endFrame})=>frame>=startFrame && frame<endFrame);
  const songCues=useMemo(
    ()=>project.cues.some((cue)=>cue.attachment) ? project.cues.filter((cue)=>!cue.attachment) : project.cues,
    [project.cues],
  );
  const explicitSongTiming=useMemo(()=>songCues.some((cue)=>cue.timing),[songCues]);

  // Preload only bundled fonts actually resolved via FONT_CAPABILITIES in preview mode.
  const previewFonts=useMemo(()=>{
    if(isRendering || project.style.strategy==='web-match')return [];
    const fonts=new Set<FontId>();
    for(const cue of project.cues){
      const res=resolveCueStyle(project.style,cue,{explicitSongTiming});
      if(res.effective.font.bundled){
        fonts.add(res.effective.font.font);
      }
    }
    return [...fonts];
  },[isRendering,project.style,project.cues,explicitSongTiming]);
  const fontFailure=useBundledFonts(previewFonts,isRendering);
  const {renderRange}=project;
  const requireRenderFonts=isRendering && (!renderRange || (frame>=renderRange.startFrame && frame<renderRange.endFrame));

  const resolvedSongCues=useMemo(
    ()=>project.style.strategy==='web-match'
      ? []
      : songCues.map((cue)=>resolveCueStyle(project.style,cue,{explicitSongTiming})),
    [songCues,project.style,explicitSongTiming],
  );

  const flow=project.style.strategy!=='web-match' && project.style.stage.id==='lyric-flow';
  // Pinned cues and bottom-aligned cues never enter the Lyric Flow scroll history.
  const flowExcludedLines=useMemo(
    ()=>flow
      ? new Set(
          resolvedSongCues.flatMap((res,index)=>
            !res.effective.participatesInStageHistory ? [index] : [],
          ),
        )
      : new Set<number>(),
    [flow,resolvedSongCues],
  );
  const timedFlow=useMemo(
    ():TimedFlowRow[] | undefined =>
      explicitSongTiming && flow
        ? lyricBlocks(songCues,undefined,project.durationInFrames).map(({index,startFrame,endFrame})=>({
            index,
            startFrame,
            endFrame,
            offsetFrames:songCues[index].timing?.offsetFrames ?? 0,
          }))
        : undefined,
    [explicitSongTiming,flow,project.durationInFrames,songCues],
  );

  const background=project.backgroundEffects
    ?.filter((effect)=>frame>=effect.startFrame && frame<effect.endFrame)
    .map(({id,kind})=>
      kind==='lyric-shade'
        ? <AbsoluteFill key={id} style={lyricShade}/>
        : <WhisperAtmosphere key={id} frame={frame} time={t}/>,
    );

  if(project.style.strategy==='web-match'){
    return <WebMatch
      project={project}
      audioSrc={audioSrc}
      videoSrc={legacyVideo}
      trackVisible={trackVisible}
      hasTrackMedia={entries.length>0}
      trackLayer={<VideoTrack entries={entries} className="bgvideo"/>}
      backgroundLayer={background}
    />;
  }

  const timedSong=explicitSongTiming ? activeSongCue(project.cues,frame,fps) : null;
  const line=explicitSongTiming
    ? (timedSong ? songCues.indexOf(timedSong.cue) : -1)
    : activeAt(songCues,t)[0];
  const cue=line>=0 ? songCues[line] : undefined;
  const activeResolved=line>=0 ? resolvedSongCues[line] : undefined;

  const sceneCues=project.videoTrack && songCues!==project.cues
    ? activeSceneCues(project.cues,project.videoTrack,frame,fps).filter((item)=>item.cue.attachment)
    : [];
  const hasLyric=Boolean(cue) || sceneCues.length>0;
  const implicitBackground=project.backgroundEffects===undefined;
  const implicitShadeEnabled=implicitBackground && project.style.backgroundDefaults.implicitShade;
  const implicitWhisperEnabled=implicitBackground && project.style.backgroundDefaults.implicitWhisperAtmosphere;

  const scale=Math.min(width,height);
  const pinActive=Boolean(flow && cue && activeResolved?.effective.pinnedOutsideFlow);
  const activeExcludedFromFlow=flowExcludedLines.has(line);
  const whisperStageActive=
    !explicitSongTiming && !flow && Boolean(cue) && activeResolved?.effective.stage==='whisper-stack';
  const stack=whisperStageActive ? whisperStack(songCues,line,frame,fps) : [];
  const duration=project.durationInFrames/fps;
  const glow=25+Math.sin(t*.45)*12;
  const hasVideo=Boolean(legacyVideo) || trackVisible;

  function drawV2(
    index:number,
    time:number,
    exitMotion?:number,
    visible=true,
    resolvedOverride?:ResolveCueResult,
  ){
    const target=songCues[index];
    const resolvedCue=resolvedOverride ?? resolvedSongCues[index];
    const originalIndex=
      exitMotion!==undefined || !(onPickLyric || onLyricPointerDown)
        ? undefined
        : songCues===project.cues
          ? index
          : project.cues.indexOf(target);
    const timing=target.timing;
    const end=timing ? (timing.endFrame-timing.offsetFrames)/fps : (songCues[index+1]?.start ?? duration);
    return drawCueV2(target,resolvedCue,time,end,exitMotion,originalIndex,visible);
  }

  function drawCueV2(
    target:CueV2,
    resolvedCue:ResolveCueResult,
    time:number,
    end:number,
    exitMotion?:number,
    originalIndex?:number,
    visible=true,
  ){
    const fadeStart=target.timing
      ? (target.timing.startFrame-target.timing.offsetFrames)/fps
      : target.start;
    const fadeInDur=resolvedCue.effective.entrance.id==='fade-in' ? resolvedCue.effective.entrance.duration : 0;
    const fadeOutDur=resolvedCue.effective.exit.id==='fade-out' ? resolvedCue.effective.exit.duration : 0;
    const fadeOpacity=
      fadeInDur>0 || fadeOutDur>0
        ? cueFade(time-fadeStart,Math.max(end-fadeStart,1/fps),fadeInDur,fadeOutDur).opacity
        : 1;
    const lineOpacity=resolvedCue.resolved.appearance.opacity * (1 - (exitMotion ?? 0)) * fadeOpacity;

    const text=(
      <ComposableLyricLine
        key={target.start}
        cue={target}
        resolvedCue={resolvedCue}
        time={time}
        end={end}
        fadeStart={fadeStart}
        fps={fps}
        scale={scale}
        height={height}
        hasVideo={hasVideo}
        exitMotion={exitMotion}
      />
    );
    const bundledFont=resolvedCue.effective.font.bundled ? resolvedCue.effective.font.font : undefined;
    const native=
      requireRenderFonts && visible && lineOpacity>0 && bundledFont
        ? <RequireLyricFont key={target.start} font={bundledFont}>{text}</RequireLyricFont>
        : text;
    const lyric=
      originalIndex!==undefined && (onPickLyric || onLyricPointerDown)
        ? <PreviewLyric key={target.start} index={originalIndex} text={target.text} onPickLyric={onPickLyric} onLyricPointerDown={onLyricPointerDown}>{native}</PreviewLyric>
        : native;

    const perspective=target.perspective;
    if(!perspective)return lyric;
    const {left,top,right,bottom}=lyricPlane;
    const transform=perspectiveMatrix3d(
      perspective.corners.map((p)=>({
        x:(p.x-left)/(right-left),
        y:(p.y-top)/(bottom-top),
      })),
      width*(right-left),
      height*(bottom-top),
    );
    if(!transform)return lyric;
    return (
      <div
        key={target.start}
        style={{
          display:'grid',
          placeItems:'center',
          gridArea:'1 / 1',
          width:'100%',
          position:'relative',
          zIndex:exitMotion===undefined ? 1 : 0,
          transform,
          transformOrigin:`${width*left}px calc(50% - ${height*(bottom-top)/2}px)`,
        }}
      >
        {lyric}
      </div>
    );
  }

  const outgoing=
    !explicitSongTiming && !flow && !whisperStageActive && cue
      ? collectAuroraTrailOutgoing({songCues,resolvedSongCues,line,time:t,fps})
      : [];

  return (
    <AbsoluteFill
      style={{
        background:`radial-gradient(ellipse at ${glow}% 15%, #493044 0%, transparent 53%), radial-gradient(ellipse at 92% 92%, #3a211f 0%, transparent 61%), #140f12`,
        fontFamily:FONT_STACKS.serif,
        color:'#ece3d4',
        display:'grid',
        placeItems:'center',
        overflow:'hidden',
      }}
    >
      <style>{FONT_FACE}</style>
      {legacyVideo && (
        <Sequence durationInFrames={project.videoDurationInFrames ?? project.durationInFrames}>
          <OffthreadVideo src={legacyVideo} muted={Boolean(audioSrc)} pauseWhenBuffering style={cover}/>
          {implicitShadeEnabled && hasLyric && <AbsoluteFill style={lyricShade}/>}
        </Sequence>
      )}
      <VideoTrack entries={entries} style={cover}/>
      {implicitShadeEnabled && trackVisible && hasLyric && <AbsoluteFill style={lyricShade}/>}
      {implicitWhisperEnabled && <WhisperAtmosphere frame={frame} time={t}/>}
      {background}
      {project.showSections && <SongChrome sections={project.sections ?? []} time={t} duration={duration} scale={scale}/>}
      {flow && cue ? (
        <SharedLyricFlow
          cues={songCues}
          line={line}
          frame={frame}
          fps={fps}
          height={height}
          timedRows={timedFlow}
          cinematicLines={flowExcludedLines}
          draw={(index,time,past,visible)=>{
            if(activeExcludedFromFlow && !past)return null;
            return pinActive && !past
              ? <div aria-hidden style={{display:'grid',placeItems:'center',visibility:'hidden'}}>{drawV2(index,time,0,false)}</div>
              : drawV2(index,time,past?0:undefined,visible);
          }}
        />
      ) : (
        <div style={lyricGrid}>
          {outgoing.map(({index,lastTime,motion})=>drawV2(index,lastTime,motion))}
          {stack
            .filter(({index})=>resolvedSongCues[index]?.effective.participatesInStageHistory)
            .map(({index,time,pose})=>{
              const pastResolved=activeResolved
                ? alignWhisperPastCue(
                    resolvedSongCues[index],
                    activeResolved.resolved.layout,
                    Boolean(songCues[index].perspective),
                  )
                : resolvedSongCues[index];
              return (
                <WhisperPast key={songCues[index].start} pose={pose} scale={scale}>
                  {drawV2(index,time,0,pose.opacity>0,pastResolved)}
                </WhisperPast>
              );
            })}
          {cue && drawV2(line,timedSong?.time ?? t)}
        </div>
      )}
      {pinActive && <div style={lyricGrid}>{drawV2(line,timedSong?.time ?? t)}</div>}
      {sceneCues.map(({cue:attachedCue,index,time,end})=>(
        <div key={index} style={lyricGrid}>
          {drawCueV2(
            attachedCue as CueV2,
            resolveCueStyle(project.style,attachedCue,{explicitSongTiming,cueHasAttachment:true}),
            time,
            end,
            undefined,
            index,
          )}
        </div>
      ))}
      {audioSrc && <Html5Audio src={audioSrc}/>}
      {fontFailure && <div role="alert" style={{color:'white',padding:16,position:'absolute',inset:0,display:'grid',placeItems:'center'}}>{fontFailure}</div>}
    </AbsoluteFill>
  );
}

export function Scene(props:SceneProps) {
  return isProjectV2(props.project)
    ? <SceneV2 {...props} project={props.project}/>
    : <SceneV1 {...props} project={props.project}/>;
}
