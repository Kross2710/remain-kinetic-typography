// Run from remotion/: node studio/test/task6a1-editor-e2e.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startStudioServer} from '../server.mjs';
import {DB_NAME} from '../session.mjs';
import {DB_NAME_V2} from '../session-v2.mjs';
import {BOOTSTRAP_READY} from '../v2-bootstrap.mjs';
import {launchBrowser, openSeedPage, seedV2Project, waitBootstrap} from './v2-session-fixture.mjs';

const scratch=await mkdtemp(join(tmpdir(),'remain-6a1-'));
const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
let browser;
try {
  browser=await launchBrowser();
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.addInitScript(()=>{
    window.studioTestDbOpens=[];
    const open=IDBFactory.prototype.open;
    IDBFactory.prototype.open=function(name,...args){window.studioTestDbOpens.push(name);return open.call(this,name,...args);};
  });
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const renders=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/render'))renders.push(r.url());});
  const baseUrl=`http://127.0.0.1:${server.address().port}`;
  // Task 6A.2: the ordinary runtime opens the canonical V2 store and never the legacy one.
  const assertStores=async target=>{
    const opens=await target.evaluate(()=>window.studioTestDbOpens);
    assert.ok(opens.includes(DB_NAME_V2),`canonical V2 store opens at startup (seen: ${opens.join(', ')||'none'})`);
    assert.equal(opens.filter(name=>name===DB_NAME).length,0,'legacy V1 store is never opened');
  };
  await page.goto(baseUrl);
  await page.locator('[data-composable-line]').first().waitFor({timeout:8000});
  await assertStores(page);
  // Task 6A.3-B.2: canonical V2 project-file import/export and native MP4 export are
  // both live; the 6A.3-A deferral hint is gone.
  assert.equal(await page.locator('#project-file').count(),1);
  await page.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true}).waitFor();
  assert.equal(await page.getByText('Chưa hỗ trợ xuất MP4').count(),0);
  const aspect=page.locator('.topbar select');
  await aspect.selectOption('wide');
  await page.locator('.stage.wide').waitFor();
  await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();
  await page.locator('.stage.tall').waitFor();
  await page.getByRole('button',{name:'Làm lại',exact:true}).click();
  await page.locator('.stage.wide').waitFor();
  await page.getByRole('tab',{name:'Lời',exact:true}).click();
  await page.locator('#lyrics').fill('[00:00.00]Một dòng mới\n[00:02.00]Dòng thứ hai');
  await page.locator('.inspector').getByRole('button',{name:'Áp dụng lời'}).click();
  await page.locator('[data-composable-line][aria-label="Một dòng mới"]').waitFor();
  await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();
  await page.locator('[data-composable-line][aria-label="Một nhịp thở"]').waitFor();
  const library=page.locator('.library');
  const inspector=page.locator('.inspector');
  const active=page.locator('.stage [data-composable-line][aria-label]').first();
  await page.locator('.stage>div').evaluate(el=>{window.originalStage=el;});
  const undo=page.getByRole('button',{name:'Hoàn tác',exact:true});
  const redo=page.getByRole('button',{name:'Làm lại',exact:true});
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  const seek=async frame=>{
    await slider.fill(String(frame));
    await page.waitForFunction(time=>document.querySelector('.transport output')?.textContent.startsWith(time),`${(frame/30).toFixed(2)}s`);
  };
  const template=async id=>{
    await library.getByRole('tab',{name:'Templates',exact:true}).click();
    await library.locator(`[data-template-id="${id}"] button`).click();
  };
  const effect=async name=>{
    await library.getByRole('tab',{name:'Effects',exact:true}).click();
    await library.getByRole('button',{name:new RegExp(`^Áp dụng (?:${name}) cho project$`,'i')}).click();
  };
  await seek(20);
  await template('indie-rnb');
  await effect('.*Karaoke.*');
  assert.equal(await active.getAttribute('data-word-anim-id'),'karaoke-wipe');
  assert.match(await active.evaluate(el=>el.style.fontFamily),/Cormorant/i);
  await undo.click();
  assert.equal(await active.getAttribute('data-word-anim-id'),'none');
  await redo.click();
  assert.equal(await active.getAttribute('data-word-anim-id'),'karaoke-wipe');
  await undo.click();
  await template('hk97');
  assert.equal(await redo.isDisabled(),true,'new template invalidates redo');
  await effect('.*Hold Drift.*|.*Trôi nhẹ.*');
  assert.equal(await active.getAttribute('data-continuous-id'),'hold-drift');
  assert.match(await active.evaluate(el=>el.style.fontFamily),/Times/i);
  await inspector.getByRole('tab',{name:'Hiệu ứng',exact:true}).click();
  const panel=inspector.locator('[aria-labelledby="effects-title"]');
  const byOption=(id)=>panel.locator('select').filter({has:page.locator(`option[value="${id}"]`)});
  await panel.locator('select').filter({has:page.locator('option[value="whisper-grapheme"]')}).first().selectOption('whisper-grapheme');
  assert.equal(await active.getAttribute('data-entrance-id'),'whisper-grapheme','non-hook cue uses ordinary grapheme entrance');
  await byOption('karaoke-wipe').selectOption('karaoke-wipe');
  assert.equal(await active.getAttribute('data-word-anim-id'),'karaoke-wipe');
  assert.equal(await active.getAttribute('data-entrance-id'),'whisper-grapheme');
  await panel.locator('select').filter({has:page.locator('option[value="line"]')}).selectOption('line');
  await byOption('karaoke-wipe').selectOption('none');
  assert.equal(await active.getAttribute('data-word-anim-id'),'none');
  await template('classic');
  assert.equal(await active.getAttribute('data-word-anim-id'),'none','template preserves line override');
  await panel.getByRole('button',{name:'Dùng kiểu mặc định'}).click();
  assert.equal(await active.getAttribute('data-word-anim-id'),'classic-snap','line reset restores inheritance');
  await undo.click();
  assert.equal(await active.getAttribute('data-word-anim-id'),'none');
  await template('whisper');
  const hookSelect=panel.locator('select').filter({has:page.locator('option[value="fallback"]')});
  await panel.getByRole('button',{name:'Đánh dấu hook'}).click();
  assert.equal(await active.getAttribute('data-entrance-id'),'whisper-grapheme');
  await hookSelect.selectOption('fallback');
  assert.equal(await active.getAttribute('data-entrance-id'),'whisper-rise');
  await hookSelect.selectOption('inherit');
  assert.equal(await active.getAttribute('data-entrance-id'),'whisper-grapheme');
  await template('web-match');
  await page.locator('iframe[data-web-match]').waitFor();
  await library.getByRole('tab',{name:'Effects',exact:true}).click();
  assert.equal(await library.getByRole('button',{name:/^Áp dụng .*Karaoke.* cho project$/i}).isDisabled(),true);
  await template('classic');
  await active.waitFor();
  assert.equal(await page.locator('.stage>div').evaluate(el=>el===window.originalStage),true,'template and Library changes keep the same Player wrapper');
  await page.getByRole('tab',{name:'Lời',exact:true}).click();
  await page.locator('#lyrics').fill('Lời thuần văn bản\nDòng kế tiếp');
  await inspector.getByRole('button',{name:'Áp dụng lời'}).click();
  await page.locator('[data-composable-line][aria-label="Lời thuần văn bản"]').waitFor();

  // Real media, clip edits, and URL lifetime: all in a synthetic browser context.
  const files=['red','lime','blue'].map(color=>{
    const file=join(scratch,`${color}.mp4`);
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',`color=${color}:s=160x90:r=30:d=1`,'-c:v','libx264','-threads','1',file]);
    return file;
  });
  page.on('dialog',dialog=>void dialog.accept());
  await page.getByRole('button',{name:'Project video mới',exact:true}).click();
  await page.locator('#video-clips-file').setInputFiles(files);
  await page.waitForFunction(()=>document.querySelector('#timeline')?.max==='89');
  const clips=page.locator('.video-track .video-edit-clip-select');
  await page.getByLabel('Khung đầu',{exact:true}).fill('5');
  await page.getByRole('button',{name:'Áp dụng cắt',exact:true}).click();
  assert.equal(await slider.getAttribute('max'),'84');
  await seek(10);
  await page.getByRole('button',{name:'Tách tại đầu phát',exact:true}).click();
  assert.deepEqual(await clips.allTextContents(),['red.mp4','red.mp4','lime.mp4','blue.mp4']);
  const origin=await clips.first().boundingBox(), green=await clips.nth(2).boundingBox();
  assert.ok(origin&&green);
  await page.mouse.move(green.x+green.width/2,green.y+green.height/2);
  await page.mouse.down();
  await page.mouse.move(origin.x+origin.width/2,green.y+green.height/2,{steps:12});
  await page.mouse.up();
  assert.deepEqual(await clips.allTextContents(),['lime.mp4','red.mp4','red.mp4','blue.mp4']);
  const sourceAtEnd=async()=>{
    await seek(75);
    await page.waitForFunction(()=>[...document.querySelectorAll('.stage video')].some(v=>v.readyState>=2&&v.currentSrc.startsWith('blob:')));
    return page.evaluate(()=>[...document.querySelectorAll('.stage video')].find(v=>v.readyState>=2&&v.currentSrc.startsWith('blob:')).currentSrc.split('#')[0]);
  };
  const blue=await sourceAtEnd();
  await clips.last().click();
  await page.getByRole('button',{name:'Xóa clip',exact:true}).click();
  assert.equal(await slider.getAttribute('max'),'54');
  await undo.click();
  assert.equal(await slider.getAttribute('max'),'84');
  assert.equal(await sourceAtEnd(),blue,'undo restores the original playable blob URL');
  await redo.click();
  assert.equal(await slider.getAttribute('max'),'54');
  await undo.click();
  await seek(5);
  await inspector.getByRole('tab',{name:'Lời',exact:true}).click();
  await page.locator('#lyrics').fill('[00:00.00]Một dòng bám cảnh\n[00:02.00]Một dòng sau');
  await inspector.getByRole('button',{name:'Áp dụng lời'}).click();
  await page.locator('[data-composable-line][aria-label="Một dòng bám cảnh"]').waitFor();
  await inspector.getByRole('tab',{name:'Hiệu ứng',exact:true}).click();
  await inspector.getByRole('button',{name:'Gắn vào clip',exact:true}).click();
  await inspector.getByRole('button',{name:'Đưa về lời theo nhạc',exact:true}).waitFor();
  await page.locator('[data-composable-line][aria-label="Một dòng bám cảnh"]').waitFor();
  await undo.click();
  await inspector.getByRole('button',{name:'Gắn vào clip',exact:true}).waitFor();
  await redo.click();
  await inspector.getByRole('button',{name:'Đưa về lời theo nhạc',exact:true}).waitFor();
  await inspector.getByRole('button',{name:'Đưa về lời theo nhạc',exact:true}).click();
  await inspector.getByRole('button',{name:'Gắn vào clip',exact:true}).waitFor();
  await panel.getByText('Hiện thanh Verse/Chorus trong video',{exact:true}).click();
  await panel.getByRole('button',{name:'Thêm đoạn tại playhead',exact:true}).click();
  assert.equal(await panel.getByRole('list',{name:'Mốc đoạn nhạc'}).getByRole('listitem').count(),1);
  await undo.click();
  assert.equal(await panel.getByRole('list',{name:'Mốc đoạn nhạc'}).getByRole('listitem').count(),0);
  const background=page.locator('.background-effect-palette [data-kind="lyric-shade"]');
  await background.click();
  assert.equal(await page.locator('.background-effect-block').count(),1);
  await undo.click();
  assert.equal(await page.locator('.background-effect-block').count(),0);
  await redo.click();
  assert.equal(await page.locator('.background-effect-block').count(),1);

  const {cloneTemplateStyle}=await import('../style-templates.mjs');
  const seed={version:2,width:720,height:1280,durationInFrames:1800,style:cloneTemplateStyle('classic'),cues:[{text:'Muộn',start:45,words:[{text:'Muộn',start:45}]}]};
  // Task 6A.2 seeds a real V2 session through the accepted storage algorithm on an inert
  // same-origin page, so bootstrap reads the document exactly like an ordinary restore.
  const seedPage=async value=>{
    const seeded=await browser.newContext({viewport:{width:1440,height:900}});
    const target=await seeded.newPage();
    await openSeedPage(target,baseUrl);
    const result=await seedV2Project(target,value);
    assert.equal(result.committed,true,'seeded V2 session must commit');
    await target.goto(baseUrl);
    // Bootstrap must settle before the timeline is read: the demo project renders first
    // and would otherwise report its own length instead of the restored document's.
    await waitBootstrap(target,BOOTSTRAP_READY);
    await target.locator('#timeline').waitFor();
    return {target,seeded};
  };
  for(const value of [seed,{...seed,videoTrack:[]}]){
    const long=await seedPage(value);
    assert.equal(await long.target.locator('#timeline').getAttribute('max'),'1799');
    await long.target.locator('#timeline').fill('1380');
    await long.target.locator('[data-composable-line][aria-label="Muộn"]').waitFor();
    await long.seeded.close();
  }

  const clip={id:'seed-clip',mediaId:'seed-source',name:'seed.mp4',sourceFrames:60,inFrame:0,outFrame:60,muted:true};
  const track=await seedPage({...seed,cues:[],durationInFrames:60,videoDurationInFrames:60,videoTrack:[clip]});
  const trackErrors=[];
  track.target.on('pageerror',error=>trackErrors.push(error.message));
  await track.target.getByRole('button',{name:'Xóa clip',exact:true}).click();
  assert.equal(await track.target.locator('#timeline').getAttribute('max'),'0');
  await track.target.getByRole('button',{name:'Hoàn tác',exact:true}).click();
  assert.equal(await track.target.locator('#timeline').getAttribute('max'),'59');
  assert.deepEqual(trackErrors,[]);
  await track.seeded.close();

  const legacy=await seedPage({...seed,cues:[],durationInFrames:900});
  const legacyInspector=legacy.target.locator('.inspector');
  await legacyInspector.getByRole('tab',{name:'Project',exact:true}).click();
  const inMemoryRange=legacyInspector.locator('[aria-label="Phạm vi xuất trong bộ nhớ"]');
  await legacy.target.locator('#timeline').fill('299');
  await inMemoryRange.getByRole('button',{name:'Lấy mốc cuối'}).click();
  assert.match(await inMemoryRange.innerText(),/0\.00s – 10\.00s/);
  await legacyInspector.getByRole('tab',{name:'Media',exact:true}).click();
  await legacy.target.locator('#video-file').setInputFiles(files[0]);
  await legacy.target.waitForFunction(()=>document.querySelector('#timeline')?.max==='29');
  await legacyInspector.getByRole('tab',{name:'Project',exact:true}).click();
  assert.doesNotMatch(await inMemoryRange.innerText(),/10\.00s/);
  await legacy.target.getByRole('button',{name:'Hoàn tác',exact:true}).click();
  assert.equal(await legacy.target.locator('#timeline').getAttribute('max'),'29');
  assert.doesNotMatch(await inMemoryRange.innerText(),/10\.00s/);
  // LRC is a lyrics edit, not a canonical project-file import.
  await legacyInspector.getByRole('tab',{name:'Lời',exact:true}).click();
  await legacyInspector.locator('input[accept=".lrc,text/plain"]').setInputFiles({name:'synthetic.lrc',mimeType:'text/plain',buffer:Buffer.from('[00:00.00]Lời từ LRC')});
  await legacy.target.locator('[data-composable-line][aria-label="Lời từ LRC"]').waitFor();
  await legacy.seeded.close();

  assert.deepEqual(errors,[]);
  assert.deepEqual(renders,[]);
  await assertStores(page);
  console.log('V2 workspace: canonical history, Library/Inspector cross-template effects, track edits and playable undo, attachment/sections/background, V2 session store only, no render operations');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(scratch,{recursive:true,force:true});
}