// Real Scene glyph-INK placement vs the production Remotion render entry.
// cd remotion && node studio/test/verify-preview.mjs
// Negative control (must exit 1): node studio/test/verify-preview.mjs --baseline
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {bundle} from '@remotion/bundler';
import {openBrowser,renderStill,selectComposition} from '@remotion/renderer';
import {PRESETS} from '../effects.mjs';
import {evidenceDir,saveJson,startSceneBrowser} from './p1-browser.mjs';

const baseline=process.argv.includes('--baseline');
const reviewFixture=process.argv.includes('--review-fixture');
const frame=reviewFixture?15:57;
const text=reviewFixture?'hello world':'Ừ ờ ệ ừ Ơ';
const dimensions=reviewFixture?[[1280,720],[720,1280]]:[[1920,1080],[1080,1920]];
const tolerance=.004; // <= 4.32 master pixels on the short edge; raster rounding at 1/2 preview scale.
const report={mode:baseline?'baseline-no-stretch':'fixed',frame,text,tolerance,cases:[],failures:[]};
const app=await startSceneBrowser();
let renderBrowser,workspace;
function inkBounds(path,width,height){
  const rgb=execFileSync('ffmpeg',['-v','error','-i',path,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:width*height*3+65536});
  assert.equal(rgb.length,width*height*3);
  let x0=width,y0=height,x1=-1,y1=-1,pixels=0;
  // Both presets have bright warm glyphs; Scene's darkest/brightest backgrounds
  // stay below this threshold. This measures painted ink, NEVER wrapper height.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*3;
    if(rgb[i]>170 && rgb[i+1]>140 && rgb[i+2]>30){
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);pixels++;
    }
  }
  assert.ok(pixels>15,`${path}: actual glyph ink must be visible`);
  return {left:x0/width,top:y0/height,right:(x1+1)/width,bottom:(y1+1)/height,pixels};
}
function maxDelta(a,b){return Math.max(...['left','top','right','bottom'].map(k=>Math.abs(a[k]-b[k])));}
try {
  if(baseline)await app.page.addStyleTag({content:'.studio-preview-lyric {align-self:center !important}'});
  workspace=await mkdtemp(join(evidenceDir,'placement-bundle-'));
  const serveUrl=await bundle({entryPoint:fileURLToPath(new URL('../render-entry.tsx',import.meta.url)),outDir:join(workspace,'bundle')});
  renderBrowser=await openBrowser('chrome',{browserExecutable:app.browserExecutable});
  for(const [width,height] of dimensions)for(const preset of ['hk97','indie-rnb']){
    const name=`${reviewFixture?'review-':''}${preset}-${width}x${height}`;
    const project={width,height,durationInFrames:120,effect:PRESETS[preset],cues:[{text,start:0,words:text.split(' ').map((text,i)=>({text,start:reviewFixture?i*.5:0}))}]};
    const inputProps={project,audioSrc:null,videoSrc:null};
    const composition=await selectComposition({serveUrl,id:'StudioClip',inputProps,puppeteerInstance:renderBrowser});
    assert.equal(composition.width,width);assert.equal(composition.height,height);
    const exportPath=join(evidenceDir,`${name}-export.png`);
    await renderStill({serveUrl,composition,inputProps,frame,output:exportPath,imageFormat:'png',puppeteerInstance:renderBrowser});
    const exported=inkBounds(exportPath,width,height);
    const result={name,project,export:exported,preview:{}};
    for(const picking of [false,true]){
      await app.show(project,frame,picking);
      assert.equal(await app.page.locator('[data-preview-lyric]').count(),picking?1:0);
      const path=join(evidenceDir,`${name}-${baseline?'baseline-':''}picking-${picking?'on':'off'}.png`);
      await app.page.locator('#p1-canvas').screenshot({path});
      const ink=inkBounds(path,width/2,height/2);
      const domGlyphBounds=await app.page.locator('[data-word-active]').evaluateAll(nodes=>{
        const canvas=document.querySelector('#p1-canvas').getBoundingClientRect();
        return nodes.map(node=>{
          const range=document.createRange();range.selectNodeContents(node);
          const r=range.getBoundingClientRect();
          return {glyph:node.textContent,left:(r.left-canvas.left)/canvas.width,top:(r.top-canvas.top)/canvas.height,right:(r.right-canvas.left)/canvas.width,bottom:(r.bottom-canvas.top)/canvas.height};
        });
      });
      const delta=maxDelta(ink,exported);
      result.preview[picking?'on':'off']={ink,domGlyphBounds,deltaToExport:delta};
      if(delta>tolerance)report.failures.push(`${name} picking=${picking}: glyph ink delta ${delta} > ${tolerance}`);
    }
    result.pickingDelta=maxDelta(result.preview.off.ink,result.preview.on.ink);
    if(result.pickingDelta>tolerance)report.failures.push(`${name}: picking changes glyph ink by ${result.pickingDelta}`);
    // Default suite proves regression sensitivity without modifying any shared CSS.
    if(!baseline){
      const control=await app.page.addStyleTag({content:'.studio-preview-lyric {align-self:center !important}'});
      const path=join(evidenceDir,`${name}-negative-control.png`);
      await app.page.locator('#p1-canvas').screenshot({path});
      result.negativeControl={ink:inkBounds(path,width/2,height/2)};
      result.negativeControl.deltaToExport=maxDelta(result.negativeControl.ink,exported);
      if(preset==='hk97')assert.ok(result.negativeControl.deltaToExport>.1,'baseline missing stretch must reproduce HK97 placement regression');
      else assert.ok(result.negativeControl.deltaToExport<=tolerance,'centered Indie R&B is baseline-invariant');
      await control.evaluate(node=>node.remove());
    }
    report.cases.push(result);
    console.log(JSON.stringify({name,pickingDelta:result.pickingDelta,offDelta:result.preview.off.deltaToExport,onDelta:result.preview.on.deltaToExport,negativeDelta:result.negativeControl?.deltaToExport}));
  }
  assert.equal(report.cases.length,4);
  assert.deepEqual(report.failures,[],'preview glyph ink must match the real export with picking OFF and ON');
  report.passed=true;
  report.passCounts={presetAspectCases:4,previewExportComparisons:8,pickingParityComparisons:4,negativeControls:4,realRemotionStills:4};
  console.log('PASS placement: 4 cases, 8 preview/export comparisons, 4 picking comparisons, 4 negative controls, 4 real sequential renderStill exports.');
} catch(error){report.passed=false;report.error=error.stack;console.error(error);process.exitCode=1;}
finally {
  report.browserExecutable=app.browserExecutable;
  await saveJson(`${reviewFixture?'review-':''}${baseline?'placement-baseline.json':'placement.json'}`,report);
  try {await renderBrowser?.close({silent:true});} finally {await app.close();if(workspace)await rm(workspace,{recursive:true,force:true});}
}
