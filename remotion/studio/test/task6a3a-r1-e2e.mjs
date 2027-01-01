// From remotion/: node studio/test/task6a3a-r1-e2e.mjs
//
// Task 6A.3-A-R1 — App-level project-file I/O remediation regressions.
//
// IA-01: a stale asynchronous project-file read must never replace a newer imported
// document, a reset session, bound media, or publish an obsolete error. The read is
// held deterministically by a File.prototype.text hook inside the isolated browser
// context — the same technique as the original independent reproduction — and
// released in a controlled order. Assertions inspect canonical JSON, the real
// `remain-studio-v2` record (writeId, attachmentVersions, blob keys/hashes) and the
// state after a reload.
//
// IA-03: the export must never produce a file the App's own 1 MiB import limit would
// reject. Actual UTF-8 byte counts are used (Blob.size on the page, Buffer.byteLength
// here — never string length). When the canonical pretty form exceeds the limit, the
// compact canonical serialization of the same validated document is the fallback; when
// even that does not fit, the export fails honestly with no download and no state
// mutation.
//
// Native MP4 export is live since 6A.3-B.2, but this suite never exports (it tracks
// zero /api/render requests throughout); render-job restoration stays disabled until B.3.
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

// Diagnostic checkpoints (TRACE=1) used to localise resource spikes during runs.
const trace = label => {
  if (!process.env.TRACE) return;
  const m = process.memoryUsage();
  const mb = v => (v / 1048576).toFixed(0);
  console.error(`[trace ${Date.now() % 100000}] ${label} rss=${mb(m.rss)} heap=${mb(m.heapUsed)} ext=${mb(m.external)} ab=${mb(m.arrayBuffers)}`);
};

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = frequency => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `sine=frequency=${frequency}:duration=2`,'-f','wav','pipe:1']);
const mp4 = (color,duration=2) => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `color=${color}:s=64x64:r=30:d=${duration}`,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',
  '-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);

// Genuine synthetic media, built once per run.
const AUDIO_A = wav(440);
const AUDIO_B = wav(880);
const VIDEO = mp4('red');
const CLIP = mp4('blue');
const spec = (name,bytes) => ({name,bytesBase64:bytes.toString('base64'),version:`6a3ar1:${name}`});

// ---- canonical fixtures, built with the real schema modules -------------------
const LYRICS = '[00:00.50]Rồi chữ bắt đầu\n[00:04.00]Và nhịp vẫn còn ở đây\n[00:08.00]Remain';
const cues = (text,limit) => importLyrics(text,limit);
const classic = () => cloneTemplateStyle('classic');
const base = (style,overrides={}) => ({version:2,width:720,height:1280,durationInFrames:600,style,
  cues:cues(LYRICS,20),sections:[],showSections:false,...overrides});

// IA-01 cast: plainly distinguishable canonical documents (the V2 validator admits only
// 720×1280 and 1280×720, so distinction rides on duration and cue text).
const SEED = {...base(classic())};
const SEED_AUDIO = {...base(classic(),{media:{audio:'song.wav'}})};
const EARLIER = {...base(classic(),{durationInFrames:450,
  cues:cues('[00:00.50]Earlier document',20)})};
const LATER = {...base(classic(),{width:1280,height:720,durationInFrames:900,
  cues:cues('[00:00.50]Later document',20)})};
const DOC_A3 = {...base(classic(),{durationInFrames:500,cues:cues('[00:00.50]Three A',20)})};
const DOC_B3 = {...base(classic(),{width:1280,height:720,durationInFrames:550,
  cues:cues('[00:00.50]Three B',20)})};
const DOC_C3 = {...base(classic(),{durationInFrames:620,cues:cues('[00:00.50]Three C',20)})};

// The original IA-03 fixture shape: 480 cues × 32 one-character words, 60000 frames.
// The compact canonical form fits the import limit; the pretty form does not.
const largeCues = word => Array.from({length:480},(_,i)=>({
  start:i*4,text:Array(32).fill(word).join(' '),
  words:Array.from({length:32},(_,j)=>({text:word,start:i*4+j/10})),
}));
const LARGE = {...base(classic(),{durationInFrames:60000,cues:largeCues('a')})};
const LARGE_CANONICAL = JSON.parse(serializeProjectV2({project:LARGE}));
const LARGE_COMPACT = JSON.stringify(LARGE_CANONICAL);
// Multibyte variant: the pretty form exceeds the limit while the compact form still fits.
const LARGE_MB = {...base(classic(),{durationInFrames:60000,cues:largeCues('ữ')})};
const LARGE_MB_CANONICAL = JSON.parse(serializeProjectV2({project:LARGE_MB}));
const LARGE_MB_COMPACT = JSON.stringify(LARGE_MB_CANONICAL);

// A document whose canonical pretty export sits at the boundary: the largest fixture of
// this cue shape whose pretty form still fits the import limit (one more cue exceeds it).
const justUnderDoc = (() => {
  const docAt = n => ({...base(classic(),{durationInFrames:120*n+60,cues:largeCues('a').slice(0,n)})});
  let n = 479;
  while (Buffer.byteLength(serializeProjectV2({project:docAt(n)}))>MAX_PROJECT_FILE_BYTES) n -= 1;
  assert.ok(n>1 && Buffer.byteLength(serializeProjectV2({project:docAt(n)}))<=MAX_PROJECT_FILE_BYTES,
    'the boundary fixture must fit the limit');
  assert.ok(Buffer.byteLength(serializeProjectV2({project:docAt(n+1)}))>MAX_PROJECT_FILE_BYTES,
    'one more cue must exceed the limit — the fixture sits at the boundary');
  return docAt(n);
})();

// A compact form that exceeds the 1 MiB byte limit while staying within the UTF-16
// code-unit limit — a string-length check would wrongly accept it, byte accounting must
// reject it. Search deterministically for the first such size.
const overLimit = (() => {
  for (let n=600; n<=1600; n+=25) {
    const doc = {...base(classic(),{durationInFrames:120*n+60,cues:Array.from({length:n},(_,i)=>({
      start:i*4,text:Array(40).fill('ữ').join(' '),
      words:Array.from({length:40},(_,j)=>({text:'ữ',start:i*4+j/10})),
    }))})};
    const compact = JSON.stringify(JSON.parse(serializeProjectV2({project:doc})));
    if (Buffer.byteLength(compact)>MAX_PROJECT_FILE_BYTES && compact.length<=MAX_PROJECT_FILE_BYTES) {
      return {doc,compact};
    }
  }
  assert.fail('no byte-vs-string discriminating over-limit fixture found');
})();

// Fixture preconditions: every IA-03 scenario must rest on the sizes it claims.
assert.ok(Buffer.byteLength(LARGE_COMPACT)<=MAX_PROJECT_FILE_BYTES,'large compact fixture must be importable');
assert.ok(Buffer.byteLength(serializeProjectV2({project:LARGE}))>MAX_PROJECT_FILE_BYTES,'large pretty form must exceed the limit');
assert.ok(Buffer.byteLength(LARGE_MB_COMPACT)<=MAX_PROJECT_FILE_BYTES,'multibyte compact must fit');
assert.ok(Buffer.byteLength(serializeProjectV2({project:LARGE_MB}))>MAX_PROJECT_FILE_BYTES,'multibyte pretty must exceed');
trace('fixtures built');

// ---- deterministic File.text hold ----------------------------------------------
// A read whose name is in holdNames resolves only once releaseNames contains that
// name; rejectNames makes the read fail at release. All state lives inside the isolated
// page context and is reset by navigation.
const holdScript = () => {
  const w = window.audit = {holdNames:[],rejectNames:[],releaseNames:[],held:[]};
  const text = File.prototype.text;
  File.prototype.text = async function (...args) {
    const result = await text.apply(this, args);
    if (w.holdNames.includes(this.name) && !w.held.includes(this.name)) {
      w.held.push(this.name);
      while (!w.releaseNames.includes(this.name)) await new Promise(r => setTimeout(r, 25));
    }
    if (w.rejectNames.includes(this.name)) throw Error('simulated read failure');
    return result;
  };
};
const armHold = (p,...names) => p.evaluate(ns => {window.audit.holdNames.push(...ns);},names);
const waitHeld = (p,name) => p.waitForFunction(n => window.audit.held.includes(n),name,{timeout:8000});
const rejectRead = (p,...names) => p.evaluate(ns => {window.audit.rejectNames.push(...ns);},names);
const release = (p,...names) => p.evaluate(ns => {window.audit.releaseNames.push(...ns);},names);

// ---- DOM helpers ------------------------------------------------------------------
const library = p => p.locator('.library');
const tab = (p,name) => library(p).getByRole('tab',{name,exact:true}).click();
const libButton = (p,name) => library(p).getByRole('button',{name,exact:true});
const inspectorTab = p => p.locator('aside.inspector').getByRole('tab',{name:'Project',exact:true}).click();
const inspectorButton = (p,name) => p.locator('aside.inspector').getByRole('button',{name,exact:true});
const undoButton = p => p.getByRole('button',{name:'Hoàn tác',exact:true}).first();
const footerText = p => p.locator('footer > div');
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:15000},
);
const jsonFile = (json,name) => ({
  name, mimeType:'application/json',
  buffer: Buffer.from(typeof json === 'string' ? json : JSON.stringify(json,null,2)),
});

// ---- session helpers ---------------------------------------------------------------
const project = state => JSON.parse(state.v2.current.json);
const keys = state => [...state.v2.blobKeys].sort();

/** The canonical oracle: what the App must produce for a document it holds. */
const oracle = (doc,media) => serializeProjectV2({project:doc,media});
const canonicalDoc = doc => JSON.parse(oracle(doc));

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

async function seeded(p,origin,doc,opts) {
  await openSeedPage(p,origin);
  await seedDoc(p,doc,opts);
  await open(p,origin);
  return idle(p,'seeded + idle');
}

async function exportProject(p) {
  await tab(p,'Project');
  const downloading = p.waitForEvent('download');
  await libButton(p,'Lưu project').click();
  const download = await downloading;
  const text = await readFile(await download.path(),'utf8');
  return {name:download.suggestedFilename(),text,json:JSON.parse(text),bytes:Buffer.byteLength(text)};
}

async function importProject(p,file) {
  await tab(p,'Project');
  await p.setInputFiles('#lib-project-file',file);
}

// ---- scenarios ----------------------------------------------------------------------
const SCENARIOS = {
  // ---------------------------------------------------------------- IA-01 (8 cases)
  // Case 1: an earlier valid read held across a newer valid import stays inert.
  async 'stale-earlier-after-later-valid'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'earlier.json');
    await importProject(p,jsonFile(oracle(EARLIER),'earlier.json'));
    await waitHeld(p,'earlier.json');
    await importProject(p,jsonFile(oracle(LATER),'later.json'));
    await waitFooter(p,'Đã nạp later.json');
    const later = await changed(p,before,'later import');
    assert.deepEqual(project(later),canonicalDoc(LATER));
    await release(p,'earlier.json');
    await p.waitForTimeout(300);
    const after = await idle(p,'after stale release');
    assert.deepEqual(project(after),canonicalDoc(LATER),'the stale read must not replace the newer document');
    assert.equal(after.v2.current.writeId,later.v2.current.writeId,'the stale read must not write');
    assert.deepEqual(after.v2.current.attachmentVersions,later.v2.current.attachmentVersions);
    await p.reload(); await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),canonicalDoc(LATER));
  },

  // Case 2: an earlier valid read held across a session reset stays inert.
  async 'stale-earlier-after-reset'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'earlier.json');
    await importProject(p,jsonFile(oracle(EARLIER),'earlier.json'));
    await waitHeld(p,'earlier.json');
    await inspectorTab(p);
    await inspectorButton(p,'Bắt đầu lại').click();
    await waitFooter(p,'Project mẫu đang mở');
    const reset = await changed(p,before,'reset');
    assert.notDeepEqual(project(reset),canonicalDoc(EARLIER),'the reset replaced the seeded document');
    await release(p,'earlier.json');
    await p.waitForTimeout(300);
    const after = await idle(p,'after stale release');
    assert.deepEqual(project(after),project(reset),'the stale read must not survive the reset');
    assert.equal(after.v2.current.writeId,reset.v2.current.writeId,'the stale read must not write after the reset');
    await p.reload(); await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),project(reset),'the reset state survives a reload');
  },

  // Case 3: an earlier read that turns out to be invalid cannot publish an obsolete error.
  async 'stale-invalid-after-later-valid'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'broken.json');
    await importProject(p,jsonFile('{','broken.json'));
    await waitHeld(p,'broken.json');
    await importProject(p,jsonFile(oracle(LATER),'later.json'));
    await waitFooter(p,'Đã nạp later.json');
    const later = await changed(p,before,'later import');
    const footerBefore = await footerText(p).textContent();
    await release(p,'broken.json');
    await p.waitForTimeout(400);
    const after = await idle(p,'after stale invalid release');
    assert.deepEqual(project(after),canonicalDoc(LATER));
    assert.equal(after.v2.current.writeId,later.v2.current.writeId,'the stale read must not write');
    assert.equal(await footerText(p).textContent(),footerBefore,'the stale read must not publish an obsolete error');
    assert.notEqual(await footerText(p).getAttribute('role'),'alert','the stale read must not raise an alert');
  },

  // Case 4: a rejected stale read promise cannot publish an obsolete error.
  async 'stale-rejected-promise-after-replacement'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'earlier.json');
    await importProject(p,jsonFile(oracle(EARLIER),'earlier.json'));
    await waitHeld(p,'earlier.json');
    await importProject(p,jsonFile(oracle(LATER),'later.json'));
    await waitFooter(p,'Đã nạp later.json');
    const later = await changed(p,before,'later import');
    const footerBefore = await footerText(p).textContent();
    await rejectRead(p,'earlier.json');
    await release(p,'earlier.json');
    await p.waitForTimeout(400);
    const after = await idle(p,'after stale rejection');
    assert.deepEqual(project(after),canonicalDoc(LATER));
    assert.equal(after.v2.current.writeId,later.v2.current.writeId,'the stale read must not write');
    assert.equal(await footerText(p).textContent(),footerBefore,'a rejected stale read must not publish an obsolete error');
    assert.notEqual(await footerText(p).getAttribute('role'),'alert');
  },

  // Case 5: three overlapping reads released out of order — the last released wins.
  async 'three-overlap-out-of-order'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'a.json','b.json','c.json');
    await importProject(p,jsonFile(oracle(DOC_A3),'a.json'));
    await waitHeld(p,'a.json');
    await importProject(p,jsonFile(oracle(DOC_B3),'b.json'));
    await waitHeld(p,'b.json');
    await importProject(p,jsonFile(oracle(DOC_C3),'c.json'));
    await waitHeld(p,'c.json');
    await release(p,'c.json');
    const cCommit = await changed(p,before,'c release');
    assert.deepEqual(project(cCommit),canonicalDoc(DOC_C3));
    await release(p,'a.json');
    await p.waitForTimeout(200);
    await release(p,'b.json');
    await p.waitForTimeout(400);
    const after = await idle(p,'after three-way release');
    assert.deepEqual(project(after),canonicalDoc(DOC_C3),'the last released read wins; stale reads stay inert');
    assert.equal(after.v2.current.writeId,cCommit.v2.current.writeId,'stale reads must not write');
    await p.reload(); await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),canonicalDoc(DOC_C3));
  },

  // Case 6: the original IA-01 reproduction — a stale read may not delete relinked media.
  async 'stale-after-media-bound'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await armHold(p,'earlier.json');
    await importProject(p,jsonFile(oracle(EARLIER),'earlier.json'));
    await waitHeld(p,'earlier.json');
    await importProject(p,jsonFile(oracle(LATER),'later.json'));
    await waitFooter(p,'Đã nạp later.json');
    const later = await changed(p,before,'later import');
    await tab(p,'Media');
    await p.setInputFiles('#lib-audio-file',{name:'song.wav',mimeType:'audio/wav',buffer:AUDIO_B});
    const bound = await changed(p,later,'audio bound');
    assert.deepEqual(keys(bound),['audio']);
    assert.equal(bound.v2.blobHashes.audio.hash,sha(AUDIO_B),'the bound audio bytes are genuine');
    // The binding writes its filename metadata into the document (tri-state), so the
    // stale-read reference is the document the binding itself committed — with the
    // fixture's cues pinned so a corrupted binding cannot define its own baseline.
    const boundDoc = project(bound);
    assert.deepEqual(boundDoc.cues,canonicalDoc(LATER).cues,'the binding preserves the document content');
    const footerBefore = await footerText(p).textContent();
    await release(p,'earlier.json');
    await p.waitForTimeout(400);
    const after = await idle(p,'after stale release');
    assert.deepEqual(project(after),boundDoc,'the stale read must not replace the document');
    assert.deepEqual(keys(after),['audio'],'the stale read must not delete the bound media');
    assert.equal(after.v2.blobHashes.audio.hash,sha(AUDIO_B),'the bound bytes must survive');
    assert.equal(after.v2.current.writeId,bound.v2.current.writeId,'the stale read must not write');
    assert.deepEqual(after.v2.current.attachmentVersions,bound.v2.current.attachmentVersions);
    await p.reload(); await waitBootstrap(p,'ready');
    const reloaded = await idle(p,'reload');
    assert.deepEqual(keys(reloaded),['audio'],'the binding survives a reload');
    assert.deepEqual(project(reloaded),boundDoc);
  },

  // Case 7 (control): plain sequential imports still replace in order.
  async 'sequential-imports-control'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await importProject(p,jsonFile(oracle(EARLIER),'earlier.json'));
    await waitFooter(p,'Đã nạp earlier.json');
    const mid = await changed(p,before,'earlier import');
    assert.deepEqual(project(mid),canonicalDoc(EARLIER));
    await importProject(p,jsonFile(oracle(LATER),'later.json'));
    await waitFooter(p,'Đã nạp later.json');
    const after = await changed(p,mid,'later import');
    assert.deepEqual(project(after),canonicalDoc(LATER));
    await p.reload(); await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),canonicalDoc(LATER));
  },

  // Case 8 (control): a rejected current import preserves the committed project.
  async 'invalid-current-preserves-state'(p,origin) {
    const before = await seeded(p,origin,SEED_AUDIO,{blobs:{audio:spec('song.wav',AUDIO_A)}});
    await importProject(p,jsonFile('{','broken.json'));
    await waitFooter(p,'File project không phải JSON hợp lệ.');
    assert.equal(await footerText(p).getAttribute('role'),'alert');
    const after = await idle(p,'after invalid current import');
    assert.deepEqual(after.v2.current,before.v2.current,'an invalid current import must not write');
    assert.deepEqual(keys(after),keys(before),'an invalid current import must not touch media');
    assert.deepEqual(after.v2.blobHashes,before.v2.blobHashes);
    assert.deepEqual(project(after),project(before));
    assert.equal(await undoButton(p).isDisabled(),true,'an invalid import must not invent history');
  },

  // ---------------------------------------------------------------- IA-03 (7 cases)
  // Control: an ordinary export stays in the canonical pretty form, unchanged.
  async 'normal-export-pretty-control'(p,origin) {
    const doc = {...base(cloneTemplateStyle('whisper'),{
      videoTrack:[{id:'clip-a',mediaId:'src-a',name:'clip-a.mp4',sourceFrames:60,inFrame:0,outFrame:60,muted:false}],
      videoDurationInFrames:60,
      renderRange:{startFrame:30,endFrame:450},
      media:{audio:'alpha.wav',video:'bg-alpha.mp4'},
    })};
    await seeded(p,origin,doc,{
      blobs:{audio:spec('alpha.wav',AUDIO_A),video:spec('bg-alpha.mp4',VIDEO)},
      clips:{'src-a':spec('clip-a.mp4',CLIP)},
    });
    const {name,text,bytes} = await exportProject(p);
    assert.equal(name,'remain-studio-project-v2.json');
    assert.equal(text,oracle(doc,doc.media));
    assert.ok(bytes<=MAX_PROJECT_FILE_BYTES);
    assert.ok(text.includes('\n  "'),'the ordinary form stays pretty-printed');
  },

  // The original large fixture round-trips: import the compact form, export, reimport.
  async 'large-fixture-roundtrip'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await importProject(p,jsonFile(LARGE_COMPACT,'compact.json'));
    await waitFooter(p,'Đã nạp compact.json');
    const loaded = await changed(p,before,'large import');
    assert.deepEqual(project(loaded),LARGE_CANONICAL);
    const {text,bytes,json} = await exportProject(p);
    assert.ok(bytes<=MAX_PROJECT_FILE_BYTES,
      `the download must fit the App's own import limit (got ${bytes} bytes)`);
    assert.ok(!text.includes('\n  "'),'the oversized pretty form falls back to compact');
    assert.deepEqual(json,LARGE_CANONICAL,'the compact fallback is canonically equal');
    assert.doesNotThrow(() => parseProjectFileV2(text));
    await importProject(p,jsonFile(text,'download.json'));
    await waitFooter(p,'Đã nạp download.json','the App must accept its own download');
    assert.deepEqual(project(await changed(p,loaded,'reimport')),LARGE_CANONICAL);
  },

  // The compact fallback is the canonical serializer's own representation, byte-for-byte.
  async 'compact-fallback-canonical-equality'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await importProject(p,jsonFile(LARGE_COMPACT,'compact.json'));
    await waitFooter(p,'Đã nạp compact.json');
    await changed(p,before,'large import');
    const {text,bytes} = await exportProject(p);
    const pretty = serializeProjectV2({project:parseAnyProjectFile(LARGE_COMPACT).project});
    assert.ok(Buffer.byteLength(pretty)>MAX_PROJECT_FILE_BYTES,'precondition: the pretty form exceeds the limit');
    assert.equal(text,JSON.stringify(JSON.parse(pretty)),
      'the fallback is the canonical document without indentation — nothing else');
    assert.ok(bytes<=MAX_PROJECT_FILE_BYTES);
    assert.deepEqual(JSON.parse(text),JSON.parse(pretty));
  },

  // Multibyte Unicode is accounted for in actual UTF-8 bytes, and the content survives.
  async 'multibyte-unicode-byte-accounting'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await importProject(p,jsonFile(LARGE_MB_COMPACT,'mb.json'));
    await waitFooter(p,'Đã nạp mb.json');
    const loaded = await changed(p,before,'mb import');
    assert.deepEqual(project(loaded),LARGE_MB_CANONICAL);
    const {text,bytes,json} = await exportProject(p);
    assert.ok(bytes<=MAX_PROJECT_FILE_BYTES,'byte accounting, not string length');
    assert.ok(Buffer.byteLength(text)>text.length,'the fixture is genuinely multibyte');
    assert.ok(text.includes('ữ'),'multibyte content survives the fallback');
    assert.deepEqual(json,LARGE_MB_CANONICAL);
    await importProject(p,jsonFile(text,'mb-download.json'));
    await waitFooter(p,'Đã nạp mb-download.json');
    assert.deepEqual(project(await changed(p,loaded,'mb reimport')),LARGE_MB_CANONICAL);
  },

  // Boundary: a document at the limit boundary still exports in pretty form and reimports.
  async 'just-under-limit-accepted'(p,origin) {
    const before = await seeded(p,origin,justUnderDoc);
    const {text,bytes} = await exportProject(p);
    assert.ok(bytes<=MAX_PROJECT_FILE_BYTES,'the boundary fixture must export');
    assert.ok(text.includes('\n  "'),'the pretty form fits and is kept');
    await importProject(p,jsonFile(text,'near.json'));
    await waitFooter(p,'Đã nạp near.json');
    assert.deepEqual(project(await changed(p,before,'near reimport')),JSON.parse(text));
  },

  // Over the limit even compact: an honest error, no download, no state mutation. The
  // fixture is discriminating — its compact form fits in UTF-16 code units, so a
  // string-length check would wrongly accept it.
  async 'over-limit-honest-rejection'(p,origin) {
    const {doc,compact} = overLimit;
    assert.ok(Buffer.byteLength(compact)>MAX_PROJECT_FILE_BYTES);
    assert.ok(compact.length<=MAX_PROJECT_FILE_BYTES,'string length would fit — only byte accounting rejects');
    const before = await seeded(p,origin,doc);
    trace('seeded');
    const downloading = p.waitForEvent('download',{timeout:4000}).catch(() => null);
    trace('race armed');
    await tab(p,'Project');
    trace('tab open');
    await libButton(p,'Lưu project').click();
    trace('clicked');
    const download = await downloading;
    trace(`download resolved: ${download ? 'object' : 'null'}`);
    // Bounded scalar check: never hand the live Playwright Download object to the
    // assert machinery (node 26's failure path blocks the loop and grows unbounded
    // on it — see 6a3a-r1-evidence/red/isolate-l6-ticker.log).
    assert.equal(download !== null,false,'an over-limit document must not download an unusable file');
    trace('no-download asserted');
    await waitFooter(p,'1 MiB');
    assert.equal(await footerText(p).getAttribute('role'),'alert');
    const after = await idle(p,'after over-limit export');
    assert.deepEqual(after.v2.current,before.v2.current,'a failed export must not write');
    assert.deepEqual(keys(after),keys(before));
    assert.deepEqual(project(after),project(before));
  },

  // Repeated compact round-trips stay byte-stable and canonically equal.
  async 'repeated-compact-roundtrips'(p,origin) {
    const before = await seeded(p,origin,SEED);
    await importProject(p,jsonFile(LARGE_COMPACT,'compact.json'));
    await waitFooter(p,'Đã nạp compact.json');
    let state = await changed(p,before,'large import');
    assert.deepEqual(project(state),LARGE_CANONICAL);
    let first = await exportProject(p);
    assert.ok(first.bytes<=MAX_PROJECT_FILE_BYTES);
    for (let pass=0; pass<2; pass+=1) {
      await importProject(p,jsonFile(first.text,`pass-${pass}.json`));
      await waitFooter(p,`Đã nạp pass-${pass}.json`);
      if (pass===0) {
        // A new document: the import must produce a real committed write.
        state = await changed(p,state,'pass 0 import');
      } else {
        // Pass 1 re-imports a byte-identical document: the writer's persistenceKey
        // dedupe deliberately issues no new write, so the observable invariant is a
        // quiescent state that stays canonically equal — not a new writeId.
        state = await idle(p,'pass 1 import');
      }
      assert.deepEqual(project(state),LARGE_CANONICAL);
      const again = await exportProject(p);
      assert.equal(again.text,first.text,`pass ${pass} export is byte-identical`);
      assert.ok(again.bytes<=MAX_PROJECT_FILE_BYTES);
      first = again;
    }
    await p.reload(); await waitBootstrap(p,'ready');
    assert.deepEqual(project(await idle(p,'reload')),LARGE_CANONICAL);
  },
};

// ---- harness ----------------------------------------------------------------------
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
trace('server up');
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let ticker;
try {
  browser = await launchBrowser();
  trace('browser up');
  if (process.env.TRACE) ticker = setInterval(() => {
    const m = process.memoryUsage();
    const mb = v => (v / 1048576).toFixed(0);
    console.error(`[tick ${Date.now() % 100000}] rss=${mb(m.rss)} heap=${mb(m.heapUsed)} ext=${mb(m.external)} ab=${mb(m.arrayBuffers)}`);
  }, 500);
  const only = process.argv.slice(2);
  for (const name of Object.keys(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    trace(`start ${name}`);
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    const errors = [];
    context.on('page',p => p.on('pageerror',error => errors.push(error.message)));
    try {
      await installQuotaInjector(context);
      await context.addInitScript(holdScript);
      await SCENARIOS[name](await context.newPage(),origin);
      trace('scenario returned');
      assert.deepEqual(errors,[],`uncaught page errors in ${name}`);
      console.log('PASS',name);
    } catch (error) {
      trace('catch entered');
      console.error('FAIL',name,error);
      trace('after FAIL print');
      process.exitCode = 1;
    } finally {
      await context.close();
      trace('context closed');
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}