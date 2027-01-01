// Run from remotion/: node studio/test/drift-only-live.mjs [artifact directory]
// Regression test for the drift-only configuration (only hold drift on, no shared
// entry/ink). The hold drift must not start while the words are still entering:
// its anchor is the base preset's default entry (entry + stagger * (words-1)), so
// drift stays zero until the last word settles, then eases in. Before the fix the
// anchor fell back to 0, so the whole line floated up as soon as the cue started —
// visible on long lines where the entry window is long.
//
// We render the real scene in a browser (30 fps) and compare the line's translateY
// while the last words are still appearing (must be ~0, i.e. no drift) against the
// position long after the entry settled (must be fully drifted). The long line keeps
// the entry window wide enough that the old code's premature drift is clearly below
// the "no drift" threshold.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer,upscaleVideoFilter} from '../server.mjs';
import {waitBootstrap} from './v2-session-fixture.mjs';

const out=process.argv[2]?resolve(process.argv[2]):await mkdtemp(join(tmpdir(),'remain-drift-only-'));
await mkdir(out,{recursive:true});

// Aurora preset with ONLY drift on. A single long-held cue with many words so the
// default entry window (entry + (words-1)*stagger) is long enough to observe the
// difference between "drift waits for entry" (fixed) and "drift starts at 0" (bug).
// Single-letter words keep the cue text under the 90-char limit while the word
// count stays high; only the count matters for the line-level drift anchor.
const WORDS=30;
const words=Array.from({length:WORDS},(_,i)=>({text:String.fromCharCode(97+i%26),start:i*.045}));
const project={
  version:1,width:720,height:1280,durationInFrames:900,
  effect:{preset:'aurora',font:'serif',size:1,color:'#ece3d4',accent:'#f0b15c',entry:.65,stagger:.045,motion:{drift:true}},
  cues:[
    {text:words.map(w=>w.text).join(' '),start:0,words},
  ],
};

const server=process.env.STUDIO_TEST_URL?null:await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const base=process.env.STUDIO_TEST_URL ?? `http://127.0.0.1:${server.address().port}`;
let browser;
try{
  const {path}=await ensureBrowser();
  browser=await chromium.launch({executablePath:path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1720,height:1600}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await waitBootstrap(page,'ready');
  // Phase 5: scoped to the Inspector tablist — the Library dock has its own category tabs.
  const tab=name=>page.locator('.inspector-tabs').getByRole('tab',{name,exact:true}).click();
  const load=async (name,p)=>{
    await tab('Project');
    await page.locator('#project-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))});
    await page.getByText(`Đã nạp ${name}`, {exact:false}).waitFor();
  };
  await load('drift-only.json',project);
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  async function seek(frame){
    await slider.fill(String(frame));
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await slider.inputValue(),String(frame));
  }
  // Force the drift-only motion state explicitly (aurora template, continuous = hold-drift).
  await tab('Hiệu ứng');
  await page.getByLabel('Mẫu kiểu chữ').selectOption('aurora');
  await page.getByLabel('Liên tục').selectOption('hold-drift');

  const readTransform=()=>page.evaluate(()=>{
    const el=document.querySelector('[data-lyric-preset="aurora"]');
    return el?el.style.transform:'';
  });

  // Frame 45 (t=1.5s @30fps): the whole line has risen, but the last words are
  // still appearing (default entry ends at 0.65 + 29*0.045 = 1.955s). No drift yet.
  await seek(45);
  const during=await readTransform();
  // Frame 300 (t=10.0s @30fps): long after the entry settled. Drift fully in.
  await seek(300);
  const after=await readTransform();

  // V2 omits the inline transform entirely when drift is zero (entrance motion
  // lives per-word; the line-level transform carries drift only), so a missing
  // transform reads as 0px — the same value V1's identity translateY(0px) had.
  const translateY=transform=>{
    const m=transform.match(/translateY\((-?[\d.]+)px\)/);
    return m?Number(m[1]):0;
  };
  const duringY=translateY(during);
  const afterY=translateY(after);
  console.log(`during entry translateY (frame 45): ${duringY}px`);
  console.log(`after entry    translateY (frame 300): ${afterY}px`);

  assert.ok(duringY>-1,`Drift is zero while the words are still entering (got ${duringY}px, expected >= ~0)`);
  assert.ok(afterY<-10,`Drift eases in only after the default entry settles (got ${afterY}px, expected below ~-10px)`);

  // The same scene must render identically in the browser preview and the MP4
  // export: drift is computed by the shared motion used by both. We capture the
  // stage at a during-entry frame (no drift) and an after-entry frame (drift in),
  // render that exact range to MP4, then compare the extracted frames pixel-for-pixel.
  const stage=page.locator('.stage');
  await page.addStyleTag({content:'.stage.stage {flex:0 0 auto!important;width:720px!important;height:1280px!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important;padding:0!important}.stage.stage > div {max-width:none!important;border:0!important;box-shadow:none!important}'});
  // The V2 panels layout distributes the stage with flex:1, so the height pin
  // needs flex-basis control to actually yield the 720x1280 composition box.
  await page.setViewportSize({width:1720,height:2400});
  const samples=[45,115];
  for(const frame of samples){
    await seek(frame);
    await stage.screenshot({path:join(out,`drift-preview-${frame}.png`),style:'.inspector,.transport,.topbar{visibility:hidden!important}'});
  }
  if(!process.env.STUDIO_PREVIEW_ONLY){
    const mix={...project,renderRange:{startFrame:45,endFrame:120}};
    const form=new FormData();
    form.set('project',JSON.stringify(mix));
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
    const mp4=join(out,'drift-only.mp4');
    await writeFile(mp4,Buffer.from(await video.arrayBuffer()));
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,nb_frames','-of','json',mp4],{encoding:'utf8'}));
    const {width,height}=streams[0];
    assert.deepEqual({width,height},{width:1920,height:1080});
    const ff=(...args)=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{maxBuffer:16*1024*1024});
    const upscaleTo1080=(path,target)=>ff('-i',path,'-vf',upscaleVideoFilter({fullRange:true}),'-frames:v','1','-threads:v','1',target);
    const rgb=path=>ff('-i',path,'-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','-');
    for(const frame of samples){
      const png=join(out,`drift-mp4-${frame}.png`);
      ff('-i',mp4,'-vf',`select=eq(n\\,${frame-mix.renderRange.startFrame})`,'-frames:v','1','-threads:v','1',png);
      const preview1080=join(out,`drift-preview-${frame}-1080.png`);
      upscaleTo1080(join(out,`drift-preview-${frame}.png`),preview1080);
      const actual=rgb(png),preview=rgb(preview1080);
      assert.equal(actual.length,1920*1080*3);assert.equal(preview.length,actual.length);
      let error=0;
      for(let i=0;i<actual.length;i++)error+=(actual[i]-preview[i])**2;
      const psnr=10*Math.log10(255**2/(error/actual.length));
      assert.ok(psnr>30,`Preview/MP4 differ on frame ${frame}: ${psnr.toFixed(2)} dB`);
      console.log(`frame ${frame}: ${psnr.toFixed(2)} dB`);
    }
  }
  assert.deepEqual(errors,[]);
  console.log(`Drift-only entry verified: drift waits for the default entry to settle: ${out}`);
}finally{
  await browser?.close();server?.close();server?.closeAllConnections();
}
