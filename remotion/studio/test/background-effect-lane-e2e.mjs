import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {ensureBrowser} from '@remotion/renderer';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
const url='/background-effect-lane-fixture.html';
const server=await createServer({root,configFile:`${root}vite.config.ts`,server:{host:'127.0.0.1',port:0},plugins:[{
  name:'background-effect-lane-fixture',configureServer(vite){
    vite.middlewares.use(async (req,res,next)=>{
      if(req.url?.split('?')[0]!==url) return next();
      res.setHeader('Content-Type','text/html');
      res.end(await vite.transformIndexHtml(url,'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/test/background-effect-lane-fixture.jsx"></script></body></html>'));
    });
  },
}]});
await server.listen();
let browser;
try {
  const status=await ensureBrowser();
  assert.ok('path' in status,JSON.stringify(status));
  browser=await chromium.launch({executablePath:status.path,args:['--no-sandbox']});
  const base=`http://127.0.0.1:${server.httpServer.address().port}${url}`;
  const withPage=async (fn,query='',options={})=>{
    const page=await browser.newPage({viewport:{width:540,height:700},...options});
    page.setDefaultTimeout(2500);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    try {await page.goto(base+query);await fn(page);assert.deepEqual(errors,[]);}
    finally {await page.close();}
  };
  const kind='lyric-shade';
  const palette=(page,effect=kind)=>page.locator(`.background-effect-palette [data-kind="${effect}"]`);
  const lane=page=>page.getByRole('group',{name:'Hiệu ứng',exact:true});
  const edits=page=>page.evaluate(()=>window.effectEdits);
  await test('palette pointer drop uses the panned ruler and adds exactly once',()=>withPage(async page=>{
    const source=palette(page);
    await source.waitFor();
    const viewport=page.locator('.timeline-viewport');
    await viewport.evaluate(el=>{el.scrollLeft=80;});
    const view=await viewport.boundingBox();
    const target=await lane(page).boundingBox();
    const from=await source.boundingBox();
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();
    await page.mouse.move(view.x+120,target.y+12,{steps:8});
    assert.deepEqual(await edits(page),[]);
    const marker=lane(page).locator('.background-effect-drop-marker');
    assert.equal(Math.round((await marker.boundingBox()).x),Math.round(view.x+120));
    await page.mouse.up();
    assert.deepEqual(await edits(page),[['add',kind,50]]);
    assert.equal(await marker.count(),0);
    assert.equal(await page.getByRole('slider').inputValue(),'24','Dropping never seeks');
  }));
  await test('keyboard and click add at playhead; different effects remain reachable when overlaid',()=>withPage(async page=>{
    await palette(page).press('Enter');
    await palette(page,'whisper-atmosphere').click();
    assert.deepEqual(await edits(page),[['add',kind,24],['add','whisper-atmosphere',24]]);
    const blocks=await lane(page).locator('.background-effect-body').all();
    assert.equal(blocks.length,2);
    const [first,second]=await Promise.all(blocks.map(block=>block.boundingBox()));
    assert.equal(first.x,second.x);
    assert.ok(first.y+first.height<=second.y,'Overlapping effects have separate hit regions');
  }));
  await test('Web Match has no effect editing UI',()=>withPage(async page=>{
    await page.getByRole('slider').waitFor();
    assert.equal(await palette(page).count(),0);
    assert.equal(await lane(page).count(),0);
  },'?web'));
  const block=page=>lane(page).locator('[data-effect-id="effect-0"]');
  const startDrag=async (page,target,dx,dy=0)=>{
    const {x,y,width,height}=await target.boundingBox();
    await page.mouse.move(x+width/2,y+height/2);
    await page.mouse.down();
    await page.mouse.move(x+width/2+dx,y+height/2+dy,{steps:5});
  };
  await test('moving a block previews without committing, even outside the lane',()=>withPage(async page=>{
    await palette(page).click();
    const first=block(page);
    const before=await first.boundingBox();
    await startDrag(page,first.locator('.background-effect-body'),40,64);
    const during=await first.boundingBox();
    assert.equal(during.x,before.x+40);
    assert.equal(during.width,before.width);
    assert.deepEqual(await edits(page),[['add',kind,24]]);
    await page.mouse.up();
    assert.deepEqual(await edits(page),[['add',kind,24],['update','effect-0',34,64]]);
    assert.equal(await page.getByRole('slider').inputValue(),'24');
  }));
  for (const edge of ['start','end']) await test(`trimming the ${edge} edge commits once without retiming the other edge`,()=>withPage(async page=>{
    await palette(page).click();
    await page.locator('.timeline-viewport').evaluate(el=>{el.scrollLeft=50;});
    const first=block(page);
    const before=await first.boundingBox();
    await startDrag(page,first.locator(`[data-edge="${edge}"]`),edge==='start'?20:-20);
    const during=await first.boundingBox();
    assert.equal(during.x,before.x+(edge==='start'?20:0));
    assert.equal(during.width,before.width-20);
    assert.deepEqual(await edits(page),[['add',kind,24]]);
    await page.mouse.up();
    assert.deepEqual(await edits(page),[['add',kind,24],['update','effect-0',edge==='start'?29:24,edge==='end'?49:54]]);
  }));
  await test('keyboard edits and the visible remove action operate on the selected effect',()=>withPage(async page=>{
    await palette(page).click();
    const first=block(page);
    await first.locator('.background-effect-body').press('ArrowRight');
    await first.locator('[data-edge="end"]').press('ArrowRight');
    await page.getByRole('button',{name:/^Xóa hiệu ứng/}).click();
    assert.deepEqual(await edits(page),[['add',kind,24],['update','effect-0',25,55],['update','effect-0',25,56],['delete','effect-0']]);
    assert.equal(await first.count(),0);
  }));
  await test('drops outside the timeline are cancelled rather than added at the playhead',()=>withPage(async page=>{
    await palette(page).waitFor();
    await startDrag(page,palette(page),30,0);
    await page.mouse.up();
    assert.deepEqual(await edits(page),[]);
  }));
  await test('mobile touch drag/drop and cancellation leave the shared grid aligned',()=>withPage(async page=>{
    const source=palette(page);
    await source.waitFor();
    const from=await source.boundingBox();
    const track=await lane(page).boundingBox();
    const view=await page.locator('.timeline-viewport').boundingBox();
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y}]});
    assert.ok(from.height>=44);
    await touch('touchStart',from.x+20,from.y+20);
    await touch('touchMove',view.x+120,track.y+20);
    await touch('touchEnd');
    assert.deepEqual(await edits(page),[['add',kind,30]]);
    const first=block(page);
    const before=await first.boundingBox();
    await touch('touchStart',before.x+60,before.y+20);
    await touch('touchMove',before.x+84,before.y+20);
    assert.equal((await first.boundingBox()).x,before.x+24);
    assert.equal((await first.boundingBox()).y,before.y,'Selecting an effect does not move timeline rows');
    await touch('touchCancel');
    assert.equal((await first.boundingBox()).x,before.x);
    assert.deepEqual(await edits(page),[['add',kind,30]]);
    const grid=await page.evaluate(()=>{
      const bounds=selector=>[...document.querySelectorAll(selector)].map(el=>el.getBoundingClientRect());
      const labels=bounds('.timeline-labels span').map(r=>r.top+r.height/2);
      const lanes=bounds('.timeline-ruler,.video-track,.audio-track,.lyric-track,.background-effect-lane').map(r=>r.top+r.height/2);
      return {labels,lanes,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    assert.deepEqual(grid.labels,grid.lanes);
    assert.equal(grid.overflow,0);
  },'',{viewport:{width:390,height:700},isMobile:true,hasTouch:true}));
} finally {
  await browser?.close();
  await server.close();
}
