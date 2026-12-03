import assert from 'node:assert/strict';
import {createServer as createHttpServer} from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

export const evidenceDir=process.env.P1_EVIDENCE_DIR ?? '/home/kross/.hermes/cache/scratch/fonts/p1-evidence';
export async function saveJson(name,value){
  await mkdir(evidenceDir,{recursive:true});
  await writeFile(join(evidenceDir,name),JSON.stringify(value,null,2)+'\n');
}
export async function startSceneBrowser(){
  await mkdir(evidenceDir,{recursive:true});
  const browserExecutable=(await ensureBrowser()).path;
  const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,esbuild:{jsx:'automatic'},
    cacheDir:fileURLToPath(new URL('../../node_modules/.vite-p1-evidence-test',import.meta.url)),
    optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','remotion','@remotion/player']},
    server:{middlewareMode:true,hmr:false},plugins:[{name:'p1-fixture',configureServer(server){
      server.middlewares.use('/fixture',(_req,res)=>{
        res.setHeader('Content-Type','text/html');
        res.end('<!doctype html><style>body{margin:0}</style><div id="root"></div><script type="module" src="/test/p1-scene-fixture.tsx"></script>');
      });
    }}],
  });
  const http=createHttpServer(vite.middlewares);
  let browser;
  const close=async()=>{
    try {await browser?.close();} finally {
      await vite.close();
      http.closeAllConnections();
      await new Promise(resolve=>http.close(resolve));
    }
  };
  try {
    await new Promise((resolve,reject)=>http.once('error',reject).listen(0,'127.0.0.1',resolve));
    browser=await chromium.launch({executablePath:browserExecutable,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:1100,height:1100},deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(`http://127.0.0.1:${http.address().port}/fixture`);
    await page.waitForFunction(()=>typeof window.show==='function');
    const show=async(project,frame=57,picking=false)=>{
      await page.evaluate(args=>window.show(...args),[project,frame,picking]);
      await page.locator('[data-lyric-preset] [data-word-active]').first().waitFor();
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.getByRole('alert').count(),0,'real Scene must not report font failure');
      assert.deepEqual(errors,[],'no browser runtime errors');
    };
    return {page,show,close,browserExecutable,errors};
  } catch(error){await close();throw error;}
}
