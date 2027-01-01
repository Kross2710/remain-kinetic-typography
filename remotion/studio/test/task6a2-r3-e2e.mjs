// From remotion/: node studio/test/task6a2-r3-e2e.mjs [scenario ...]
// Task 6A.2-R3: Library media identity (S08), attachment-metadata tri-state
// semantics (S09) and render-job restoration gating (S10), exercised through
// the real App + real IndexedDB in isolated Chromium with synthetic media only.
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
const [V,C,G] = ['red','blue','green'].map(mp4);
const entry = (name, bytes) => ({name, bytesBase64: bytes.toString('base64'), version:`legacy:${name}`});
const json = state => JSON.parse(state.v2.current.json);
const exact = (p,name) => p.getByRole('button',{name,exact:true});
const mediaButton = (p,name) => p.locator('.inspector').getByRole('button',{name,exact:true});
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
const soft = (errors, fn) => {try{fn();}catch(e){errors.push(e.message);}};
const report = errors => {if(errors.length) assert.fail(errors.join('\n'));};
const superseded = state => state.v2.current?.supersededLegacyMedia ?? [];

// R1's real transaction keep-alive barrier and pagehide flush, reused verbatim so
// R3 observes the same durable-write instrumentation as the R1/R2 suites.
function observe() {
  const t = window.r2 = {starts:0,active:0,commits:[],aborts:0,openFailures:0,discoveries:[],probes:{},release:{},debounces:0};
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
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
    if(key!=='current')return req;
    const tx = this.transaction;
    tx.addEventListener('complete',()=>t.commits.push({id:value.writeId,json:value.json}));
    return req;
  };
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function(name,...args) {
    if(name==='remain-studio-v2' && sessionStorage.getItem('r2-open-fail')) {
      t.openFailures++;
      throw new DOMException('Synthetic IndexedDB.open unavailable','InvalidStateError');
    }
    return open.call(this,name,...args);
  };
  const timeout = window.setTimeout;
  window.setTimeout = function (fn, delay, ...args) {
    if(t.holdDebounce && delay===500) {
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

// Seeds a canonical V2 session whose serialized JSON omits the `media` key
// entirely: buildSessionRecordV2 with `media: undefined` keeps the omission,
// which is the tri-state "attachment metadata absent" leg of S09.
async function seedV2OmittedMedia(page, {cueText='[00:00.00]R3 omitted-media probe', videoTrack=[]} = {}) {
  return page.evaluate(async ({cueText, videoTrack}) => {
    const v2 = await import('/session-v2.mjs');
    const [templates, lyrics] = await Promise.all([import('/style-templates.mjs'), import('/project.mjs')]);
    const cues = lyrics.importLyrics(cueText, 10);
    const project = {
      version: 2, width: 720, height: 1280, durationInFrames: 300,
      style: templates.cloneTemplateStyle('aurora'), cues, videoTrack,
      backgroundEffects: [], sections: [], showSections: false,
    };
    const db = await v2.openStudioDbV2();
    try {
      const record = v2.buildSessionRecordV2({project, length: 300, media: undefined, savedAt: 1700000000000});
      const result = await v2.saveSessionV2(db, {record, media: {audio: null, video: null}, clips: {}});
      return {committed: result.committed, writeId: result.writeId ?? null};
    } finally { db.close(); }
  }, {cueText, videoTrack});
}

// Writes the metadata-only migration state directly: the supersede branch of
// saveSessionV2 keys off `migration.status === 'completed-metadata-only'`, and
// S09 must hold while that fallback residue is still present.
async function seedMetadataOnlyState(page) {
  return page.evaluate(async () => {
    const v2 = await import('/session-v2.mjs');
    const db = await v2.openStudioDbV2();
    try {
      const tx = db.transaction([v2.SESSION_STORE_V2], 'readwrite');
      tx.objectStore(v2.SESSION_STORE_V2).put({
        status: 'completed-metadata-only', quotaExceeded: true, canRetryMediaCopy: true,
        missingMedia: {audio: null, video: null, clipIds: []}, hasBackup: false,
        updatedAt: 1700000000000,
      }, v2.MIGRATION_STATE_KEY);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('migration-state write aborted'));
      });
      return true;
    } finally { db.close(); }
  });
}

// Strips `media` from a seeded V1 record's serialized project so the real
// migration algorithm reads a legacy envelope whose attachment metadata is
// absent (parseProjectFile preserves the omission).
async function stripV1Media(page) {
  return page.evaluate(async () => {
    const v1 = await import('/session.mjs');
    const db = await v1.openStudioDb();
    try {
      const tx = db.transaction([v1.SESSION_STORE], 'readwrite');
      const store = tx.objectStore(v1.SESSION_STORE);
      const record = await new Promise((resolve, reject) => {
        const request = store.get(v1.SESSION_KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if(!record) throw new Error('V1 session record missing before strip');
      const parsed = JSON.parse(record.json);
      delete parsed.media;
      record.json = JSON.stringify(parsed);
      store.put(record, v1.SESSION_KEY);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('V1 strip aborted'));
      });
      return true;
    } finally { db.close(); }
  });
}

const S08_TRACK = [
  {id:'clip-a', mediaId:'shared', name:'same.mp4', sourceFrames:60, inFrame:0, outFrame:60, muted:false},
  {id:'clip-b', mediaId:'shared', name:'same.mp4', sourceFrames:60, inFrame:0, outFrame:60, muted:false},
  {id:'clip-c', mediaId:'other', name:'same.mp4', sourceFrames:60, inFrame:0, outFrame:60, muted:false},
];

const cases = {
  // S08: the Library relink control must key the replacement source by the
  // clip's mediaId, never by its timeline clip.id, and must leave every other
  // source, clip identity, trim and timing untouched.
  async 'S08-library-relink-identity'({p,origin}) {
    assert.equal((await seedV2(p,{
      cueText:'[00:00.00]R3 relink probe',
      videoTrack:S08_TRACK,
      clips:{shared:entry('same.mp4',V), other:entry('same.mp4',C)},
    })).committed,true);
    const before=await snapshot(p,'relink seed');
    assert.equal(before.v2.blobHashes['clip:shared'].hash,sha(V));
    assert.equal(before.v2.blobHashes['clip:other'].hash,sha(C));
    await begin(p,origin);
    await mediaTab(p);
    // Same filename as both existing sources, different bytes: filename
    // equality must not decide which source is replaced.
    await p.locator('.library-clip-row').first().locator('input[type="file"]')
      .setInputFiles({name:'same.mp4', mimeType:'video/mp4', buffer:G});
    await p.getByText('Đã chọn lại video nguồn.',{exact:true}).waitFor({state:'attached'});
    let n=(await stats(p)).commits;
    await flush(p);
    await nextWrite(p,n);
    const relinked=await snapshot(p,'after library relink');
    const errors=[];
    soft(errors,()=>assert.equal(relinked.v2.blobHashes['clip:shared'].hash,sha(G),
      'relinked source bytes were not stored under the shared mediaId'));
    soft(errors,()=>assert.equal(relinked.v2.blobHashes['clip:other'].hash,sha(C),
      'relinking one source modified an unrelated source'));
    soft(errors,()=>assert.deepEqual(json(relinked).videoTrack,S08_TRACK,
      'relink changed clip identity, trim, timing or ordering'));
    // Undo/redo must not resurrect the pre-relink bytes: sources live outside
    // editor history, and history edits must not drop them.
    await lyrics(p,'R3 relink then history');
    await exact(p,'Hoàn tác').click();
    await exact(p,'Làm lại').click();
    await frames(p);
    const afterHistory=await snapshot(p,'after undo/redo');
    soft(errors,()=>assert.equal(afterHistory.v2.blobHashes['clip:shared'].hash,sha(G),
      'undo/redo dropped the relinked source bytes'));
    await p.reload();
    await waitBootstrap(p,'ready',12000);
    const reloaded=await snapshot(p,'after reload');
    soft(errors,()=>assert.equal(reloaded.v2.blobHashes['clip:shared'].hash,sha(G),
      'relinked source did not survive reload'));
    soft(errors,()=>assert.equal(reloaded.v2.blobHashes['clip:other'].hash,sha(C),
      'unrelated source changed across reload'));
    soft(errors,()=>assert.deepEqual(json(reloaded).videoTrack,S08_TRACK,
      'reload changed clip identity, trim, timing or ordering'));
    intact(before,reloaded,false);
    report(errors);
  },
  // S09: an omitted `media` key must survive restore + ordinary autosave and
  // must never be normalized into an explicit null removal (false supersede).
  async 'S09-restore-autosave-omitted'({p,origin}) {
    assert.equal((await seedV2OmittedMedia(p)).committed,true);
    assert.equal(await seedMetadataOnlyState(p),true);
    await begin(p,origin);
    assert.equal(await p.locator('[role="alert"]').count(),0,'omitted-media session failed to restore');
    let n=(await stats(p)).commits;
    await change(p,'wide');
    await flush(p);
    await nextWrite(p,n);
    const saved=await snapshot(p,'autosave after omitted restore');
    const errors=[];
    soft(errors,()=>assert.equal(json(saved).media,undefined,
      'omitted attachment metadata was normalized into an explicit value'));
    soft(errors,()=>assert.deepEqual(superseded(saved),[],
      'autosave falsely superseded untouched omitted media'));
    soft(errors,()=>assert.deepEqual(saved.v2.blobKeys,[],'autosave republished media blobs'));
    report(errors);
  },
  // S09 in video mode: a persisted legacy video filename must survive an
  // ordinary autosave even though the video layer is not bound in this mode.
  async 'S09-video-mode-string'({p,origin}) {
    assert.equal((await seedV2(p,{
      cueText:'[00:00.00]R3 video-mode string probe',
      media:{video:{name:'bg.mp4',bytesBase64:V.toString('base64'),version:'v:bg'}},
      omitStoredMedia:true,
    })).committed,true);
    assert.equal(await seedMetadataOnlyState(p),true);
    await begin(p,origin);
    let n=(await stats(p)).commits;
    await change(p,'wide');
    await flush(p);
    await nextWrite(p,n);
    const saved=await snapshot(p,'autosave with video-mode string');
    const errors=[];
    soft(errors,()=>assert.equal(json(saved).media?.video,'bg.mp4',
      'video-mode autosave dropped the persisted legacy video filename'));
    soft(errors,()=>assert.ok(!superseded(saved).includes('video'),
      'video-mode autosave falsely superseded the untouched legacy video'));
    soft(errors,()=>assert.deepEqual(saved.v2.blobKeys,[],'autosave republished media blobs'));
    report(errors);
  },
  // S09 through the real migration algorithm: a legacy envelope without a
  // `media` key must produce a V2 record that keeps the omission, and the
  // first autosave must not manufacture one.
  async 'S09-migration-omitted'({p,origin}) {
    assert.equal((await seedV1(p,{cueText:'[00:00.00]R3 migration omission probe'})).committed,true);
    assert.equal(await stripV1Media(p),true);
    const before=await snapshot(p,'legacy seed without media metadata');
    await begin(p,origin,'consent');
    await p.getByRole('button',{name:'Đồng ý chuyển sang V2',exact:true}).click();
    await waitBootstrap(p,'ready',12000);
    let n=(await stats(p)).commits;
    await change(p,'wide');
    await flush(p);
    await nextWrite(p,n);
    const saved=await snapshot(p,'autosave after migration');
    const errors=[];
    soft(errors,()=>assert.equal(json(saved).media,undefined,
      'migration or its first autosave normalized omitted media metadata'));
    soft(errors,()=>assert.deepEqual(superseded(saved),[],
      'migration autosave falsely superseded omitted media'));
    soft(errors,()=>assert.deepEqual(saved.v2.blobKeys,[],'migration autosave republished blobs'));
    intact(before,saved);
    report(errors);
  },
  // Control (must pass before and after): an explicit removal still writes a
  // null and records its F5b supersede provenance.
  async 'S09-explicit-removal'({p,origin}) {
    assert.equal((await seedV2(p,{
      cueText:'[00:00.00]R3 explicit removal control',
      media:{audio:entry('a.wav',A)},
    })).committed,true);
    assert.equal(await seedMetadataOnlyState(p),true);
    await begin(p,origin);
    await mediaTab(p);
    await mediaButton(p,'Gỡ nhạc').waitFor();
    let n=(await stats(p)).commits;
    await mediaButton(p,'Gỡ nhạc').click();
    await flush(p);
    await nextWrite(p,n);
    const saved=await snapshot(p,'explicit removal');
    assert.equal(json(saved).media.audio,null,'explicit removal did not persist a null');
    assert.ok(superseded(saved).includes('audio'),'explicit removal lost F5b provenance');
    assert.deepEqual(saved.v2.blobKeys,[],'explicit removal kept the audio blob');
  },
  // Control (must pass before and after): manual relink of missing audio keeps
  // the filename tri-state string and stores the replacement bytes.
  async 'S09-manual-relink'({p,origin}) {
    assert.equal((await seedV2(p,{
      cueText:'[00:00.00]R3 manual relink control',
      media:{audio:{name:'new.wav',bytesBase64:A.toString('base64'),version:'v:a'}},
      omitStoredMedia:true,
    })).committed,true);
    assert.equal(await seedMetadataOnlyState(p),true);
    await begin(p,origin);
    await mediaTab(p);
    assert.ok(await p.locator('.inspector .hint',{hasText:'Thiếu nhạc: new.wav'}).isVisible(),
      'missing audio was not surfaced');
    let n=(await stats(p)).commits;
    await choose(p,'audio','new.wav',B);
    await flush(p);
    await nextWrite(p,n);
    const saved=await snapshot(p,'manual relink');
    assert.equal(json(saved).media.audio,'new.wav','manual relink changed the filename metadata');
    assert.equal(saved.v2.blobHashes.audio?.hash,sha(B),'manual relink did not store the new bytes');
    // F5b provenance (engine rule, session-v2.mjs metadata-only branch): a
    // genuine relink supersedes the replaced legacy key, and a null removal
    // marker is superseded on every metadata-only save.
    assert.ok(superseded(saved).includes('audio'),'relinked audio lost F5b supersede provenance');
    assert.ok(superseded(saved).includes('video'),'null removal marker lost F5b supersede provenance');
  },
  // S10 (B.3 reconciliation): a stored job id is only inert when the bootstrap
  // is not READY or the id is malformed. A valid id reattaches after READY —
  // status poll only, never POST — and a 404 settles honestly and forgets it.
  async 'S10-stale-job'({p,context,origin}) {
    const key='remain-studio-v2-job-id';
    await p.evaluate(key=>sessionStorage.setItem(key,'../evil'),key);
    const renderRequests=[]; const downloads=[];
    p.on('request',r=>{if(r.url().includes('/api/render'))renderRequests.push(`${r.method()} ${r.url()}`);});
    p.on('download',d=>downloads.push(d.suggestedFilename()));
    await begin(p,origin);
    await p.waitForTimeout(2500);
    const errors=[];
    const storedId = await p.evaluate(key=>sessionStorage.getItem(key),key);
    soft(errors,()=>assert.deepEqual(renderRequests,[],'a malformed job id triggered render API traffic'));
    soft(errors,()=>assert.equal(storedId,null,
      'a malformed job id was not cleared'));
    // Valid id: reattach after READY, one status poll, real-server 404, forgotten.
    await p.evaluate(key=>sessionStorage.setItem(key,'stale-r3-job'),key);
    await p.reload();
    await waitBootstrap(p,'ready',12000);
    await p.waitForFunction(()=>!!document.querySelector('footer [role="alert"]'),null,{timeout:12000});
    const alert=await p.locator('footer [role="alert"]').textContent();
    const progressCount=await p.locator('.render-progress').count();
    soft(errors,()=>assert.ok(alert.includes('Render đã mất vì Studio khởi động lại'),
      `404 reattachment did not surface the restart-loss notice (got: ${alert})`));
    soft(errors,()=>assert.deepEqual(renderRequests,['GET '+origin+'/api/render/jobs/stale-r3-job'],
      'reattachment must issue exactly one status poll and no POST /api/render'));
    soft(errors,()=>assert.equal(progressCount,0,'a spent 404 job must not show render progress'));
    const settledId = await p.evaluate(key=>sessionStorage.getItem(key),key);
    soft(errors,()=>assert.equal(settledId,null,
      'a settled 404 reattachment must forget the job id'));
    soft(errors,()=>assert.deepEqual(downloads,[],'stale job id triggered a download'));
    report(errors);
  },
  // S10 across reload (B.3): the first boot reattaches, settles the 404 and
  // forgets the id; the second boot must issue zero render requests.
  async 'S10-reload'({p,context,origin}) {
    const key='remain-studio-v2-job-id';
    await p.evaluate(key=>sessionStorage.setItem(key,'stale-r3-job'),key);
    const renderRequests=[];
    p.on('request',r=>{if(r.url().includes('/api/render'))renderRequests.push(`${r.method()} ${r.url()}`);});
    await begin(p,origin);
    await p.waitForFunction(()=>!!document.querySelector('footer [role="alert"]'),null,{timeout:12000});
    const callsAfterFirstBoot=renderRequests.length;
    await p.reload();
    await waitBootstrap(p,'ready',12000);
    await p.waitForTimeout(2000);
    const jobId=await p.evaluate(key=>sessionStorage.getItem(key),key);
    const errors=[];
    soft(errors,()=>assert.equal(callsAfterFirstBoot,1,
      'the first boot must reattach with exactly one status poll'));
    soft(errors,()=>assert.deepEqual(renderRequests.slice(callsAfterFirstBoot),[],
      'a forgotten job id triggered render API traffic across reload'));
    soft(errors,()=>assert.equal(jobId,null,
      'the job id must stay forgotten across reload'));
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
  console.log(JSON.stringify({chromium:browser.version(),fixtures:{A:sha(A),B:sha(B),video:sha(V),clip:sha(C),green:sha(G)}}));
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