import {useEffect,useRef,useState,type KeyboardEvent,type PointerEvent,type RefObject} from 'react';
import {BACKGROUND_EFFECT_KINDS,BACKGROUND_EFFECT_LABELS,type BackgroundEffect,type BackgroundEffectKind} from '../background-effects.mjs';
import {timeToX,xToTime,type View} from '../editor.mjs';
import {FPS} from '../project.mjs';
import './background-effect-lane.css';

export type BackgroundEffectEdits={
  effects:BackgroundEffect[];
  onAdd:(kind:BackgroundEffectKind,startFrame:number)=>void;
  onUpdate:(id:string,startFrame:number,endFrame:number)=>void;
  onDelete:(id:string)=>void;
};
export type BackgroundEffectDrop={kind:BackgroundEffectKind;frame:number};

type LaneProps={
  edits:BackgroundEffectEdits;lane:RefObject<HTMLDivElement|null>;view:View;length:number;viewport:RefObject<HTMLDivElement|null>;
  selected?:BackgroundEffect;
};
const DRAG_SLOP=5;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const stripX=(el:HTMLDivElement,x:number)=>x-el.getBoundingClientRect().left+el.scrollLeft;

export function BackgroundEffectPalette({edits,lane,viewport,view,frame,length,selected,onDropPreview}:LaneProps&{
  frame:number;onDropPreview:(target:BackgroundEffectDrop|null)=>void;
}) {
  const active=useRef<{pointerId:number;x:number;y:number;moved:boolean}|null>(null);
  const skipClick=useRef(false);
  const palette=useRef<HTMLDivElement>(null);
  const moved=(e:PointerEvent<HTMLButtonElement>,g:NonNullable<typeof active.current>)=>
    g.moved||Math.hypot(e.clientX-g.x,e.clientY-g.y)>=DRAG_SLOP;
  const targetAt=(e:PointerEvent<HTMLButtonElement>,kind:BackgroundEffectKind)=>{
    const el=viewport.current;
    const target=lane.current;
    if (!el||!target) return null;
    const bounds=el.getBoundingClientRect();
    const track=target.getBoundingClientRect();
    if (e.clientX<bounds.left||e.clientX>=bounds.left+el.clientWidth||e.clientY<track.top||e.clientY>=track.bottom) return null;
    const time=xToTime(stripX(el,e.clientX),view);
    return time>=length/FPS?null:{kind,frame:clamp(Math.round(time*FPS),0,length-1)};
  };
  const cancel=(e:PointerEvent<HTMLButtonElement>)=>{
    if (active.current?.pointerId!==e.pointerId) return;
    active.current=null;
    onDropPreview(null);
  };
  useEffect(()=>()=>onDropPreview(null),[onDropPreview]);
  return <div className="background-effect-palette" ref={palette} role="group" aria-label="Công cụ hiệu ứng nền">
    {BACKGROUND_EFFECT_KINDS.map(kind=>{
      const label=BACKGROUND_EFFECT_LABELS[kind];
      return <button key={kind} type="button" data-kind={kind} aria-label={`Thêm ${label} tại đầu phát`}
        title="Kéo vào làn Hiệu ứng hoặc bấm để thêm tại đầu phát"
        onPointerDown={e=>{
          if (!e.isPrimary||e.button!==0) return;
          skipClick.current=false;
          active.current={pointerId:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e=>{
          const g=active.current;
          if (g?.pointerId===e.pointerId && (g.moved=moved(e,g))) onDropPreview(targetAt(e,kind));
        }}
        onPointerUp={e=>{
          const g=active.current;
          if (g?.pointerId!==e.pointerId) return;
          cancel(e);
          if (!moved(e,g)) return;
          skipClick.current=true;
          const target=targetAt(e,kind);
          if (target) edits.onAdd(target.kind,target.frame);
        }}
        onPointerCancel={cancel} onLostPointerCapture={cancel}
        onClick={e=>{if (!skipClick.current||e.detail===0) edits.onAdd(kind,clamp(frame,0,length-1));skipClick.current=false;}}>
        <span aria-hidden="true">+ </span>{label}
      </button>;
    })}
    <button type="button" className="background-effect-delete" disabled={!selected}
      aria-label={selected?`Xóa hiệu ứng ${BACKGROUND_EFFECT_LABELS[selected.kind]} từ khung ${selected.startFrame}`:undefined}
      onClick={()=>{
        if (!selected) return;
        palette.current?.querySelector<HTMLButtonElement>(`button[data-kind="${selected.kind}"]`)?.focus({preventScroll:true});
        edits.onDelete(selected.id);
      }}>Xóa hiệu ứng</button>
    <span className="background-effect-hint">Kéo vào làn hoặc bấm để thêm tại đầu phát</span>
  </div>;
}

type EditMode='move'|'start'|'end';
type Gesture={original:BackgroundEffect;mode:EditMode;pointerId:number;originX:number;moving:boolean};

function shiftEffect(effect:BackgroundEffect,mode:EditMode,delta:number,length:number):BackgroundEffect {
  const {startFrame,endFrame}=effect;
  if (mode==='start') return {...effect,startFrame:clamp(startFrame+delta,0,Math.min(endFrame,length)-1)};
  if (mode==='end') return {...effect,endFrame:clamp(endFrame+delta,startFrame+1,length)};
  // A timeline shortened by another edit may hide this block's tail. Moving
  // it preserves its original duration rather than cropping that hidden tail.
  const offset=clamp(delta,-startFrame,Math.max(0,length-endFrame));
  return {...effect,startFrame:startFrame+offset,endFrame:endFrame+offset};
}

export function BackgroundEffectLane({edits,lane,view,length,viewport,selected,onSelect,drop}:LaneProps&{
  onSelect:(id:string)=>void;drop:BackgroundEffectDrop|null;
}) {
  const gesture=useRef<Gesture|null>(null);
  const [draft,setDraft]=useState<BackgroundEffect|null>(null);
  const commit=(original:BackgroundEffect,next:BackgroundEffect)=>{
    if (original.startFrame!==next.startFrame||original.endFrame!==next.endFrame) {
      edits.onUpdate(original.id,next.startFrame,next.endFrame);
    }
  };
  const resultAt=(e:PointerEvent<HTMLButtonElement>,g:Gesture)=>{
    const el=viewport.current;
    if (!el) return g.original;
    const dx=stripX(el,e.clientX)-g.originX;
    if (!g.moving&&Math.abs(dx)<DRAG_SLOP) return g.original;
    g.moving=true;
    return shiftEffect(g.original,g.mode,Math.round(xToTime(dx,view)*FPS),length);
  };
  const cancel=(e:PointerEvent<HTMLButtonElement>)=>{
    if (gesture.current?.pointerId!==e.pointerId) return;
    gesture.current=null;
    setDraft(null);
  };
  const bind=(effect:BackgroundEffect,mode:EditMode)=>({
    onFocus:()=>onSelect(effect.id),
    onClick:()=>onSelect(effect.id),
    onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>{
      const el=viewport.current;
      if (!e.isPrimary||e.button!==0||!el) return;
      gesture.current={original:effect,mode,pointerId:e.pointerId,originX:stripX(el,e.clientX),moving:false};
      e.currentTarget.setPointerCapture(e.pointerId);
      onSelect(effect.id);
    },
    onPointerMove:(e:PointerEvent<HTMLButtonElement>)=>{
      const g=gesture.current;
      if (g?.pointerId===e.pointerId) setDraft(resultAt(e,g));
    },
    onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>{
      const g=gesture.current;
      if (g?.pointerId!==e.pointerId) return;
      const next=resultAt(e,g);
      cancel(e);
      commit(g.original,next);
    },
    onPointerCancel:cancel,
    onLostPointerCapture:cancel,
    onKeyDown:(e:KeyboardEvent<HTMLButtonElement>)=>{
      if (e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||gesture.current) return;
      if (e.key==='ArrowRight'||e.key==='ArrowLeft') {
        e.preventDefault();
        commit(effect,shiftEffect(effect,mode,e.key==='ArrowRight'?1:-1,length));
      } else if (e.key==='Delete') {
        e.preventDefault();
        edits.onDelete(effect.id);
      }
    },
  });
  return <div className="background-effect-lane" ref={lane} role="group" aria-label="Hiệu ứng">
    {BACKGROUND_EFFECT_KINDS.map(kind=><div key={kind} className="track background-effect-row" data-kind={kind} role="group" aria-label={BACKGROUND_EFFECT_LABELS[kind]}>
      {drop?.kind===kind && <span className="background-effect-drop-marker" aria-hidden="true" style={{left:timeToX(drop.frame/FPS,view)}}/>}
      {edits.effects.filter(effect=>effect.kind===kind&&effect.startFrame<length).map(effect=>{
        const label=BACKGROUND_EFFECT_LABELS[effect.kind];
        const shown=draft?.id===effect.id?draft:effect;
        const width=timeToX((Math.min(shown.endFrame,length)-shown.startFrame)/FPS,view);
        const details=`${label} · ${effect.startFrame}–${effect.endFrame} khung`;
        return <div key={effect.id} className="background-effect-block" data-effect-id={effect.id} data-selected={selected?.id===effect.id||undefined}
          data-narrow={width<34||undefined} style={{left:timeToX(shown.startFrame/FPS,view),width}}>
          <button className="background-effect-body" type="button" aria-label={details} title={details}
            aria-description="Dùng mũi tên trái hoặc phải để dời một khung, Delete để xóa" {...bind(effect,'move')}>{label}</button>
          <button className="background-effect-trim" type="button" data-edge="start" aria-label={`Cắt đầu: ${details}`}
            title="Kéo hoặc dùng mũi tên để sửa điểm đầu" {...bind(effect,'start')}/>
          {effect.endFrame<=length && <button className="background-effect-trim" type="button" data-edge="end" aria-label={`Cắt cuối: ${details}`}
            title="Kéo hoặc dùng mũi tên để sửa điểm cuối" {...bind(effect,'end')}/>}
        </div>;
      })}
    </div>)}
  </div>;
}
