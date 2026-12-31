// Run from remotion/: node --test studio/test/legacy-media-e2e.mjs
// Generated fixtures only; each case gets an empty, non-persistent browser context.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {PRESETS} from '../effects.mjs';
import {startStudioServer} from '../server.mjs';

const names={audio:'p12-tone.wav',video:'p12-video.mp4'};
const cases=[
  {name:'omitted media',keep:['audio','video'],frames:360},
  {name:'empty media object',media:{},keep:['audio','video'],frames:360},
  {name:'partial matching audio',media:{audio:names.audio},keep:['audio','video'],frames:360},
  {name:'partial matching video',media:{video:names.video},keep:['audio','video'],frames:360},
  {name:'explicit null audio',media:{audio:null},keep:['video'],frames:360},
  {name:'explicit null video',media:{video:null},keep:['audio'],frames:270},
  {name:'explicit null both',media:{audio:null,video:null},keep:[],frames:900},
  // A missing source can be longer than the available attachments. Preserve its
  // stored timeline while requiring an exact-name relink, not case folding.
  {name:'mismatched audio filename',media:{audio:'P12-tone.wav'},keep:['video'],storedFrames:450,frames:450},
  {name:'mismatched video filename',media:{video:'other-video.mp4'},keep:['audio'],storedFrames:450,frames:450},
  {name:'mismatched both filenames',media:{audio:'other-tone.wav',video:'other-video.mp4'},keep:[],storedFrames:450,frames:450},
  // Issue #24 regression: short stored timeline (90f) with longer retained attachment (360f / 270f).
  {name:'mismatched audio with short stored timeline',media:{audio:'missing.wav'},keep:['video'],storedFrames:90,frames:360,verifyRelink:'audio'},
  {name:'mismatched video with short stored timeline',media:{video:'missing.mp4'},keep:['audio'],storedFrames:90,frames:270},
  {name:'mismatched both with short stored timeline',media:{audio:'missing.wav',video:'missing.mp4'},keep:[],storedFrames:90,frames:90},
  {name:'invalid audio with null video is atomic',media:{audio:123,video:null},invalid:true},
  {name:'invalid video with null audio is atomic',media:{audio:null,video:[]},invalid:true},
  {name:'null media container is rejected',media:null,invalid:true},
  {name:'array media container is rejected',media:[],invalid:true},
  {name:'string media container is rejected',media:'bad',invalid:true},
];

// All state comes from DOM media elements, including Web Match's same-origin
// iframe. Comparing currentTime (not just the slider) catches discarded sources.
function mediaSnapshot() {
  const docs=[document,...[...document.querySelectorAll('iframe[data-web-match]')].map(el=>el.contentDocument).filter(Boolean)];
  return docs.flatMap(doc=>[...doc.querySelectorAll('audio,video')].map(el=>({
    kind:el.tagName.toLowerCase(),src:(el.currentSrc||el.src).split('#')[0],
    time:el.currentTime,ready:el.readyState,seeking:el.seeking,
  }))).filter(el=>el.src.startsWith('blob:'));
}

await test('legacy JSON preserves intentional media semantics in both preview engines', {timeout:300000}, async t=>{
  const out=process.env.STUDIO_MEDIA_EVIDENCE?resolve(process.env.STUDIO_MEDIA_EVIDENCE):await mkdtemp(join(tmpdir(),'remain-legacy-media-'));
  await mkdir(out,{recursive:true});
  const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y',...args]);
  ff('-f','lavfi','-i','sine=frequency=440:sample_rate=16000:duration=9','-c:a','pcm_s16le',join(out,names.audio));
  ff('-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=12','-c:v','libx264','-threads','1','-pix_fmt','yuv420p',join(out,names.video));
  const report=[];
  let server,browser;
  try {
    server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
    const base=`http://127.0.0.1:${server.address().port}`;
    assert.notEqual(server.address().port,4317,'Never connect to the production listener');
    const runtime=await ensureBrowser();
    assert.ok('path' in runtime,JSON.stringify(runtime));
    browser=await chromium.launch({executablePath:runtime.path,args:['--no-sandbox']});
    for(const preset of ['web-match','whisper'])for(const scenario of cases) {
      await t.test(`${preset}: ${scenario.name}`,async()=>{
        const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
        await context.addInitScript(()=>{
          window.p12Revocations=[];
          const revoke=URL.revokeObjectURL.bind(URL);
          URL.revokeObjectURL=url=>{
            const docs=[document,...[...document.querySelectorAll('iframe[data-web-match]')].map(el=>el.contentDocument).filter(Boolean)];
            const inUse=docs.some(doc=>[...doc.querySelectorAll('audio,video')].some(el=>[el.src,el.currentSrc].some(src=>src.split('#')[0]===url)));
            window.p12Revocations.push({url,inUse});
            revoke(url);
          };
        });
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        const evidence={preset,scenario:scenario.name,url:base};
        try {
          await page.goto(base);
          // Phase 5: scoped to the Inspector tablist — the Library dock has its own category tabs.
          const tab=name=>page.locator('.inspector-tabs').getByRole('tab',{name,exact:true}).click();
          const slider=page.getByRole('slider',{name:'Vị trí timeline'});
          const project={version:1,width:1280,height:720,durationInFrames:90,cues:[{text:'Keep both',start:0,words:[{text:'Keep',start:0},{text:'both',start:1}]}],effect:PRESETS[preset]};
          const load=async(value,name)=>{
            await tab('Project');
            await page.locator('#project-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
          };
          await load(project,'seed.json');
          await page.getByText('Đã nạp seed.json',{exact:false}).waitFor();
          await tab('Media');
          await page.locator('#audio-file').setInputFiles(join(out,names.audio));
          await page.getByText('Đã nạp nhạc.',{exact:true}).waitFor();
          await page.locator('#video-file').setInputFiles(join(out,names.video));
          await page.getByText('Đã nạp video.',{exact:true}).waitFor();
          await page.waitForFunction(()=>document.querySelector('input[aria-label="Vị trí timeline"]')?.max==='359');
          const ready=async()=>{
            const deadline=Date.now()+10000;
            do {
              const media=await page.evaluate(mediaSnapshot);
              if(['audio','video'].every(kind=>media.some(el=>el.kind===kind&&el.ready>=2)))return media;
              await page.waitForTimeout(40);
            }while(Date.now()<deadline);
            assert.fail(`Both generated sources must decode: ${JSON.stringify(await page.evaluate(mediaSnapshot))}`);
          };
          const original=await ready();
          const urls=Object.fromEntries(['audio','video'].map(kind=>[kind,original.find(el=>el.kind===kind).src]));
          evidence.originalUrls=urls;
          const seek=async(frame,keep)=>{
            await slider.fill(String(frame));
            if(preset==='web-match')await page.frameLocator('iframe[data-web-match]').locator(`html[data-web-match-frame="${frame}"]`).waitFor();
            else await page.locator('[data-lyric-preset="whisper"]').waitFor();
            const deadline=Date.now()+8000;
            let media;
            do {
              media=await page.evaluate(mediaSnapshot);
              if(keep.every(kind=>media.some(el=>el.kind===kind&&el.src===urls[kind]&&el.ready>=2&&!el.seeking&&Math.abs(el.time-frame/30)<.12))) {
                assert.equal(await slider.inputValue(),String(frame));
                return media;
              }
              await page.waitForTimeout(40);
            }while(Date.now()<deadline);
            assert.fail(`Real ${preset} media seek to ${frame/30}s failed: ${JSON.stringify(media)}`);
          };
          await seek(180,['audio','video']);
          const candidate={...project,durationInFrames:scenario.storedFrames??project.durationInFrames,...(Object.hasOwn(scenario,'media')?{media:scenario.media}:{}),...(scenario.invalid?{cues:[{text:'Rejected',start:0,words:[{text:'Rejected',start:0}]}]}:{})};
          await load(candidate,'candidate.json');
          if(scenario.invalid) {
            await page.getByText(/Media phải/).waitFor();
            assert.equal(await slider.inputValue(),'180','Rejected metadata must not reset the playhead');
          }else await page.getByText('Đã nạp candidate.json',{exact:false}).waitFor();
          const keep=scenario.invalid?['audio','video']:scenario.keep;
          const frames=scenario.invalid?360:scenario.frames;
          assert.equal(Number(await slider.getAttribute('max')),frames-1,'Timeline must reflect retained decoded sources, or explicit missing-file metadata');
          evidence.timelineFrames=frames;
          evidence.kept=keep;
          // Wait for removed media to unmount, without substituting a UI-name check.
          await page.waitForFunction(({keep,urls})=>{
            const docs=[document,...[...document.querySelectorAll('iframe[data-web-match]')].map(el=>el.contentDocument).filter(Boolean)];
            return ['audio','video'].every(kind=>keep.includes(kind)||!docs.some(doc=>[...doc.querySelectorAll(kind)].some(el=>[el.src,el.currentSrc].some(src=>src.split('#')[0]===urls[kind]))));
          },{keep,urls});
          evidence.seeks=[];
          for(const frame of frames>180?[60,180,30]:[60,30])evidence.seeks.push({frame,media:await seek(frame,keep)});
          for(const kind of keep) {
            assert.equal(await page.evaluate(url=>fetch(url).then(res=>res.ok),urls[kind]),true,`${kind} URL must stay valid`);
            assert.equal(await page.evaluate(url=>window.p12Revocations.some(item=>item.url===url),urls[kind]),false,`${kind} URL must not be revoked while retained`);
          }
          if(keep.length<2)await page.waitForFunction(({keep,urls})=>['audio','video'].filter(kind=>!keep.includes(kind)).every(kind=>window.p12Revocations.some(entry=>entry.url===urls[kind])),{keep,urls});
          const requiresRelink=!scenario.invalid&&['audio','video'].some(kind=>typeof scenario.media?.[kind]==='string'&&!keep.includes(kind));
          // 6A.3-B.2: the trigger is always live; readiness is reported inside the
          // dialog — an actionable missing-media error blocks submit, a ready project enables it.
          const exportTrigger=page.getByRole('button',{name:'Xuất MP4',exact:true});
          const exportDialog=page.getByRole('dialog',{name:'Thiết lập xuất video'});
          const exportSubmit=exportDialog.getByRole('button',{name:'Xuất MP4',exact:true});
          assert.equal(await exportTrigger.isDisabled(),false,'The export trigger stays live even when relinking is required');
          await exportTrigger.click();
          await exportDialog.waitFor();
          if(requiresRelink){
            await exportDialog.getByText(/Thiếu media/).waitFor();
            assert.equal(await exportSubmit.isDisabled(),true,'Missing media blocks submit with an actionable error');
          }else{
            await exportDialog.getByText('Sẵn sàng xuất MP4.').waitFor();
            assert.equal(await exportSubmit.isEnabled(),true,'A ready project enables submit');
          }
          await page.keyboard.press('Escape');
          await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
          await tab('Media');
          for(const kind of ['audio','video'])assert.equal(await page.locator('.inspector .filename').filter({hasText:names[kind]}).count(),keep.includes(kind)?1:0);
          if(!scenario.invalid)for(const kind of ['audio','video'])if(typeof scenario.media?.[kind]==='string'&&!keep.includes(kind)) {
            await page.locator('.inspector').getByText(new RegExp(`Thiếu ${kind==='audio'?'nhạc':'video'}:`)).waitFor();
          }
          await tab('Project');
          const downloaded=page.waitForEvent('download');
          await page.getByRole('button',{name:'Lưu project',exact:true}).click();
          const saved=join(out,`${preset}-${cases.indexOf(scenario)}.json`);
          await (await downloaded).saveAs(saved);
          const persisted=JSON.parse(await readFile(saved,'utf8'));
          const expectedMedia=Object.fromEntries(['audio','video'].map(kind=>[kind,keep.includes(kind)?names[kind]:scenario.media?.[kind]??null]));
          assert.deepEqual(persisted.media,expectedMedia);
          assert.equal(persisted.durationInFrames,frames);
          assert.equal(persisted.cues[0].text,'Keep both','Invalid load must not replace project contents');
          if(scenario.verifyRelink==='audio') {
            await load(persisted,'reloaded-short.json');
            await page.getByText('Đã nạp reloaded-short.json',{exact:false}).waitFor();
            assert.equal(Number(await slider.getAttribute('max')),359,'Reloading saved short-mismatch JSON preserves retained video length');
            await exportTrigger.click();
            await exportDialog.getByText(/Thiếu media/).waitFor();
            assert.equal(await exportSubmit.isDisabled(),true,'Missing audio still blocks submit after reload');
            await page.keyboard.press('Escape');
            await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
            await tab('Media');
            await page.locator('#audio-file').setInputFiles({name:scenario.media.audio,mimeType:'audio/wav',buffer:await readFile(join(out,names.audio))});
            await page.getByText('Đã nạp nhạc.',{exact:true}).waitFor();
            assert.equal(Number(await slider.getAttribute('max')),359);
            await exportTrigger.click();
            await exportDialog.getByText('Sẵn sàng xuất MP4.').waitFor();
            assert.equal(await exportSubmit.isEnabled(),true,'Exact-name relink restores submit readiness');
            await page.keyboard.press('Escape');
            await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
          }
          evidence.revocations=await page.evaluate(()=>window.p12Revocations);
          assert.deepEqual(evidence.revocations.filter(entry=>entry.inUse),[],'Never revoke a media URL still used by either preview document');
          assert.deepEqual(errors,[]);
          if(scenario.name==='omitted media')await page.locator('.stage').screenshot({path:join(out,`${preset}-retained.png`)});
          evidence.status='passed';
        }catch(error) {
          evidence.status='failed';evidence.error=String(error);
          evidence.footer=await page.locator('footer').innerText().catch(()=>'unavailable');
          evidence.media=await page.evaluate(mediaSnapshot).catch(()=>[]);
          await page.screenshot({path:join(out,`${preset}-${cases.indexOf(scenario)}-failure.png`)}).catch(()=>{});
          throw error;
        }finally {
          report.push(evidence);
          await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
          await context.close();
        }
      });
    }
    assert.equal(report.length,2*cases.length);
    assert.equal(report.filter(item=>item.status==='passed').length,2*cases.length);
    console.log(`Verified ${report.length} isolated legacy media scenarios; evidence: ${out}`);
  }finally {
    await browser?.close();
    if(server){server.close();server.closeAllConnections();}
  }
});
