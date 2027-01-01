// Task 6A.1: canonical V2 effects panel — minimal controls over the typed slot
// model (effect-registry categories resolved through ProjectStyle/cue overrides).
// Replaces the V1 preset/font/motion panel only on the development-only V2
// runtime; the V1 EffectsPanel stays byte-identical for the production path.
// Template application goes through the accepted template APIs (applyTemplate /
// resetProjectToTemplate + isTemplateCustomized); templateId stays metadata.
// Phase 6B.1 (structure only): controls are grouped into default-open
// CollapsibleSections; every control, label, aria attribute, and callback is
// unchanged, and collapse state is UI-local (never persisted).
// Phase 6B.2 (full contract surface): G1–G12 controls over the same frozen
// contracts — every bound/enum imported from the frozen modules (STYLE_BOUNDS,
// SHADOW_PRESETS/TEXT_ALIGNS/POSITION_MODES, FONT_CAPABILITIES, paramBounds,
// RENDER_STRATEGIES, FLOW_PARTICIPATION_MODES, KARAOKE_EMPHASIS_TIMINGS);
// dispatch stays on the existing editorReducerV2 actions (updateProjectStyle /
// updateCueStyleOverride / resetCueOverridePath); templateId stays metadata.
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {CollapsibleSection} from '@/components/ui/collapsible';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {NativeSelect} from '@/components/ui/native-select';
import {SECTION_LABELS,MAX_SECTIONS,type SectionKind,type SongSection} from '../effects.mjs';
import {
  getEffectDefinition,listCategoryEffects,RENDER_STRATEGIES,FLOW_PARTICIPATION_MODES,KARAOKE_EMPHASIS_TIMINGS,
  type FlowParticipation,type KaraokeEmphasisTiming,type ParamConstraint,type RenderStrategy,type SlotOverrideByCategory,
} from '../effect-registry.mjs';
import {EFFECT_CATEGORY_LABELS,EFFECT_GROUP_LABELS} from '../library-catalog.mjs';
import {
  TEMPLATE_LABELS,STYLE_BOUNDS,SHADOW_PRESETS,TEXT_ALIGNS,POSITION_MODES,
  type PositionMode,type ProjectStyle,type ShadowPreset,type TemplateId,type TextAlign,
} from '../style-templates.mjs';
import {FONT_IDS,FONT_CAPABILITIES,type FontId,type FontStyle} from '../font-capabilities.mjs';
import {type CueStyleOverride,type ResolveCueResult} from '../style-resolve.mjs';
import {type ProjectStylePatch} from '../editor-v2.mjs';

export type LineEffectSlot='entrance'|'exit'|'wordAnim'|'continuous';
export type EffectSlotOverride=SlotOverrideByCategory[LineEffectSlot];

const SLOT_LABELS:Readonly<Record<LineEffectSlot,string>>=Object.freeze({
  entrance:EFFECT_CATEGORY_LABELS.entrance,
  exit:EFFECT_CATEGORY_LABELS.exit,
  wordAnim:EFFECT_CATEGORY_LABELS.wordAnim,
  continuous:EFFECT_CATEGORY_LABELS.continuous,
});

// 6B.2 copy maps — values come from the frozen enums; only labels are local.
const SLOT_PARAM_LABELS:Readonly<Record<LineEffectSlot,Readonly<Record<string,string>>>>=Object.freeze({
  entrance:Object.freeze({duration:'Thời gian vào chữ (giây)',stagger:'Trễ từ (giây)'}),
  exit:Object.freeze({duration:'Thời gian thoát chữ (giây)'}),
  wordAnim:Object.freeze({emphasisTiming:'Thời điểm nhấn từ karaoke'}),
  continuous:Object.freeze({amountEm:'Biên độ trôi (em)'}),
});
const SHADOW_LABELS:Readonly<Record<ShadowPreset,string>>=Object.freeze({none:'Tắt',subtle:'Nhẹ',whisper:'Thì thầm'});
const POSITION_LABELS:Readonly<Record<PositionMode,string>>=Object.freeze({center:'Giữa',bottom:'Dưới'});
const ALIGN_LABELS:Readonly<Record<TextAlign,string>>=Object.freeze({left:'Trái',center:'Giữa',right:'Phải'});
const STRATEGY_LABELS:Readonly<Record<RenderStrategy,string>>=Object.freeze({native:'Native · Composable V2','web-match':'Web Match'});
const FLOW_LABELS:Readonly<Record<FlowParticipation,string>>=Object.freeze({auto:'Tự động',pinned:'Cố định'});
const KARAOKE_TIMING_LABELS:Readonly<Record<KaraokeEmphasisTiming,string>>=Object.freeze({active:'Chỉ khi đang đọc',always:'Luôn nhấn mạnh'});

// Uncontrolled numeric field: blur/Enter commits only valid, changed values;
// the key carries scope + line + field + value so switching scope/cue/effect
// always refreshes defaultValue cleanly.
function NumberField(props:{label:string;scopeKey:string;name:string;value:number;step:string;min:number;max:number;onCommit:(value:number)=>void}){
  return <label className="grid min-w-0 gap-1">{props.label}<Input key={`${props.scopeKey}:${props.name}:${props.value}`} type="number" step={props.step} min={props.min} max={props.max} defaultValue={props.value} className="min-h-[44px] min-w-0"
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
    onBlur={e=>{if(e.currentTarget.validity.valid&&e.currentTarget.value!==''&&Number(e.currentTarget.value)!==props.value)props.onCommit(Number(e.currentTarget.value));}}/></label>;
}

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
  onProjectMeta:(patch:Pick<ProjectStylePatch,'backgroundDefaults'|'strategy'>)=>void;
  onFlowParticipation:(value:'inherit'|FlowParticipation)=>void;
  onSlotParams:(slot:LineEffectSlot,value:EffectSlotOverride,scope:'project'|'line')=>void;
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
  const scopeKey=`${activeScope}:${p.lineLabel??'project'}`;
  const fontCapability=FONT_CAPABILITIES[effective.typography.font];
  const supportedStyles=fontCapability.supportedStyles as readonly FontStyle[];
  const supportsNormalStyle=supportedStyles.includes('normal');
  const overrideEffects=p.lineOverride?.effects;
  const hasOverride=Boolean(p.lineOverride&&Object.keys(p.lineOverride).length);
  const lineHook=overrideEffects?.hookEntrance;
  const hookValue=overrideEffects?lineHook===undefined?'inherit':lineHook===null?'fallback':lineHook.id:'inherit';
  const nextSection=p.sections.findIndex(s=>s.start>p.time);
  const activeSection=(nextSection<0?p.sections.length:nextSection)-1;
  const atPlayhead=p.sections.some(s=>s.start===p.time);
  return <section className="panel min-w-0" aria-labelledby="effects-title">
    <div className="section-bar"><h2 id="effects-title">Hiệu ứng chữ</h2></div>
    <label className="grid min-w-0 gap-1">Phạm vi hiệu ứng<NativeSelect value={activeScope} onChange={e=>setScope(e.target.value as 'project'|'line')}>
      <option value="project">Toàn bộ project</option><option value="line" disabled={!p.lineLabel||webMatch}>Dòng đang chọn</option>
    </NativeSelect></label>
    {activeScope==='line' && <div className="grid gap-1.5">
      <p className="hint wrap-anywhere">{p.lineLabel} · {hasOverride?'Kiểu riêng':'Đang dùng kiểu mặc định'}</p>
      <Button type="button" variant="outline" size="sm" className="min-h-[44px] min-w-0" disabled={!hasOverride} onClick={p.onResetLine}>Dùng kiểu mặc định</Button>
    </div>}
    {activeScope==='project' && <label className="grid min-w-0 gap-1">Mẫu kiểu chữ<NativeSelect value={p.style.templateId ?? ''} onChange={e=>{if(e.target.value)p.onApplyTemplate(e.target.value as TemplateId);}}>
      <option value="" disabled>Tùy chỉnh</option>
      {(Object.entries(TEMPLATE_LABELS) as [TemplateId,string][]).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </NativeSelect></label>}
    {activeScope==='project' && p.templateCustomized && <div className="grid gap-1.5">
      <p className="hint">Đã chỉnh ngoài mẫu.</p>
      <Button type="button" variant="outline" size="sm" className="min-h-[44px] min-w-0" onClick={p.onResetTemplate}>Đặt lại theo mẫu</Button>
    </div>}
    {webMatch && <p className="hint">Web Match dựng bằng bản web gốc trong iframe riêng. Các hiệu ứng V2 chỉ áp dụng khi quay lại chiến lược native.</p>}
    {p.resolved && p.resolved.diagnostics.length>0 && <ul className="m-0 grid list-none gap-1 p-0" aria-label="Chẩn đoán kiểu chữ">
      {p.resolved.diagnostics.map((d,i)=><li key={`${d.code}-${i}`} className="hint wrap-anywhere">{d.message}</li>)}
    </ul>}
    {!webMatch && <>
      <CollapsibleSection title="Kiểu chữ" defaultOpen data-section="typography" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1">Font chữ<NativeSelect value={effective.typography.font} onChange={e=>p.onStyle({typography:{font:e.target.value as FontId}},activeScope)}>{FONT_IDS.map(font=><option key={font} value={font}>{font}</option>)}</NativeSelect></label>
          <label className="grid min-w-0 gap-1">Kiểu chữ<NativeSelect value={effective.typography.fontStyle} onChange={e=>p.onStyle({typography:{fontStyle:e.target.value as FontStyle}},activeScope)}>
            <option value="normal" disabled={!supportsNormalStyle}>Đứng</option><option value="italic">Nghiêng</option>
          </NativeSelect></label>
          <NumberField label="Cỡ chữ" scopeKey={scopeKey} name="size" value={effective.typography.size} step="0.05" min={STYLE_BOUNDS.size.min} max={STYLE_BOUNDS.size.max} onCommit={value=>p.onStyle({typography:{size:value}},activeScope)}/>
          <NumberField label="Tỉ lệ cỡ theo khung" scopeKey={scopeKey} name="sizeBaseRatio" value={effective.typography.sizeBaseRatio} step="0.005" min={STYLE_BOUNDS.sizeBaseRatio.min} max={STYLE_BOUNDS.sizeBaseRatio.max} onCommit={value=>p.onStyle({typography:{sizeBaseRatio:value}},activeScope)}/>
          <NumberField label="Giãn chữ (em)" scopeKey={scopeKey} name="letterSpacingEm" value={effective.typography.letterSpacingEm} step="0.01" min={STYLE_BOUNDS.letterSpacingEm.min} max={STYLE_BOUNDS.letterSpacingEm.max} onCommit={value=>p.onStyle({typography:{letterSpacingEm:value}},activeScope)}/>
          <NumberField label="Chiều dòng" scopeKey={scopeKey} name="lineHeight" value={effective.typography.lineHeight} step="0.05" min={STYLE_BOUNDS.lineHeight.min} max={STYLE_BOUNDS.lineHeight.max} onCommit={value=>p.onStyle({typography:{lineHeight:value}},activeScope)}/>
        </div>
        {!supportsNormalStyle&&<p className="hint wrap-anywhere">Font này chỉ hỗ trợ chữ nghiêng.</p>}
      </CollapsibleSection>
      <CollapsibleSection title="Hiện diện" defaultOpen data-section="appearance" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          {(['color','accent'] as const).map(key=><label key={key} className="grid min-w-0 gap-1">{key==='color'?'Màu chữ':'Màu nhấn'}
            <Input key={`${scopeKey}:${key}:${effective.appearance[key]}`} type="color" defaultValue={effective.appearance[key]} className="min-h-[44px] min-w-0 p-1"
              onBlur={e=>{if(e.currentTarget.value.toLowerCase()!==effective.appearance[key].toLowerCase())p.onStyle({appearance:{[key]:e.currentTarget.value}},activeScope);}}/></label>)}
          <NumberField label="Độ mờ" scopeKey={scopeKey} name="opacity" value={effective.appearance.opacity} step="0.05" min={STYLE_BOUNDS.opacity.min} max={STYLE_BOUNDS.opacity.max} onCommit={value=>p.onStyle({appearance:{opacity:value}},activeScope)}/>
          <label className="grid min-w-0 gap-1">Đổ bóng<NativeSelect value={effective.appearance.shadow} onChange={e=>p.onStyle({appearance:{shadow:e.target.value as ShadowPreset}},activeScope)}>
            {SHADOW_PRESETS.map(preset=><option key={preset} value={preset}>{SHADOW_LABELS[preset]}</option>)}
          </NativeSelect></label>
        </div>
      </CollapsibleSection>
      <CollapsibleSection title="Bố cục" defaultOpen data-section="layout" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1">Vị trí<NativeSelect value={effective.layout.position} onChange={e=>p.onStyle({layout:{position:e.target.value as PositionMode}},activeScope)}>{POSITION_MODES.map(mode=><option key={mode} value={mode}>{POSITION_LABELS[mode]}</option>)}</NativeSelect></label>
          <label className="grid min-w-0 gap-1">Căn chữ<NativeSelect value={effective.layout.align} onChange={e=>p.onStyle({layout:{align:e.target.value as TextAlign}},activeScope)}>{TEXT_ALIGNS.map(align=><option key={align} value={align}>{ALIGN_LABELS[align]}</option>)}</NativeSelect></label>
          <NumberField label="Chiều rộng tối đa (%)" scopeKey={scopeKey} name="maxWidthPct" value={effective.layout.maxWidthPct} step="1" min={STYLE_BOUNDS.maxWidthPct.min} max={STYLE_BOUNDS.maxWidthPct.max} onCommit={value=>p.onStyle({layout:{maxWidthPct:value}},activeScope)}/>
          <NumberField label="Cách lề dưới (%)" scopeKey={scopeKey} name="bottomInsetPct" value={effective.layout.bottomInsetPct} step="1" min={STYLE_BOUNDS.bottomInsetPct.min} max={STYLE_BOUNDS.bottomInsetPct.max} onCommit={value=>p.onStyle({layout:{bottomInsetPct:value}},activeScope)}/>
        </div>
      </CollapsibleSection>
      <CollapsibleSection title="Sân khấu & hiệu ứng" defaultOpen data-section="effects" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
        <label className="grid min-w-0 gap-1">{EFFECT_CATEGORY_LABELS.stage}<NativeSelect value={p.style.stage.id} disabled={activeScope==='line'} onChange={e=>p.onStage(e.target.value)}>
          {listCategoryEffects('stage').map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>
        {activeScope==='line' && <p className="hint">Sân khấu chỉ áp dụng cho toàn bộ project.</p>}
        {(Object.keys(SLOT_LABELS) as LineEffectSlot[]).map(slot=><label key={slot} className="grid min-w-0 gap-1">{SLOT_LABELS[slot]}<NativeSelect
          value={activeScope==='project'?p.style.effects[slot].id:overrideEffects?.[slot]?.id ?? 'inherit'}
          onChange={e=>activeScope==='project'?p.onProjectEffect(slot,e.target.value):p.onLineEffect(slot,e.target.value)}>
          {activeScope==='line' && <option value="inherit">Kế thừa project</option>}
          {listCategoryEffects(slot).map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>)}
        {(Object.keys(SLOT_LABELS) as LineEffectSlot[]).map(slot=>{
          const slotValue=effective.effects[slot];
          const def=getEffectDefinition(slot,slotValue.id);
          const bounds=def.paramBounds as Readonly<Record<string,ParamConstraint>>;
          return Object.entries(bounds).map(([key,constraint])=>{
            if('values' in constraint){
              const emphasis=(slotValue as {emphasisTiming?:KaraokeEmphasisTiming}).emphasisTiming??KARAOKE_EMPHASIS_TIMINGS[0];
              return <label key={`${slot}:${key}`} className="grid min-w-0 gap-1">{SLOT_PARAM_LABELS[slot][key]}<NativeSelect value={emphasis}
                onChange={e=>p.onSlotParams(slot,{id:slotValue.id,emphasisTiming:e.target.value as KaraokeEmphasisTiming},activeScope)}>
                {KARAOKE_EMPHASIS_TIMINGS.map(timing=><option key={timing} value={timing}>{KARAOKE_TIMING_LABELS[timing]}</option>)}
              </NativeSelect></label>;
            }
            const current=Number((slotValue as Record<string,unknown>)[key]);
            if(!Number.isFinite(current))return null;
            return <NumberField key={`${slot}:${key}`} label={SLOT_PARAM_LABELS[slot][key]} scopeKey={scopeKey} name={`${slot}.${key}`} value={current} step={slot==='continuous'?'0.01':'any'} min={constraint.min} max={constraint.max}
              onCommit={value=>p.onSlotParams(slot,{id:slotValue.id,[key]:value} as EffectSlotOverride,activeScope)}/>;
          });
        })}
        <label className="grid min-w-0 gap-1">{EFFECT_GROUP_LABELS.hook}<NativeSelect
          value={activeScope==='project'?p.style.effects.hookEntrance?.id ?? 'default':hookValue}
          onChange={e=>activeScope==='project'?p.onProjectHookEntrance(e.target.value):p.onLineHookEntrance(e.target.value)}>
          {activeScope==='project'
            ?<option value="default">Mặc định · Theo hiệu ứng vào câu</option>
            :<><option value="inherit">Kế thừa project</option><option value="fallback">Tắt hiệu ứng riêng cho hook</option></>}
          {listCategoryEffects('entrance').map(def=><option key={def.id} value={def.id}>{def.label}</option>)}
        </NativeSelect></label>
        <Button type="button" variant="outline" aria-pressed={p.emphasized} disabled={!p.emphasisWord} onClick={p.onEmphasis} className="h-auto min-h-[44px] min-w-0 whitespace-normal wrap-anywhere">
          {p.emphasisWord?`${p.emphasized?'Bỏ nhấn':'Nhấn từ'}: ${p.emphasisWord}`:'Chọn từ trong mục Canh từng từ để nhấn'}
        </Button>
      </CollapsibleSection>
    </>}
    <CollapsibleSection title="Nền & chiến lược" defaultOpen data-section="background" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
      {activeScope==='project'&&<>
        <label className="grid min-w-0 gap-1">Chiến lược dựng hình<NativeSelect value={p.style.strategy} onChange={e=>p.onProjectMeta({strategy:e.target.value as RenderStrategy})}>
          {RENDER_STRATEGIES.map(strategy=><option key={strategy} value={strategy}>{STRATEGY_LABELS[strategy]}</option>)}
        </NativeSelect></label>
        {!webMatch&&<>
          <p className="hint wrap-anywhere">Hiệu ứng nền theo mốc thời gian trên timeline vẫn độc lập với các mặc định này.</p>
          <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2"><Checkbox checked={p.style.backgroundDefaults.implicitShade} onCheckedChange={checked=>p.onProjectMeta({backgroundDefaults:{implicitShade:checked===true}})}/>Bóng nền mặc định</label>
          <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2"><Checkbox checked={p.style.backgroundDefaults.implicitWhisperAtmosphere} onCheckedChange={checked=>p.onProjectMeta({backgroundDefaults:{implicitWhisperAtmosphere:checked===true}})}/>Khí quyển thì thầm</label>
        </>}
      </>}
      {activeScope==='line'&&!webMatch&&<label className="grid min-w-0 gap-1">Tham gia dòng lời<NativeSelect
        value={p.lineOverride?.flowParticipation??'inherit'}
        onChange={e=>p.onFlowParticipation(e.target.value==='inherit'?'inherit':e.target.value as FlowParticipation)}>
        <option value="inherit">Kế thừa mặc định (tự động)</option>
        {FLOW_PARTICIPATION_MODES.map(mode=><option key={mode} value={mode}>{FLOW_LABELS[mode]}</option>)}
      </NativeSelect></label>}
    </CollapsibleSection>
    <CollapsibleSection title="Phân đoạn & đánh dấu" defaultOpen data-section="sections" className="border-t border-border pt-1.5" triggerClassName="min-h-[44px]" contentClassName="grid min-w-0 gap-2 pt-2 pl-0">
      <Button type="button" variant="outline" aria-pressed={p.hook===true} disabled={!p.lineLabel} onClick={p.onToggleHook} className="h-auto min-h-[44px] min-w-0 whitespace-normal">
        {p.hook?'Bỏ dấu hook':'Đánh dấu hook'}
      </Button>
      <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2"><Checkbox checked={p.showSections} onCheckedChange={checked=>p.onShowSections(checked===true)}/>Hiện thanh Verse/Chorus trong video</label>
      {p.showSections && <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <label className="grid min-w-0 gap-1">Loại đoạn<NativeSelect value={kind} onChange={e=>setKind(e.target.value as SectionKind)}>{Object.entries(SECTION_LABELS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</NativeSelect></label>
          <Button type="button" size="sm" className="min-h-[44px] min-w-0" disabled={!atPlayhead && p.sections.length>=MAX_SECTIONS} onClick={()=>p.onAddSection(kind)}>{atPlayhead?'Đổi đoạn tại mốc':'Thêm đoạn tại playhead'}</Button>
        </div>
        <p className="hint">Mốc hiện tại: {p.time.toFixed(2)}s. Mỗi đoạn kéo dài đến mốc kế tiếp.</p>
        <ul className="m-0 grid max-h-40 list-none gap-1 overflow-auto p-0" aria-label="Mốc đoạn nhạc">
          {p.sections.map((s,i)=><li key={s.start} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-1">
            <Button type="button" variant="outline" size="sm" aria-current={activeSection===i?'time':undefined} className="min-h-[44px] min-w-0 justify-start aria-[current=time]:border-primary" onClick={()=>p.onSeekSection(s.start)}>{SECTION_LABELS[s.kind]} · {s.start.toFixed(2)}s</Button>
            <Button type="button" variant="ghost" size="sm" className="min-h-[44px] min-w-0" aria-label={`Xóa ${SECTION_LABELS[s.kind]} tại ${s.start.toFixed(2)}s`} onClick={()=>p.onRemoveSection(s.start)}>Xóa</Button>
          </li>)}
        </ul>
      </>}
    </CollapsibleSection>
  </section>;
}