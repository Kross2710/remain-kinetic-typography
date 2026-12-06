// Each target glyph is alone in an actual Scene lyric node, not a synthetic font probe.
// FONTTOOLS_PYTHON=<python with fontTools> node studio/test/verify-glyphs.mjs
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {PRESETS} from '../effects.mjs';
import {evidenceDir,saveJson,startSceneBrowser} from './p1-browser.mjs';

const report={glyphs:[...'ỪờệừƠ'],cases:[],network:[]};
const files=['cormorant-garamond-medium-italic.ttf','liberation-serif-italic.ttf'];
const fontPath=name=>fileURLToPath(new URL(`../assets/fonts/${name}`,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const before=Object.fromEntries(await Promise.all(files.map(async name=>[name,hash(await readFile(fontPath(name)))])));
let app;
try {
  const cmap=JSON.parse(execFileSync(process.env.FONTTOOLS_PYTHON ?? 'python3',[fileURLToPath(new URL('./p1-font-cmap.py',import.meta.url))],{encoding:'utf8'}));
  await saveJson('font-cmap.json',cmap);
  app=await startSceneBrowser();
  const pending=[];
  app.page.on('response',response=>{
    if(!files.some(file=>response.url().includes(file)))return;
    pending.push((async()=>{
      const bytes=await response.body();
      report.network.push({url:response.url(),status:response.status(),resourceType:response.request().resourceType(),bytes:bytes.length,sha256:hash(bytes)});
    })());
  });
  const cdp=await app.page.context().newCDPSession(app.page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  for(const [preset,filename,family] of [
    ['hk97','liberation-serif-italic.ttf','HK97 Serif'],
    ['indie-rnb','cormorant-garamond-medium-italic.ttf','Cormorant Garamond'],
  ])for(const glyph of report.glyphs){
    const project={width:1920,height:1080,durationInFrames:120,effect:PRESETS[preset],cues:[{text:glyph,start:0,words:[{text:glyph,start:0}]}]};
    await app.show(project,57,true);
    assert.equal(await app.page.locator('[data-lyric-preset] [data-word-active]').count(),1);
    assert.equal(await app.page.locator('[data-word-active]').textContent(),glyph,'isolated real Scene glyph, not a mixed-script line');
    const {root}=await cdp.send('DOM.getDocument',{depth:-1});
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-lyric-preset] [data-word-active]'});
    assert.ok(nodeId);
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
    const expected=cmap.fonts.find(row=>row.file.endsWith(filename));
    const result={preset,glyph,codepoint:`U+${glyph.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')}`,fonts,expectedPostScriptName:expected.postScriptName};
    report.cases.push(result);
    assert.equal(fonts.length,1,`${preset} ${glyph}: exactly one resolved font`);
    for(const font of fonts){
      assert.equal(font.isCustomFont,true,`${preset} ${glyph}: no system fallback permitted`);
      assert.equal(font.postScriptName,expected.postScriptName,`${preset} ${glyph}: resolves the bundled font, not merely computed font-family`);
      assert.ok(font.glyphCount>0);
    }
    const parsed=await app.page.evaluate(()=>Array.from(document.fonts).map(f=>({family:f.family,status:f.status,style:f.style,weight:f.weight})));
    assert.ok(parsed.some(f=>f.family===family && f.status==='loaded'));
    result.fontFaceSet=parsed;
    await app.page.locator('#p1-canvas').screenshot({path:join(evidenceDir,`${preset}-glyph-${result.codepoint}.png`)});
    console.log(JSON.stringify(result));
  }
  await Promise.all(pending);
  for(const filename of files){
    const requests=report.network.filter(row=>row.url.includes(filename));
    assert.ok(requests.length>=1,`${filename}: local HTTP font response observed`);
    for(const row of requests){assert.equal(row.status,200);assert.equal(row.resourceType,'font');assert.equal(row.sha256,before[filename]);}
  }
  assert.equal(report.cases.length,10);
  assert.deepEqual(app.errors,[]);
  report.passCounts={isolatedSceneGlyphs:10,customBundledFontResolutions:10,systemFallbacks:0,cmapAndNonemptyOutlineChecks:10};
  report.passed=true;
  console.log('PASS fonts: 10 isolated Scene glyph CDP checks, 10 cmap/outline checks, 2 local font bodies verified by SHA-256, zero system fallback.');
} catch(error){report.passed=false;report.error=error.stack;console.error(error);process.exitCode=1;}
finally {
  const after=Object.fromEntries(await Promise.all(files.map(async name=>[name,hash(await readFile(fontPath(name)))])));
  report.fontHashes={before,after};
  try {assert.deepEqual(after,before,'font files must remain byte-identical during verification');}
  catch(error){report.passed=false;report.error=error.stack;process.exitCode=1;console.error(error);}
  if(app)report.browserExecutable=app.browserExecutable;
  await saveJson('font-platform.json',report);
  await app?.close();
}
