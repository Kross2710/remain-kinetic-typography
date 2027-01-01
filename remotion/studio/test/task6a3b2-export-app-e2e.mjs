// From remotion/: node studio/test/task6a3b2-export-app-e2e.mjs
//
// Task 6A.3-B.2 — native V2 MP4 export through the actual App UI.
//
// Everything here drives the real App controls on a self-started isolated server inside a
// synthetic Chromium profile: no test seam, no dev flag, no production hook. The render API
// itself is replaced by an in-browser route stub that mirrors the server contract exactly
// (POST 202 {jobId} / 409 busy, 700 ms poll cadence observed, single-use /file claim, cancel
// flip) so the ownership/lifecycle cases are deterministic; the outgoing multipart body —
// field names, attachment filenames and raw attachment bytes — is captured from the real
// request and asserted against genuine synthetic media. Render-job restoration stays disabled
// for the whole suite (case 17 proves a stale sessionStorage job id is never picked up).
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startStudioServer} from '../server.mjs';
import {importLyrics} from '../project.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {
  launchBrowser, openSeedPage, readSessions, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = (frequency,duration=2) => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `sine=frequency=${frequency}:duration=${duration}`,'-f','wav','pipe:1']);
const mp4 = (color,duration=2) => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `color=${color}:s=64x64:r=30:d=${duration}`,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',
  '-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);

// Genuine synthetic media, built once per run. AUDIO/AUDIO_B share a filename on purpose
// (same-name replacement, case 4); CLIP/CLIP_B share one on purpose (case 10).
const AUDIO = wav(440);
const AUDIO_B = wav(880);
const AUDIO_5S = wav(520,5);
const CLIP = mp4('blue');
const CLIP_B = mp4('green');
const spec = (name,bytes,seconds=2) => ({name,bytesBase64:bytes.toString('base64'),
  version:`6a3b2:${name}:${seconds}`,seconds});

// ---- canonical fixtures, built with the real schema modules -------------------
const LYRICS = '[00:00.50]Rồi chữ bắt đầu\n[00:04.00]Và nhịp vẫn còn ở đây\n[00:08.00]Remain';
const cues = (text,limit) => importLyrics(text,limit);

// Case 5: landscape document with an attached audio name. The 2 s blob limits the playable
// window to 2.00 s while the canonical document keeps its own 300-frame duration.
const DOC_LAND = {version:2,width:1280,height:720,durationInFrames:300,style:cloneTemplateStyle('classic'),
  cues:cues(LYRICS,10),sections:[],showSections:false,media:{audio:'alpha.wav'}};

// Case 8: video-track document whose audio and clip sources are missing at seed time, plus a
// dormant background-video name the video mode must never name in the readiness error.
const DOC_VID = {version:2,width:720,height:1280,durationInFrames:60,style:cloneTemplateStyle('classic'),
  cues:cues(LYRICS,20),sections:[],showSections:false,
  videoTrack:[{id:'clip-a',mediaId:'src-a',name:'clip-a.mp4',sourceFrames:60,inFrame:0,outFrame:60,muted:false}],
  videoDurationInFrames:60,media:{audio:'alpha.wav',video:'bg.mp4'}};

// Cases 9/10: two clips on one track — one shared mediaId (dedup) or two mediaIds sharing
// one filename (distinct identity).
const vidDoc = (videoTrack,overrides={}) => ({version:2,width:720,height:1280,durationInFrames:60,
  style:cloneTemplateStyle('classic'),cues:cues(LYRICS,20),sections:[],showSections:false,
  videoTrack,videoDurationInFrames:60,...overrides});
const DOC_SHARED = vidDoc([
  {id:'clip-a',mediaId:'shared-src',name:'shared.mp4',sourceFrames:60,inFrame:0,outFrame:30,muted:false},
  {id:'clip-b',mediaId:'shared-src',name:'shared.mp4',sourceFrames:60,inFrame:30,outFrame:60,muted:true},
]);
const DOC_SAME = vidDoc([
  {id:'clip-x',mediaId:'src-x',name:'same.mp4',sourceFrames:60,inFrame:0,outFrame:30,muted:false},
  {id:'clip-y',mediaId:'src-y',name:'same.mp4',sourceFrames:60,inFrame:30,outFrame:60,muted:false},
]);

// Case 1: canonical V2 project JSON imported through #project-file (loadProjectV2).
const DOC_IMPORTED = {version:2,width:1280,height:720,durationInFrames:120,
  style:cloneTemplateStyle('aurora'),
  cues:cues('[00:00.50]Imported line one\n[00:02.00]Imported line two',4),
  sections:[],showSections:false,renderRange:{startFrame:15,endFrame:75}};

// Case 11: audio-only documents exercising BOTH canonical/media mismatches —
// DOC_SHORT (85 f = 2.83 s canonical > 2 s audio) and DOC_LONGER_AUDIO (90 f = 3.00 s
// canonical < 5 s audio).
const DOC_SHORT = {version:2,width:720,height:1280,durationInFrames:85,style:cloneTemplateStyle('classic'),
  cues:cues(LYRICS,2),sections:[],showSections:false,media:{audio:'alpha.wav'}};
const DOC_LONGER_AUDIO = {version:2,width:1280,height:720,durationInFrames:90,style:cloneTemplateStyle('classic'),
  cues:cues('[00:00.50]Dong mot\n[00:01.50]Dong hai',3),sections:[],showSections:false,media:{audio:'long5s.wav'}};

// Case 17: plain seeded session, no media at all.
const DOC_SIMPLE = {version:2,width:1280,height:720,durationInFrames:300,style:cloneTemplateStyle('classic'),
  cues:cues(LYRICS,10),sections:[],showSections:false};

// ---- session fixtures ----------------------------------------------------------
async function seedDoc(p, doc, {blobs={},clips={}}={}) {
  const result = await p.evaluate(async ({doc,blobs,clips}) => {
    const v = await import('/session-v2.mjs');
    const file = value => ({name:value.name,version:value.version,seconds:value.seconds??2,
      blob:new Blob([Uint8Array.from(atob(value.bytesBase64), c=>c.charCodeAt(0))])});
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

async function snapshot(p,label) {
  const state = await readSessions(p);
  console.log(JSON.stringify({label,writeId:state.v2.current?.writeId??null,
    blobKeys:[...state.v2.blobKeys].sort()}));
  return state;
}

/** Waits for the next committed write, then records it. */
async function changed(p,old,label) {
  const deadline = Date.now()+10000;
  while (Date.now()<deadline) {
    const state = await readSessions(p);
    if (state.v2.current && state.v2.current.writeId !== old.v2.current.writeId) return snapshot(p,label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}

/** Waits until every named blob key is durably stored in the V2 session. */
async function waitBlobKeys(p,wanted,label) {
  const deadline = Date.now()+15000;
  while (Date.now()<deadline) {
    const state = await readSessions(p);
    if (wanted.every(key => state.v2.blobKeys.includes(key))) return state;
    await p.waitForTimeout(50);
  }
  assert.fail(`Blob keys never settled: ${label}`);
}

/**
 * A fresh boot does NOT persist the demo until the first user action commits
 * (6A.3-A R5 report: "a fresh launch has none until the first save"). Call this
 * AFTER the action that must produce the first durable commit; it returns that
 * snapshot as the baseline for subsequent `changed` comparisons.
 */
async function waitFirstCommit(p,label) {
  const deadline = Date.now()+15000;
  while (Date.now()<deadline) {
    const state = await readSessions(p);
    if (state.v2.current) return snapshot(p,label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No first commit: ${label}`);
}

const idle = p => p.waitForTimeout(1100);
/** Lets the post-commit layout effect (committedGeneration) settle before a capture. */
const settled = p => p.waitForTimeout(250);

// ---- DOM helpers ---------------------------------------------------------------
const library = p => p.locator('.library');
const dialogName = 'Thiết lập xuất video';
const dialog = p => p.getByRole('dialog',{name:dialogName});
const exportTrigger = p => p.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true});
const submitExport = p => dialog(p).getByRole('button',{name:'Xuất MP4',exact:true});
const readiness = p => dialog(p).locator('[role="status"]').first();
const exportAlert = p => dialog(p).getByRole('alert');
const footerText = p => p.locator('footer > div');
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:15000},
);
const inspectorTab = p => p.locator('aside.inspector').getByRole('tab',{name:'Project',exact:true}).click();

async function openExport(p) {
  await exportTrigger(p).click();
  await dialog(p).waitFor();
}

/** Waits for the bound audio row, the import notice and the post-commit layout effect. */
async function audioBound(p,name='alpha.wav') {
  await waitFooter(p,'Đã nạp nhạc.');
  await p.waitForFunction(expected =>
    [...document.querySelectorAll('.library-row .filename')].some(el => el.textContent === expected), name);
  await settled(p);
}

async function takeDownload(p,promise) {
  const download = await promise;
  const bytes = await readFile(await download.path());
  return {name:download.suggestedFilename(),bytes};
}

/** The footer progress strip only exists while a job runs outside the dialog. */
const waitStatusText = (p,text) => p.waitForFunction(
  expected => (document.querySelector('.render-progress [role="status"]')?.textContent ?? '').includes(expected),
  text, {timeout:20000,polling:100},
);

// ---- multipart capture (binary-safe) --------------------------------------------
// Splits a real multipart/form-data body into {name, filename, type, body} parts. The
// delimiter is searched as CRLF+delimiter so binary attachment bytes can never be
// mistaken for a part boundary. Non-file fields (project, gpu) have filename undefined.
function parseMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  assert.ok(match,`multipart boundary missing: ${contentType}`);
  const boundary = (match[1] ?? match[2]).trim();
  const delimiter = Buffer.from(`--${boundary}`);
  const crlf = Buffer.from('\r\n');
  const doubleCrlf = Buffer.from('\r\n\r\n');
  const parts = [];
  let cursor = buffer.indexOf(delimiter);
  assert.notEqual(cursor,-1,'no multipart delimiter in body');
  for (;;) {
    cursor += delimiter.length;
    if (buffer.subarray(cursor,cursor+2).toString() === '--') break; // closing delimiter
    cursor += 2; // CRLF after the delimiter
    const next = buffer.indexOf(Buffer.concat([crlf,delimiter]),cursor);
    assert.notEqual(next,-1,'unterminated multipart part');
    const chunk = buffer.subarray(cursor,next); // headers + body; the CRLF before the next delimiter belongs to the boundary transport, not the part
    const headerEnd = chunk.indexOf(doubleCrlf);
    assert.notEqual(headerEnd,-1,'multipart part has no header/body separator');
    const headers = chunk.subarray(0,headerEnd).toString('utf8');
    const disposition = /^content-disposition:.*$/im.exec(headers)?.[0] ?? '';
    const name = /name="([^"]*)"/i.exec(disposition)?.[1];
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1];
    const type = /^content-type:\s*(.+)$/im.exec(headers)?.[1]?.trim();
    assert.equal(typeof name,'string',`multipart part without a name: ${headers}`);
    parts.push({name,filename,type,body:Buffer.from(chunk.subarray(headerEnd+4))});
    cursor = next + crlf.length; // step past the CRLF that precedes the next delimiter
  }
  return parts;
}

// ---- render stub ----------------------------------------------------------------
// Mirrors the real server contract (server.mjs): POST /api/render -> 202 {jobId} once,
// 409 while another job holds the slot; GET job -> jobView; POST cancel -> {status:
// 'cancelling'} and the job flips to cancelled; GET /file -> the body exactly once, then
// 404 (single-use claim). Every intercepted request is counted by calls().
const FILE_BODY = Buffer.from('task6a3b2-stub-mp4-body');
const doneState = () => ({status:'done',phase:'done',progress:1,
  renderedFrames:900,totalFrames:900,etaMs:0,elapsedMs:0});
const runningState = () => ({status:'running',phase:'render',progress:0.1,
  renderedFrames:90,totalFrames:900,etaMs:null,elapsedMs:700});

function makeStub(page) {
  const stub = {
    posts:[], polls:[], cancels:[], fileRequests:[],
    jobStates:new Map(), pollCounts:new Map(), cancelled:new Set(), fileClaims:new Set(),
    pollGates:new Map(), cancelGates:new Map(),
    nextPost:null, pendingScript:null, fileBody:FILE_BODY, hold:null,
    calls() { return this.posts.length+this.polls.length+this.cancels.length+this.fileRequests.length; },
  };
  page.route(url => url.pathname.startsWith('/api/render'), async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const json = (status,body) => route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if (request.method()==='POST' && pathname==='/api/render') {
      const parts = parseMultipart(request.postDataBuffer(), request.headers()['content-type']);
      const jobId = `job-${stub.posts.length+1}`;
      const post = {jobId,parts};
      stub.posts.push(post);
      const hold = stub.hold;
      stub.hold = null;
      if (hold) {
        hold.captured(post);
        await hold.gate;
      }
      const scripted = stub.nextPost;
      stub.nextPost = null;
      if (scripted) return json(scripted.status,scripted.body);
      stub.jobStates.set(jobId,stub.pendingScript ?? [doneState()]);
      stub.pendingScript = null;
      return json(202,{jobId});
    }
    const cancel = /^\/api\/render\/jobs\/([^/]+)\/cancel$/.exec(pathname);
    if (request.method()==='POST' && cancel) {
      stub.cancels.push(cancel[1]);
      const gate = stub.cancelGates.get(cancel[1]);
      if (gate) {
        stub.cancelGates.delete(cancel[1]);
        await gate.gate;
        return json(gate.status,gate.body);
      }
      stub.cancelled.add(cancel[1]);
      return json(200,{id:cancel[1],status:'cancelling'});
    }
    const file = /^\/api\/render\/jobs\/([^/]+)\/file$/.exec(pathname);
    if (request.method()==='GET' && file) {
      stub.fileRequests.push(file[1]);
      if (stub.fileClaims.has(file[1])) return json(404,{error:'That render job no longer exists.'});
      stub.fileClaims.add(file[1]);
      return route.fulfill({status:200,contentType:'video/mp4',body:stub.fileBody});
    }
    const poll = /^\/api\/render\/jobs\/([^/]+)$/.exec(pathname);
    if (request.method()==='GET' && poll) {
      const n = stub.pollCounts.get(poll[1]) ?? 0;
      stub.pollCounts.set(poll[1],n+1);
      stub.polls.push(poll[1]);
      const gate = stub.pollGates.get(`${poll[1]}#${n}`);
      if (gate) {
        stub.pollGates.delete(`${poll[1]}#${n}`);
        await gate.gate;
        return json(200,{...gate.body,id:poll[1]});
      }
      if (stub.cancelled.has(poll[1])) {
        return json(200,{id:poll[1],status:'cancelled',phase:'cancelled',progress:0,
          renderedFrames:0,totalFrames:900,etaMs:null,elapsedMs:0});
      }
      const states = stub.jobStates.get(poll[1]);
      if (!states) return json(404,{error:'That render job no longer exists.'});
      return json(200,{...states[Math.min(n,states.length-1)],id:poll[1]});
    }
    return json(500,{error:`unexpected ${request.method()} ${pathname}`});
  });
  return stub;
}

/** Arms the next POST /api/render: capture the real request, then wait for release(). */
function armPostHold(stub) {
  let resolveCapture;
  const capturedPromise = new Promise(resolve => { resolveCapture = resolve; });
  let resolveGate;
  const gate = new Promise(resolve => { resolveGate = resolve; });
  stub.hold = {captured:resolveCapture,gate,release:() => resolveGate()};
  return {capturedPromise,release:stub.hold.release};
}

// ---- probe hold (cases 2/3) -----------------------------------------------------
// Defers ONLY the first `src` set of media elements for object URLs created while armed,
// so a required-media probe stays genuinely pending inside `probeMedia`. Release applies
// the deferred srcs; the probe then loads for real and the import settles normally.
const PROBE_HOLD = `
window.__probeHold = (() => {
  let armed = false;
  const tracked = new Set();
  const held = new Set();
  const pending = [];
  const origCreate = URL.createObjectURL.bind(URL);
  const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  URL.createObjectURL = function (blob) {
    const url = origCreate(blob);
    if (armed) tracked.add(url);
    return url;
  };
  Object.defineProperty(HTMLMediaElement.prototype, 'src', {
    configurable: true,
    get() { return srcDesc.get.call(this); },
    set(value) {
      if (armed && typeof value === 'string' && tracked.has(value) && !held.has(this)) {
        held.add(this);
        pending.push({el: this, url: value});
        return;
      }
      return srcDesc.set.call(this, value);
    },
  });
  return {
    arm() { armed = true; },
    release() {
      armed = false;
      const list = pending.splice(0);
      for (const item of list) { held.delete(item.el); srcDesc.set.call(item.el, item.url); }
      tracked.clear();
      return list.length;
    },
    pendingCount() { return pending.length; },
  };
})();
window.__settleRace = (() => {
  let armed = false;
  let fired = false;
  const origLoad = HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.load = function () {
    const result = origLoad.call(this);
    // probeMedia's finally runs probe.removeAttribute('src'); probe.load() right as
    // it resolves into chooseMedia; two microtasks later chooseMedia's finally has
    // decremented pendingFileReads before React commits the queued state update.
    if (armed && !this.hasAttribute('src')) {
      armed = false;
      queueMicrotask(() => queueMicrotask(() => {
        fired = true;
        const btn = document.querySelector('[role="dialog"] button[type="submit"]');
        if (btn) btn.click();
      }));
    }
    return result;
  };
  return {
    arm() { armed = true; fired = false; },
    fired() { return fired; },
  };
})();
`;

// ---- scenarios ------------------------------------------------------------------
const SCENARIOS = {
  // §13 case 0 (activation addition): the trigger is live, the dialog exposes the full
  // contract surface, the V2 inspector hints replace the V1 copy, and nothing renders.
  'case-00-activation': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    const trigger = exportTrigger(p);
    await trigger.waitFor();
    assert.equal(await trigger.count(),1);
    assert.equal(await trigger.isEnabled(),true);
    assert.equal(await p.getByText('Chưa hỗ trợ xuất MP4.').count(),0,'legacy disabled copy must be gone');
    await openExport(p);
    const range = dialog(p).getByLabel('Phạm vi xuất');
    assert.deepEqual(await range.locator('option').allTextContents(),['Toàn bộ timeline','Một đoạn']);
    const gpu = dialog(p).getByRole('checkbox',{name:'Vẽ khung hình bằng iGPU'});
    await gpu.waitFor();
    assert.equal(await gpu.getAttribute('aria-checked'),'false');
    assert.equal(await p.locator('#render-duration').textContent(),'30.00s');
    assert.equal((await readiness(p).textContent()).trim(),'Sẵn sàng xuất MP4.');
    assert.equal(await submitExport(p).isEnabled(),true);
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await inspectorTab(p);
    const inspector = p.locator('aside.inspector');
    assert.equal(await inspector.getByText('Studio tự lưu project V2 cùng nhạc và video trong trình duyệt').count(),1);
    assert.equal(await inspector.getByText('zoom cùng nhạc và video').count(),0,'V1 hint must be gone');
    assert.equal(stub.calls(),0,'activation alone must not touch the render API');
  },

  // §13 case 1: import a canonical V2 project JSON via #project-file (loadProjectV2),
  // then export the imported document immediately with zero stale-change error.
  'case-01-export-immediately-after-import': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await inspectorTab(p);
    await p.setInputFiles('#project-file',{
      name:'imported-v2.json',
      mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(DOC_IMPORTED)),
    });
    await waitFooter(p,'Đã nạp imported-v2.json');
    await openExport(p);
    await dialog(p).getByRole('checkbox',{name:'Vẽ khung hình bằng iGPU'}).click();
    assert.equal((await readiness(p).textContent()).trim(),'Sẵn sàng xuất MP4.');
    assert.equal(await p.locator('#render-duration').textContent(),'2.00s');
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {name,bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    const post = stub.posts[0];
    assert.deepEqual(post.parts.map(part => part.name).sort(),['gpu','project']);
    const wire = JSON.parse(post.parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(wire.width,1280);
    assert.equal(wire.height,720);
    assert.equal(wire.durationInFrames,120);
    assert.equal(wire.style.templateId,'aurora');
    assert.equal(wire.cues[0].text,'Imported line one');
    assert.deepEqual(wire.renderRange,{startFrame:15,endFrame:75});
    assert.ok(!('media' in wire),'the wire document must not carry top-level media');
    const gpuPart = post.parts.find(part => part.name === 'gpu');
    assert.equal(gpuPart.body.toString(),'1');
    assert.equal(gpuPart.filename,undefined);
    assert.equal(name,'remain-studio-segment.mp4');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
    assert.equal(stub.fileRequests.length,1);
    assert.equal(stub.calls()>0,true);
  },

  // §13 cases 2+3 (F2): (A) submission while the required probe is pending is refused
  // with zero network calls; (B) submission right after probeMedia settles and decrements
  // pendingFileReads — BEFORE React commits — is refused with the coherence error and
  // zero POSTs, and the retry after commit exports the NEW bytes.
  'case-02-03-probe-pending-then-settles': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await p.evaluate(() => window.__probeHold.arm());
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO});
    assert.equal(await p.evaluate(() => window.__probeHold.pendingCount()),1,'the probe src must be held');
    await openExport(p);
    await submitExport(p).click();
    assert.equal((await exportAlert(p).textContent()).trim(),'Hãy chờ đọc xong tệp trước khi xuất.');
    assert.equal(stub.calls(),0,'a pending read must never reach the network');
    // The modal dialog renders the topbar inert (outside the accessibility tree), so
    // "the trigger stays reachable" is asserted at the DOM level: it exists and is
    // not disabled — the user can Escape and retry once the read settles.
    const triggerDom = p.locator('.topbar button').filter({hasText:'Xuất MP4'});
    assert.equal(await triggerDom.count(),1,'the trigger stays in the DOM');
    assert.equal(await triggerDom.isEnabled(),true,'the trigger stays reachable');
    assert.equal(await p.evaluate(() => window.__probeHold.release()),1);
    await audioBound(p);
    const first = await waitFirstCommit(p,'initial audio commit');
    assert.equal(first.v2.blobHashes.audio.hash,sha(AUDIO));
    // The dialog never closed on the refused submission; the retry exports the settled import.
    assert.equal((await exportAlert(p).count()),1,'the actionable error stays visible until the retry');
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {name,bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    const audioPart = stub.posts[0].parts.find(part => part.name === 'audio');
    assert.equal(audioPart.filename,'alpha.wav');
    assert.deepEqual(audioPart.body,AUDIO);
    assert.equal(name,'remain-studio.mp4');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');

    // Part B (§13 item 3 / F2): probe settles BEFORE React commits replacement AUDIO_B.
    await openExport(p);
    await p.evaluate(() => window.__settleRace.arm());
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO_B});
    await p.waitForFunction(() => window.__settleRace.fired(),null,{timeout:10000});
    await exportAlert(p).waitFor({timeout:5000});
    assert.equal((await exportAlert(p).textContent()).trim(),
      'Dự án hoặc media đã thay đổi. Hãy thử xuất lại.',
      'post-settlement pre-commit capture must be refused');
    assert.equal(stub.posts.length,1,'stale pre-replacement bytes must never be submitted');
    const second = await changed(p,first,'replacement audio-b committed');
    assert.equal(second.v2.blobHashes.audio.hash,sha(AUDIO_B));
    await settled(p);
    const retryDownload = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const retry = await takeDownload(p,retryDownload);
    assert.equal(stub.posts.length,2);
    const retryAudio = stub.posts[1].parts.find(part => part.name === 'audio');
    assert.equal(retryAudio.filename,'alpha.wav');
    assert.deepEqual(retryAudio.body,AUDIO_B,'after commit the retry exports the replacement bytes');
    assert.deepEqual(retry.bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 4: two imports of the same filename with different bytes — the captured
  // snapshot must carry the bound (latest) bytes, not the first file's identity.
  'case-04-same-name-replacement': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    // Fresh boot: the first import is the first durable commit, so it doubles
    // as the baseline for the same-name replacement comparison below.
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO});
    await audioBound(p);
    const first = await waitFirstCommit(p,'first audio import');
    assert.equal(first.v2.blobHashes.audio.hash,sha(AUDIO));
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO_B});
    const second = await changed(p,first,'same-name replacement');
    assert.equal(second.v2.blobHashes.audio.hash,sha(AUDIO_B),'the bound bytes are the replacement');
    await settled(p);
    await openExport(p);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    const audioPart = stub.posts[0].parts.find(part => part.name === 'audio');
    assert.equal(audioPart.filename,'alpha.wav');
    assert.deepEqual(audioPart.body,AUDIO_B,'the wire carries the replacement bytes under the same name');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 5: a reset/takeover before capture must not leak the old document — the
  // restarted demo exports alone. Also pins the media-limited preview against the
  // canonical wire duration.
  'case-05-reset-takeover-before-capture': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_LAND,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    await openExport(p);
    // The 2 s bound audio limits playback to 2.00 s while the export dialog displays
    // the canonical 300-frame (10.00 s) duration.
    assert.ok((await p.locator('.transport output').textContent()).includes('/ 2.00s'),
      'playback transport stays media-limited');
    assert.equal(await p.locator('#render-duration').textContent(),'10.00s',
      'export dialog shows canonical duration');
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    const wire = JSON.parse(stub.posts[0].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(wire.width,1280);
    assert.equal(wire.height,720);
    assert.equal(wire.durationInFrames,300,'the canonical document duration travels, not the preview window');
    assert.ok(!('media' in wire));
    // Takeover: restart to the demo, then export again — only the new document may ship.
    await p.keyboard.press('Escape').catch(() => {});
    await p.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await inspectorTab(p);
    await p.locator('aside.inspector').getByRole('button',{name:'Bắt đầu lại',exact:true}).click();
    await waitFooter(p,'Project mẫu đang mở.');
    await idle(p);
    await openExport(p);
    const second = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    await takeDownload(p,second);
    assert.equal(stub.posts.length,2);
    assert.deepEqual(stub.posts[1].parts.map(part => part.name),['project'],
      'the restarted project exports with no media attachments');
    const demoWire = JSON.parse(stub.posts[1].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(demoWire.width,720);
    assert.equal(demoWire.height,1280);
    assert.equal(demoWire.durationInFrames,900);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 6: an editor mutation committed while the submission is held must NOT
  // change the captured (immutable) wire document; the session still persists the edit.
  'case-06-mutation-during-held-submission': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await openExport(p);
    const hold = armPostHold(stub);
    await submitExport(p).click();
    await hold.capturedPromise;
    assert.equal(stub.posts.length,1,'the POST is held mid-flight');
    // Programmatic aspect flip while the modal is open: Radix blocks pointer events,
    // not the native control's own change event.
    await p.evaluate(() => {
      const select = document.querySelector('.topbar select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;
      setter.call(select,'wide');
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    // The flip is this fresh boot's first durable commit (nothing persisted before it).
    const mutated = await waitFirstCommit(p,'aspect flip during held submission');
    assert.equal(JSON.parse(mutated.v2.current.json).width,1280,'the mutation commits to the session');
    hold.release();
    const download = p.waitForEvent('download',{timeout:20000});
    await p.waitForFunction(() => true); // keep the flow explicit; admission continues after release
    const {bytes} = await takeDownload(p,download);
    const wire = JSON.parse(stub.posts[0].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(wire.width,720,'the held snapshot still carries the pre-mutation aspect');
    assert.equal(wire.height,1280);
    assert.equal(wire.durationInFrames,900);
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 7: a media replacement committed while the submission is held must not
  // alter the captured attachment bytes — the original File reference travels by itself.
  'case-07-media-replacement-during-held-submission': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    // Fresh boot: the first import is the first durable commit — the baseline
    // for the held-submission replacement comparison.
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO});
    await audioBound(p);
    const first = await waitFirstCommit(p,'audio import before hold');
    assert.equal(first.v2.blobHashes.audio.hash,sha(AUDIO));
    await openExport(p);
    const hold = armPostHold(stub);
    await submitExport(p).click();
    await hold.capturedPromise;
    // Replace the bound media while the request is held (probe not armed: real settlement).
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO_B});
    const second = await changed(p,first,'audio replacement during held submission');
    assert.equal(second.v2.blobHashes.audio.hash,sha(AUDIO_B),'the session now holds the replacement');
    hold.release();
    const download = p.waitForEvent('download',{timeout:20000});
    await p.waitForFunction(() => true);
    const {bytes} = await takeDownload(p,download);
    const audioPart = stub.posts[0].parts.find(part => part.name === 'audio');
    assert.equal(audioPart.filename,'alpha.wav');
    assert.deepEqual(audioPart.body,AUDIO,'the held snapshot keeps the original File bytes');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 8: missing required media with a REAL dormant background-video Blob
  // stored in IndexedDB — the readiness error names only what a video-track export
  // actually needs, and exporting neither uploads nor deletes the dormant Blob.
  'case-08-missing-media-dormant-background': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_VID,{blobs:{video:spec('bg.mp4',CLIP_B)}});
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    const seeded = await readSessions(p);
    assert.ok(seeded.v2.blobKeys.includes('video'),'dormant background video Blob must be seeded');
    assert.equal(seeded.v2.blobHashes.video.hash,sha(CLIP_B));
    await exportTrigger(p).waitFor();
    assert.equal(await exportTrigger(p).isEnabled(),true,'the trigger stays reachable while media is missing');
    await openExport(p);
    assert.equal((await readiness(p).textContent()).trim(),
      'Thiếu media: nhạc "alpha.wav", video "clip-a.mp4". Hãy gắn lại tệp từ máy rồi thử xuất lại.',
      'the dormant background video must never be named in video mode');
    assert.equal(await submitExport(p).isEnabled(),false);
    assert.equal(stub.calls(),0,'missing required media must issue zero requests');
    // Relink the required attachments from the real machine controls (modal stays open).
    await p.setInputFiles('#lib-audio-file',{name:'alpha.wav',mimeType:'audio/wav',buffer:AUDIO});
    await waitFooter(p,'Đã nạp nhạc.');
    await p.locator('.library-list[aria-label="Clip video"] input[type="file"]').first()
      .setInputFiles({name:'clip-a.mp4',mimeType:'video/mp4',buffer:CLIP});
    await waitFooter(p,'Đã chọn lại video nguồn.');
    await waitBlobKeys(p,['audio','clip:src-a','video'],'relinked required attachments alongside dormant video');
    await settled(p);
    assert.equal((await readiness(p).textContent()).trim(),'Sẵn sàng xuất MP4.');
    assert.equal(await submitExport(p).isEnabled(),true);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    assert.deepEqual(stub.posts[0].parts.map(part => part.name).sort(),['audio','clip-src-a','project'],
      'dormant background video must not be uploaded');
    const wire = JSON.parse(stub.posts[0].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.ok(Array.isArray(wire.videoTrack) && wire.videoTrack.length === 1,'the video track travels');
    assert.equal(wire.videoTrack[0].mediaId,'src-a');
    const audioPart = stub.posts[0].parts.find(part => part.name === 'audio');
    assert.deepEqual(audioPart.body,AUDIO);
    const clipPart = stub.posts[0].parts.find(part => part.name === 'clip-src-a');
    assert.equal(clipPart.filename,'clip-a.mp4');
    assert.deepEqual(clipPart.body,CLIP);
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
    const afterExport = await readSessions(p);
    assert.ok(afterExport.v2.blobKeys.includes('video'),'dormant background video Blob must not be deleted');
    assert.equal(afterExport.v2.blobHashes.video.hash,sha(CLIP_B),'dormant background video bytes must stay intact');
  },

  // §13 case 9: two clips sharing one mediaId deduplicate to a single attachment part.
  'case-09-shared-mediaid-dedup': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_SHARED);
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    await openExport(p);
    assert.equal(await submitExport(p).isEnabled(),false,'missing clip source blocks submission');
    await p.locator('.library-list[aria-label="Clip video"] input[type="file"]').first()
      .setInputFiles({name:'shared.mp4',mimeType:'video/mp4',buffer:CLIP});
    await waitFooter(p,'Đã chọn lại video nguồn.');
    await waitBlobKeys(p,['clip:shared-src'],'shared clip source relinked');
    await settled(p);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    assert.deepEqual(stub.posts[0].parts.map(part => part.name),['project','clip-shared-src'],
      'one shared mediaId yields exactly one attachment part');
    const clipPart = stub.posts[0].parts.find(part => part.name === 'clip-shared-src');
    assert.equal(clipPart.filename,'shared.mp4');
    assert.deepEqual(clipPart.body,CLIP);
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 10: distinct mediaIds that share one filename keep distinct identities —
  // two parts, two byte payloads, one filename each.
  'case-10-distinct-same-name-attachments': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_SAME);
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    await openExport(p);
    const clips = p.locator('.library-list[aria-label="Clip video"] input[type="file"]');
    assert.equal(await clips.count(),2);
    await clips.nth(0).setInputFiles({name:'same.mp4',mimeType:'video/mp4',buffer:CLIP});
    await waitFooter(p,'Đã chọn lại video nguồn.');
    await clips.nth(1).setInputFiles({name:'same.mp4',mimeType:'video/mp4',buffer:CLIP_B});
    // Both relinks must be durably stored (keyed by distinct mediaId) before capture.
    await waitBlobKeys(p,['clip:src-x','clip:src-y'],'distinct same-name clip sources');
    await settled(p);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1);
    assert.deepEqual(stub.posts[0].parts.map(part => part.name).sort(),['clip-src-x','clip-src-y','project']);
    const x = stub.posts[0].parts.find(part => part.name === 'clip-src-x');
    const y = stub.posts[0].parts.find(part => part.name === 'clip-src-y');
    assert.equal(x.filename,'same.mp4');
    assert.equal(y.filename,'same.mp4');
    assert.deepEqual(x.body,CLIP);
    assert.deepEqual(y.body,CLIP_B);
    assert.notDeepEqual(x.body,y.body,'distinct mediaIds must not collapse into one payload');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 11 (F3): full versus selected range uses canonical durationInFrames in BOTH
  // directions — (A) media < canonical (2 s audio on 85 f / 2.83 s doc, allowing range past
  // playback length), and (B) media > canonical (5 s audio on 90 f / 3.00 s doc, capping
  // default range end to 3 s so submission succeeds without validation mismatch).
  'case-11-full-vs-selected-range': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_SHORT,{blobs:{audio:spec('alpha.wav',AUDIO)}});
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    assert.ok((await p.locator('.transport output').textContent()).includes('/ 2.00s'),
      'playback transport stays media-limited to 2.00s');
    await openExport(p);
    assert.equal(await p.locator('#render-duration').textContent(),'2.83s',
      'export dialog displays canonical 85-frame duration');
    const full = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const first = await takeDownload(p,full);
    assert.equal(first.name,'remain-studio.mp4');
    const fullWire = JSON.parse(stub.posts[0].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(fullWire.durationInFrames,85,'the canonical duration travels in full mode');
    assert.ok(!('renderRange' in fullWire));
    // Selected range extending past the 2.00 s playback window but inside canonical 2.83 s.
    await openExport(p);
    await dialog(p).getByLabel('Phạm vi xuất').selectOption('range');
    await dialog(p).getByLabel('Bắt đầu (giây)').fill('0.5');
    await dialog(p).getByLabel('Kết thúc (giây)').fill('2.5');
    assert.equal(await p.locator('#render-duration').textContent(),'2.00s');
    assert.equal(await submitExport(p).isEnabled(),true,'canonical range past playback window is allowed');
    const segment = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const second = await takeDownload(p,segment);
    assert.equal(second.name,'remain-studio-segment.mp4');
    assert.equal(stub.posts.length,2);
    const rangeWire = JSON.parse(stub.posts[1].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(rangeWire.durationInFrames,85);
    assert.deepEqual(rangeWire.renderRange,{startFrame:15,endFrame:75});
    assert.deepEqual(second.bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');

    // Part B: media > canonical (5 s audio on 90 f / 3.00 s canonical doc).
    await seedDoc(p,DOC_LONGER_AUDIO,{blobs:{audio:spec('long5s.wav',AUDIO_5S,5)}});
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    await openExport(p);
    assert.equal(await p.locator('#render-duration').textContent(),'3.00s',
      'export dialog caps display at canonical 90-frame duration, not 5 s audio');
    await dialog(p).getByLabel('Phạm vi xuất').selectOption('range');
    assert.equal(await dialog(p).getByLabel('Kết thúc (giây)').inputValue(),'3',
      'default range end follows canonical duration');
    assert.equal((await readiness(p).textContent()).trim(),'Sẵn sàng xuất MP4.');
    assert.equal(await submitExport(p).isEnabled(),true);
    const longer = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const third = await takeDownload(p,longer);
    assert.equal(third.name,'remain-studio-segment.mp4');
    assert.equal(stub.posts.length,3);
    assert.equal(await exportAlert(p).count(),0);
    const longerWire = JSON.parse(stub.posts[2].parts.find(part => part.name === 'project').body.toString('utf8'));
    assert.equal(longerWire.durationInFrames,90);
    assert.deepEqual(longerWire.renderRange,{startFrame:0,endFrame:90});
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 12: repeated synchronous clicks admit exactly one job.
  'case-12-repeated-clicks-single-admission': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await openExport(p);
    const hold = armPostHold(stub);
    await submitExport(p).evaluate(el => {el.click();el.click();el.click();});
    await hold.capturedPromise;
    assert.equal(stub.posts.length,1,'triple click must admit exactly one request');
    hold.release();
    const download = p.waitForEvent('download',{timeout:20000});
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,1,'still one admission after completion');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 13: admission failure (409) surfaces an actionable dialog error without
  // polling; the retry goes through the normal lifecycle.
  'case-13-admission-failure-retry': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    stub.nextPost = {status:409,body:{error:'A render is already in progress.'}};
    await openExport(p);
    await submitExport(p).click();
    assert.equal((await exportAlert(p).textContent()).trim(),'A render is already in progress.');
    assert.equal(await dialog(p).count(),1,'the refused submission keeps the dialog open');
    assert.equal(stub.polls.length,0,'no job was admitted, so nothing is polled');
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {bytes} = await takeDownload(p,download);
    assert.equal(stub.posts.length,2,'the retry submits once more');
    assert.equal(stub.polls.length>0,true,'the admitted job is watched');
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
  },

  // §13 case 14: progress and ETA honesty — unknown ETA while rendering, a real estimate
  // when present, and no 100% before validation/publication completes.
  'case-14-progress-eta': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    const render03 = {status:'running',phase:'render',progress:0.3,renderedFrames:270,totalFrames:900,etaMs:null,elapsedMs:700};
    const render05 = {status:'running',phase:'render',progress:0.5,renderedFrames:450,totalFrames:900,etaMs:5000,elapsedMs:1400};
    const validate = {status:'running',phase:'validate',progress:0.99,renderedFrames:891,totalFrames:900,etaMs:null,elapsedMs:2100};
    stub.pendingScript = [render03,render03,render03,render05,render05,render05,
      validate,validate,validate,validate,doneState()];
    await openExport(p);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    await waitStatusText(p,'Đang render khung hình · 30% · 270/900 khung · Chưa biết');
    await waitStatusText(p,'Đang render khung hình · 50% · 450/900 khung · còn ~5 giây');
    await waitStatusText(p,'Đang kiểm tra video · 99% · 891/900 khung');
    const validating = await p.locator('.render-progress [role="status"]').textContent();
    assert.ok(!validating.includes('100%'),'no 100% while validation is unfinished');
    assert.ok(!validating.includes('Chưa biết'),'validate is not an ETA phase');
    const {bytes} = await takeDownload(p,download);
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
    await p.waitForFunction(() => !document.querySelector('.render-progress'),'progress strip leaves with the job');
  },

  // §13 case 15 (F1 + F4): (A) pre-admission upload cancel, (B) post-admission cancel
  // where a delayed overlapping poll from the cancelled job must NOT overwrite a newer
  // job's progress, and (C) late 404 cancel error must NOT clobber the completion notice.
  'case-15-cancellation-stale-completion': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');

    // Part A: pre-admission cancel during held POST /api/render.
    await openExport(p);
    const hold = armPostHold(stub);
    await submitExport(p).click();
    await dialog(p).getByRole('button',{name:'Huỷ tải lên',exact:true}).waitFor();
    await dialog(p).getByRole('button',{name:'Huỷ tải lên',exact:true}).click();
    await exportAlert(p).waitFor();
    assert.equal((await exportAlert(p).textContent()).trim(),'Đã huỷ trước khi render bắt đầu.');
    hold.release();
    await p.waitForTimeout(200);
    assert.equal(stub.polls.length,0,'an aborted upload must never poll');
    assert.equal(stub.fileRequests.length,0,'an aborted upload must never download');

    // Part B: post-admission cancel + delayed overlapping poll from job-2 cannot overwrite job-3 (P1).
    let releaseStalePoll;
    const stalePollGate = new Promise(resolve => { releaseStalePoll = resolve; });
    stub.pollGates.set('job-2#0',{
      gate:stalePollGate,
      body:{status:'running',phase:'upscale',progress:0.95,renderedFrames:855,totalFrames:900,etaMs:4000,elapsedMs:5000},
    });
    stub.pendingScript = [runningState()]; // sticky until cancelled
    const cancelledDownload = p.waitForEvent('download',{timeout:3000}).catch(() => null);
    await submitExport(p).click();
    await p.getByRole('button',{name:'Huỷ render',exact:true}).waitFor();
    await p.waitForFunction(() => true);
    await p.waitForTimeout(850); // ensure poll #1 fires while poll #0 is held
    await p.getByRole('button',{name:'Huỷ render',exact:true}).click();
    await waitFooter(p,'Đã huỷ render.');
    assert.deepEqual(stub.cancels,['job-2'],'cancel targets the admitted job');
    assert.equal(stub.fileRequests.length,0,'a cancelled job is never downloaded');
    const settledPolls = stub.polls.filter(id => id === 'job-2').length;
    await p.waitForTimeout(900);
    assert.equal(stub.polls.filter(id => id === 'job-2').length,settledPolls,'the watch stops after cancellation');
    await cancelledDownload;
    assert.equal(await p.getByRole('button',{name:'Huỷ render',exact:true}).count(),0,'the affordance leaves with the job');

    // Start job-3 running at 20%, then release delayed 95% poll from cancelled job-2.
    stub.pendingScript = [{status:'running',phase:'render',progress:0.2,renderedFrames:180,totalFrames:900,etaMs:9000,elapsedMs:700}];
    await openExport(p);
    await submitExport(p).click();
    await waitStatusText(p,'20%');
    releaseStalePoll();
    await p.waitForTimeout(200);
    const liveStatus = await p.locator('.render-progress [role="status"]').textContent();
    assert.ok(liveStatus.includes('20%'),'active job progress stays intact after stale poll arrives');
    assert.ok(!liveStatus.includes('95%') && !liveStatus.includes('855/900') && !liveStatus.includes('nâng độ phân giải'),
      `stale poll from cancelled job must not overwrite active job: ${liveStatus}`);

    // Part C: late 404 cancel response for job-3 must NOT clobber "Đã xuất MP4." (P1b).
    let releaseLateCancel;
    const lateCancelGate = new Promise(resolve => { releaseLateCancel = resolve; });
    stub.cancelGates.set('job-3',{gate:lateCancelGate,status:404,body:{error:'That render job no longer exists.'}});
    const doneDownload = p.waitForEvent('download',{timeout:20000});
    await p.getByRole('button',{name:'Huỷ render',exact:true}).click();
    stub.jobStates.set('job-3',[doneState()]);
    const {bytes} = await takeDownload(p,doneDownload);
    assert.deepEqual(bytes,FILE_BODY);
    await waitFooter(p,'Đã xuất MP4.');
    releaseLateCancel();
    await p.waitForTimeout(200);
    assert.equal((await footerText(p).textContent()).trim(),'Đã xuất MP4.',
      'late cancel 404 must not clobber the completion notice');
    assert.equal(await footerText(p).getAttribute('role'),'status');
    assert.equal(await exportTrigger(p).isEnabled(),true);
    assert.equal((await exportTrigger(p).textContent()).trim(),'Xuất MP4');
  },

  // §13 case 16: successful download, then the existing single-use behaviour — a second
  // claim of the same job file gets 404 and the remembered job id is cleared.
  'case-16-download-single-use': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await openExport(p);
    const download = p.waitForEvent('download',{timeout:20000});
    await submitExport(p).click();
    const {name,bytes} = await takeDownload(p,download);
    assert.equal(name,'remain-studio.mp4');
    assert.deepEqual(bytes,FILE_BODY);
    assert.deepEqual(stub.fileRequests,[stub.posts[0].jobId]);
    const second = await p.evaluate(async id => {
      const response = await fetch(`/api/render/jobs/${id}/file`,{cache:'no-store'});
      return response.status;
    },stub.posts[0].jobId);
    assert.equal(second,404,'the job file is single-use');
    await waitFooter(p,'Đã xuất MP4.');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'the remembered job id is forgotten when the flow ends');
    assert.equal(await exportTrigger(p).isEnabled(),true);
  },

  // §13 case 17 (B.3 reconciliation): a valid remembered job id reattaches after
  // READY — exactly one status poll, never a submission. The 404 loss settles
  // honestly and forgets the id, so the second reload is silent; a malformed id
  // stays inert (cleared, zero requests).
  'case-17-no-restoration-after-reload': async (p,origin,stub) => {
    await openSeedPage(p,origin);
    await seedDoc(p,DOC_SIMPLE);
    await p.evaluate(() => sessionStorage.setItem('remain-studio-v2-job-id','job-stale-6a3b2'));
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await idle(p);
    assert.deepEqual(stub.posts,[],'restoration must never POST /api/render');
    assert.deepEqual(stub.polls,['job-stale-6a3b2'],'the valid id must reattach with exactly one status poll');
    await waitFooter(p,'Render đã mất vì Studio khởi động lại. Hãy xuất lại.');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'a 404 loss must forget the spent id');
    assert.equal(await exportTrigger(p).isEnabled(),true);
    const callsAfterFirstBoot = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await idle(p);
    assert.equal(stub.calls(),callsAfterFirstBoot,'the second reload must issue zero render requests');
    await p.evaluate(() => sessionStorage.setItem('remain-studio-v2-job-id','../evil'));
    await p.reload();
    await waitBootstrap(p,'ready');
    await idle(p);
    assert.equal(stub.calls(),callsAfterFirstBoot,'a malformed id must issue zero render requests');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('remain-studio-v2-job-id')),null,
      'a malformed id must be cleared');
  },

  // §13 case 18: ordinary editing and persistence keep working with export enabled —
  // lyrics round-trip through the session and no render call happens.
  'case-18-ordinary-editing-while-enabled': async (p,origin,stub) => {
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await library(p).getByRole('tab',{name:'Lyrics',exact:true}).click();
    await p.locator('#lib-lyrics').fill('[00:00.00]Xin chào\n[00:01.00]Remain');
    await library(p).getByRole('button',{name:'Áp dụng lời',exact:true}).click();
    await waitFooter(p,'Đã cập nhật lời.');
    // Fresh boot: the lyrics edit is the first durable commit.
    const edited = await waitFirstCommit(p,'lyrics edit');
    assert.deepEqual(JSON.parse(edited.v2.current.json).cues.map(cue => cue.text),['Xin chào','Remain']);
    await p.reload();
    await waitBootstrap(p,'ready');
    // The lyrics draft textarea is a transient mount-time field (module sample copy), so
    // the durable UI surface for the edit is the timeline's lyric track, not the draft.
    const lyricTrack = p.locator('.lyric-track');
    await lyricTrack.first().waitFor({timeout:15000});
    assert.ok((await lyricTrack.textContent()).includes('Xin chào'),
      'the edited cues render on the timeline after reload');
    const reloaded = await readSessions(p);
    assert.deepEqual(JSON.parse(reloaded.v2.current.json).cues.map(cue => cue.text),['Xin chào','Remain'],
      'the session keeps the edited cues');
    await exportTrigger(p).waitFor();
    assert.equal(await exportTrigger(p).isEnabled(),true);
    assert.equal(stub.calls(),0,'editing never touches the render API');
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
    context.on('page',page => page.on('pageerror',error => errors.push(error.message)));
    const page = await context.newPage();
    try {
      await page.addInitScript(PROBE_HOLD);
      const stub = makeStub(page);
      await SCENARIOS[name](page,origin,stub);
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