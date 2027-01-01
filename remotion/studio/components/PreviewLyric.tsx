import type {PointerEvent,ReactElement} from 'react';
import './preview-lyric.css';

export type LyricPicking = {
  onPickLyric?: (index:number)=>void;
  onLyricPointerDown?: (index:number,event:PointerEvent<HTMLElement>)=>void;
};

/** Only the native word spans participate in hit-testing; the layout box does not. */
export function PreviewLyric({index,text,children,onPickLyric,onLyricPointerDown}: LyricPicking & {
  index:number; text:string; children:ReactElement;
}) {
  function pointerDown(event:PointerEvent<HTMLDivElement>) {
    if (!onLyricPointerDown || !event.isPrimary || event.button!==0) return;
    const word=event.target instanceof HTMLElement && event.target.closest('[data-word-active]');
    if (!word || !word.checkVisibility({opacityProperty:true,visibilityProperty:true})) return;
    event.stopPropagation();
    onLyricPointerDown(index,event);
  }
  return <div data-preview-lyric={index} data-preview-lyric-pointer={onLyricPointerDown?true:undefined}
    className="studio-preview-lyric" role={onPickLyric?'button':undefined} tabIndex={onPickLyric?0:undefined}
    aria-label={onPickLyric?`Chọn lời: ${text}`:undefined} onPointerDown={pointerDown}
    onClick={event=>{event.stopPropagation();if(event.detail===0)onPickLyric?.(index);}}
    onKeyDown={event=>{
      if(!onPickLyric || (event.key!=='Enter' && event.key!==' '))return;
      event.preventDefault();
      event.stopPropagation();
      if(!event.repeat)onPickLyric(index);
    }}>
    {children}
  </div>;
}
