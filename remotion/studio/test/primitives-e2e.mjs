// Phase 3 (Tasks 3/4/5 + Task 7): hermetic interaction tests for the V2 UI
// primitives via the dev-only gallery (studio/test/primitives-harness.tsx),
// plus optional app-level design screenshots when STUDIO_APP_URL points at a
// running server, e.g.:
//   STUDIO_APP_URL=http://127.0.0.1:4317 npm run studio:e2e:primitives
// Screenshots land in .studio-isolation/shots-phase3 (gitignored).
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
const fixtureUrl='/primitives-harness.html';
const shotsDir=join(root,'.studio-isolation/shots-phase3');
mkdirSync(shotsDir,{recursive:true});
const shot=name=>join(shotsDir,name);

const server=await createServer({root,configFile:join(root,'vite.config.ts'),server:{host:'127.0.0.1',port:0},plugins:[{
  name:'primitives-harness',configureServer(vite){
    vite.middlewares.use(async (req,res,next)=>{
      if(req.url?.split('?')[0]!==fixtureUrl) return next();
      res.setHeader('Content-Type','text/html');
      res.end(await vite.transformIndexHtml(fixtureUrl,'<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#09090B"></head><body><div id="root"></div><script type="module" src="/test/primitives-harness.tsx"></script></body></html>'));
    });
  },
}]});
await server.listen();
let browser;
try {
  const status=await ensureBrowser();
  assert.ok('path' in status,JSON.stringify(status));
  browser=await chromium.launch({executablePath:status.path,args:['--no-sandbox']});
  const base=`http://127.0.0.1:${server.httpServer.address().port}${fixtureUrl}`;
  const open=async (viewport={width:1366,height:768})=>{
    const page=await browser.newPage({viewport});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base);
    await page.locator('[data-harness="root"]').waitFor();
    return {page,errors};
  };

  // 1. Desktop gallery: buttons, fields, checkbox, tabs, progress, dialog.
  {
    const {page,errors}=await open();
    const primary=page.locator('[data-harness="buttons"] button').first();
    // Primary action = white --primary surface with dark text (the CTA rule).
    assert.equal(await primary.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(244, 244, 245)');
    assert.equal(await primary.evaluate(el=>getComputedStyle(el).color),'rgb(9, 9, 11)');
    const destructive=page.getByRole('button',{name:'Destructive',exact:true});
    assert.equal(await destructive.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(248, 113, 113)');
    assert.equal(await destructive.evaluate(el=>getComputedStyle(el).color),'rgb(9, 9, 11)','Destructive uses dark text: 6.3:1 AA on #F87171');
    const disabled=page.getByRole('button',{name:'Disabled',exact:true});
    assert.equal(await disabled.isDisabled(),true);
    assert.equal(await disabled.evaluate(el=>getComputedStyle(el).opacity),'0.5');
    assert.equal(await disabled.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    // Keyboard focus shows the visible ring (focus-visible, not mouse focus).
    await page.keyboard.press('Tab');
    assert.equal(await primary.evaluate(el=>el.matches(':focus-visible')),true);
    assert.notEqual(await primary.evaluate(el=>getComputedStyle(el).boxShadow),'none');
    await page.screenshot({path:shot('harness-focus-1366x768.png')});
    // Fields use the monochrome control surface + input border token.
    const input=page.locator('#harness-input');
    assert.equal(await input.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(26, 26, 30)');
    assert.equal(await input.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(46, 46, 52)');
    assert.equal(await page.locator('#harness-input-invalid').evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(248, 113, 113)');
    assert.equal(await page.locator('#harness-input-disabled').isDisabled(),true);
    // Desktop controls are compact: min-h-9 computes to 31.5px (~32px target)
    // because the baseline 14px root font scales rem utilities (1rem = 14px).
    const selectMinHeight=Number.parseFloat(await page.locator('#harness-select').evaluate(el=>getComputedStyle(el).minHeight));
    assert.ok(selectMinHeight>=31&&selectMinHeight<=36,`Desktop controls are compact (${selectMinHeight}px, target ~32-36px)`);
    await page.locator('#harness-textarea').fill('đa dòng\nlời bài hát');
    assert.equal(await page.locator('#harness-textarea').inputValue(),'đa dòng\nlời bài hát');
    // Checkbox: checked fill is the primary surface; Space toggles by keyboard.
    const unchecked=page.getByRole('checkbox').nth(1);
    assert.equal(await unchecked.getAttribute('aria-checked'),'false');
    await unchecked.click();
    assert.equal(await unchecked.getAttribute('aria-checked'),'true');
    assert.equal(await unchecked.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(244, 244, 245)');
    await unchecked.press('Space');
    assert.equal(await unchecked.getAttribute('aria-checked'),'false');
    // Tabs: click selection + arrow-key navigation.
    await page.getByRole('tab',{name:'Appearance',exact:true}).click();
    assert.equal(await page.getByRole('tab',{name:'Appearance',exact:true}).getAttribute('aria-selected'),'true');
    await page.getByText('Nội dung appearance.').waitFor();
    assert.equal(await page.getByText('Nội dung typography.').isVisible(),false);
    await page.getByRole('tab',{name:'Appearance',exact:true}).press('ArrowRight');
    // Radix roving focus moves arrow-key focus inside a setTimeout, and the
    // trigger's onFocus then applies automatic activation — so wait for the
    // selection to settle instead of reading aria-selected synchronously.
    await page.waitForFunction(()=>[...document.querySelectorAll('[role="tab"]')].some(tab=>tab.textContent?.trim()==='Layout'&&tab.getAttribute('aria-selected')==='true'),undefined,{timeout:6000});
    // Progress + dialog.
    assert.equal(await page.getByRole('progressbar',{name:'Tiến trình'}).getAttribute('aria-valuenow'),'60');
    await page.getByRole('button',{name:'Mở hộp thoại'}).click();
    const dialog=page.getByRole('dialog',{name:'Thiết lập xuất video'});
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(),0,'Escape closes the dialog');
    await page.screenshot({path:shot('harness-1366x768.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    await page.close();
  }

  // 2. Collapsible sections (Task 4): semantics, independent state, focus return.
  {
    const {page,errors}=await open();
    const section=name=>page.locator(`[data-harness-section="${name}"]`);
    const trigger=name=>section(name).locator('[data-slot="collapsible-trigger"]');
    const content=name=>section(name).locator('[data-slot="collapsible-content"]');
    await trigger('Typography').waitFor();
    assert.equal(await page.locator('[data-harness-section]').count(),5);
    assert.equal(await trigger('Typography').getAttribute('aria-expanded'),'true');
    for(const name of ['Appearance','Layout','Animation','Transform & 3D']){
      assert.equal(await trigger(name).getAttribute('aria-expanded'),'false');
      // Radix 1.2 keeps the content wrapper mounted when closed — hidden and
      // emptied — so assert hidden state + no children instead of detachment.
      assert.equal(await content(name).isVisible(),false,`Closed ${name} content is hidden`);
      assert.equal(await content(name).evaluate(el=>el.childElementCount),0,'Closed content is emptied');
    }
    assert.equal(await content('Typography').isVisible(),true);
    assert.ok(await content('Typography').evaluate(el=>el.childElementCount)>0,'Open content renders children');
    assert.ok(await trigger('Typography').getAttribute('aria-controls'),'Trigger references its content');
    // Sections open and close independently.
    await trigger('Appearance').click();
    assert.equal(await trigger('Appearance').getAttribute('aria-expanded'),'true');
    await content('Appearance').waitFor();
    assert.equal(await trigger('Typography').getAttribute('aria-expanded'),'true','Sections keep independent state');
    await trigger('Appearance').click();
    await content('Appearance').waitFor({state:'hidden'});
    // Keyboard toggle via Enter.
    await trigger('Layout').focus();
    await page.keyboard.press('Enter');
    assert.equal(await trigger('Layout').getAttribute('aria-expanded'),'true');
    await page.keyboard.press('Enter');
    assert.equal(await trigger('Layout').getAttribute('aria-expanded'),'false');
    // The chevron rotates instantly when open and is static when closed.
    // Tailwind v4 rotate utilities use the native `rotate` property, not `transform`.
    assert.notEqual(await section('Typography').locator('svg').evaluate(el=>getComputedStyle(el).rotate),'none');
    assert.equal(await trigger('Appearance').locator('svg').evaluate(el=>getComputedStyle(el).rotate),'none');
    // Closing a section while focus is inside its content returns focus to the
    // trigger. A programmatic click() does not move focus, so the guard runs.
    await content('Typography').locator('[data-harness="collapse-action"]').focus();
    assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.harness??null),'collapse-action');
    await trigger('Typography').evaluate(el=>el.click());
    await content('Typography').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('[data-harness-section="Typography"] [data-slot="collapsible-trigger"]')),true,'Focus returns to the trigger');
    // Demo shot with two sections open.
    await trigger('Appearance').click();
    await content('Appearance').waitFor();
    await page.locator('[data-harness="collapsible"]').screenshot({path:shot('harness-collapsible-1366x768.png')});
    assert.deepEqual(errors,[]);
    await page.close();
  }

  // 3. Resizable panels (Task 5): ARIA wiring, keyboard + pointer resize,
    // disabled handle, and overflow safety.
  {
    const {page,errors}=await open();
    const hGroup=page.locator('[data-harness="h-group"]');
    await hGroup.waitFor();
    const hHandle=hGroup.locator('[role="separator"]');
    const hPanels=hGroup.locator('[data-panel]');
    assert.equal(await hPanels.count(),2);
    assert.equal(await hHandle.count(),1);
    assert.equal(await hHandle.getAttribute('aria-orientation'),'vertical','A horizontal group renders a vertical separator');
    const groupWidth=(await hGroup.boundingBox()).width;
    const [a,b]=await Promise.all([hPanels.nth(0).boundingBox(),hPanels.nth(1).boundingBox()]);
    assert.ok(Math.abs(a.width+b.width-groupWidth)<=2,'Panels fill the group');
    assert.ok(Math.abs(a.width-groupWidth/2)<=2,'Default 50/50 split');
    // Keyboard resizing: focus state + ArrowLeft/Right with live aria-valuenow.
    await hHandle.focus();
    assert.equal(await hHandle.getAttribute('data-separator'),'focus');
    const initial=Number(await hHandle.getAttribute('aria-valuenow'));
    await hHandle.press('ArrowLeft');
    await page.waitForFunction(value=>Number(document.querySelector('[data-harness="h-group"] [role="separator"]').getAttribute('aria-valuenow'))<value,initial);
    assert.ok((await hPanels.nth(0).boundingBox()).width<a.width,'ArrowLeft shrinks the first panel');
    await hHandle.press('ArrowRight');
    await page.waitForFunction(value=>Math.abs(Number(document.querySelector('[data-harness="h-group"] [role="separator"]').getAttribute('aria-valuenow'))-value)<0.5,initial);
    // Pointer resizing marks the handle active while dragging.
    const box=await hHandle.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    assert.equal(await hHandle.getAttribute('data-separator'),'active');
    await page.mouse.move(box.x+box.width/2-60,box.y+box.height/2,{steps:6});
    assert.ok((await hPanels.nth(0).boundingBox()).width<a.width-40,'Dragging resizes the panel');
    await page.mouse.up();
    assert.notEqual(await hHandle.getAttribute('data-separator'),'active');
    // Vertical group: horizontal separator, ArrowUp/Down resize.
    const vHandle=page.locator('[data-harness="v-group"] [role="separator"]');
    assert.equal(await vHandle.getAttribute('aria-orientation'),'horizontal');
    const vInitial=Number(await vHandle.getAttribute('aria-valuenow'));
    await vHandle.focus();
    await vHandle.press('ArrowUp');
    await page.waitForFunction(value=>Number(document.querySelector('[data-harness="v-group"] [role="separator"]').getAttribute('aria-valuenow'))<value,vInitial);
    // Disabled handle: announced, styled, and inert.
    const locked=page.locator('[data-harness="locked-group"] [role="separator"]');
    assert.equal(await locked.getAttribute('aria-disabled'),'true');
    assert.equal(await locked.getAttribute('data-separator'),'disabled');
    const lockedPanels=page.locator('[data-harness="locked-group"] [data-panel]');
    const lockedBefore=(await lockedPanels.nth(0).boundingBox()).width;
    await locked.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal((await lockedPanels.nth(0).boundingBox()).width,lockedBefore,'A disabled handle never resizes');
    // No horizontal overflow anywhere in the gallery.
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('[data-harness="resizable"]').screenshot({path:shot('harness-resizable-1366x768.png')});
    assert.deepEqual(errors,[]);
    await page.close();
  }

  // 4. Mobile gallery: 44px touch targets and no horizontal overflow.
  {
    const {page,errors}=await open({width:375,height:812});
    assert.equal(await page.locator('#harness-select').evaluate(el=>getComputedStyle(el).minHeight),'44px','Mobile touch targets are 44px');
    assert.equal(await page.locator('[data-harness="buttons"] button').first().evaluate(el=>getComputedStyle(el).minHeight),'44px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:shot('harness-375x812.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    await page.close();
  }

  // 5. Optional app-level screenshots (Task 7) against a running server.
  const appUrl=process.env.STUDIO_APP_URL;
  if(!appUrl){
    console.log('Primitives verified: buttons/fields/checkbox/tabs/progress/dialog, collapsible sections, resizable panels. Set STUDIO_APP_URL to also capture app screenshots.');
  } else {
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(appUrl);
    await page.locator('.workspace').waitFor();
    // Initial workspace: the live export trigger and history controls are visible here.
    await page.screenshot({path:shot('app-main-1366x768.png')});
    await page.setViewportSize({width:1440,height:900});
    await page.waitForTimeout(150);
    await page.screenshot({path:shot('app-main-1440x900.png')});
    await page.setViewportSize({width:375,height:812});
    await page.waitForTimeout(150);
    await page.screenshot({path:shot('app-main-375x812.png')});
    await page.setViewportSize({width:320,height:740});
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow at 320px');
    await page.screenshot({path:shot('app-main-320x740.png')});
    await page.setViewportSize({width:1366,height:768});
    await page.waitForTimeout(150);
    // Effects controls.
    await page.getByRole('tab',{name:'Hiệu ứng',exact:true}).click();
    await page.locator('#effects-title').waitFor();
    await page.screenshot({path:shot('app-effects-1366x768.png')});
    // A focused control (text inputs always match :focus-visible).
    await page.getByRole('tab',{name:'Lời',exact:true}).click();
    await page.locator('#lyrics').focus();
    await page.screenshot({path:shot('app-focus-1366x768.png')});
    // Export dialog: applying lyrics makes the primary export action available.
    await page.locator('#lyrics').fill('[00:01.00]Xin chào REMAIN\n[00:02.50]Thiết kế monochrome');
    await page.getByRole('button',{name:'Áp dụng lời'}).click();
    await page.getByRole('button',{name:'Xuất MP4',exact:true}).click();
    await page.getByRole('dialog',{name:'Thiết lập xuất video'}).waitFor();
    await page.screenshot({path:shot('app-export-dialog-1366x768.png')});
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(`Primitives verified and app screenshots saved to ${shotsDir}.`);
  }
} finally {
  await browser?.close();
  server.httpServer?.closeAllConnections?.();
  // server.close can linger on keep-alive/WebSocket sockets; bound the wait so
  // a real failure inside the try block is never masked by the cleanup.
  await new Promise(resolve=>{
    const timer=setTimeout(resolve,1500);
    server.close(()=>{clearTimeout(timer);resolve();});
  });
}