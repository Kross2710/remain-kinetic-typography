// P2.1: cinematic presets stay opacity-only in the real Scene and in renderStill.
// Run from remotion/: node studio/test/p2-motion-live.mjs [evidence-dir]
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {openBrowser,renderStill,selectComposition} from '@remotion/renderer';
import {PRESETS} from '../effects.mjs';
import {cueFade} from '../cue-fade.mjs';
import {webEntry} from '../shared-motion.mjs';

const evidence=process.argv[2] ?? '/Users/hungvu/p2-remediation-c2ea5d9-evidence/motion';
process.env.P1_EVIDENCE_DIR=evidence;
await mkdir(evidence,{recursive:true});
const {startSceneBrowser}=await import('./p1-browser.mjs');

const motion={enter:true,wipe:true,ink:true,drift:true,flow:true};
const cueMotion={enter:true,wipe:true,ink:true,drift:true};
const words=[{text:'hello',start:0,emphasis:true},{text:'world',start:.2}];
const line={text:'hello world',start:0,words,hook:true,motion:cueMotion};
const plainLine={text:'hello world',start:0,words,hook:true};
const project=(effect,cues=[plainLine])=>({width:1280,height:720,durationInFrames:90,effect,cues});
const withMotion=preset=>({...PRESETS[preset],motion:{...motion}});
const frame=12;
const early=3;
const fadeAt=(f)=>cueFade(f/30,3,PRESETS.hk97.entry,PRESETS.hk97.exit).opacity;

function inkBox(path,width,height){
  const rgb=execFileSync('ffmpeg',['-v','error','-i',path,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:width*height*3+65536});
  assert.equal(rgb.length,width*height*3,path);
  let left=width,top=height,right=-1,bottom=-1,pixels=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*3;
    if(rgb[i]>170 && rgb[i+1]>140 && rgb[i+2]>30){
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);pixels++;
    }
  }
  assert.ok(pixels>15,`${path}: glyph ink must be visible`);
  return {left,top,right,bottom,pixels};
}
function deltaPixels(a,b){
  return Math.max(Math.abs(a.left-b.left),Math.abs(a.right-b.right),Math.abs(a.top-b.top),Math.abs(a.bottom-b.bottom));
}
function normalizedDelta(a,aw,ah,b,bw,bh){
  const box=(item,width,height)=>({left:item.left/width,top:item.top/height,right:(item.right+1)/width,bottom:(item.bottom+1)/height});
  const x=box(a,aw,ah),y=box(b,bw,bh);
  return Math.max(...['left','top','right','bottom'].map(key=>Math.abs(x[key]-y[key])));
}

const app=await startSceneBrowser();
const report={frames:[],stills:[],previewExport:[]};
let renderBrowser,workspace,closed=false;
async function closeApp(){if(closed)return;closed=true;await app.close();}
try{
  const paint=()=>app.page.locator('[data-lyric-preset]').evaluate(el=>{
    const nodes=[el,...el.querySelectorAll('*')];
    return {
      preset:el.getAttribute('data-lyric-preset'),
      sharedEntry:el.getAttribute('data-shared-entry'),
      drift:el.getAttribute('data-motion-drift'),
      opacity:el.style.opacity,
      transform:el.style.transform,
      filter:el.style.filter,
      alignSelf:el.style.alignSelf,
      marginBottom:el.style.marginBottom,
      letterSpacing:el.style.letterSpacing,
      textShadow:el.style.textShadow,
      computedTransform:getComputedStyle(el).transform,
      computedFilter:getComputedStyle(el).filter,
      parentTransform:getComputedStyle(el.parentElement).transform,
      top:el.getBoundingClientRect().top,
      wipes:el.querySelectorAll('[data-motion-wipe]').length,
      inks:el.querySelectorAll('[data-motion-ink]').length,
      glyphs:el.querySelectorAll('[data-shared-glyph]').length,
      letters:el.querySelectorAll('[data-whisper-letter]').length,
      flows:document.querySelectorAll('[data-shared-flow]').length,
      outgoing:document.querySelectorAll('[data-outgoing-lyric]').length,
      dirty:nodes.filter(node=>node.style.transform||node.style.filter).map(node=>({transform:node.style.transform,filter:node.style.filter})),
      weights:[...el.querySelectorAll('[data-word-emphasis]')].map(node=>node.style.fontWeight),
      colors:[...el.querySelectorAll('[data-word-active]')].map(node=>node.style.color),
    };
  });
  function assertStill(sample,label){
    assert.equal(sample.sharedEntry,null,label);
    assert.equal(sample.drift,null,label);
    assert.equal(sample.wipes,0,label);
    assert.equal(sample.inks,0,label);
    assert.equal(sample.glyphs,0,label);
    assert.equal(sample.letters,0,label);
    assert.equal(sample.outgoing,0,label);
    assert.equal(sample.transform,'',label);
    assert.equal(sample.filter,'',label);
    assert.equal(sample.textShadow,'',label);
    assert.equal(sample.computedTransform,'none',label);
    assert.equal(sample.computedFilter,'none',label);
    assert.deepEqual(sample.dirty,[],label);
    assert.deepEqual(sample.weights,[''],label);
    assert.ok(sample.colors.length>0,label);
  }

  for(const preset of ['hk97','indie-rnb']){
    await app.show(project(withMotion(preset),[line]),early);
    const entering=await paint();
    assertStill(entering,`${preset} entry`);
    assert.equal(entering.flows,0,`${preset} must not keep lyric-column motion`);
    assert.ok(Math.abs(Number(entering.opacity)-fadeAt(early))<1e-6,`${preset} opacity ${entering.opacity} is not the cue fade`);
    assert.notEqual(Number(entering.opacity),webEntry(early/30).opacity);
    assert.equal(entering.alignSelf,preset==='hk97'?'end':'');
    assert.equal(entering.marginBottom,preset==='hk97'?'58px':'');
    assert.equal(entering.letterSpacing,'0px');
    await app.show(project(withMotion(preset),[line]),frame);
    const settled=await paint();
    assertStill(settled,`${preset} settled`);
    assert.equal(Number(settled.opacity),1,`${preset} is fully opaque once its own fade-in ends`);
    report.frames.push({preset,entering,settled});
  }

  const enterLine={text:'hello world',start:0,words,motion:{enter:true,wipe:true,drift:true}};
  const classicEnter=project({...PRESETS.classic,motion:{enter:true,wipe:true,drift:true,flow:true}},[enterLine]);
  await app.show(classicEnter,frame);
  const classic=await paint();
  assert.equal(classic.sharedEntry,'true','Classic must keep shared enter');
  assert.equal(classic.flows,1,'Classic must keep lyric-column motion');
  assert.ok(classic.wipes>0,'Classic must keep karaoke wipe');
  assert.ok(classic.dirty.some(item=>item.transform.includes('scale')&&item.filter.startsWith('blur')),'Classic entry must still translate, scale, and blur');
  assert.ok(classic.weights.includes('700'),'Classic emphasis weight stays available');
  assert.ok(Number(classic.opacity)<0.95 && Number(classic.opacity)>0.2,`Classic shared enter opacity ${classic.opacity}`);

  await app.show(project(withMotion('hk97'),[line]),frame);
  assertStill(await paint(),'switching back to HK97');
  await app.show(classicEnter,frame);
  assert.equal((await paint()).sharedEntry,'true','switching back to Classic restores shared enter');

  const overridden={...line,effect:PRESETS.hk97};
  await app.show(project(withMotion('classic'),[overridden]),frame);
  const lineOverride=await paint();
  assert.equal(lineOverride.preset,'hk97');
  assertStill(lineOverride,'cinematic line override');
  assert.equal(lineOverride.flows,1,'project flow remains when only the active line is cinematic');
  assert.equal(lineOverride.parentTransform,'none','flow offset is not a per-glyph transform');

  const corners=[{x:.16,y:.18},{x:.84,y:.29},{x:.88,y:.49},{x:.12,y:.42}];
  await app.show(project(withMotion('hk97'),[{...line,perspective:{corners,aspect:'wide'}}]),frame);
  const angled=await paint();
  assertStill(angled,'perspective HK97');
  assert.match(angled.parentTransform,/^matrix3d\(/,'perspective transform stays on the wrapper');
  assert.equal(angled.marginBottom,'58px','bottom placement style stays with perspective');
  assert.ok(Math.abs(angled.top-report.frames[0].settled.top)>20,'perspective still moves the lyric');

  const previewPath=join(evidence,'hk97-motion-preview.png');
  await app.show(project(withMotion('hk97'),[line]),frame);
  await app.page.locator('#p1-canvas').screenshot({path:previewPath});
  const previewInk=inkBox(previewPath,640,360);

  await closeApp();
  workspace=await mkdtemp(join(tmpdir(),'remain-p2-motion-'));
  const serveUrl=await bundle({entryPoint:fileURLToPath(new URL('../render-entry.tsx',import.meta.url)),outDir:join(workspace,'bundle')});
  renderBrowser=await openBrowser('chrome',{browserExecutable:app.browserExecutable});
  async function still(effect,cues,name,at=frame){
    const inputProps={project:project(effect,cues),audioSrc:null,videoSrc:null};
    const composition=await selectComposition({serveUrl,id:'StudioClip',inputProps,puppeteerInstance:renderBrowser});
    assert.equal(composition.width,1280);
    assert.equal(composition.height,720);
    const output=join(evidence,`${name}.png`);
    await renderStill({serveUrl,composition,inputProps,frame:at,output,imageFormat:'png',puppeteerInstance:renderBrowser});
    const box=inkBox(output,1280,720);
    report.stills.push({name,at,box});
    return box;
  }
  const hk97Plain=await still(PRESETS.hk97,[plainLine],'hk97-plain');
  const hk97Motion=await still(withMotion('hk97'),[line],'hk97-motion');
  const indiePlain=await still(PRESETS['indie-rnb'],[plainLine],'indie-plain');
  const indieMotion=await still(withMotion('indie-rnb'),[line],'indie-motion');
  const classicPlain=await still(PRESETS.classic,[plainLine],'classic-plain',30);
  const classicMotion=await still({...PRESETS.classic,motion:{enter:true,wipe:true,drift:true}},[plainLine],'classic-motion',30);
  const lineMotion=await still({...PRESETS.classic,motion:{...cueMotion}},[overridden],'hk97-line-override');
  for(const [name,left,right] of [
    ['hk97',hk97Plain,hk97Motion],
    ['indie-rnb',indiePlain,indieMotion],
    ['line override',hk97Plain,lineMotion],
  ]){
    const delta=deltaPixels(left,right);
    assert.ok(delta<=2,`${name} rendered ink moved by ${delta}px when shared motion was enabled`);
  }
  const classicDelta=deltaPixels(classicPlain,classicMotion);
  assert.ok(classicDelta>=8,`classic control must show entry motion in the rendered frame, moved ${classicDelta}px`);
  const previewDelta=normalizedDelta(previewInk,640,360,hk97Motion,1280,720);
  report.previewExport.push({previewDelta,classicDelta});
  assert.ok(previewDelta<=0.004,`HK97 preview/export ink delta ${previewDelta}`);
  await writeFile(join(evidence,'motion.json'),JSON.stringify(report,null,2));
  console.log(`PASS cinematic opacity isolation. Classic rendered ink moved ${classicDelta}px; HK97 preview/export delta ${previewDelta}. Evidence: ${evidence}`);
}finally{
  try{await renderBrowser?.close({silent:true});}catch{/* already closed */}
  try{await closeApp();}catch{/* already closed */}
  if(workspace)await rm(workspace,{recursive:true,force:true});
}
