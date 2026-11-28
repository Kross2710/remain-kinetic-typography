import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {TimelineTracks} from '../components/TimelineTracks';
import '../studio.css';

window.effectEdits=[];
const noop=()=>{};
const cues=[{text:'Song',start:1,words:[{text:'Song',start:1}]}];
function Fixture(){
  const viewport=useRef(null);
  const [scrollX,setScrollX]=useState(0);
  const [frame,setFrame]=useState(24);
  const [effects,setEffects]=useState([]);
  const web=new URLSearchParams(location.search).has('web');
  const edits={effects,
    onAdd(kind,startFrame){
      const id=`effect-${window.effectEdits.length}`;
      window.effectEdits.push(['add',kind,startFrame]);
      setEffects(previous=>[...previous,{id,kind,startFrame,endFrame:Math.min(300,startFrame+30)}]);
    },
    onUpdate(id,startFrame,endFrame){
      window.effectEdits.push(['update',id,startFrame,endFrame]);
      setEffects(previous=>previous.map(effect=>effect.id===id?{...effect,startFrame,endFrame}:effect));
    },
    onDelete(id){
      window.effectEdits.push(['delete',id]);
      setEffects(previous=>previous.filter(effect=>effect.id!==id));
    },
  };
  return <section className="timeline" style={{maxWidth:500}}>
    <TimelineTracks viewport={viewport} viewportWidth={340} view={{pxPerSec:120,scrollX}}
      length={300} frame={frame} cues={cues} allCues={cues} liveLine={-1} selectedLine={null} snapEnabled={false}
      lyricBlockEditing={!web} video={null} audio={null} backgroundEffectEdits={web?undefined:edits}
      onScroll={setScrollX} onSeek={f=>setFrame(Math.round(f))} onPickCue={noop} onCommit={noop}/>
  </section>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
