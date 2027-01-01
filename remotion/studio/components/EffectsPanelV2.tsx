// Task 6A.1: canonical V2 effects panel — minimal controls over the typed slot
// model (effect-registry categories resolved through ProjectStyle/cue overrides).
// Replaces the V1 preset/font/motion panel only on the development-only V2
// runtime; the V1 EffectsPanel stays byte-identical for the production path.
// Template application goes through the accepted template APIs (applyTemplate /
// resetProjectToTemplate + isTemplateCustomized); templateId stays metadata.
// Phase 6B.1 (structure only): controls are grouped into default-open
// CollapsibleSections; every control, label, aria attribute, and callback is
// unchanged, and collapse state is UI-local (never persisted).
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {CollapsibleSection} from '@/components/ui/collapsible';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {NativeSelect} from '@/components/ui/native-select';
import {SECTION_LABELS,MAX_SECTIONS,type SectionKind,type SongSection} from '../effects.mjs';
import {getEffectDefinition,listCategoryEffects,type EntranceSlotOverride} from '../effect-registry.mjs';
import {EFFECT_CATEGORY_LABELS,EFFECT_GROUP_LABELS} from '../library-catalog.mjs';
import {TEMPLATE_LABELS,STYLE_BOUNDS,type ProjectStyle,type TemplateId} from '../style-templates.mjs';
import {FONT_IDS,type FontId} from '../font-capabilities.mjs';
import {type CueStyleOverride,type ResolveCueResult} from '../style-resolve.mjs';

export type LineEffectSlot='entrance'|'exit'|'wordAnim'|'continuous';

const SLOT_LABELS:Readonly<Record<LineEffectSlot,string>>=Object.freeze({
  entrance:EFFECT_CATEGORY_LABELS.entrance,
  exit:EFFECT_CATEGORY_LABELS.exit,
  wordAnim:EFFECT_CATEGORY_LABELS.wordAnim,
  continuous:EFFECT_CATEGORY_LABELS.continuous,
});

type Props={
  style:ProjectStyle;
  resolved?:ResolveCueResult;
  lineOverride?:CueStyleOverride;
  lineLabel?:string;
  hook?:boolean;
  onToggleHook:()=>void;
  emphasisWord?:string;
  emphasized:boolean;
  onEmphasis:()=>void;
  templateCustomized:boolean;
  onApplyTemplate:(id:TemplateId)=>void;
  onStyle:(patch:Pick<CueStyleOverride,'typography'|'appearance'|'layout'>,scope:'project'|'line')=>void;
  onEntranceParams:(patch:EntranceSlotOverride,scope:'project'|'line')=>void;
  onResetTemplate:()=>void;
  onStage:(id:string)=>void;
  onProjectEffect:(slot:LineEffectSlot,id:string)=>void;
  onLineEffect:(slot:LineEffectSlot,value:string)=>void;
  onProjectHookEntrance:(value:string)=>void;
  onLineHookEntrance:(value:string)=>void;
  onResetLine:()=>void;
  sections:SongSection[];
  showSections:boolean;
  onShowSections:(value:boolean)=>void;
  time:number;
  onAddSection:(kind:SectionKind)=>void;
  onRemoveSection:(start:number)=>void;
  onSeekSection:(start:number)=>void;
};

export function EffectsPanelV2(p:Props) {
  const [scope,setScope]=useState<'project'|'line'>('project');
  const [kind,setKind]=useState<SectionKind>('verse');
  const webMatch=p.style.strategy==='web-match';
  const activeScope=p.lineLabel&&!webMatch?scope:'project';
  const effective=activeScope==='line'?(p.resolved?.resolved ?? p.style):p.style;
  const entrance=effective.effects.entrance;
  const entranceBounds=getEffectDefinition('entrance',entrance.id).paramBounds as Readonly<Record<string,{min:number;max:number}>>;
  const overrideEffects=p.lineOverride?.effects;
  const hasOverride=Boolean(p.lineOverride&&Object.keys(p.lineOverride).length);
  const lineHook=overrideEffects?.hookEntrance;
  const hookValue=overrideEffects?lineHook===undefined?'inherit':lineHook===null?'fallback':lineHook.id:'inherit';
  const nextSection=p.sections.findIndex(s=>s.start>p.time);
  const activeSection=(nextSection<0?p.sections.length:nextSection)-1;
  const atPlayhead=p.sections.some(s=>s.start===p.time);
  return <section className="panel min-w-0" aria-labelledby="effects-title">
    <div className="section-bar"><h2 id="effects-title">Hiệu ứng chữ</h2></div>
    <label className="grid gap-1">Phạm vi hiệu ứng<NativeSelect value={activeScope} onChange={e=>setScope(e.target.value as 'project'|'line')}>
      <option value="project">Toàn bộ project</option><option value="line" disabled={!p.lineLabel||webMatch}>Dòng đang chọn</option>
    </NativeSelect></label>
    {activeScope==='line' && <div className="grid gap-1.5">
      <p className="hint wrap-anywhere">{p.lineLabel} · {hasOverride?'Kiểu riêng':'Đang dùng kiểu mặc định'}</p>
      <Button type="button" variant="outline" size="sm" disabled={!hasOverride} onClick={p.onResetLine}>Dùng kiểu mặc định</Button>
    </div>}
    {activeScope==='project' && <label className="grid gap-1">Mẫu kiểu chữ<NativeSelect value={p.style.templateId ?? ''} onChange={e=>{if(e.target.value)p.onApplyTemplate(e.target.value as TemplateId);}}>
      <option value="" disabled>Tùy chỉnh</option>
      {(Object.entries(TEMPLATE_LABELS) as [TemplateId,string][]).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </NativeSelect></label>}
    {activeScope==='project' && p.templateCustomized && <div className="grid gap-1.5">
      <p className="hint">Đã chỉnh ngoài mẫu.</p>
      <Button type="button" variant="outline" size="sm" onClick={p.onResetTemplate}>Đặt lại theo mẫu</Button>
    </div>}
    {webMatch && <p className="hint">Web Match dựng bằng bản web gốc trong iframe riêng. Các hiệu ứng V2 chỉ áp dụng khi quay lại chiến lược native.</p>}
    {p.resolved && p.resolved.diagnostics.length>0 && <ul className="m-0 grid list-none gap-1 p-0" aria-label="Chẩn đoán kiểu chữ">
      {p.resolved.diagnostics.map((d,i)=><li key={`${d.code}-${i}`} className="hint wrap-anywhere">{d.message}</li>)}
    </ul>}
    {!webMatch && <>
      <CollapsibleSection title="Kiểu chữ" defaultOpen data-section="typography" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label className="grid gap-1">Font chữ<NativeSelect value={effective.typography.font} onChange={e=>p.onStyle({typography:{font:e.target.value as FontId}},activeScope)}>{FONT_IDS.map(font=><option key={font} value={font}>{font}</option>)}</NativeSelect></label>
          <label className="grid gap-1">Cỡ chữ<Input key={effective.typography.size} type="number" step="0.05" min={STYLE_BOUNDS.size.min} max={STYLE_BOUNDS.size.max} defaultValue={effective.typography.size}
            onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} onBlur={e=>{if(e.currentTarget.validity.valid&&e.currentTarget.value!==''&&Number(e.currentTarget.value)!==effective.typography.size)p.onStyle({typography:{size:Number(e.currentTarget.value)}},activeScope);}}/></label>
        </div>
      </CollapsibleSection>
      <CollapsibleSection title="Hiện diện" defaultOpen data-section="appearance" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          {(['color','accent'] as const).map(key=><label key={key} className="grid gap-1">{key==='color'?'Màu chữ':'Màu nhấn'}
            <Input key={effective.appearance[key]} type="color" defaultValue={effective.appearance[key]} className="min-h-9 p-1"
              onBlur={e=>{if(e.currentTarget.value.toLowerCase()!==effective.appearance[key].toLowerCase())p.onStyle({appearance:{[key]:e.currentTarget.value}},activeScope);}}/></label>)}
        </div>
      </CollapsibleSection>
      <CollapsibleSection title="Bố cục" defaultOpen data-section="layout" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label className="grid gap-1">Vị trí<NativeSelect value={effective.layout.position} onChange={e=>p.onStyle({layout:{position:e.target.value==='bottom'?'bottom':'center'}},activeScope)}><option value="center">Giữa</option><option value="bottom">Dưới</option></NativeSelect></label>
          <label className="grid gap-1">Căn chữ<NativeSelect value={effective.layout.align} onChange={e=>p.onStyle({layout:{align:e.target.value as ProjectStyle['layout']['align']}},activeScope)}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option></NativeSelect></label>
        </div>
      </CollapsibleSection>
      <CollapsibleSection title="Sân khấu & hiệu ứng" defaultOpen data-section="effects" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <label className="grid gap-1">{EFFECT_CATEGORY_LABELS.stage}<NativeSelect value={p.style.stage.id} disabled={activeScope==='line'} onChange={e=>p.onStage(e.target.value)}>
          {listCategoryEffects('stage').map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>
        {activeScope==='line' && <p className="hint">Sân khấu chỉ áp dụng cho toàn bộ project.</p>}
        {(Object.keys(SLOT_LABELS) as LineEffectSlot[]).map(slot=><label key={slot} className="grid gap-1">{SLOT_LABELS[slot]}<NativeSelect
          value={activeScope==='project'?p.style.effects[slot].id:overrideEffects?.[slot]?.id ?? 'inherit'}
          onChange={e=>activeScope==='project'?p.onProjectEffect(slot,e.target.value):p.onLineEffect(slot,e.target.value)}>
          {activeScope==='line' && <option value="inherit">Kế thừa project</option>}
          {listCategoryEffects(slot).map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>)}
        {(['duration','stagger'] as const).map(key=>{
          const value=(entrance as Partial<Record<typeof key,number>>)[key];
          const bounds=entranceBounds[key];
          if(value===undefined||!bounds)return null;
          return <label key={key} className="grid gap-1">{key==='duration'?'Thời gian vào chữ (giây)':'Trễ từ (giây)'}
            <Input key={`${entrance.id}:${value}`} type="number" step="any" min={bounds.min} max={bounds.max} defaultValue={value}
              onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
              onBlur={e=>{if(e.currentTarget.validity.valid&&e.currentTarget.value!==''&&Number(e.currentTarget.value)!==value)p.onEntranceParams({id:entrance.id,[key]:Number(e.currentTarget.value)},activeScope);}}/>
          </label>;
        })}
        <label className="grid gap-1">{EFFECT_GROUP_LABELS.hook}<NativeSelect
          value={activeScope==='project'?p.style.effects.hookEntrance?.id ?? 'default':hookValue}
          onChange={e=>activeScope==='project'?p.onProjectHookEntrance(e.target.value):p.onLineHookEntrance(e.target.value)}>
          {activeScope==='project'
            ?<option value="default">Mặc định · Theo hiệu ứng vào câu</option>
            :<><option value="inherit">Kế thừa project</option><option value="fallback">Tắt hiệu ứng riêng cho hook</option></>}
          {listCategoryEffects('entrance').map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>
        <Button type="button" variant="outline" aria-pressed={p.emphasized} disabled={!p.emphasisWord} onClick={p.onEmphasis} className="h-auto min-h-[44px] whitespace-normal wrap-anywhere">
          {p.emphasisWord?`${p.emphasized?'Bỏ nhấn':'Nhấn từ'}: ${p.emphasisWord}`:'Chọn từ trong mục Canh từng từ để nhấn'}
        </Button>
      </CollapsibleSection>
    </>}
    <CollapsibleSection title="Phân đoạn & đánh dấu" defaultOpen data-section="sections" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
      <Button type="button" variant="outline" aria-pressed={p.hook===true} disabled={!p.lineLabel} onClick={p.onToggleHook} className="h-auto min-h-[44px] whitespace-normal">
        {p.hook?'Bỏ dấu hook':'Đánh dấu hook'}
      </Button>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2"><Checkbox checked={p.showSections} onCheckedChange={checked=>p.onShowSections(checked===true)}/>Hiện thanh Verse/Chorus trong video</label>
      {p.showSections && <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <label className="grid min-w-0 gap-1">Loại đoạn<NativeSelect value={kind} onChange={e=>setKind(e.target.value as SectionKind)}>{Object.entries(SECTION_LABELS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</NativeSelect></label>
          <Button type="button" size="sm" className="min-h-[44px]" disabled={!atPlayhead && p.sections.length>=MAX_SECTIONS} onClick={()=>p.onAddSection(kind)}>{atPlayhead?'Đổi đoạn tại mốc':'Thêm đoạn tại playhead'}</Button>
        </div>
        <p className="hint">Mốc hiện tại: {p.time.toFixed(2)}s. Mỗi đoạn kéo dài đến mốc kế tiếp.</p>
        <ul className="m-0 grid max-h-40 list-none gap-1 overflow-auto p-0" aria-label="Mốc đoạn nhạc">
          {p.sections.map((s,i)=><li key={s.start} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-1">
            <Button type="button" variant="outline" size="sm" aria-current={activeSection===i?'time':undefined} className="min-h-[44px] justify-start aria-[current=time]:border-primary" onClick={()=>p.onSeekSection(s.start)}>{SECTION_LABELS[s.kind]} · {s.start.toFixed(2)}s</Button>
            <Button type="button" variant="ghost" size="sm" className="min-h-[44px]" aria-label={`Xóa ${SECTION_LABELS[s.kind]} tại ${s.start.toFixed(2)}s`} onClick={()=>p.onRemoveSection(s.start)}>Xóa</Button>
          </li>)}
        </ul>
      </>}
    </CollapsibleSection>
  </section>;
}