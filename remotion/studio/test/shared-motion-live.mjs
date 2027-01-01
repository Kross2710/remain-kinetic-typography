// Run from remotion/: node studio/test/shared-motion-live.mjs [artifact directory]
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {PRESETS} from '../effects.mjs';
import {startStudioServer,upscaleVideoFilter} from '../server.mjs';
import {waitBootstrap} from './v2-session-fixture.mjs';

const out=process.argv[2]?resolve(process.argv[2]):await mkdtemp(join(tmpdir(),'remain-shared-motion-'));
await mkdir(out,{recursive:true});
const line=(text,starts)=>({text,start:starts[0],words:text.split(' ').map((text,i)=>({text,start:starts[i]}))});
const project={version:1,width:720,height:1280,durationInFrames:900,effect:PRESETS.classic,cues:[
  line('Lời đang ngân',[0,.7,1.4]),line('But I will remain, love',[2.5,2.9,3.3,3.7,4.5]),line('Một câu tiếp theo',[5.8,6.2,6.5,7]),
]};
const server=process.env.STUDIO_TEST_URL?null:await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const base=process.env.STUDIO_TEST_URL ?? `http://127.0.0.1:${server.address().port}`;
const ff=(...args)=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{maxBuffer:16*1024*1024});
let browser;
try{
  const {path}=await ensureBrowser();
  browser=await chromium.launch({executablePath:path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1720,height:1600},acceptDownloads:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await waitBootstrap(page,'ready');
  // Phase 5: scoped to the Inspector tablist — the Library dock has its own category tabs.
  const tab=name=>page.locator('.inspector-tabs').getByRole('tab',{name,exact:true}).click();
  const load=async (name,p)=>{
    await tab('Project');
    await page.locator('#project-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))});
    await page.getByText(`Đã nạp ${name}`,{exact:false}).waitFor();
  };
  await load('fixture.json',project);
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  const current=page.locator('[data-lyric-preset]');
  const stage=page.locator('.stage');
  await page.addStyleTag({content:'.stage.stage {flex:0 0 auto!important;width:720px!important;height:1280px!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important;padding:0!important}.stage.stage > div {max-width:none!important;border:0!important;box-shadow:none!important}'});
  // The V2 panels layout distributes the stage with flex:1, so the height pin
  // needs flex-basis control to actually yield the 720x1280 composition box.
  await page.setViewportSize({width:1720,height:2400});
  async function seek(frame){
    await slider.fill(String(frame));
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await slider.inputValue(),String(frame));
  }
  await tab('Hiệu ứng');
  // V2 wraps each select in a <label> whose accessible name includes the option
  // text, so exact-name matching fails; match the label prefix instead.
  const preset=page.getByLabel(/Mẫu kiểu chữ/);
  const scope=page.getByLabel(/Phạm vi hiệu ứng/);
  const stageSelect=page.getByLabel(/Sân khấu/);
  const entranceSelect=page.getByLabel(/Vào câu/);
  const wordAnimSelect=page.getByLabel(/Nhấn từ/);
  const continuousSelect=page.getByLabel(/Liên tục/);
  const hookSelect=page.getByLabel(/Hook vào câu/);
  // The migrated V1 classic fixture starts on the Classic template defaults.
  assert.equal(await stageSelect.inputValue(),'single');
  assert.equal(await entranceSelect.inputValue(),'classic-rise');
  assert.equal(await wordAnimSelect.inputValue(),'classic-snap');
  assert.equal(await continuousSelect.inputValue(),'none');
  assert.equal(await hookSelect.inputValue(),'default');
  const setSharedSlots=async()=>{
    await stageSelect.selectOption('lyric-flow');
    await entranceSelect.selectOption('web-entry');
    await wordAnimSelect.selectOption('karaoke-wipe');
    await continuousSelect.selectOption('hold-drift');
    await hookSelect.selectOption('ink-reveal');
  };
  await setSharedSlots();
  await seek(9);
  assert.equal(await current.getAttribute('data-shared-entry'),'true');
  assert.equal(await current.getAttribute('data-motion-drift'),'true','Drift marks the active line');
  const fill=Number(await current.locator('[data-motion-wipe]').nth(1).getAttribute('data-motion-wipe'));
  assert.ok(fill>0 && fill<1,'Partial fill in the second grapheme');
  await preset.selectOption('aurora');
  assert.equal(await current.getAttribute('data-lyric-preset'),'aurora');
  // V2 applies templates atomically: every slot resets to the new template.
  assert.equal(await entranceSelect.inputValue(),'aurora-rise');
  assert.equal(await wordAnimSelect.inputValue(),'aurora-smooth');
  assert.equal(await continuousSelect.inputValue(),'none');
  assert.equal(await stageSelect.inputValue(),'single');
  assert.equal(await hookSelect.inputValue(),'default');
  await preset.selectOption('web-match');
  await page.frameLocator('iframe[data-web-match]').locator('html[data-web-match-frame]').waitFor();
  assert.equal(await page.locator('[data-section="effects"]').count(),0);
  await preset.selectOption('whisper');
  await setSharedSlots();
  await seek(78);
  assert.equal(await current.getAttribute('data-lyric-preset'),'whisper');
  await scope.selectOption('line');
  assert.equal(await continuousSelect.inputValue(),'inherit','A line without an override inherits the Whisper project drift');
  assert.equal(await current.getAttribute('data-motion-drift'),'true','Whisper lines drift through the inherited project channel');
  await scope.selectOption('project');
  await continuousSelect.selectOption('none');
  assert.equal(await current.getAttribute('data-motion-drift'),null,'Turning off project drift removes drift from every line');
  await continuousSelect.selectOption('hold-drift');
  await scope.selectOption('line');
  await wordAnimSelect.selectOption('karaoke-wipe');
  await page.getByRole('button',{name:'Dùng kiểu mặc định',exact:true}).click();
  await scope.selectOption('project');
  assert.equal(await current.getAttribute('data-lyric-preset'),'whisper','A line-only motion override must not pin its preset');
  await page.getByRole('button',{name:'Đánh dấu hook',exact:true}).click();
  assert.ok(await current.locator('[data-motion-ink]').count()>0);
  assert.equal(await current.locator('[data-held-glyph]').first().evaluate(el=>el.style.opacity),'0');
  const scroll=page.locator('[data-flow-offset]');
  const firstOffset=await scroll.getAttribute('data-flow-offset');
  await seek(103);
  const secondOffset=await scroll.getAttribute('data-flow-offset');
  assert.ok(Number(secondOffset)<Number(firstOffset),'The whole lyric column should scroll upward');
  assert.equal(await page.locator('[data-flow-past]').count(),1);
  await seek(78);
  assert.equal(await scroll.getAttribute('data-flow-offset'),firstOffset,'Flow must be deterministic when seeking back');
  await seek(143);
  assert.ok(Number(await current.locator('[data-held-glyph]').first().evaluate(el=>el.style.opacity))>0,'Held word becomes visible when sung');
  await scope.selectOption('line');
  const wipe=wordAnimSelect;
  await wipe.selectOption('none');
  assert.equal(await current.locator('[data-motion-wipe]').count(),0);
  await wipe.selectOption('inherit');
  assert.ok(await current.locator('[data-motion-wipe]').count()>0);
  await wipe.selectOption('none');
  await scope.selectOption('project');
  await preset.selectOption('classic');
  assert.equal(await current.getAttribute('data-lyric-preset'),'classic','A line-only motion override must not pin its preset');
  await setSharedSlots();
  await seek(15);
  assert.ok(await current.locator('[data-motion-wipe]').count()>0,'Other lines inherit the project wipe');
  await tab('Project');
  const downloading=page.waitForEvent('download');
  await page.getByRole('button',{name:'Lưu project',exact:true}).click();
  const file=join(out,'shared-motion.project.json');
  await (await downloading).saveAs(file);
  const saved=JSON.parse(await readFile(file,'utf8'));
  assert.equal(saved.version,2);
  assert.equal(saved.style.effects.entrance.id,'web-entry');
  assert.equal(saved.style.effects.wordAnim.id,'karaoke-wipe');
  assert.equal(saved.style.effects.continuous.id,'hold-drift');
  assert.equal(saved.style.stage.id,'lyric-flow');
  assert.equal(saved.style.effects.hookEntrance.id,'ink-reveal');
  assert.equal(saved.cues[1].styleOverride.effects.wordAnim.id,'none');
  assert.equal(saved.cues[1].hook,true);
  assert.equal(saved.cues[0].styleOverride,undefined);
  await load('restored.json',saved);
  await seek(90);
  assert.equal(await current.locator('[data-motion-wipe]').count(),0);
  assert.ok(await current.locator('[data-motion-ink]').count()>0);
  await tab('Hiệu ứng');
  await scope.selectOption('line');
  await wipe.selectOption('inherit');
  // The export fixture matches the picture on the preview, after inheriting.
  const mix={...saved,cues:saved.cues.map(({styleOverride,...cue})=>cue),renderRange:{startFrame:72,endFrame:150}};
  const samples=[74,82,103,143];
  for(const frame of samples){
    await seek(frame);
    await stage.screenshot({path:join(out,`shared-preview-${frame}.png`),style:'.inspector,.transport,.topbar{visibility:hidden!important}'});
  }
  assert.deepEqual(errors,[]);
  if(!process.env.STUDIO_PREVIEW_ONLY){
    const form=new FormData();
    form.set('project',JSON.stringify(mix));
    const audio=await readFile(new URL('../../../assets/audio/clip.mp3',import.meta.url));
    form.set('audio',new Blob([audio],{type:'audio/mpeg'}),'clip.mp3');
    const response=await fetch(`${base}/api/render`,{method:'POST',body:form});
    assert.equal(response.status,202,await response.clone().text());
    const {jobId}=await response.json();
    let job;
    for(let i=0;i<900;i++){
      job=await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
      if(job.status!=='running')break;
      await delay(300);
    }
    assert.equal(job.status,'done',JSON.stringify(job));
    const video=await fetch(`${base}/api/render/jobs/${jobId}/file`);
    assert.equal(video.status,200);
    const mp4=join(out,'shared-motion.mp4');
    await writeFile(mp4,Buffer.from(await video.arrayBuffer()));
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,nb_frames','-of','json',mp4],{encoding:'utf8'}));
    const {codec_name,width,height,nb_frames}=streams[0];
    assert.deepEqual({codec_name,width,height,nb_frames},{codec_name:'h264',width:1920,height:1080,nb_frames:'78'});
    assert.equal(streams[1]?.codec_name,'aac');
    // Bring the native-resolution preview to the 1920x1080 master size with the
    // exact same filter the export uses, so the pixel comparison is apples-to-apples.
    const upscaleTo1080=(path,target)=>ff('-i',path,'-vf',upscaleVideoFilter({fullRange:true}),'-frames:v','1','-threads:v','1',target);
    const rgb=path=>ff('-i',path,'-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','-');
    for(const frame of samples){
      const png=join(out,`shared-mp4-${frame}.png`);
      ff('-i',mp4,'-vf',`select=eq(n\\,${frame-mix.renderRange.startFrame})`,'-frames:v','1','-threads:v','1',png);
      const preview1080=join(out,`shared-preview-${frame}-1080.png`);
      upscaleTo1080(join(out,`shared-preview-${frame}.png`),preview1080);
      const actual=rgb(png),preview=rgb(preview1080);
      assert.equal(actual.length,1920*1080*3);assert.equal(preview.length,actual.length);
      let error=0;
      for(let i=0;i<actual.length;i++)error+=(actual[i]-preview[i])**2;
      const psnr=10*Math.log10(255**2/(error/actual.length));
      assert.ok(psnr>30,`Preview/MP4 differ on frame ${frame}: ${psnr.toFixed(2)} dB`);
      console.log(`frame ${frame}: ${psnr.toFixed(2)} dB`);
    }
  }
  console.log(`Shared effects verified on Classic, Aurora and Whisper: ${out}`);
}finally{
  await browser?.close();server?.close();server?.closeAllConnections();
}
