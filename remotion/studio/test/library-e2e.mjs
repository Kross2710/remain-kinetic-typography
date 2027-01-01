// Phase 5 (Task 10): focused Library dock verification — category navigation,
// collapse/expand, media import/replace/removal, lyrics import/editing, native
// template application under V1 semantics, Web Match strategy selection, the
// read-only V2 catalog, background-effect insertion, project import/export,
// Player stability, selection continuity, keyboard access and mobile layout.
// Synthetic project data only; screenshots land in .studio-isolation/shots-phase5.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {PRESETS} from '../effects.mjs';
import {startStudioServer} from '../server.mjs';
import {waitBootstrap} from './v2-session-fixture.mjs';

const shotsDir=join(fileURLToPath(new URL('../',import.meta.url)),'.studio-isolation/shots-phase5');
mkdirSync(shotsDir,{recursive:true});

const scratch=await mkdtemp(join(tmpdir(),'remain-library-e2e-'));
const ff=args=>execFileSync('ffmpeg',['-v','error',...args],{maxBuffer:8*1024*1024});
const audio=join(scratch,'library-tone.wav');
ff(['-f','lavfi','-i','sine=f=440:d=10','-y',audio]);
const audioReplacement=join(scratch,'library-bgm.wav');
ff(['-f','lavfi','-i','sine=f=550:d=12','-y',audioReplacement]);
const backdrop=join(scratch,'library-backdrop.mp4');
ff(['-f','lavfi','-i','color=navy:s=160x90:r=30:d=4','-f','lavfi','-i','sine=f=660:d=4','-c:v','libx264','-threads','1','-c:a','aac','-y',backdrop]);
const clip=(name,color)=>{
  const path=join(scratch,name);
  ff(['-f','lavfi','-i',`color=${color}:s=160x90:r=30:d=1`,'-f','lavfi','-i','sine=f=770:d=1','-c:v','libx264','-threads','1','-c:a','aac','-y',path]);
  return path;
};
const clips=[clip('clip-a.mp4','red'),clip('clip-b.mp4','lime')];
const lrcFile=join(scratch,'library.lrc');
await writeFile(lrcFile,'[00:01.00]Dòng một\n[00:03.00]Dòng hai\n[00:05.00]Dòng ba\n');
// Crafted V1 file referencing audio that was never linked — the missing-media
// path the Library must surface without claiming a relink the user cannot do.
const missingProject={version:1,width:1280,height:720,durationInFrames:90,cues:[{text:'Thiếu',start:0,words:[{text:'Thiếu',start:0}]}],effect:PRESETS.classic,media:{audio:'missing-song.mp3'}};

const server=await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
let browser;
try{
  const status=await ensureBrowser();
  assert.ok('path' in status,JSON.stringify(status));
  browser=await chromium.launch({executablePath:status.path,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>void dialog.accept());
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await waitBootstrap(page,'ready');
  const dock=page.locator('.library');
  await dock.waitFor();
  const nav=dock.getByRole('tablist',{name:'Danh mục thư viện'});
  const slider=page.getByRole('slider',{name:'Vị trí timeline'});
  // Tab labels are capitalized ('Lyrics'); the dock attribute holds the id ('lyrics').
  const category=async name=>{
    await nav.getByRole('tab',{name,exact:true}).click();
    try {
      await page.waitForFunction(value=>document.querySelector('.library')?.getAttribute('data-library-category')===value,name.toLowerCase(),{timeout:8000});
    } catch {
      throw new Error(`Category switch to ${name} failed. data-library-category=${await dock.getAttribute('data-library-category')} errors=${JSON.stringify(errors)}`);
    }
  };
  const rowCount=async ariaLabel=>page.evaluate(label=>document.querySelectorAll(`ul[aria-label="${label}"] > *`).length,ariaLabel);

  // Task 1: five accessible categories, selected indication, independent scroll, sticky header.
  assert.deepEqual(await nav.getByRole('tab').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['Media','Lyrics','Templates','Effects','Project']);
  assert.equal(await nav.getByRole('tab',{name:'Media',exact:true}).getAttribute('aria-selected'),'true');
  assert.equal(await dock.getAttribute('data-library-category'),'media');
  assert.equal(await dock.getByRole('tabpanel').evaluate(el=>getComputedStyle(el).overflowY),'auto','Library content must scroll independently');
  assert.equal(await dock.locator('.library-header').evaluate(el=>getComputedStyle(el).position),'sticky');

  // Task 9: keyboard navigation across categories. React commits the tab state
  // asynchronously, so every category assertion waits for the DOM attribute.
  const expectCategory=value=>page.waitForFunction(v=>document.querySelector('.library')?.getAttribute('data-library-category')===v,value);
  await nav.getByRole('tab',{name:'Media',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  await expectCategory('lyrics');
  await page.keyboard.press('End');
  await expectCategory('project');
  await page.keyboard.press('Home');
  await expectCategory('media');

  // Task 1: collapse to the rail and back, preserving workspace dimensions.
  const libraryWidth=async()=>(await page.locator('#workspace-library').boundingBox())?.width ?? 0;
  const expandedWidth=await libraryWidth();
  assert.ok(expandedWidth>200,`Library must start expanded on desktop, got ${expandedWidth}`);
  await dock.getByRole('button',{name:'Thu gọn thư viện',exact:true}).click();
  await page.waitForFunction(()=>Math.round(document.getElementById('workspace-library')?.getBoundingClientRect().width ?? 0)<=60);
  await page.getByRole('button',{name:'Mở rộng thư viện',exact:true}).click();
  await nav.waitFor();
  assert.ok(Math.abs((await libraryWidth())-expandedWidth)<=4,'Expanding must restore the previous Library width');

  // Task 2: media import, replacement and removal through the existing handlers.
  await page.locator('#lib-audio-file').setInputFiles(audio);
  await dock.locator('.filename').filter({hasText:'library-tone.wav'}).waitFor();
  const audioRow=dock.locator('.library-row').filter({hasText:'library-tone.wav'});
  assert.match(await audioRow.locator('.library-row-meta').textContent(),/nhạc/);
  await page.locator('#lib-audio-file').setInputFiles(audioReplacement);
  await dock.locator('.filename').filter({hasText:'library-bgm.wav'}).waitFor();
  assert.equal(await dock.locator('.filename').filter({hasText:'library-tone.wav'}).count(),0,'Replacement must swap the named asset');
  // The audio-mode timeline length follows the attached source (10 s -> 12 s).
  await page.waitForFunction(()=>Number(document.querySelector('#timeline')?.max)>=300);
  await page.locator('#lib-video-file').setInputFiles(backdrop);
  await dock.locator('.filename').filter({hasText:'library-backdrop.mp4'}).waitFor();
  await dock.getByText('Nhạc riêng thay âm thanh gốc của video.').waitFor();
  await dock.getByRole('button',{name:'Gỡ video',exact:true}).click();
  await dock.locator('.filename').filter({hasText:'library-backdrop.mp4'}).waitFor({state:'detached'});

  // Task 9: the Player must not remount and playback must not reset while
  // switching Library categories.
  await page.evaluate(()=>{const node=document.querySelector('.stage > div');node.dataset.libMark='1';window.__libMark=node;});
  await slider.fill('150');
  await page.locator('.play-toggle').click();
  await page.waitForFunction(()=>Number(document.querySelector('#timeline')?.value)>155);
  const playedTo=Number(await slider.inputValue());
  for(const name of ['Lyrics','Templates','Effects','Project','Media'])await category(name);
  assert.equal(await page.evaluate(()=>window.__libMark===document.querySelector('.stage > div')&&document.querySelector('.stage > div')?.isConnected&&document.querySelector('.stage > div')?.dataset.libMark==='1'),true,'Player must not remount when switching Library categories');
  assert.ok(Number(await slider.inputValue())>=playedTo,'Category switches must not reset the playhead');
  assert.match(await page.locator('.play-toggle').textContent(),/Tạm dừng/,'Playback must continue across category switches');
  await page.locator('.play-toggle').click();

  // Task 3: LRC import, single lyric state, cue selection, sections, plain text.
  await category('Lyrics');
  await page.locator('#lib-lrc-file').setInputFiles(lrcFile);
  assert.equal(await dock.locator('.library-cue').count(),3);
  assert.equal(await dock.locator('.library-header .subtle').textContent(),'3 dòng');
  assert.match(await page.locator('#lyrics').inputValue(),/Dòng một/,'The Inspector textarea must reflect the Library import — one lyric state');
  await dock.locator('.library-cue').nth(1).click();
  assert.equal(await dock.locator('.library-cue').nth(1).getAttribute('aria-current'),'true');
  await category('Templates');
  await category('Lyrics');
  assert.equal(await dock.locator('.library-cue').nth(1).getAttribute('aria-current'),'true','Selected cue must survive category switches');
  await dock.getByRole('checkbox',{name:'Hiện thanh Verse/Chorus trong video'}).check();
  await dock.getByRole('button',{name:'Thêm đoạn tại playhead',exact:true}).click();
  const marks=dock.locator('ul[aria-label="Mốc đoạn nhạc"] > *');
  await marks.first().waitFor();
  const markLabel=/^Verse · (\d+\.\d\d)s/.exec((await marks.first().getByRole('button').first().textContent())??'');
  assert.ok(markLabel,`Section marker must be labelled Verse: ${await marks.first().textContent()}`);
  await marks.first().getByRole('button').first().click();
  assert.ok(Math.abs(Number(await slider.inputValue())-Number(markLabel[1])*30)<=1,'Section marker must seek to its start');
  await marks.first().getByRole('button',{name:/^Xóa Verse/}).click();
  await page.waitForFunction(()=>document.querySelectorAll('ul[aria-label="Mốc đoạn nhạc"] > *').length===0);
  await dock.getByRole('checkbox',{name:'Hiện thanh Verse/Chorus trong video'}).uncheck();
  await dock.locator('#lib-lyrics').fill('[00:00.50]Chorus một\n[00:02.50]Chorus hai');
  await dock.getByRole('button',{name:'Áp dụng lời',exact:true}).click();
  assert.equal(await dock.locator('.library-cue').count(),2);
  assert.equal(await dock.locator('.library-cue-text').first().textContent(),'Chorus một');

  // Task 4: templates apply through the existing V1 preset semantics; Web Match
  // stays a visibly separate rendering strategy.
  await category('Templates');
  const cards=dock.locator('.library-template-card');
  assert.equal(await cards.count(),6);
  assert.equal(await cards.locator('iframe').count(),0,'Template cards must not mount live players');
  assert.equal(await dock.locator('.library-template-card[data-strategy="web-match"]').count(),1);
  assert.equal(await dock.locator('.library-template-strategy').filter({hasText:'Web Match'}).count(),1);
  assert.equal(await dock.locator('.library-template-strategy').filter({hasText:'Native'}).count(),5);
  const card=name=>dock.locator('.library-template-card').filter({hasText:name});
  const apply=name=>card(name).getByRole('button',{name:/^(Áp dụng|Đang dùng)$/});
  assert.equal(await apply('Whisper').getAttribute('aria-pressed'),'true','Fresh Studio defaults to Whisper');
  await apply('Classic').click();
  assert.equal(await apply('Classic').getAttribute('aria-pressed'),'true');
  assert.equal(await apply('Whisper').getAttribute('aria-pressed'),'false');
  // The Inspector template select lives in the Hiệu ứng tab; open it to verify
  // the library apply drives the same V2 template state.
  await page.locator('.inspector-tabs').getByRole('tab',{name:'Hiệu ứng',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:/Mẫu kiểu chữ/}).inputValue(),'classic','Template apply must drive the same V2 template state as the Inspector');
  await apply('Web Match').click();
  assert.equal(await apply('Web Match').getAttribute('aria-pressed'),'true');
  assert.equal(await apply('Classic').getAttribute('aria-pressed'),'false');
  await page.frameLocator('iframe[data-web-match]').locator('html[data-web-match-frame]').waitFor({timeout:15_000});
  // V2 gating: Web Match disables native typed effects but keeps timeline
  // backgrounds (strategy-independent), unlike V1 which disabled backgrounds too.
  await category('Effects');
  await dock.getByText('Web Match không áp dụng hiệu ứng chữ native.').waitFor();
  assert.equal(await dock.getByRole('button',{name:'Thêm tại vị trí phát'}).first().isDisabled(),false);
  await category('Templates');
  await apply('Classic').click();
  await page.locator('iframe[data-web-match]').waitFor({state:'detached'});
  assert.equal(await apply('Classic').getAttribute('aria-pressed'),'true');

  // Task 5: the V2 catalog is read-only discovery — never a fake Apply.
  await category('Effects');
  const groups=dock.locator('.library-effect-group');
  assert.equal(await groups.count(),7);
  assert.deepEqual(await groups.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-group-id'))),['stage','entrance','hook','exit','wordAnim','continuous','background']);
  for(const id of ['stage','entrance','hook','exit','wordAnim','continuous']){
    assert.ok(await dock.locator(`.library-effect-group[data-group-id="${id}"] .library-effect`).count()>0,`Catalog group ${id} must list entries`);
  }
  const previews=dock.locator('.library-effect');
  const previewCount=await previews.count();
  assert.ok(previewCount>0);
  // V2 runtime activation: catalog entries now offer a real project-scoped Apply
  // action (typedEffects.apply) instead of the preview-only chip.
  assert.equal(await previews.locator('.chip-preview').count(),0,'Preview-only chips are replaced by real Apply actions once V2 runtime is active');
  assert.equal(await dock.locator('.library-effect button').count(),previewCount,'Every catalog entry must offer its Apply action');
  const applyNames=await dock.locator('.library-effect button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
  assert.ok(applyNames.every(name=>name!==null&&/^Áp dụng .+ cho project$/.test(name)),`Catalog Apply actions target the project scope: ${applyNames.join(', ')}`);
  assert.equal(new Set(applyNames).size,previewCount,'Catalog Apply actions must be unique per entry');
  assert.ok(await dock.locator('.library-effect[data-hook]').count()>=1);
  assert.equal(await dock.locator('.chip-hook').first().textContent(),'Hook');
  assert.ok(await dock.locator('.chip').filter({hasText:'Chỉ chạy'}).count()>0,'Compatibility restrictions must be surfaced');
  // Timed background effects stay functional: insert at the playhead, seek, remove.
  const inserts=dock.locator('.library-row.library-effect-insert');
  assert.equal(await inserts.count(),2);
  await slider.fill('100');
  await inserts.first().getByRole('button',{name:'Thêm tại vị trí phát',exact:true}).click();
  const bgRows=dock.locator('ul[aria-label="Đoạn hiệu ứng nền trên timeline"] > *');
  await bgRows.first().waitFor();
  assert.equal(await bgRows.count(),1);
  assert.equal(await bgRows.first().locator('.filename').textContent(),'Tối nền');
  await slider.fill('200');
  await bgRows.first().getByRole('button',{name:'Tua tới',exact:true}).click();
  assert.equal(await slider.inputValue(),'100');
  await bgRows.first().getByRole('button',{name:'Gỡ',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('ul[aria-label="Đoạn hiệu ứng nền trên timeline"] > *').length===0);

  // Task 2: video-track clips — import, relink affordance, removal, attachment.
  await page.getByRole('button',{name:'Project video mới',exact:true}).click();
  await category('Media');
  await page.locator('#lib-clips-file').waitFor();
  await page.locator('#lib-clips-file').setInputFiles(clips);
  await page.waitForFunction(()=>document.querySelectorAll('ul[aria-label="Clip video"] > *').length===2);
  const clipRows=dock.locator('ul[aria-label="Clip video"] > *');
  assert.match(await clipRows.first().textContent(),/clip-a\.mp4/);
  assert.equal(await clipRows.first().locator('label.filebutton').filter({hasText:'Chọn lại'}).count(),1,'Each clip must expose a relink affordance');
  await dock.getByText(/2 clip/).first().waitFor();
  await clipRows.first().getByRole('button',{name:'Gỡ',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('ul[aria-label="Clip video"] > *').length===1);
  assert.match(await clipRows.first().textContent(),/clip-b\.mp4/);
  await category('Lyrics');
  await dock.locator('#lib-lyrics').fill('Gắn lời vào clip');
  await dock.getByRole('button',{name:'Áp dụng lời',exact:true}).click();
  assert.equal(await dock.locator('.library-cue').count(),1);
  await category('Media');
  await dock.getByRole('button',{name:'Gắn vào clip',exact:true}).click();
  await dock.getByRole('button',{name:'Đưa về lời theo nhạc',exact:true}).waitFor();

  // Task 6: project export/import, layout reset, missing-media indicators, restart.
  await category('Project');
  await dock.locator('.library-project-actions').waitFor();
  const downloading=page.waitForEvent('download');
  await dock.getByRole('button',{name:'Lưu project',exact:true}).click();
  const json=JSON.parse(await readFile(await (await downloading).path(),'utf8'));
  assert.equal(json.version,2,'V2 export is the current canonical project format');
  assert.equal(json.cues.length,1);
  assert.equal(json.videoTrack.length,1);
  await dock.getByRole('button',{name:'Đặt lại bố cục',exact:true}).click();
  await nav.waitFor();
  await page.locator('#lib-project-file').setInputFiles({name:'missing-project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(missingProject))});
  await page.getByText('Đã nạp missing-project.json',{exact:false}).waitFor();
  await dock.getByText('Thiếu media: nhạc (missing-song.mp3).').waitFor();
  await category('Media');
  await dock.locator('.hint').filter({hasText:'Thiếu nhạc: missing-song.mp3'}).waitFor();
  await dock.getByRole('button',{name:'Bỏ nhạc thiếu',exact:true}).click();
  await dock.locator('.hint').filter({hasText:'Thiếu nhạc:'}).waitFor({state:'detached'});
  await category('Project');
  await dock.locator('.error').filter({hasText:'Thiếu media:'}).waitFor({state:'detached'});
  await dock.getByRole('button',{name:'Bắt đầu lại',exact:true}).click();
  await category('Lyrics');
  assert.match(await dock.locator('.library-cue-text').first().textContent(),/Một nhịp thở/,'Restart must return to the demo session');
  await category('Media');
  await page.locator('#lib-video-file').waitFor();
  assert.equal(await page.locator('#lib-clips-file').count(),0);

  // Task 8: mobile stacked layout — dock usable, 44px targets, no overflow.
  await page.setViewportSize({width:375,height:812});
  await page.waitForFunction(()=>document.querySelector('main.workspace')?.getAttribute('data-layout')==='stacked');
  await dock.waitFor();
  assert.equal(await page.getByRole('button',{name:'Thu gọn thư viện'}).count(),0,'Mobile must not offer the desktop rail collapse');
  const triggerHeights=await nav.getByRole('tab').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
  assert.ok(triggerHeights.every(h=>h>=44),`Mobile category targets must be >=44px: ${triggerHeights}`);
  let overflow=await page.evaluate(()=>({sw:document.documentElement.scrollWidth,iw:window.innerWidth}));
  assert.ok(overflow.sw<=overflow.iw+1,`No horizontal overflow at 375px: ${JSON.stringify(overflow)}`);
  for(const [name,id] of [['Media','media'],['Lyrics','lyrics'],['Templates','templates'],['Effects','effects'],['Project','project']]){
    await category(name);
    await page.screenshot({path:join(shotsDir,`library-mobile-${id}.png`)});
  }
  await page.setViewportSize({width:320,height:740});
  await page.waitForTimeout(300);
  overflow=await page.evaluate(()=>({sw:document.documentElement.scrollWidth,iw:window.innerWidth}));
  assert.ok(overflow.sw<=overflow.iw+1,`No horizontal overflow at 320px: ${JSON.stringify(overflow)}`);
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(()=>document.querySelector('main.workspace')?.getAttribute('data-layout')==='panels');
  for(const [name,id] of [['Media','media'],['Lyrics','lyrics'],['Templates','templates'],['Effects','effects'],['Project','project']]){
    await category(name);
    await page.screenshot({path:join(shotsDir,`library-desktop-${id}.png`)});
  }

  assert.deepEqual(errors,[]);
  console.log(`Library dock verified: navigation, collapse, media/lyrics/template/effects/project flows, Player stability and mobile layout. Screenshots: ${shotsDir}`);
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(scratch,{recursive:true,force:true});
}