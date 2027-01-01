// From remotion/: node studio/test/task6a2-r4-e2e.mjs
// Real App, separate ephemeral Chromium profiles, synthetic media only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {startStudioServer} from '../server.mjs';
import {
  installQuotaInjector, launchBrowser, openSeedPage, readSessions, seedV1,
  setQuotaRules, waitBootstrap,
} from './v2-session-fixture.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const wav = frequency => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `sine=frequency=${frequency}:duration=2`,'-f','wav','pipe:1']);
const mp4 = color => execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i',
  `color=${color}:s=64x64:r=30:d=2`,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',
  '-movflags','empty_moov+frag_keyframe','-f','mp4','pipe:1']);
const A = wav(440);
const [V,C,replacement] = ['red','blue','green'].map(mp4);
const entry = (name, bytes) => ({name, bytesBase64: bytes.toString('base64'), version:`legacy:${name}`});
const clip = {id:'scene', mediaId:'source', name:'v1-clip.mp4', sourceFrames:30, inFrame:0, outFrame:30, muted:true};
const legacy = {
  cueText:'[00:00.00]R4 legacy lyrics',
  media:{audio:entry('v1.wav',A),video:entry('v1-bg.mp4',V)},
  videoTrack:[clip], clips:{source:entry(clip.name,C)},
};

const button = (p,name) => p.getByRole('button',{name,exact:true});
const tab = (p,name) => p.locator('.library').getByRole('tab',{name,exact:true}).click();
const aspect = p => p.locator('.topbar select').first();
const flush = p => p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
const project = s => JSON.parse(s.v2.current.json);
const bg = legacy.media.video.name;

// The general fixture defaults an omitted track to []; preserve omission here.
async function seed(p,mode) {
  const result = await p.evaluate(async ({mode,media,clip,clips}) => {
    const v = await import('/session-v2.mjs');
    const {cloneTemplateStyle} = await import('/style-templates.mjs');
    const file = ({name,version,bytesBase64}) => ({name,version,seconds:2,
      blob:new Blob([Uint8Array.from(atob(bytesBase64), c=>c.charCodeAt(0))])});
    const names = {audio:media.audio.name,video:media.video.name};
    const tracked = mode !== 'omitted' && mode !== 'empty';
    const project = {version:2,width:720,height:1280,durationInFrames:300,
      style:cloneTemplateStyle('aurora'),cues:[],sections:[],showSections:false,
      videoDurationInFrames:30,media:names,backgroundEffects:[],
      ...(mode==='omitted'?{}:{videoTrack:tracked?[clip]:[]})};
    const db = await v.openStudioDbV2();
    try {
      const record = v.buildSessionRecordV2({project,length:300,media:names});
      return await v.saveSessionV2(db,{record,clips:tracked?{source:file(clips.source)}:{},
        media:{audio:file(media.audio),video:mode==='missing'?null:file(media.video)}});
    } finally {db.close();}
  },{mode,media:legacy.media,clip,clips:legacy.clips});
  assert.ok(result.committed && !result.quotaExceeded);
}

async function snapshot(p,label) {
  const state = await readSessions(p);
  const {current,blobKeys,blobHashes,migration} = state.v2;
  console.log(JSON.stringify({label,id:current.writeId,width:project(state).width,media:current.media,
    blobKeys,blobHashes,versions:current.attachmentVersions,provenance:current.supersededLegacyMedia,migration}));
  return state;
}
async function changed(p,old,label) {
  const deadline = Date.now()+10000;
  while(Date.now()<deadline) {
    if((await readSessions(p)).v2.current.writeId!==old.v2.current.writeId) return snapshot(p,label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}
async function reopen(p,state) {
  await p.reload();
  await waitBootstrap(p,'ready');
  assert.equal(await aspect(p).inputValue(),project(state).width===1280?'wide':'tall');
  await p.waitForTimeout(1100); // more than two debounce periods
  assert.deepEqual(await snapshot(p,'reload + idle'),state);
}
function check(state,base,bytes=V,name=bg) {
  const {current,blobHashes,blobKeys,migration,backupJson} = state.v2;
  assert.deepEqual(state.v1,base.v1);
  assert.deepEqual(migration,base.v2.migration);
  assert.equal(backupJson,base.v2.backupJson);
  assert.deepEqual(current.supersededLegacyMedia,base.v2.current.supersededLegacyMedia);
  assert.equal(project(state).media.video,name);
  assert.equal(current.media.video,name);
  const expected = {...base.v2.blobHashes};
  if(bytes) {
    const version = bytes===V?legacy.media.video.version:current.attachmentVersions.video;
    assert.ok(version);
    if(base.v2.blobHashes.video?.hash===sha(bytes)) assert.equal(version,base.v2.current.attachmentVersions.video);
    expected.video = {hash:sha(bytes),name,version};
  } else delete expected.video;
  assert.deepEqual(blobKeys,Object.keys(expected).sort());
  assert.deepEqual(blobHashes,expected);
  assert.deepEqual(current.attachmentVersions,Object.fromEntries(Object.entries(expected).map(([k,v])=>[k,v.version])));
}
async function edit(p,state,value,immediate=false) {
  await aspect(p).selectOption(value);
  if(immediate) await flush(p);
  const saved = await changed(p,state,immediate?'pagehide':'debounced');
  const [width,height] = value==='wide'?[1280,720]:[720,1280];
  assert.deepEqual(project(saved),{...project(state),width,height});
  return saved;
}
async function migrate(p,origin,replace) {
  assert.ok((await seedV1(p,legacy)).committed);
  const {v1} = await readSessions(p);
  await p.goto(origin);
  await waitBootstrap(p,'consent');
  await setQuotaRules(p,[{store:'media'}]);
  await button(p,'Đồng ý chuyển sang V2').click();
  await waitBootstrap(p,'ready');
  const partial = await snapshot(p,'metadata-only');
  assert.equal(partial.v2.migration.status,'completed-metadata-only');
  assert.deepEqual(partial.v2.blobKeys,[]);
  assert.deepEqual(partial.v2.current.supersededLegacyMedia,[]);
  await setQuotaRules(p,[]);
  if(replace) {
    await tab(p,'Media');
    assert.equal(await p.locator('#lib-video-file').count(),1);
    await p.setInputFiles('#lib-video-file',{name:bg,mimeType:'video/mp4',buffer:replacement});
    const selected = await changed(p,partial,'replacement during metadata-only');
    assert.deepEqual(selected.v2.current.supersededLegacyMedia,['video']);
    assert.equal(selected.v2.blobHashes.video.hash,sha(replacement));
    assert.notEqual(selected.v2.current.attachmentVersions.video,legacy.media.video.version);
    await reopen(p,selected);
  }
  const retry = button(p,'Thử sao chép lại media V1');
  await retry.click();
  await retry.waitFor({state:'detached'});
  await waitBootstrap(p,'ready');
  const full = await snapshot(p,'retry');
  assert.deepEqual(full.v1,v1);
  assert.equal(full.v2.backupJson,v1.current.json);
  assert.equal(full.v2.migration.status,'completed');
  if(replace) {
    assert.deepEqual(full.v2.current.supersededLegacyMedia,['video']);
    assert.equal(full.v2.blobHashes.video.hash,sha(replacement));
    assert.notEqual(full.v2.current.attachmentVersions.video,legacy.media.video.version);
  } else assert.deepEqual(full.v2.blobHashes,v1.blobHashes);
}
async function scenario(p,origin,mode) {
  await openSeedPage(p,origin);
  const replacing = mode==='retryReplace';
  if(mode==='retry'||replacing) await migrate(p,origin,replacing);
  else {
    await seed(p,mode);
    await p.goto(origin);
    await waitBootstrap(p,'ready');
  }
  const base = await snapshot(p,'restored');
  assert.deepEqual(base.v2.current.supersededLegacyMedia,replacing?['video']:[]);
  if(mode!=='retry'&&!replacing) {assert.ok(base.v1.absent);assert.equal(base.v2.migration,null);}
  assert.equal(base.v2.blobHashes.audio.hash,sha(A));
  if(mode==='omitted') assert.ok(!Object.hasOwn(project(base),'videoTrack'));
  else if(mode==='empty') assert.deepEqual(project(base).videoTrack,[]);
  else {
    assert.equal(project(base).videoTrack[0].mediaId,'source');
    assert.equal(base.v2.blobHashes['clip:source'].hash,sha(C));
  }
  const bytes = replacing?replacement:V;
  check(base,base,mode==='missing'?null:bytes);
  const library = p.locator('.library');
  if(mode==='reset') {
    await tab(p,'Project');
    await button(library,'Bắt đầu lại').click();
    const reset = await changed(p,base,'reset');
    assert.deepEqual(reset.v2.blobKeys,[]);
    assert.deepEqual(reset.v2.current.attachmentVersions,{});
    assert.equal(project(reset).media.video,null);
    await reopen(p,reset);
  } else if(mode==='conflict') {
    const winner = await p.context().newPage();
    await winner.goto(origin);
    await waitBootstrap(winner,'ready');
    winner.once('dialog',d=>d.accept());
    await button(winner,'Project video mới').click();
    const fresh = await changed(winner,base,'foreign replacement');
    assert.deepEqual(fresh.v2.blobKeys,[]);
    await aspect(p).selectOption('wide');
    await flush(p);
    await p.getByRole('alert').filter({hasText:'tab khác'}).waitFor();
    await aspect(p).selectOption('tall');
    await flush(p);
    await p.waitForTimeout(1100);
    assert.deepEqual(await snapshot(p,'latched'),fresh);
    await reopen(p,fresh);
    const edited = await edit(p,fresh,'wide');
    assert.deepEqual(edited.v2.blobKeys,[]);
    assert.deepEqual(edited.v2.current.attachmentVersions,{});
  } else if(mode==='missing'||mode==='replace') {
    let previous = base;
    if(mode==='missing') {
      previous = await edit(p,base,'wide');
      check(previous,base,null);
      await reopen(p,previous);
      await tab(p,'Project');
      assert.ok((await library.innerText()).includes(bg));
    }
    await tab(p,'Media');
    if(mode==='missing') assert.ok(await button(library,'Bỏ video thiếu').isVisible());
    assert.equal(await library.locator('#lib-video-file').count(),1);
    await p.setInputFiles('#lib-video-file',{name:bg,mimeType:'video/mp4',buffer:replacement});
    const replaced = await changed(p,previous,'same-name relink');
    check(replaced,base,replacement);
    assert.notEqual(replaced.v2.current.attachmentVersions.video,legacy.media.video.version);
    assert.deepEqual(project(replaced),project(previous));
    await reopen(p,replaced);
    await tab(p,'Media');
    assert.equal(await button(library,'Bỏ video thiếu').count(),0);
    await button(library,'Gỡ video').click();
    const removed = await changed(p,replaced,'explicit removal');
    check(removed,base,null,null);
    await reopen(p,removed);
  } else {
    const saved = await edit(p,base,'wide');
    check(saved,base,bytes);
    await reopen(p,saved);
    const flushed = await edit(p,saved,'tall',true);
    check(flushed,base,bytes);
    await reopen(p,flushed);
  }
}

const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await launchBrowser();
  for(const mode of ['omitted','empty','tracked','retry','retryReplace','missing','replace','reset','conflict']) {
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    const errors = [];
    context.on('page',p=>p.on('pageerror',error=>errors.push(error.message)));
    try {
      await installQuotaInjector(context);
      await scenario(await context.newPage(),origin,mode);
      assert.deepEqual(errors,[]);
      console.log('PASS',mode);
    } catch(error) {
      console.error('FAIL',mode,error);
      process.exitCode = 1;
    } finally {await context.close();}
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
