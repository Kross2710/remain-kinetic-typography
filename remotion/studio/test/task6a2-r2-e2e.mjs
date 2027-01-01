// From remotion/: node studio/test/task6a2-r2-e2e.mjs [scenario ...]
// Ordinary App + real IndexedDB in isolated Chromium, with synthetic media only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {startStudioServer} from '../server.mjs';
import {
  installQuotaInjector, launchBrowser, openSeedPage, readSessions, seedV1, seedV2,
  setQuotaRules, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = frequency => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `sine=frequency=${frequency}:duration=2`,'-f','wav','pipe:1']);
const mp4 = color => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `color=${color}:s=64x64:r=30:d=2`,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',
  '-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);
const [A,B] = [440,880].map(wav);
const [V,C] = ['red','blue'].map(mp4);
const entry = (name, bytes) => ({name, bytesBase64: bytes.toString('base64'), version:`legacy:${name}`});
const clip = {id:'scene', mediaId:'source', name:'v1-clip.mp4', sourceFrames:30, inFrame:0, outFrame:30, muted:true};
const legacy = {
  cueText:'[00:00.00]R2 original legacy lyrics',
  media:{audio:entry('v1.wav',A),video:entry('v1-bg.mp4',V)},
  videoTrack:[clip], clips:{source:entry(clip.name,C)},
};
// Legacy background video and the active multi-clip editor are distinct modes.
const legacyWithClips = {...legacy,media:{audio:legacy.media.audio}};
const json = state => JSON.parse(state.v2.current.json);
const exact = (p,name) => p.getByRole('button',{name,exact:true});
const mediaButton = (p,name) => p.locator('.inspector').getByRole('button',{name,exact:true});
const retry = p => exact(p,'Thử sao chép lại media V1');
const consent = p => exact(p,'Đồng ý chuyển sang V2');
const conflict = p => p.getByRole('alert').filter({hasText:'tab khác'});
const aspect = p => p.locator('.topbar select').first();
const frames = p => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const flush = p => p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
const change = async (p,value) => { await aspect(p).selectOption(value); await frames(p); };
const mediaTab = p => p.locator('.inspector').getByRole('tab',{name:'Media',exact:true}).click();
const choose = (p, kind, name, buffer) => p.setInputFiles(
  {audio:'#audio-file',video:'#video-file',clip:'#video-clips-file'}[kind],
  {name, mimeType:kind==='audio'?'audio/wav':'video/mp4', buffer},
);
const lyrics = async (p, text) => {
  await p.locator('.inspector').getByRole('tab',{name:'Lời',exact:true}).click();
  await p.locator('#lyrics').fill(`[00:00.00]${text}`);
  await exact(p,'Áp dụng lời').click();
  await frames(p);
};
const stats = p => p.evaluate(() => ({starts:window.r2.starts, commits:window.r2.commits.length}));
const nextWrite = (p,n) => p.waitForFunction(old => window.r2.commits.length>old && !window.r2.active,n);
const resultView = p => p.evaluate(() => document.querySelector('.studio').dataset.bootstrap);
const noCopySuccess = p => p.getByText('Đã sao chép lại phần media V1', {exact:false});
const soft = (errors, fn) => {try{fn();}catch(e){errors.push(e.message);}};
const report = errors => {if(errors.length) assert.fail(errors.join('\n'));};

// R1's real transaction keep-alive barrier and pagehide flush, extended with a
// browser discovery barrier and one-shot real media metadata event barriers.
// No App module, expectedWriteId, promise result, or CAS decision is replaced.
function observe() {
  const t = window.r2 = {starts:0,active:0,commits:[],aborts:0,openFailures:0,discoveries:[],probes:{},release:{},debounces:0};
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    if(this.name==='remain-studio-v2' && args[0].includes('media') &&
      t.failReadback && t.migrationCommitted && ++t.readbackReads===2) {
      t.failedReadback=true;
      throw new DOMException('Synthetic post-commit readback failure','InvalidStateError');
    }
    const tx = transaction.apply(this,args);
    if(this.name==='remain-studio-v2' && tx.mode==='readwrite' && document.querySelector('.studio')) {
      t.starts++; t.active++;
      tx.addEventListener('complete',()=>t.active--);
      tx.addEventListener('abort',()=>{t.active--;t.aborts++;});
    }
    return tx;
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value,key) {
    const req = put.call(this,value,key);
    if(this.transaction.db.name!=='remain-studio-v2' || !document.querySelector('.studio')) return req;
    if(key==='migration-state' && value.status==='completed' && t.failReadback) {
      req.addEventListener('success',()=>{t.migrationCommitted=true;t.readbackReads=0;});
    }
    if(key!=='current')return req;
    const tx = this.transaction;
    tx.addEventListener('complete',()=>t.commits.push({id:value.writeId,json:value.json}));
    if(t.holdWrite) {
      t.holdWrite = false;
      t.held = true;
      const deadline = performance.now()+12000;
      const keepAlive = () => {
        if(!t.held) return;
        if(performance.now()>deadline) {t.holdExpired=true;tx.abort();return;}
        this.get('current').onsuccess=keepAlive;
      };
      keepAlive();
    }
    return req;
  };
  const databases = IDBFactory.prototype.databases;
  IDBFactory.prototype.databases = async function (...args) {
    const entries = await databases.apply(this,args);
    if(document.querySelector('.studio')) {
      t.discoveries.push(entries.some(db=>db.name==='remain-studio'));
      if(sessionStorage.getItem('r2-discovery-gate') && !t.discoveryHeld) {
        t.discoveryHeld = true;
        await new Promise(resolve=>t.release.discovery=resolve);
      }
    }
    return entries;
  };
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function(name,...args) {
    if(name==='remain-studio-v2' && sessionStorage.getItem('r2-open-fail')) {
      t.openFailures++;
      throw new DOMException('Synthetic IndexedDB.open unavailable','InvalidStateError');
    }
    return open.call(this,name,...args);
  };
  const create = document.createElement;
  document.createElement = function(tag,...args) {
    const el = create.call(this,tag,...args);
    if(t.holdProbe===tag) {
      t.holdProbe = null;
      el.addEventListener('loadedmetadata',event=>{
        event.stopImmediatePropagation();
        t.probes[tag] = 'held';
        t.release[tag] = () => {el.onloadedmetadata(event); t.probes[tag]='released';};
      },{once:true});
    }
    return el;
  };
  const timeout = window.setTimeout;
  window.setTimeout = function (fn, delay, ...args) {
    if(t.holdDebounce && delay===500) {
      // Block the armed autosave debounce until cancellation or explicit flush.
      // The watchdog is only for cleanup; no test waits for elapsed time.
      t.debounces++;
      return timeout.call(this,fn,60000,...args);
    }
    return timeout.call(this,fn,delay,...args);
  };
}

async function snapshot(p,label) {
  const s = await readSessions(p);
  console.log(JSON.stringify({label,
    v1:{absent:s.v1.absent,json:s.v1.current&&sha(s.v1.current.json),blobs:s.v1.blobHashes},
    v2:{absent:s.v2.absent,id:s.v2.current?.writeId,json:s.v2.current&&sha(s.v2.current.json),
      backup:s.v2.backupJson&&sha(s.v2.backupJson),migration:s.v2.migration,blobs:s.v2.blobHashes,
      provenance:s.v2.current?.supersededLegacyMedia,versions:s.v2.current?.attachmentVersions,
      media:s.v2.current&&json(s).media,width:s.v2.current&&json(s).width,
      cues:s.v2.current&&json(s).cues.map(c=>c.text),clips:s.v2.current&&json(s).videoTrack?.map(c=>c.name)},
  }));
  return s;
}
function intact(before,after,backup=true) {
  assert.deepEqual(after.v1,before.v1,'original V1 JSON, record, and blob hashes changed');
  if(backup) assert.equal(after.v2.backupJson,before.v1.current.json,'V2 archive differs from original V1 JSON');
}
const begin = async (p,origin,want='ready') => {await p.goto(origin);await waitBootstrap(p,want,12000);};
async function migrate(p,origin,rules=[{store:'media'}],seed=legacy) {
  assert.equal((await seedV1(p,seed)).committed,true);
  const before=await snapshot(p,'legacy seed');
  await begin(p,origin,'consent');
  await setQuotaRules(p,rules);
  await consent(p).click();
  await waitBootstrap(p,'ready',12000);
  const migrated=await snapshot(p,'metadata-only');
  assert.equal(migrated.v2.migration.status,'completed-metadata-only');
  await retry(p).waitFor();
  intact(before,migrated);
  await setQuotaRules(p,[]);
  return before;
}
async function finishRetry(p, click = () => retry(p).click()) {
  const starts = (await stats(p)).starts;
  await click();
  await p.waitForFunction(old => window.r2.starts>old && !window.r2.active && !document.querySelector('main[inert]'), starts);
  await waitBootstrap(p,'ready',12000);
  await frames(p);
}
async function heldProbe(p, kind, name, bytes) {
  const tag = kind==='audio'?'audio':'video';
  await p.evaluate(value=>window.r2.holdProbe=value,tag);
  await choose(p,kind,name,bytes);
  await p.waitForFunction(value=>window.r2.probes[value]==='held',tag);
}
async function seedLegacyBackgroundLayout(p) {
  // The shared V1 fixture defaults videoTrack to []; omitting it keeps the App
  // in legacy background-video mode so the video binding is observable after restore.
  return p.evaluate(async()=>{
    const [{buildSessionRecord,openStudioDb,saveSession},{importLyrics}]=await Promise.all([
      import('/session.mjs'),import('/project.mjs'),
    ]);
    const cues=importLyrics('[00:00.00]R2 V1 replaces draft',10);
    const project={width:720,height:1280,durationInFrames:300,cues};
    const media={audio:null,video:null};
    const db=await openStudioDb();
    try {
      const record=buildSessionRecord({project,cues,length:300,media,savedAt:1700000000000});
      return (await saveSession(db,{record,media})).committed;
    } finally {db.close();}
  });
}
const releaseProbes = async p => {
  await p.evaluate(() => {for (const kind of ['audio','video']) window.r2.release[kind]?.();});
  await frames(p);
  await flush(p);
  await p.waitForFunction(()=>!window.r2.active);
};

const cases = {
  async S03({p,context,origin}) {
    const before=await migrate(p,origin,[{store:'media',key:'clip:source'}],legacyWithClips);
    const q=await context.newPage();
    await begin(q,origin); await mediaTab(q);
    let n=(await stats(q)).commits;
    await mediaButton(q,'Gỡ nhạc').click();
    await nextWrite(q,n);
    const winner=await snapshot(q,'foreign winner removed audio');
    assert.equal(json(winner).media.audio,null);
    assert.deepEqual(winner.v2.blobKeys,[]);
    assert.ok(winner.v2.current.supersededLegacyMedia.includes('audio'),'F5b audio removal provenance');

    const errors=[];
    await finishRetry(p);
    const conflicted=await conflict(p).isVisible(), success=await noCopySuccess(p).count();
    soft(errors,()=>assert.ok(conflicted,'stale retry did not report a conflict'));
    soft(errors,()=>assert.equal(success,0,'stale retry falsely reported copying media'));
    const starts=(await stats(p)).starts;
    await change(p,'wide'); await flush(p);
    await p.waitForFunction(()=>!window.r2.active);
    await frames(p);
    const after=await snapshot(p,'post-conflict edit');
    const afterStarts=(await stats(p)).starts;
    soft(errors,()=>assert.deepEqual(after,winner,'edit after stale retry republished over the foreign winner'));
    soft(errors,()=>assert.equal(afterStarts,starts,'post-conflict edit started a storage transaction'));
    if(conflicted) {
      const recover=exact(p,'Tải phiên đã lưu');
      p.once('dialog',d=>d.dismiss()); await recover.click();
      assert.ok(await conflict(p).isVisible(),'dismiss must keep conflict');
      assert.equal(await aspect(p).inputValue(),'wide');
      p.once('dialog',d=>d.accept());
      await Promise.all([p.waitForEvent('load'),recover.click()]); await waitBootstrap(p,'ready',12000);
      await mediaTab(p);
      assert.equal(await aspect(p).inputValue(),'tall');
      assert.equal(await mediaButton(p,'Gỡ nhạc').count(),0);
      assert.deepEqual(await snapshot(p,'explicit recovery'),winner);
      n=(await stats(p)).commits;
      await change(p,'wide');await flush(p);await nextWrite(p,n);
      const saved=await snapshot(p,'save after explicit recovery');
      assert.equal(json(saved).width,1280);
      assert.deepEqual(saved.v2.blobKeys,[]);
      intact(before,saved);
    }
    intact(before,after);
    report(errors);
  },
  async 'S04-dirty'({p,origin}) {
    const before=await migrate(p,origin,[{store:'media'}],legacyWithClips);
    const initial=await snapshot(p,'pre-edit');
    await p.evaluate(()=>window.r2.holdDebounce=true);
    await change(p,'wide');
    await p.waitForFunction(()=>window.r2.debounces>0);
    assert.equal((await snapshot(p,'dirty, not written')).v2.current.writeId,initial.v2.current.writeId);
    await finishRetry(p);
    await p.evaluate(()=>window.r2.holdDebounce=false);
    const after=await snapshot(p,'retry with dirty edit');
    const errors=[];
    soft(errors,()=>assert.equal(json(after).width,1280,'retry discarded the dirty aspect edit'));
    assert.equal(after.v2.migration.status,'completed');
    assert.deepEqual(after.v2.blobHashes,before.v1.blobHashes);
    assert.notEqual(after.v2.current.writeId,initial.v2.current.writeId);
    intact(before,after);
    report(errors);
  },
  async 'S04-inflight'({p,origin}) {
    const before=await migrate(p,origin,[{store:'media'}],legacyWithClips);
    const initial=await snapshot(p,'pre-autosave');
    await p.evaluate(()=>{window.r2.holdWrite=true;window.r2.holdDebounce=true;});
    await change(p,'wide');await flush(p);
    await p.waitForFunction(()=>window.r2.held);
    const preRetry=(await stats(p)).commits;
    // Another edit is live while the first real write has not completed.
    await lyrics(p,'R2 latest lyrics during autosave');
    await finishRetry(p,async()=>{
      await retry(p).click();
      assert.equal((await stats(p)).commits,preRetry,'autosave was not held through retry click');
      await p.evaluate(()=>{window.r2.held=false;window.r2.holdDebounce=false;});
    });
    const after=await snapshot(p,'in-flight retry settled');
    const errors=[];
    const falseSuccess=await noCopySuccess(p).count();
    soft(errors,()=>assert.equal(json(after).width,1280,'retry lost the first edit'));
    soft(errors,()=>assert.ok(after.v2.current.json.includes('R2 latest lyrics during autosave'),'retry lost the latest edit'));
    soft(errors,()=>assert.equal(after.v2.migration.status,'completed','retry did not use the latest owned writeId'));
    soft(errors,()=>assert.deepEqual(after.v2.blobHashes,before.v1.blobHashes,'retry did not durably copy eligible blobs'));
    if(after.v2.migration.status!=='completed') soft(errors,()=>assert.equal(falseSuccess,0,'non-committed retry was called successful'));
    assert.notEqual(after.v2.current.writeId,initial.v2.current.writeId);
    intact(before,after);
    report(errors);
  },
  async 'S04-provenance'({p,origin}) {
    const before=await migrate(p,origin,[{store:'media'}],legacyWithClips);
    // A same-name replacement fails to store its blob. Retry must not silently
    // repair this with old V1 bytes; the other candidate is still eligible.
    await setQuotaRules(p,[{store:'media',key:'audio'}]);
    const n=(await stats(p)).commits;
    await choose(p,'audio','v1.wav',B);await nextWrite(p,n);
    const replaced=await snapshot(p,'same-name replacement quota');
    assert.ok(replaced.v2.current.supersededLegacyMedia.includes('audio'),'missing F5b audio replacement provenance');
    assert.deepEqual(replaced.v2.blobKeys,[]);
    assert.equal(replaced.v2.current.attachmentVersions.audio,undefined);
    await setQuotaRules(p,[]);
    await finishRetry(p);await mediaTab(p);
    const recovered=await snapshot(p,'provenance retry');
    assert.equal(recovered.v2.blobHashes.audio,undefined,'superseded audio was resurrected');
    assert.equal(recovered.v2.blobHashes['clip:source'].hash,before.v1.blobHashes['clip:source'].hash);
    assert.deepEqual(recovered.v2.current.supersededLegacyMedia,replaced.v2.current.supersededLegacyMedia);
    intact(before,recovered);
    assert.ok(await p.locator('.inspector .hint',{hasText:'Thiếu nhạc: v1.wav'}).isVisible(), 'absent persisted replacement was not surfaced as missing');
    assert.equal(await mediaButton(p,'Gỡ nhạc').count(),0,'undurable local audio still looked bound after recovery');
  },
  async 'S05-audio-video'({p,origin}) {
    assert.equal(await seedLegacyBackgroundLayout(p),true);
    const before=await snapshot(p,'legacy seed without attachments');
    await begin(p,origin,'consent');
    await exact(p,'Để sau').click();await waitBootstrap(p,'ready',12000);
    await mediaTab(p);
    await choose(p,'audio','draft.wav',A);await mediaButton(p,'Gỡ nhạc').waitFor();
    await choose(p,'video','draft.mp4',V);await mediaButton(p,'Gỡ video').waitFor();
    await heldProbe(p,'audio','late.wav',B);
    await heldProbe(p,'video','late.mp4',C);
    await change(p,'wide');await flush(p);
    const declined=await snapshot(p,'declined with edited draft');
    assert.equal(declined.v2.current,null);assert.equal(declined.v2.migration,null);
    intact(before,declined,false);
    await exact(p,'Suy nghĩ lại').click();await waitBootstrap(p,'consent',12000);
    assert.equal((await snapshot(p,'reconsidered without consent')).v2.current,null);
    await consent(p).click();await waitBootstrap(p,'ready',12000);
    const errors=[];
    const audio=await mediaButton(p,'Gỡ nhạc').count(), video=await mediaButton(p,'Gỡ video').count();
    soft(errors,()=>assert.equal(audio,0,'authoritative restore retained the draft audio'));
    soft(errors,()=>assert.equal(video,0,'authoritative restore retained the draft background video'));
    assert.equal(await p.locator('#video-file').count(),1,'the restore must keep the background-video layout');
    assert.equal(await aspect(p).inputValue(),'tall');
    assert.match(await p.locator('#lyrics').inputValue(),/R2 V1 replaces draft/);
    const restored=await snapshot(p,'consented authoritative replacement');
    await releaseProbes(p);
    const settled=await snapshot(p,'after delayed audio/video metadata');
    soft(errors,()=>assert.equal(settled.v2.current.writeId,restored.v2.current.writeId,'late probes started a new durable revision'));
    soft(errors,()=>assert.deepEqual(settled.v2.blobKeys,[],'late probes republished draft attachments'));
    soft(errors,()=>assert.deepEqual(json(settled).media,{audio:null,video:null},'late probes altered the authoritative metadata'));
    intact(before,settled);
    await p.reload();await waitBootstrap(p,'ready',12000);
    assert.deepEqual(await snapshot(p,'reload after replacement'),settled);
    report(errors);
  },
  async 'S05-clip'({p,origin}) {
    assert.equal((await seedV1(p,{cueText:'[00:00.00]R2 V1 clip missing',videoTrack:[clip]})).committed,true);
    const before=await snapshot(p,'legacy clip metadata without bytes');
    await begin(p,origin,'consent');
    await exact(p,'Để sau').click();await waitBootstrap(p,'ready',12000);
    p.once('dialog',d=>d.accept());
    // A pristine demo may not need confirmation; accept one if offered.
    await exact(p,'Project video mới').click();
    await mediaTab(p);
    await choose(p,'clip','draft-clip.mp4',V);
    await p.getByText('draft-clip.mp4',{exact:true}).first().waitFor({state:'attached'});
    await heldProbe(p,'clip','late-clip.mp4',C);
    await exact(p,'Suy nghĩ lại').click();await waitBootstrap(p,'consent',12000);
    assert.equal((await snapshot(p,'declined clip draft')).v2.current,null);
    await consent(p).click();await waitBootstrap(p,'ready',12000);
    await releaseProbes(p);
    const settled=await snapshot(p,'after delayed clip metadata');
    intact(before,settled);
    assert.deepEqual(settled.v2.blobKeys,[],'late clip probe republished a blob');
    assert.deepEqual(json(settled).videoTrack,[clip],'late clip probe altered the authoritative track');
    await p.getByText('Thiếu media',{exact:true}).first().waitFor();
  },
  async S06({p,context,origin}) {
    const q=await context.newPage();await openSeedPage(q,origin);
    assert.equal((await snapshot(q,'pre-discovery')).v1.absent,true);
    await p.evaluate(()=>sessionStorage.setItem('r2-discovery-gate','1'));
    await p.goto(origin);
    await p.waitForFunction(()=>typeof window.r2.release.discovery==='function');
    assert.deepEqual(await p.evaluate(()=>window.r2.discoveries),[false]);
    assert.equal((await seedV1(q,legacy)).committed,true);
    const before=await snapshot(q,'V1 materialized after no-legacy discovery');
    await p.evaluate(()=>window.r2.release.discovery());
    await p.waitForFunction(()=>['ready','consent'].includes(document.querySelector('.studio')?.dataset.bootstrap));
    const state=await resultView(p), after=await snapshot(q,'settled without consent');
    intact(before,after,false);
    assert.equal(after.v2.current,null,`late V1 was imported without consent (bootstrap ${state})`);
    assert.equal(after.v2.backupJson,null);
    assert.deepEqual(after.v2.blobKeys,[]);
    assert.equal(after.v2.migration?.status ?? null,state==='ready'?'no-legacy-session':null);
    if(state==='consent') assert.ok(await consent(p).isVisible());
  },
  async 'S04-readback-failure'({p,context,origin}) {
    const before=await migrate(p,origin,[{store:'media'}],legacyWithClips);
    const q=await context.newPage();await openSeedPage(q,origin);
    await p.evaluate(()=>window.r2.failReadback=true);
    await retry(p).click();
    await p.waitForFunction(()=>window.r2.failedReadback);
    await frames(p);
    const committed=await snapshot(q,'retry committed before readback failed');
    assert.equal(committed.v2.migration.status,'completed');
    assert.deepEqual(committed.v2.blobHashes,before.v1.blobHashes);
    intact(before,committed);
    assert.equal(await resultView(p),'failed','editor reopened for autosave despite failed retry readback');
    assert.equal(await noCopySuccess(p).count(),0);
    assert.equal(await conflict(p).count(),0);
    await exact(p,'Thử lại').click();await waitBootstrap(p,'ready',12000);
    assert.deepEqual(await snapshot(q,'reconciled own retry commit'),committed);
    const n=(await stats(p)).commits;
    await change(p,'wide');await flush(p);await nextWrite(p,n);
    assert.equal(await conflict(p).count(),0,'new edit conflicted with this tab’s own migration');
    assert.equal(json(await snapshot(q,'edit after retry reconciliation')).width,1280);
  },
  async 'S07-B-cleared'({p,context,origin}) {
    const before=await migrate(p,origin,[{store:'media',key:'clip:source'}],legacyWithClips);
    const q=await context.newPage();await openSeedPage(q,origin);
    await p.evaluate(()=>window.r2.failReadback=true);
    await retry(p).click();await p.waitForFunction(()=>window.r2.failedReadback);
    await waitBootstrap(p,'failed',12000);
    await q.evaluate(async()=>{
      const {clearSessionV2,openStudioDbV2}=await import('/session-v2.mjs');
      const db=await openStudioDbV2();
      try {await clearSessionV2(db);} finally {db.close();}
    });
    const empty=await snapshot(q,'another tab cleared V2 before recovery');
    assert.equal(empty.v2.current,null);
    assert.equal(empty.v2.migration.status,'reset-cleared');
    intact(before,empty);
    await exact(p,'Thử lại').click();await waitBootstrap(p,'ready',12000);
    await mediaTab(p);
    assert.equal(await mediaButton(p,'Gỡ nhạc').count(),0,'empty recovery retained an old audio binding');
    await p.locator('.inspector').getByRole('tab',{name:'Lời',exact:true}).click();
    assert.doesNotMatch(await p.locator('#lyrics').inputValue(),/R2 original legacy lyrics/,'empty recovery retained the previous project');
    assert.deepEqual(await snapshot(q,'reopened empty V2'),empty);
    const n=(await stats(p)).commits;
    await change(p,'wide');await flush(p);await nextWrite(p,n);
    assert.equal(await conflict(p).count(),0,'first new save used an obsolete CAS baseline');
    const saved=await snapshot(q,'first deliberate new save after empty recovery');
    assert.equal(json(saved).width,1280);
    assert.deepEqual(saved.v2.blobKeys,[]);
    intact(before,saved);
  },
  async 'S06-concurrent-consent'({p,context,origin}) {
    const q=await context.newPage();await openSeedPage(q,origin);
    const b=await context.newPage();
    await p.evaluate(()=>sessionStorage.setItem('r2-discovery-gate','1'));
    await p.goto(origin);
    await p.waitForFunction(()=>typeof window.r2.release.discovery==='function');
    assert.deepEqual(await p.evaluate(()=>window.r2.discoveries),[false]);
    assert.equal((await seedV1(q,legacy)).committed,true);
    const before=await snapshot(q,'V1 appears while A initializes');
    await begin(b,origin,'consent');
    await p.evaluate(()=>window.r2.release.discovery());await waitBootstrap(p,'ready',12000);
    const winner=await snapshot(q,'A settled before B consents');
    await consent(b).click();await frames(b);
    await b.waitForFunction(()=>document.querySelector('.studio')?.dataset.bootstrap!=='migrating');
    assert.ok(await conflict(b).isVisible(),'obsolete consent reported success or ordinary ready rather than requiring explicit recovery');
    assert.deepEqual(await snapshot(q,'B did not overwrite A'),winner);
    intact(before,winner,false);
  },
  async 'S07-B'({p,context,origin}) {
    assert.equal((await seedV2(p,{cueText:'[00:00.00]R2 durable before storage failure',media:{audio:entry('original.wav',A)}})).committed,true);
    const q=await context.newPage();await openSeedPage(q,origin);
    const before=await snapshot(q,'before open failure');
    await p.evaluate(()=>sessionStorage.setItem('r2-open-fail','1'));
    await begin(p,origin,'failed');
    const errors=[];
    const locked=await p.locator('main').evaluate(el=>el.inert);
    if(!locked)await lyrics(p,'R2 unsaved edit while storage failed');
    soft(errors,()=>assert.ok(locked,'storage failure allowed edits that explicit retry then discarded'));
    async function attemptReset(button) {
      if(!(await button.isVisible()) || !(await button.isEnabled()))return;
      const accept=d=>d.accept();
      p.on('dialog',accept);
      try{await button.click();await frames(p);await flush(p);}finally{p.off('dialog',accept);}
      const state=await resultView(p);
      const fake=await p.getByText(/Đã bắt đầu lại với project mẫu|Project video mới\. Thêm clip/).count();
      soft(errors,()=>assert.equal(state,'failed','reset claimed ready while IndexedDB.open was unavailable'));
      soft(errors,()=>assert.equal(fake,0,'reset displayed a success notice while storage was unavailable'));
      assert.deepEqual(await snapshot(q,'disk after failed reset'),before);
    }
    await attemptReset(exact(p,'Project video mới'));
    await attemptReset(p.getByRole('status').filter({hasText:'Không đọc được phiên đã lưu'}).getByRole('button',{name:'Bắt đầu lại',exact:true}));
    const retryStorage = exact(p,'Thử lại');
    // Baseline can hide the only recovery affordance by falsely reporting ready.
    // Reload to restore the failed screen so the remaining durability checks run.
    if(!(await retryStorage.isVisible())) {
      soft(errors,()=>assert.fail('failed reset hid Thử lại storage recovery'));
      await p.reload();await waitBootstrap(p,'failed',12000);
    }
    const failures=await p.evaluate(()=>window.r2.openFailures);
    await retryStorage.click();
    await p.waitForFunction(n=>window.r2.openFailures>n,failures);
    assert.equal(await resultView(p),'failed','retry while still unavailable falsely succeeded');
    assert.deepEqual(await snapshot(q,'disk after failed retry'),before);
    await p.evaluate(()=>sessionStorage.removeItem('r2-open-fail'));
    await retryStorage.click();await waitBootstrap(p,'ready',12000);
    assert.match(await p.locator('#lyrics').inputValue(),/R2 durable before storage failure/);
    assert.deepEqual(await snapshot(q,'explicit storage recovery'),before);
    await begin(q,origin);
    const n=(await stats(p)).commits;
    await change(p,'wide');await flush(p);await nextWrite(p,n);
    const durable=await snapshot(q,'first durable write after recovery');
    assert.equal(json(durable).width,1280);
    assert.equal(durable.v2.blobHashes.audio.hash,sha(A));
    assert.notEqual(durable.v2.current.writeId,before.v2.current.writeId);
    await lyrics(q,'R2 stale tab must not overwrite');await flush(q);
    await conflict(q).waitFor();
    assert.deepEqual(await snapshot(q,'R1 CAS after storage recovery'),durable);
    await p.reload();await waitBootstrap(p,'ready',12000);
    assert.equal(await aspect(p).inputValue(),'wide');
    assert.deepEqual(await snapshot(p,'reload after recovered write'),durable);
    report(errors);
  },
};

const names=process.argv.slice(2);
assert.ok(names.every(name=>Object.hasOwn(cases,name)),`Scenarios: ${Object.keys(cases).join(', ')}`);
const selected=names.length?names:Object.keys(cases);
const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
const failures=[];
try {
  browser=await launchBrowser();
  console.log(JSON.stringify({chromium:browser.version(),fixtures:{A:sha(A),B:sha(B),video:sha(V),clip:sha(C)}}));
  for(const name of selected) {
    const context=await browser.newContext();
    context.setDefaultTimeout(12000);
    const errors=[];
    context.on('page',p=>p.on('pageerror',error=>errors.push(error.message)));
    await installQuotaInjector(context);
    await context.addInitScript(observe);
    const p=await context.newPage();
    console.log(`CASE ${name}`);
    try {
      await openSeedPage(p,origin);
      await cases[name]({p,context,origin});
      assert.deepEqual(errors,[],'unexpected browser errors');
      console.log(`PASS ${name}`);
    } catch(error) {
      failures.push(name);
      console.error(`FAIL ${name}: ${error.stack}`);
    } finally {
      const trace=await p.evaluate(()=>window.r2).catch(()=>null);
      if(trace) console.log(JSON.stringify({case:name,errors,trace:{...trace,
        commits:trace.commits.map(({id,json})=>({id,json:sha(json)}))}}));
      await context.close();
    }
  }
} finally {
  await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
}
console.log(`${selected.length-failures.length}/${selected.length} passed${failures.length?`; failed: ${failures.join(', ')}`:''}`);
if(failures.length) process.exitCode=1;
