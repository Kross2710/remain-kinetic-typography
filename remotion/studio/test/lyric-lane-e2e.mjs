import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {ensureBrowser} from '@remotion/renderer';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
const url='/lyric-lane-fixture.html';
const server=await createServer({root,configFile:`${root}vite.config.ts`,server:{host:'127.0.0.1',port:0},plugins:[{
  name:'lyric-lane-fixture', configureServer(vite){
    vite.middlewares.use(async (req,res,next)=>{
      if(req.url?.split('?')[0]!==url) return next();
      res.setHeader('Content-Type','text/html');
      res.end(await vite.transformIndexHtml(url,'<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><div id="root"></div><script type="module" src="/test/lyric-lane-fixture.jsx"></script></body></html>'));
    });
  }
}]});
await server.listen();
let browser;
try {
  const status=await ensureBrowser();
  assert.ok('path' in status,JSON.stringify(status));
  browser=await chromium.launch({executablePath:status.path,args:['--no-sandbox']});
  const base=`http://127.0.0.1:${server.httpServer.address().port}${url}`;
  const withPage=async (fn,query='',options={})=>{
    const page=await browser.newPage({viewport:{width:440,height:600},...options});
    page.setDefaultTimeout(2500);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    try {await page.goto(base+query);await fn(page);assert.deepEqual(errors,[]);}
    finally {await page.close();}
  };
  const song=page=>page.getByRole('button',{name:/Tua đến dòng 1: Song/});
  const drag=async (page,target,delta,yOffset=0)=>{
    const {x,y,width,height}=await target.boundingBox();
    const from=x+Math.min(width/2,50);
    const top=y+height/2;
    await page.mouse.move(from,top);
    await page.mouse.down();
    await page.mouse.move(from+delta,top+yOffset,{steps:4});
  };
  await test('moving an independent lyric previews in ruler coordinates and commits only on release',()=>withPage(async page=>{
    const first=song(page);
    await first.waitFor();
    const before=await first.boundingBox();
    await drag(page,first,24,55);
    const during=await first.boundingBox();
    assert.equal(during.x,before.x+24);
    assert.equal(during.width,before.width);
    assert.deepEqual(await page.evaluate(()=>window.commits),[]);
    await page.mouse.up();
    const result=await page.evaluate(()=>({commits:window.commits,picks:window.picks}));
    assert.equal(result.commits.length,1);
    assert.equal(result.commits[0][0].timing.startFrame,36);
    assert.equal(result.commits[0][0].start,1,'The original animation clock remains separate');
    assert.equal(result.commits[0][1].start,5);
    assert.deepEqual(result.picks,[]);
  }));
  for (const edge of ['start','end']) await test(`the ${edge} handle trims only its own lyric after panning`,()=>withPage(async page=>{
    const first=song(page);
    await first.waitFor();
    await page.locator('.timeline-viewport').evaluate(el=>{el.scrollLeft=64;});
    const handle=page.locator(`.lyric-block:has(button[data-cue-index="0"]) [data-edge="${edge}"]`);
    const before=await first.boundingBox();
    await drag(page,handle,edge==='start'?24:-24);
    const after=await first.boundingBox();
    assert.equal(after.x,before.x+(edge==='start'?24:0));
    assert.equal(after.width,before.width-24);
    assert.deepEqual(await page.evaluate(()=>window.commits),[]);
    await page.mouse.up();
    const commits=await page.evaluate(()=>window.commits);
    assert.equal(commits.length,1);
    assert.deepEqual(commits[0][0].timing,{startFrame:edge==='start'?36:30,endFrame:edge==='end'?84:90,offsetFrames:0});
    assert.deepEqual(commits[0][1],{text:'Next',start:5,words:[{text:'Next',start:5}]});
    assert.equal(await page.getByRole('slider').inputValue(),'0','A handle release does not seek');
  }));
  await test('edge scroll uses the same frame scale and stops on release',()=>withPage(async page=>{
    await song(page).waitFor();
    const viewport=page.locator('.timeline-viewport');
    const bounds=await viewport.boundingBox();
    await viewport.evaluate(el=>{el.scrollLeft=65;});
    await page.evaluate(()=>{
      window.pointerX=[];
      for(const name of ['pointerdown','pointerup']) addEventListener(name,e=>window.pointerX.push(e.clientX),{once:true});
    });
    const end=page.locator('.lyric-block:has(button[data-cue-index="0"]) [data-edge="end"]');
    const {x,y,width,height}=await end.boundingBox();
    const clientX=x+width/2;
    const edgeX=bounds.x+bounds.width-7;
    await drag(page,end,edgeX-clientX);
    await page.waitForFunction(()=>document.querySelector('.timeline-viewport').scrollLeft>=90);
    assert.deepEqual(await page.evaluate(()=>window.commits),[]);
    await page.mouse.up();
    const scroll=await viewport.evaluate(el=>el.scrollLeft);
    const commits=await page.evaluate(()=>window.commits);
    const [down,up]=await page.evaluate(()=>window.pointerX);
    assert.equal(commits.length,1);
    assert.equal(commits[0][0].timing.endFrame,90+Math.round((up-down+scroll-65)/4));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await viewport.evaluate(el=>el.scrollLeft),scroll);
  }));
  await test('touch pointer cancellation discards preview and leaves blank space available to pan',()=>withPage(async page=>{
    const first=song(page);
    await first.waitFor();
    const viewport=page.locator('.timeline-viewport');
    const cd=await page.context().newCDPSession(page);
    const {x,y,height}=await first.boundingBox();
    const mid=y+height/2;
    const touch=(type,clientX)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:clientX===undefined?[]:[{x:clientX,y:mid}]});
    await touch('touchStart',x+45);
    await touch('touchMove',x+69);
    assert.equal((await first.boundingBox()).x,x+24);
    await touch('touchCancel');
    assert.equal((await first.boundingBox()).x,x);
    assert.deepEqual(await page.evaluate(()=>({commits:window.commits,picks:window.picks})),{commits:[],picks:[]});
    await touch('touchStart',x-10);
    await touch('touchMove',x-40);
    await touch('touchMove',x-75);
    await touch('touchEnd');
    assert.ok(await viewport.evaluate(el=>el.scrollLeft>0));
    assert.equal(await page.getByRole('slider').inputValue(),'0');
  },'',{viewport:{width:390,height:600},hasTouch:true,isMobile:true}));
  await test('one-frame lyric controls stay within the song row and scene picking identifies the exact segment',()=>withPage(async page=>{
    const lane=page.locator('.lyric-track');
    const tiny=lane.locator('.lyric-block:has(button[data-cue-index="1"])');
    const neighbor=lane.locator('button[data-cue-index="2"]');
    const scene=lane.locator('[data-clip-id="b"] button[data-cue-index="0"]');
    await tiny.waitFor();
    const [t,n,s,r]=await Promise.all([tiny.boundingBox(),neighbor.boundingBox(),scene.boundingBox(),page.locator('.timeline-ruler').boundingBox()]);
    assert.equal(t.width,4);
    assert.equal(r.x+15*4,t.x);
    assert.equal(t.x+t.width,n.x);
    assert.ok(s.y+s.height<=t.y,'Scene and song occupy separate subrows of the same lane');
    for(const [selector,y] of [['[data-edge="start"]',t.y+2],['[data-cue-index="1"]',t.y+t.height/2],['[data-edge="end"]',t.y+t.height-2]]) {
      assert.equal(await page.evaluate(({x,y,selector})=>!!document.elementFromPoint(x,y)?.closest(selector),{x:t.x+2,y,selector}),true,selector);
    }
    await page.mouse.click(t.x+2,t.y+t.height/2);
    await page.mouse.click(s.x+30,s.y+s.height/2);
    assert.deepEqual(await page.evaluate(()=>window.picks),[[1,15],[0,60]]);
  },'?mixed'));
  await test('keyboard seek and trim work without selecting the wrong cue, including offscreen blocks',()=>withPage(async page=>{
    const viewport=page.locator('.timeline-viewport');
    await viewport.focus();
    await page.keyboard.press('End');
    assert.equal(await page.locator(':focus').getAttribute('data-cue-index'),'1');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator(':focus').getAttribute('data-cue-index'),'0');
    await page.keyboard.press('Shift+ArrowRight');
    const start=page.getByRole('button',{name:'Cắt đầu dòng 1: Song'});
    await start.press('ArrowRight');
    assert.deepEqual(await page.evaluate(()=>window.picks),[[1,150]]);
    const commits=await page.evaluate(()=>window.commits);
    assert.equal(commits.length,2);
    assert.deepEqual(commits.at(-1)[0].timing,{startFrame:32,endFrame:91,offsetFrames:1});
  }));
  await test('Web Match leaves the existing cue controls and seeks by cue index alone',()=>withPage(async page=>{
    const first=song(page);
    await first.waitFor();
    assert.equal(await first.locator('.cue-trim-handle').count(),1);
    assert.equal(await page.locator('.lyric-block-trim').count(),0);
    const {x,y,height}=await first.boundingBox();
    await page.mouse.click(x+30,y+height/2);
    assert.deepEqual(await page.evaluate(()=>window.picks),[[0]]);
  },'?web'));
} finally {
  await browser?.close();
  await server.close();
}
