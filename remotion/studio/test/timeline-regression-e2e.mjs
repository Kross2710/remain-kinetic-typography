import assert from 'node:assert/strict';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer} from '../server.mjs';

const server=await startStudioServer({port:0,dev:true,bindHost:'127.0.0.1'});
let browser;
try {
  const chrome=await ensureBrowser();
  assert.ok('path' in chrome);
  browser=await chromium.launch({executablePath:chrome.path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  page.setDefaultTimeout(5000);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole('button',{name:'Vừa khung'}).click();
  for (let i=0;i<6;i++) await page.getByRole('button',{name:'Phóng to timeline'}).click();
  const viewport=page.locator('.timeline-viewport');
  const cue=page.locator('.lyric-track button[data-cue-index="0"]');
  const before=await cue.getAttribute('title');
  const box=await cue.boundingBox();
  await page.mouse.move(box.x+12,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+24,box.y+box.height/2);
  assert.notEqual(await cue.getAttribute('title'),before,'gesture has a valid preview before virtualization');
  await page.evaluate(()=>{(document.activeElement instanceof HTMLElement)&&document.activeElement.blur();});
  await viewport.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  await page.waitForFunction(()=>!document.querySelector('.lyric-track button[data-cue-index="0"]'));
  await page.mouse.up();
  await viewport.evaluate(el=>{el.scrollLeft=0;});
  await cue.waitFor();
  assert.notEqual(await cue.getAttribute('title'),before,'virtualizing a dragged cue must not drop the gesture');
  await page.getByRole('button',{name:'Hoàn tác'}).click();
  assert.equal(await cue.getAttribute('title'),before,'one undo reverts the committed drag');
  console.log('Cue capture survives virtualization and commits once.');
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
