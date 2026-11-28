import {useImperativeHandle,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent,type RefObject} from 'react';
import {timeToX,type View} from '../editor.mjs';
import {editLyricBlock,lyricBlocks} from '../lyric-blocks.mjs';
import {FPS,type Cue} from '../project.mjs';
import {snapTime} from '../timeline.mjs';
import type {VideoClip} from '../video-track.mjs';
import './lyric-block-lane.css';

type Block=ReturnType<typeof lyricBlocks>[number];
type Action='move'|'start'|'end';
type Drag={id:number; block:Block; action:Action; initialX:number; clientX:number; clientY:number; moved:boolean; delta:number; latest:Cue[]};
type Props={
  viewport:RefObject<HTMLDivElement|null>; viewportWidth:number; view:View; length:number;
  cues:Cue[]; clips?:VideoClip[]; frame:number; liveLine:number; selectedLine:number|null; snapEnabled:boolean;
  onPickCue:(index:number,timelineFrame?:number)=>void; onCommit:(cues:Cue[])=>void;
  navigationRef:RefObject<((end:boolean)=>void)|null>;
};
const noClips:VideoClip[]=[];
const keyOf=({index,clipId}:Block)=>`${index}:${clipId ?? ''}`;
const canEdit=(block:Block,action:Action)=>action==='move' || (action==='start'?block.canTrimStart:block.canTrimEnd);
const EDGE_ZONE=24;

export function LyricBlockLane({viewport,viewportWidth,view,length,cues,clips,frame,liveLine,selectedLine,snapEnabled,onPickCue,onCommit,navigationRef}:Props) {
  const lane=useRef<HTMLDivElement>(null);
  const drag=useRef<Drag|null>(null);
  const animation=useRef<number|undefined>(undefined);
  const capturedClick=useRef(false);
  const [preview,setPreview]=useState<Cue[]|null>(null);
  const [focused,setFocused]=useState<string>();
  const [dragging,setDragging]=useState<string>();
  const track=clips ?? noClips;

  const {pxPerSec,scrollX}=view;
  const pxPerFrame=pxPerSec/FPS;
  const blocks=useMemo(()=>lyricBlocks(cues,track,length),[cues,track,length]);
  const rendered=useMemo(()=>preview?lyricBlocks(preview,track,length):blocks,[preview,track,length,blocks]);
  const mixed=blocks.some(b=>b.clipId!==undefined) && blocks.some(b=>b.clipId===undefined);
  const pendingFocus=useRef<string|undefined>(undefined);
  const focusBlock=(block:Block|undefined)=>{
    const el=viewport.current;
    if (!el || !block) return;
    const x=block.startFrame*pxPerFrame;
    if (x<el.scrollLeft || x>=el.scrollLeft+el.clientWidth-28) el.scrollLeft=x-el.clientWidth/3;
    const key=keyOf(block);
    pendingFocus.current=key;
    setFocused(key);
  };
  useImperativeHandle(navigationRef,()=>end=>focusBlock(end?blocks.at(-1):blocks[0]));
  useLayoutEffect(()=>{
    if (pendingFocus.current!==undefined && pendingFocus.current===focused) {
      pendingFocus.current=undefined;
      lane.current?.querySelector<HTMLButtonElement>(`button[data-lyric-key="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    }
  },[focused]);

  const clearDrag=()=>{
    const active=drag.current;
    drag.current=null;
    if (animation.current!==undefined) cancelAnimationFrame(animation.current);
    animation.current=undefined;
    const target=lane.current;
    if (active && target?.hasPointerCapture(active.id)) target.releasePointerCapture(active.id);
  };
  useLayoutEffect(()=>{
    // A change to the model or ruler invalidates the snapshot. Scroll alone does not.
    setPreview(null);
    setDragging(undefined);
    return clearDrag;
  },[cues,track,length,pxPerSec,snapEnabled]);

  const stripX=(el:HTMLDivElement,clientX:number)=>clientX-el.getBoundingClientRect().left-el.clientLeft+el.scrollLeft;
  const begin=(e:PointerEvent<HTMLButtonElement>,block:Block,action:Action)=>{
    const el=viewport.current,target=lane.current;
    if (!el || !target || drag.current || !e.isPrimary || e.button!==0) return;
    // Capture on the stationary lane: previews can move, resize or hide a handle.
    target.setPointerCapture(e.pointerId);
    capturedClick.current=true;
    drag.current={id:e.pointerId,block,action,initialX:stripX(el,e.clientX),clientX:e.clientX,clientY:e.clientY,moved:false,delta:0,latest:cues};
  };
  const update=(active:Drag,el:HTMLDivElement)=>{
    const dx=stripX(el,active.clientX)-active.initialX;
    if (!active.moved && Math.abs(dx)<4) return;
    if (!active.moved) {active.moved=true;setDragging(keyOf(active.block));}
    const origin=active.action==='end'?active.block.endFrame:active.block.startFrame;
    const raw=(origin+dx/pxPerFrame)/FPS;
    const starts=snapEnabled?blocks.filter(b=>b.index!==active.block.index).map(b=>b.startFrame/FPS):[];
    const snapped=snapTime(raw,{enabled:snapEnabled,starts,pxPerSec});
    // Returning to exactly where the pointer started always restores the snapshot, even with snap on.
    const delta=Math.round(Math.abs(dx)<.5?0:snapped*FPS-origin);
    if (active.delta===delta) return;
    active.delta=delta;
    try {active.latest=delta===0?cues:editLyricBlock(cues,track,length,active.block,active.action,delta);}
    catch {return; /* Hold the last valid preview at the model boundary. */}
    setPreview(active.latest===cues?null:active.latest);
  };
  const edgeSpeed=(active:Drag,el:HTMLDivElement)=>{
    const bounds=el.getBoundingClientRect();
    const x=active.clientX-bounds.left-el.clientLeft;
    if (active.clientY<bounds.top || active.clientY>bounds.bottom || x<-EDGE_ZONE || x>el.clientWidth+EDGE_ZONE) return 0;
    if (x<EDGE_ZONE && el.scrollLeft>0) return -Math.min(16,Math.max(1,Math.round((EDGE_ZONE-x)/2)));
    if (x>el.clientWidth-EDGE_ZONE && el.scrollLeft<el.scrollWidth-el.clientWidth) return Math.min(16,Math.max(1,Math.round((x-el.clientWidth+EDGE_ZONE)/2)));
    return 0;
  };
  const scrollDrag=()=>{
    animation.current=undefined;
    const active=drag.current,el=viewport.current;
    if (!active?.moved || !el) return;
    const speed=edgeSpeed(active,el);
    if (!speed) return;
    const before=el.scrollLeft;
    el.scrollLeft+=speed;
    if (el.scrollLeft===before) return;
    update(active,el);
    animation.current=requestAnimationFrame(scrollDrag);
  };
  const move=(e:PointerEvent<HTMLDivElement>)=>{
    const active=drag.current,el=viewport.current;
    if (!active || active.id!==e.pointerId || !el) return;
    active.clientX=e.clientX;
    active.clientY=e.clientY;
    update(active,el);
    if (active.moved && animation.current===undefined && edgeSpeed(active,el)) animation.current=requestAnimationFrame(scrollDrag);
  };
  const finish=(e:PointerEvent<HTMLDivElement>,commit:boolean)=>{
    const active=drag.current,el=viewport.current;
    if (!active || active.id!==e.pointerId) return;
    if (commit && el) {
      active.clientX=e.clientX;
      update(active,el);
    }
    clearDrag();
    setPreview(null);
    setDragging(undefined);
    if (!commit) return;
    if (active.moved) {
      if (active.latest!==cues) onCommit(active.latest);
    } else if (active.action==='move') onPickCue(active.block.index,active.block.startFrame);
  };
  const step=(block:Block,action:Action,direction:number)=>{
    if (!canEdit(block,action) || drag.current) return;
    try {
      const next=editLyricBlock(cues,track,length,block,action,direction);
      if (next!==cues) onCommit(next);
    } catch {/* The model rejected a step at the clip or timeline boundary. */}
  };
  const bodyKey=(e:KeyboardEvent<HTMLButtonElement>,block:Block)=>{
    if (e.ctrlKey || e.metaKey) return;
    const direction=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if (e.shiftKey && direction) {
      e.preventDefault();
      step(block,e.altKey?'end':'move',direction);
      return;
    }
    if (e.shiftKey || e.altKey) return;
    if (direction || e.key==='Home' || e.key==='End') {
      e.preventDefault();
      const key=keyOf(block);
      focusBlock(direction?blocks[blocks.findIndex(b=>keyOf(b)===key)+direction]:e.key==='Home'?blocks[0]:blocks.at(-1));
    }
  };

  return <div className="track lyric-track lyric-block-lane" ref={lane} role="group" aria-label="Làn lời"
    data-mixed={mixed||undefined} data-dragging={!!dragging||undefined}
    onPointerDownCapture={()=>{if (!drag.current) capturedClick.current=false;}}
    onPointerMove={move} onPointerUp={e=>finish(e,true)} onPointerCancel={e=>finish(e,false)} onLostPointerCapture={e=>finish(e,false)}
    onClickCapture={e=>{if (capturedClick.current && e.detail>0) {capturedClick.current=false;e.stopPropagation();}}}>
    {rendered.map(block=>{
      const {index,startFrame,endFrame,clipId}=block;
      const key=keyOf(block);
      const x=timeToX(startFrame/FPS,view);
      const width=timeToX((endFrame-startFrame)/FPS,view);
      if (key!==focused && key!==dragging && (x+width<scrollX || x>scrollX+viewportWidth+32)) return null;
      const cue=cues[index];
      const complete=cue.words.every(w=>w.confirmed);
      const selected=selectedLine===index;
      const live=liveLine===index && startFrame<=frame && frame<endFrame;
      const kind=clipId===undefined?'song':'scene';
      const label=kind==='song'?'Theo bài hát':'Gắn với cảnh';
      const status=complete?' · Đã canh xong':'';
      return <div key={key} className="lyric-block" data-kind={kind} data-clip-id={clipId} data-narrow={width<40||undefined}
        data-trim-start={block.canTrimStart||undefined} data-trim-end={block.canTrimEnd||undefined}
        style={{left:x,width}}
        onFocus={()=>setFocused(key)} onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) setFocused(old=>old===key?undefined:old);}}>
        <button type="button" className={`lyric-block-body${live?' live':''}`} data-cue-index={index} data-lyric-key={key}
          data-complete={complete||undefined} data-selected={selected||undefined} aria-current={live?'time':undefined}
          aria-label={`Tua đến dòng ${index+1}: ${cue.text} · ${label}${status}${selected?' · Đang chọn':''}`}
          title={`${cue.text} · ${(startFrame/FPS).toFixed(2)}s · ${label}${status}`}
          onClick={()=>onPickCue(index,startFrame)} onPointerDown={e=>begin(e,block,'move')} onKeyDown={e=>bodyKey(e,block)}>
          <span className="lyric-block-name">{complete && <span className="cue-check" aria-hidden="true">✓ </span>}{cue.text}</span>
        </button>
        {(['start','end'] as const).filter(action=>canEdit(block,action)).map(action=>{
          const trimLabel=`Cắt ${action==='start'?'đầu':'cuối'} dòng ${index+1}: ${cue.text}`;
          return <button key={action} type="button" className="lyric-block-trim" data-edge={action} aria-label={trimLabel}
            title={`${trimLabel} · Kéo hoặc dùng phím trái/phải`} onPointerDown={e=>begin(e,block,action)} onKeyDown={e=>{
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key!=='ArrowLeft' && e.key!=='ArrowRight')) return;
              e.preventDefault();step(block,action,e.key==='ArrowLeft'?-1:1);
            }}/>;
        })}
      </div>;
    })}
  </div>;
}
