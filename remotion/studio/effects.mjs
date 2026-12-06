export const PRESETS = Object.freeze({
  classic: Object.freeze({preset:'classic',font:'serif',size:1,color:'#ece3d4',accent:'#f0b15c',entry:.28,stagger:0}),
  aurora: Object.freeze({preset:'aurora',font:'serif',size:1,color:'#ece3d4',accent:'#f0b15c',entry:.65,stagger:.045}),
  'web-match': Object.freeze({preset:'web-match',font:'serif',size:1,color:'#ffffff',accent:'#cbd8e6',entry:1.25,stagger:.05}),
  whisper: Object.freeze({preset:'whisper',font:'serif',size:1,color:'#f1e7da',accent:'#f4c28b',entry:.52,stagger:.025}),
  'indie-rnb': Object.freeze({preset:'indie-rnb',font:'cormorant',size:.78,color:'#F1DFB5',accent:'#F1DFB5',entry:.4,exit:.4,stagger:0,fade:true,position:'center',letterSpacing:0}),
  hk97: Object.freeze({preset:'hk97',font:'times',size:.56,color:'#DFC44F',accent:'#DFC44F',entry:.4,exit:.4,stagger:0,fade:true,position:'bottom',letterSpacing:0}),
});
export const PRESET_LABELS = Object.freeze({classic:'Classic · kiểu cũ',aurora:'Aurora · chữ lên theo nhịp',whisper:'Whisper · lời thì thầm','web-match':'Web Match','indie-rnb':'Indie R&B · cinematic',hk97:'Hong Kong 97 · điện ảnh'});
export const FONT_STACKS = Object.freeze({serif:'Georgia, Palatino, serif',sans:'Arial, sans-serif',mono:'Courier New, monospace',cormorant:'"Cormorant Garamond", Georgia, serif',times:'"HK97 Serif", "Times New Roman", serif'});
export const SECTION_LABELS = Object.freeze({intro:'Intro',verse:'Verse','pre-chorus':'Pre-Chorus',chorus:'Chorus',bridge:'Bridge',outro:'Outro'});
export const MAX_SECTIONS = 100;

export const MOTION_LIBRARY=Object.freeze({
  enter:Object.freeze({label:'Trồi lên và rõ dần',scope:'text'}),
  wipe:Object.freeze({label:'Karaoke · sáng dần từng ký tự',scope:'text'}),
  ink:Object.freeze({label:'Hook · chữ thấm mực',scope:'text'}),
  drift:Object.freeze({label:'Trôi nhẹ khi giữ · chữ sống',scope:'text'}),
  flow:Object.freeze({label:'Cuộn cột lời · câu cũ mờ dần',scope:'project'}),
});

export function validateMotion(motion,scope='project') {
  if(!motion || typeof motion!=='object' || Array.isArray(motion))throw Error('Thiết lập chuyển động không hợp lệ.');
  const entries=Object.entries(motion);
  for(const [key,value] of entries){
    if(!Object.hasOwn(MOTION_LIBRARY,key) || typeof value!=='boolean')throw Error('Thiết lập chuyển động không hợp lệ.');
    if(scope==='line' && MOTION_LIBRARY[key].scope==='project')throw Error('Cuộn cột lời chỉ áp dụng cho toàn bộ project.');
  }
  return Object.fromEntries(entries);
}

export function opacityOnlyPreset(preset) {
  return preset==='indie-rnb' || preset==='hk97';
}

// Saved motion is never deleted here. Cinematic lines ignore it while they are
// on screen, and a later legacy preset reads the same object again.
export function resolveMotion(project,local,rendered) {
  const preset=rendered?.preset ?? project?.preset;
  if(project?.preset==='web-match' || opacityOnlyPreset(preset))return {enter:false,wipe:false,ink:false,drift:false,flow:false};
  const base=project?.motion;
  return {enter:local?.enter ?? base?.enter ?? false,wipe:local?.wipe ?? base?.wipe ?? false,ink:local?.ink ?? base?.ink ?? false,drift:local?.drift ?? base?.drift ?? false,flow:base?.flow ?? false};
}

export function validateEffect(effect) {
  const between=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
  const hex=s=>typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s);
  if (!effect || typeof effect.preset!=='string' || !Object.hasOwn(PRESETS,effect.preset) || typeof effect.font!=='string' || !Object.hasOwn(FONT_STACKS,effect.font) || !hex(effect.color) || !hex(effect.accent) || !between(effect.size,.5,1.5) || !between(effect.entry,.05,2) || !between(effect.stagger,0,.2)) throw Error('Thiết lập hiệu ứng chữ không hợp lệ.');
  const {preset,font,size,color,accent,entry,stagger,motion}=effect;
  const result={preset,font,size,color,accent,entry,stagger};
  if(motion!==undefined) result.motion=validateMotion(motion);
  // Optional fields for the fade presets; legacy projects leave them undefined.
  if(effect.exit!==undefined){ if(!between(effect.exit,.05,2)) throw Error('Thiết lập hiệu ứng chữ không hợp lệ.'); result.exit=effect.exit; }
  if(effect.fade!==undefined){ if(effect.fade!==true) throw Error('Thiết lập hiệu ứng chữ không hợp lệ.'); result.fade=true; }
  if(effect.position!==undefined){ if(effect.position!=='center' && effect.position!=='bottom') throw Error('Thiết lập hiệu ứng chữ không hợp lệ.'); result.position=effect.position; }
  if(effect.letterSpacing!==undefined){ if(!between(effect.letterSpacing,0,10)) throw Error('Thiết lập hiệu ứng chữ không hợp lệ.'); result.letterSpacing=effect.letterSpacing; }
  return result;
}

export function validateSections(sections,maxSeconds) {
  if (!Array.isArray(sections) || sections.length>MAX_SECTIONS) throw Error('Danh sách đoạn nhạc không hợp lệ.');
  return sections.map((s,i)=>{
    if (!s || typeof s.kind!=='string' || !Object.hasOwn(SECTION_LABELS,s.kind) || !Number.isFinite(s.start) || s.start<0 || s.start>=maxSeconds || (i>0 && !(sections[i-1]?.start<s.start))) throw Error('Mốc các đoạn nhạc phải hợp lệ, không trùng và tăng dần.');
    return {start:s.start,kind:s.kind};
  });
}
