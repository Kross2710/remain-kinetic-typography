// From remotion/: node studio/test/task6a3b2-exports-live.mjs [evidence-dir]
//
// Task 6A.3-B.2 §12 — the four mandatory real App MP4 exports. Every case begins through
// the actual App UI (export dialog -> submit -> download) against the REAL render API, the
// real Remotion renderer and real FFmpeg: no stubs, no dev flags, no direct render-endpoint
// calls. The only interception is a pass-through observer (route.continue) that records the
// outgoing multipart body — field names, attachment filenames and raw attachment bytes —
// and the job/poll/download responses, for evidence outside the repository.
//
// Cases (fixtures locked by the authorization research):
//   A portrait native    indie-rnb + 2.0 s audio, 60-frame doc      -> 60 frames, pillarboxed
//   B landscape range    aurora (exit none), selected range 1->2.5s -> 45 frames, silent
//   C portrait web-match web-match strategy + 1.5 s audio, 45-frame doc -> 45 frames
//   D video track        classic, 2 attached cues on one shared clip -> 90 frames, silent
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {launchBrowser,openSeedPage,waitBootstrap} from './v2-session-fixture.mjs';

const exec = promisify(execFile);
const sha = value => createHash('sha256').update(value).digest('hex');
const evidenceDir = process.argv[2] ?? '/home/kross/6a3b2-evidence/exports';

// Server temp files (bundle, job workspaces) must live under the approved scratch root;
// TMPDIR is read when server.mjs is imported, hence the dynamic import below.
await mkdir('/tmp/opencode',{recursive:true});
const tmpRoot = await mkdtemp('/tmp/opencode/task6a3b2-exports-');
process.env.TMPDIR = tmpRoot;
const {assertIs1080Master,probeAudioCodec,startStudioServer} = await import('../server.mjs');
await mkdir(evidenceDir,{recursive:true});

// ---- synthetic media, built once per run ------------------------------------------
// WAV must land on a seekable file. A non-seekable pipe (pipe:1) stops ffmpeg from
// seeking back to fill the RIFF/data size fields, so they stay 0xFFFFFFFF and the
// server's strict decode (-xerror -abort_on empty_output) rejects the file as corrupt.
// Real browser uploads are seekable Files/Blobs with real headers, so a file fixture
// is faithful to production while staying deterministic (identical PCM either way).
const wavFixture = (args,name) => {
  const path = join(tmpRoot,name);
  execFileSync('ffmpeg',['-v','error',...args,'-f','wav',path]);
  return readFileSync(path);
};
const wavMono = duration => wavFixture(['-f','lavfi','-i',
  `sine=frequency=440:duration=${duration}`],`fixture-mono-${duration}.wav`);
const wavStereo = duration => wavFixture(['-f','lavfi','-i',
  'sine=frequency=440:sample_rate=48000','-t',String(duration),'-ac','2'],
  `fixture-stereo-${duration}.wav`);
const clipPath = join(tmpRoot,'city-clip.mp4');
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=0x162038:size=1280x720:rate=30',
  '-frames:v','90','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-f','mp4',clipPath]);
const AUDIO_A = wavMono(2);          // exact 2.0 s -> the 60-frame document
const AUDIO_C = wavStereo(1.5);      // exact 1.5 s -> the 45-frame document
const CLIP_D = await readFile(clipPath);
const spec = (name,bytes,seconds=2) => ({name,bytesBase64:bytes.toString('base64'),
  version:`6a3b2-live:${name}:${seconds}`,seconds});

function makeCue(text,start,step=0.18,extra={}) {
  const words = text.trim().split(/\s+/).map((word,index) => ({
    text: word,
    start: Math.round((start + index*step)*1000)/1000,
    ...(index === 1 ? {emphasis:true} : {}),
  }));
  return {text,start,words,...extra};
}

// ---- canonical fixtures ------------------------------------------------------------
// A: portrait 720x1280, audio-limited preview exactly equals the canonical document.
const DOC_A = {version:2,width:720,height:1280,durationInFrames:60,
  style:cloneTemplateStyle('indie-rnb'),
  cues:[makeCue('Một đêm mưa rơi',0,0.15),makeCue('Ánh đèn khuya trôi',1.0,0.15)],
  sections:[],showSections:false,media:{audio:'alpha.wav'}};

// B: landscape 90-frame document, no media. aurora-trail (0.9 s) would outlive the
// selected range and contaminate the sample, so the project exit is explicitly disabled.
const AURORA_B = cloneTemplateStyle('aurora');
AURORA_B.effects.exit = {id:'none'};
const DOC_B = {version:2,width:1280,height:720,durationInFrames:90,style:AURORA_B,
  cues:[
    makeCue('Và nhịp vẫn còn',0,0.12),
    makeCue('Rồi chữ bắt đầu',0.8,0.12,{styleOverride:{effects:{wordAnim:{id:'karaoke-wipe'}}}}),
    makeCue('Ánh sáng',1.6,0.12,{styleOverride:{
      typography:{font:'times',fontStyle:'italic',size:0.65},
      appearance:{color:'#DFC44F'}}}),
  ],
  sections:[],showSections:false};

// C: portrait web-match strategy with a 1.5 s audio bound (45-frame document).
const DOC_C = {version:2,width:720,height:1280,durationInFrames:45,
  style:cloneTemplateStyle('web-match'),
  cues:[makeCue('Một đêm mưa rơi',0,0.15),makeCue('Ánh đèn khuya trôi',0.75,0.15)],
  sections:[],showSections:false,media:{audio:'alpha.wav'}};

// D: landscape video track, two track entries sharing one mediaId, both cues attached with
// offsetFrames 0 (attachmentFrameDelta = 0 -> the song clock; cue1 active at frame 20,
// cue2 at frame 75). Muted clips keep the master silent.
const DOC_D = {version:2,width:1280,height:720,durationInFrames:90,
  style:cloneTemplateStyle('classic'),
  cues:[
    makeCue('Ánh đèn thành phố',0,0.18,{
      perspective:{corners:[{x:0.1,y:0.37},{x:0.88,y:0.4},{x:0.86,y:0.61},{x:0.08,y:0.63}],aspect:'wide'},
      attachment:{end:1.5,segments:[{clipId:'v1',offsetFrames:0}]}}),
    makeCue('Còn lại một mình',1.5,0.18,{
      attachment:{end:3.0,segments:[{clipId:'v2',offsetFrames:0}]}}),
  ],
  sections:[],showSections:false,
  videoTrack:[
    {id:'v1',mediaId:'clipD',name:'city-clip.mp4',sourceFrames:90,inFrame:0,outFrame:45,muted:true},
    {id:'v2',mediaId:'clipD',name:'city-clip.mp4',sourceFrames:90,inFrame:45,outFrame:90,muted:true},
  ],
  videoDurationInFrames:90};

// ---- session seeding (real session-v2 algorithms in a synthetic profile) ------------
async function seedDoc(p,doc,{blobs={},clips={}}={}) {
  const result = await p.evaluate(async ({doc,blobs,clips}) => {
    const v = await import('/session-v2.mjs');
    const file = value => ({name:value.name,version:value.version,seconds:value.seconds,
      blob:new Blob([Uint8Array.from(atob(value.bytesBase64),c=>c.charCodeAt(0))])});
    const names = {audio:doc.media?.audio,video:doc.media?.video};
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

// ---- multipart capture (binary-safe, identical logic to the integration suite) ------
function parseMultipart(buffer,contentType) {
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
    const chunk = buffer.subarray(cursor,next);
    const headerEnd = chunk.indexOf(doubleCrlf);
    assert.notEqual(headerEnd,-1,'multipart part has no header/body separator');
    const headers = chunk.subarray(0,headerEnd).toString('utf8');
    const disposition = /^content-disposition:.*$/im.exec(headers)?.[0] ?? '';
    const name = /name="([^"]*)"/i.exec(disposition)?.[1];
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1];
    const type = /^content-type:\s*(.+)$/im.exec(headers)?.[1]?.trim();
    assert.equal(typeof name,'string',`multipart part without a name: ${headers}`);
    parts.push({name,filename,type,body:Buffer.from(chunk.subarray(headerEnd+4))});
    cursor = next + crlf.length;
  }
  return parts;
}

// ---- pass-through wire recorder -----------------------------------------------------
// Records the real outgoing request (binary multipart body -> part metadata + project JSON)
// and the real responses (POST admission, job polls, single file claim). Nothing is stubbed;
// every request continues to the real server untouched.
function attachRecorder(p) {
  const wire = [],polls = [],files = [];
  const byRequest = new Map();
  p.on('response',async res => {
    try {
      const req = res.request();
      const pathname = new URL(res.url()).pathname;
      let record = byRequest.get(req);
      if (!record && req.method() === 'POST' && pathname === '/api/render') {
        // Fallback if request object identity is not preserved across events.
        record = wire.find(item => !item.response);
        if (record) byRequest.set(req,record);
      }
      if (record) {
        record.response = {status:res.status(),body:await res.text()};
        byRequest.delete(req);
        return;
      }
      const poll = /^\/api\/render\/jobs\/([^/]+)$/.exec(pathname);
      if (poll) {
        polls.push({at:Date.now(),jobId:poll[1],status:res.status(),body:await res.text().catch(() => null)});
        return;
      }
      const file = /^\/api\/render\/jobs\/([^/]+)\/file$/.exec(pathname);
      if (file) files.push({at:Date.now(),jobId:file[1],status:res.status()});
    } catch { /* observation must never break the run */ }
  });
  p.route(url => url.pathname.startsWith('/api/render'),async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && pathname === '/api/render') {
      const record = {at:Date.now(),url:request.url(),parts:null,project:null,response:null};
      wire.push(record);
      try {
        const parts = parseMultipart(request.postDataBuffer(),request.headers()['content-type']);
        record.parts = parts.map(part => ({name:part.name,filename:part.filename ?? null,
          type:part.type ?? null,bytes:part.body.length,sha256:sha(part.body)}));
        const projectPart = parts.find(part => part.name === 'project');
        if (projectPart) record.project = JSON.parse(projectPart.body.toString('utf8'));
      } catch (e) {
        record.captureError = String(e);
      }
      byRequest.set(request,record);
    }
    await route.continue();
  });
  return {wire,polls,files};
}

// ---- DOM helpers (same locators as the integration suite) ----------------------------
const dialogName = 'Thiết lập xuất video';
const dialog = p => p.getByRole('dialog',{name:dialogName});
const exportTrigger = p => p.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true});
const submitExport = p => dialog(p).getByRole('button',{name:'Xuất MP4',exact:true});
const readiness = p => dialog(p).locator('[role="status"]').first();
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:15000},
);

async function openExport(p) {
  await exportTrigger(p).click();
  await dialog(p).waitFor();
}

// ---- pixel verification ---------------------------------------------------------------
async function frameBuffer(mp4Path,frameIndex) {
  const pngPath = join(tmpRoot,`frame-${frameIndex}-${Date.now()}.png`);
  await exec('ffmpeg',['-hide_banner','-loglevel','error','-y',
    '-i',mp4Path,'-vf',`select=eq(n\\,${frameIndex})`,'-vframes','1',pngPath]);
  const {stdout:rgb} = await exec('ffmpeg',
    ['-v','error','-i',pngPath,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],
    {encoding:'buffer',maxBuffer:1920*1080*3+65536});
  await rm(pngPath,{force:true});
  return rgb;
}

function countInk(rgb,predicate) {
  let count = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (predicate(rgb[i],rgb[i+1],rgb[i+2])) count++;
  }
  return count;
}

async function probeMp4Summary(mp4Path) {
  const {stdout} = await exec('ffprobe',['-v','error','-count_frames',
    '-show_entries','stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,color_primaries,color_transfer,sample_aspect_ratio,nb_read_frames,duration:format=format_name,duration',
    '-of','json',mp4Path]);
  return JSON.parse(stdout);
}

// ---- case runners ----------------------------------------------------------------------
async function runCase(browser,origin,fixture) {
  const context = await browser.newContext({viewport:{width:1440,height:900}});
  const pageerrors = [];
  context.on('page',page => page.on('pageerror',error => pageerrors.push(error.message)));
  const p = await context.newPage();
  const sinks = attachRecorder(p);
  try {
    await openSeedPage(p,origin);
    await seedDoc(p,fixture.doc,{blobs:fixture.blobs??{},clips:fixture.clips??{}});
    await p.goto(origin);
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1100); // post-boot layout settle
    // Case-0 activation: the legacy "not supported" copy must be gone everywhere.
    assert.equal(await p.getByText('Chưa hỗ trợ xuất MP4.').count(),0);
    await openExport(p);
    if (fixture.range) {
      assert.equal(await p.locator('#render-duration').textContent(),'3.00s',
        'the canonical document shows before the range is chosen');
      await dialog(p).getByLabel('Phạm vi xuất').selectOption('range');
      await dialog(p).getByLabel('Bắt đầu (giây)').fill(String(fixture.range.start));
      await dialog(p).getByLabel('Kết thúc (giây)').fill(String(fixture.range.end));
    }
    assert.equal(await p.locator('#render-duration').textContent(),fixture.displayDuration);
    assert.equal((await readiness(p).textContent()).trim(),'Sẵn sàng xuất MP4.');
    const gpu = dialog(p).getByRole('checkbox',{name:'Vẽ khung hình bằng iGPU'});
    assert.equal(await gpu.getAttribute('aria-checked'),'false','GPU stays off unless chosen');
    assert.equal(await submitExport(p).isEnabled(),true);
    console.log(`  ${fixture.name}: dialog ready (${fixture.displayDuration}); submitting...`);
    const downloadPromise = p.waitForEvent('download',{timeout:900000});
    downloadPromise.catch(() => {}); // observed through the race below
    // If the render fails the download never comes: surface the error slot whatever
    // its language. The App marks real failures with role="alert" (dialog exportError
    // pre-admission, footer error post-admission), while benign render copy
    // ("Đang render trên máy…") and notices live in role="status" slots — so this
    // fails fast on every error (server 422s are English) without false-positives.
    const failureWatch = p.waitForFunction(() => {
      const dialogAlert = document.querySelector('[role="dialog"] [role="alert"]')?.textContent?.trim() ?? '';
      const footerAlert = document.querySelector('footer > div[role="alert"]')?.textContent?.trim() ?? '';
      return dialogAlert || footerAlert || false;
    },null,{timeout:900000,polling:500}).then(text => { throw Error(`render failed: ${text}`); });
    failureWatch.catch(() => {});
    await submitExport(p).click();
    const download = await Promise.race([downloadPromise,failureWatch]);
    const mp4Path = join(evidenceDir,`${fixture.name}.mp4`);
    await download.saveAs(mp4Path);
    assert.equal(download.suggestedFilename(),fixture.downloadName);
    await waitFooter(p,'Đã xuất MP4.');
    // The dialog closes on admission; the topbar trigger returns once the job is done.
    await p.waitForFunction(() => {
      const button = [...document.querySelectorAll('.topbar button')]
        .find(el => (el.textContent ?? '').includes('Xuất MP4'));
      return Boolean(button) && !button.disabled;
    },null,{timeout:20000,polling:200});
    assert.deepEqual(pageerrors,[],`uncaught page errors in ${fixture.name}`);

    // ---- wire evidence + assertions -------------------------------------------------
    const record = sinks.wire[0];
    assert.equal(sinks.wire.length,1,'exactly one submission per case (no duplicate admission)');
    assert.ok(record,`no POST /api/render recorded for ${fixture.name}`);
    assert.ok(!record.captureError,`multipart capture failed: ${record.captureError}`);
    assert.deepEqual(record.parts.map(part => part.name).sort(),[...fixture.partNames].sort());
    assert.ok(!record.parts.some(part => part.name === 'gpu'),'GPU off must not add a gpu field');
    assert.equal(record.response?.status,202,`POST must be admitted with 202: ${record.response?.status}`);
    const jobId = JSON.parse(record.response.body).jobId;
    fixture.checkProject(record.project);
    fixture.checkAttachments(record.parts);
    assert.ok(sinks.polls.length >= 1,'the App must poll the job');
    const lastPoll = sinks.polls.at(-1);
    assert.equal(lastPoll.status,200);
    const job = JSON.parse(lastPoll.body);
    assert.equal(job.status,'done','the job must reach done');
    assert.equal(job.progress,1,'progress reaches 1 only at completion');
    assert.equal(job.renderedFrames,fixture.expected.frames);
    assert.equal(job.totalFrames,fixture.expected.frames);
    assert.deepEqual(sinks.files.map(entry => [entry.jobId,entry.status]),[[jobId,200]],
      'exactly one file claim, status 200');

    // ---- frozen output contract -------------------------------------------------------
    const mp4Bytes = await readFile(mp4Path);
    await assertIs1080Master(mp4Path,fixture.expected,{strict:true});
    const audioCodec = await probeAudioCodec(mp4Path);
    assert.equal(Boolean(audioCodec),fixture.expected.audio,
      `audio stream presence mismatch (codec ${JSON.stringify(audioCodec)})`);
    const probe = await probeMp4Summary(mp4Path);
    const pixelChecks = await fixture.pixelCheck(mp4Path);

    await writeFile(join(evidenceDir,`${fixture.name}.wire.json`),JSON.stringify({
      parts:record.parts,project:record.project,response:record.response,
    },null,2)+'\n');
    await writeFile(join(evidenceDir,`${fixture.name}.polls.json`),JSON.stringify(sinks.polls,null,2)+'\n');
    await writeFile(join(evidenceDir,`${fixture.name}.verify.json`),JSON.stringify({
      case:fixture.name,jobId,downloadName:fixture.downloadName,
      suggestedFilename:download.suggestedFilename(),
      mp4Bytes:mp4Bytes.length,mp4Sha256:sha(mp4Bytes),
      expected:fixture.expected,audioCodec,probe,pixelChecks,
      files:sinks.files,pageerrors,
    },null,2)+'\n');
    console.log(`  ${fixture.name}: VERIFIED job=${jobId} bytes=${mp4Bytes.length} audio=${audioCodec||'none'} pixels=${JSON.stringify(pixelChecks)}`);
    return {jobId,mp4Bytes:mp4Bytes.length,mp4Sha256:sha(mp4Bytes),audioCodec:audioCodec||null,
      downloadName:fixture.downloadName,pixelChecks};
  } finally {
    await context.close();
  }
}

// ---- per-case wire + pixel assertions ---------------------------------------------------
const CASES = [
  {
    name:'A-portrait-cinema',
    doc:DOC_A,
    blobs:{audio:spec('alpha.wav',AUDIO_A,2)},
    displayDuration:'2.00s',
    downloadName:'remain-studio.mp4',
    expected:{fps:30,frames:60,duration:2.0,audio:true},
    partNames:['project','audio'],
    checkProject(project) {
      assert.equal(project.version,2);
      assert.equal(project.width,720);
      assert.equal(project.height,1280);
      assert.equal(project.durationInFrames,60);
      assert.equal(project.style.strategy,'native');
      assert.equal(project.style.templateId,'indie-rnb');
      assert.ok(!('renderRange' in project),'full range explicitly deletes renderRange');
      assert.ok(!('media' in project),'the wire document never carries top-level media');
      assert.deepEqual(project.cues.map(cue => cue.start),[0,1]);
    },
    checkAttachments(parts) {
      const audio = parts.find(part => part.name === 'audio');
      assert.equal(audio.filename,'alpha.wav');
      assert.equal(audio.bytes,AUDIO_A.length);
      assert.equal(audio.sha256,sha(AUDIO_A));
    },
    async pixelCheck(mp4Path) {
      const rgb = await frameBuffer(mp4Path,45);
      const ink = (r,g,b) => r > 150 && g > 130 && b > 60;
      const inkCount = countInk(rgb,ink);
      assert.ok(inkCount > 40,`frame 45 lyric ink too low: ${inkCount}`);
      let cornerInk = 0;
      for (const [cx,cy] of [[0,0],[1916,0],[0,1076],[1916,1076]]) {
        for (let y = cy; y < cy+4; y++) for (let x = cx; x < cx+4; x++) {
          const i = (y*1920+x)*3;
          if (ink(rgb[i],rgb[i+1],rgb[i+2])) cornerInk++;
        }
      }
      assert.ok(cornerInk <= 3,`pillarbox corners must be black: ${cornerInk} ink pixels`);
      let outsideInk = 0;
      for (let y = 0; y < 1080; y++) {
        const row = y*1920*3;
        for (let x = 0; x < 1920; x++) {
          if (x >= 648 && x < 1272) continue; // active 608-wide window plus 8 px tolerance
          const i = row + x*3;
          if (ink(rgb[i],rgb[i+1],rgb[i+2])) outsideInk++;
        }
      }
      assert.equal(outsideInk,0,`ink leaked outside the pillarbox window: ${outsideInk}`);
      return {frame:45,inkCount,cornerInk,outsideInk};
    },
  },
  {
    name:'B-landscape-selected-range',
    doc:DOC_B,
    range:{start:1,end:2.5},
    displayDuration:'1.50s',
    downloadName:'remain-studio-segment.mp4',
    expected:{fps:30,frames:45,duration:1.5,audio:false},
    partNames:['project'],
    checkProject(project) {
      assert.equal(project.durationInFrames,90,'the canonical document keeps its full duration');
      assert.deepEqual(project.renderRange,{startFrame:30,endFrame:75});
      assert.ok(!('media' in project));
      assert.equal(project.style.effects.exit.id,'none','aurora-trail must not outlive the range');
      assert.equal(project.cues[1].styleOverride.effects.wordAnim.id,'karaoke-wipe');
      assert.deepEqual(project.cues[2].styleOverride.typography,
        {font:'times',fontStyle:'italic',size:0.65});
      assert.equal(project.cues[2].styleOverride.appearance.color,'#DFC44F');
    },
    checkAttachments(parts) {
      assert.ok(!parts.some(part => part.name === 'audio'),'case B is silent');
      assert.ok(!parts.some(part => part.name.startsWith('clip-')),'case B has no clips');
    },
    async pixelCheck(mp4Path) {
      const rgb = await frameBuffer(mp4Path,42);
      const gold = (r,g,b) => r > 140 && g > 110 && (r-b) > 50;
      const goldCount = countInk(rgb,gold);
      assert.ok(goldCount > 20,`frame 42 gold ink too low: ${goldCount}`);
      return {frame:42,goldCount};
    },
  },
  {
    name:'C-web-match',
    doc:DOC_C,
    blobs:{audio:spec('alpha.wav',AUDIO_C,1.5)},
    displayDuration:'1.50s',
    downloadName:'remain-studio.mp4',
    expected:{fps:30,frames:45,duration:1.5,audio:true},
    partNames:['project','audio'],
    checkProject(project) {
      assert.equal(project.durationInFrames,45);
      assert.equal(project.style.strategy,'web-match');
      assert.ok(!('renderRange' in project));
      assert.ok(!('media' in project));
    },
    checkAttachments(parts) {
      const audio = parts.find(part => part.name === 'audio');
      assert.equal(audio.filename,'alpha.wav');
      assert.equal(audio.bytes,AUDIO_C.length);
      assert.equal(audio.sha256,sha(AUDIO_C));
    },
    async pixelCheck(mp4Path) {
      // The web-match palette renders lines in muted grey (measured max channel ~167 at
      // frame 43, below the native bright-ink threshold), while the aurora backdrop is
      // saturated blue/teal (min channel <= ~30). Neutral-bright pixels (min channel > 80)
      // therefore isolate lyric ink from the backdrop. Two temporal points: frame 20 (cue 1
      // mid-document, bright line) and frame 43 (tail, two muted lines incl. the last cue).
      const neutral = (r,g,b) => Math.min(r,g,b) > 80;
      const brightNeutral = (r,g,b) => Math.min(r,g,b) > 80 && Math.max(r,g,b) > 170;
      const mid = countInk(await frameBuffer(mp4Path,20),brightNeutral);
      assert.ok(mid > 1500,`frame 20 web-match bright lyric ink too low: ${mid}`);
      const tail = countInk(await frameBuffer(mp4Path,43),neutral);
      assert.ok(tail > 1500,`frame 43 web-match lyric ink too low: ${tail}`);
      return {frame20:{brightNeutral:mid},frame43:{neutral:tail}};
    },
  },
  {
    name:'D-video-track-perspective',
    doc:DOC_D,
    clips:{clipD:spec('city-clip.mp4',CLIP_D,3)},
    displayDuration:'3.00s',
    downloadName:'remain-studio.mp4',
    expected:{fps:30,frames:90,duration:3.0,audio:false},
    partNames:['project','clip-clipD'],
    checkProject(project) {
      assert.equal(project.durationInFrames,90);
      assert.equal(project.videoDurationInFrames,90);
      assert.deepEqual(project.videoTrack.map(({id,mediaId,inFrame,outFrame}) => ({id,mediaId,inFrame,outFrame})),[
        {id:'v1',mediaId:'clipD',inFrame:0,outFrame:45},
        {id:'v2',mediaId:'clipD',inFrame:45,outFrame:90},
      ]);
      assert.equal(project.cues[0].perspective.aspect,'wide');
      assert.deepEqual(project.cues[0].perspective.corners,
        [{x:0.1,y:0.37},{x:0.88,y:0.4},{x:0.86,y:0.61},{x:0.08,y:0.63}]);
      assert.deepEqual(project.cues[0].attachment,{end:1.5,segments:[{clipId:'v1',offsetFrames:0}]});
      assert.deepEqual(project.cues[1].attachment,{end:3.0,segments:[{clipId:'v2',offsetFrames:0}]});
      assert.ok(!('media' in project));
    },
    checkAttachments(parts) {
      const clip = parts.find(part => part.name === 'clip-clipD');
      assert.ok(clip,'both track entries share mediaId clipD -> exactly one clip part');
      assert.equal(parts.filter(part => part.name.startsWith('clip-')).length,1,
        'shared mediaId must deduplicate to a single wire part');
      assert.equal(clip.filename,'city-clip.mp4');
      assert.equal(clip.bytes,CLIP_D.length);
      assert.equal(clip.sha256,sha(CLIP_D));
      assert.ok(!parts.some(part => part.name === 'audio'),'case D is silent');
    },
    async pixelCheck(mp4Path) {
      const gold = (r,g,b) => r > 180 && g > 120 && (r-b) > 80;
      const blueShare = (rgb) => countInk(rgb,(r,g,b) => b > 25 && b-r > 15)/(1920*1080);
      const checks = {};
      for (const frame of [20,75]) {
        const rgb = await frameBuffer(mp4Path,frame);
        const goldCount = countInk(rgb,gold);
        assert.ok(goldCount > 15,`frame ${frame} attached-cue gold ink too low: ${goldCount}`);
        const share = blueShare(rgb);
        assert.ok(share > 0.3,`frame ${frame} video visibility too low: ${share.toFixed(3)}`);
        checks[`frame${frame}`] = {goldCount,blueShare:share};
      }
      return checks;
    },
  },
];

// ---- harness ------------------------------------------------------------------------------
const runStartedAt = Date.now();
console.log(`task6a3b2-exports-live: evidence ${evidenceDir}`);
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin = `http://127.0.0.1:${server.address().port}`;
const results = [];
let browser;
try {
  browser = await launchBrowser();
  for (const fixture of CASES) {
    const startedAt = Date.now();
    console.log(`\n== ${fixture.name} ==`);
    try {
      const result = await runCase(browser,origin,fixture);
      results.push({name:fixture.name,ok:true,ms:Date.now()-startedAt,...result});
      console.log(`PASS ${fixture.name} (${Math.round((Date.now()-startedAt)/1000)}s)`);
    } catch (error) {
      results.push({name:fixture.name,ok:false,ms:Date.now()-startedAt,error:String(error?.stack ?? error)});
      console.error(`FAIL ${fixture.name}`,error);
      process.exitCode = 1;
    }
  }
  await writeFile(join(evidenceDir,'summary.json'),JSON.stringify({
    startedAt:new Date(runStartedAt).toISOString(),finishedAt:new Date().toISOString(),origin,results,
  },null,2)+'\n');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(tmpRoot,{recursive:true,force:true});
}
if (process.exitCode) {
  console.error('\ntask6a3b2-exports-live: FAILED — see summary.json in the evidence dir');
} else {
  console.log(`\ntask6a3b2-exports-live: all ${CASES.length} exports verified`);
}