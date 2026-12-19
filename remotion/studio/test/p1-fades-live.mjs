// P1.4: real Scene opacity checks and two real Studio-worker MP4 exports.
// Run from remotion/: node studio/test/p1-fades-live.mjs [evidence-dir]
import assert from 'node:assert/strict';
import {createServer as createHttpServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile, mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {PRESETS} from '../effects.mjs';
import {startStudioServer} from '../server.mjs';

const output = process.argv[2] ?? await mkdtemp(join(tmpdir(),'remain-p1-fades-'));
await mkdir(output,{recursive:true});
const durations=[.17,.3,.5,.8,2];
const slots=[];
let cursor=0;
for(const duration of durations){
  const endSeconds=cursor/30+duration;
  const floor=Math.floor(endSeconds*30);
  const endFrame=floor/30>=endSeconds?floor:floor+1;
  slots.push({startFrame:cursor,duration,endFrame});
  cursor=endFrame+6;
}
const frameCount=cursor;
const clip={id:'clip',mediaId:'clip',name:'generated.mp4',sourceFrames:frameCount,inFrame:0,outFrame:frameCount,muted:true};
const cue=(start,end)=>({text:'hello',start,words:[{text:'hello',start}],attachment:{end,segments:[{clipId:'clip',offsetFrames:0}]}});
const project=(preset)=>({width:720,height:1280,durationInFrames:frameCount,effect:PRESETS[preset],videoTrack:[clip],cues:slots.map(({startFrame,duration})=>cue(startFrame/30,startFrame/30+duration))});
const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,esbuild:{jsx:'automatic'},
  cacheDir:fileURLToPath(new URL('../../node_modules/.vite-p1-fades',import.meta.url)),
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
  server:{middlewareMode:true,hmr:false},plugins:[{name:'fixture',configureServer(s){s.middlewares.use('/fixture',(_req,res)=>{
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><style>body{margin:0}</style><div id="root"></div><script type="module" src="/test/preview-lyric-fixture.tsx"></script>');
  });}}]});
const http=createHttpServer(vite.middlewares);
let browser,worker;
const results={browser:[],renders:[]};
try{
  await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:(await ensureBrowser()).path,args:['--no-sandbox']});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
  await page.waitForFunction(()=>typeof window.show==='function');
  async function show(p,f){
    await page.evaluate(([p,f])=>window.show(p,f,false,false),[p,f]);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  }
  async function opacity(f){
    await page.evaluate(f=>window.seek(f),f);
    return page.evaluate(()=>{const el=document.querySelector('[data-lyric-preset]');return el?Number(getComputedStyle(el).opacity):null;});
  }
  for(const preset of ['hk97','indie-rnb']){
    const p=project(preset);
    await show(p,0);
    for(const slot of slots){
      const values=[];
      for(let frame=slot.startFrame;frame<=slot.endFrame;frame++) values.push(await opacity(frame));
      assert.equal(values[0],0);
      assert.equal(values.at(-1),null,'exclusive attachment end');
      const peak=Math.max(...values.filter(v=>v!==null));
      assert.ok(peak>.85,`${preset}/${slot.duration} peak ${peak}`);
      assert.ok(values.at(-2)<peak,'fade-out before disappearance');
      results.browser.push({preset,...slot,values,peak});
    }
  }
  // Source-clock timing, adjacent boundaries, an explicit gap and the last cue.
  for(const preset of ['hk97','indie-rnb']){
    const song=(text,start,timing)=>({text,start,words:[{text,start}],...(timing?{timing}: {})});
    await show({width:720,height:1280,durationInFrames:120,effect:PRESETS[preset],cues:[
      song('one',0,{startFrame:0,endFrame:30,offsetFrames:0}),
      song('two',1,{startFrame:30,endFrame:60,offsetFrames:0}),
      song('three',3),
    ]},0);
    assert.equal(await opacity(0),0);
    assert.equal(await opacity(12),1);
    assert.ok((await opacity(29))<.03);
    assert.equal(await opacity(30),0);
    assert.equal(await opacity(60),null);
    assert.equal(await opacity(89),null);
    assert.equal(await opacity(90),0);
    assert.equal(await opacity(102),1);
    assert.ok((await opacity(119))<.03);
    assert.equal(await page.locator('[data-outgoing-lyric]').count(),0);
    // Trimming changes the visible window, not the immutable karaoke marks.
    await show({width:720,height:1280,durationInFrames:120,effect:PRESETS[preset],cues:[
      song('trimmed',0,{startFrame:30,endFrame:90,offsetFrames:0}),
    ]},30);
    assert.equal(await opacity(30),0,'timed trim fades in at its visible start, not the old word mark');
    assert.equal(await opacity(42),1);
    assert.ok((await opacity(89))<.03);
    assert.equal(await opacity(90),null);
  }
  // Legacy presets retain native word entry and the pre-existing .9s trail.
  for(const preset of ['classic','aurora']){
    await show({width:720,height:1280,durationInFrames:120,effect:PRESETS[preset],cues:[
      {text:'one',start:0,words:[{text:'one',start:0}]},
      {text:'two',start:1,words:[{text:'two',start:1}]},
    ]},0);
    assert.equal(await opacity(0),1,'no cinematic opacity on legacy');
    await opacity(40);
    assert.equal(await page.locator('[data-outgoing-lyric]').count(),preset==='aurora'?1:0,'Aurora retains its trail; Classic remains trail-free');
    await opacity(58);
    assert.equal(await page.locator('[data-outgoing-lyric]').count(),0,'legacy trail ends after .9s');
  }
  assert.deepEqual(errors,[]);
  await browser.close();browser=null;
  await Promise.all([vite.close(),new Promise(resolve=>http.close(resolve))]);
  const source=join(output,'generated.mp4');
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i',`color=c=0x101418:s=720x1280:r=30:d=${frameCount/30}`,'-frames:v',String(frameCount),'-c:v','libx264','-pix_fmt','yuv420p',source]);
  worker=await startStudioServer({port:0,bindHost:'127.0.0.1'});
  const base=`http://127.0.0.1:${worker.address().port}`;
  for(const preset of ['hk97','indie-rnb']){
    const form=new FormData();form.set('project',JSON.stringify(project(preset)));
    form.set('clip-clip',new File([await readFile(source)],'generated.mp4',{type:'video/mp4'}));
    const response=await fetch(`${base}/api/render`,{method:'POST',body:form});
    assert.equal(response.status,202,await response.clone().text());
    const {jobId}=await response.json();
    let job;
    const deadline=Date.now()+10*60_000;
    do{
      await delay(300);
      job=await (await fetch(`${base}/api/render/jobs/${jobId}`)).json();
    }while(['running','queued'].includes(job.status)&&Date.now()<deadline);
    assert.equal(job.status,'done',JSON.stringify(job));
    const download=await fetch(`${base}/api/render/jobs/${jobId}/file`);
    assert.equal(download.status,200);
    const path=join(output,`${preset}.mp4`);await writeFile(path,Buffer.from(await download.arrayBuffer()));
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,nb_frames,color_transfer','-of','json',path]));
    const {width,height,nb_frames,color_transfer}=info.streams[0];
    assert.equal(Number(nb_frames),frameCount);
    const y=Math.round(height*(preset==='hk97'?.85:.44));
    const h=Math.round(height*.13),w=Math.round(width*.8),x=Math.round(width*.1);
    const rgb=execFileSync('ffmpeg',['-v','error','-i',path,'-vf',`crop=${w}:${h}:${x}:${y}`,'-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:256*1024*1024});
    const stride=w*h*3;
    assert.equal(rgb.length/stride,frameCount);
    const rec709Eotf=e=>e<0.081?e/4.5:((e+0.099)/1.099)**(1/0.45);
    const srgbOetf=l=>l<=0.0031308?12.92*l:1.055*(l**(1/2.4))-0.055;
    const toSrgb=Array.from({length:256},(_,v)=>color_transfer==='bt709'?Math.round(255*srgbOetf(rec709Eotf(v/255))):v);
    const mass=[];
    for(let start=0;start<rgb.length;start+=stride){let total=0;for(let i=start;i<start+stride;i+=3)total+=Math.max(0,toSrgb[rgb[i]]-90);mass.push(total);}
    const normal=slots.at(-1),normalPeak=Math.max(...mass.slice(normal.startFrame,normal.endFrame));
    assert.ok(normalPeak>1000);
    const profiles=[];
    for(const slot of slots){
      const values=mass.slice(slot.startFrame,slot.endFrame),peak=Math.max(...values);
      assert.ok(peak/normalPeak>.7,`${preset}/${slot.duration} rendered peak ratio ${peak/normalPeak}`);
      assert.ok(values[0]<normalPeak*.02);
      assert.ok(values.at(-1)<peak*.8,'visible fade-out in decoded MP4');
      assert.ok(mass[slot.endFrame]<normalPeak*.02,'no pixels after exclusive end');
      profiles.push({...slot,peakRatio:peak/normalPeak,values});
    }
    results.renders.push({preset,path,jobId,width,height,frameCount,profiles});
    console.log(`PASS ${preset}: real worker ${frameCount} frames; five short/normal attached-cue profiles`);
    await writeFile(join(output,'fades.json'),JSON.stringify(results,null,2));
  }
  console.log(`PASS 10 browser short-cue cases, 2 song-boundary cases, 2 legacy cases, 10 decoded MP4 profiles. Evidence: ${output}`);
}finally{
  await browser?.close();
  if(http.listening)await Promise.all([vite.close(),new Promise(resolve=>http.close(resolve))]);
  worker?.close();worker?.closeAllConnections();
}
