// P1.3: deferred font loads on the REAL Scene, updated without remounting.
// Run from remotion/: node studio/test/p1-font-lifecycle-live.mjs [evidence-dir] [label]
import assert from 'node:assert/strict';
import {createServer as createHttpServer} from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {PRESETS} from '../effects.mjs';

const output=process.argv[2] ?? '/home/kross/.hermes/cache/scratch/fonts/p1-evidence';
const label=process.argv[3] ?? 'font-lifecycle';
const project=(preset,overrides=[])=>({width:720,height:1280,durationInFrames:120,effect:PRESETS[preset],
  cues:(overrides.length?overrides:[null]).map((override,i)=>({text:`line${i}`,start:i,
    words:[{text:`line${i}`,start:i}],...(override?{effect:PRESETS[override]}:{})}))});
const tests=[];
const test=(name,run)=>tests.push({name,run});
let browser,vite,http;
const results=[];

async function scenario(run){
  const page=await browser.newPage();
  const errors=[];
  const snapshots=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  try{
    await page.addInitScript(()=>{
      // Only the FontFaceSet scheduling seam is controlled. Remotion's hook,
      // handle array and continueRender implementation are all the real ones.
      const loads=[];
      document.fonts.load=(descriptor)=>new Promise((resolve,reject)=>{
        loads.push({descriptor,state:'pending',resolve,reject});
      });
      window.deferredFonts=loads;
    });
    await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
    await page.waitForFunction(()=>typeof window.showFontProject==='function');
    await page.evaluate(()=>{
      let handles=window.remotion_delayRenderHandles;
      const releases=[];
      Object.defineProperty(window,'remotion_delayRenderHandles',{
        configurable:true,get:()=>handles,set:next=>{
          releases.push({before:[...handles],after:[...next]});
          handles=next;
        },
      });
      window.fontReleases=releases;
    });
    const snapshot=async(tag)=>{
      const state=await page.evaluate(()=>({
        loads:window.deferredFonts.map(({descriptor,state})=>({descriptor,state})),
        handles:[...window.remotion_delayRenderHandles],
        releases:window.fontReleases,
        alerts:[...document.querySelectorAll('[role="alert"]')].map(e=>e.textContent),
        ...window.fontLifecycle,
      }));
      snapshots.push({tag,...state});
      return state;
    };
    const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const show=async(p)=>{
      await page.evaluate(p=>window.showFontProject(p),p);
      await flush();
    };
    const settle=async(index,mode='resolve')=>{
      await page.evaluate(([index,mode])=>{
        const load=window.deferredFonts[index];
        if(!load || load.state!=='pending')throw new Error(`No pending font load ${index}`);
        load.state=mode;
        if(mode==='reject')load.reject(new Error('deferred font failure'));
        else load.resolve([]);
      },[index,mode]);
      await flush();
    };
    const dispose=async()=>{
      await page.evaluate(()=>window.disposeFontScene());
      await flush();
    };
    const checkMounted=async()=>{
      const state=await snapshot('same Scene instance');
      assert.equal(state.mounts,1,'Player/Scene must update in place, not remount');
      assert.equal(state.unmounts,0,'Scene must not dispose during project changes');
    };
    await run({page,show,settle,dispose,snapshot,checkMounted});
    assert.deepEqual(errors,[],'no uncaught browser errors');
    return {snapshots,errors};
  }catch(error){
    error.evidence={snapshots,errors};
    throw error;
  }finally{await page.close();}
}

for(const mode of ['resolve','reject']){
  test(`disposed HK97 ${mode} cannot release pending Indie or publish stale failure`,()=>scenario(async h=>{
    await h.show(project('hk97'));
    const old=await h.snapshot('HK97 pending');
    assert.equal(old.loads.length,1);
    assert.match(old.loads[0].descriptor,/HK97 Serif/);
    assert.equal(old.handles.length,1,'initial required font blocks rendering');
    await h.show(project('indie-rnb'));
    const current=await h.snapshot('Indie pending');
    assert.equal(current.loads.length,2);
    assert.match(current.loads[1].descriptor,/Cormorant Garamond/);
    assert.equal(current.handles.length,1,'only current generation handle remains');
    assert.notEqual(current.handles[0],old.handles[0]);
    assert.equal(current.releases.length,1,'cleanup releases old generation once');
    await h.checkMounted();
    await h.settle(0,mode);
    const after=await h.snapshot('old load settled; Indie still pending');
    assert.deepEqual(after.handles,current.handles,'old completion must NOT release new handle');
    assert.deepEqual(after.alerts,[],'disposed failure must not appear in new preset');
    assert.equal(after.releases.length,1,'disposed completion must not release again');
    await h.settle(1);
    const done=await h.snapshot('current font ready');
    assert.deepEqual(done.handles,[]);
    assert.equal(done.releases.length,2,'each generation released exactly once');
    assert.deepEqual(done.alerts,[]);
    await h.dispose();
    assert.equal((await h.snapshot('unmount after success')).releases.length,2,'successful cleanup is idempotent');
  }));
}

test('disposed multi-font generation stops before starting its next font',()=>scenario(async h=>{
  await h.show(project('hk97',[null,'indie-rnb']));
  await h.show(project('indie-rnb'));
  const current=await h.snapshot('new generation pending');
  await h.settle(0);
  const oldSettled=await h.snapshot('disposed first font settled');
  assert.equal(oldSettled.loads.length,2,'disposed generation must not start another fonts.load');
  assert.deepEqual(oldSettled.handles,current.handles);
  await h.settle(1);
  assert.deepEqual((await h.snapshot('current complete')).handles,[]);
  await h.checkMounted();
}));

for(const mode of ['resolve','reject']){
  test(`unmount releases pending font once and ignores late ${mode}`,()=>scenario(async h=>{
    await h.show(project('hk97'));
    await h.dispose();
    const disposed=await h.snapshot('unmounted while pending');
    assert.deepEqual(disposed.handles,[]);
    assert.equal(disposed.releases.length,1);
    assert.equal(disposed.unmounts,1);
    await h.settle(0,mode);
    const settled=await h.snapshot('late completion after unmount');
    assert.deepEqual(settled.handles,[]);
    assert.equal(settled.releases.length,1,'late completion must not call continueRender again');
    assert.deepEqual(settled.alerts,[]);
  }));
}

for(const [preset,name] of [['hk97','HK97 Serif'],['indie-rnb','Cormorant Garamond']]){
  test(`current ${name} failure stays named and releases once`,()=>scenario(async h=>{
    await h.show(project(preset));
    assert.equal((await h.snapshot('required font pending')).handles.length,1);
    await h.settle(0,'reject');
    const failed=await h.snapshot('current generation failed');
    assert.deepEqual(failed.alerts,[`Could not load bundled font "${name}": deferred font failure`]);
    assert.deepEqual(failed.handles,[]);
    assert.equal(failed.releases.length,1);
    await h.dispose();
    assert.equal((await h.snapshot('unmount after failure')).releases.length,1);
  }));
}

for(const target of ['indie-rnb','classic']){
  test(`new ${target} generation clears previous HK97 failure and recovers`,()=>scenario(async h=>{
    await h.show(project('hk97'));
    await h.settle(0,'reject');
    assert.equal((await h.snapshot('failed HK97')).alerts.length,1);
    await h.show(project(target));
    const recovery=await h.snapshot('new generation starts without stale error');
    assert.deepEqual(recovery.alerts,[],'clear failure immediately, even with no bundled fonts');
    await h.checkMounted();
    if(target==='indie-rnb'){
      assert.equal(recovery.handles.length,1,'recovery remains blocked until its font settles');
      await h.settle(1);
    }else{
      assert.equal(recovery.loads.length,1,'classic must not await unused bundled fonts');
    }
    const done=await h.snapshot('recovery complete');
    assert.deepEqual(done.handles,[]);
    assert.deepEqual(done.alerts,[]);
  }));
}

test('all current effective cue fonts must load before releasing the handle',()=>scenario(async h=>{
  await h.show(project('hk97',[null,'indie-rnb']));
  const first=await h.snapshot('first of two required fonts pending');
  assert.equal(first.handles.length,1);
  await h.settle(0);
  const second=await h.snapshot('second required font still pending');
  assert.equal(second.loads.length,2);
  assert.match(second.loads[1].descriptor,/Cormorant Garamond/);
  assert.deepEqual(second.handles,first.handles,'no early release between required fonts');
  assert.equal(second.releases.length,0);
  await h.settle(1);
  assert.deepEqual((await h.snapshot('all required fonts ready')).handles,[]);
}));

test('fully overridden project awaits only effective cue fonts',()=>scenario(async h=>{
  await h.show(project('hk97',['indie-rnb']));
  const state=await h.snapshot('only override font is required');
  assert.equal(state.loads.length,1);
  assert.match(state.loads[0].descriptor,/Cormorant Garamond/);
  await h.settle(0);
  const done=await h.snapshot('effective font complete');
  assert.equal(done.loads.length,1,'unused project HK97 font must not be loaded');
  assert.deepEqual(done.handles,[]);
}));

test('preview awaits a font used beyond the configured export range',()=>scenario(async h=>{
  await h.show({...project('classic',[null,'hk97']),renderRange:{startFrame:0,endFrame:15}});
  const state=await h.snapshot('off-range cue must still be ready for preview seeks');
  assert.equal(state.loads.length,1);
  assert.match(state.loads[0].descriptor,/HK97 Serif/);
  assert.equal(state.handles.length,1);
  await h.settle(0);
  assert.deepEqual((await h.snapshot('preview font ready')).handles,[]);
}));

try{
  await mkdir(output,{recursive:true});
  const executablePath=(await ensureBrowser()).path;
  vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,
    esbuild:{jsx:'automatic'},cacheDir:fileURLToPath(new URL('../../node_modules/.vite-p1-font-lifecycle',import.meta.url)),
    optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
    server:{middlewareMode:true,hmr:false},plugins:[{name:'font-lifecycle-fixture',configureServer(server){
      server.middlewares.use('/fixture',(_req,res)=>{
        res.setHeader('Content-Type','text/html');
        res.end('<!doctype html><div id="root"></div><script type="module" src="/test/p1-font-lifecycle-fixture.tsx"></script>');
      });
    }}]});
  http=createHttpServer(vite.middlewares);
  await new Promise((resolve,reject)=>http.once('error',reject).listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({executablePath,args:['--no-sandbox']});
  for(const {name,run} of tests){
    try{
      const evidence=await run();
      results.push({name,pass:true,...evidence});
      console.log(`PASS ${name}`);
    }catch(error){
      results.push({name,pass:false,error:error.message,...error.evidence});
      console.error(`FAIL ${name}\n${error.stack}`);
    }
  }
  const pass=results.filter(r=>r.pass).length,fail=results.length-pass;
  await writeFile(join(output,`${label}.json`),JSON.stringify({pass,fail,total:results.length,results},null,2)+'\n');
  console.log(`${fail?'FAIL':'PASS'} ${pass}/${results.length} font lifecycle cases (${fail} failed). Evidence: ${join(output,`${label}.json`)}`);
  if(fail)process.exitCode=1;
}finally{
  try{await browser?.close();}finally{
    await vite?.close();
    if(http?.listening){http.closeAllConnections();await new Promise(resolve=>http.close(resolve));}
  }
}
