// Run from remotion/: node studio/test/drift-transition-live.mjs [artifact directory]
// Regression test: an outgoing aurora line must exit from the pose it was last
// rendered in (its hold drift), not snap back to the centre. Before the fix the
// drift was gated on `exit===undefined`, so at the cue cut the line jumped
// ~14px down for one frame. We render the real scene in a browser and measure
// the outgoing line's translateY at the transition against the active line's.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer} from '../server.mjs';

const out=process.argv[2]?resolve(process.argv[2]):await mkdtemp(join(tmpdir(),'remain-drift-transition-'));
await mkdir(out,{recursive:true});

// Aurora preset with drift on, two cues: the first is held for 10s so its drift
// saturates before the transition, then it becomes the outgoing line.
const project={
  version:1,width:720,height:1280,durationInFrames:900,
  effect:{preset:'aurora',font:'serif',size:1,color:'#ece3d4',accent:'#f0b15c',entry:.65,stagger:.045,motion:{enter:true,drift:true}},
  cues:[
    {text:'Line one hold',start:0,words:[{text:'Line',start:0},{text:'one',start:.3},{text:'hold',start:.6}]},
    {text:'Line two next',start:10,words:[{text:'Line',start:10},{text:'two',start:10.3},{text:'next',start:10.6}]},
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
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const load=async (name,p)=>{
    await tab('Project');
    await page.locator('#project-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))});
    await page.getByText(`Đã nạp ${name}`, {exact:false}).waitFor();
  };
  await load('drift.json',project);
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  async function seek(frame){
    await slider.fill(String(frame));
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await slider.inputValue(),String(frame));
  }
  await tab('Hiệu ứng');
  const panel=page.getByRole('group',{name:'Hiệu ứng dùng chung'});
  for(const option of await panel.getByRole('checkbox').all())await option.check();
  await page.getByLabel('Preset chữ').selectOption('aurora');

  // Frame 295 (t=9.83s): the first line is active and fully drifted.
  await seek(295);
  const activeTransform=await page.locator('[data-lyric-preset="aurora"]').first().evaluate(el=>el.style.transform);
  // Frame 300 (t=10.00s): the first line is now outgoing. It must start from the
  // drifted pose, not the centre.
  await seek(300);
  const outgoing=page.locator('[data-outgoing-lyric="true"]').first();
  assert.equal(await outgoing.count(),1,'An outgoing line is rendered at the transition');
  const outgoingTransform=await outgoing.evaluate(el=>el.style.transform);

  const translateY=transform=>Number((transform.match(/translateY\((-?[\d.]+)px\)/)||[])[1]);
  const activeY=translateY(activeTransform);
  const outgoingY=translateY(outgoingTransform);
  console.log(`active line   translateY (t=9.83s): ${activeY}px`);
  console.log(`outgoing line translateY (t=10.00s): ${outgoingY}px`);

  assert.ok(outgoingY<-5,`Outgoing line keeps its hold drift (got ${outgoingY}px, expected above the centre)`);
  assert.ok(Math.abs(outgoingY-activeY)<6,`Outgoing line starts from the active pose (delta ${Math.abs(outgoingY-activeY)}px, expected <6px)`);
  assert.deepEqual(errors,[]);
  console.log(`Drift transition verified: outgoing line exits from its drifted pose: ${out}`);
}finally{
  await browser?.close();server?.close();server?.closeAllConnections();
}
