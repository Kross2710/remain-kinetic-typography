import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer} from '../server.mjs';

const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
let browser;
try {
  browser=await chromium.launch({executablePath:(await ensureBrowser()).path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  // Phase 5: scoped to the Inspector tablist — the Library dock has its own category tabs.
  const tab=name=>page.locator('.inspector-tabs').getByRole('tab',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  const save=async()=>{
    await tab('Project').click();
    const file=page.waitForEvent('download');await button('Lưu project').click();
    return JSON.parse(await readFile(await (await file).path(),'utf8'));
  };
  await slider.fill('90');
  await page.getByRole('button',{name:/^Thêm.*Tối nền/}).click();
  const added=await save();
  assert.deepEqual(added.backgroundEffects?.map(({kind,startFrame,endFrame})=>[kind,startFrame,endFrame]),[['lyric-shade',90,180]]);
  await button('Hoàn tác').click();
  assert.equal((await save()).backgroundEffects,undefined,'Undo restores the previous implicit project setting');
  await button('Làm lại').click();
  assert.deepEqual((await save()).backgroundEffects,added.backgroundEffects);
  await page.waitForTimeout(850);
  await page.reload();
  assert.deepEqual((await save()).backgroundEffects,added.backgroundEffects);
  assert.deepEqual(errors,[]);
  console.log('Verified background effect at playhead, exclusive range, Undo/Redo, JSON and autosave restore.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
