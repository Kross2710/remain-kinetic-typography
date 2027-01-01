import {useCallback,useEffect,useEffectEvent,useLayoutEffect,useMemo,useReducer,useRef,useState,useSyncExternalStore,type FormEvent,type MouseEvent as ReactMouseEvent} from 'react';
import {Player,type PlayerRef} from '@remotion/player';
import {defaultLyricCorners,Scene} from './Scene';
import {PerspectiveEditor} from './components/PerspectiveEditor';
import {attachCue,detachCue,removeCueAttachments,splitCueAttachments} from './lyric-attachment.mjs';
import {movePerspectiveCorners,type PerspectiveCorners} from './perspective.mjs';
import {lyricBlocks,activeSongCue,attachmentFrameDelta} from './lyric-blocks.mjs';
import {activeAt,clipCues,DEMO_SECONDS,FPS,importLyrics,legacyTimelineLength,MAX_AUDIO_BYTES,MAX_SECONDS,MAX_VIDEO_BYTES,rangeFromSeconds,setCueStart,setWordStart,timelineLength,validateProject,type Cue,type RenderRange} from './project.mjs';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Dialog,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {Progress} from '@/components/ui/progress';
import {Textarea} from '@/components/ui/textarea';
import {Tabs,TabsContent,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {ResizableHandle,ResizablePanel,ResizablePanelGroup} from '@/components/ui/resizable';
import {PanelLeftCloseIcon,PanelLeftOpenIcon} from 'lucide-react';
import {useGroupRef,usePanelRef,type Layout,type LayoutChangedMeta} from 'react-resizable-panels';
import {LyricSyncPanel} from '@/components/LyricSyncPanel';
import {EffectsPanel} from '@/components/EffectsPanel';
import {EffectsPanelV2} from '@/components/EffectsPanelV2';
import {canUndoV2,canRedoV2,createEditorV2,editorReducerV2,parseAnyProjectFile,toProjectV2,type EditorActionV2,type EditorStateV2,type ProjectStylePatch} from './editor-v2.mjs';
import {parseProjectFileV2,serializeProjectV2,type ProjectV2} from './project-v2.mjs';
import {cloneTemplateStyle,isTemplateCustomized,TEMPLATE_LABELS,type TemplateId} from './style-templates.mjs';
import {validateSlotOverride,type EffectCategory} from './effect-registry.mjs';
import {resolveCueStyle} from './style-resolve.mjs';
import {TimelineTracks} from '@/components/TimelineTracks';
import {LibraryDock,type LibraryCategory} from '@/components/LibraryDock';
import {validateBackgroundEffects,type BackgroundEffect,type BackgroundEffectKind} from './background-effects.mjs';
import {splitCue} from './timeline.mjs';
import {MAX_SECTIONS,PRESETS,PRESET_LABELS,type Effect,type MotionId,type SectionKind,type SongSection} from './effects.mjs';
import {canRedo,canUndo,clampView,contentWidth,createEditor,createView,cuesToLrc,editorReducer,MAX_PROJECT_FILE_BYTES,parseProjectFile,serializeProject,xToTime,zoomView,type EditorAction,type EditorState,type View} from './editor.mjs';
// Task 6A.2: the ordinary runtime persists through the V2 session store only. The V1
// session module stays in the bundle read-only (session-v2.mjs reuses its constants and
// `storedLengthFrames`), and its import/export/reset entry points are no longer wired
// into startup.
import {storedLengthFrames,type MediaSnapshot,type StoredMedia} from './session.mjs';
import {buildSessionRecordV2,forgetJobIdV2,loadSessionV2,QUOTA_NOTICE_V2,readJobIdV2,readLegacyV1Backup,rememberJobIdV2,replaceProjectDocumentV2,saveSessionV2} from './session-v2.mjs';
import {BOOTSTRAP_CONSENT,BOOTSTRAP_FAILED,BOOTSTRAP_LOADING,BOOTSTRAP_MIGRATING,BOOTSTRAP_READY,bootstrapV2Session,runV1Migration} from './v2-bootstrap.mjs';
import {clipSpans,moveClip,muteClip,removeClip,splitClip,trimClip,validateVideoTrack,videoTrackFrames,type VideoClip} from './video-track.mjs';
import {buildRenderRequest,prepareExportSnapshot} from './export-snapshot.mjs';
import {formatEta} from './eta.mjs';
import {DEFAULT_LAYOUT_PREFS,LAYOUT_PREFS_VERSION,LAYOUT_STORAGE_KEY,PANEL_BOUNDS,parseLayoutPrefs,readStoredLayoutPrefs,writeStoredLayoutPrefs,type LayoutPrefs} from './layout-prefs.mjs';

const sample='[00:00.00]Một nhịp thở\n[00:05.00]Rồi chữ bắt đầu chuyển động\n[00:12.00]Mỗi từ theo một nhịp\n[00:22.00]Đến lượt bạn kể chuyện';
const demoCues=importLyrics(sample,DEMO_SECONDS);
const seconds=(n:number)=>n.toFixed(2)+'s';
const errText=(e:unknown)=>e instanceof Error?e.message:String(e);
const createClipId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
type MediaKind='audio'|'video';
type LocalMedia={file:File;src:string;seconds:number;version:string};
const storeMedia=(media:LocalMedia):StoredMedia=>({name:media.file.name,seconds:media.seconds,blob:media.file,version:media.version});
const restoreMedia=(entry:StoredMedia):LocalMedia=>({file:new File([entry.blob],entry.name,{type:entry.blob.type}),src:URL.createObjectURL(entry.blob),seconds:entry.seconds,version:entry.version ?? createClipId()});
type Sources=Record<string,LocalMedia>;
/**
 * Task 6A.3-B.2: the B.1 snapshot binding shape (`export-snapshot.d.mts`). The original
 * `File` is passed through by reference — never deep-copied — so the captured bytes stay
 * stable through the async upload even if the binding is replaced mid-render.
 */
type ExportBoundFile=Readonly<{name:string;blob:Blob;version:string}>;
const exportBoundFile=(media:LocalMedia):ExportBoundFile=>({name:media.file.name,blob:media.file,version:media.version});
const exportBoundSources=(record:Sources):Record<string,ExportBoundFile>=>
  Object.fromEntries(Object.entries(record).map(([id,media])=>[id,exportBoundFile(media)]));
/** The settled V2 session record handed to the app by `v2-bootstrap.mjs`. */
type V2Snapshot=NonNullable<Awaited<ReturnType<typeof loadSessionV2>>>;
/** Normalized `migration-state` diagnostics (IndexedDB payloads are untyped). */
type MigrationNotice={status:string;quotaExceeded:boolean;canRetryMediaCopy:boolean};
function toMigrationNotice(state:unknown):MigrationNotice|null {
  if(!state||typeof state!=='object')return null;
  const raw=state as Record<string,unknown>;
  return typeof raw.status==='string'
    ?{status:raw.status,quotaExceeded:raw.quotaExceeded===true,canRetryMediaCopy:raw.canRetryMediaCopy===true}
    :null;
}
type StudioEditState={editor:EditorState|EditorStateV2;sources:Sources};
type StudioEditAction=(EditorAction & {sources?:Sources}) | {type:'relink';sources:Sources} | {type:'v2';action:EditorActionV2;sources?:Sources};
const isEditorV2=(editor:StudioEditState['editor']):editor is EditorStateV2=>'version' in editor && editor.version===2;
function demoV2(video=false):ProjectV2 {
  return {version:2,width:720,height:1280,durationInFrames:video?1:DEMO_SECONDS*FPS,
    cues:video?[]:demoCues,style:cloneTemplateStyle(video?'classic':'whisper'),
    ...(video?{videoTrack:[],backgroundEffects:[]}: {})};
}
function studioEdit(state:StudioEditState,action:StudioEditAction):StudioEditState {
  let editor=state.editor;
  if(action.type!=='relink'){
    if(isEditorV2(editor)){
      if(action.type==='v2')editor=editorReducerV2(editor,action.action);
      else if(action.type==='undo'||action.type==='redo')editor=editorReducerV2(editor,action);
      else if(action.type==='commit'){
        const nextCues=action.cues ?? editor.cues;
        const track=action.videoTrack ?? editor.videoTrack;
        // The canonical document retains off-preview lyric marks (as V1's
        // saved project did). With a track the schema keeps the source clock.
        const minimum=track===undefined?storedLengthFrames({length:1,cues:nextCues}):Math.max(1,videoTrackFrames(track));
        const durationInFrames=action.videoTrack!==undefined?minimum:Math.max(minimum,editor.durationInFrames);
        const renderRange=editor.renderRange && editor.renderRange.endFrame>durationInFrames?null:editor.renderRange;
        const {sources:_,...projectEdit}=action;
        editor=editorReducerV2(editor,{...projectEdit,durationInFrames,renderRange,clearVideoDurationInFrames:action.videoTrack!==undefined});
      }
    }else if(action.type!=='v2')editor=editorReducer(editor,action);
  }
  if(editor===state.editor&&!action.sources)return state;
  const sources=(action.type==='reset'||action.type==='v2'&&action.action.type==='reset')?(action.sources ?? state.sources):action.sources?{...state.sources,...action.sources}:state.sources;
  const keys=Object.keys(sources);
  if(!keys.length)return {editor,sources};
  const ids=new Set<string>();
  const tracks=new Set([editor,...editor.past,...editor.future].map(snapshot=>snapshot.videoTrack));
  for(const track of tracks) {
    for(const clip of track ?? [])ids.add(clip.mediaId);
  }
  return {editor,sources:keys.every(id=>ids.has(id))?sources:Object.fromEntries(keys.filter(id=>ids.has(id)).map(id=>[id,sources[id]]))};
}
async function probeMedia(kind:MediaKind,file:File):Promise<LocalMedia> {
  const isAudio=kind==='audio';
  if(file.size>(isAudio?MAX_AUDIO_BYTES:MAX_VIDEO_BYTES)) throw Error(isAudio?'File nhạc tối đa 25 MiB.':'File video tối đa 100 MiB.');
  const src=URL.createObjectURL(file), probe=document.createElement(kind);
  const unreadable=isAudio?'Không đọc được nhạc. Hãy thử MP3 hoặc WAV.':'Không đọc được video. Hãy thử MP4 (H.264) hoặc WebM.';
  try {
    const seconds=await new Promise<number>((resolve,reject)=>{
      const timer=window.setTimeout(()=>reject(Error(unreadable)),10000);
      probe.onloadedmetadata=()=>{clearTimeout(timer);resolve(probe.duration);};
      probe.onerror=()=>{clearTimeout(timer);reject(Error(unreadable));};
      probe.preload='metadata';probe.src=src;
    });
    if(!Number.isFinite(seconds) || seconds<1/FPS || (probe instanceof HTMLVideoElement && !probe.videoWidth)) throw Error(unreadable);
    if(seconds>MAX_SECONDS) throw Error('Studio hỗ trợ timeline tối đa 2 giờ.');
    return {file,src,seconds,version:createClipId()};
  } catch(error){URL.revokeObjectURL(src);throw error;}
  finally {probe.onloadedmetadata=null;probe.onerror=null;probe.removeAttribute('src');probe.load();}
}
// Compare the durable payload, not the envelope timestamp or the preview projection.
function persistenceKey(record:V2Snapshot['record'],media:V2Snapshot['media'],clips:V2Snapshot['clips']) {
  return JSON.stringify([record.json,record.view?.pxPerSec,record.view?.scrollX,
    media.audio?.version,media.video?.version,Object.keys(clips).sort().map(id=>[id,clips[id].version])]);
}
const EMPTY_SECTIONS:SongSection[]=[];
/**
 * Task 6A.2: the ordinary runtime is V2. The V1 file-import/export and V1 effect-editor
 * paths are kept only as compatibility/rollback reference and stay unreachable: 6A.3-A
 * introduced project-file I/O on the canonical V2 document through `V2_PROJECT_FILE_IO_ENABLED`
 * below, 6A.3-B.2 introduced native MP4 export through `V2_MP4_EXPORT_ENABLED` below, and
 * 6A.3-B.3 introduced render-job restoration through `V2_RENDER_JOB_RESTORATION_ENABLED` below.
 * Restoration is deliberately independent of the legacy flag — it never couples into V1 paths.
 */
const V1_LEGACY_UI_ENABLED: boolean = false;
/**
 * Task 6A.3-A: the canonical V2 project-file capability. This is deliberately narrower
 * than `V1_LEGACY_UI_ENABLED` — it turns on Import/Export of a version-2 project JSON
 * file only. MP4 export lives behind its own `V2_MP4_EXPORT_ENABLED` flag below.
 */
const V2_PROJECT_FILE_IO_ENABLED: boolean = true;
/**
 * Task 6A.3-B.2: native V2 MP4 export. The dialog submits one immutable B.1 snapshot
 * (`export-snapshot.mjs`) of the committed document and its bindings to the existing
 * render API — no second renderer, dialog architecture or output option. Render-job
 * restoration lives behind its own flag below and is not gated by this flag.
 */
const V2_MP4_EXPORT_ENABLED: boolean = true;
/**
 * Task 6A.3-B.3: reattach an already-admitted render job after a page reload using
 * the existing sessionStorage job-id contract. Restoration only polls/cancels/claims
 * that job — it never re-submits the project (`POST /api/render`).
 */
const V2_RENDER_JOB_RESTORATION_ENABLED: boolean = true;
/** Server job ids are randomUUID(); anything else read from storage is rejected pre-network. */
const SAFE_JOB_ID: RegExp = /^[A-Za-z0-9-]+$/;
type RenderJob={phase:string;progress:number;renderedFrames:number|null;totalFrames:number|null;etaMs:number|null};
type RenderJobResponse={id:string;status:string;phase:string;progress:number;renderedFrames:number|null;totalFrames:number|null;etaMs:number|null;error?:string};
const PHASE_LABEL:Record<string,string>={upload:'Đang tải project lên máy chủ',prepare:'Đang chuẩn bị nhạc và video',bundle:'Đang đóng gói bundle',render:'Đang render khung hình',encoding:'Đang render và mã hoá khung hình',muxing:'Đang ghép âm thanh',upscale:'Đang nâng độ phân giải',validate:'Đang kiểm tra video',publish:'Đang xuất video',done:'Hoàn tất',cancelled:'Đã huỷ render',failed:'Render thất bại'};
const ETA_PHASES=new Set(['render','encoding','muxing','upscale']);
const renderStatus=(job:RenderJob)=>[PHASE_LABEL[job.phase] ?? 'Đang render…',`${Math.round(job.progress*100)}%`,job.totalFrames?`${job.renderedFrames}/${job.totalFrames} khung`:null,ETA_PHASES.has(job.phase)?formatEta(job.etaMs):null].filter(Boolean).join(' · ');

// Phase 4: the resizable panel shell activates at ≥781px; below that the stacked
// mobile layout renders instead. The two trees are structurally distinct, so a
// breakpoint crossing remounts the zones (and the Player) — App state above
// survives, and the playhead is re-seeked right after the swap.
const DESKTOP_WORKSPACE_QUERY='(min-width: 781px)';
function subscribeDesktopWorkspace(onStoreChange:()=>void) {
  const mql=window.matchMedia(DESKTOP_WORKSPACE_QUERY);
  mql.addEventListener('change',onStoreChange);
  return ()=>mql.removeEventListener('change',onStoreChange);
}
function useDesktopWorkspace() {
  return useSyncExternalStore(subscribeDesktopWorkspace,()=>window.matchMedia(DESKTOP_WORKSPACE_QUERY).matches,()=>false);
}

export default function Studio() {
  const player=useRef<PlayerRef>(null);
  const tapPanel=useRef<HTMLElement>(null);
  const uploadSeq=useRef({audio:0,video:0});
  const mediaState=useRef<{audio:LocalMedia|null; video:LocalMedia|null}>({audio:null,video:null});
  const sessionRestoring=useRef(false);
  const storageOperation=useRef(false);
  const pendingFileReads=useRef(0);
  const [retryingMedia,setRetryingMedia]=useState(false);
  const [audio,setAudio]=useState<LocalMedia|null>(null);
  const [video,setVideo]=useState<LocalMedia|null>(null);
  const [expectedMedia,setExpectedMedia]=useState<MediaSnapshot>({audio:null,video:null});
  const [legacyTiming,setLegacyTiming]=useState<{length:number;videoLength?:number}|null>(null);
  const projectGeneration=useRef(0);
  const [readingClips,setReadingClips]=useState(false);
  const [legacyWide,setLegacyWide]=useState(false);
  const [perspectiveLine,setPerspectiveLine]=useState<number|null>(null);
  const [perspectiveDraft,setPerspectiveDraft]=useState<PerspectiveCorners|null>(null);
  const stageRef=useRef<HTMLDivElement>(null);
  const directDrag=useRef<{id:number;index:number;x:number;y:number;bounds:DOMRect;original:PerspectiveCorners;next:PerspectiveCorners|null}|null>(null);
  const [effect,setEffect]=useState<Effect>(PRESETS.whisper);
  const [legacySections,setLegacySections]=useState<SongSection[]>([]);
  const [legacyShowSections,setLegacyShowSections]=useState(false);
  const [draft,setDraft]=useState(()=>sample);
  const [inspectorTab,setInspectorTab]=useState('sync');
  // Library dock category is a transient UI selection (not a layout pref):
  // layout prefs must stay free of project/media data, so it is not persisted.
  const [libraryCategory,setLibraryCategory]=useState<LibraryCategory>('media');
  // Task 6A.2: the ordinary runtime owns one authoritative V2 editor history. A fresh
  // profile starts on the valid demo V2 project and is replaced by the stored session
  // as soon as bootstrap settles; nothing is written before then.
  const [{editor,sources},edit]=useReducer(studioEdit,demoV2(),(seed):StudioEditState=>({editor:createEditorV2(seed),sources:{}}));
  const v2=isEditorV2(editor)?editor:null;
  const style=v2?.style;
  const webMatch=style?style.strategy==='web-match':effect.preset==='web-match';
  const timedBackgroundAvailable=Boolean(v2)||!webMatch;
  const wide=v2?v2.width===1280:legacyWide;
  const sections=v2?(v2.sections ?? EMPTY_SECTIONS):legacySections;
  const showSections=v2?v2.showSections===true:legacyShowSections;
  const undoable=isEditorV2(editor)?canUndoV2(editor):canUndo(editor);
  const redoable=isEditorV2(editor)?canRedoV2(editor):canRedo(editor);
  function setWide(wide:boolean){
    if(v2)editV2({type:'commit',width:wide?1280:720,height:wide?720:1280});
    else setLegacyWide(wide);
  }
  function setSections(update:(previous:SongSection[])=>SongSection[]){
    if(v2)editV2({type:'commit',sections:update(sections)});
    else setLegacySections(update);
  }
  function setShowSections(showSections:boolean){
    if(v2)editV2({type:'commit',showSections});
    else setLegacyShowSections(showSections);
  }
  function editV2(action:EditorActionV2){
    if(!v2)return;
    // Validate at the UI boundary so a rejected gesture reports an error,
    // rather than throwing during a React render. The reducer still owns history.
    try {editorReducerV2(v2,action);edit({type:'v2',action});setError('');}
    catch(error){setError(errText(error));}
  }
  const cues=editor.cues;
  const backgroundEffects=editor.backgroundEffects;
  const [selection,select]=useState<[number,number]|null>([0,0]);
  const [following,setFollowing]=useState(true);
  const [frame,setFrame]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [busy,setBusy]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);
  const [exportError,setExportError]=useState('');
  const [renderJob,setRenderJob]=useState<RenderJob|null>(null);
  const cancelRenderButton=useRef<HTMLButtonElement>(null);
  const activeJobId=useRef<string|null>(null);
  // Task 6A.3-B.2-R1 (F1): only the actively watched job id owns live poll updates
  // and cancel error reporting; once watchRenderJob settles or another job starts,
  // late responses for an earlier id are ignored.
  const watchingJobId=useRef<string|null>(null);
  const uploadAbort=useRef<AbortController|null>(null);
  // Task 6A.3-B.2: synchronous re-entry guard. Repeated clicks in the same tick
  // are checked before any await, so a second submission can never be admitted.
  const exportBusy=useRef(false);
  // Task 6A.3-B.3: stop handle for the actively watched job, so an unmount can
  // end polling cleanly without forgetting an in-flight server job (R07).
  const stopWatch=useRef<null|(()=>void)>(null);
  const sessionDb=useRef<IDBDatabase|null>(null);
  const [sessionReady,setSessionReady]=useState(false);
  const restoredView=useRef<View|null>(null);
  // Bumped when a session is applied, so a restored zoom is consumed even when
  // the restored timeline is the same length the page already had.
  const [sessionApplied,setSessionApplied]=useState(0);
  const [saveNow,requestSave]=useReducer((revision:number)=>revision+1,0);
  const handledImmediateSave=useRef(0);
  const pendingAutosave=useRef(0);
  const [sessionSavedAt,setSessionSavedAt]=useState<number|null>(null);
  const [sessionQuota,setSessionQuota]=useState(false);
  // Task 6A.2 bootstrap lifecycle. Every autosave path (immediate media saves, the
  // debounced save, delayed callbacks and the unload flush) stays disabled until the
  // session settles at `ready` and the user has not declined the legacy decision.
  const [bootstrapState,setBootstrapState]=useState<string>(BOOTSTRAP_LOADING);
  const [bootstrapError,setBootstrapError]=useState('');
  const [migration,setMigration]=useState<MigrationNotice|null>(null);
  const [hasLegacyBackup,setHasLegacyBackup]=useState(false);
  const [migrationDeclined,setMigrationDeclined]=useState(false);
  const persistEnabled=bootstrapState===BOOTSTRAP_READY&&!migrationDeclined;
  const editorInert=retryingMedia||[BOOTSTRAP_LOADING,BOOTSTRAP_MIGRATING,BOOTSTRAP_FAILED].includes(bootstrapState);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [renderMode,setRenderMode]=useState<'all'|'range'>('all');
  // Off by default: the CPU render is the reference output. The server only reads
  // this as a boolean flag and turns it into Remotion's chromiumOptions.gl.
  const [gpuExport,setGpuExport]=useState(false);
  const [rangeStart,setRangeStart]=useState('0');
  const [rangeEnd,setRangeEnd]=useState<string|null>(null);
  const [view,setView]=useState<View>(()=>createView(DEMO_SECONDS,0));
  const timelineSection=useRef<HTMLElement>(null);
  const timelineViewport=useRef<HTMLDivElement>(null);
  const [timelineWidth,setTimelineWidth]=useState(0);
  const [snapEnabled,setSnapEnabled]=useState(false);
  const timelineFitted=useRef(true);
  // Last timeline-viewport width seen by the resize observer. Survives the
  // breakpoint rebind so a remount can detect a width change it must re-apply.
  const observedTimelineWidth=useRef<number|null>(null);
  // Phase 4 workspace shell: layout-only state (panel geometry + Library rail).
  // No project, session, or media data lives here, and the mobile stacked
  // layout ignores these prefs entirely.
  const desktopWorkspace=useDesktopWorkspace();
  const [storedLayout]=useState(()=>readStoredLayoutPrefs(window.localStorage));
  const layoutPrefsRef=useRef(storedLayout.prefs);
  // Narrow desktops (781–1023px) prefer the collapsed Library rail on first
  // run; a stored pref always wins over the viewport heuristic.
  const [libraryCollapsed,setLibraryCollapsed]=useState(()=>storedLayout.source==='stored'?storedLayout.prefs.libraryCollapsed:!window.matchMedia('(min-width: 1024px)').matches);
  const libraryCollapsedRef=useRef(libraryCollapsed);
  const verticalGroupRef=useGroupRef();
  const horizontalGroupRef=useGroupRef();
  const libraryPanelRef=usePanelRef();
  useLayoutEffect(()=>{
    // Start a stored/narrow-desktop collapsed rail without a flash: collapse
    // before paint whenever the desktop tree mounts.
    if (desktopWorkspace&&libraryCollapsed) libraryPanelRef.current?.collapse();
  },[desktopWorkspace]);
  const videoTrack=editor.videoTrack;
  const videoMode=videoTrack!==undefined;
  const missingSources=useMemo(()=>new Set((videoTrack ?? []).filter(clip=>!Object.prototype.hasOwnProperty.call(sources,clip.mediaId)).map(clip=>clip.mediaId)),[videoTrack,sources]);
  const missingAudio=Boolean(expectedMedia.audio&&!audio);
  const missingBackground=Boolean(expectedMedia.video&&!video);
  const missingLegacyVideo=!videoMode&&missingBackground;
  const missingMedia=missingAudio||missingLegacyVideo||missingSources.size>0;
  // The active media binding is not undoable. When present it limits the
  // playable window, not the document's intrinsic duration or lyric clock.
  const length=videoMode
    ? (videoTrack.length ? videoTrackFrames(videoTrack) : audio ? timelineLength(audio.seconds,null) : v2?.durationInFrames ?? 1)
    : v2&&!audio&&!video ? v2.durationInFrames
    : legacyTimelineLength({audioSeconds:audio?.seconds ?? null,videoSeconds:video?.seconds ?? null,missingMedia,storedLength:legacyTiming?.length ?? null});
  const selectedRange=v2?.renderRange;
  const playableRange=selectedRange&&selectedRange.startFrame<length
    ? {...selectedRange,endFrame:Math.min(length,selectedRange.endFrame)} : undefined;
  const videoLength=video ? timelineLength(null,video.seconds) : missingLegacyVideo ? legacyTiming?.videoLength : undefined;
  const duration=length/FPS;
  // Task 6A.3-B.2-R1 (F3): export dialog duration and selected-range validation
  // follow canonical ProjectV2 duration (and videoTrackFrames when a track is
  // non-empty, matching export-snapshot.mjs and server.mjs), never playback `length`.
  const exportTrackFrames=v2?videoTrackFrames(v2.videoTrack ?? []):0;
  const exportLength=v2
    ? (exportTrackFrames>0 ? Math.min(v2.durationInFrames,exportTrackFrames) : v2.durationInFrames)
    : length;
  const exportFullFrames=v2
    ? (exportTrackFrames>0 ? exportTrackFrames : v2.durationInFrames)
    : length;
  const exportDuration=exportLength/FPS;
  const endInput=rangeEnd ?? exportDuration.toFixed(3).replace(/\.?0+$/,'');
  let renderRange:RenderRange|undefined;
  let rangeError='';
  if (renderMode==='range') {
    try {renderRange=rangeFromSeconds(rangeStart,endInput,exportLength);}
    catch (e) {rangeError=errText(e);}
  }
  const time=frame/FPS;
  const editAspect:'wide'|'tall'=wide?'wide':'tall';
  const perspectiveCue=perspectiveLine===null?undefined:cues[perspectiveLine];
  const aspectNeedsReview=cues.some(line=>line.perspective&&line.perspective.aspect!==editAspect);
  const spans=useMemo(()=>clipSpans(videoTrack ?? []),[videoTrack]);
  const visibleCues=useMemo(()=>clipCues(cues,duration),[cues,duration]);
  const project=useMemo(()=>({width:wide?1280:720,height:wide?720:1280,durationInFrames:length,cues:visibleCues,videoDurationInFrames:videoMode?undefined:videoLength,videoTrack,backgroundEffects,effect,sections:sections.filter(s=>s.start<duration),showSections}),[wide,length,visibleCues,videoMode,videoLength,videoTrack,backgroundEffects,effect,sections,duration,showSections]);
  const canonicalProject=useMemo(()=>v2?toProjectV2(v2):null,[v2]);
  const previewProject=useMemo(()=>{
    const source=videoMode||(!webMatch&&cues.some(line=>line.timing))?cues:visibleCues;
    const edited=perspectiveDraft&&perspectiveLine!==null?source.map((line,index)=>index===perspectiveLine?{...line,perspective:{corners:perspectiveDraft,aspect:editAspect}}:line):source;
    if(canonicalProject){
      // Only the playback view is clipped. The immutable editor retains the
      // complete lyric clock and the untimed background defaults.
      const {renderRange:_,...canonical}=canonicalProject;
      return {...canonical,durationInFrames:length,videoDurationInFrames:videoMode?undefined:videoLength,cues:edited,sections:project.sections};
    }
    return {...project,cues:edited};
  },[cues,visibleCues,videoMode,perspectiveDraft,perspectiveLine,editAspect,project,webMatch,canonicalProject,length,videoLength]);
  const currentSources=useMemo(()=>Object.fromEntries([...new Set((videoTrack ?? []).map(clip=>clip.mediaId))]
    .filter(id=>Object.prototype.hasOwnProperty.call(sources,id)).map(id=>[id,sources[id]])),[videoTrack,sources]);
  const videoSources=useMemo(()=>Object.fromEntries(Object.entries(currentSources).map(([id,media])=>[id,media.src])),[currentSources]);
  const previewPicker=useRef<{pick:(i:number)=>void;drag:(i:number,event:React.PointerEvent<HTMLElement>)=>void}|null>(null);
  const pickPreviewLyric=useCallback((i:number)=>previewPicker.current?.pick(i),[]);
  const startDirectLyricDrag=useCallback((i:number,event:React.PointerEvent<HTMLElement>)=>previewPicker.current?.drag(i,event),[]);
  useLayoutEffect(()=>{
    previewPicker.current={pick:i=>openPerspective(i,undefined,true),drag:(i,e)=>{
      const stage=stageRef.current,line=cues[i];
      if(!stage||!line||e.button!==0||!e.isPrimary||directDrag.current)return;
      const bounds=stage.getBoundingClientRect();
      if(!bounds.width||!bounds.height)return;
      e.preventDefault();e.stopPropagation();
      stage.setPointerCapture(e.pointerId);
      openPerspective(i,undefined,true);
      directDrag.current={id:e.pointerId,index:i,x:e.clientX,y:e.clientY,bounds,original:line.perspective?.corners ?? defaultLyricCorners(),next:null};
    }};
  });
  const inputProps=useMemo(()=>({project:previewProject,audioSrc:audio?.src ?? null,videoSrc:videoMode?null:video?.src ?? null,videoSources,onPickLyric:pickPreviewLyric,onLyricPointerDown:startDirectLyricDrag}),[previewProject,audio,video,videoMode,videoSources,pickPreviewLyric,startDirectLyricDrag]);
  const previewStage=useRef<HTMLDivElement>(null);
  const committedUrls=useRef(new Set<string>());
  const retiredUrls=useRef(new Set<string>());
  useEffect(()=>{
    const next=new Set([...Object.values(sources),audio,video].flatMap(media=>media?[media.src]:[]));
    for(const url of committedUrls.current)if(!next.has(url))retiredUrls.current.add(url);
    committedUrls.current=next;
    let timer=0;
    const retire=()=>{
      if(!retiredUrls.current.size)return;
      // React has committed the new inputs, but a recycled media element may
      // still report the old currentSrc until its browser load algorithm runs.
      const stage=previewStage.current;
      const elements=Array.from(stage?.querySelectorAll('video,audio') ?? []) as HTMLMediaElement[];
      for(const iframe of Array.from(stage?.querySelectorAll('iframe') ?? [])) {
        elements.push(...Array.from(iframe.contentDocument?.querySelectorAll('video,audio') ?? []) as HTMLMediaElement[]);
      }
      const live=new Set(elements.flatMap(media=>[media.src,media.currentSrc].map(url=>url.split('#')[0])));
      for(const url of retiredUrls.current) {
        if(next.has(url))retiredUrls.current.delete(url);
        else if(!live.has(url)){URL.revokeObjectURL(url);retiredUrls.current.delete(url);}
      }
      if(retiredUrls.current.size)timer=window.setTimeout(retire,50);
    };
    retire();
    return ()=>window.clearTimeout(timer);
  },[sources,audio,video]);
  const songCues=useMemo(()=>webMatch?cues:cues.filter(c=>!c.attachment),[cues,webMatch]);
  const [songLine,legacyWord]=activeAt(songCues,time);
  const explicitSong=!webMatch&&songCues.some(c=>c.timing);
  const activeSong=explicitSong?activeSongCue(cues,frame,FPS):null;
  const liveLine=explicitSong?(activeSong?.index ?? -1):songLine<0?-1:cues.indexOf(songCues[songLine]);
  const liveWord=explicitSong?(activeSong?.cue.words.reduce((last,w,i)=>w.start<=activeSong.time?i:last,-1) ?? -1):legacyWord;
  const line=following?Math.max(0,liveLine):selection?.[0] ?? Math.max(0,cues.length-1);
  const cue=cues[line];
  const targetWord=following?cue?.words.find(w=>!w.confirmed):selection?cue?.words[selection[1]]:undefined;
  const canTap=Boolean(targetWord);
  const canReplay=Boolean(cue && cue.start<duration);

  const trackWidth=()=>timelineViewport.current?.clientWidth ?? 0;
  const viewTouched=useRef(false);
  const fitTimeline=(manual=true)=>{
    viewTouched.current=manual;
    timelineFitted.current=true;
    setView(createView(duration,trackWidth()));
  };
  const applyTimelineView=useEffectEvent(()=>{
    const saved=restoredView.current;
    restoredView.current=null;
    if (saved) {
      timelineFitted.current=false;
      setView(clampView(saved,{duration,viewportWidth:trackWidth()}));
    } else fitTimeline(false);
  });
  const zoomTimeline=(factor:number,anchorTime?:number)=>{
    const viewportWidth=trackWidth();
    const options={factor,duration,viewportWidth,anchorTime:anchorTime ?? time};
    if (zoomView(view,options)===view) return;
    timelineFitted.current=false;
    viewTouched.current=true;
    setView(current=>zoomView(current,options));
  };
  const scrollTimeline=(scrollX:number)=>{
    if(scrollX!==view.scrollX)viewTouched.current=true;
    setView(current=>current.scrollX===scrollX?current:{...current,scrollX});
  };
  const resizeTimeline=useEffectEvent((width:number)=>{
    setTimelineWidth(width);
    if (timelineFitted.current) setView(createView(duration,width));
  });
  useLayoutEffect(()=>{
    const el=timelineViewport.current;
    if (!el) return;
    let width=el.clientWidth;
    setTimelineWidth(width);
    // A breakpoint switch remounts the timeline in a different tree; the rebind
    // must not treat the new element's width as a silent baseline, or a fitted
    // timeline would keep the pre-switch view and a stale strip width.
    if (observedTimelineWidth.current!==null && observedTimelineWidth.current!==width) resizeTimeline(width);
    observedTimelineWidth.current=width;
    // Panel drags fire the observer every frame; coalesce to one geometry pass
    // per animation frame so continuous resizing stays smooth without ever
    // leaving stale widths behind at rest.
    let raf=0;
    const observe=new ResizeObserver(()=>{
      if (el.clientWidth===width) return;
      cancelAnimationFrame(raf);
      raf=requestAnimationFrame(()=>{
        const next=el.clientWidth;
        if (next===width) return;
        width=next;
        observedTimelineWidth.current=next;
        resizeTimeline(next);
      });
    });
    observe.observe(el);
    return ()=>{cancelAnimationFrame(raf);observe.disconnect();};
  },[desktopWorkspace]);
  useLayoutEffect(()=>{applyTimelineView();},[duration,sessionApplied]);
  const stripWidth=contentWidth(duration,view);
  useLayoutEffect(()=>{
    const el=timelineViewport.current;
    if (!el) return;
    if (Math.abs(el.scrollLeft-view.scrollX)>=0.5) el.scrollLeft=view.scrollX;
    const scrollX=el.scrollLeft;
    setView(current=>current.scrollX===scrollX?current:{...current,scrollX});
  },[view.scrollX,stripWidth,timelineWidth]);
  useEffect(()=>{
    // Undoing an edit that removed lines must not leave the panel pointing past
    // the end of the lyrics.
    if (selection && selection[0]>=cues.length) select(cues.length?[cues.length-1,0]:null);
  },[cues,selection]);


  useEffect(()=>{
    const p=player.current;
    if (!p) return;
    const update=()=>setFrame(p.getCurrentFrame());
    const play=()=>setPlaying(true);
    const pause=()=>setPlaying(false);
    p.addEventListener('frameupdate',update);
    p.addEventListener('seeked',update);
    p.addEventListener('play',play);
    p.addEventListener('pause',pause);
    p.addEventListener('ended',pause);
    return ()=>{
      p.removeEventListener('frameupdate',update);p.removeEventListener('seeked',update);
      p.removeEventListener('play',play);p.removeEventListener('pause',pause);p.removeEventListener('ended',pause);
    };
    // The breakpoint switch remounts the Player, so the listeners must rebind.
  },[desktopWorkspace]);

  useEffect(()=>{
    const p=player.current;
    if(p&&p.getCurrentFrame()>=length)p.seekTo(length-1);
  },[length]);
  useEffect(()=>{
    // Crossing the breakpoint remounts the Player at frame 0; put the retained
    // playhead back so a layout switch never loses the editing position.
    const p=player.current;
    if(!p)return;
    const target=Math.max(0,Math.min(length-1,frame));
    if(p.getCurrentFrame()!==target)p.seekTo(target);
  },[desktopWorkspace]);
  function seek(next:number) {
    const clamped=Math.max(0,Math.min(length-1,Math.round(next)));
    player.current?.seekTo(clamped);
    setFrame(clamped);
  }
  function changeLyrics(text:string) {
    try {
      const nextCues=text.trim()?importLyrics(text,duration,MAX_SECONDS):[];
      ++exportCaptureGeneration.current;
      edit({type:'commit',cues:nextCues});select([0,0]);setFollowing(true);setError('');setNotice('Đã cập nhật lời.');
    }
    catch(e){setError(errText(e));}
  }
  function applyLyrics(e:FormEvent) {e.preventDefault();changeLyrics(draft);}
  async function chooseLrc(file:File) {
    if(storageOperation.current)return;
    const generation=projectGeneration.current;
    ++pendingFileReads.current;
    try {
      if(file.size>32_768) throw Error('File LRC tối đa 32 KB.');
      const text=await file.text();
      if(generation===projectGeneration.current){setDraft(text);changeLyrics(text);}
    } catch(e){if(generation===projectGeneration.current)setError(errText(e));}
    finally {--pendingFileReads.current;}
  }
  function resetPlayhead() {
    player.current?.pause();
    seek(0);
    select([0,0]);
  }
  function setLocalMedia(kind:MediaKind,media:LocalMedia|null,save=true) {
    mediaState.current[kind]=media;
    if(kind==='audio')setAudio(media);else setVideo(media);
    // Save after React commits so the metadata and files come from the same render.
    if(save)requestSave();
  }
  async function chooseMedia(kind:MediaKind,file:File) {
    if(storageOperation.current)return;
    const seq=++uploadSeq.current[kind];
    ++pendingFileReads.current;
    setError('');
    try {
      const media=await probeMedia(kind,file);
      if(seq!==uploadSeq.current[kind]){URL.revokeObjectURL(media.src);return;}
      ++exportCaptureGeneration.current;
      const firstMusic=kind==='audio'&&!mediaState.current.audio&&!expectedMedia.audio;
      if(firstMusic) commitTrack(clips=>clips.some(clip=>!clip.muted)?clips.map(clip=>({...clip,muted:true})):clips);
      setExpectedMedia(current=>({...current,[kind]:file.name}));
      resetPlayhead();setLocalMedia(kind,media);
      setNotice(kind==='audio'?'Đã nạp nhạc.':'Đã nạp video.');
    } catch(e){if(seq===uploadSeq.current[kind])setError(errText(e));}
    finally {--pendingFileReads.current;}
  }
  const currentEdit=useRef({cues,videoTrack,sources,expectedMedia});
  useLayoutEffect(()=>{currentEdit.current={cues,videoTrack,sources,expectedMedia};},[cues,videoTrack,sources,expectedMedia]);
  function commitTrack(operation:(clips:VideoClip[])=>VideoClip[], moveLyrics?:(lines:Cue[])=>Cue[]) {
    const state=currentEdit.current;
    if(!state.videoTrack)return;
    try {
      const next=operation(state.videoTrack);
      if(videoTrackFrames(next)>MAX_SECONDS*FPS)throw Error('Studio hỗ trợ timeline tối đa 2 giờ.');
      if(next!==state.videoTrack){
        if(moveLyrics)closePerspective();
        edit({type:'commit',cues:moveLyrics?moveLyrics(state.cues):state.cues,videoTrack:next});
      }
      setError('');
    } catch(e){setError(errText(e));}
  }
  async function chooseClips(files:File[], relinkId?:string) {
    if(!files.length||readingClips||storageOperation.current)return;
    const generation=projectGeneration.current;
    ++pendingFileReads.current;
    const added:Sources=Object.create(null);
    let published=false;
    setReadingClips(true);setError('');
    try {
      for(const file of files) {
        const id=relinkId ?? createClipId();
        added[id]=await probeMedia('video',file);
        if(generation!==projectGeneration.current)return;
      }
      const state=currentEdit.current;
      if(generation!==projectGeneration.current || !state.videoTrack)return;
      const next=relinkId?state.videoTrack:validateVideoTrack([...state.videoTrack,...Object.entries(added).map(([id,media])=>({
        id,mediaId:id,name:media.file.name,sourceFrames:timelineLength(null,media.seconds),inFrame:0,outFrame:timelineLength(null,media.seconds),muted:Boolean(state.expectedMedia.audio),
      }))]);
      if(videoTrackFrames(next)>MAX_SECONDS*FPS)throw Error('Studio hỗ trợ timeline tối đa 2 giờ.');
      if(relinkId&&!next.some(clip=>clip.mediaId===relinkId))return;
      if(relinkId&&next.some(clip=>clip.mediaId===relinkId&&clip.sourceFrames>timelineLength(null,added[relinkId].seconds)))throw Error('Video chọn lại ngắn hơn nguồn gốc; hãy chọn đúng file.');
      const newSources={...state.sources,...added};
      const total=[...new Set(next.map(clip=>clip.mediaId))].reduce((size,id)=>size+(Object.prototype.hasOwnProperty.call(newSources,id)?newSources[id].file.size:0),0);
      if(total>MAX_VIDEO_BYTES)throw Error('Tổng video của project tối đa 100 MiB.');
      ++exportCaptureGeneration.current;
      edit(relinkId?{type:'relink',sources:added}:{type:'commit',cues:state.cues,videoTrack:next,sources:added});
      published=true;
      // Clip attachments are persisted immediately; `persistSession` still refuses to
      // write while bootstrap or the migration decision is unsettled.
      requestSave();
      setNotice(relinkId?'Đã chọn lại video nguồn.':`Đã thêm ${files.length} clip.`);
    } catch(e){if(generation===projectGeneration.current)setError(errText(e));}
    finally {
      --pendingFileReads.current;
      if(generation===projectGeneration.current)setReadingClips(false);
      if(!published)for(const media of Object.values(added))URL.revokeObjectURL(media.src);
    }
  }
  function removeMedia(kind:MediaKind) {
    ++uploadSeq.current[kind];
    ++exportCaptureGeneration.current;
    setExpectedMedia(current=>({...current,[kind]:null}));
    resetPlayhead();
    setLocalMedia(kind,null);
    setError('');setNotice('');
  }
  function togglePlayback(e:ReactMouseEvent<HTMLButtonElement>) {
    const p=player.current;
    if (!p) return;
    const startWithPointer=e.detail>0 && !p.isPlaying();
    p.toggle(e);
    // Keep a pointer click from leaving Space bound to the transport button.
    // Keyboard activation retains focus on Play, and no viewport scroll is needed.
    if (startWithPointer && cue && inspectorTab==='sync') tapPanel.current?.focus({preventScroll:true});
  }
  function lockWord(word:number) {
    setFollowing(false);
    select([line,word]);
  }
  function enterMarkMode() {
    if (!following || !cue) return;
    const unmarked=cue.words.findIndex(w=>!w.confirmed);
    lockWord(unmarked<0?Math.max(0,liveWord):unmarked);
  }
  function firstSceneFrame(line:Cue) {
    for(const span of spans) {
      const attachment=line.attachment;
      const segment=attachment?.segments.find(s=>s.clipId===span.id);
      if(!attachment||!segment)continue;
      const shift=span.startFrame-span.inFrame+segment.offsetFrames;
      const first=Math.max(span.startFrame,Math.ceil(line.start*FPS+shift-1e-8));
      const last=Math.min(span.endFrame,Math.ceil(attachment.end*FPS+shift-1e-8));
      if(first<last)return {first,last};
    }
    return null;
  }
  function openPerspective(i:number, preferredFrame?:number, keepFrame=false) {
    const line=cues[i];
    if(!line||webMatch)return;
    player.current?.pause();
    setFollowing(false);select([i,0]);
    setPerspectiveDraft(null);setPerspectiveLine(i);
    if(keepFrame)return;
    const options=lyricBlocks(cues,videoTrack ?? [],length).filter(block=>block.index===i);
    const block=options.find(b=>preferredFrame!==undefined&&b.startFrame<=preferredFrame&&preferredFrame<b.endFrame) ?? options[0];
    if(block)seek(Math.min(block.endFrame-1,block.startFrame+6));
  }
  function closePerspective() {directDrag.current=null;setPerspectiveLine(null);setPerspectiveDraft(null);}
  function moveDirectLyricDrag(e:React.PointerEvent<HTMLDivElement>) {
    const g=directDrag.current;
    if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    g.next=Math.hypot(dx,dy)<3?null:movePerspectiveCorners(g.original,dx/g.bounds.width,dy/g.bounds.height);
    setPerspectiveDraft(g.next);
  }
  function endDirectLyricDrag(e:React.PointerEvent<HTMLDivElement>,cancelled=false) {
    const g=directDrag.current;
    if(!g||g.id!==e.pointerId)return;
    directDrag.current=null;
    setPerspectiveDraft(null);
    if(!cancelled&&g.next)updatePerspective(g.index,g.next);
  }
  function updatePerspective(i:number,corners?:PerspectiveCorners) {
    const state=currentEdit.current;
    if(!state.cues[i])return;
    edit({type:'commit',cues:state.cues.map((line,index)=>index===i?{...line,perspective:corners?{corners,aspect:editAspect}:undefined}:line)});
  }
  function toggleAttachment(i:number) {
    const line=cues[i];
    if(!line||!videoTrack)return;
    try {
      const start=line.timing?.startFrame ?? Math.ceil(line.start*FPS-1e-8);
      const at=spans.find(span=>span.startFrame<=start&&start<span.endFrame);
      if(!line.attachment&&!at)throw Error('Mốc đầu dòng phải nằm trong một clip video để gắn.');
      edit({type:'commit',cues:line.attachment?detachCue(cues,i):attachCue(cues,i,videoTrack,at!.id,duration)});
      setError('');
    } catch(error){setError(errText(error));}
  }
  function pickLine(i:number) {
    if (!cues[i]) return;
    if(perspectiveLine!==null){openPerspective(i);return;}
    setFollowing(false);
    select([i,0]);
    const attached=firstSceneFrame(cues[i]);
    seek(attached?.first ?? (cues[i].start-0.3)*FPS);
  }
  function pickTimelineCue(i:number, preferredFrame?:number) {
    const c=cues[i];
    if (!c) return;
    if(!webMatch){openPerspective(i,preferredFrame);return;}
    const nextWord=c.words.findIndex(w=>!w.confirmed);
    setFollowing(false);
    select([i,Math.max(0,nextWord)]);
    seek(firstSceneFrame(c)?.first ?? Math.ceil(c.start*FPS));
  }
  function karaokeTime(cue:Cue, at:number) {
    if(webMatch)return at/FPS;
    const span=spans.find(span=>span.startFrame<=at&&at<span.endFrame);
    const segment=cue.attachment?.segments.find(part=>part.clipId===span?.id);
    return (at+(span&&segment?attachmentFrameDelta(span,segment):0)-(cue.timing?.offsetFrames ?? 0))/FPS;
  }
  function replayLine() {
    if (!cue || !canReplay) return;
    const block=webMatch?undefined:lyricBlocks(cues,videoTrack ?? [],length).find(b=>b.index===line);
    seek((block?.startFrame ?? cue.start*FPS)-.3*FPS);
    player.current?.play();
    tapPanel.current?.focus({preventScroll:true});
  }
  function editLineStart(value:number) {
    if (!cue) return false;
    try {
      edit({type:'commit',cues:setCueStart(cues,line,value,value>=duration || cue.start>=duration ? MAX_SECONDS : duration)});
      setError('');seek(value*FPS);
      return true;
    } catch(err){setError(errText(err));return false;}
  }
  function tap() {
    const at=player.current?.getCurrentFrame() ?? frame;
    let target=selection;
    if (following) {
      const i=explicitSong?(activeSongCue(cues,at,FPS)?.index ?? -1):Math.max(0,activeAt(visibleCues,at/FPS)[0]);
      const j=cues[i]?.words.findIndex(w=>!w.confirmed) ?? -1;
      target=j<0?null:[i,j];
    }
    if (!target) return;
    const [i,j]=target;
    try {
      const local=karaokeTime(cues[i],at);
      const clockDuration=cues[i].timing ? storedLengthFrames({length,cues})/FPS : duration;
      edit({type:'commit',cues:setWordStart(cues,i,j,local,clockDuration)});
      setFollowing(false);
      if(j+1<cues[i].words.length)select([i,j+1]);
      else if(i+1<cues.length)select([i+1,0]);
      else select(null);
      setError('');
    } catch(e){setError(errText(e));}
  }
  function undo(){if(undoable)edit({type:'undo'});}
  function redo(){if(redoable)edit({type:'redo'});}
  function splitSelectedCue(){
    if (!cue || following) return;
    const clock=karaokeTime(cue,frame);
    const index=cue.words.findIndex((w,j)=>j>0 && w.start>clock && w.start>cue.words[j-1].start);
    if (index<0) {setError('Đặt playhead trước ranh giới từ muốn tách.');return;}
    try {edit({type:'commit',cues:splitCue(cues,line,index)});select([line+1,0]);setError('');}
    catch(e){setError(errText(e));}
  }
  const legacyCue=v2?undefined:(cue as Cue|undefined);
  const cueV2=v2?.cues[line];
  const templateCustomized=style?isTemplateCustomized(style):false;
  const resolvedCue=style?resolveCueStyle(style,cueV2,{explicitSongTiming:explicitSong,cueHasAttachment:Boolean(cueV2?.attachment),hasVideo:Boolean(video)||spans.some(({startFrame,endFrame,mediaId})=>frame>=startFrame&&frame<endFrame&&!missingSources.has(mediaId))}):undefined;
  function applyTemplate(id:TemplateId){
    if(v2)editV2({type:'applyTemplate',templateId:id});
    else editEffect(PRESETS[id],'project');
  }
  function changeSlot(slot:EffectCategory,id:string,scope:'project'|'line',hookEntrance=false){
    if(!v2||webMatch||scope==='line'&&(!cueV2||slot==='stage'))return;
    const key=hookEntrance?'hookEntrance':slot;
    try {
      if(scope==='line'&&id==='inherit'){
        editV2({type:'resetCueOverridePath',cueIndex:line,path:['effects',key]});return;
      }
      const value=id==='fallback'?null:validateSlotOverride(slot,{id});
      if(scope==='project'){
        const patch:ProjectStylePatch=slot==='stage'
          ?{stage:validateSlotOverride('stage',{id})}
          :{effects:{[key]:value}};
        editV2({type:'updateProjectStyle',patch});
      }else editV2({type:'updateCueStyleOverride',cueIndex:line,patch:{effects:{[key]:value}}});
    } catch(error){setError(errText(error));}
  }
  function editEffect(value:Effect,scope:'project'|'line') {
    if(!V1_LEGACY_UI_ENABLED)return;
    if(scope==='project')setEffect({...value,motion:effect.motion});
    else if(cue && value.preset!=='web-match' && !webMatch)edit({type:'commit',cues:cues.map((c,i)=>i===line?{...c,effect:{...value,motion:undefined}}:c)});
  }
  function editMotion(id:MotionId,value:boolean|undefined,scope:'project'|'line') {
    if(!V1_LEGACY_UI_ENABLED||webMatch)return;
    if(scope==='project')setEffect(previous=>({...previous,motion:{...previous.motion,[id]:value===true}}));
    else if(cue && id!=='flow'){
      const motion={...legacyCue?.motion};
      if(value===undefined)delete motion[id];
      else motion[id]=value;
      edit({type:'commit',cues:cues.map((c,i)=>i===line?{...c,motion:Object.keys(motion).length?motion:undefined}:c)});
    }
  }
  function resetLineEffect() {
    if(!legacyCue?.effect)return;
    edit({type:'commit',cues:cues.map((c,i)=>i===line?{...c,effect:undefined}:c)});
  }
  function toggleHook() {
    if(!cue)return;
    edit({type:'commit',cues:cues.map((c,i)=>i===line?{...c,hook:c.hook?undefined:true}:c)});
  }
  const emphasisIndex=!following && selection?.[0]===line ? selection[1] : -1;
  const emphasisWord=cue?.words[emphasisIndex];
  function toggleEmphasis() {
    if(!emphasisWord)return;
    edit({type:'commit',cues:cues.map((c,i)=>i!==line?c:{...c,words:c.words.map((w,j)=>j!==emphasisIndex?w:{...w,emphasis:!w.emphasis})})});
  }
  function commitBackground(effects:BackgroundEffect[]) {
    try {
      edit({type:'commit',cues:currentEdit.current.cues,backgroundEffects:validateBackgroundEffects(effects)});
      setError('');
    } catch(error){setError(errText(error));}
  }
  function addBackground(kind:BackgroundEffectKind,from:number) {
    const startFrame=Math.max(0,Math.min(length-1,Math.round(from)));
    const effects=backgroundEffects ?? [];
    const next=effects.filter(item=>item.kind===kind&&item.startFrame>startFrame).reduce((frame,item)=>Math.min(frame,item.startFrame),length);
    const endFrame=Math.min(next,startFrame+3*FPS);
    if(effects.some(item=>item.kind===kind&&item.startFrame<=startFrame&&startFrame<item.endFrame)) {
      setError('Hiệu ứng này đã có tại vị trí đã chọn.');return;
    }
    commitBackground([...effects,{id:createClipId(),kind,startFrame,endFrame}]);
  }
  function updateBackground(id:string,startFrame:number,endFrame:number) {
    if(!backgroundEffects)return;
    const target=backgroundEffects.find(item=>item.id===id);
    if(!target||(target.startFrame===startFrame&&target.endFrame===endFrame))return;
    if(backgroundEffects.some(item=>item.id!==id&&item.kind===target.kind&&item.startFrame<endFrame&&startFrame<item.endFrame)) {
      setError('Hai đoạn của cùng một hiệu ứng không thể chồng nhau.');return;
    }
    commitBackground(backgroundEffects.map(item=>item.id===id?{...item,startFrame,endFrame}:item));
  }
  function addSection(kind:SectionKind) {
    const start=(player.current?.getCurrentFrame() ?? frame)/FPS;
    setSections(previous=>{
      if(previous.length>=MAX_SECTIONS && !previous.some(s=>s.start===start))return previous;
      return [...previous.filter(s=>s.start!==start),{start,kind}].sort((a,b)=>a.start-b.start);
    });
  }
  // Tri-state: a bound file wins, then the persisted name; an absent attachment
  // stays absent (undefined) and is never normalized into an explicit removal.
  const persistedMedia={audio:audio?.file.name ?? expectedMedia.audio,video:video?.file.name ?? expectedMedia.video};
  // Keep only a change token in the save bookkeeping, not a second cache of Files.
  const sessionContent=useMemo(()=>Symbol('session content'),
    [canonicalProject,audio,video,expectedMedia,currentSources]);
  const lastSave=useRef({content:sessionContent,applied:0,writeId:null as string|null,key:''});
  // `replacement` is a transient ownership token, not a flag: it holds the project
  // generation that owns the pending replacement intent (0 = none). Tokens only
  // increase, so a completing writer operation can consume only the intent it
  // captured — never a newer import's intent (F1).
  const writer=useRef({running:null as Promise<boolean>|null,pending:false,conflict:false,replacement:0});
  // F2: the generation advances synchronously inside the import handler, before
  // React commits the replacement document. This ref tracks the generation of the
  // render that was last committed, so a writer can tell whether a pending
  // replacement intent is eligible against the snapshot its closure holds.
  const committedGeneration=useRef(0);
  // Task 6A.3-B.2-R1 (F2): tracks queued document/media mutations — including async
  // probe settlements (chooseMedia, chooseClips, chooseLrc), media removals, and
  // session takeovers — separately from `projectGeneration` (R5/R6 persistence).
  const exportCaptureGeneration=useRef(0);
  const committedExportGeneration=useRef(0);
  const [saveState,setSaveState]=useState<'idle'|'pending'|'failed'|'conflict'>('idle');
  useLayoutEffect(()=>{
    if(lastSave.current.applied!==sessionApplied){
      lastSave.current={...lastSave.current,content:sessionContent,applied:sessionApplied};
      viewTouched.current=false;
    }
  },[sessionApplied,sessionContent]);
  const renderedExportGeneration=exportCaptureGeneration.current;
  // F2 (R6 persistence) + F2 (B.2-R1 export capture): after every commit,
  // sync committedGeneration for replacement writes and committedExportGeneration
  // to the exact generation this committed render observed.
  useLayoutEffect(()=>{
    committedGeneration.current=projectGeneration.current;
    committedExportGeneration.current=renderedExportGeneration;
  });

  const exportUnavailable=missingMedia||(videoMode?!videoTrack.length:(!visibleCues.length&&!audio&&!video));
  const canExport=!exportUnavailable;
  // Task 6A.3-B.2 (§5): the dialog exposes export readiness and actionable
  // missing-media errors even while submission is blocked. Dormant legacy
  // background media never blocks a video-track export (missingLegacyVideo is
  // false in video mode), matching the B.1 readiness contract.
  const exportReadiness=missingMedia
    ? `Thiếu media: ${[
        missingAudio?`nhạc "${expectedMedia.audio}"`:null,
        missingLegacyVideo?`video nền "${expectedMedia.video}"`:null,
        ...[...missingSources].map(id=>`video "${(videoTrack ?? []).find(clip=>clip.mediaId===id)?.name ?? id}"`),
      ].filter(Boolean).join(', ')}. Hãy gắn lại tệp từ máy rồi thử xuất lại.`
    : exportUnavailable?'Project không có nội dung để xuất.':'';
  function saveProject() {
    if(!V1_LEGACY_UI_ENABLED)return;
    setError('');setNotice('');
    try {
      const json=serializeProject({project:{...project,durationInFrames:storedLengthFrames({length,cues}),cues,sections},renderRange,media:persistedMedia});
      const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='remain-studio-project.json';a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
      setNotice('Đã lưu project (.json). Khi mở lại, hãy chọn lại nhạc và video từ máy.');
    } catch(e){setError(errText(e));}
  }
  async function loadProject(file:File) {
    if(!V1_LEGACY_UI_ENABLED)return;
    try {
      if(file.size>MAX_PROJECT_FILE_BYTES) throw Error('File project tối đa 1 MiB.');
      const loaded=parseProjectFile(await file.text());
      ++projectGeneration.current;setReadingClips(false);closePerspective();
      for(const kind of ['audio','video'] as const) {
        ++uploadSeq.current[kind];
        const media=mediaState.current[kind];
        const expected=loaded.media[kind];
        // Legacy projects omit the media field entirely: keep the already-attached
        // source rather than clearing it.
        if(expected===undefined) continue;
        if(!media) continue;
        // Explicit null (intentional removal) or a different file name (relink).
        if(expected===null || media.file.name!==expected) setLocalMedia(kind,null);
      }
      setExpectedMedia({audio:loaded.media.audio ?? null, video:loaded.media.video ?? null});
      setLegacyTiming({length:loaded.durationInFrames,videoLength:loaded.videoDurationInFrames});
      edit({type:'reset',cues:loaded.cues,videoTrack:loaded.videoTrack,backgroundEffects:loaded.backgroundEffects});
      setDraft(cuesToLrc(loaded.cues));
      setWide(loaded.width===1280);
      setEffect(loaded.effect ?? PRESETS.classic);
      setLegacySections(loaded.sections ?? []);
      setShowSections(loaded.showSections===true);
      if(loaded.renderRange){setRenderMode('range');setRangeStart(String(loaded.renderRange.startFrame/FPS));setRangeEnd(String(loaded.renderRange.endFrame/FPS));}
      else {setRenderMode('all');setRangeStart('0');setRangeEnd(null);}
      resetPlayhead();setFollowing(true);
      setError('');
      setNotice(`Đã nạp ${file.name}. ${loaded.media.audio||loaded.media.video?'Hãy chọn lại nhạc và video từ máy.':''}`);
    } catch(e){setError(errText(e));}
  }
  // Task 6A.3-A: canonical V2 project-file export. The serialized document is the
  // canonical editor snapshot (`toProjectV2(v2)`), never the playback projection, and the
  // transient export-range inputs are UI-only — `renderRange` is left to the serializer's
  // fallback onto the document's own committed range. Attachment metadata stays tri-state.
  function saveProjectV2() {
    if(!V2_PROJECT_FILE_IO_ENABLED)return;
    setError('');setNotice('');
    try {
      if(!canonicalProject) throw Error('Project chưa sẵn sàng để xuất.');
      const json=serializeProjectV2({project:canonicalProject,media:persistedMedia});
      // IA-03: never export a file the App would refuse to import. Byte accounting uses
      // the Blob's UTF-8 size (never string length); if the canonical pretty form exceeds
      // the import limit, fall back to the canonically equal compact form of the same
      // document — no fields are dropped, no lyrics are truncated. If even the compact
      // form exceeds the limit, fail honestly without downloading an unusable file.
      let blob=new Blob([json],{type:'application/json'});
      if(blob.size>MAX_PROJECT_FILE_BYTES){
        blob=new Blob([JSON.stringify(JSON.parse(json))],{type:'application/json'});
        if(blob.size>MAX_PROJECT_FILE_BYTES)throw Error('Project vượt quá giới hạn 1 MiB nên không thể xuất file an toàn.');
      }
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');a.href=url;a.download='remain-studio-project-v2.json';a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
      setNotice('Đã xuất project V2 (.json). File chỉ chứa metadata; khi mở lại, hãy chọn lại nhạc và video từ máy.');
    } catch(e){setError(errText(e));}
  }
  // Task 6A.3-A: canonical V2 project-file import. `parseAnyProjectFile` is the single
  // version-aware loader — a version-1 file goes through the existing one-way migration,
  // and the whole candidate is validated before any state is replaced. A rejected file
  // leaves the current project, media, sources and history untouched and triggers no
  // persistence write. An accepted one replaces the document through the same coherent
  // boundary a session restore uses, keeping the writer's CAS baseline: a writeId is never
  // read out of the file, and outstanding probes/file reads are invalidated so they cannot
  // republish media from the replaced document.
  async function loadProjectV2(file:File) {
    if(!V2_PROJECT_FILE_IO_ENABLED||storageOperation.current)return;
    // IA-01: this read owns the document only until a newer operation takes over. The
    // generation is captured before the asynchronous read; a release that lands after a
    // reset, restart, session apply or newer import is stale — it neither applies nor
    // publishes an obsolete error.
    const generation=projectGeneration.current;
    setError('');
    ++pendingFileReads.current;
    let result:ReturnType<typeof parseAnyProjectFile>;
    try {
      if(file.size>MAX_PROJECT_FILE_BYTES) throw Error('File project tối đa 1 MiB.');
      result=parseAnyProjectFile(await file.text());
    } catch(e){
      --pendingFileReads.current;
      if(generation===projectGeneration.current)setError(errText(e));
      return;
    }
    if(generation!==projectGeneration.current){--pendingFileReads.current;return;}
    try {
      const loaded=result.project;
      invalidateSessionWork();
      // Tri-state verbatim: absent stays absent, null stays an explicit removal, a string
      // stays the recorded filename. A JSON file owns no media, so both local Files are
      // detached and the existing missing-media controls report what must be relinked.
      setExpectedMedia({audio:loaded.media.audio,video:loaded.media.video});
      setLegacyTiming({length:loaded.durationInFrames,videoLength:loaded.videoDurationInFrames});
      edit({type:'v2',action:{type:'reset',project:loaded},sources:{}});
      setDraft(cuesToLrc(loaded.cues));
      if(loaded.renderRange){setRenderMode('range');setRangeStart(String(loaded.renderRange.startFrame/FPS));setRangeEnd(String(loaded.renderRange.endFrame/FPS));}
      else {setRenderMode('all');setRangeStart('0');setRangeEnd(null);}
      setLocalMedia('audio',null,false);setLocalMedia('video',null,false);
      // A render job can never belong to a replaced document.
      forgetJobIdV2();
      resetPlayhead();setFollowing(true);
      // IA-02: an accepted project file establishes a replacement ownership boundary.
      // The intent rides the existing serialized writer — no second writer, no conflict
      // bypass — so it survives pending-write coalescing and an in-flight ordinary save.
      // F1: the import owns the intent under the generation this apply established
      // (invalidateSessionWork above bumped it); a writer operation spends only the
      // token it captured, so a newer import's intent is never consumed by an earlier
      // completion.
      writer.current.replacement=projectGeneration.current;
      requestSave();
      setNotice([
        `Đã nạp ${file.name}.`,
        result.migrated?'File V1 đã được chuyển sang định dạng V2.':null,
        result.warnings.length?result.warnings.join(' · '):null,
        loaded.media.audio||loaded.media.video?'Hãy chọn lại nhạc và video từ máy.':null,
      ].filter(Boolean).join(' '));
    } finally {--pendingFileReads.current;}
  }
  const showRenderJob=useEffectEvent((job:RenderJobResponse)=>{
    setRenderJob({phase:job.phase,progress:job.progress,renderedFrames:job.renderedFrames??null,
      totalFrames:job.totalFrames??null,etaMs:job.etaMs});
  });
  // A render is a server-side job: POST only hands back an id, the client then
  // watches that id until it settles and downloads the video from the job.
  const watchRenderJob=useEffectEvent((id:string)=>new Promise<RenderJobResponse>((resolve,reject)=>{
    watchingJobId.current=id;
    let stopped=false;
    let pollSeq=0;
    let appliedSeq=0;
    const stop=()=>{
      stopped=true;
      window.clearInterval(interval);
      if(stopWatch.current===stop)stopWatch.current=null;
      if(watchingJobId.current===id)watchingJobId.current=null;
    };
    stopWatch.current=stop;
    const isOwner=()=>!stopped && activeJobId.current===id && watchingJobId.current===id;
    const tick=async()=>{
      if(!isOwner()){stop();return;}
      const seq=++pollSeq;
      try {
        const response=await fetch(`/api/render/jobs/${id}`,{cache:'no-store'});
        if(!isOwner()||seq<appliedSeq)return;
        if(response.status===404){appliedSeq=seq;stop();reject(Error('Render đã mất vì Studio khởi động lại. Hãy xuất lại.'));return;}
        if(!response.ok)return;
        const job:RenderJobResponse=await response.json();
        if(!isOwner()||seq<appliedSeq)return;
        appliedSeq=seq;
        showRenderJob(job);
        if(job.status!=='running'){stop();resolve(job);}
      } catch {
        // A dropped poll is retried on the next tick; the job keeps running either way.
      }
    };
    const interval=window.setInterval(tick,700);
    void tick();
  }));
  // Task 6A.3-B.3 (R07): an unmount/reload mid-render ends polling cleanly —
  // the stored job id is deliberately NOT forgotten, because the server job is
  // still running and the next boot must be able to reattach to it.
  useEffect(()=>()=>{stopWatch.current?.();},[]);
  function cancelRender() {
    const id=watchingJobId.current;
    if(id){
      void fetch(`/api/render/jobs/${id}/cancel`,{method:'POST'})
        .then(response=>{if(!response.ok && watchingJobId.current===id)setError('Không huỷ được render.');})
        .catch(()=>{if(watchingJobId.current===id)setError('Không huỷ được render.');});
      return;
    }
    if(activeJobId.current)return;
    // While the project is still being uploaded there is no job id yet, so the
    // only thing that can be stopped is the request itself.
    uploadAbort.current?.abort();
  }
  async function exportClip() {
    if(!V1_LEGACY_UI_ENABLED)return;
    if (busy || uploadAbort.current || rangeError || !canExport) return;
    setError('');setExportError('');setNotice('');setBusy(true);
    setRenderJob({phase:'upload',progress:0,renderedFrames:null,totalFrames:null,etaMs:null});
    const upload=new AbortController();
    uploadAbort.current=upload;
    try {
      const data=new FormData();
      const exportProject=videoMode?{...project,cues,durationInFrames:storedLengthFrames({length,cues})}:!webMatch&&cues.some(line=>line.timing)?{...project,cues}:project;
      data.set('project',JSON.stringify(validateProject({...exportProject,renderRange})));
      if(audio)data.set('audio',audio.file);
      if(videoTrack) {
        for(const id of new Set(videoTrack.map(clip=>clip.mediaId)))data.set(`clip-${id}`,sources[id].file);
      } else if(video)data.set('video',video.file);
      if(gpuExport)data.set('gpu','1');
      const started=await fetch('/api/render',{method:'POST',body:data,signal:upload.signal});
      if(!started.ok){const body=await started.json().catch(()=>({}));throw Error(body.error || `Không gửi được project (HTTP ${started.status}).`);}
      const {jobId}=await started.json();
      activeJobId.current=jobId;
      // The id is the only handle to a render that outlives this page.
      rememberJobIdV2(jobId);
      setExportOpen(false);
      const finished=await watchRenderJob(jobId);
      if(finished.status==='cancelled'){setError('');setNotice('Đã huỷ render.');return;}
      if(finished.status!=='done')throw Error(finished.error || 'Không xuất được video.');
      await downloadJobFile(jobId);
      setError('');setNotice('Đã xuất MP4.');
    } catch(e){
      if(upload.signal.aborted)setExportError('Đã huỷ trước khi render bắt đầu.');
      else if(activeJobId.current)setError(errText(e));
      else setExportError(errText(e));
    }
    finally {watchingJobId.current=null;activeJobId.current=null;forgetJobIdV2();uploadAbort.current=null;setRenderJob(null);setBusy(false);}
  }

  // Task 6A.3-B.2: native V2 export. The request is derived from one immutable B.1
  // snapshot of the committed document and its bindings, captured synchronously at
  // the confirmed export boundary; later editor mutations or media swaps cannot
  // retarget the captured bytes. Job ownership stays with this flow: later
  // edits/imports/resets never touch activeJobId or re-issue the watch, and the
  // finally block clears ownership before a new flow can start.
  async function exportClipV2() {
    if(!V2_MP4_EXPORT_ENABLED||!canonicalProject)return;
    if(exportBusy.current)return;
    if(busy||uploadAbort.current||rangeError||!canExport)return;
    setError('');setExportError('');setNotice('');
    const upload=new AbortController();
    exportBusy.current=true;
    uploadAbort.current=upload;
    setBusy(true);
    setRenderJob({phase:'upload',progress:0,renderedFrames:null,totalFrames:null,etaMs:null});
    try {
      // Full duration explicitly (null deletes renderRange); never undefined, which
      // would inherit the committed selection instead of the dialog's choice.
      const exportRange=renderMode==='range'&&renderRange?renderRange:null;
      const snapshot=prepareExportSnapshot({
        project:canonicalProject,
        sessionContent,
        projectGeneration:exportCaptureGeneration.current,
        pendingFileReads:pendingFileReads.current,
        bindings:{
          project:canonicalProject,
          sessionContent,
          committedGeneration:committedExportGeneration.current===renderedExportGeneration?renderedExportGeneration:-1,
          expectedMedia,
          audio:audio?exportBoundFile(audio):null,
          video:video?exportBoundFile(video):null,
          sources:exportBoundSources(sources),
        },
        exportRange,
        gpu:gpuExport,
      });
      const started=await fetch('/api/render',{method:'POST',body:buildRenderRequest(snapshot),signal:upload.signal});
      if(!started.ok){const body=await started.json().catch(()=>({}));throw Error(body.error || `Không gửi được project (HTTP ${started.status}).`);}
      const {jobId}=await started.json();
      activeJobId.current=jobId;
      // The id is the only handle to a render that outlives this page. After a
      // reload, B.3 restoration reattaches to it via the stored id — it never
      // re-submits the project.
      rememberJobIdV2(jobId);
      setExportOpen(false);
      const finished=await watchRenderJob(jobId);
      if(finished.status==='cancelled'){setError('');setNotice('Đã huỷ render.');return;}
      if(finished.status!=='done')throw Error(finished.error || 'Không xuất được video.');
      await downloadJobFile(jobId,exportRange?'remain-studio-segment.mp4':'remain-studio.mp4');
      setError('');setNotice('Đã xuất MP4.');
    } catch(e){
      if(upload.signal.aborted)setExportError('Đã huỷ trước khi render bắt đầu.');
      else if(activeJobId.current)setError(errText(e));
      else setExportError(errText(e));
    }
    finally {exportBusy.current=false;watchingJobId.current=null;activeJobId.current=null;forgetJobIdV2();uploadAbort.current=null;setRenderJob(null);setBusy(false);}
  }

  const downloadJobFile=useEffectEvent(async (id:string,name?:string)=>{
    const file=await fetch(`/api/render/jobs/${id}/file`,{cache:'no-store'});
    if(!file.ok)throw Error('Không tải được video đã render.');
    const url=URL.createObjectURL(await file.blob());
    const a=document.createElement('a');a.href=url;a.download=name??(renderRange?'remain-studio-segment.mp4':'remain-studio.mp4');a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  });
  // Task 6A.3-B.3: a render that was still running when the page went away is
  // running on the server; the job id kept in sessionStorage is enough to pick
  // the bar back up and take the video once it lands. Restoration runs only
  // after a clean BOOTSTRAP_READY boot, validates the stored id before any
  // network request, and never re-submits the project — poll, cancel and
  // single-use file claim only.
  const resumeRenderJob=useEffectEvent(async (id:string)=>{
    if(!SAFE_JOB_ID.test(id)){forgetJobIdV2();return;}
    if(exportBusy.current)return;
    exportBusy.current=true;
    // The reattached id has to be the cancel target too: the button appears
    // because the job is busy, so it must be able to stop that job.
    activeJobId.current=id;
    setError('');setExportError('');setNotice('');
    setBusy(true);
    setExportOpen(false);
    setRenderJob({phase:'prepare',progress:0,renderedFrames:null,totalFrames:null,etaMs:null});
    try {
      const finished=await watchRenderJob(id);
      if(finished.status==='done'){await downloadJobFile(id);setError('');setNotice('Đã tải video của render đang chạy trước khi nạp lại trang.');}
      else if(finished.status==='cancelled'){setError('');setNotice('Render đã bị huỷ.');}
      else setError(finished.error || 'Render đã mất.');
    } catch(e){setError(errText(e));}
    finally {exportBusy.current=false;watchingJobId.current=null;activeJobId.current=null;forgetJobIdV2();setRenderJob(null);setBusy(false);}
  });

  // Task 6A.2: restores the authoritative V2 session. The stored document is the only
  // source of truth — the playback projection, perspective drafts and the transient
  // export-range inputs are never read back out of it.
  function invalidateSessionWork() {
    ++projectGeneration.current;
    ++exportCaptureGeneration.current;
    ++uploadSeq.current.audio;
    ++uploadSeq.current.video;
    setReadingClips(false);
    closePerspective();
    writer.current.pending=false;
    // A takeover (reset, restart, session apply) cancels a replacement intent that
    // has not committed yet: only an explicit project-file import owns the boundary.
    writer.current.replacement=0;
    window.clearTimeout(pendingAutosave.current);
  }
  const applySession=useEffectEvent((snapshot:V2Snapshot)=>{
    const loaded=parseProjectFileV2(snapshot.record.json);
    invalidateSessionWork();
    // Preserve the engine's tri-state: absent stays absent, null stays an
    // explicit removal, and a string stays the persisted filename (S09).
    setExpectedMedia({audio:loaded.media.audio, video:loaded.media.video});
    setLegacyTiming({length:loaded.durationInFrames,videoLength:loaded.videoDurationInFrames});
    const sources=Object.fromEntries(Object.entries(snapshot.clips).map(([id,entry])=>[id,restoreMedia(entry)]));
    edit({type:'v2',action:{type:'reset',project:loaded},sources});
    setDraft(cuesToLrc(loaded.cues));
    if(loaded.renderRange){setRenderMode('range');setRangeStart(String(loaded.renderRange.startFrame/FPS));setRangeEnd(String(loaded.renderRange.endFrame/FPS));}
    else {setRenderMode('all');setRangeStart('0');setRangeEnd(null);}
    restoredView.current=snapshot.record.view;
    // Step 3: the CAS baseline is the writeId the store actually holds, so the first
    // edit after a restore is rejected when another tab won the race in the meantime.
    lastSave.current={...lastSave.current,writeId:snapshot.writeId ?? null,
      key:persistenceKey(snapshot.record,snapshot.media,snapshot.clips)};
    // The layout effect only re-fits on a duration change, and a lyrics-only
    // session (or a clip of the same length) does not change it: bump the
    // effect so the saved zoom is applied now instead of on the next fit.
    setSessionApplied(applied=>applied+1);
    for (const kind of ['audio','video'] as const) {
      const entry=snapshot.media[kind];
      const usable=entry && entry.name===loaded.media[kind] && Number.isFinite(entry.seconds) && entry.seconds>=1/FPS;
      setLocalMedia(kind,usable?restoreMedia(entry):null,false);
    }
    resetPlayhead();setFollowing(true);
  });

  // One writer per mounted editor. A pending request is a wake-up, not a
  // captured snapshot: each pass reads the newest committed React render.
  function latchSessionConflict() {
    writer.current.conflict=true;
    writer.current.pending=false;
    window.clearTimeout(pendingAutosave.current);
    setSaveState('conflict');
  }
  const writeLatest=useEffectEvent(async ()=>{
    const db=sessionDb.current;
    const queue=writer.current;
    if(!db||!sessionReady||!persistEnabled||!canonicalProject||sessionRestoring.current||queue.conflict)return false;
    // IA-02: a pending replacement owns the boundary, so neither dedup may skip it —
    // an identical canonical import still has to retire the previous document's legacy
    // recovery candidates. The intent lives on this same serialized queue, so it
    // survives coalescing with a held or in-flight ordinary save.
    const replacement=queue.replacement;
    // F2: a replacement intent is only eligible against the render it was
    // enqueued for. While a newer generation has not been committed yet, this
    // closure still holds the previous document; defer without consuming the
    // intent so the ordinary autosave gate retries it against the committed
    // replacement, instead of retiring the previous document's legacy recovery
    // candidates against a stale snapshot.
    if(replacement&&committedGeneration.current!==projectGeneration.current)return false;
    if(!replacement&&lastSave.current.content===sessionContent&&!viewTouched.current)return true;
    const generation=projectGeneration.current;
    const record=buildSessionRecordV2({project:canonicalProject,length:canonicalProject.durationInFrames,media:persistedMedia,view,savedAt:Date.now()});
    const clips=Object.fromEntries(Object.entries(currentSources).map(([id,source])=>[id,storeMedia(source)]));
    // Track mode suppresses playback, not ownership. Null deletes the stored Blob.
    const media={audio:audio?storeMedia(audio):null,video:video?storeMedia(video):null};
    // Filename equality is insufficient; savedAt and UI-only state are not revisions.
    const key=persistenceKey(record,media,clips);
    if(!replacement&&key===lastSave.current.key){
      lastSave.current.content=sessionContent;
      setSaveState('idle');
      return true;
    }
    setSaveState('pending');
    const outcome=replacement
      ?await replaceProjectDocumentV2(db,{record,clips,media,expectedWriteId:lastSave.current.writeId})
      :await saveSessionV2(db,{record,clips,media,expectedWriteId:lastSave.current.writeId});
    // F1: the completing operation spends only the intent it captured — if a newer
    // import took ownership while this write was in flight, that newer intent stays
    // pending for the next drain pass. A throw keeps the intent pending so the next
    // drain retries the replacement instead of silently downgrading it to an ordinary
    // save that would leave the previous document's legacy recovery eligible.
    if(replacement&&queue.replacement===replacement)queue.replacement=0;
    if(!outcome.committed){
      latchSessionConflict();
      return false;
    }
    // Even a pre-reset transaction can commit. Its ID and key track durable storage,
    // but its timestamp, content token and warnings do not belong to the reset.
    lastSave.current={...lastSave.current,writeId:outcome.writeId,key};
    if(generation!==projectGeneration.current)return false;
    lastSave.current.content=sessionContent;
    setSessionSavedAt(outcome.record.savedAt);
    setSessionQuota(outcome.quotaExceeded);
    setSaveState('idle');
    return true;
  });
  const persistSession=useEffectEvent(()=>{
    const queue=writer.current;
    if(queue.conflict||sessionRestoring.current)return Promise.resolve(false);
    queue.pending=true;
    // Lifecycle work can await the same drain used by ordinary autosave; no parallel writer.
    queue.running ??= (async ()=>{
      let settled=false;
      try {
        while(queue.pending&&!queue.conflict){
          queue.pending=false;
          try {settled=await writeLatest();}
          catch {settled=false;setSaveState('failed');}
        }
        return settled&&!queue.conflict;
      } finally {queue.running=null;}
    })();
    return queue.running;
  });

  function resetEditor(mode:'demo'|'video') {
    invalidateSessionWork();
    viewTouched.current=false;
    setLegacyTiming(null);
    forgetJobIdV2();
    setSessionSavedAt(null);setSessionQuota(false);
    edit({type:'v2',action:{type:'reset',project:demoV2(mode==='video')},sources:{}});
    setDraft(mode==='video'?'':sample);
    setRenderMode('all');setRangeStart('0');setRangeEnd(null);
    setExpectedMedia({audio:null,video:null});
    setLocalMedia('audio',null,false);setLocalMedia('video',null,false);
    resetPlayhead();setFollowing(true);
    restoredView.current=null;
    timelineFitted.current=true;
    setView(createView(DEMO_SECONDS,trackWidth()));
    if(mode==='video')setInspectorTab('media');
    setError('');
  }
  function restartSession(mode:'demo'|'video'='demo') {
    if(!sessionDb.current||storageOperation.current||bootstrapState!==BOOTSTRAP_READY)return;
    if(mode==='video'&&(undoable||videoTrack?.length||audio||video||missingMedia)&&!window.confirm('Tạo project video mới và thay phiên hiện tại? Bản tự lưu V2 đang giữ sẽ bị thay thế.'))return;
    // Reset only the V2 editor/session. The ordinary writer keeps its CAS baseline;
    // terminal migration markers and the legacy database are never touched.
    resetEditor(mode);
    requestSave();
    setNotice(mode==='video'?'Thêm clip để bắt đầu project video.':'Project mẫu đang mở.');
  }

  const persistLayout=(prefs:LayoutPrefs)=>{
    layoutPrefsRef.current=prefs;
    writeStoredLayoutPrefs(window.localStorage,prefs);
  };
  // Panel ids carry a workspace- prefix (the bare id "timeline" would collide
  // with the ruler slider), so layout payloads are remapped onto prefs keys.
  const verticalPrefsFrom=(source:Layout,fallback:LayoutPrefs['vertical']):LayoutPrefs['vertical']=>({
    upper:source['workspace-upper'] ?? fallback.upper,
    timeline:source['workspace-timeline'] ?? fallback.timeline,
  });
  const horizontalPrefsFrom=(source:Layout,fallback:LayoutPrefs['horizontal']):LayoutPrefs['horizontal']=>({
    library:source['workspace-library'] ?? fallback.library,
    preview:source['workspace-preview'] ?? fallback.preview,
    inspector:source['workspace-inspector'] ?? fallback.inspector,
  });
  // onLayoutChanged fires on pointer release / keyboard / imperative changes —
  // never per drag frame — so persistence is naturally write-throttled.
  const saveVerticalLayout=useEffectEvent((layout:Layout,meta:LayoutChangedMeta)=>{
    if (!meta.isUserInteraction) return;
    // requestedLayout carries the user's intent before constraint clamping.
    const source=meta.requestedLayout ?? layout;
    const {prefs}=parseLayoutPrefs({version:LAYOUT_PREFS_VERSION,libraryCollapsed:libraryCollapsedRef.current,vertical:verticalPrefsFrom(source,layoutPrefsRef.current.vertical),horizontal:layoutPrefsRef.current.horizontal});
    persistLayout(prefs);
  });
  const saveHorizontalLayout=useEffectEvent((layout:Layout,meta:LayoutChangedMeta)=>{
    if (!meta.isUserInteraction) return;
    const source=meta.requestedLayout ?? layout;
    // A collapsed panel reports its collapsedSize (44px ≈ a few percent), not 0,
    // so trust the panel's own collapsed state; the requested size is a fallback.
    const collapsed=libraryPanelRef.current?.isCollapsed() ?? (source['workspace-library'] ?? 100)<1;
    if (collapsed) {
      // Dragged into (or still inside) the collapsed rail: remember the flag,
      // but keep the expanded sizes untouched so re-expanding is faithful.
      if (!libraryCollapsedRef.current) persistLayout({...layoutPrefsRef.current,libraryCollapsed:true});
      libraryCollapsedRef.current=true;
      setLibraryCollapsed(true);
      return;
    }
    if (libraryCollapsedRef.current) {
      // Dragged back out of the rail: sync the flag with the panel's real state.
      libraryCollapsedRef.current=false;
      setLibraryCollapsed(false);
    }
    const {prefs}=parseLayoutPrefs({version:LAYOUT_PREFS_VERSION,libraryCollapsed:libraryCollapsedRef.current,vertical:layoutPrefsRef.current.vertical,horizontal:horizontalPrefsFrom(source,layoutPrefsRef.current.horizontal)});
    persistLayout(prefs);
  });
  function toggleLibraryRail() {
    const next=!libraryCollapsedRef.current;
    libraryCollapsedRef.current=next;
    setLibraryCollapsed(next);
    if (next) libraryPanelRef.current?.collapse();
    else libraryPanelRef.current?.expand();
    persistLayout({...layoutPrefsRef.current,libraryCollapsed:next});
  }
  function resetLayout() {
    // UI-only reset: drop the stored prefs and restore defaults imperatively,
    // without remounting the zones (the Player keeps playing).
    try {window.localStorage.removeItem(LAYOUT_STORAGE_KEY);} catch {}
    const railCollapsed=!window.matchMedia('(min-width: 1024px)').matches;
    const prefs:LayoutPrefs={version:LAYOUT_PREFS_VERSION,libraryCollapsed:railCollapsed,vertical:{...DEFAULT_LAYOUT_PREFS.vertical},horizontal:{...DEFAULT_LAYOUT_PREFS.horizontal}};
    layoutPrefsRef.current=prefs;
    libraryCollapsedRef.current=railCollapsed;
    setLibraryCollapsed(railCollapsed);
    if (railCollapsed) libraryPanelRef.current?.collapse();
    else libraryPanelRef.current?.expand();
    verticalGroupRef.current?.setLayout({'workspace-upper':DEFAULT_LAYOUT_PREFS.vertical.upper,'workspace-timeline':DEFAULT_LAYOUT_PREFS.vertical.timeline});
    horizontalGroupRef.current?.setLayout({'workspace-library':DEFAULT_LAYOUT_PREFS.horizontal.library,'workspace-preview':DEFAULT_LAYOUT_PREFS.horizontal.preview,'workspace-inspector':DEFAULT_LAYOUT_PREFS.horizontal.inspector});
  }

  const tapFromKeyboard = useEffectEvent((e: KeyboardEvent) => {
    if (storageOperation.current || editorInert || exportOpen || inspectorTab!=='sync') return;
    const space=e.code==='Space';
    if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.ctrlKey || e.metaKey || (!space && e.key.toLowerCase()!=='t')) return;
    if (e.target instanceof HTMLElement) {
      const target=e.target;
      if (target.isContentEditable || target.closest('input, textarea, select, [role=tablist]')) return;
      if (target!==document.body && !target.closest('.sync-tab, .transport, .lyric-track')) return;
      // Keep Space activation for regular buttons, e.g. Export. During
      // playback Space taps even if the transport Play button retains focus.
      if (space && e.target.closest('select, a, button') && !e.target.closest('.words button') && !(player.current?.isPlaying() && e.target.closest('.play-toggle'))) return;
    }
    if (!cue || (!following && !selection)) return;
    e.preventDefault();
    tap();
  });
  const editorFromKeyboard = useEffectEvent((e: KeyboardEvent) => {
    if (storageOperation.current || editorInert || exportOpen || e.defaultPrevented || e.isComposing || e.repeat) return;
    const key = e.key.toLowerCase();
    const modifier = e.ctrlKey || e.metaKey;
    // Ctrl+Z typed in the lyrics field stays a text undo, not a cue undo.
    const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input:not([type=range]), textarea, select'));
    if (modifier && (key === 'z' || key === 'y')) {
      if (typing) return;
      if (key === 'y' && !e.shiftKey || key === 'z' && e.shiftKey) { if (redoable) { e.preventDefault(); edit({type:'redo'}); } }
      else if (key === 'z' && undoable) { e.preventDefault(); edit({type:'undo'}); }
      return;
    }
    if (modifier || e.altKey || typing) return;
    if (key === '+' || key === '=') { e.preventDefault(); zoomTimeline(1.4); }
    else if (key === '-') { e.preventDefault(); zoomTimeline(1 / 1.4); }
    else if (key === 'f') { e.preventDefault(); fitTimeline(); }
  });
  const zoomFromWheel = useEffectEvent((e: WheelEvent) => {
    if (storageOperation.current || editorInert || (!e.ctrlKey && !e.metaKey)) return;
    e.preventDefault();
    const el=timelineViewport.current;
    const rect=el?.getBoundingClientRect();
    const pointed=el && rect && e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom;
    zoomTimeline(e.deltaY < 0 ? 1.2 : 1 / 1.2, pointed ? xToTime(el.scrollLeft+e.clientX-rect.left,view) : time);
  });
  useEffect(() => {
    // The focused word button may disappear when the next line is shorter.
    const onKeyDown = (e: KeyboardEvent) => { tapFromKeyboard(e); editorFromKeyboard(e); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    const el = timelineSection.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => zoomFromWheel(e);
    // Ctrl/⌘ + wheel zooms the timeline around the cursor instead of the page.
    el.addEventListener('wheel', onWheel, {passive: false});
    return () => el.removeEventListener('wheel', onWheel);
    // The breakpoint switch swaps the timeline zone element, so rebind on it.
  }, [desktopWorkspace]);

  function requireStorageRecovery(message:string) {
    sessionDb.current?.close();
    sessionDb.current=null;
    setSessionReady(false);
    setBootstrapError(message);
    setBootstrapState(BOOTSTRAP_FAILED);
  }
  // Step 2: settle the session before anything can be written, so a reload never
  // overwrites the session it has not read yet and no demo save can clobber a
  // pending migration decision. Shared by startup and by the explicit retry.
  const runBootstrap=useEffectEvent(async (isCancelled:()=>boolean)=>{
    if(storageOperation.current)return;
    const recovering=bootstrapState===BOOTSTRAP_FAILED;
    storageOperation.current=true;
    sessionRestoring.current=true;
    try {
      const outcome=await bootstrapV2Session();
      if(isCancelled()){outcome.db.close();return;}
      sessionDb.current?.close();
      sessionDb.current=outcome.db;
      setBootstrapError('');
      setMigration(toMigrationNotice(outcome.migration));
      setHasLegacyBackup(outcome.hasBackup);
      if(recovering&&!outcome.snapshot){
        // A user explicitly reopened storage, which can now be empty. Adopt that
        // result as a full replacement (not permission to republish the old draft).
        resetEditor('demo');
        lastSave.current={...lastSave.current,writeId:null,key:''};
        setSessionApplied(applied=>applied+1);
        setSaveState('idle');
        setNotice(outcome.state===BOOTSTRAP_CONSENT?'':'Không còn phiên V2 đã lưu. Đang mở project mẫu.');
      }
      if(outcome.state===BOOTSTRAP_CONSENT){
        // Legacy data exists and the user has not decided: nothing is loaded into the
        // editor and neither database is written.
        sessionRestoring.current=false;
        setBootstrapState(BOOTSTRAP_CONSENT);
        return;
      }
      if(outcome.snapshot)applySession(outcome.snapshot);
      sessionRestoring.current=false;
      setBootstrapState(BOOTSTRAP_READY);
      setSessionReady(true);
      setSessionSavedAt(outcome.snapshot?.record.savedAt ?? null);
      // Task 6A.3-B.3: reattach an already-admitted job after a clean READY boot
      // only — never in LOADING/CONSENT/MIGRATING/FAILED, never while cancelled,
      // never while migration was declined. Restoration polls/cancels/claims the
      // stored job; it never posts a render. Invalid ids are cleared pre-network
      // with zero requests inside resumeRenderJob.
      if(V2_RENDER_JOB_RESTORATION_ENABLED&&!isCancelled()&&!migrationDeclined){
        const jobId=readJobIdV2();
        // `!==null` keeps an empty stored value in play so the validator clears it.
        if(jobId!==null)void resumeRenderJob(jobId);
      }
    } catch(error){
      sessionRestoring.current=false;
      if(!isCancelled()){
        // Step 2: a failed bootstrap keeps every autosave path disabled and preserves
        // the diagnostics for a safe retry instead of persisting a demo project.
        requireStorageRecovery(errText(error));
      }
    } finally {
      storageOperation.current=false;
    }
  });
  useEffect(()=>{
    let cancelled=false;
    void runBootstrap(()=>cancelled);
    return ()=>{cancelled=true;sessionDb.current?.close();sessionDb.current=null;};
  },[]);
  // Step 2: the legacy decision is explicit and reversible. Accepting runs the accepted
  // one-way migration; declining writes neither database and leaves persistence off.
  const acceptMigration=useEffectEvent(async ()=>{
    const db=sessionDb.current;
    if(!db||bootstrapState!==BOOTSTRAP_CONSENT||storageOperation.current||writer.current.conflict)return;
    storageOperation.current=true;
    setBootstrapState(BOOTSTRAP_MIGRATING);
    setError('');setNotice('');
    sessionRestoring.current=true;
    try {
      const result=await runV1Migration({v2Db:db});
      if(result.readbackFailed){
        requireStorageRecovery('Không xác minh được phiên sau khi chuyển V1. Hãy đọc lại phiên đã lưu.');
        return;
      }
      // Another tab may have already initialized V2 while consent was open.
      // A terminal marker is not evidence that the legacy project disappeared.
      if(!result.outcome.committed || (result.snapshot && result.outcome.writeId!==result.snapshot.writeId)){
        latchSessionConflict();
        setBootstrapState(BOOTSTRAP_CONSENT);
        return;
      }
      if(result.outcome.committed && result.outcome.writeId && !result.snapshot)throw Error('Không thể đọc lại project vừa chuyển.');
      if(result.snapshot)applySession(result.snapshot);
      setMigration(toMigrationNotice(result.migration));
      setHasLegacyBackup(result.hasBackup);
      sessionRestoring.current=false;
      setMigrationDeclined(false);
      setSessionReady(true);
      setBootstrapState(BOOTSTRAP_READY);
      setSessionSavedAt(result.snapshot?.record.savedAt ?? null);
      setNotice(result.outcome.status==='completed-metadata-only'
        ?'Đã chuyển project V1 sang V2. Một phần media chưa sao chép được — hãy chọn lại file.'
        :result.snapshot?'Đã chuyển project V1 sang V2. Dữ liệu V1 cũ được giữ nguyên để tra cứu.'
        :'Không còn project V1 để chuyển. Studio đang dùng project V2 hiện tại.');
    } catch(error){
      requireStorageRecovery(errText(error));
    } finally {
      sessionRestoring.current=false;
      storageOperation.current=false;
    }
  });
  const declineMigration=useEffectEvent(()=>{
    if(bootstrapState!==BOOTSTRAP_CONSENT)return;
    // Neither database is touched; the in-memory project stays editable but unsaved
    // until the user reconsiders or confirms a deliberate fresh start.
    setMigrationDeclined(true);
    setBootstrapState(BOOTSTRAP_READY);
    setNotice('Đã bỏ qua dữ liệu V1. Project V2 hiện tại chưa được tự lưu.');
  });
  const startFreshWithoutMigration=useEffectEvent(()=>{
    if(!sessionDb.current||!migrationDeclined||storageOperation.current||writer.current.conflict)return;
    if(!window.confirm('Bắt đầu lại với project V2 mới? Dữ liệu V1 cũ không được chuyển sang V2, và Studio sẽ tự lưu project V2 từ bây giờ.'))return;
    setMigrationDeclined(false);
    setBootstrapError('');
    setBootstrapState(BOOTSTRAP_READY);
    setSessionReady(true);
    restartSession();
  });
  const reconsiderMigration=useEffectEvent(()=>{
    setMigrationDeclined(false);
    setBootstrapState(BOOTSTRAP_CONSENT);
  });
  const retryMigration=useEffectEvent(async ()=>{
    const db=sessionDb.current;
    if(!db||!persistEnabled||!migration?.canRetryMediaCopy||storageOperation.current||writer.current.conflict)return;
    setNotice('');setError('');
    if(pendingFileReads.current){
      setError('Hãy đợi Studio đọc xong file trước khi thử sao chép lại media.');
      return;
    }
    storageOperation.current=true;
    setRetryingMedia(true);
    window.clearTimeout(pendingAutosave.current);
    try {
      // First drain the latest locally committed React edit (including a queued
      // debounce) through the R1 writer. Keep autosave enabled until it settles.
      const settled=await persistSession();
      if(writer.current.conflict)return;
      if(!settled){
        setError('Chưa thể sao chép lại media vì thay đổi hiện tại chưa được lưu. Hãy thử lại.');
        return;
      }
      const expectedRetryWriteId=lastSave.current.writeId;
      sessionRestoring.current=true;
      setBootstrapState(BOOTSTRAP_MIGRATING);
      const result=await runV1Migration({v2Db:db,allowMediaRetry:true,expectedRetryWriteId});
      if(result.readbackFailed){
        requireStorageRecovery(result.outcome.committed
          ?'Đã lưu kết quả sao chép media nhưng chưa đọc lại được. Hãy đọc lại phiên đã lưu.'
          :'Không xác minh được phiên sau khi thử sao chép media. Hãy đọc lại phiên đã lưu.');
        return;
      }
      const {outcome,snapshot,migration,hasBackup}=result;
      setBootstrapState(BOOTSTRAP_READY);
      const readWriteId=snapshot?.writeId ?? null;
      const ownedWriteId=outcome.committed?outcome.writeId:expectedRetryWriteId;
      if(readWriteId!==ownedWriteId || (outcome.status==='skipped-concurrent-winner' && outcome.existingWriteId!==undefined)){
        latchSessionConflict();
        return;
      }
      if(!outcome.committed||!outcome.verified||!snapshot){
        setError('Chưa sao chép lại được media V1. Những thay đổi đã tự lưu vẫn được giữ nguyên.');
        return;
      }
      applySession(snapshot);
      setMigration(toMigrationNotice(migration));
      setHasLegacyBackup(hasBackup);
      setSessionSavedAt(snapshot.record.savedAt);
      setSessionQuota(outcome.quotaExceeded===true);
      setNotice(outcome.status==='completed-metadata-only'
        ?'Vẫn còn media chưa sao chép được. Hãy chọn lại file cho các mục còn thiếu.'
        :snapshot.missingMedia.audio||snapshot.missingMedia.video||snapshot.missingMedia.clipIds.length
          ?'Đã hoàn tất thử khôi phục media V1. Hãy chọn lại những file còn thiếu.'
          :'Đã sao chép lại phần media V1 còn có thể khôi phục.');
    } catch{
      // A transaction can commit before its verification throws. Don't reopen
      // autosave with the previous ID until explicit recovery reads durable V2.
      requireStorageRecovery('Không xác minh được kết quả sao chép media V1. Hãy đọc lại phiên đã lưu.');
    } finally {
      sessionRestoring.current=false;
      storageOperation.current=false;
      setRetryingMedia(false);
    }
  });
  // Step 6: the archived legacy V1 project JSON is exported verbatim, and only when an
  // actual `legacy-v1-backup` record exists. It is a project-JSON backup, not a media
  // archive — the V1 blobs stay in the untouched legacy database.
  const exportLegacyBackup=useEffectEvent(async ()=>{
    const db=sessionDb.current;
    if(!db)return;
    try {
      const backup=await readLegacyV1Backup(db);
      if(!backup){setNotice('Không có bản sao lưu project V1 trong trình duyệt.');return;}
      const url=URL.createObjectURL(new Blob([backup.json],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='remain-studio-legacy-v1-backup.json';a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch {
      setNotice('Không đọc được bản sao lưu project V1.');
    }
  });
  useEffect(()=>{
    // Step 3: every autosave path funnels through here, so this single gate is what
    // keeps immediate media saves, debounced saves, delayed callbacks and the unload
    // flush disabled until bootstrap and the migration decision have settled.
    if(!sessionReady||!persistEnabled)return;
    const immediate=handledImmediateSave.current!==saveNow;
    handledImmediateSave.current=saveNow;
    if(lastSave.current.content===sessionContent)return;
    if(immediate){void persistSession();return;}
    pendingAutosave.current=window.setTimeout(()=>void persistSession(),500);
    return ()=>window.clearTimeout(pendingAutosave.current);
  },[sessionReady,persistEnabled,sessionContent,saveNow]);
  useEffect(()=>{
    // Zoom and scroll are not worth a write per drag, but they should not be lost
    // when the tab is closed or hidden.
    const flush=()=>{window.clearTimeout(pendingAutosave.current);void persistSession();};
    const onVisibility=()=>{if(document.visibilityState==='hidden')flush();};
    window.addEventListener('pagehide',flush);
    document.addEventListener('visibilitychange',onVisibility);
    return ()=>{window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',onVisibility);};
  },[]);

  // Phase 4 zone composition: the desktop panel tree and the mobile stacked
  // layout render the exact same zone nodes — only the shell around them differs.
  // Phase 5: the expanded zone is the real Library dock. The rail only applies to
  // the desktop panel tree; on mobile the dock renders as a stacked block (the
  // collapsed-by-default rail preference must not hide it from phone users).
  const libraryZone=libraryCollapsed&&desktopWorkspace ? (
    <div className="library library-rail">
      <Button type="button" variant="outline" size="icon-sm" aria-expanded={false} title="Mở rộng thư viện" aria-label="Mở rộng thư viện" onClick={toggleLibraryRail}><PanelLeftOpenIcon className="size-4"/></Button>
      <span className="library-rail-label" aria-hidden="true">Thư viện</span>
    </div>
  ) : (
    <LibraryDock
      category={libraryCategory}
      onCategoryChange={setLibraryCategory}
      onCollapse={desktopWorkspace?toggleLibraryRail:undefined}
      audio={audio&&{name:audio.file.name,seconds:audio.seconds}}
      video={video?{name:video.file.name,seconds:video.seconds}:null}
      expectedAudio={expectedMedia.audio}
      expectedVideo={expectedMedia.video}
      videoMode={videoMode}
      clips={videoTrack?.map(clip=>({id:clip.id,mediaId:clip.mediaId,name:clip.name,seconds:clip.sourceFrames/FPS,muted:clip.muted,missing:missingSources.has(clip.mediaId)}))??[]}
      readingClips={readingClips}
      missingAudio={missingAudio}
      missingLegacyVideo={missingBackground}
      onChooseMedia={(kind,file)=>void chooseMedia(kind,file)}
      onChooseClips={(files,relinkId)=>void chooseClips(files,relinkId)}
      onRemoveMedia={kind=>removeMedia(kind)}
      onRemoveClip={id=>commitTrack(clips=>removeClip(clips,id),lines=>removeCueAttachments(lines,id))}
      attachmentLabel={cue&&videoTrack&&videoTrack.length>0&&!webMatch?(cue.attachment?'Đưa về lời theo nhạc':'Gắn vào clip'):null}
      onToggleAttachment={()=>toggleAttachment(line)}
      cues={cues}
      selectedLine={!following&&selection?selection[0]:null}
      liveLine={liveLine}
      draft={draft}
      onDraftChange={setDraft}
      onApplyLyrics={applyLyrics}
      onChooseLrc={file=>void chooseLrc(file)}
      onPickLine={pickLine}
      sections={sections}
      showSections={showSections}
      onShowSectionsChange={setShowSections}
      onAddSection={addSection}
      onRemoveSection={start=>setSections(previous=>previous.filter(item=>item.start!==start))}
      onSeekSection={start=>seek(start*FPS)}
      effectPreset={style?style.templateId:effect.preset}
      templateCustomized={templateCustomized}
      onApplyTemplate={applyTemplate}
      typedEffects={style?{enabled:!webMatch,lineAvailable:Boolean(cueV2),apply:changeSlot}:undefined}
      sessionUnavailable={!persistEnabled}
      fileIOUnavailable={!V2_PROJECT_FILE_IO_ENABLED}
      hasLegacyBackup={hasLegacyBackup}
      onExportLegacyBackup={exportLegacyBackup}
      backgroundEffects={backgroundEffects??[]}
      backgroundsActive={timedBackgroundAvailable}
      onAddBackground={kind=>addBackground(kind,frame)}
      onRemoveBackground={id=>commitBackground((backgroundEffects??[]).filter(item=>item.id!==id))}
      onSeekBackground={startFrame=>seek(startFrame)}
      savedAt={saveState==='idle'?sessionSavedAt:null}
      quota={sessionQuota}
      desktop={desktopWorkspace}
      onResetLayout={resetLayout}
      onRestartSession={()=>restartSession()}
      onSaveProject={saveProjectV2}
      onLoadProject={file=>void loadProjectV2(file)}
    />
  );
  const viewerZone=(
    <section className="viewer" aria-label="Preview">
      <div className="section-bar"><h2>Preview</h2><span className="badge">{style?(style.templateId?TEMPLATE_LABELS[style.templateId].split(' · ')[0]:'Tùy chỉnh'):PRESET_LABELS[webMatch?'web-match':((visibleCues[liveLine] as Cue|undefined)?.effect ?? effect).preset].split(' · ')[0]}</span></div>
      <div className={'stage '+(wide?'wide':'tall')} ref={previewStage}>
        <div ref={stageRef} onPointerMove={moveDirectLyricDrag} onPointerUp={endDirectLyricDrag} onPointerCancel={e=>endDirectLyricDrag(e,true)} onLostPointerCapture={e=>endDirectLyricDrag(e,true)} style={{position:'relative',width:'100%',aspectRatio:`${project.width} / ${project.height}`}}>
          <Player ref={player} component={Scene} inputProps={inputProps} fps={FPS} durationInFrames={length} compositionWidth={project.width} compositionHeight={project.height} style={{width:'100%',height:'100%'}} controls={false} spaceKeyToPlayOrPause={false} acknowledgeRemotionLicense />
          {(missingLegacyVideo||spans.some(span=>span.startFrame<=frame&&frame<span.endFrame&&missingSources.has(span.mediaId)))&&<div role="status" style={{position:'absolute',top:8,left:8,background:'var(--control)',padding:'4px 8px'}}>Thiếu media</div>}
          {perspectiveCue&&perspectiveLine!==null&&!webMatch&&!playing&&<PerspectiveEditor key={perspectiveLine} focusOnlyMove={inspectorTab!=='effects'} corners={perspectiveCue.perspective?.corners ?? defaultLyricCorners()} onChange={setPerspectiveDraft} onCommit={corners=>updatePerspective(perspectiveLine,corners)}/>}
        </div>
      </div>
      <div className="transport"><Button type="button" variant="outline" size="icon" onClick={()=>seek(0)} title="Về đầu clip" aria-label="Về đầu clip">⏮</Button><Button type="button" variant="outline" className="play-toggle" onClick={togglePlayback}>{playing?'Tạm dừng':'Phát'}</Button><output>{seconds(time)} <span>/ {seconds(duration)}</span></output></div>
      {aspectNeedsReview&&!webMatch&&<p className="hint" role="status">Tỷ lệ khung đã đổi. Kiểm tra lại vị trí chữ phối cảnh.</p>}
    </section>
  );
  const inspectorZone=(
    <aside className="inspector" aria-label="Nội dung project">
      <Tabs value={inspectorTab} onValueChange={tab=>{setInspectorTab(tab);if(tab!=='effects')closePerspective();}} activationMode="manual" className="inspector-tabs">
        <TabsList aria-label="Công cụ chỉnh sửa">
          <TabsTrigger value="sync">Canh từ</TabsTrigger>
          <TabsTrigger value="media">Media</TabsTrigger>
          <TabsTrigger value="lyrics">Lời</TabsTrigger>
          <TabsTrigger value="effects">Hiệu ứng</TabsTrigger>
          <TabsTrigger value="project">Project</TabsTrigger>
        </TabsList>
        <TabsContent value="sync" className="sync-tab" forceMount>
        <LyricSyncPanel panelRef={tapPanel} cues={cues} line={line} selectedWord={following?null:selection?.[1] ?? null}
          liveLine={liveLine} liveWord={liveWord} time={time} playing={playing} following={following}
          complete={!following && selection===null} canTap={canTap} targetText={targetWord?.text} canReplay={canReplay} onReplay={replayLine} onFollow={()=>setFollowing(true)}
          onMarkMode={enterMarkMode} onLine={pickLine} onWord={lockWord} onLineStart={editLineStart} onTap={tap}/>
        </TabsContent>
        <TabsContent value="media" forceMount>
        <section className="panel"><div className="section-bar"><h2>Media</h2><span className="subtle">Nhạc 25 MiB · Video 100 MiB</span></div>
          <label htmlFor="audio-file">Chọn nhạc từ máy</label><Input id="audio-file" type="file" accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void chooseMedia('audio',file);}}/>
          {audio && <div className="flex min-w-0 items-center justify-between gap-2.5"><span className="filename">{audio.file.name}</span><Button type="button" variant="outline" size="sm" onClick={()=>removeMedia('audio')}>Gỡ nhạc</Button></div>}
          {missingAudio&&<p className="hint">Thiếu nhạc: {expectedMedia.audio} <Button type="button" variant="outline" size="sm" onClick={()=>removeMedia('audio')}>Bỏ nhạc thiếu</Button></p>}
          {videoMode&&<><label htmlFor="video-clips-file">Thêm clip video</label><Input id="video-clips-file" type="file" multiple disabled={readingClips} accept="video/*,.mp4,.mov,.webm,.mkv" onChange={e=>{const files=Array.from(e.currentTarget.files ?? []);e.currentTarget.value='';void chooseClips(files);}}/>
          <p className="hint">{videoTrack.length} clip · tối đa 100 MiB video mỗi project. Có thể bật tiếng riêng cho từng clip.</p></>}
          {(!videoMode||expectedMedia.video)&&<>
          {videoMode&&<p className="hint">Video nền không phát khi dùng track video.</p>}
          <label htmlFor="video-file">Chọn video nền</label><Input id="video-file" type="file" accept="video/*,.mp4,.mov,.webm,.mkv" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void chooseMedia('video',file);}}/>
          {video && <div className="flex min-w-0 items-center justify-between gap-2.5"><span className="filename">{video.file.name}</span><Button type="button" variant="outline" size="sm" onClick={()=>removeMedia('video')}>Gỡ video</Button></div>}
          {missingBackground&&<p className="hint">Thiếu video: {expectedMedia.video} <Button type="button" variant="outline" size="sm" onClick={()=>removeMedia('video')}>Bỏ video thiếu</Button></p>}
          {!videoMode&&video && <p className="hint">{audio?'Nhạc riêng thay âm thanh gốc của video.':'Đang dùng âm thanh gốc của video.'}</p>}</>}
        </section>
        </TabsContent>
        <TabsContent value="lyrics" forceMount>
        <section className="panel"><div className="section-bar"><h2>Lời</h2><label className="filebutton">Nhập .LRC<input type="file" accept=".lrc,text/plain" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void chooseLrc(file);}}/></label></div>
          <form onSubmit={applyLyrics}><label htmlFor="lyrics">Dán lời, mỗi câu một dòng, hoặc dán LRC</label><Textarea id="lyrics" className="field-sizing-fixed" rows={5} maxLength={16000} value={draft} onChange={e=>setDraft(e.target.value)}/><Button type="submit" variant="outline">Áp dụng lời</Button></form>
        </section>
        </TabsContent>
        <TabsContent value="effects" forceMount>
        {cue&&!webMatch&&<section className="panel" aria-label="Phối cảnh dòng chữ">
          <div className="section-bar"><h2>Phối cảnh</h2><span className="subtle">Dòng {line+1}</span></div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={()=>perspectiveLine===line?closePerspective():openPerspective(line)}>{perspectiveLine===line?'Xong căn chữ':'Căn phối cảnh dòng'}</Button>
            {cue.perspective&&<Button type="button" variant="outline" onClick={()=>{setPerspectiveDraft(null);updatePerspective(line);}}>Đặt lại phối cảnh</Button>}
            {videoTrack&&videoTrack.length>0&&<Button type="button" variant="outline" onClick={()=>toggleAttachment(line)}>{cue.attachment?'Đưa về lời theo nhạc':'Gắn vào clip'}</Button>}
          </div>
          {cue.attachment&&<span className="hint">{firstSceneFrame(cue)?'Dòng này bám cảnh.':'Dòng này đang nằm ngoài đoạn clip giữ lại.'}</span>}
        </section>}
        {style?<EffectsPanelV2 style={style} resolved={resolvedCue} lineOverride={cueV2?.styleOverride} lineLabel={cueV2?`Dòng ${line+1}: ${cueV2.text}`:undefined}
          hook={cueV2?.hook} onToggleHook={toggleHook} emphasisWord={emphasisWord?.text} emphasized={emphasisWord?.emphasis===true} onEmphasis={toggleEmphasis}
          onStyle={(patch,scope)=>scope==='project'?editV2({type:'updateProjectStyle',patch}):editV2({type:'updateCueStyleOverride',cueIndex:line,patch})}
          onProjectMeta={patch=>editV2({type:'updateProjectStyle',patch})}
          onFlowParticipation={value=>value==='inherit'
            ?editV2({type:'resetCueOverridePath',cueIndex:line,path:['flowParticipation']})
            :editV2({type:'updateCueStyleOverride',cueIndex:line,patch:{flowParticipation:value}})}
          onSlotParams={(slot,value,scope)=>scope==='project'
            ?editV2({type:'updateProjectStyle',patch:{effects:{[slot]:value}}})
            :editV2({type:'updateCueStyleOverride',cueIndex:line,patch:{effects:{[slot]:value}}})}
          templateCustomized={templateCustomized} onApplyTemplate={applyTemplate} onResetTemplate={()=>editV2({type:'resetProjectToTemplate'})}
          onStage={id=>changeSlot('stage',id,'project')} onProjectEffect={(slot,id)=>changeSlot(slot,id,'project')} onLineEffect={(slot,id)=>changeSlot(slot,id,'line')}
          onProjectHookEntrance={id=>changeSlot('entrance',id==='default'?'fallback':id,'project',true)} onLineHookEntrance={id=>changeSlot('entrance',id,'line',true)}
          onResetLine={()=>editV2({type:'resetCueStyle',cueIndex:line})} sections={sections} showSections={showSections} onShowSections={setShowSections}
          time={time} onAddSection={addSection} onRemoveSection={start=>setSections(previous=>previous.filter(s=>s.start!==start))} onSeekSection={start=>seek(start*FPS)}/>
        :<EffectsPanel effect={effect} lineLabel={cue?`Dòng ${line+1}: ${cue.text}`:undefined} lineEffect={legacyCue?.effect} lineMotion={legacyCue?.motion} onMotion={editMotion}
          onChange={editEffect} onResetLine={resetLineEffect} hook={cue?.hook} onToggleHook={toggleHook} emphasisWord={emphasisWord?.text} emphasized={emphasisWord?.emphasis===true} onEmphasis={toggleEmphasis}
          sections={sections} showSections={showSections} onShowSections={setShowSections} time={time} onAddSection={addSection}
          onRemoveSection={start=>setSections(previous=>previous.filter(s=>s.start!==start))} onSeekSection={start=>seek(start*FPS)}/>}
        </TabsContent>
        <TabsContent value="project" forceMount>
        <section className="panel"><div className="section-bar"><h2>Project</h2><span className="subtle">{saveState==='idle'&&sessionSavedAt?`đã tự lưu lúc ${new Date(sessionSavedAt).toLocaleTimeString('vi-VN')}`:'chưa tự lưu'}</span></div>
          {!V1_LEGACY_UI_ENABLED?<>
          <div className="flex flex-wrap items-center gap-2">{V2_PROJECT_FILE_IO_ENABLED&&<><Button type="button" variant="outline" onClick={saveProjectV2}>Lưu project</Button><label className="filebutton">Nạp project<input id="project-file" type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void loadProjectV2(file);}}/></label></>}<Button type="button" variant="outline" onClick={()=>restartSession()}>Bắt đầu lại</Button>{desktopWorkspace&&<Button type="button" variant="outline" onClick={resetLayout} title="Khôi phục kích thước panel mặc định">Đặt lại bố cục</Button>}</div>
          <p className="hint">Studio tự lưu project V2 cùng nhạc và video trong trình duyệt; reload trang không mất project.</p>
          <p className="hint">{V2_PROJECT_FILE_IO_ENABLED?'File .json V2 để dành hoặc chuyển máy; nó không chứa nhạc và video, và file V1 được chuyển sang V2 khi nạp.':'Chưa hỗ trợ tải/xuất file project — tính năng này sẽ có ở Task 6A.3.'}</p>
          {sessionQuota && <p className="error" role="status">{QUOTA_NOTICE_V2}</p>}
          </>:<>
          <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" onClick={saveProject}>Lưu project</Button><label className="filebutton">Nạp project<input id="project-file" type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void loadProject(file);}}/></label><Button type="button" variant="outline" onClick={()=>restartSession()}>Bắt đầu lại</Button>{desktopWorkspace&&<Button type="button" variant="outline" onClick={resetLayout} title="Khôi phục kích thước panel mặc định">Đặt lại bố cục</Button>}</div>
          <p className="hint">Studio tự lưu lời, mốc từ, khổ khung, phạm vi xuất, zoom cùng nhạc và video trong trình duyệt. Reload trang không mất project.</p>
          <p className="hint">File .json để dành hoặc chuyển máy; nó không chứa nhạc và video.</p>
          </>}
          {v2&&<div className="flex flex-wrap gap-2" aria-label="Phạm vi xuất trong bộ nhớ">
            <span className="hint">{playableRange?`${seconds(playableRange.startFrame/FPS)} – ${seconds(playableRange.endFrame/FPS)}`:'Toàn bộ timeline'}{selectedRange&&selectedRange.endFrame>length?' · Giới hạn theo media hiện tại':''}</span>
            <Button type="button" variant="outline" disabled={frame>=(playableRange?.endFrame ?? length)} onClick={()=>editV2({type:'commit',renderRange:{startFrame:frame,endFrame:playableRange?.endFrame ?? length},durationInFrames:Math.max(v2.durationInFrames,length)})}>Lấy mốc đầu</Button>
            <Button type="button" variant="outline" disabled={frame<(playableRange?.startFrame ?? 0)} onClick={()=>editV2({type:'commit',renderRange:{startFrame:playableRange?.startFrame ?? 0,endFrame:frame+1},durationInFrames:Math.max(v2.durationInFrames,length)})}>Lấy mốc cuối</Button>
            <Button type="button" variant="outline" disabled={!v2.renderRange} onClick={()=>editV2({type:'commit',renderRange:null})}>Xóa phạm vi</Button>
          </div>}
        </section>
        </TabsContent>
      </Tabs>
    </aside>
  );
  const timelineZone=(
    <section className="timeline" ref={timelineSection} aria-label="Timeline">
      <div className="section-bar"><h2>Timeline</h2><div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" variant="outline" size="sm" disabled={!undoable} onClick={undo} title="Hoàn tác (Ctrl+Z)">Hoàn tác</Button>
        <Button type="button" variant="outline" size="sm" disabled={!redoable} onClick={redo} title="Làm lại (Ctrl+Shift+Z)">Làm lại</Button>
        <Button type="button" variant="outline" size="sm" disabled={following || !cue || cues.length>=1000} onClick={splitSelectedCue} title="Chọn dòng, đặt playhead trước từ rồi tách">Tách tại từ kế tiếp</Button>
        <label className="timeline-snap"><input type="checkbox" checked={snapEnabled} onChange={e=>setSnapEnabled(e.target.checked)}/>Bắt dính mốc</label>
        <Button type="button" variant="outline" size="sm" onClick={()=>zoomTimeline(1/1.4)} aria-label="Thu nhỏ timeline" title="Thu nhỏ (-)">−</Button>
        <Button type="button" variant="outline" size="sm" onClick={()=>zoomTimeline(1.4)} aria-label="Phóng to timeline" title="Phóng to (+)">+</Button>
        <Button type="button" variant="outline" size="sm" onClick={()=>fitTimeline()} title="Vừa khung (F)">Vừa khung</Button>
        <span className="subtle">{seconds(time)} / {seconds(duration)} · {FPS} fps</span></div></div>
      {!webMatch&&backgroundEffects===undefined&&<div className="flex items-center gap-2"><span className="hint">Project này đang giữ nền tự động cũ. Thêm hiệu ứng lên timeline để chỉnh riêng.</span><Button type="button" variant="outline" size="sm" onClick={()=>commitBackground([])}>Tắt nền tự động</Button></div>}
      <TimelineTracks backgroundEffectEdits={timedBackgroundAvailable?{effects:backgroundEffects ?? [],onAdd:addBackground,onUpdate:updateBackground,onDelete:id=>commitBackground((backgroundEffects ?? []).filter(item=>item.id!==id))}:undefined} viewport={timelineViewport} viewportWidth={timelineWidth} view={view} length={length} frame={frame}
        lyricBlockEditing={!webMatch} cues={visibleCues} allCues={cues} liveLine={liveLine} selectedLine={!following && selection ? line : null} snapEnabled={snapEnabled}
        video={video ? {name:video.file.name,seconds:(videoLength ?? 0)/FPS}:missingLegacyVideo&&videoLength?{name:`Thiếu media: ${expectedMedia.video}`,seconds:videoLength/FPS}:null} audio={audio && {name:audio.file.name,seconds:audio.seconds,src:audio.src}}
        videoEdits={videoTrack?{clips:videoTrack,missing:missingSources,onMove:(id,toIndex)=>commitTrack(clips=>moveClip(clips,id,toIndex)),onTrim:(id,inFrame,outFrame)=>commitTrack(clips=>trimClip(clips,id,inFrame,outFrame)),onSplit:(id,timelineFrame)=>{const newId=createClipId();commitTrack(clips=>splitClip(clips,id,timelineFrame,newId),lines=>splitCueAttachments(lines,id,newId));},onDelete:id=>commitTrack(clips=>removeClip(clips,id),lines=>removeCueAttachments(lines,id)),onMute:(id,muted)=>commitTrack(clips=>muteClip(clips,id,muted)),onRelink:(id,file)=>void chooseClips([file],id)}:undefined}
        onScroll={scrollTimeline} onSeek={seek} onPickCue={pickTimelineCue} onCommit={next=>edit({type:'commit',cues:next})}/>
    </section>
  );

  return <div className="studio" data-bootstrap={bootstrapState} data-migration={migrationDeclined?'declined':(migration?.status ?? 'none')}>
    <header className="topbar" inert={editorInert}>
      <div className="identity"><span className="mark" aria-hidden="true">R</span><div><h1>Remain Studio</h1><span>VIDEO CHỮ CHUYỂN ĐỘNG</span></div></div>
      <div className="toolbar min-w-0 flex-wrap justify-end"><Button type="button" variant="outline" disabled={busy||bootstrapState!==BOOTSTRAP_READY} onClick={()=>restartSession('video')}>Project video mới</Button><label>Khung hình<select value={wide?'wide':'tall'} onChange={e=>setWide(e.target.value==='wide')}><option value="tall">9:16 · Dọc</option><option value="wide">16:9 · Ngang</option></select></label>
      {!V2_MP4_EXPORT_ENABLED?<span className="hint">Chưa hỗ trợ xuất MP4.</span>:<Dialog open={exportOpen} onOpenChange={open=>{
        if (busy) return;
        setExportError('');
        setExportOpen(open);
      }}>
        <DialogTrigger asChild>
          <Button type="button" className="w-36 px-3 font-semibold min-[781px]:px-4" disabled={busy}>
            {busy?'Đang render…':'Xuất MP4'}
          </Button>
        </DialogTrigger>
        <DialogContent onCloseAutoFocus={event=>{
          // "Huỷ render" mounts only while a job runs, so hijack focus onto it
          // exactly then (dialog closed mid-render); when idle, let Radix
          // restore focus to the export trigger instead of stranding it.
          if (busy && cancelRenderButton.current) {
            event.preventDefault();
            cancelRenderButton.current.focus();
          }
        }}>
          <div>
            <DialogTitle className="text-lg font-semibold">Thiết lập xuất video</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">MP4 / H.264</DialogDescription>
          </div>
          <form className="grid min-w-0 gap-4" noValidate onSubmit={event=>{event.preventDefault();void exportClipV2();}}>
            <fieldset disabled={busy} className="m-0 grid min-w-0 gap-3 border-0 p-0">
              <label className="grid gap-1 text-sm">Phạm vi xuất
                <NativeSelect value={renderMode} onChange={e=>setRenderMode(e.target.value==='range'?'range':'all')}>
                  <option value="all">Toàn bộ timeline</option><option value="range">Một đoạn</option>
                </NativeSelect>
              </label>
              {renderMode==='range' && <div className="grid gap-3 min-[480px]:grid-cols-2">
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                  <label className="grid min-w-0 gap-1 text-sm">Bắt đầu (giây)
                    <Input className="min-h-[44px]" type="number" min="0" max={exportDuration} step="any" value={rangeStart} onChange={e=>setRangeStart(e.target.value)}/>
                  </label>
                  <Button type="button" variant="outline" className="min-h-[44px]" onClick={()=>setRangeStart(time.toFixed(3))}>Lấy mốc đầu</Button>
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                  <label className="grid min-w-0 gap-1 text-sm">Kết thúc (giây)
                    <Input className="min-h-[44px]" type="number" min="0" max={exportDuration} step="any" value={endInput} onChange={e=>setRangeEnd(e.target.value)}/>
                  </label>
                  <Button type="button" variant="outline" className="min-h-[44px]" onClick={()=>setRangeEnd(time.toFixed(3))}>Lấy mốc cuối</Button>
                </div>
              </div>}
              <div>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={gpuExport} aria-describedby="gpu-export-help" onCheckedChange={checked=>setGpuExport(checked===true)}/>Vẽ khung hình bằng iGPU
                </label>
                <p id="gpu-export-help" className="text-xs text-muted-foreground">Nhanh hơn trên card tích hợp; chữ có thể khác nhẹ về antialias.</p>
              </div>
            </fieldset>
            <div className="flex items-center justify-between gap-2 text-sm">
              <label htmlFor="render-duration">Thời lượng xuất</label>
              <output id="render-duration" className="font-mono text-primary">{rangeError?'—':seconds((renderRange?renderRange.endFrame-renderRange.startFrame:exportFullFrames)/FPS)}</output>
            </div>
            {/* Task 6A.3-B.2 (§5): export readiness, actionable missing-media errors and
                the current export status live inside the dialog, so the trigger stays
                reachable even when media is missing. */}
            {busy
              ? <p className="text-sm text-muted-foreground" role="status">{renderJob?renderStatus(renderJob):'Đang gửi project tới Studio…'}</p>
              : exportReadiness
                ? <p className="text-sm text-destructive" role="status">{exportReadiness}</p>
                : !rangeError && <p className="text-sm text-muted-foreground" role="status">Sẵn sàng xuất MP4.</p>}
            {rangeError && <p className="text-sm text-destructive" role="status">{rangeError}</p>}
            {exportError && <p className="text-sm text-destructive" role="alert">{exportError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={busy?cancelRender:()=>setExportOpen(false)}>
                {busy?'Huỷ tải lên':'Đóng'}
              </Button>
              <Button type="submit" className="min-h-[44px]" disabled={busy || Boolean(rangeError) || !canExport}>
                {busy?'Đang tải lên…':'Xuất MP4'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>}
      {/* Mounted only while a job runs: the cancel affordance appears and leaves
          with the job, so idle topbar markup stays stable and E2E can wait for
          the button to disappear after cancelling. Last topbar child, so its
          mount never shifts the controls beside it. */}
      {busy && !exportOpen && <Button ref={cancelRenderButton} type="button" variant="outline" className="px-3 min-[781px]:px-4" onClick={cancelRender}>Huỷ render</Button>}</div>
    </header>
    {saveState==='conflict'&&<div className="panel" role="alert">
      <p className="error">Phiên đã thay đổi ở tab khác. Thay đổi ở tab này chưa được lưu. Đã tạm dừng tự lưu.</p>
      <Button type="button" variant="outline" onClick={()=>{
        if(window.confirm('Bỏ mọi thay đổi chưa lưu ở tab này và tải phiên đã lưu?'))window.location.reload();
      }}>Tải phiên đã lưu</Button>
    </div>}
    {saveState==='failed'&&<div className="panel" role="alert">Không thể tự lưu. Thay đổi vẫn còn ở tab này.</div>}
    {(bootstrapState!==BOOTSTRAP_READY||migrationDeclined||migration?.canRetryMediaCopy)&&<div className="panel" role="status" aria-live="polite" style={{gap:6}}>
      {bootstrapState===BOOTSTRAP_LOADING&&<p className="hint">Đang đọc phiên đã lưu trong trình duyệt…</p>}
      {retryingMedia&&<p className="hint">Đang lưu thay đổi và kiểm tra media V1…</p>}
      {bootstrapState===BOOTSTRAP_MIGRATING&&!retryingMedia&&<p className="hint">Đang chuyển project V1 sang V2…</p>}
      {bootstrapState===BOOTSTRAP_CONSENT&&!migrationDeclined&&<>
        <p>Studio tìm thấy project V1 đã lưu trong trình duyệt. Chuyển sang V2 để tiếp tục chỉnh sửa?</p>
        <p className="hint">Dữ liệu V1 được giữ nguyên và một bản sao lưu JSON được lưu lại. Việc chuyển là một chiều: V2 không quay lại V1 được.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={saveState==='conflict'} onClick={()=>void acceptMigration()}>Đồng ý chuyển sang V2</Button>
          <Button type="button" variant="outline" onClick={declineMigration}>Để sau</Button>
        </div>
      </>}
      {migrationDeclined&&bootstrapState===BOOTSTRAP_READY&&<>
        <p>Đã bỏ qua dữ liệu V1. Project V2 hiện tại chưa được tự lưu.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={reconsiderMigration}>Suy nghĩ lại</Button>
          <Button type="button" variant="outline" onClick={startFreshWithoutMigration}>Bắt đầu lại với project V2 mới</Button>
        </div>
      </>}
      {bootstrapState===BOOTSTRAP_FAILED&&<>
        <p className="error">Không đọc được phiên đã lưu: {bootstrapError}</p>
        <p className="hint">Chưa thể tự lưu hoặc đặt lại project. Thử mở lại bộ nhớ của Studio.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={()=>void runBootstrap(()=>false)}>Thử lại</Button>
        </div>
      </>}
      {bootstrapState===BOOTSTRAP_READY&&migration?.canRetryMediaCopy&&<>
        <p className="hint">Một số media V1 chưa sao chép được do hết dung lượng. Project và metadata đã chuyển sang V2; hãy chọn lại file cho các mục còn thiếu.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={retryingMedia||saveState==='conflict'} onClick={()=>void retryMigration()}>Thử sao chép lại media V1</Button>
        </div>
      </>}
    </div>}
    <main className="workspace" inert={editorInert} data-layout={desktopWorkspace?'panels':'stacked'}>
      {desktopWorkspace ? (
        <ResizablePanelGroup orientation="vertical" id="workspace-rows" groupRef={verticalGroupRef} onLayoutChanged={saveVerticalLayout} className="min-h-0 flex-1">
          <ResizablePanel id="workspace-upper" defaultSize={`${layoutPrefsRef.current.vertical.upper}%`} minSize={`${PANEL_BOUNDS.upper[0]}%`} maxSize={`${PANEL_BOUNDS.upper[1]}%`} className="flex min-h-0 flex-col">
            <ResizablePanelGroup orientation="horizontal" id="workspace-cols" groupRef={horizontalGroupRef} onLayoutChanged={saveHorizontalLayout} className="min-h-0 flex-1">
              <ResizablePanel id="workspace-library" collapsible collapsedSize={44} panelRef={libraryPanelRef} defaultSize={`${layoutPrefsRef.current.horizontal.library}%`} minSize={`${PANEL_BOUNDS.library[0]}%`} maxSize={`${PANEL_BOUNDS.library[1]}%`} className="flex min-h-0 flex-col">
                {libraryZone}
              </ResizablePanel>
              <ResizableHandle id="workspace-sep-library" />
              <ResizablePanel id="workspace-preview" defaultSize={`${layoutPrefsRef.current.horizontal.preview}%`} minSize={`${PANEL_BOUNDS.preview[0]}%`} maxSize={`${PANEL_BOUNDS.preview[1]}%`} className="flex min-h-0 flex-col">
                {viewerZone}
              </ResizablePanel>
              <ResizableHandle id="workspace-sep-inspector" />
              <ResizablePanel id="workspace-inspector" defaultSize={`${layoutPrefsRef.current.horizontal.inspector}%`} minSize={`${PANEL_BOUNDS.inspector[0]}%`} maxSize={`${PANEL_BOUNDS.inspector[1]}%`} className="flex min-h-0 flex-col">
                {inspectorZone}
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
          <ResizableHandle id="workspace-sep-rows" />
          <ResizablePanel id="workspace-timeline" defaultSize={`${layoutPrefsRef.current.vertical.timeline}%`} minSize={`${PANEL_BOUNDS.timeline[0]}%`} maxSize={`${PANEL_BOUNDS.timeline[1]}%`} className="flex min-h-0 flex-col">
            {timelineZone}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <>{viewerZone}{libraryZone}{inspectorZone}{timelineZone}</>
      )}
    </main>
    <footer><span>Render bằng máy đang chạy Studio · MP4 / H.264</span>{busy && !exportOpen && <span className="render-progress flex min-w-0 items-center gap-2 font-mono text-xs text-muted-foreground"><Progress aria-label="Tiến độ xuất video" className="h-1.5 w-24 shrink-0 border border-border" value={Math.round((renderJob?.progress ?? 0)*100)}/><span role="status" aria-live="polite" className="truncate">{renderJob?renderStatus(renderJob):'Đang chuẩn bị render…'}</span></span>}<div role={error?'alert':'status'} className={error?'error':''}>{error || (busy?'Đang render trên máy. Render vẫn chạy nếu bạn reload trang.':notice)}</div></footer>
  </div>;
}