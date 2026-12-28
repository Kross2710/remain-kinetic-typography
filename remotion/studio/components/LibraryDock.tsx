// Phase 5: the Library dock — asset discovery and selection beside the Preview,
// separate from the Inspector's property editing. Every control drives the same
// App handler it always did (no duplicated editor state); registry-derived
// effect entries are preview-only until the authorized V2 runtime activation.
import {useState,type ComponentType,type FormEvent} from 'react';
import {CaptionsIcon,ClapperboardIcon,FolderIcon,LayoutTemplateIcon,PanelLeftCloseIcon,SparklesIcon} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {Textarea} from '@/components/ui/textarea';
import {Tabs,TabsContent,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {MAX_SECTIONS,SECTION_LABELS,type SectionKind,type SongSection} from '../effects.mjs';
import {FPS,type Cue} from '../project.mjs';
import {BACKGROUND_EFFECT_LABELS,type BackgroundEffect,type BackgroundEffectKind} from '../background-effects.mjs';
import {type TemplateId} from '../style-templates.mjs';
import type {EffectCategory} from '../effect-registry.mjs';
import {QUOTA_NOTICE_V2} from '../session-v2.mjs';
import {EFFECT_CATEGORY_LABELS,EFFECT_GROUP_LABELS,effectCatalog,templateCards} from '../library-catalog.mjs';
import './library-dock.css';

export type LibraryCategory='media'|'lyrics'|'templates'|'effects'|'project';

type MediaSummary={name:string;seconds:number}|null;
export type LibraryClipRow={id:string;mediaId:string;name:string;seconds:number;muted:boolean;missing:boolean};

export type LibraryDockProps={
  category:LibraryCategory;
  onCategoryChange:(category:LibraryCategory)=>void;
  /** Desktop passes the rail toggle; the stacked mobile layout omits it. */
  onCollapse?:()=>void;
  audio:MediaSummary;
  video:MediaSummary;
  expectedAudio?:string|null;
  expectedVideo?:string|null;
  videoMode:boolean;
  clips:readonly LibraryClipRow[];
  readingClips:boolean;
  missingAudio:boolean;
  missingLegacyVideo:boolean;
  onChooseMedia:(kind:'audio'|'video',file:File)=>void;
  onChooseClips:(files:File[],relinkId?:string)=>void;
  onRemoveMedia:(kind:'audio'|'video')=>void;
  onRemoveClip:(id:string)=>void;
  attachmentLabel:string|null;
  onToggleAttachment:()=>void;
  cues:readonly Cue[];
  selectedLine:number|null;
  liveLine:number;
  draft:string;
  onDraftChange:(text:string)=>void;
  onApplyLyrics:(event:FormEvent)=>void;
  onChooseLrc:(file:File)=>void;
  onPickLine:(index:number)=>void;
  sections:readonly SongSection[];
  showSections:boolean;
  onShowSectionsChange:(value:boolean)=>void;
  onAddSection:(kind:SectionKind)=>void;
  onRemoveSection:(start:number)=>void;
  onSeekSection:(start:number)=>void;
  effectPreset?:TemplateId;
  templateCustomized?:boolean;
  sessionUnavailable?:boolean;
  /** Canonical V2 project-file import/export; App owns the capability gate. */
  fileIOUnavailable?:boolean;
  /** An archived `legacy-v1-backup` record actually exists in the V2 session store. */
  hasLegacyBackup?:boolean;
  onExportLegacyBackup?:()=>void;
  typedEffects?:{enabled:boolean;lineAvailable:boolean;apply:(category:EffectCategory,id:string,scope:'project'|'line',hookEntrance?:boolean)=>void};
  onApplyTemplate:(id:TemplateId)=>void;
  backgroundEffects:readonly BackgroundEffect[];
  backgroundsActive:boolean;
  onAddBackground:(kind:BackgroundEffectKind)=>void;
  onRemoveBackground:(id:string)=>void;
  onSeekBackground:(startFrame:number)=>void;
  savedAt:number|null;
  quota:boolean;
  desktop:boolean;
  onResetLayout:()=>void;
  onRestartSession:()=>void;
  onSaveProject:()=>void;
  onLoadProject:(file:File)=>void;
};

type CategoryEntry={id:LibraryCategory;label:string;icon:ComponentType<{className?:string}>};

const CATEGORIES:readonly CategoryEntry[]=[
  {id:'media',label:'Media',icon:ClapperboardIcon},
  {id:'lyrics',label:'Lyrics',icon:CaptionsIcon},
  {id:'templates',label:'Templates',icon:LayoutTemplateIcon},
  {id:'effects',label:'Effects',icon:SparklesIcon},
  {id:'project',label:'Project',icon:FolderIcon},
];

const TEMPLATE_CARDS=templateCards();
const EFFECT_GROUPS=effectCatalog();
const TEMPLATE_SAMPLE='Một nhịp thở';

const clock=(seconds:number)=>{
  const total=Math.max(0,Math.round(seconds));
  return `${Math.floor(total/60)}:${String(total%60).padStart(2,'0')}`;
};

const SHADOW_TEXT:Record<string,string|undefined>={
  subtle:'0 1px 10px rgba(0,0,0,.45)',
  whisper:'0 0 22px rgba(0,0,0,.6)',
};

function headerMeta(id:LibraryCategory,p:LibraryDockProps) {
  switch(id) {
    case 'media': return 'Nhạc 25 MiB · Video 100 MiB';
    case 'lyrics': return `${p.cues.length} dòng`;
    case 'templates': return 'Gợi ý kiểu chữ';
    case 'effects': return 'Danh mục V2';
    default: return p.savedAt?`đã tự lưu lúc ${new Date(p.savedAt).toLocaleTimeString('vi-VN')}`:'chưa tự lưu';
  }
}

export function LibraryDock(p:LibraryDockProps) {
  return (
    <div className="library library-panel" data-library-category={p.category}>
      <div className="section-bar">
        <h2>Thư viện</h2>
        {p.onCollapse&&<Button type="button" variant="outline" size="icon-sm" aria-expanded={true} title="Thu gọn thư viện" aria-label="Thu gọn thư viện" onClick={p.onCollapse}><PanelLeftCloseIcon className="size-4"/></Button>}
      </div>
      <Tabs value={p.category} onValueChange={value=>p.onCategoryChange(value as LibraryCategory)} className="library-tabs">
        <TabsList aria-label="Danh mục thư viện" className="library-nav">
          {CATEGORIES.map(entry=><TabsTrigger key={entry.id} value={entry.id} title={entry.label} aria-label={entry.label} className="library-nav-trigger">
            <entry.icon className="size-4" aria-hidden="true"/>
          </TabsTrigger>)}
        </TabsList>
        {CATEGORIES.map(entry=><TabsContent key={entry.id} value={entry.id} className="library-content">
          <div className="library-header"><h3>{entry.label}</h3><span className="subtle">{headerMeta(entry.id,p)}</span></div>
          {entry.id==='media'&&<MediaCategory p={p}/>}
          {entry.id==='lyrics'&&<LyricsCategory p={p}/>}
          {entry.id==='templates'&&<TemplatesCategory p={p}/>}
          {entry.id==='effects'&&<EffectsCategory p={p}/>}
          {entry.id==='project'&&<ProjectCategory p={p}/>}
        </TabsContent>)}
      </Tabs>
    </div>
  );
}

function MediaCategory({p}:{p:LibraryDockProps}) {
  const missingClips=p.clips.filter(clip=>clip.missing).length;
  return <>
    <section className="panel">
      <label htmlFor="lib-audio-file">Chọn nhạc từ máy</label>
      <Input id="lib-audio-file" type="file" accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.onChooseMedia('audio',file);}}/>
      {p.audio&&<div className="library-row"><span className="filename">{p.audio.name}</span><span className="subtle library-row-meta">{clock(p.audio.seconds)} · nhạc</span><Button type="button" variant="outline" size="sm" onClick={()=>p.onRemoveMedia('audio')}>Gỡ nhạc</Button></div>}
      {p.missingAudio&&<p className="hint">Thiếu nhạc: {p.expectedAudio} <Button type="button" variant="outline" size="sm" onClick={()=>p.onRemoveMedia('audio')}>Bỏ nhạc thiếu</Button></p>}
    </section>
    <section className="panel">
      {p.videoMode&&<>
        <label htmlFor="lib-clips-file">Thêm clip video</label>
        <Input id="lib-clips-file" type="file" multiple disabled={p.readingClips} accept="video/*,.mp4,.mov,.webm,.mkv" onChange={e=>{const files=Array.from(e.currentTarget.files ?? []);e.currentTarget.value='';if(files.length)p.onChooseClips(files);}}/>
        <p className="hint">{p.clips.length} clip · tối đa 100 MiB video mỗi project. Có thể bật tiếng riêng cho từng clip.</p>
        {missingClips>0&&<p className="hint">Thiếu {missingClips} clip video — chọn lại file nguồn cho từng clip bên dưới.</p>}
        <ul className="library-list" aria-label="Clip video">
          {p.clips.map(clip=><li key={clip.id} className="library-row library-clip-row">
            <span className="filename">{clip.name}</span>
            <span className="subtle library-row-meta">{clock(clip.seconds)}{clip.muted?' · tắt tiếng':''}{clip.missing?' · thiếu media':''}</span>
            <span className="library-row-actions">
              <label className="filebutton">Chọn lại<input type="file" accept="video/*,.mp4,.mov,.webm,.mkv" disabled={p.readingClips} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.onChooseClips([file],clip.mediaId);}}/></label>
              <Button type="button" variant="outline" size="sm" onClick={()=>p.onRemoveClip(clip.id)}>Gỡ</Button>
            </span>
          </li>)}
        </ul>
        {p.attachmentLabel&&<Button type="button" variant="outline" size="sm" onClick={p.onToggleAttachment}>{p.attachmentLabel}</Button>}
      </>}
      {(!p.videoMode||p.expectedVideo)&&<>
        {p.videoMode&&<p className="hint">Video nền không phát khi dùng track video.</p>}
        <label htmlFor="lib-video-file">Chọn video nền</label>
        <Input id="lib-video-file" type="file" accept="video/*,.mp4,.mov,.webm,.mkv" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.onChooseMedia('video',file);}}/>
        {p.video&&<div className="library-row"><span className="filename">{p.video.name}</span><span className="subtle library-row-meta">{clock(p.video.seconds)} · video nền</span><Button type="button" variant="outline" size="sm" onClick={()=>p.onRemoveMedia('video')}>Gỡ video</Button></div>}
        {p.missingLegacyVideo&&<p className="hint">Thiếu video: {p.expectedVideo} <Button type="button" variant="outline" size="sm" onClick={()=>p.onRemoveMedia('video')}>Bỏ video thiếu</Button></p>}
        {!p.videoMode&&p.video&&<p className="hint">{p.audio?'Nhạc riêng thay âm thanh gốc của video.':'Đang dùng âm thanh gốc của video.'}</p>}
      </>}
    </section>
  </>;
}

function LyricsCategory({p}:{p:LibraryDockProps}) {
  const [sectionKind,setSectionKind]=useState<SectionKind>('verse');
  const atMax=p.sections.length>=MAX_SECTIONS;
  return <>
    <section className="panel">
      <label className="filebutton">Nhập .LRC<input id="lib-lrc-file" type="file" accept=".lrc,text/plain" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.onChooseLrc(file);}}/></label>
      <form onSubmit={p.onApplyLyrics}>
        <label htmlFor="lib-lyrics">Dán lời, mỗi câu một dòng, hoặc dán LRC</label>
        <Textarea id="lib-lyrics" className="field-sizing-fixed" rows={5} maxLength={16000} value={p.draft} onChange={e=>p.onDraftChange(e.target.value)}/>
        <Button type="submit" variant="outline">Áp dụng lời</Button>
      </form>
    </section>
    <section className="panel">
      <span className="library-section-label">Dòng lời — bấm để chọn và tua</span>
      <ul className="library-list library-cue-list" aria-label="Danh sách dòng lời">
        {p.cues.map((cue,index)=><li key={index}>
          <button type="button" className="library-cue" aria-current={p.selectedLine===index?'true':undefined} data-selected={p.selectedLine===index||undefined} data-live={p.liveLine===index||undefined} onClick={()=>p.onPickLine(index)}>
            <span className="library-cue-index" aria-hidden="true">{index+1}</span>
            <span className="library-cue-text">{cue.text}</span>
            <span className="library-cue-meta">{clock(cue.start)} · {cue.words.filter(word=>word.confirmed).length}/{cue.words.length} từ</span>
          </button>
        </li>)}
      </ul>
    </section>
    <section className="panel">
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2"><Checkbox checked={p.showSections} onCheckedChange={checked=>p.onShowSectionsChange(checked===true)}/>Hiện thanh Verse/Chorus trong video</label>
      {p.showSections&&<>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <label className="grid min-w-0 gap-1">Loại đoạn<NativeSelect value={sectionKind} onChange={e=>setSectionKind(e.target.value as SectionKind)}>{Object.entries(SECTION_LABELS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</NativeSelect></label>
          <Button type="button" size="sm" className="min-h-[44px]" disabled={atMax} onClick={()=>p.onAddSection(sectionKind)}>Thêm đoạn tại playhead</Button>
        </div>
        <ul className="library-list" aria-label="Mốc đoạn nhạc">
          {p.sections.map(section=><li key={section.start} className="library-row">
            <Button type="button" variant="outline" size="sm" className="min-h-[44px] justify-start" onClick={()=>p.onSeekSection(section.start)}>{SECTION_LABELS[section.kind]} · {section.start.toFixed(2)}s</Button>
            <Button type="button" variant="ghost" size="sm" className="min-h-[44px]" aria-label={`Xóa ${SECTION_LABELS[section.kind]} tại ${section.start.toFixed(2)}s`} onClick={()=>p.onRemoveSection(section.start)}>Xóa</Button>
          </li>)}
        </ul>
      </>}
    </section>
  </>;
}

function TemplatesCategory({p}:{p:LibraryDockProps}) {
  return (
    <section className="panel">
      <p className="hint">Mẫu gợi ý kiểu chữ cho toàn project. Hình xem trước chỉ minh họa metadata template; bản dựng thật dùng font và hiệu ứng của Studio.</p>
      <ul className="library-template-grid" aria-label="Mẫu kiểu chữ">
        {TEMPLATE_CARDS.map(card=>{
          const active=p.effectPreset===card.id;
          const preview=card.preview;
          return (
            <li key={card.id} className="library-template-card" data-template-id={card.id} data-strategy={card.strategy} data-active={active||undefined}>
              <div className="library-template-preview" data-position={preview.position}>
                <span className="library-template-sample" style={{fontFamily:preview.fontFamily,fontStyle:preview.fontStyle,fontSize:preview.fontSize,lineHeight:preview.lineHeight,letterSpacing:preview.letterSpacing,color:preview.color,opacity:preview.opacity,textAlign:preview.align,textShadow:SHADOW_TEXT[preview.shadow]}}>{TEMPLATE_SAMPLE}</span>
              </div>
              <div className="library-template-foot">
                <span className="library-template-name">{card.name}</span>
                <span className="library-swatch" style={{background:preview.accent}} aria-hidden="true"/>
                <span className="badge library-template-strategy">{card.strategy==='web-match'?'Web Match':'Native'}</span>
              </div>
              <p className="hint library-template-desc">{card.description}</p>
              <Button type="button" variant="outline" size="sm" aria-pressed={active} onClick={()=>p.onApplyTemplate(card.id)}>{active?(p.templateCustomized?'Đã chỉnh ngoài mẫu':'Đang dùng'):'Áp dụng'}</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EffectsCategory({p}:{p:LibraryDockProps}) {
  const [target,setTarget]=useState<'project'|'line'>('project');
  const typed=p.typedEffects;
  return (
    <section className="panel">
      {typed?<label>Đích áp dụng <select aria-label="Đích áp dụng" value={target} onChange={e=>setTarget(e.target.value==='line'?'line':'project')}><option value="project">Project</option><option value="line" disabled={!typed.lineAvailable}>Dòng đang chọn</option></select></label>
      :<p className="hint">Danh mục hiệu ứng V2 chỉ xem trước — chưa áp dụng vào project hiện tại. Hiệu ứng nền bên dưới thêm vào timeline và chạy thật ngay.</p>}
      {typed&&!typed.enabled&&<p className="hint">Web Match không áp dụng hiệu ứng chữ native.</p>}
      {EFFECT_GROUPS.map(group=><div key={group.id} className="library-effect-group" data-group-id={group.id}>
        <h4 className="library-effect-title">{group.label}</h4>
        {group.previewOnly?group.effects.map(item=><div key={item.id} className="library-effect" data-category={item.category} data-hook={item.hook||undefined}>
          <div className="library-effect-head">
            <span className="library-effect-name">{item.name}</span>
            <span className="library-effect-category">{item.category==='background'?EFFECT_GROUP_LABELS.background:EFFECT_CATEGORY_LABELS[item.category]}</span>
          </div>
          <p className="library-effect-desc">{item.description}</p>
          <p className="library-effect-channels">{item.channels.join(' · ')}</p>
          <div className="library-effect-tags">
            {item.hook&&<span className="chip chip-hook">Hook</span>}
            {item.chips.map(chip=><span key={chip} className="chip">{chip}</span>)}
            {typed&&item.category!=='background'?<Button type="button" variant="outline" size="sm"
              disabled={!typed.enabled||target==='line'&&(!typed.lineAvailable||item.category==='stage')}
              onClick={()=>item.category!=='background'&&typed.apply(item.category,item.id,target,item.hook)}
              aria-label={`Áp dụng ${item.name} cho ${target==='line'?'dòng':'project'}`}>Áp dụng</Button>
            :<span className="chip chip-preview" title="Áp dụng hiệu ứng V2 sẽ có khi runtime V2 được kích hoạt.">Xem trước</span>}
          </div>
        </div>)
        :<>
          {group.effects.map(item=><div key={item.id} className="library-row library-effect-insert">
            <span className="library-effect-name">{item.name}</span>
            <span className="hint library-effect-insert-desc">{item.description}</span>
            <Button type="button" variant="outline" size="sm" disabled={!p.backgroundsActive} onClick={()=>p.onAddBackground(item.id as BackgroundEffectKind)}>Thêm tại vị trí phát</Button>
          </div>)}
          {!p.backgroundsActive&&<p className="hint">Chế độ Web Match không dùng hiệu ứng nền native.</p>}
          {p.backgroundEffects.length>0&&<ul className="library-list" aria-label="Đoạn hiệu ứng nền trên timeline">
            {p.backgroundEffects.map(effect=><li key={effect.id} className="library-row">
              <span className="filename">{BACKGROUND_EFFECT_LABELS[effect.kind]}</span>
              <span className="subtle library-row-meta">{clock(effect.startFrame/FPS)}–{clock(effect.endFrame/FPS)}</span>
              <span className="library-row-actions">
                <Button type="button" variant="outline" size="sm" disabled={!p.backgroundsActive} onClick={()=>p.onSeekBackground(effect.startFrame)}>Tua tới</Button>
                <Button type="button" variant="outline" size="sm" disabled={!p.backgroundsActive} onClick={()=>p.onRemoveBackground(effect.id)}>Gỡ</Button>
              </span>
            </li>)}
          </ul>}
        </>}
      </div>)}
    </section>
  );
}

function ProjectCategory({p}:{p:LibraryDockProps}) {
  const missing:string[]=[];
  if(p.missingAudio)missing.push(`nhạc (${p.expectedAudio})`);
  if(p.missingLegacyVideo)missing.push(`video (${p.expectedVideo})`);
  const missingClips=p.clips.filter(clip=>clip.missing).length;
  if(missingClips)missing.push(`${missingClips} clip video`);
  return (
    <section className="panel">
      <p className="subtle">{p.sessionUnavailable?'chưa tự lưu — phiên đang chờ':p.savedAt?`đã tự lưu lúc ${new Date(p.savedAt).toLocaleTimeString('vi-VN')}`:'chưa tự lưu'}</p>
      <div className="library-project-actions">
        {!p.fileIOUnavailable&&<><Button type="button" variant="outline" onClick={p.onSaveProject}>Lưu project</Button>
        <label className="filebutton">Nạp project<input id="lib-project-file" type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)p.onLoadProject(file);}}/></label></>}
        {p.hasLegacyBackup&&<Button type="button" variant="outline" onClick={p.onExportLegacyBackup} title="Tải bản sao lưu JSON của project V1 cũ (không chứa nhạc và video)">Tải bản sao lưu V1</Button>}
        <Button type="button" variant="outline" onClick={p.onRestartSession}>Bắt đầu lại</Button>
        {p.desktop&&<Button type="button" variant="outline" onClick={p.onResetLayout} title="Khôi phục kích thước panel mặc định">Đặt lại bố cục</Button>}
      </div>
      {p.fileIOUnavailable?<p className="hint">Chưa hỗ trợ tải/xuất file project.</p>:<>
      <p className="hint">File .json theo định dạng project V2; file không chứa nhạc và video, và file V1 được chuyển sang V2 khi nạp.</p></>}
      {p.sessionUnavailable?<p className="hint">Studio chưa tự lưu cho tới khi phiên và quyết định chuyển V1 được hoàn tất.</p>:<p className="hint">Studio tự lưu lời, mốc từ, khổ khung, phạm vi xuất cùng nhạc và video trong trình duyệt.</p>}
      {p.hasLegacyBackup&&<p className="hint">Bản sao lưu V1 chỉ là JSON của project cũ, không phải bản sao lưu đầy đủ nhạc và video.</p>}
      {missing.length>0&&<p className="error" role="status">Thiếu media: {missing.join(' · ')}.</p>}
      {p.quota&&<p className="error" role="status">{QUOTA_NOTICE_V2}</p>}
    </section>
  );
}