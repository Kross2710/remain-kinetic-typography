// From remotion/: node studio/test/task6a3b3-reload-live.mjs [evidence-dir]
//
// Task 6A.3-B.3 §10 — the mandatory REAL reload-mid-render acceptance case through the
// actual App UI against the real render server, real Remotion renderer and real FFmpeg
// (no stubs, no dev flags). One synthetic V2 fixture (portrait 60-frame document with a
// bound 2.0 s audio track) is exported through the real Export dialog; the page is
// reloaded while the server render is still running. The restored UI must reattach to
// the same job id (poll only, never a second POST), show live progress and the cancel
// control, complete, download the real MP4 with the restored completion notice, and
// forget the job id. The MP4 must satisfy the strict 1920x1080 H.264 / yuv420p /
// BT.709 limited / SAR 1:1 / faststart / AAC / exact-frame-count contract; a second
// /file claim must 404 (single-use); one further reload must issue zero render traffic.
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
const evidenceDir = process.argv[2] ?? '/home/kross/6a3b3-evidence/live-reload';

// Server temp files must live under the approved scratch root; TMPDIR is read when
// server.mjs is imported, hence the dynamic import below.
await mkdir('/tmp/opencode',{recursive:true});
const tmpRoot = await mkdtemp('/tmp/opencode/task6a3b3-reload-');
process.env.TMPDIR = tmpRoot;
const {assertIs1080Master,probeAudioCodec,startStudioServer} = await import('../server.mjs');
await mkdir(evidenceDir,{recursive:true});

// ---- synthetic fixture (seekable WAV file — never pipe:1) -------------------------------
const wavPath = join(tmpRoot,'fixture-mono-2.wav');
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',
  'sine=frequency=440:duration=2','-f','wav',wavPath]);
const AUDIO = readFileSync(wavPath);

function makeCue(text,start,step=0.15) {
  const words = text.trim().split(/\s+/).map((word,index) => ({
    text: word,
    start: Math.round((start + index*step)*1000)/1000,
    ...(index === 1 ? {emphasis:true} : {}),
  }));
  return {text,start,words};
}

// Portrait 720x1280, 60 frames, indie-rnb native strategy, 2.0 s bound audio — the
// exact shape already proven by the B.2 case A (pixel thresholds reused below).
const DOC = {version:2,width:720,height:1280,durationInFrames:60,
  style:cloneTemplateStyle('indie-rnb'),
  cues:[makeCue('Một đêm mưa rơi',0),makeCue('Ánh đèn khuya trôi',1.0)],
  sections:[],showSections:false,media:{audio:'alpha.wav'}};
const EXPECTED = {fps:30,frames:60,duration:2.0,audio:true};

// ---- session seeding (real session-v2 algorithms, synthetic profile) ---------------------
async function seedDoc(p,doc,blobs={}) {
  const result = await p.evaluate(async ({doc,blobs}) => {
    const v = await import('/session-v2.mjs');
    const file = value => ({name:value.name,version:value.version,seconds:value.seconds,
      blob:new Blob([Uint8Array.from(atob(value.bytesBase64),c=>c.charCodeAt(0))])});
    const names = {audio:doc.media?.audio,video:doc.media?.video};
    const db = await v.openStudioDbV2();
    try {
      const record = v.buildSessionRecordV2({project:doc,length:doc.durationInFrames,media:names});
      return await v.saveSessionV2(db,{record,
        media:{audio:blobs.audio?file(blobs.audio):null,video:blobs.video?file(blobs.video):null},
        clips:{}});
    } finally {db.close();}
  },{doc,blobs});
  assert.ok(result.committed && !result.quotaExceeded,`seed committed: ${JSON.stringify(result)}`);
}

// ---- wire observer (pass-through; nothing is stubbed) -------------------------------------
function attachRecorder(p) {
  const wire = [],polls = [],files = [];
  const marks = [];
  p.on('response',async res => {
    try {
      const req = res.request();
      const pathname = new URL(res.url()).pathname;
      if (req.method() === 'POST' && pathname === '/api/render') {
        wire.push({at:Date.now(),status:res.status(),body:await res.text().catch(() => null)});
        return;
      }
      const poll = /^\/api\/render\/jobs\/([^/]+)$/.exec(pathname);
      if (poll) { polls.push({at:Date.now(),jobId:poll[1],status:res.status()}); return; }
      const file = /^\/api\/render\/jobs\/([^/]+)\/file$/.exec(pathname);
      if (file) files.push({at:Date.now(),jobId:file[1],status:res.status()});
    } catch { /* observation must never break the run */ }
  });
  p.on('request',req => {
    if (req.url().includes('/api/render')) marks.push({at:Date.now(),method:req.method(),url:req.url()});
  });
  return {wire,polls,files,marks};
}

// ---- DOM helpers ----------------------------------------------------------------------------
const dialogName = 'Thiết lập xuất video';
const dialog = p => p.getByRole('dialog',{name:dialogName});
const exportTrigger = p => p.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true});
const submitExport = p => dialog(p).getByRole('button',{name:'Xuất MP4',exact:true});
const cancelButton = p => p.locator('.topbar').getByRole('button',{name:'Huỷ render',exact:true});
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:20000},
);
const statusText = p => p.locator('footer .render-progress [role="status"]').textContent().catch(() => null);

// ---- pixel verification (proven B.2 case-A thresholds, frame 45) ---------------------------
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
async function pixelCheck(mp4Path) {
  const rgb = await frameBuffer(mp4Path,45);
  const ink = (r,g,b) => r > 150 && g > 130 && b > 60;
  let inkCount = 0,cornerInk = 0,outsideInk = 0;
  for (let i = 0; i < rgb.length; i += 3) if (ink(rgb[i],rgb[i+1],rgb[i+2])) inkCount++;
  for (const [cx,cy] of [[0,0],[1916,0],[0,1076],[1916,1076]])
    for (let y = cy; y < cy+4; y++) for (let x = cx; x < cx+4; x++) {
      const i = (y*1920+x)*3;
      if (ink(rgb[i],rgb[i+1],rgb[i+2])) cornerInk++;
    }
  for (let y = 0; y < 1080; y++) {
    const row = y*1920*3;
    for (let x = 0; x < 1920; x++) {
      if (x >= 648 && x < 1272) continue;
      const i = row + x*3;
      if (ink(rgb[i],rgb[i+1],rgb[i+2])) outsideInk++;
    }
  }
  assert.ok(inkCount > 40,`frame 45 lyric ink too low: ${inkCount}`);
  assert.ok(cornerInk <= 3,`pillarbox corners must be black: ${cornerInk}`);
  assert.equal(outsideInk,0,`ink leaked outside the pillarbox window: ${outsideInk}`);
  return {frame:45,inkCount,cornerInk,outsideInk};
}

// ---- the live case ----------------------------------------------------------------------------
const runStartedAt = Date.now();
console.log(`task6a3b3-reload-live: evidence ${evidenceDir}`);
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext({viewport:{width:1440,height:900}});
  const pageerrors = [];
  context.on('page',page => page.on('pageerror',error => pageerrors.push(error.message)));
  const p = await context.newPage();
  const sinks = attachRecorder(p);
  await openSeedPage(p,origin);
  await seedDoc(p,DOC,{audio:{name:'alpha.wav',
    bytesBase64:AUDIO.toString('base64'),version:'6a3b3-reload:alpha',seconds:2.0}});
  await p.goto(origin);
  await waitBootstrap(p,'ready');
  await p.waitForTimeout(1100);

  // §10-2: submit through the real Export dialog; wait for 202 admission and the
  // persisted job id, then confirm the bar shows live running progress.
  await exportTrigger(p).click();
  await dialog(p).waitFor();
  assert.equal((await dialog(p).locator('[role="status"]').first().textContent()).trim(),
    'Sẵn sàng xuất MP4.');
  await submitExport(p).click();
  await p.waitForFunction(() => sessionStorage.getItem('remain-studio-v2-job-id') !== null,
    null,{timeout:15000});
  const jobId = await p.evaluate(() => sessionStorage.getItem('remain-studio-v2-job-id'));
  assert.ok(jobId && /^[A-Za-z0-9-]+$/.test(jobId),`admitted job id must be a safe uuid: ${jobId}`);
  assert.equal(sinks.wire.length,1);
  assert.equal(sinks.wire[0].status,202,'POST must be admitted with 202');
  assert.equal(JSON.parse(sinks.wire[0].body).jobId,jobId);
  // The bar must show live running progress before the reload.
  await p.waitForFunction(async () => {
    const node = document.querySelector('footer .render-progress [role="status"]');
    return Boolean(node) && /%/.test(node.textContent ?? '');
  },null,{timeout:20000,polling:300});
  const preReloadStatus = await statusText(p);
  assert.ok(preReloadStatus && preReloadStatus.includes('%'),`live progress expected: ${preReloadStatus}`);
  assert.equal(await cancelButton(p).isVisible(),true,'the running job must offer cancel');
  console.log(`  admitted job=${jobId}; pre-reload status: ${preReloadStatus}`);

  // §10-3: an actual page reload while the server render is still running.
  const reloadMark = sinks.marks.length;
  const reloadPollMark = sinks.polls.length;
  await p.reload();
  await waitBootstrap(p,'ready');

  // §10-4: zero new POST /api/render after the reload.
  const postReloadMarks = sinks.marks.slice(reloadMark);
  assert.equal(postReloadMarks.filter(mark => mark.method === 'POST' && mark.url.endsWith('/api/render')).length,0,
    'the restored boot must never re-submit the render');
  // The reattach polls the SAME job id and shows progress + cancel again.
  await p.waitForFunction(expected => {
    const node = document.querySelector('footer .render-progress [role="status"]');
    return Boolean(node) && (node.textContent ?? '').includes('%');
  },jobId,{timeout:20000,polling:300});
  const restoredStatus = await statusText(p);
  assert.ok(restoredStatus && restoredStatus.includes('%'),`restored progress expected: ${restoredStatus}`);
  assert.equal(await cancelButton(p).isVisible(),true,'the restored job must offer cancel');
  const postReloadPolls = sinks.polls.slice(reloadPollMark);
  assert.ok(postReloadPolls.length > 0,'at least one post-reload poll must be observed');
  assert.ok(postReloadPolls.every(poll => poll.jobId === jobId),
    'every post-reload poll must target the admitted job id');
  console.log(`  reattached; restored status: ${restoredStatus}`);

  // §10-5: completion → real download → restored notice → id forgotten.
  const downloadPromise = p.waitForEvent('download',{timeout:900000});
  downloadPromise.catch(() => {});
  const failureWatch = p.waitForFunction(() => {
    const footerAlert = document.querySelector('footer > div[role="alert"]')?.textContent?.trim() ?? '';
    return footerAlert || false;
  },null,{timeout:900000,polling:500}).then(text => { throw Error(`render failed: ${text}`); });
  failureWatch.catch(() => {});
  const download = await Promise.race([downloadPromise,failureWatch]);
  const mp4Path = join(evidenceDir,'reload-live.mp4');
  await download.saveAs(mp4Path);
  assert.equal(download.suggestedFilename(),'remain-studio.mp4');
  await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
  assert.equal(await p.evaluate(() => sessionStorage.getItem('remain-studio-v2-job-id')),null,
    'the restored completion must forget the job id');
  assert.deepEqual(pageerrors,[],'uncaught page errors');

  // §10-6: strict frozen master contract + single-use /file.
  const mp4Bytes = await readFile(mp4Path);
  await assertIs1080Master(mp4Path,EXPECTED,{strict:true});
  const audioCodec = await probeAudioCodec(mp4Path);
  assert.equal(audioCodec,'aac','the restored master must carry AAC audio');
  const secondClaim = await p.evaluate(async id => {
    const response = await fetch(`/api/render/jobs/${id}/file`,{cache:'no-store'});
    return response.status;
  },jobId);
  assert.equal(secondClaim,404,'a second /file claim must be rejected (single-use)');
  const pixels = await pixelCheck(mp4Path);

  // §10-7: one more reload — zero /api/render* requests.
  const finalMark = sinks.marks.length;
  await p.reload();
  await waitBootstrap(p,'ready');
  await p.waitForTimeout(2000);
  assert.deepEqual(sinks.marks.slice(finalMark),[],
    'a forgotten job id must keep the final boot silent');

  await writeFile(join(evidenceDir,'reload-live.wire.json'),JSON.stringify({
    jobId,expected:EXPECTED,wire:sinks.wire,
  },null,2)+'\n');
  await writeFile(join(evidenceDir,'reload-live.polls.json'),JSON.stringify(sinks.polls,null,2)+'\n');
  await writeFile(join(evidenceDir,'reload-live.verify.json'),JSON.stringify({
    case:'reload-mid-render',jobId,
    mp4Bytes:mp4Bytes.length,mp4Sha256:sha(mp4Bytes),
    expected:EXPECTED,audioCodec,secondClaimStatus:secondClaim,
    preReloadStatus,restoredStatus,pixels,
    postReloadPolls:sinks.polls.slice(reloadPollMark).length,
    files:sinks.files,pageerrors,
    finishedAt:new Date().toISOString(),
  },null,2)+'\n');
  console.log(`PASS reload-mid-render: job=${jobId} bytes=${mp4Bytes.length} audio=${audioCodec} pixels=${JSON.stringify(pixels)}`);
  await context.close();
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(tmpRoot,{recursive:true,force:true});
}
await writeFile(join(evidenceDir,'summary.json'),JSON.stringify({
  case:'reload-mid-render',origin,
  startedAt:new Date(runStartedAt).toISOString(),finishedAt:new Date().toISOString(),
  ok:!process.exitCode,
},null,2)+'\n');
if (process.exitCode) console.error('task6a3b3-reload-live: FAILED — see verify.json');
else console.log('task6a3b3-reload-live: verified');
