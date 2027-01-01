// Run from remotion/: node studio/test/preview-lyric-e2e.mjs
import assert from 'node:assert/strict';
import {createServer as createHttpServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {PRESETS} from '../effects.mjs';

const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,esbuild:{jsx:'automatic'},
  cacheDir:fileURLToPath(new URL('../../node_modules/.vite-preview-lyric-test',import.meta.url)),
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
  server:{middlewareMode:true,hmr:false},plugins:[{name:'fixture',configureServer(server){
    server.middlewares.use('/fixture',(_req,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><style>body{margin:0}</style><div id="root"></div><script type="module" src="/test/preview-lyric-fixture.tsx"></script>');
    });
  }}],
});
const http=createHttpServer(vite.middlewares);
let browser;
try {
  await new Promise((resolve,reject)=>http.once('error',reject).listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH ?? (await ensureBrowser()).path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:800,height:500}});
  page.on('pageerror',error=>console.error(error));
  page.setDefaultTimeout(5000);
  await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
  await page.waitForFunction(()=>typeof window.show==='function' && Array.isArray(window.log));
  const show=async (project,frame,editor,overlay)=>{
    await page.evaluate(args=>window.show(...args),[project,frame,editor,overlay]);
    await page.waitForFunction(()=>{
      const target=document.querySelector('[data-lyric-preset],iframe[data-web-match]');
      if(!target)return true;
      const box=target.getBoundingClientRect();
      return box.width>0 && box.width<=640.5 && box.height<=360.5;
    });
  };
  const logs=()=>page.evaluate(()=>window.log);
  const base={width:1280,height:720,durationInFrames:120};
  const lyric=(text,start,extra={})=>({text,start,words:[{text,start}],...extra});
  const hidden=lyric('Attached',0,{attachment:{end:1,segments:[{clipId:'other',offsetFrames:0}]}});
  const visible=lyric('Visible',1);
  const line=page.locator('[aria-label="Visible"]');
  const word=line.locator('[data-word-active]');
  for(const preset of ['classic','aurora','whisper']) {
    const project={...base,effect:PRESETS[preset],cues:[hidden,visible]};
    await show(project,57,false,false);
    const plainBounds=await line.boundingBox();
    assert.equal(await page.locator('[data-preview-lyric]').count(),0,'no preview targets without callbacks');
    await show(project,57,true,false);
    assert.deepEqual(await line.boundingBox(),plainBounds,`${preset} preview does not change the native text layout`);
    assert.equal(await page.locator('[data-preview-lyric="1"] [data-word-active]').count(),1);
    await page.mouse.click(15,15);
    await page.mouse.click(75,180);
    assert.deepEqual(await logs(),[],'neither the frame nor blank line edges pick a lyric');
    await word.click();
    assert.deepEqual(await logs(),[['pointer',1]],`${preset} visible text picks the original cue index`);
    const keyboard=page.getByRole('button',{name:'Chọn lời: Visible'});
    await keyboard.press('Enter');
    assert.deepEqual(await logs(),[['pointer',1],['key',1]]);
  }
  await show({...base,cues:[visible]},57,true,true);
  const moveHandle=page.getByRole('button',{name:'Di chuyển khung'});
  assert.equal(await moveHandle.evaluate(el=>getComputedStyle(el).opacity),'0','the center handle must not cover the lyric');
  await word.click();
  assert.deepEqual(await logs(),[['pointer',0]],'direct grip works under the overlay');
  await moveHandle.press('Shift+ArrowRight');
  assert.equal((await logs())[1][0],'nudge','center handle retains keyboard nudges');
  assert.equal(await moveHandle.evaluate(el=>getComputedStyle(el).opacity),'1','focused handle is visible');
  const timedSong=[
    {text:'First word',start:.5,words:[{text:'First',start:.5},{text:'word',start:1}],timing:{startFrame:40,endFrame:60,offsetFrames:25}},
    lyric('Second',1.2,{timing:{startFrame:65,endFrame:90,offsetFrames:29}}),
  ];
  for(const effect of [PRESETS.aurora,PRESETS.whisper,{...PRESETS.classic,motion:{flow:true}}]) {
    await show({...base,effect,cues:timedSong},48,true,false);
    const pickedWord=page.locator('[data-preview-lyric="0"] [data-word-active="true"]');
    assert.equal(await pickedWord.count(),1,'active block is found on the projected clock');
    assert.equal(await pickedWord.innerText(),'First','word reveal stays on the source clock after moving a block');
    await page.evaluate(()=>window.seek(60));
    assert.equal(await page.locator('[data-lyric-preset],[data-outgoing-lyric],[data-flow-past],[data-whisper-past]').count(),0,'exclusive end leaves an empty interval');
    await page.evaluate(()=>window.seek(74));
    assert.equal(await page.locator('[data-preview-lyric="1"]').count(),1);
    if(effect.motion?.flow) {
      assert.equal(await page.locator('[data-whisper-past]').count(),0);
      assert.equal(await page.locator('[data-flow-past]').count(),1,'timed flow keeps completed prior blocks as column history');
      assert.deepEqual(await page.locator('[data-flow-past] [data-word-active]').allTextContents(),['First','word'],'timed flow keeps completed prior block words');
    } else {
      assert.equal(await page.locator('[data-outgoing-lyric],[data-flow-past],[data-whisper-past]').count(),0,'explicit blocks do not resurrect expired lyric trails');
    }
  }
  const attached={...timedSong[0],attachment:{end:1.2,segments:[{clipId:'clip',offsetFrames:30}]},
    perspective:{corners:[{x:.06,y:.03},{x:.94,y:.03},{x:.94,y:.29},{x:.06,y:.29}],aspect:'wide'}};
  await show({...base,cues:[lyric('Song',0),attached],
    videoTrack:[{id:'clip',mediaId:'media',name:'Clip',sourceFrames:150,inFrame:30,outFrame:150,muted:true}]},48,true,false);
  const attachedWord=page.locator('[data-preview-lyric="1"] [data-word-active="true"]');
  assert.equal(await attachedWord.innerText(),'First','attached blocks use their own offset and original index');
  await attachedWord.click();
  assert.deepEqual(await logs(),[['pointer',1]],'warped scene text is picked at its transformed position');
  await page.evaluate(()=>window.seek(60));
  assert.equal(await attachedWord.count(),0,'attached blocks also end exclusively');
  assert.equal(await page.locator('[data-preview-lyric="0"]').count(),1,'song playback is independent of the scene block');
  await show({...base,effect:PRESETS['web-match'],cues:[visible]},57,true,false);
  await page.frameLocator('iframe[data-web-match]').locator('html[data-web-match-frame="57"]').waitFor();
  assert.equal(await page.locator('[data-preview-lyric]').count(),0,'Web Match never mounts native preview targets');
  assert.deepEqual(await logs(),[]);
  console.log('Preview lyric picking, keyboard nudges, explicit song/scene clocks, and Web Match opt-out passed.');
} finally {
  try {await browser?.close();} finally {await Promise.all([vite.close(),new Promise(resolve=>http.close(resolve))]);}
}
