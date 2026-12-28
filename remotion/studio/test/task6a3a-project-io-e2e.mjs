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

// ---- session helpers -----------------------------------------------------------
const project = state => JSON.parse(state.v2.current.json);
const keys = state => [...state.v2.blobKeys].sort();

/** Seeds a canonical document (plus optional Blobs) straight through the real algorithms. */
async function seedDoc(p, doc, {blobs={},clips={}}={}) {
  const result = await p.evaluate(async ({doc,blobs,clips}) => {
    const v = await import('/session-v2.mjs');
    const file = value => ({name:value.name,version:value.version,seconds:2,
      blob:new Blob([Uint8Array.from(atob(value.bytesBase64), c=>c.charCodeAt(0))])});
    const names = {audio:doc.media?.audio ?? null, video:doc.media?.video ?? null};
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
  // The MP4 capability boundary holds for the whole suite: export stays off, and no
  // render dialog can be opened, while project-file I/O is live.
  await p.locator('.topbar').getByText('Chưa hỗ trợ xuất MP4; tính năng này sẽ có ở Task 6A.3-B.',{exact:true}).waitFor();
  assert.equal(await p.locator('[role="dialog"]').count(),0);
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
    // The imported document owns no attachment: neither name is set and no Blob survives.
    assert.ok(after.v2.current.media.audio==null&&after.v2.current.media.video==null,
      `no attachment survives: ${JSON.stringify(after.v2.current.media)}`);
    assert.deepEqual(keys(after),[],'a JSON file owns no media');
    await p.reload();
    await waitBootstrap(p,'ready');
    const reloaded = await idle(p,'reload');
    assert.deepEqual(project(reloaded),JSON.parse(oracle(DOC_B)));
    assert.deepEqual(keys(reloaded),[],'the replacement survives a reload');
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
    const exported = [];
    // Each case states the attachment tri-state the file must carry. With nothing attached the
    // record's null form is what a reload restores, so an omitted `media` serializes as explicit
    // nulls — a documented normalization, never a fabricated filename. The relinked case carries
    // a real audio Blob so its recorded name is genuinely backed by bytes.
    const cases = [
      [absent,{audio:null,video:null},'omitted attachment metadata'],
      [removed,{audio:null,video:null},'an explicit removal'],
      [relinked,{audio:'alpha.wav',video:null},'a relinked filename'],
    ];
    for (const [doc,media,label] of cases) {
      await openSeedPage(p,origin);
      await seedDoc(p,doc,{blobs:media.audio?{audio:spec('alpha.wav',AUDIO)}:{}});
      await open(p,origin);
      await idle(p,'tri-state seeded');
      const file = await exportProject(p);
      assert.equal(file.text,oracle(doc,media),`export of ${label}`);
      exported.push(file.text);
    }
    assert.deepEqual(JSON.parse(exported[0]).media,{audio:null,video:null},
      'omitted attachment metadata serializes as the record null form');
    assert.deepEqual(JSON.parse(exported[1]).media,{audio:null,video:null},'null stays explicit');
    assert.deepEqual(JSON.parse(exported[2]).media,{audio:'alpha.wav',video:null},'string is the filename');
    // Each of the three files imports back to exactly itself.
    for (const [index,text] of exported.entries()) {
      await importProject(p,jsonFile(text,`tri-state-${index}.json`));
      await waitFooter(p,'Đã nạp');
      const settled = await idle(p,`tri-state import ${index}`);
      assert.deepEqual(project(settled),JSON.parse(text));
      assert.deepEqual(settled.v2.current.media,JSON.parse(text).media ?? {audio:null,video:null});
    }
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
    assert.deepEqual(state.v2.current.media,{audio:null,video:null});
    assert.ok(before.v2.current.writeId !== state.v2.current.writeId,'relink is a real commit');
  },

  // §4 the canonical duration survives media shorter than the document.
  async 'canonical-duration-shorter-media'(p,origin) {
    const doc = {version:2,...A_PROJECT,media:{audio:'alpha.wav'}};
    const before = await seeded(p,origin,doc,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    assert.equal(project(before).durationInFrames,600);
    const {text,json} = await exportProject(p);
    assert.equal(json.durationInFrames,600,'export keeps the canonical duration');
    await importProject(p,jsonFile(text,'long.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'duration import');
    assert.equal(project(after).durationInFrames,600);
    await p.reload();
    await waitBootstrap(p,'ready');
    assert.equal(project(await idle(p,'reload')).durationInFrames,600,
      'a 2 s media file never shortens the 20 s canonical document');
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

  // §3/§5 an import that lands while a save is in flight still wins coherently.
  async 'import-while-save-in-flight'(p,origin) {
    const before = await seeded(p,origin,DOC_A,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    await aspect(p).selectOption('wide');
    await flush(p); // in-flight write of the edited document
    await importProject(p,jsonFile(oracle(DOC_B),'mid.json'));
    await waitFooter(p,'Đã nạp');
    const after = await changed(p,before,'import during save');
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

  // §3 a render job id can never belong to a replaced document.
  async 'stale-render-job-inert'(p,origin) {
    const before = await seeded(p,origin,DOC_A);
    await p.evaluate(() => window.sessionStorage.setItem('remain-studio-v2-job-id','stale-job-6a3a'));
    const renders = [];
    p.on('request',request => {if (request.url().includes('/api/render')) renders.push(request.url());});
    await importProject(p,jsonFile(oracle(DOC_B),'job.json'));
    await waitFooter(p,'Đã nạp');
    await changed(p,before,'import clears the job id');
    assert.equal(await p.evaluate(() => window.sessionStorage.getItem('remain-studio-v2-job-id')),null);
    assert.deepEqual(renders,[],'no render API call from a stale job id');
    assert.equal(await p.locator('[role="dialog"]').count(),0);
  },

  // §3 the document history boundary: an import starts a fresh history.
  async 'history-boundary'(p,origin) {
    const before = await seeded(p,origin,DOC_A);
    assert.equal(await undoButton(p).isDisabled(),true,'a restored session starts with no history');
    assert.equal(await redoButton(p).isDisabled(),true);
    await aspect(p).selectOption('wide');
    await flush(p);
    await changed(p,before,'aspect edit');
    assert.equal(await undoButton(p).isDisabled(),false,'an edit creates history');
    await importProject(p,jsonFile(oracle(DOC_B),'history.json'));
    await waitFooter(p,'Đã nạp');
    await changed(p,before,'import');
    assert.equal(await undoButton(p).isDisabled(),true,'import resets the history boundary');
    assert.equal(await redoButton(p).isDisabled(),true);
    assert.equal(project(await readSessions(p)).width,1280);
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