// Run from remotion. Only synthetic, isolated profiles; no CAS result is intercepted.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {startStudioServer} from '../server.mjs';
import {launchBrowser,openSeedPage,seedV2,readSessions,waitBootstrap} from './v2-session-fixture.mjs';

const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await launchBrowser();
const hash=b=>createHash('sha256').update(b).digest('hex');
const [A,B]=[440,880].map(f=>execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',`sine=frequency=${f}:duration=2`,'-f','wav','pipe:1']));
console.log({A:hash(A),B:hash(B)});
const ready=async p=>{await p.goto(origin);await waitBootstrap(p,'ready');};
const frames=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const aspect=p=>p.locator('.topbar select').first();
const change=async(p,value)=>{await aspect(p).selectOption(value);await frames(p);};
const flush=p=>p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
const reset=async p=>{await p.getByRole('button',{name:'Project video mới'}).click();await frames(p);};
const attach=async(p,buffer)=>{
  const n=await p.evaluate(()=>window.trace.probes);
  await p.setInputFiles('#audio-file',{name:'same.wav',mimeType:'audio/wav',buffer});
  await p.waitForFunction(old=>window.trace.probes>old,n);
  await frames(p);
};
const snapshot=async p=>{
  const {v2,v1}=await readSessions(p);
  assert.ok(v1.absent);
  const doc=JSON.parse(v2.current.json);
  console.log({id:v2.current.writeId,json:hash(v2.current.json),width:doc.width,cues:doc.cues.length,audio:v2.blobHashes.audio});
  return {doc,...v2};
};
const hold=async p=>{
  await p.evaluate(()=>window.trace.arm=true);
  await attach(p,A);
  await p.waitForFunction(()=>window.trace.held);
};
const release=async p=>{
  const starts=await p.evaluate(()=>{window.trace.held=false;return window.trace.starts;});
  await p.waitForFunction(()=>window.trace.active===0);
  await p.waitForTimeout(750); // include one ordinary debounce after settlement
  return starts;
};
function observe(){
  const t=window.trace={starts:0,active:0,probes:0,commits:[],aborts:0};
  const load=HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.load=function(){
    if(this.tagName==='AUDIO'&&!this.isConnected&&!this.hasAttribute('src'))t.probes++;
    return load.call(this);
  };
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(...args){
    const tx=transaction.apply(this,args);
    if(this.name==='remain-studio-v2'&&tx.mode==='readwrite'&&document.querySelector('.studio')?.dataset.bootstrap==='ready'){
      t.starts++;t.active++;
      tx.addEventListener('complete',()=>t.active--);
      tx.addEventListener('abort',()=>{t.active--;t.aborts++;});
    }
    return tx;
  };
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,key){
    if(this.transaction.db.name!=='remain-studio-v2'||key!=='current')return put.call(this,value,key);
    if(t.fail){t.fail=false;throw Error('injected record failure');}
    const req=put.call(this,value,key);
    this.transaction.addEventListener('complete',()=>t.commits.push({id:value.writeId,json:value.json,view:value.view}));
    if(t.arm){
      t.arm=false;t.held=true;
      // Keep this real transaction alive after put, without blocking React or
      // waiting for a second transaction. Abort rather than hang on a broken test.
      const end=performance.now()+10000;
      const spin=()=>{
        if(performance.now()>end){this.transaction.abort();return;}
        if(t.held)this.get('current').onsuccess=spin;
      };
      spin();
    }
    return req;
  };
}
const cases={
  async idle(p,c){
    await attach(p,A);
    await p.waitForFunction(()=>window.trace.commits.length);
    await p.waitForTimeout(800); // allow the automatic duration fit to settle
    const first=await snapshot(p);
    const q=await c.newPage();await ready(q);
    await p.waitForTimeout(1900);
    const after=await snapshot(p);
    assert.equal(after.current.writeId,first.current.writeId,'idle changed writeId');
    await flush(q);await flush(p);
    assert.equal((await snapshot(p)).current.writeId,first.current.writeId);
    await change(q,'wide');await q.waitForTimeout(850);
    assert.equal((await snapshot(q)).doc.width,1280);
  },
  async view(p){
    await p.keyboard.press('+');await frames(p);await flush(p);
    await p.waitForFunction(()=>window.trace.commits.length===1);
    const before=await snapshot(p);
    const zoom=await p.evaluate(()=>window.trace.commits[0].view.pxPerSec);
    assert.ok(zoom>120);await flush(p);
    assert.equal((await snapshot(p)).current.writeId,before.current.writeId);
  },
  async restoredNoop(p){
    await p.keyboard.press('+');await frames(p);await flush(p);
    await p.waitForFunction(()=>window.trace.commits.length===1);
    const before=await snapshot(p);
    await p.reload();await waitBootstrap(p,'ready');
    await change(p,'wide');await change(p,'tall');await flush(p);
    const after=await snapshot(p);
    assert.equal(after.current.json,before.current.json);
    assert.equal(after.current.writeId,before.current.writeId);
  },
  async quota(p){
    await p.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,key){
        if(this.name==='media'&&key==='audio')throw new DOMException('quota','QuotaExceededError');
        return put.call(this,value,key);
      };
    });
    await attach(p,A);await p.waitForFunction(()=>window.trace.commits.length);
    const state=await snapshot(p);
    assert.equal(state.doc.media.audio,'same.wav');assert.deepEqual(state.blobKeys,[]);
    assert.equal(state.current.attachmentVersions.audio,undefined);
    await change(p,'wide');await flush(p);
    assert.equal((await snapshot(p)).doc.width,1280);
    await p.reload();await waitBootstrap(p,'ready');
    assert.ok(await p.locator('.hint',{hasText:'Thiếu nhạc'}).count());
  },
  async doubleMedia(p){
    await hold(p);await attach(p,B);
    const starts=await release(p), state=await snapshot(p);
    assert.equal(state.blobHashes.audio.hash,hash(B));assert.equal(starts,1);
    await p.reload();await waitBootstrap(p,'ready');
    assert.equal((await snapshot(p)).blobHashes.audio.hash,hash(B));
  },
  async overlap(p){
    await hold(p);await change(p,'wide');await flush(p);
    await p.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
    const starts=await release(p), state=await snapshot(p);
    assert.equal(state.doc.width,1280);assert.equal(state.blobHashes.audio.hash,hash(A));assert.equal(starts,1);
  },
  async reset(p){
    await hold(p);await change(p,'wide');await flush(p);await reset(p);
    const starts=await release(p), state=await snapshot(p);
    assert.equal(state.doc.cues.length,0);assert.deepEqual(state.blobKeys,[]);assert.equal(starts,1);
    await attach(p,B);await p.waitForFunction(()=>window.trace.commits.length>=3);
    await p.reload();await waitBootstrap(p,'ready');
    const fresh=await snapshot(p);assert.equal(fresh.doc.cues.length,0);assert.equal(fresh.blobHashes.audio.hash,hash(B));
    assert.equal(await p.locator('.lyric-track .cue').count(),0);
  },
  async repeatReset(p){
    await reset(p);await p.waitForFunction(()=>window.trace.commits.length===1);
    let original=await snapshot(p);
    // Repeat after the first automatic fit so both reset targets have the same view.
    for(let i=0;i<2;i++){
      await hold(p);await reset(p);await release(p);
      const after=await snapshot(p);
      assert.deepEqual(after.blobKeys,[]);
      assert.equal(after.current.json,original.current.json);
      assert.notEqual(after.current.writeId,original.current.writeId);
      original=after;
    }
  },
  async realConflict(p,c){
    const q=await c.newPage();await ready(q);
    await attach(q,B);await q.waitForFunction(()=>window.trace.commits.length);
    const winner=await snapshot(q);assert.equal(winner.blobHashes.audio.hash,hash(B));
    await change(p,'wide');await attach(p,A);
    await p.waitForFunction(()=>window.trace.starts>0&&!window.trace.active);
    await change(p,'tall');await flush(p);await change(p,'wide');await flush(p);await p.waitForTimeout(650);
    assert.deepEqual(await snapshot(p),winner);
    assert.equal(await aspect(p).inputValue(),'wide');
    const alert=p.getByRole('alert').filter({hasText:'tab khác'});
    assert.ok(await alert.isVisible(),'loser has no visible conflict');
    assert.equal(await p.evaluate(()=>window.trace.starts),1,'blocked writer must not replay');
    const recover=alert.getByRole('button');
    await recover.click(); // dismissed by default
    assert.equal(await aspect(p).inputValue(),'wide');assert.ok(await alert.isVisible());
    p.once('dialog',d=>d.accept());
    await Promise.all([p.waitForEvent('load'),recover.click()]);await waitBootstrap(p,'ready');
    assert.equal(await aspect(p).inputValue(),'tall');assert.deepEqual(await snapshot(p),winner);
    await change(p,'wide');await flush(p);await p.waitForFunction(()=>window.trace.commits.length);
    const saved=await snapshot(p);assert.equal(saved.doc.width,1280);assert.equal(saved.blobHashes.audio.hash,hash(B));
  },
  async exception(p){
    await p.evaluate(()=>window.trace.fail=true);await attach(p,A);
    await p.waitForFunction(()=>window.trace.aborts===1);
    assert.ok(await p.getByRole('alert').filter({hasText:'Không thể tự lưu'}).isVisible());
    await attach(p,B);await p.waitForFunction(()=>window.trace.commits.length);
    assert.equal((await snapshot(p)).blobHashes.audio.hash,hash(B));
  },
  async delayedProbe(p){
    await p.evaluate(()=>{
      const create=document.createElement.bind(document);
      document.createElement=(tag,...args)=>{
        const el=create(tag,...args);
        if(tag==='audio'){
          document.createElement=create;
          el.addEventListener('loadedmetadata',ev=>{ev.stopImmediatePropagation();window.resumeProbe=()=>el.onloadedmetadata(ev);},{once:true});
        }
        return el;
      };
    });
    await p.setInputFiles('#audio-file',{name:'old.wav',mimeType:'audio/wav',buffer:A});
    await p.waitForFunction(()=>!!window.resumeProbe);await reset(p);
    await p.evaluate(()=>window.resumeProbe());await frames(p);await flush(p);
    await p.waitForTimeout(750);assert.deepEqual((await snapshot(p)).blobKeys,[]);
  },
};
let failures=0;
try{
  for(const [name,run] of Object.entries(cases)){
    const context=await browser.newContext();context.setDefaultTimeout(12000);
    await context.addInitScript(observe);
    const errors=[];context.on('page',page=>page.on('pageerror',err=>errors.push(err.message)));
    const page=await context.newPage();
    try{
      console.log('CASE',name);
      if(name!=='idle'){await openSeedPage(page,origin);await seedV2(page);}
      await ready(page);
      if(['reset','delayedProbe','repeatReset'].includes(name))page.on('dialog',d=>d.accept());
      await run(page,context);assert.deepEqual(errors,[]);console.log('PASS',name);
    }catch(err){console.error('FAIL',name,err,errors);failures++;}
    finally{
      const trace=await page.evaluate(()=>window.trace).catch(()=>null);
      if(trace)console.log(JSON.stringify({...trace,commits:trace.commits.map(x=>({...x,json:hash(x.json)}))}));
      await context.close();
    }
  }
}finally{await browser.close();server.closeAllConnections();server.close();}
if(failures)process.exitCode=1;
