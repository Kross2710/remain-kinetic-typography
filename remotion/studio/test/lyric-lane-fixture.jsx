import React, {useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {TimelineTracks} from '../components/TimelineTracks';
import '../studio.css';

const params=new URLSearchParams(location.search);
const line=(text,start,extra={})=>({text,start,words:[{text,start}],...extra});
const initial=params.has('mixed')?[
  line('Scene',1/3,{attachment:{end:4,segments:[{clipId:'a',offsetFrames:0},{clipId:'b',offsetFrames:0}]}}),
  line('Tiny',.5,{timing:{startFrame:15,endFrame:16,offsetFrames:0}}),line('Next',16/30),
]:[line('Song',1,{timing:{startFrame:30,endFrame:90,offsetFrames:0}}),line('Next',5)];
const clips=['a','b'].map((id,i)=>({id,mediaId:id,name:`${id}.mp4`,sourceFrames:300,inFrame:i*60,outFrame:i===0?60:300,muted:false}));
const noop=()=>{};
const videoEdits={clips,missing:new Set(),onMove:noop,onTrim:noop,onSplit:noop,onDelete:noop,onMute:noop,onRelink:noop};
window.picks=[];
window.commits=[];
function Fixture(){
  const viewport=useRef(null);
  const [scrollX,setScrollX]=useState(0);
  const [frame,setFrame]=useState(0);
  const [cues,setCues]=useState(initial);
  return <section className="timeline" style={{maxWidth:440}}>
    <TimelineTracks viewport={viewport} viewportWidth={332} view={{pxPerSec:120,scrollX}}
      length={300} frame={frame} cues={cues} allCues={cues} liveLine={-1} selectedLine={null} snapEnabled={false}
      lyricBlockEditing={!params.has('web')} video={null} audio={null} videoEdits={params.has('mixed')?videoEdits:undefined}
      onScroll={setScrollX} onSeek={f=>setFrame(Math.round(f))}
      onPickCue={(...args)=>window.picks.push(args)} onCommit={next=>{window.commits.push(next);setCues(next);}}/>
  </section>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
