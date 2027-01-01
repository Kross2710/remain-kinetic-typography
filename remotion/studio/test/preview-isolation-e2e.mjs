// Run from remotion/: node studio/test/preview-isolation-e2e.mjs
//
// Styling-isolation evidence for the V2 design system (Phase 3, Task 6). The
// fixture page loads the app's FULL chrome stylesheet (theme.css -> studio.css)
// and renders the Remotion Player as a descendant, exactly like the workspace.
//
//   STUDIO_ISOLATION_DIR   directory for the shots captured in this run
//   STUDIO_ISOLATION_REF   reference directory; when present the run compares
//                          instead of only capturing
//   STUDIO_APP_URL         optional running studio server; when present the
//                          real workspace stage is captured too (clipped inside
//                          its border so only composition pixels are compared)
//
// Native presets must match the reference byte-for-byte. Web Match allows a
// small per-channel tolerance because its iframe dithering can shift by a LSB.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer as createHttpServer} from 'node:http';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {PRESETS} from '../effects.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const shotDir=resolve(process.env.STUDIO_ISOLATION_DIR??join(here,'../.studio-isolation/shots'));
const refDir=process.env.STUDIO_ISOLATION_REF?resolve(process.env.STUDIO_ISOLATION_REF):null;
const appUrl=process.env.STUDIO_APP_URL??null;

const cue=(text,start,words)=>({text,start,words});
const cues=[
  {text:'Một nhịp thở đầu tiên',start:0,words:[{text:'Một',start:0},{text:'nhịp',start:.18},{text:'thở',start:.36},{text:'đầu',start:.55},{text:'tiên',start:.72}]},
  {text:'giữa màn đêm vắng',start:1.1,words:[{text:'giữa',start:1.1},{text:'màn',start:1.28},{text:'đêm',start:1.46},{text:'vắng',start:1.64}]},
  {text:'ánh sáng còn ở lại',start:2.3,words:[{text:'ánh',start:2.3},{text:'sáng',start:2.48},{text:'còn',start:2.66},{text:'ở',start:2.84},{text:'lại',start:3.02}]},
];
const base={durationInFrames:180,cues};
const landscape={...base,width:1280,height:720};
const portrait={...base,width:1080,height:1920};
const cases=[
  {name:'classic-landscape',project:{...landscape,effect:PRESETS.classic},frame:45},
  {name:'aurora-landscape',project:{...landscape,effect:PRESETS.aurora},frame:57},
  {name:'whisper-portrait',project:{...portrait,effect:PRESETS.whisper},frame:57},
  {name:'indie-rnb-landscape',project:{...landscape,effect:PRESETS['indie-rnb']},frame:50},
  {name:'hk97-portrait',project:{...portrait,effect:PRESETS.hk97},frame:50},
  {name:'web-match-landscape',project:{...landscape,effect:PRESETS['web-match']},frame:57,tolerance:4},
];

const rawPixels=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:32*1024*1024});
const maxDelta=(a,b)=>{let max=0;for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);if(d>max)max=d;}return max;};

const vite=await createServer({root:join(here,'..'),configFile:false,esbuild:{jsx:'automatic'},
  cacheDir:join(here,'../../node_modules/.vite-preview-isolation-test'),
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
  server:{middlewareMode:true,hmr:false},
  plugins:[react(),tailwindcss(),{name:'isolation-fixture',configureServer(server){
    server.middlewares.use('/fixture',(_req,res)=>{
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="theme-color" content="#09090B"></head><body><div id="root"></div><script type="module" src="/test/preview-isolation-fixture.tsx"></script></body></html>');
    });
  }}],
});
const http=createHttpServer(vite.middlewares);
let browser;
try {
  await new Promise((resolve,reject)=>http.once('error',reject).listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH??(await ensureBrowser()).path,args:['--no-sandbox']});
  mkdirSync(shotDir,{recursive:true});
  const page=await browser.newPage({viewport:{width:800,height:720}});
  page.on('pageerror',error=>console.error(error));
  page.setDefaultTimeout(8000);
  await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
  await page.waitForFunction(()=>typeof window.show==='function');
  const showCase=async test=>{
    const [boxWidth,boxHeight]=test.name.includes('portrait')?[360,640]:[640,360];
    await page.evaluate(args=>window.show(...args),[test.project,test.frame,boxWidth,boxHeight]);
    if(test.name.startsWith('web-match')){
      await page.frameLocator('iframe[data-web-match]').locator(`html[data-web-match-frame="${test.frame}"]`).waitFor();
    } else {
      await page.waitForFunction(()=>!!document.querySelector('[data-lyric-preset]'));
    }
    // The marker proves the composition mounted; fonts.ready proves the bundled
    // cinematic faces finished loading (font-display:block keeps text invisible
    // until then, so capturing earlier would be nondeterministic).
    await page.evaluate(()=>document.fonts.ready);
    const settle=test.tolerance?350:150;
    await page.evaluate(ms=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(resolve,ms)))),settle);
    await page.locator('#isolation-canvas').screenshot({path:join(shotDir,`${test.name}.png`)});
  };
  for(const test of cases) await showCase(test);

  if(appUrl){
    await page.setViewportSize({width:1366,height:768});
    await page.goto(appUrl);
    await page.getByRole('heading',{name:'Remain Studio'}).waitFor();
    // Seek to frame 30 so the first demo lyric is fully entered. The native
    // setter + input event is what React's onChange observes for the ruler slider.
    await page.evaluate(()=>{
      const el=document.getElementById('timeline');
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      setter.call(el,'30');
      el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForFunction(()=>document.querySelector('.transport output')?.textContent?.startsWith('1.00s'));
    await page.evaluate(()=>document.fonts.ready);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(resolve,15)))));
    const box=await page.locator('.stage > div').first().boundingBox();
    assert.ok(box&&box.width>8&&box.height>8,'the workspace stage must be visible');
    await page.screenshot({path:join(shotDir,'app-stage.png'),clip:{x:box.x+2,y:box.y+2,width:box.width-4,height:box.height-4}});
  }

  const captured=readdirSync(shotDir).filter(name=>name.endsWith('.png')).sort();
  const expected=cases.map(test=>`${test.name}.png`).concat(appUrl?['app-stage.png']:[]).sort();
  assert.deepEqual(captured,expected,'exactly the expected shots were captured');

  if(refDir){
    assert.ok(existsSync(refDir),`reference directory missing: ${refDir}`);
    for(const test of cases){
      const shot=rawPixels(join(shotDir,`${test.name}.png`));
      const reference=rawPixels(join(refDir,`${test.name}.png`));
      assert.equal(shot.length,reference.length,`${test.name}: pixel dimensions changed`);
      const delta=maxDelta(shot,reference);
      if(test.tolerance){
        assert.ok(delta<=test.tolerance,`${test.name}: max channel delta ${delta} exceeds tolerance ${test.tolerance}`);
      } else {
        assert.equal(delta,0,`${test.name}: composition pixels changed (max channel delta ${delta})`);
      }
    }
    if(appUrl){
      const delta=maxDelta(rawPixels(join(shotDir,'app-stage.png')),rawPixels(join(refDir,'app-stage.png')));
      assert.equal(delta,0,`app stage: composition pixels changed (max channel delta ${delta})`);
    }
    console.log(`Isolation verified: ${cases.length} fixtures${appUrl?' + app stage':''} match ${refDir} (web-match tolerance <=4).`);
  } else {
    console.log(`Captured ${cases.length}${appUrl?' + app stage':''} shots to ${shotDir}`);
  }
} finally {
  try {await browser?.close();} finally {await Promise.all([vite.close(),new Promise(resolve=>http.close(resolve))]);}
}