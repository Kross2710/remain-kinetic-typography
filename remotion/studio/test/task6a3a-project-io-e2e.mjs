// From remotion/: node studio/test/task6a3a-project-io-e2e.mjs
//
// Task 6A.3-A — canonical V2 project-file import and export.
//
// Everything here drives the real App controls on a self-started isolated server inside a
// synthetic Chromium profile: no test seam, no dev flag, no production hook. Assertions are
// made against canonical JSON, the real `remain-studio-v2` IndexedDB record, Blob hashes and
// attachment versions — never against a UI notice alone. MP4 export and render-job
// restoration stay disabled for the whole suite (asserted on every bootstrap).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startStudioServer} from '../server.mjs';
import {MAX_PROJECT_FILE_BYTES} from '../editor.mjs';
import {parseAnyProjectFile} from '../editor-v2.mjs';
import {importLyrics} from '../project.mjs';
import {parseProjectFileV2,serializeProjectV2} from '../project-v2.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {
  installQuotaInjector, launchBrowser, openSeedPage, readSessions, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = frequency => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `sine=frequency=${frequency}:duration=2`,'-f','wav','pipe:1']);
const mp4 = (color,duration=2) => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `color=${color}:s=64x64:r=30:d=${duration}`,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',
  '-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);

// Genuine synthetic media, built once per run.
const AUDIO = wav(440);
const VIDEO = mp4('red');
const CLIP = mp4('blue');
const spec = (name,bytes) => ({name,bytesBase64:bytes.toString('base64'),version:`6a3a:${name}`});

// ---- canonical fixtures, built with the real schema modules -------------------
const LYRICS = '[00:00.50]Rồi chữ bắt đầu\n[00:04.00]Và nhịp vẫn còn ở đây\n[00:08.00]Remain';
const cues = (text,limit) => importLyrics(text,limit);
const base = (style,overrides={}) => ({
  version:2,width:720,height:1280,durationInFrames:600,style,
  cues:cues(LYRICS,20),sections:[],showSections:false,...overrides,
});

// DOC_A: every canonical surface at once — timed backgrounds, a video track, a render
// range and both attachment names.
const A_MEDIA = {audio:'alpha.wav',video:'bg-alpha.mp4'};
const A_PROJECT = base(cloneTemplateStyle('whisper'),{
  backgroundEffects:[
    {id:'bg-shade',kind:'lyric-shade',startFrame:30,endFrame:180},
    {id:'bg-whisper',kind:'whisper-atmosphere',startFrame:240,endFrame:420},
  ],
  videoTrack:[{id:'clip-a',mediaId:'src-a',name:'clip-a.mp4',sourceFrames:60,inFrame:0,outFrame:60,muted:false}],
  videoDurationInFrames:60,
  renderRange:{startFrame:30,endFrame:450},
  media:{audio:'alpha.wav',video:'bg-alpha.mp4'},
});
const DOC_A = {version:2,...A_PROJECT};

// DOC_B: landscape, no media, no track — the simplest canonical replacement target.
const DOC_B = {version:2,width:1280,height:720,durationInFrames:300,style:cloneTemplateStyle('classic'),
  cues:cues(LYRICS,10),sections:[],showSections:false};

// A hook cue whose `hookEntrance` is explicitly removed, beside a plain cue whose
// `hookEntrance` is `{id:'none'}`. Three distinct states that must not collapse.
const DOC_HOOK = (() => {
  const style = cloneTemplateStyle('aurora');
  style.effects.hookEntrance = {id:'ink-reveal'};
  const list = cues(LYRICS,10);
  list[0].hook = true;
  list[0].styleOverride = {effects:{hookEntrance:null}};
  list[1].styleOverride = {effects:{hookEntrance:{id:'none'}},appearance:{opacity:0.7}};
  return {version:2,...base(style,{cues:list,durationInFrames:300})};
})();

// Sparse overrides plus two clips sharing one source mediaId on a single track.
const DOC_SHARED = {version:2,...base(cloneTemplateStyle('hk97'),{
  durationInFrames:300,
  videoTrack:[
    {id:'clip-a',mediaId:'shared-src',name:'shared.mp4',sourceFrames:60,inFrame:0,outFrame:30,muted:false},
    {id:'clip-b',mediaId:'shared-src',name:'shared.mp4',sourceFrames:60,inFrame:30,outFrame:60,muted:true},
  ],
  videoDurationInFrames:60,
  cues: (() => {
    const list = cues(LYRICS,10);
    list[0].styleOverride = {typography:{size:0.6},effects:{wordAnim:{id:'karaoke-wipe'}}};
    list[1].attachment = {end:8,segments:[{clipId:'clip-a',offsetFrames:0}]};
    return list;
  })(),
})};

const TEMPLATE_IDS = ['classic','aurora','whisper','indie-rnb','hk97','web-match'];
const TEMPLATE_STRATEGY = {classic:'native',aurora:'native',whisper:'native',
  'indie-rnb':'native',hk97:'native','web-match':'web-match'};

// ---- DOM helpers ---------------------------------------------------------------
const library = p => p.locator('.library');
const button = (p,name) => library(p).getByRole('button',{name,exact:true});
const inspectorButton = (p,name) => p.locator('aside.inspector').getByRole('button',{name,exact:true});
const tab = (p,name) => library(p).getByRole('tab',{name,exact:true}).click();
const inspectorTab = p => p.locator('aside.inspector').getByRole('tab',{name:'Project',exact:true}).click();
const aspect = p => p.locator('.topbar select').first();
const undoButton = p => p.getByRole('button',{name:'Hoàn tác',exact:true}).first();
const redoButton = p => p.getByRole('button',{name:'Làm lại',exact:true}).first();
const flush = p => p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
const footerText = p => p.locator('footer > div');
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:15000},
);
const jsonFile = (json,name) => ({
  name, mimeType:'application/json',
  buffer: Buffer.from(typeof json === 'string' ? json : JSON.stringify(json,null,2)),
});

// ---- deterministic audit (import-while-save-in-flight) --------------------------
// `commits` journals every committed `session/current` write; `holdNext` keeps the next such
// write inside its still-open transaction (bounded expiry so a leaked hold can never wedge a
// run). The scenario arms the hold, proves an actual IndexedDB readwrite transaction is
// outstanding (`active===1`) while the import lands, then releases it.
const auditScript = () => {
  const w = window.audit = {commits:[],active:0,held:false,holdNext:false,expired:false};
  const transaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this,args);
    if (this.name === 'remain-studio-v2' && tx.mode === 'readwrite') {
      w.active++;
      tx.addEventListener('complete', () => { w.active--; });
      tx.addEventListener('abort', () => { w.active--; });
    }
    return tx;
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value,key) {
    const req = put.call(this,value,key);
    if (this.transaction.db.name === 'remain-studio-v2' && key === 'current') {
      const commit = {id:value.writeId,doc:JSON.parse(value.json)};
      this.transaction.addEventListener('complete', () => { w.commits.push(commit); });
      if (w.holdNext) {
        w.holdNext = false;
        w.held = true;
        const until = performance.now() + 8000;
        const loop = () => {
          if (!w.held) return;
          if (performance.now() > until) { w.expired = true; this.transaction.abort(); return; }
          this.get('current').onsuccess = loop;
        };
        loop();
      }
    }
    return req;
  };
};
const armHold = p => p.evaluate(() => { window.audit.holdNext = true; });
const waitHeld = p => p.waitForFunction(() => window.audit.held, null, {timeout:8000});
const releaseHold = p => p.evaluate(() => { window.audit.held = false; });

// ---- session helpers -----------------------------------------------------------
const project = state => JSON.parse(state.v2.current.json);
const keys = state => [...state.v2.blobKeys].sort();

/** Seeds a canonical document (plus optional Blobs) straight through the real algorithms. */
async function seedDoc(p, doc, {blobs={},clips={}}={}) {
  const result = await p.evaluate(async ({doc,blobs,clips}) => {
    const v = await import('/session-v2.mjs');
    const file = value => ({name:value.name,version:value.version,seconds:2,
      blob:new Blob([Uint8Array.from(atob(value.bytesBase64), c=>c.charCodeAt(0))])});
    // Fixture fidelity (IA-05): an omitted attachment stays OMITTED at seed time — the record
    // must carry own-`undefined` children exactly as the product's real algorithms would write.
    // The former `?? null` normalized absent media into explicit nulls, so the suite verified
    // its own fixture instead of the product's omitted→undefined path.
    const names = {audio:doc.media?.audio, video:doc.media?.video};
    const db = await v.openStudioDbV2();
    try {
      const record = v.buildSessionRecordV2({project:doc,length:doc.durationInFrames,media:names});
      return await v.saveSessionV2(db,{record,
        media:{audio:blobs.audio?file(blobs.audio):null,video:blobs.video?file(blobs.video):null},
        clips:Object.fromEntries(Object.entries(clips).map(([id,value])=>[id,file(value)]))});
    } finally {db.close();}
  },{doc,blobs,clips});
  assert.ok(result.committed && !result.quotaExceeded,`seed committed: ${JSON.stringify(result)}`);
  return result;
}

/**
 * The expected own-property classification of a tri-state attachment value carried in a
 * canonical document: `undefined` → 'own-undefined', `null` → 'own-null', string → 'name:<file>'.
 */
const triClass = value => value===undefined?'own-undefined':value===null?'own-null':`name:${value}`;

/**
 * Reads the raw IndexedDB session record's media tri-state IN PAGE and classifies each child
 * as a bounded string: 'omitted' (no own key), 'own-undefined', 'own-null' or 'name:<file>'.
 * The classification must happen in-page because structured cloning across the Playwright
 * boundary cannot distinguish an omitted key from an own-`undefined` value — loose null
 * equality on the cloned snapshot is exactly the blind spot IA-05 identified.
 */
async function rawMedia(p,label) {
  const raw = await p.evaluate(async () => {
    const v = await import('/session-v2.mjs');
    const db = await v.openStudioDbV2();
    try {
      return await new Promise((resolve,reject) => {
        const q = db.transaction(v.SESSION_STORE_V2).objectStore(v.SESSION_STORE_V2).get(v.SESSION_KEY_V2);
        q.onerror = () => reject(q.error);
        q.onsuccess = () => {
          const r = q.result;
          const media = r.media ?? {};
          const prop = k => !Object.hasOwn(media,k) ? 'omitted'
            : media[k] === undefined ? 'own-undefined'
            : media[k] === null ? 'own-null' : `name:${media[k]}`;
          resolve({id:r.writeId,container:Object.hasOwn(r,'media')?'own':'omitted',
            audio:prop('audio'),video:prop('video')});
        };
      });
    } finally { db.close(); }
  });
  console.log(JSON.stringify({label,raw}));
  return raw;
}

async function snapshot(p,label) {
  const state = await readSessions(p);
  const {current,blobKeys,blobHashes,migration} = state.v2;
  console.log(JSON.stringify({label,id:current?.writeId,width:current?project(state).width:null,
    media:current?.media,blobKeys:keys(state),blobHashes,versions:current?.attachmentVersions,
    provenance:current?.supersededLegacyMedia,migration}));
  return state;
}

/** Waits for the next committed write, then records it. */
async function changed(p,old,label) {
  const deadline = Date.now()+10000;
  while (Date.now()<deadline) {
    if ((await readSessions(p)).v2.current.writeId !== old.v2.current.writeId) return snapshot(p,label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}

/** Lets the autosave debounce drain so the durable state is quiescent. */
const idle = (p,label) => p.waitForTimeout(1100).then(() => snapshot(p,label));

async function open(p,origin) {
  await p.goto(origin);
  await waitBootstrap(p,'ready');
  // 6A.3-B.2: the MP4 capability is live in these suites' runtime too — the topbar
  // carries exactly one export trigger and one click opens the render dialog.
  // These suites never submit a render, so the dialog is closed again right away
  // with Escape; the project-file I/O flows below stay untouched.
  const trigger=p.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true});
  await trigger.waitFor();
  assert.equal(await trigger.count(),1);
  assert.equal(await p.locator('[role="dialog"]').count(),0,'No dialog in the closed state');
  await trigger.click();
  await p.getByRole('dialog',{name:'Thiết lập xuất video'}).waitFor();
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
}

async function seeded(p,origin,doc,{blobs={},clips={}}={}) {
  await openSeedPage(p,origin);
  await seedDoc(p,doc,{blobs,clips});
  await open(p,origin);
  return idle(p,'seeded + idle');
}

async function exportProject(p) {
  await tab(p,'Project');
  const downloading = p.waitForEvent('download');
  await button(p,'Lưu project').click();
  const download = await downloading;
  const text = await readFile(await download.path(),'utf8');
  return {name:download.suggestedFilename(),text,json:JSON.parse(text)};
}

async function importProject(p,file) {
  await tab(p,'Project');
  await p.setInputFiles('#lib-project-file',file);
}

/** The canonical oracle: what the App must produce for a document it holds. */
const oracle = (doc,media) => serializeProjectV2({project:doc,media});

// A portable project file carries no session bookkeeping, no live object URLs, no binary
// media and none of the retired V1 shadow fields.
const FORBIDDEN = ['writeId','savedAt','attachmentVersions','supersededLegacyMedia',
  'persistenceKey','blob:','"effect"','"motion"','"past"','"future"'];
function assertPortable(text,json) {
  for (const token of FORBIDDEN) assert.ok(!text.includes(token),`export leaks "${token}"`);
  for (const value of Object.values(json.media ?? {})) {
    assert.ok(value === null || typeof value === 'string',`media must be tri-state: ${value}`);
  }
}

// A rejected file leaves the durable session byte-identical and the in-memory document,
// media sources and history untouched, and reports an accurate error.
async function rejected(p,origin,file,pattern) {
  const before = await seeded(p,origin,DOC_A,{
    blobs:{audio:spec('alpha.wav',AUDIO),video:spec('bg-alpha.mp4',VIDEO)},
    clips:{'src-a':spec('clip-a.mp4',CLIP)},
  });
  await aspect(p).selectOption('wide');
  await flush(p);
  const edited = await changed(p,before,'aspect edit');
  assert.equal(project(edited).width,1280);
  assert.equal(await undoButton(p).isDisabled(),false,'history exists before the rejected import');

  await importProject(p,file);
  await waitFooter(p,pattern);
  assert.equal(await footerText(p).getAttribute('role'),'alert','rejection reports an error');
  const after = await idle(p,'after rejected import');
  assert.deepEqual(after.v2.current,edited.v2.current,'rejected import must not write or replace');
  assert.deepEqual(keys(after),keys(edited),'rejected import must not touch media');
  assert.deepEqual(after.v2.blobHashes,edited.v2.blobHashes);
  assert.equal(await undoButton(p).isDisabled(),false,'rejected import must not reset history');
  assert.equal(project(after).width,1280,'rejected import must not replace the document');
  return {before,edited,after};
}

// ---- scenarios ------------------------------------------------------------------
const SCENARIOS = {
  // §3 a valid V2 file: the whole candidate is validated, then applied coherently.
  async 'valid-v2-import'(p,origin) {
    const before = await seeded(p,origin,DOC_A,{
      blobs:{audio:spec('alpha.wav',AUDIO),video:spec('bg-alpha.mp4',VIDEO)},
      clips:{'src-a':spec('clip-a.mp4',CLIP)},
    });
    await importProject(p,jsonFile(oracle(DOC_B),'import.json'));
    await waitFooter(p,'Đã nạp import.json');
    const after = await changed(p,before,'V2 import');
    assert.equal(project(after).version,2);
    assert.deepEqual(project(after),JSON.parse(oracle(DOC_B)));
    // The imported document owns no attachment: the raw record keeps both children explicitly
    // undefined (the tri-state snapshot of an absent media container), and no Blob survives.
    // Own-property classification — the cloned snapshot cannot distinguish these (IA-05).
    const importedRaw = await rawMedia(p,'valid-v2-import record');
    assert.equal(importedRaw.id,after.v2.current.writeId,'raw record and snapshot agree');
    assert.equal(importedRaw.container,'own','the durable record owns a media container');
    assert.equal(importedRaw.audio,'own-undefined','an omitted attachment is own-undefined, not null');
    assert.equal(importedRaw.video,'own-undefined','an omitted attachment is own-undefined, not null');
    assert.deepEqual(keys(after),[],'a JSON file owns no media');
    await p.reload();
    await waitBootstrap(p,'ready');
    const reloaded = await idle(p,'reload');
    assert.deepEqual(project(reloaded),JSON.parse(oracle(DOC_B)));
    assert.deepEqual(keys(reloaded),[],'the replacement survives a reload');
    const reloadedRaw = await rawMedia(p,'valid-v2-import reloaded record');
    assert.equal(reloadedRaw.id,reloaded.v2.current.writeId,'the reload did not rewrite the record');
    assert.equal(reloadedRaw.audio,'own-undefined','the tri-state survives the reload verbatim');
    assert.equal(reloadedRaw.video,'own-undefined','the tri-state survives the reload verbatim');
  },

  // §3 a version-1 file goes through the existing one-way migration.
  async 'v1-import-migration'(p,origin) {
    const before = await seeded(p,origin,DOC_A);
    const v1 = JSON.stringify({version:1,width:720,height:1280,durationInFrames:300,
      cues:cues(LYRICS,10),sections:[],showSections:false});
    await importProject(p,jsonFile(v1,'legacy-project.json'));
    await waitFooter(p,'File V1 đã được chuyển sang định dạng V2');
    const after = await changed(p,before,'V1 import');
    const json = project(after);
    assert.equal(json.version,2);
    assert.equal(json.style.strategy,'native');
    assert.equal(json.cues.length,3);
    assert.equal('media' in json,false,'a migrated V1 document owns no media');
    // The migrated document satisfies the strict V2 boundary on its own.
    assert.doesNotThrow(() => parseProjectFileV2(after.v2.current.json));
    assert.equal((await exportProject(p)).json.version,2);
  },

  async 'malformed-json'(p,origin) {
    await rejected(p,origin,jsonFile('{','broken.json'),'File project không phải JSON hợp lệ.');
  },

  async 'unsupported-version'(p,origin) {
    await rejected(p,origin,jsonFile({...DOC_B,version:3},'future.json'),
      'Phiên bản file project không được hỗ trợ');
  },

  async 'invalid-nested-canonical'(p,origin) {
    const broken = structuredClone(DOC_B);
    broken.cues[0].words = [];
    await rejected(p,origin,jsonFile(broken,'nested.json'),'Số từ không khớp với lời');
  },

  async 'oversize-file'(p,origin) {
    const pad = 'x'.repeat(MAX_PROJECT_FILE_BYTES);
    await rejected(p,origin,jsonFile({...DOC_B,cues:[...DOC_B.cues,
      {text:pad,start:1,words:[{text:pad,start:1}]}]},'huge.json'),'File project tối đa 1 MiB.');
  },

  // §3 no CAS bypass: a foreign `writeId` inside the file is rejected by the strict schema.
  async 'forged-writeid'(p,origin) {
    await rejected(p,origin,jsonFile({...DOC_B,writeId:'foreign-write-id'},'forged.json'),
      'không hợp lệ');
  },

  // §4 export content: the canonical document, portable metadata only.
  async 'v2-export-content'(p,origin) {
    await seeded(p,origin,DOC_A,{
      blobs:{audio:spec('alpha.wav',AUDIO),video:spec('bg-alpha.mp4',VIDEO)},
      clips:{'src-a':spec('clip-a.mp4',CLIP)},
    });
    const {name,text,json} = await exportProject(p);
    assert.equal(name,'remain-studio-project-v2.json');
    assert.equal(text,oracle(DOC_A,A_MEDIA));
    assertPortable(text,json);
    assert.deepEqual(Object.keys(json.media).sort(),['audio','video']);
    assert.equal(json.media.audio,'alpha.wav');
    assert.equal(json.media.video,'bg-alpha.mp4');
    assert.deepEqual(json.renderRange,{startFrame:30,endFrame:450});
    assert.equal(json.videoTrack.length,1);
    assert.equal(json.backgroundEffects.length,2);
    assert.doesNotThrow(() => parseProjectFileV2(text));
    // Export is idempotent against the canonical serializer: re-parsing the exported file
    // and serializing it again reproduces it byte for byte.
    const reparsed = parseAnyProjectFile(text).project;
    assert.equal(serializeProjectV2({project:reparsed,media:reparsed.media}),text);
  },

  // §8 all six templates survive export → import → export unchanged.
  async 'roundtrip-templates'(p,origin) {
    for (const id of TEMPLATE_IDS) {
      const doc = base(cloneTemplateStyle(id));
      await openSeedPage(p,origin);
      await seedDoc(p,doc);
      await open(p,origin);
      const quiescent = await idle(p,`template ${id} quiescent`);
      const first = await exportProject(p);
      await importProject(p,jsonFile(first.text,`${id}.json`));
      await waitFooter(p,'Đã nạp');
      const second = await exportProject(p);
      assert.equal(second.text,first.text,`template ${id} round-trip`);
      assert.equal(second.json.style.templateId,id);
      assert.equal(second.json.style.strategy,TEMPLATE_STRATEGY[id]);
      const settled = await idle(p,`template ${id} re-import`);
      // A replacement re-baselines the writer (the playhead reset marks the view touched), so
      // the CAS id moves by design. What must not move is the durable content.
      assert.deepEqual(project(settled),JSON.parse(first.text),`template ${id} durable document`);
      assert.deepEqual(settled.v2.current.json,quiescent.v2.current.json,
        `template ${id}: identical bytes store an identical record`);
      assert.deepEqual(keys(settled),keys(quiescent),`template ${id} media registry`);
      assert.deepEqual(settled.v2.blobHashes,quiescent.v2.blobHashes,`template ${id} blob bytes`);
      assert.deepEqual(settled.v2.current.attachmentVersions,quiescent.v2.current.attachmentVersions);
    }
  },

  // §4 sparse overrides and effect slots stay sparse; templateId stays metadata.
  async 'roundtrip-sparse-overrides'(p,origin) {
    const before = await seeded(p,origin,DOC_SHARED,{clips:{'shared-src':spec('shared.mp4',CLIP)}});
    const {text,json} = await exportProject(p);
    assert.equal(json.style.templateId,'hk97');
    assert.deepEqual(json.cues[0].styleOverride,
      {typography:{size:0.6},effects:{wordAnim:{id:'karaoke-wipe'}}});
    assert.equal(json.cues[1].styleOverride,undefined,'an absent override stays absent');
    assert.equal(json.cues[2].styleOverride,undefined);
    await importProject(p,jsonFile(text,'shared.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'shared import');
    assert.deepEqual(project(after),JSON.parse(text));
    assert.equal((await exportProject(p)).text,text);
  },

  // §4 `hookEntrance: null`, `{id:'none'}` and inheritance are three distinct states.
  async 'hookentrance-null-vs-none'(p,origin) {
    const before = await seeded(p,origin,DOC_HOOK);
    const {text,json} = await exportProject(p);
    assert.deepEqual(json.style.effects.hookEntrance,{id:'ink-reveal'});
    assert.equal(json.cues[0].hook,true);
    assert.deepEqual(json.cues[0].styleOverride,{effects:{hookEntrance:null}});
    assert.deepEqual(json.cues[1].styleOverride,
      {appearance:{opacity:0.7},effects:{hookEntrance:{id:'none'}}});
    await importProject(p,jsonFile(text,'hook.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'hook import');
    assert.deepEqual(project(after),JSON.parse(text));
    const reexported = (await exportProject(p)).json;
    assert.deepEqual(reexported.cues[0].styleOverride,{effects:{hookEntrance:null}});
    assert.deepEqual(reexported.cues[1].styleOverride.effects.hookEntrance,{id:'none'});
    assert.notEqual(reexported.cues[0].styleOverride.effects.hookEntrance,
      reexported.cues[1].styleOverride.effects.hookEntrance);
  },

  // §4 perspective, timed backgrounds and background defaults are preserved.
  async 'roundtrip-perspective-backgrounds'(p,origin) {
    const doc = base(cloneTemplateStyle('whisper'),{
      backgroundEffects:[{id:'bg-1',kind:'lyric-shade',startFrame:0,endFrame:120}],
      cues: (() => {
        const list = cues(LYRICS,10);
        list[0].perspective = {aspect:'tall',corners:[
          {x:0.1,y:0.1},{x:0.9,y:0.1},{x:0.9,y:0.9},{x:0.1,y:0.9}]};
        list[0].timing = {startFrame:0,endFrame:120,offsetFrames:6};
        return list;
      })(),
    });
    const before = await seeded(p,origin,doc);
    const {text,json} = await exportProject(p);
    assert.deepEqual(json.backgroundEffects,[{id:'bg-1',kind:'lyric-shade',startFrame:0,endFrame:120}]);
    assert.deepEqual(json.style.backgroundDefaults,doc.style.backgroundDefaults);
    assert.ok(json.style.backgroundDefaults,'the template background defaults are exported');
    assert.deepEqual(json.cues[0].perspective,doc.cues[0].perspective);
    assert.deepEqual(json.cues[0].timing,{startFrame:0,endFrame:120,offsetFrames:6});
    await importProject(p,jsonFile(text,'perspective.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'perspective import');
    assert.deepEqual(project(after),JSON.parse(text));
    assert.equal((await exportProject(p)).text,text);
  },

  // §5 shared clip sources keep one mediaId and one registry entry.
  async 'shared-clip-mediaid'(p,origin) {
    const before = await seeded(p,origin,DOC_SHARED,{clips:{'shared-src':spec('shared.mp4',CLIP)}});
    const {text,json} = await exportProject(p);
    assert.deepEqual(json.videoTrack,DOC_SHARED.videoTrack);
    assert.deepEqual(keys(before),['clip:shared-src'],'one source, one registry entry');
    assert.equal(before.v2.blobHashes['clip:shared-src'].hash,sha(CLIP));
    await importProject(p,jsonFile(text,'shared.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'shared import');
    assert.deepEqual(project(after).videoTrack,DOC_SHARED.videoTrack);
    assert.deepEqual(keys(after),[],'the imported document adopts no source');
  },

  // §4/§5 tri-state attachment metadata: absent, explicit null, relinked string.
  async 'attachment-tristate'(p,origin) {
    const absent = {version:2,...base(cloneTemplateStyle('classic'),{durationInFrames:300})};
    const removed = {...absent,media:{audio:null,video:null}};
    const relinked = {...absent,media:{audio:'alpha.wav',video:null}};
    // Each case states the attachment tri-state the file must carry, as the exact own-property
    // classification the raw record must hold at every checkpoint. An omitted `media` stays
    // OMITTED: the record carries own-`undefined` children (mediaTriState always materializes
    // both keys) and the file carries no `media` container at all. The former `?? null` seed
    // normalization was the fixture defect behind IA-05 — it made the suite verify its own
    // nulls instead of the product's omitted→undefined path. The relinked case carries a real
    // audio Blob so its recorded name is genuinely backed by bytes.
    const cases = [
      [absent,{audio:undefined,video:undefined},'omitted attachment metadata'],
      [removed,{audio:null,video:null},'an explicit removal'],
      [relinked,{audio:'alpha.wav',video:null},'a relinked filename'],
    ];
    const exported = [];
    for (const [index,[doc,media,label]] of cases.entries()) {
      await openSeedPage(p,origin);
      await seedDoc(p,doc,{blobs:media.audio?{audio:spec('alpha.wav',AUDIO)}:{}});
      await open(p,origin);
      const before = await idle(p,`tri-state seeded ${index}`);
      const seededRaw = await rawMedia(p,`tri-state seeded ${index}: ${label}`);
      assert.equal(seededRaw.container,'own','the durable record always owns a media container');
      assert.deepEqual([seededRaw.audio,seededRaw.video],
        [triClass(media.audio),triClass(media.video)],`seeded record carries the ${label} tri-state`);
      const file = await exportProject(p);
      assert.equal(file.text,oracle(doc,media),`export of ${label}`);
      exported.push(file.text);
      // The exported file imports back to exactly itself: verbatim tri-state, no Blob adopted.
      await importProject(p,jsonFile(file.text,`tri-state-${index}.json`));
      await waitFooter(p,'Đã nạp');
      const settled = await changed(p,before,`tri-state import ${index}`);
      assert.deepEqual(project(settled),JSON.parse(file.text));
      assert.deepEqual(keys(settled),[],'a JSON file owns no media: no Blob survives the import');
      const importedRaw = await rawMedia(p,`tri-state imported ${index}: ${label}`);
      assert.equal(importedRaw.id,settled.v2.current.writeId,'raw record and snapshot agree');
      assert.deepEqual([importedRaw.audio,importedRaw.video],
        [triClass(media.audio),triClass(media.video)],`imported record carries the ${label} tri-state verbatim`);
      // A reload restores the same record: same tri-state, raw record and snapshot still agree.
      await p.reload();
      await waitBootstrap(p,'ready');
      const reloaded = await idle(p,`tri-state reloaded ${index}`);
      assert.deepEqual(project(reloaded),JSON.parse(file.text));
      const reloadedRaw = await rawMedia(p,`tri-state reloaded ${index}: ${label}`);
      assert.equal(reloadedRaw.id,reloaded.v2.current.writeId,'raw record and snapshot agree after reload');
      assert.deepEqual([reloadedRaw.audio,reloadedRaw.video],
        [triClass(media.audio),triClass(media.video)],`reloaded record carries the ${label} tri-state`);
    }
    // The three portable forms stay distinct at file level: absent folds the container away,
    // explicit nulls survive, and the string is a real backed filename.
    assert.equal('media' in JSON.parse(exported[0]),false,
      'omitted attachment metadata exports no media container at all');
    assert.deepEqual(JSON.parse(exported[1]).media,{audio:null,video:null},'null stays explicit');
    assert.deepEqual(JSON.parse(exported[2]).media,{audio:'alpha.wav',video:null},'string is the filename');
  },

  // §5/§6 missing-media feedback, and relink writes back to the same mediaId.
  async 'missing-media-relink'(p,origin) {
    const before = await seeded(p,origin,DOC_SHARED);
    await tab(p,'Project');
    await library(p).locator('p[role="status"]').filter({hasText:'Thiếu media:'}).first().waitFor();
    assert.ok((await library(p).locator('p[role="status"]').first().textContent())
      .includes('2 clip video'),'both clips of one source are reported missing');
    const text = (await exportProject(p)).text;
    await importProject(p,jsonFile(text,'relink.json'));
    await waitFooter(p,'Đã nạp relink.json');
    const pre = await idle(p,'imported, sources detached');
    assert.deepEqual(keys(pre),[],'the import adopted no source');
    // The imported document owns no bytes, so its clip source is missing again.
    await tab(p,'Media');
    await library(p).getByText(/Thiếu 2 clip video/).waitFor();
    assert.equal(await library(p).locator('.library-list[aria-label="Clip video"] input[type="file"]').count(),2);
    // Relink the shared source: identity (mediaId + clip ids + trim) must not change.
    await library(p).locator('.library-list[aria-label="Clip video"] input[type="file"]').first()
      .setInputFiles({name:'shared.mp4',mimeType:'video/mp4',buffer:CLIP});
    // The relink is durable state, not a notice: wait until no clip row reports missing media.
    await p.waitForFunction(
      () => ![...document.querySelectorAll('.library-list[aria-label="Clip video"] li')]
        .some(row => row.textContent.includes('thiếu media')),
      undefined, {timeout:30000});
    const state = await changed(p,pre,'relink');
    assert.deepEqual(project(state).videoTrack,DOC_SHARED.videoTrack);
    assert.deepEqual(keys(state),['clip:shared-src'],'relink reuses the same mediaId slot');
    assert.equal(state.v2.blobHashes['clip:shared-src'].hash,sha(CLIP));
    // Clip relink never touches the audio/video attachment slots: DOC_SHARED carries no media,
    // so the record keeps the document's own-undefined tri-state (the fixture defect used to seed
    // explicit nulls here, which a cloned snapshot cannot even distinguish — IA-05).
    const relinkedRaw = await rawMedia(p,'relink record');
    assert.equal(relinkedRaw.id,state.v2.current.writeId,'raw record and snapshot agree');
    assert.equal(relinkedRaw.audio,'own-undefined','a clip relink never touches the audio slot');
    assert.equal(relinkedRaw.video,'own-undefined','a clip relink never touches the video slot');
    assert.ok(before.v2.current.writeId !== state.v2.current.writeId,'relink is a real commit');
    // A fresh attachment version is asserted directly, not inferred: relinking the SAME mediaId
    // slot with different bytes under the same filename must move the version and the stored
    // hash, while the slot count, the track identity and every unrelated attachment stay put.
    const firstVersion = state.v2.blobHashes['clip:shared-src'].version;
    const firstHash = state.v2.blobHashes['clip:shared-src'].hash;
    assert.ok(firstVersion,'the relink issues a real attachment version');
    assert.equal(firstVersion,state.v2.current.attachmentVersions['clip:shared-src'],
      'the registry version is the record version');
    await library(p).locator('.library-list[aria-label="Clip video"] input[type="file"]').first()
      .setInputFiles({name:'shared.mp4',mimeType:'video/mp4',buffer:VIDEO});
    const relinked = await changed(p,state,'relink with new bytes');
    const secondVersion = relinked.v2.blobHashes['clip:shared-src'].version;
    const secondHash = relinked.v2.blobHashes['clip:shared-src'].hash;
    assert.ok(secondVersion,'the second relink issues a version');
    assert.notEqual(secondVersion,firstVersion,'a relink never reuses a prior attachment version');
    assert.equal(secondVersion,relinked.v2.current.attachmentVersions['clip:shared-src'],
      'the registry agrees with the record');
    assert.equal(secondHash,sha(VIDEO),'new bytes under the same filename are stored');
    assert.notEqual(secondHash,firstHash,'the stored bytes actually changed');
    assert.deepEqual(keys(relinked),['clip:shared-src'],'still one shared mediaId slot');
    assert.deepEqual(project(relinked).videoTrack,project(state).videoTrack,
      'track identity is unchanged by a relink');
    assert.deepEqual(project(relinked).cues[1].attachment,project(state).cues[1].attachment,
      'the unrelated cue-level attachment is untouched by a relink');
  },

  // §4 the canonical duration survives media shorter than the document. Three distinct things
  // must not be conflated: the CANONICAL duration (the document JSON), the PLAYBACK projection
  // (what bound media can actually drive — asserted in the R4 suite's shortMedia), and ATTACHMENT
  // OWNERSHIP (which Blobs the record holds). An import is a replacement boundary that detaches
  // media: the audio Blob is pruned, so the before/after hashes are NOT identical — the suite no
  // longer claims otherwise.
  async 'canonical-duration-shorter-media'(p,origin) {
    const doc = {version:2,...A_PROJECT,media:{audio:'alpha.wav'}};
    const before = await seeded(p,origin,doc,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    assert.equal(project(before).durationInFrames,600);
    assert.deepEqual(keys(before),['audio'],'the seeded record owns exactly the audio Blob');
    const {text,json} = await exportProject(p);
    assert.equal(json.durationInFrames,600,'export keeps the canonical duration');
    await importProject(p,jsonFile(text,'long.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'duration import');
    assert.equal(project(after).durationInFrames,600,'the import keeps the canonical duration');
    // Attachment ownership: the import is a replacement boundary — the audio Blob is detached and
    // pruned, so the hashes before and after are NOT identical. The canonical duration does not move.
    assert.deepEqual(keys(after),[],'the import adopts no media: the audio Blob is pruned');
    assert.notDeepEqual(after.v2.blobHashes,before.v2.blobHashes,
      'an import that detaches media does NOT leave identical hashes');
    await p.reload();
    await waitBootstrap(p,'ready');
    const reloaded = await idle(p,'reload');
    assert.equal(project(reloaded).durationInFrames,600,
      'a 2 s media file never shortens the 20 s canonical document');
    assert.deepEqual(keys(reloaded),[],'the detached ownership survives the reload');
  },

  // §5 a dormant background-video attachment is reported, not silently dropped.
  async 'dormant-background-video-safety'(p,origin) {
    const doc = {version:2,...A_PROJECT,videoTrack:undefined,videoDurationInFrames:undefined,
      media:{audio:'alpha.wav',video:'bg-alpha.mp4'}};
    const before = await seeded(p,origin,doc,{
      blobs:{audio:spec('alpha.wav',AUDIO),video:spec('bg-alpha.mp4',VIDEO)},
    });
    assert.equal(project(before).media.video,'bg-alpha.mp4');
    assert.deepEqual(keys(before),['audio','video']);
    const {text,json} = await exportProject(p);
    assert.equal(json.media.video,'bg-alpha.mp4');
    await importProject(p,jsonFile(text,'dormant.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'dormant import');
    assert.equal(project(after).media.video,'bg-alpha.mp4','attachment metadata survives');
    assert.equal(after.v2.current.media.video,'bg-alpha.mp4');
    // Task 6A.3-A-R2-B (IA-02): an import is a replacement boundary, so the engine retires
    // the previous document's owned recovery keys in the same transaction (approved design
    // §2.3: unconditional `audio`/`video` plus every previous `clip:<mediaId>`). This
    // document owns audio + video and no clips, so the boundary is exactly that pair. The
    // set blocks legacy retry restoration only; it deletes no blob and blocks no relink.
    assert.deepEqual(after.v2.current.supersededLegacyMedia,['audio','video'],
      'the replacement boundary retires exactly the keys the previous document owned');
    await tab(p,'Project');
    await library(p).locator('p[role="status"]').filter({hasText:'bg-alpha.mp4'}).first().waitFor();
    assert.equal((await exportProject(p)).json.media.video,'bg-alpha.mp4');
  },

  // §3/§5 an import that lands while a local save is in flight still wins coherently. The hold
  // barrier proves an ACTUAL IndexedDB readwrite transaction is outstanding (active===1) while the
  // import lands — a pagehide flush alone is NOT the proof (IA-05). The import's durable write
  // queues behind the held transaction; on release the held save commits first, then the import,
  // and the replacement wins.
  async 'import-while-save-in-flight'(p,origin) {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_A,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    // The audit wrappers install before the navigating open so the held transaction and both
    // commits are visible from this scenario's first App write.
    await p.addInitScript(auditScript);
    await open(p,origin);
    const before = await idle(p,'seeded + idle');
    // Arm the hold, then trigger the save with a real edit: the transaction opens and is held
    // inside IDB (bounded 8 s expiry so a leaked hold can never wedge a run) while the import lands.
    await armHold(p);
    await aspect(p).selectOption('wide');
    await flush(p); // pagehide forces the in-flight write of the edited document
    await waitHeld(p);
    const heldTrace = await p.evaluate(() => ({
      active:window.audit.active, expired:window.audit.expired,
      commitCount:window.audit.commits.length,
    }));
    assert.equal(heldTrace.active,1,
      'a real IndexedDB readwrite transaction is outstanding during the import');
    assert.equal(heldTrace.expired,false,'the hold has not expired');
    // The import lands in memory while its durable write queues behind the held transaction.
    await importProject(p,jsonFile(oracle(DOC_B),'mid.json'));
    await waitFooter(p,'Đã nạp');
    await releaseHold(p);
    // Both the held aspect edit and the import must commit, in order, after release.
    await p.waitForFunction(([count]) => window.audit.active===0 && window.audit.commits.length>=count,
      [heldTrace.commitCount+2], {timeout:10000});
    const trace = await p.evaluate(() => ({
      expired:window.audit.expired,
      docs:window.audit.commits.map(c => c.doc?.durationInFrames ?? null),
    }));
    assert.equal(trace.expired,false,'the hold never expired');
    assert.deepEqual(trace.docs.slice(-2),[600,300],
      'the held aspect edit commits first, then the import — the replacement wins');
    const after = await changed(p,before,'import during held save');
    assert.deepEqual(project(after),JSON.parse(oracle(DOC_B)),
      'the imported document is what durable storage ends up holding');
    assert.ok(after.v2.current.writeId !== before.v2.current.writeId);
    await p.reload();
    await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),JSON.parse(oracle(DOC_B)),
      'no stale write resurrects the replaced document');
  },

  // §5 a completed clip probe cannot republish media into the replaced document.
  async 'import-after-clip-probe'(p,origin) {
    const before = await seeded(p,origin,DOC_A,{
      blobs:{audio:spec('alpha.wav',AUDIO)},clips:{'src-a':spec('clip-a.mp4',CLIP)},
    });
    await tab(p,'Media');
    await p.setInputFiles('#lib-clips-file',{name:'clip-b.mp4',mimeType:'video/mp4',buffer:CLIP});
    // The real probe finishes before the import: two clip rows, two published Blobs.
    await p.waitForFunction(
      () => document.querySelectorAll('.library-list[aria-label="Clip video"] li').length===2,
      undefined, {timeout:30000});
    await idle(p,'probe settled');
    const probed = await snapshot(p,'after clip probe');
    const clipKeys = keys(probed).filter(key=>key.startsWith('clip:'));
    assert.equal(clipKeys.length,2,'the probe published a real clip blob');
    assert.ok(clipKeys.includes('clip:src-a'),'the seeded source keeps its identity');
    const fresh = clipKeys.find(key=>key!=='clip:src-a');
    assert.ok(fresh,'a new clip gets its own source id');
    assert.equal(probed.v2.blobHashes[fresh].hash,sha(CLIP),'the new source stores its own bytes');
    await importProject(p,jsonFile(oracle(DOC_B),'probe.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,probed,'import during probe');
    // DOC_B declares no video layer; neither a queued probe nor a stale callback may add one.
    assert.equal('videoTrack' in project(after),false);
    assert.deepEqual(project(after),JSON.parse(oracle(DOC_B)));
    await p.waitForTimeout(2500); // let any outstanding probe or queued write resolve
    const settled = await idle(p,'after probe settles');
    assert.deepEqual(settled.v2.current,after.v2.current,'no late probe write');
    assert.deepEqual(keys(settled),[],'no media republished from the replaced document');
  },

  // §3/§5 a foreign writer wins CAS; the import applies in memory and the writer latches.
  async 'import-under-foreign-writer-conflict'(p,origin) {
    const before = await seeded(p,origin,DOC_A,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    const winner = await p.context().newPage();
    await open(winner,origin);
    winner.once('dialog',d=>d.accept());
    await winner.locator('.topbar').getByRole('button',{name:'Project video mới',exact:true}).click();
    const foreign = await changed(winner,before,'foreign replacement');
    assert.deepEqual(keys(foreign),[]);
    await winner.close();

    await importProject(p,jsonFile(oracle(DOC_B),'local.json'));
    await waitFooter(p,'Đã nạp');
    await p.getByText('Phiên đã thay đổi ở tab khác.',{exact:false}).waitFor();
    await p.waitForTimeout(1200);
    const after = await snapshot(p,'after latched conflict');
    assert.deepEqual(after.v2.current,foreign.v2.current,'a latched writer never overwrites the winner');
    // The in-memory document is still the imported one, and exporting it proves that.
    assert.deepEqual((await exportProject(p)).json,JSON.parse(oracle(DOC_B)));
  },

  // §3 a render job id can never belong to a replaced document. The stale id is planted BEFORE
  // the first bootstrap: B.3 restoration is active on BOOTSTRAP_READY, so a valid-format stale id
  // is polled once, the real server 404s (restart loss), and the authorized 404 path forgets it
  // with the restart-loss error. A second explicit check then plants a valid job id WITHOUT
  // reloading and proves loadProjectV2 actively clears a PRESENT id during import (the import's
  // own write proves the clear) — with zero render traffic, no dialog, no progress at every
  // checkpoint, and the boot #1 404 forget verified above.
  async 'stale-render-job-inert'(p,origin) {
    const renders = [];
    p.on('request',request => {if (request.url().includes('/api/render')) renders.push({method:request.method(),url:request.url()});});
    await openSeedPage(p,origin);
    await p.evaluate(() => window.sessionStorage.setItem('remain-studio-v2-job-id','stale-job-6a3a'));
    await seedDoc(p,DOC_A);
    await open(p,origin); // bootstrap #1 sees the stale id; restoration polls it
    await waitFooter(p,'Render đã mất vì Studio khởi động lại.');
    assert.equal(await p.evaluate(() => window.sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'the authorized 404 path forgets the stale job id');
    assert.deepEqual(renders.filter(r => r.method === 'POST'),[],'no POST render request for a stale job id');
    assert.ok(renders.every(r => r.method === 'GET' && r.url.endsWith('/jobs/stale-job-6a3a')),
      'restoration polls only the stale job id');
    assert.equal(await p.locator('[role="dialog"]').count(),0,'no export dialog for a stale job id');
    assert.equal(await p.locator('.render-progress').count(),0,'no render progress for a stale job id');
    await p.reload();
    await waitBootstrap(p,'ready'); // bootstrap #2 sees no id — silent
    const settledRenders = renders.length;
    await p.waitForTimeout(1200);
    assert.equal(renders.length,settledRenders,'a forgotten id stays silent across reload');
    assert.equal(await p.evaluate(() => window.sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'the stale job id stays forgotten');
    assert.equal(await p.locator('[role="dialog"]').count(),0,'no export dialog after reload');
    assert.equal(await p.locator('.render-progress').count(),0,'no render progress after reload');
    // Second explicit check: plant a valid id with NO reload, then prove the import's
    // loadProjectV2 actively clears a PRESENT id (not merely keeps it absent).
    await p.evaluate(() => window.sessionStorage.setItem('remain-studio-v2-job-id','stale-job-6a3a-before-import'));
    const before = await idle(p,'seeded + idle');
    await importProject(p,jsonFile(oracle(DOC_B),'job.json'));
    await waitFooter(p,'Đã nạp');
    await changed(p,before,'import clears the planted job id');
    assert.equal(await p.evaluate(() => window.sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'the import actively clears a planted job id');
    assert.equal(renders.length,settledRenders,'planting and importing a valid id causes zero render traffic');
    assert.deepEqual(renders.filter(r => r.method === 'POST'),[],'no POST render request from a planted job id');
    assert.equal(await p.locator('[role="dialog"]').count(),0,'no export dialog after import');
    assert.equal(await p.locator('.render-progress').count(),0,'no render progress after import');
  },

  // §3 the document history boundary: an import starts a fresh history. The replacement commit
  // is proven, not assumed — `changed` is baselined against the EDITED state so only the import's
  // write can satisfy it — and the two canonical documents are distinguishable (600 vs 300 frames).
  async 'history-boundary'(p,origin) {
    const before = await seeded(p,origin,DOC_A);
    assert.equal(await undoButton(p).isDisabled(),true,'a restored session starts with no history');
    assert.equal(await redoButton(p).isDisabled(),true);
    await aspect(p).selectOption('wide');
    await flush(p);
    const edited = await changed(p,before,'aspect edit');
    assert.equal(await undoButton(p).isDisabled(),false,'an edit creates history');
    assert.equal(project(edited).width,1280,'the edited document is the wide DOC_A');
    assert.equal(project(edited).durationInFrames,600,'the edited document is still DOC_A (600 frames)');
    await importProject(p,jsonFile(oracle(DOC_B),'history.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,edited,'import');
    assert.equal(project(after).width,1280,'the replacement document is wide');
    assert.equal(project(after).durationInFrames,300,'the replacement document is DOC_B (300 frames)');
    assert.notEqual(project(edited).durationInFrames,project(after).durationInFrames,
      'the two canonical documents are distinguishable');
    assert.deepEqual(project(after),JSON.parse(oracle(DOC_B)),
      'durable storage holds exactly the imported document');
    assert.equal(await undoButton(p).isDisabled(),true,'import resets the history boundary');
    assert.equal(await redoButton(p).isDisabled(),true);
  },

  // §8 repeated export/import does not accumulate anything.
  async 'reimport-idempotent'(p,origin) {
    const before = await seeded(p,origin,DOC_A,{
      blobs:{audio:spec('alpha.wav',AUDIO),video:spec('bg-alpha.mp4',VIDEO)},
      clips:{'src-a':spec('clip-a.mp4',CLIP)},
    });
    const first = await exportProject(p);
    assert.equal(first.text,oracle(DOC_A,A_MEDIA));
    for (let pass=0; pass<2; pass+=1) {
      await importProject(p,jsonFile(first.text,`pass-${pass}.json`));
      await waitFooter(p,'Đã nạp');
      const again = await exportProject(p);
      assert.equal(again.text,first.text,`pass ${pass} is byte-identical`);
      const settled = await idle(p,`pass ${pass}`);
      // The replacement re-baselines the writer and detaches the live sources, so clip Blobs are
      // pruned; nothing may be invented, rewritten or accumulated.
      assert.deepEqual(settled.v2.current.json,before.v2.current.json,
        `pass ${pass}: identical bytes store an identical record`);
      assert.deepEqual(project(settled),JSON.parse(first.text));
      assert.deepEqual(keys(settled).filter(key=>key.startsWith('clip:')),[],
        `pass ${pass}: the replacement adopts no clip source`);
      for (const [key,value] of Object.entries(settled.v2.blobHashes)) {
        assert.deepEqual(value,before.v2.blobHashes[key],`pass ${pass}: ${key} bytes unchanged`);
      }
      for (const token of ['"effect"','"motion"','"past"','"future"','writeId','supersededLegacyMedia']) {
        assert.ok(!again.text.includes(token),`pass ${pass} accumulated ${token}`);
      }
    }
  },

  // §6 the Inspector's Project tab exposes the same canonical capability.
  async 'inspector-project-controls'(p,origin) {
    const before = await seeded(p,origin,DOC_A);
    await inspectorTab(p);
    const downloading = p.waitForEvent('download');
    await inspectorButton(p,'Lưu project').click();
    const text = await readFile(await (await downloading).path(),'utf8');
    assert.equal(text,oracle(DOC_A,undefined));
    await p.setInputFiles('#project-file',jsonFile(oracle(DOC_B),'inspector.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'inspector import');
    assert.deepEqual(project(after),JSON.parse(oracle(DOC_B)));
  },
};

// ---- harness --------------------------------------------------------------------
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await launchBrowser();
  for (const name of Object.keys(SCENARIOS)) {
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    const errors = [];
    context.on('page',p => p.on('pageerror',error => errors.push(error.message)));
    try {
      await installQuotaInjector(context);
      await SCENARIOS[name](await context.newPage(),origin);
      assert.deepEqual(errors,[],`uncaught page errors in ${name}`);
      console.log('PASS',name);
    } catch (error) {
      console.error('FAIL',name,error);
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}