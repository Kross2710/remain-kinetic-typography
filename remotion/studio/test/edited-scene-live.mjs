// Run from remotion/: node studio/test/edited-scene-live.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer as createHttpServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {PRESETS} from '../effects.mjs';
import {editLyricBlock,lyricBlocks} from '../lyric-blocks.mjs';

const line=(text,starts)=>({text,start:starts[0],words:text.split(' ').map((text,i)=>({text,start:starts[i]}))});
const fixture={width:1280,height:720,durationInFrames:165,effect:{...PRESETS.classic,motion:{flow:true,wipe:true}},cues:[
  line('One two',[0,.6]),line('Three four',[1,1.7]),line('Five six',[3,3.6]),
]};
const backgroundEffects=[
  {id:'shade',kind:'lyric-shade',startFrame:18,endFrame:24},
  {id:'atmosphere',kind:'whisper-atmosphere',startFrame:24,endFrame:29},
];
const edit=(cues,index,action,delta)=>editLyricBlock(cues,[],fixture.durationInFrames,lyricBlocks(cues,[],fixture.durationInFrames).find(block=>block.index===index),action,delta);
const trimmed=edit(fixture.cues,0,'end',-12);

async function checkExport(){
  const {startStudioServer}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'remain-edited-scene-'));
  const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-nostdin',...args],{maxBuffer:4*1024*1024});
  let server;
  try{
    const source=join(dir,'source.mp4');
    const output=join(dir,'output.mp4');
    ff('-f','lavfi','-i','color=c=0x46505f:s=160x90:r=30:d=5.5','-pix_fmt','yuv420p','-c:v','libx264',source);
    server=await startStudioServer({port:0,bindHost:'127.0.0.1'});
    const base=`http://127.0.0.1:${server.address().port}`;
    const data=new FormData();
    const startFrame=16,endFrame=46;
    data.set('project',JSON.stringify({...fixture,cues:trimmed,backgroundEffects,renderRange:{startFrame,endFrame}}));
    data.set('video',new Blob([await readFile(source)]),'solid.mp4');
    const response=await fetch(`${base}/api/render`,{method:'POST',body:data});
    const submitted=await response.json();
    assert.equal(response.status,202,JSON.stringify(submitted));
    const url=`${base}/api/render/jobs/${submitted.jobId}`;
    let job;
    const deadline=Date.now()+120_000;
    do{
      job=await (await fetch(url)).json();
      if(job.status!=='running')break;
      await delay(200);
    }while(Date.now()<deadline);
    assert.equal(job.status,'done',JSON.stringify(job));
    const download=await fetch(`${url}/file`);
    assert.equal(download.status,200);
    await writeFile(output,Buffer.from(await download.arrayBuffer()));
    const video=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',output])).streams[0];
    assert.deepEqual([video.codec_name,video.width,video.height,Number(video.nb_frames)],['h264',1920,1080,endFrame-startFrame]);

    const width=160,height=90,stride=width*height;
    const pixels=ff('-i',output,'-vf',`scale=${width}:${height},format=gray`,'-an','-f','rawvideo','-');
    const at=frame=>pixels.subarray((frame-startFrame)*stride,(frame-startFrame+1)*stride);
    const luma=(frame,x,y)=>at(frame)[y*width+x];
    const ink=frame=>at(frame).reduce((total,pixel)=>total+(pixel>135),0);
    assert.ok(ink(17)>10 && ink(18)===0 && ink(29)===0 && ink(32)>10,'ink ends at the trim, is absent through the gap and returns on the next row');
    assert.ok(luma(17,10,45)-luma(18,10,45)>18,'explicit shade starts at its original frame despite a nonzero export start');
    assert.ok(Math.abs(luma(18,10,45)-luma(23,10,45))<4,'shade lasts through its last visible frame');
    assert.ok(luma(24,80,45)-luma(23,80,45)>18,'shade ends exactly on the next interval boundary');
    assert.ok(luma(28,4,4)+20<luma(29,4,4) && luma(24,4,4)+20<luma(29,4,4),'Whisper vignette uses the explicit interval independently from the cut lyric');
    console.log(`Studio API MP4: ${endFrame-startFrame} H.264 frames; decoded pixels match lyric and background-effect boundaries.`);
  }finally{
    server?.close();
    server?.closeAllConnections();
    await rm(dir,{recursive:true,force:true});
  }
}

const root=fileURLToPath(new URL('../',import.meta.url));
const vite=await createServer({root,configFile:false,esbuild:{jsx:'automatic'},
  cacheDir:fileURLToPath(new URL('../../node_modules/.vite-edited-scene-test',import.meta.url)),
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
  server:{middlewareMode:true,hmr:false},plugins:[{name:'fixture',configureServer(server){
    server.middlewares.use('/fixture',(_req,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><style>body{margin:0}</style><div id="root"></div><script type="module" src="/test/lyric-plane-fixture.tsx"></script>');
    });
  }}],
});
const http=createHttpServer(vite.middlewares);
let browser;
try {
  await new Promise((resolve,reject)=>http.once('error',reject).listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH ?? (await ensureBrowser()).path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
  await page.waitForFunction(()=>typeof window.showLyrics==='function');
  const show=(project,frame)=>page.evaluate(([project,frame])=>window.showLyrics(project,frame),[project,frame]);
  const seek=frame=>page.evaluate(frame=>window.seekLyrics(frame),frame);
  const flow=page.locator('[data-shared-flow]');
  const active=page.locator('[data-word-active="true"]');
  const offset=()=>flow.locator('[data-flow-offset]').getAttribute('data-flow-offset').then(Number);
  const oldWipe=()=>flow.locator('[data-flow-past]').first().locator('[data-motion-wipe]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-motion-wipe')));
  const activeWipe=()=>flow.locator('[data-lyric-preset] [data-motion-wipe]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-motion-wipe')));
  if(process.argv[2]!=='background'){
    await show(fixture,16);
    assert.equal(await flow.count(),1,'unedited lyrics use the shared scroll');
    assert.equal(await active.innerText(),'One');
    await seek(17);
    const expectedWipe=await activeWipe(); // Last frame before the trim; second word has not started.

    await show({...fixture,cues:trimmed},17);
    assert.equal(await flow.count(),1,'the first real trim must not turn off the lyric scroll');
    assert.deepEqual(await activeWipe(),expectedWipe);
    await seek(18);
    assert.equal(await flow.count(),0,'even history is absent at the exclusive trim edge');
    assert.equal(await active.count(),0);
    await seek(30);
    const initialOffset=await offset();
    assert.equal(await active.innerText(),'Three');
    assert.deepEqual(await oldWipe(),expectedWipe,'history uses the outgoing cue’s final visible frame, not the next cue’s start');
    await seek(45);
    assert.ok(await offset()<initialOffset-10,'the column must actually scroll as the new row enters');

    // Make room on the timeline to move the first source cue after both the other cues.
    const shortenedLast=edit(trimmed,2,'end',-45);
    const moved=edit(shortenedLast,0,'move',120);
    const reordered=edit(edit(moved,0,'start',8),0,'end',2);
    await show({...fixture,cues:reordered},127);
    assert.equal(await flow.count(),0);
    await seek(128);
    assert.equal(await active.innerText(),'One','moved and cropped start is evaluated on the source clock');
    const pastText=()=>flow.locator('[data-flow-past]').allTextContents();
    assert.deepEqual(await pastText(),['Threefour','Fivesix'],'history follows timeline order rather than source cue order');
    const reorderedOffset=await offset();
    await seek(139);
    assert.equal(await active.innerText(),'two','source karaoke advances on a reordered row');
    assert.ok(await offset()<reorderedOffset-10);
    await seek(140);
    assert.equal(await flow.count(),0);
    await seek(128);
    assert.equal(await offset(),reorderedOffset,'backward seeking reconstructs the same scroll pose');
    console.log('Player: real trimmed lyric still scrolls; gaps, source karaoke, cropped history and reordered rows verified.');
  }
  if(process.argv[2]!=='flow'){
    const whisper={...fixture,cues:[],effect:PRESETS.whisper};
    const atmosphere=page.locator('[data-whisper-atmosphere]');
    const shade=page.locator('[style*="linear-gradient(transparent, rgba(16, 10, 16, 0.4), transparent)"]');
    await show(whisper,24);
    assert.equal(await atmosphere.count(),1,'a legacy Whisper project still has its implicit atmosphere');
    const legacy=await atmosphere.locator(':scope > div').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('style')));
    await show({...whisper,backgroundEffects:[]},24);
    assert.equal(await atmosphere.count(),0,'an explicit empty track disables the implicit Whisper atmosphere');

    await show({...fixture,cues:[],backgroundEffects},17);
    assert.equal(await shade.count(),0);
    await seek(18);
    assert.equal(await shade.count(),1,'explicit shade can start without video, lyrics, or a Whisper preset');
    await seek(23);
    assert.equal(await shade.count(),1);
    assert.equal(await atmosphere.count(),0);
    await seek(24);
    assert.equal(await shade.count(),0,'shade ends at its exclusive edge');
    assert.equal(await atmosphere.count(),1,'explicit atmosphere is not tied to the text preset');
    assert.deepEqual(await atmosphere.locator(':scope > div').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('style'))),legacy,
      'explicit atmosphere uses the unshifted composition clock');
    await seek(28);
    assert.equal(await atmosphere.count(),1);
    await seek(29);
    assert.equal(await atmosphere.count(),0,'atmosphere ends at its exclusive edge');

    const web={...fixture,effect:PRESETS['web-match'],cues:trimmed};
    const pageInFrame=page.frameLocator('iframe[data-web-match]');
    const waitWeb=async frame=>{
      try{await pageInFrame.locator(`html[data-web-match-frame="${frame}"]`).waitFor({timeout:8000});}
      catch(error){throw Error(`Web Match did not reach ${frame}: ${await page.locator('[role="alert"]').allTextContents()} ${errors}`,{cause:error});}
    };
    const scrim=pageInFrame.locator('.scrim');
    const webShade=pageInFrame.locator('[style*="linear-gradient(transparent, rgba(16, 10, 16, 0.4), transparent)"]');
    await show(web,17);
    await seek(17);
    await waitWeb(17);
    assert.notEqual(await scrim.evaluate(el=>getComputedStyle(el).display),'none','legacy Web Match keeps its native background');
    await show({...web,backgroundEffects:[]},17);
    await waitWeb(17);
    assert.equal(await scrim.evaluate(el=>getComputedStyle(el).display),'none','explicit mode disables the Web Match background scrim');
    await show({...web,backgroundEffects},18);
    await waitWeb(18);
    assert.equal(await webShade.count(),1,'explicit effects appear inside Web Match, under the lyrics');
    assert.deepEqual(await pageInFrame.locator('.line.is-active .word').allTextContents(),['One','two'],'Web Match still uses its original lyric clock');
    await seek(24);
    await waitWeb(24);
    assert.equal(await webShade.count(),0);
    assert.equal(await pageInFrame.locator('[data-whisper-atmosphere]').count(),1);
    console.log('Player: background effects have independent, frame-exact intervals and an explicit empty track suppresses legacy effects.');
  }
  assert.deepEqual(errors,[]);
  if(!process.argv[2] && !process.env.STUDIO_PREVIEW_ONLY)await checkExport();
} finally {
  try {await browser?.close();} finally {await Promise.all([vite.close(),new Promise(resolve=>http.close(resolve))]);}
}
