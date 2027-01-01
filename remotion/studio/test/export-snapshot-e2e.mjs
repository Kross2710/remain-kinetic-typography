import assert from 'node:assert/strict';
import {startStudioServer} from '../server.mjs';
import {launchBrowser, openSeedPage, waitBootstrap} from './v2-session-fixture.mjs';

const server = await startStudioServer({port:0, bindHost:'127.0.0.1', dev:true});
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await launchBrowser();
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const renders = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/render**', route => {
    const request = route.request();
    renders.push(`${request.method()} ${request.url()}`);
    // B.3: GET status for a stored job id settles deterministically as the real
    // server's unknown-job 404; anything else (a POST would mean re-submission)
    // stays hard-aborted so the assertion catches it.
    if (request.method() === 'GET' && /\/api\/render\/jobs\/[^/]+$/.test(new URL(request.url()).pathname)) {
      return route.fulfill({status: 404, contentType: 'application/json',
        body: JSON.stringify({error: 'That render job no longer exists.'})});
    }
    return route.abort();
  });
  await openSeedPage(page, origin);
  const captured = await page.evaluate(async () => {
    const {prepareExportSnapshot, buildRenderRequest} = await import('/export-snapshot.mjs');
    const {createEditorV2, toProjectV2} = await import('/editor-v2.mjs');
    const {cloneTemplateStyle} = await import('/style-templates.mjs');
    const project = toProjectV2(createEditorV2({version:2, width:720, height:1280,
      durationInFrames:600, style:cloneTemplateStyle('classic'), cues:[]}));
    const sessionContent = Symbol();
    const picker = new DataTransfer();
    picker.items.add(new File(['old'], 'same.wav'));
    const blob = picker.files[0];
    const src = URL.createObjectURL(blob);
    const bindings = {project, sessionContent, committedGeneration:1, sources:{},
      audio:{blob, name:blob.name, version:'a'}};
    const snapshot = prepareExportSnapshot({project, sessionContent, bindings,
      projectGeneration:1, pendingFileReads:0});
    URL.revokeObjectURL(src);
    picker.clearData();
    bindings.audio = {blob:new File(['new'], 'same.wav'), name:'same.wav', version:'b'};
    const form = buildRenderRequest(snapshot);
    return [snapshot.attachments.audio.blob === blob, await form.get('audio').text(),
      JSON.parse(form.get('project')).durationInFrames];
  });
  assert.deepEqual(captured, [true, 'old', 600]);
  console.log('PASS browser File survives URL revocation and same-name replacement');
  const key = 'remain-studio-v2-job-id';
  await page.evaluate(key => sessionStorage.setItem(key, 'stale-b1'), key);
  await page.goto(origin);
  await waitBootstrap(page, 'ready');
  // 6A.3-B.2: the MP4 capability is live — the deferral hint is replaced by the
  // real export trigger. B.3: the seeded valid id reattaches after READY — one
  // status poll (404 here), never a POST — and the spent id is forgotten.
  await page.waitForFunction(() => !!document.querySelector('footer [role="alert"]'), null, {timeout: 12000});
  assert.equal(await page.locator('footer [role="alert"]').textContent().then(t => t.includes('Render đã mất vì Studio khởi động lại')), true,
    'the 404 reattachment must surface the restart-loss notice');
  await page.locator('.topbar').getByRole('button',{name:'Xuất MP4',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Xuất MP4/i}).count(), 1);
  const library = page.locator('.library');
  await library.getByRole('tab',{name:'Project',exact:true}).click();
  const download = page.waitForEvent('download');
  await library.getByRole('button',{name:'Lưu project',exact:true}).click();
  assert.equal((await download).suggestedFilename(), 'remain-studio-project-v2.json');
  await page.reload();
  await waitBootstrap(page, 'ready');
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null,
    'the spent job id must stay forgotten across reload');
  assert.equal(await page.locator('[role="dialog"], .render-progress').count(), 0);
  assert.deepEqual(renders, ['GET ' + origin + '/api/render/jobs/stale-b1'],
    'reattachment issues exactly one status poll and zero POST /api/render');
  assert.deepEqual(errors, []);
  console.log('PASS 24 bootstrap, JSON save, reload, restoration reattach, zero POST render requests');
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
