// Required/missing/corrupt font regression against real Remotion renders.
// Only mutate a disposable BUNDLE, never the source TTFs or user data.
// Run: node studio/test/p1-font-failures-live.mjs [evidence-dir]
import assert from 'node:assert/strict';
import {bundle} from '@remotion/bundler';
import {ensureBrowser,renderMedia,selectComposition} from '@remotion/renderer';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdtemp,mkdir,readdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {PRESETS} from '../effects.mjs';
const output=process.argv[2] ?? await mkdtemp(join(tmpdir(),'remain-p1-font-evidence-'));
await mkdir(output,{recursive:true});
const scratch=await mkdtemp(join(tmpdir(),'remain-p1-font-bundle-'));
try{
  const entry=fileURLToPath(new URL('../render-entry.tsx',import.meta.url));
  const browserExecutable=(await ensureBrowser()).path;
  const serveUrl=await bundle({entryPoint:entry,outDir:join(scratch,'bundle')});
  const files=await readdir(serveUrl,{recursive:true});
  const fonts=[];
  for(const relative of files){
    if(relative.endsWith('.ttf')){
      const path=join(serveUrl,relative),bytes=await readFile(path);
      fonts.push({path,bytes});
    }
  }
  assert.equal(fonts.filter(f=>[375760,469436].includes(f.bytes.length)).length,2,'both cinematic fonts are emitted');
  const required={hk97:{size:375760,name:'HK97 Serif'},'indie-rnb':{size:469436,name:'Cormorant Garamond'}};
  const results=[];
  for(const [fontPreset,{size,name}] of Object.entries(required)){
    const font=fonts.find(f=>f.bytes.length===size);
    assert.ok(font,`${name} emitted TTF`);
    for(const mode of ['missing','corrupt']){
      if(mode==='missing')await rm(font.path);
      else await writeFile(font.path,'invalid-ttf-regression-fixture');
      try{
        const cases=[
          {label:'hk97',preset:'hk97',override:false},
          {label:'indie-rnb',preset:'indie-rnb',override:false},
          {label:`${fontPreset}-fully-overridden`,preset:fontPreset,override:true},
        ];
        for(const {label,preset,override} of cases){
          const other=preset==='hk97'?'indie-rnb':'hk97';
          const project={width:720,height:1280,durationInFrames:30,effect:PRESETS[preset],cues:[{text:'Ừ',start:0,words:[{text:'Ừ',start:0}],...(override?{effect:PRESETS[other]}:{})}]};
          const inputProps={project,audioSrc:null,videoSrc:null};
          let error=null;
          try{
            const composition=await selectComposition({serveUrl,id:'StudioClip',inputProps,browserExecutable});
            await renderMedia({serveUrl,composition,inputProps,browserExecutable,outputLocation:join(output,`${fontPreset}-${mode}-${label}.mp4`),codec:'h264',concurrency:1,frameRange:[15,16],logLevel:'error'});
          }catch(e){error=e.message;}
          const shouldFail=preset===fontPreset&&!override;
          assert.equal(Boolean(error),shouldFail,`${mode} ${name}, preset ${preset}: ${error}`);
          if(shouldFail)assert.ok(error.includes(`Could not load bundled font "${name}"`),error);
          results.push({font:name,mode,preset:label,expectedFailure:shouldFail,error,pass:true});
          console.log(`PASS ${mode} ${name}: ${label} ${shouldFail?'fails clearly':'renders with unused font unavailable'}`);
        }
      }finally{await writeFile(font.path,font.bytes);}
    }
  }
  await writeFile(join(output,'font-failures.json'),JSON.stringify({pass:results.length,fail:0,results},null,2));
  console.log(`PASS ${results.length}/12 font failure cases; source TTFs untouched. Evidence: ${output}`);
}finally{await rm(scratch,{recursive:true,force:true});}
