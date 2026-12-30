// From remotion/: node studio/test/task6a3a-r4-e2e.mjs
//
// Task 6A.3-A-R4 — regression coverage promoted from the independent acceptance runner
// (/home/kross/6a3a-independent-acceptance/review.mjs) into the tracked suite. This closes the
// IA-05 coverage gaps that the original task6a3a-project-io-e2e.mjs could not prove: the
// attachment tri-state OWN-PROPERTY matrix (omitted / own-undefined / own-null / name), the four
// outstanding-media-probe scenarios that hold a real browser metadata event while the original
// App callback is still pending, dormant background-video ownership, and the canonical-duration
// playback projection. Scenario bodies are transcribed verbatim from the independent runner; the
// only removals are the write-hold barrier (holdNext), the File.text read-delay and the
// download-timer capture, none of which these scenarios use. Everything drives the real App on a
// self-started isolated server inside a synthetic Chromium profile — no test seam, no production
// hook. Assertions are against canonical JSON, the real `remain-studio-v2` record, Blob hashes and
// attachment versions, never a UI notice alone. MP4 export and render-job restoration stay
// disabled (zero /api/render requests asserted after every scenario).
//
// Set EVIDENCE=<dir> to persist per-scenario traces (the IA05 coverage-closure evidence).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {startStudioServer} from '../server.mjs';
import {
  installQuotaInjector, launchBrowser, readSessions, waitBootstrap,
} from './v2-session-fixture.mjs';
import {parseProjectFileV2,serializeProjectV2} from '../project-v2.mjs';
import {importLyrics} from '../project.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';

const out = process.env.EVIDENCE || null;
if (out) mkdirSync(out,{recursive:true});

// ---- genuine synthetic media, built once per run -------------------------------
const wav=(f,duration=2)=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency='+f+':duration='+duration,'-f','wav','pipe:1']);
const mp4=c=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+c+':s=64x64:r=30:d=2','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);
const A=wav(440),V=mp4('red'),C=mp4('blue');
const sha=b=>createHash('sha256').update(b).digest('hex');

// ---- canonical fixtures, built with the real schema modules ---------------------
const clip=(id,inFrame,outFrame)=>({id,mediaId:'shared',name:'shared.mp4',sourceFrames:60,inFrame,outFrame,muted:true});
const track=[clip('first',0,30),clip('second',30,60)];
const base=(name,opts={})=>({version:2,width:720,height:1280,durationInFrames:600,style:cloneTemplateStyle('classic'),cues:importLyrics('[00:00.00]'+name+'\n[00:08.00]Ending',20),sections:[],renderRange:{startFrame:15,endFrame:480},...opts});
const canonical=d=>JSON.parse(serializeProjectV2({project:d}));
const cases={
 omitted:{},emptyContainer:{media:{}},omitAudio:{media:{video:'bg.mp4'}},omitVideo:{media:{audio:'song.wav'}},
 nullAudio:{media:{audio:null}},nullVideo:{media:{video:null}},bothNull:{media:{audio:null,video:null}},
 namedAudio:{media:{audio:'song.wav',video:null}},namedVideo:{media:{audio:null,video:'bg.mp4'}},
 dormant:{media:{video:'bg.mp4'},videoTrack:[],videoDurationInFrames:60},
 shared:{media:{audio:'song.wav',video:'bg.mp4'},videoDurationInFrames:60,videoTrack:track},
};
// Own-property classification of a tri-state attachment value carried in a canonical document.
const field=(obj,key)=>!Object.hasOwn(obj,key)?'omitted':obj[key]===undefined?'own-undefined':obj[key]===null?'own-null':'name:'+obj[key];
const shape=doc=>({media:Object.hasOwn(doc,'media')?'own':'omitted',audio:field(doc.media??{},'audio'),video:field(doc.media??{},'video')});
const fmt=(k,v)=>v===undefined?{$value:'own-undefined'}:v;
const save=(name,v)=>{if(out)writeFileSync(out+'/'+name+'.json',JSON.stringify(v,fmt,2));};
save('media-hashes',{A:sha(A),V:sha(V),C:sha(C)});

const newDoc=canonical(base('Replacement',{media:{audio:'song.wav'},durationInFrames:900}));

// ---- deterministic audit (promoted from review.mjs observe(), hold/delay/capture removed) ----
// Holds a real loadedmetadata event for the armed file so the original App probe callback stays
// pending across an import; journals every committed `session/current` write and counts outstanding
// readwrite IndexedDB transactions; records object-URL create/revoke and every blob: src set.
const auditScript = () => {
  const w = window.audit = {events:[],commits:[],active:0,started:0,urls:{},revoked:[],sources:[],holds:[],downloads:[],expired:false};
  const log=(event,data={})=>w.events.push({event,ms:performance.now(),...data});
  const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=file=>{const url=create(file);w.urls[url]={name:file.name,type:file.type,size:file.size};log('url',{url,...w.urls[url]});return url};
  URL.revokeObjectURL=url=>{w.revoked.push(url);log('revoke',{url});return revoke(url)};
  const src=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');
  Object.defineProperty(HTMLMediaElement.prototype,'src',{...src,set(url){if(String(url).startsWith('blob:')){w.sources.push(url);log('src',{url,connected:this.isConnected});}return src.set.call(this,url)}});
  const createEl=document.createElement;
  document.createElement=function(tag,...args){
    const el=createEl.call(this,tag,...args);
    if(tag==='audio'||tag==='video')el.addEventListener('loadedmetadata',ev=>{
      const url=el.src;
      if(!w.arm||w.urls[url]?.name!==w.arm||!el.onloadedmetadata||el.isConnected)return;
      ev.stopImmediatePropagation();w.arm=null;
      const entry={url,tag,duration:el.duration,width:el.videoWidth,trusted:ev.isTrusted};
      w.holds.push(entry);log('probe-held',entry);
      w.finishProbe=()=>{if(!el.onloadedmetadata)throw Error('handler already gone');log('probe-deliver',entry);el.onloadedmetadata(ev);w.released=true};
    },{capture:true,once:true});
    return el;
  };
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args){
    const tx=transaction.apply(this,args);
    if(this.name==='remain-studio-v2'&&tx.mode==='readwrite'){
      w.active++;w.started++;
      tx.addEventListener('complete',()=>w.active--);
      tx.addEventListener('abort',()=>{w.active--;log('aborted')});
    }
    return tx;
  };
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(obj,key){
    const req=put.call(this,obj,key);
    if(this.transaction.db.name!=='remain-studio-v2'||key!=='current')return req;
    const c={id:obj.writeId,doc:JSON.parse(obj.json),versions:obj.attachmentVersions};log('put',{id:c.id});
    this.transaction.addEventListener('complete',()=>{w.commits.push(c);log('commit',{id:c.id})});
    return req;
  };
};

// ---- helpers (verbatim from the independent runner) ------------------------------
const tab=(p,name)=>p.locator('.library').getByRole('tab',{name,exact:true}).click();
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const lib=(p,name)=>btn(p.locator('.library'),name);
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const flush=async p=>{await frames(p);await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await frames(p);await p.waitForFunction(()=>audit.active===0)};
const pick=(p,selector,name,buffer,mimeType)=>p.locator(selector).first().setInputFiles({name,mimeType,buffer});
const attach=async(p,kind,name,b)=>{await tab(p,'Media');await pick(p,kind==='relink'?'.library-clip-row input':'#lib-'+kind+'-file',name,b,kind==='audio'?'audio/wav':'video/mp4')};
const read=async p=>(await readSessions(p)).v2;
const doc=s=>JSON.parse(s.current.json);
const id=s=>s.current?.writeId??null;
let ev;
const info=async p=>p.evaluate(()=>{const {events,commits,revoked,urls,holds,active,started,expired,sources,downloads}=audit;return {events,commits,revoked,urls,holds,active,started,expired,sources,downloadTimers:downloads.map(v=>v.ms)}});
const snapshot=async(p,key)=>{
  const s=await read(p);
  if(s.current){
    const raw=await p.evaluate(async()=>{
      const v=await import('/session-v2.mjs'); const db=await v.openStudioDbV2();
      try{return await new Promise((res,rej)=>{const q=db.transaction(v.SESSION_STORE_V2).objectStore(v.SESSION_STORE_V2).get(v.SESSION_KEY_V2);
        q.onerror=()=>rej(q.error);q.onsuccess=()=>{const r=q.result;const prop=k=>!Object.hasOwn(r.media,k)?'omitted':r.media[k]===undefined?'own-undefined':r.media[k]===null?'own-null':'name:'+r.media[k];res({id:r.writeId,media:Object.hasOwn(r,'media')?'own':'omitted',audio:prop('audio'),video:prop('video')})}})}finally{db.close()}
    });assert.equal(raw.id,id(s));ev[key]={s,raw,canonical:shape(doc(s))};
  }else ev[key]={s};
  return s;
};
async function changed(p,prev,key){
  await p.waitForFunction(old=>audit.commits.some(c=>c.id!==old)&&audit.commits.at(-1).id!==old&&audit.active===0,id(prev),{timeout:9000});
  const s=await snapshot(p,key);assert.notEqual(id(s),id(prev));return s;
}
const select=async(p,name,d)=>{await tab(p,'Project');await pick(p,'#lib-project-file',name,Buffer.from(typeof d==='string'?d:JSON.stringify(d)),'application/json')};
const notice=(p,msg)=>p.waitForFunction(m=>document.querySelector('footer > div')?.textContent.includes(m),msg,{timeout:6000});
async function load(p,name,d){await select(p,name,d);await notice(p,'Đã nạp '+name+'.');await frames(p)}
async function download(p,button){
  const pending=p.waitForEvent('download');await button.click();const f=await pending;
  return {name:f.suggestedFilename(),text:readFileSync(await f.path(),'utf8')};
}
async function output(p,k){
  await tab(p,'Project');const {name,text}=await download(p,lib(p,'Lưu project'));
  assert.equal(name,'remain-studio-project-v2.json');parseProjectFileV2(text);
  const d=JSON.parse(text);ev[k]={document:d,shape:shape(d),sha:sha(text)};return d;
}
async function reload(p){ev['trace'+Object.keys(ev).length]=await info(p);await p.reload();await waitBootstrap(p,'ready');await frames(p)}
async function wide(p,mode='wide'){await p.locator('.topbar select').first().selectOption(mode);await p.locator('.stage.'+mode).waitFor();await frames(p)}
const empty=s=>{assert.deepEqual(s.blobKeys,[]);assert.deepEqual(s.current.attachmentVersions,{})};
const blob=(s,k,b)=>{assert.equal(s.blobHashes[k].hash,sha(b));assert.ok(s.blobHashes[k].version);assert.equal(s.blobHashes[k].version,s.current.attachmentVersions[k]);return s.blobHashes[k].version};
const launch=async p=>{await p.goto(origin);await waitBootstrap(p,'ready');await frames(p)};
async function init(p,d){await launch(p);const start=await read(p);await load(p,'start.json',d);const s=await changed(p,start,'initial');assert.deepEqual(doc(s),d);return s}

const tests={};

// ---- attachment tri-state own-property matrix (11 fixtures) ---------------------
// Promotes the independent 11-fixture matrix: actual App import, immediate canonical export, an
// unrelated editor change, persisted JSON, raw IndexedDB structured-clone metadata, reloaded export
// and repeated import/export cycles — with own-property assertions distinguishing omitted keys,
// own-`undefined` values, explicit `null` and named metadata. No loose null equality anywhere.
for(const [key,fields] of Object.entries(cases))tests['tri-'+key]=async p=>{
  const d=canonical(base(key,fields)), input=key==='emptyContainer'?{...d,media:{}}:d;
  ev.input={document:input,shape:shape(input),parsed:shape(parseProjectFileV2(JSON.stringify(input)))};
  await launch(p);const start=await read(p);await load(p,'in.json',input);
  assert.deepEqual(await output(p,'immediate'),d);const a=await changed(p,start,'imported');empty(a);assert.deepEqual(doc(a),d);
  const edited={...d,width:1280,height:720};await wide(p);await flush(p);const b=await changed(p,a,'edited');assert.deepEqual(doc(b),edited);
  assert.deepEqual(await output(p,'afterEdit'),edited);await reload(p);assert.deepEqual(await output(p,'afterReload'),edited);
  const c=await snapshot(p,'restored');assert.equal(id(c),id(b));empty(c);
  let file=edited;
  for(let n=1;n<=2;n++){await load(p,'again'+n+'.json',file);await flush(p);file=await output(p,'repeat'+n);assert.deepEqual(file,edited);const s=await snapshot(p,'persisted'+n);empty(s);assert.deepEqual(doc(s),edited)}
  for(const label of ['imported','edited','restored','persisted1','persisted2']){
    for(const k of ['audio','video'])assert.equal(ev[label].raw[k],Object.hasOwn(d.media??{},k)?field(d.media,k):'own-undefined');
  }
};

// ---- outstanding media probe (4 deterministic scenarios) ------------------------
// Holds delivery of a real browser metadata event while the original App callback is still pending,
// then imports/replaces, delivers the held event, and verifies the obsolete callback completes
// without republishing a stale source: URL revocation, durable state, attachment versions and a
// reload that confirms the replacement is unchanged. Deterministic barriers only — no fixed sleeps.
for(const kind of ['audio','video','clips','relink'])tests['probe-'+kind]=async p=>{
  const isClip=['clips','relink'].includes(kind);
  const old=canonical(base('Old',isClip?{videoTrack:track}:{}));
  const target=canonical(base('Target '+kind,{...cases.shared,durationInFrames:900}));
  const pre=await init(p,old);
  const file=kind==='audio'?'song.wav':kind==='video'?'bg.mp4':'shared.mp4';
  await p.evaluate(f=>audit.arm=f,file);await attach(p,kind,file,kind==='audio'?A:C);
  await p.waitForFunction(()=>audit.holds.length===1);const {url,duration,trusted}= (await info(p)).holds[0];
  assert.ok(trusted&&duration>0);await load(p,'target.json',target);
  assert.deepEqual(await output(p,'beforeRelease'),target);
  const imported=await changed(p,pre,'imported');assert.deepEqual(doc(imported),target);empty(imported);
  await p.evaluate(()=>audit.finishProbe());await p.waitForFunction(u=>audit.released&&audit.revoked.includes(u),url);
  await flush(p);const t=await info(p);ev.probe=t;
  const delivery=t.events.findIndex(e=>e.event==='probe-deliver'),commit=t.events.findIndex(e=>e.event==='commit'&&e.id===imported.current.writeId);
  assert.ok(t.events.findIndex(e=>e.event==='probe-held')<commit&&commit<delivery);
  assert.equal(t.commits.at(-1).id,id(imported));assert.equal(t.revoked.filter(x=>x===url).length,1);
  assert.equal(t.events.slice(commit).filter(e=>e.event==='src'&&e.url.startsWith(url)).length,0);
  assert.deepEqual(await snapshot(p,'postRelease'),imported);assert.deepEqual(await output(p,'afterRelease'),target);
  await reload(p);assert.deepEqual(await output(p,'reloaded'),target);assert.deepEqual(await snapshot(p,'final'),imported);
};

// ---- dormant background-video ownership -----------------------------------------
// A defined empty videoTrack with dormant background video: missing-media presentation, manual
// relink, an unrelated edit, Blob/version preservation and a reload. Reuses the accepted RA-01
// ownership semantics where sufficient.
tests.dormantBound=async p=>{
  const d=canonical(base('Dormant',cases.dormant));const s=await init(p,d);
  await p.locator('.library [role=status]').filter({hasText:'bg.mp4'}).waitFor();await attach(p,'video','bg.mp4',V);
  const a=await changed(p,s,'linked');blob(a,'video',V);await wide(p);await flush(p);const b=await changed(p,a,'unrelated');
  assert.deepEqual(a.blobHashes,b.blobHashes);assert.deepEqual(a.current.attachmentVersions,b.current.attachmentVersions);
  assert.deepEqual(doc(b),{...d,width:1280,height:720});await reload(p);assert.deepEqual(await output(p,'reloaded'),doc(b));assert.deepEqual(await snapshot(p,'final'),b);
};

// ---- canonical duration vs playback projection ----------------------------------
// The canonical duration is preserved across an import that attaches media shorter than the
// document; the timeline max reflects the PLAYBACK projection (media length), not the canonical
// duration, and attachment ownership is recorded against the canonical document.
tests.shortMedia=async p=>{
  const pre=await init(p,newDoc);await attach(p,'audio','song.wav',A);const s=await changed(p,pre,'short');blob(s,'audio',A);
  ev.timeline=await p.locator('#timeline').getAttribute('max');assert.equal(ev.timeline,'59');assert.deepEqual(doc(s),newDoc);
  assert.deepEqual(await output(p,'boundExport'),newDoc);await reload(p);assert.deepEqual(await output(p,'reloaded'),newDoc);assert.deepEqual(await snapshot(p,'final'),s);
};

// ---- harness ----------------------------------------------------------------------
const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true}),origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await launchBrowser();console.log('browser',browser.version(),origin,out?`evidence ${out}`:'(no EVIDENCE dir)');
  for(const [name,fn] of Object.entries(tests)){
    if(process.argv.length>2&&!process.argv.slice(2).includes(name))continue;
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    await installQuotaInjector(context);await context.addInitScript(auditScript);
    ev={name,errors:[],requests:[]};context.on('page',page=>{page.setDefaultTimeout(9000);page.on('pageerror',e=>ev.errors.push(e.message));page.on('request',r=>{if(r.url().includes('/api/render'))ev.requests.push(r.url())})});
    const p=await context.newPage();
    try{await fn(p);assert.deepEqual(ev.errors,[]);assert.deepEqual(ev.requests,[]);ev.result='PASS';console.log('PASS',name)}
    catch(e){ev.result='FAIL';ev.failure=e.stack;console.log('FAIL',name,e.stack.slice(0,1200));ev.footer=await p.locator('footer').textContent({timeout:500}).catch(()=>null);process.exitCode=1}
    finally{ev.trace=await info(p).catch(()=>null);save(name,ev);await context.close()}
  }
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r))}