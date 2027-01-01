// From remotion/: node studio/test/task6a3b3-restore-job-e2e.mjs
// Task 6A.3-B.3: native V2 render-job restoration after reload — lifecycle
// coverage (§11 cases 1–14) with deterministic route stubs. The real
// reload-mid-render verification lives in the live script (§10), separate.
import assert from 'node:assert/strict';
import {startStudioServer} from '../server.mjs';
import {launchBrowser, openSeedPage, seedV1, seedV2, waitBootstrap, readSessions} from './v2-session-fixture.mjs';

const JOB_KEY = 'remain-studio-v2-job-id';
const FILE_BODY = Buffer.from('task6a3b3-stub-mp4-body');
const doneState = () => ({status:'done',phase:'done',progress:1,renderedFrames:10,totalFrames:10,etaMs:0,elapsedMs:700});
const runningState = n => ({status:'running',phase:'render',progress:n/10,renderedFrames:n,totalFrames:10,etaMs:1500,elapsedMs:n*70});
const cancelledState = () => ({status:'cancelled',phase:'cancelled',progress:0,renderedFrames:0,totalFrames:10,etaMs:null,elapsedMs:400});
const errorState = message => ({status:'error',phase:'failed',progress:0,renderedFrames:0,totalFrames:10,etaMs:null,elapsedMs:400,
  ...(message ? {error:message} : {})});

// Deterministic render-API stub: POST admits, polls script jobStates arrays,
// cancels mark the id cancelled, /file is atomic single-use. pollGates/cancelGates
// let a case hold one response open (stale-poll / late-cancel scenarios).
function makeStub(page) {
  const stub = {
    posts:[], polls:[], cancels:[], fileRequests:[],
    jobStates:new Map(), pollCounts:new Map(), cancelled:new Set(), fileClaims:new Set(),
    pollGates:new Map(), cancelGates:new Map(), nextPost:null, pendingScript:null, fileBody:FILE_BODY,
    calls() { return this.posts.length+this.polls.length+this.cancels.length+this.fileRequests.length; },
  };
  page.route(url => url.pathname.startsWith('/api/render'), async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const json = (status,body) => route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if (request.method()==='POST' && pathname==='/api/render') {
      const jobId = `job-${stub.posts.length+1}`;
      stub.posts.push({jobId});
      const scripted = stub.nextPost;
      stub.nextPost = null;
      if (scripted) return json(scripted.status,scripted.body);
      stub.jobStates.set(jobId,stub.pendingScript ?? [doneState()]);
      stub.pendingScript = null;
      return json(202,{jobId});
    }
    const cancel = /^\/api\/render\/jobs\/([^/]+)\/cancel$/.exec(pathname);
    if (request.method()==='POST' && cancel) {
      stub.cancels.push(cancel[1]);
      const gate = stub.cancelGates.get(cancel[1]);
      if (gate) {
        stub.cancelGates.delete(cancel[1]);
        await gate.gate;
        return json(gate.status,gate.body);
      }
      stub.cancelled.add(cancel[1]);
      return json(200,{id:cancel[1],status:'cancelling'});
    }
    const file = /^\/api\/render\/jobs\/([^/]+)\/file$/.exec(pathname);
    if (request.method()==='GET' && file) {
      stub.fileRequests.push(file[1]);
      if (stub.fileClaims.has(file[1])) return json(404,{error:'That render job no longer exists.'});
      stub.fileClaims.add(file[1]);
      return route.fulfill({status:200,contentType:'video/mp4',body:stub.fileBody});
    }
    const poll = /^\/api\/render\/jobs\/([^/]+)$/.exec(pathname);
    if (request.method()==='GET' && poll) {
      const n = stub.pollCounts.get(poll[1]) ?? 0;
      stub.pollCounts.set(poll[1],n+1);
      stub.polls.push(poll[1]);
      const gate = stub.pollGates.get(`${poll[1]}#${n}`);
      if (gate) {
        stub.pollGates.delete(`${poll[1]}#${n}`);
        await gate.gate;
        return json(200,{...gate.body,id:poll[1]});
      }
      if (stub.cancelled.has(poll[1])) return json(200,{...cancelledState(),id:poll[1]});
      const states = stub.jobStates.get(poll[1]);
      if (!states) return json(404,{error:'That render job no longer exists.'});
      return json(200,{...states[Math.min(n,states.length-1)],id:poll[1]});
    }
    return json(500,{error:`unexpected ${request.method()} ${pathname}`});
  });
  return stub;
}

// ---- helpers -------------------------------------------------------------------
const boot = async (p,origin) => { await p.goto(origin); await waitBootstrap(p,'ready'); };
const jobKey = p => p.evaluate(key => sessionStorage.getItem(key), JOB_KEY);
const setJobKey = (p,id) => p.evaluate(({key,id}) => sessionStorage.setItem(key,id), {key:JOB_KEY,id});
const footerMessage = p => p.locator('footer > div');
const waitFooter = (p,text) => p.waitForFunction(
  expected => (document.querySelector('footer > div')?.textContent ?? '').includes(expected),
  text, {timeout:15000},
);
const waitStatusText = (p,predicate) => (async () => {
  const deadline = Date.now()+15000;
  while (Date.now()<deadline) {
    const text = await p.locator('footer .render-progress [role="status"]').textContent().catch(() => '');
    if (text && predicate(text)) return;
    await p.waitForTimeout(60);
  }
  assert.fail('No render progress matching predicate in time');
})()
const trigger = p => p.locator('.topbar').getByRole('button',{name:/Xuất MP4|Đang render…/});
const cancelButton = p => p.locator('.topbar').getByRole('button',{name:'Huỷ render',exact:true});
const dialog = p => p.getByRole('dialog',{name:'Thiết lập xuất video'});
async function freshExport(p,stub,expectedJobId) {
  await trigger(p).click();
  await dialog(p).waitFor();
  const download = p.waitForEvent('download',{timeout:20000});
  await dialog(p).getByRole('button',{name:'Xuất MP4',exact:true}).click();
  await waitFooter(p,'Đã xuất MP4.');
  assert.equal((await download).suggestedFilename(),'remain-studio.mp4');
  assert.equal(await jobKey(p),null);
  assert.equal(stub.fileRequests.at(-1),expectedJobId,
    `fresh export must claim exactly the new job's file (got ${stub.fileRequests.at(-1)})`);
}
const renderTraffic = p => {
  const log = [];
  p.on('request',r => { if (r.url().includes('/api/render')) log.push(`${r.method()} ${r.url()}`); });
  return log;
};

const IDB_FAIL = `
  if (sessionStorage.getItem('b3-idb-fail')) {
    const orig = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...args) {
      if (name === 'remain-studio-v2' && sessionStorage.getItem('b3-idb-fail'))
        throw new DOMException('Synthetic IndexedDB.open unavailable','InvalidStateError');
      return orig.call(this, name, ...args);
    };
  }
`;

// ---- cases ---------------------------------------------------------------------
const cases = {
  // §11-1: reload while running — reattach, live progress, complete, download once,
  // forget; second reload silent.
  'case-01-running-reattach-completes': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-1',[runningState(1),runningState(4),doneState()]);
    await setJobKey(p,'job-b3-1');
    await boot(p,origin);
    await waitStatusText(p,text => text.includes('Đang render khung hình') && text.includes('%') && text.includes('khung') && text.includes('còn ~'));
    assert.equal(await trigger(p).textContent(),'Đang render…');
    assert.equal(await trigger(p).isDisabled(),true);
    assert.equal(await cancelButton(p).isVisible(),true);
    const download = p.waitForEvent('download',{timeout:20000});
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    assert.equal((await download).suggestedFilename(),'remain-studio.mp4');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.posts,[]);
    assert.deepEqual(stub.fileRequests,['job-b3-1']);
    const calls = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1500);
    assert.equal(stub.calls(),calls,'second reload must issue zero render requests');
    assert.equal(await p.locator('footer .render-progress').count(),0);
  },

  // §11-2: reload when already done — immediate single-use download, forget, silent.
  'case-02-done-immediate-download': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-2',[doneState()]);
    await setJobKey(p,'job-b3-2');
    await boot(p,origin);
    const download = p.waitForEvent('download',{timeout:20000});
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    assert.equal((await download).suggestedFilename(),'remain-studio.mp4');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,['job-b3-2']);
    assert.deepEqual(stub.posts,[]);
    const calls = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1500);
    assert.equal(stub.calls(),calls,'second reload must issue zero render requests');
  },

  // §11-3: reload while running → user cancels the restored job.
  'case-03-cancel-restored-job': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-3',[runningState(2),cancelledState()]);
    await setJobKey(p,'job-b3-3');
    await boot(p,origin);
    await waitStatusText(p,text => text.includes('Đang render khung hình'));
    await cancelButton(p).click();
    assert.deepEqual(stub.cancels,['job-b3-3']);
    await waitFooter(p,'Render đã bị huỷ.');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,[],'a cancelled job must claim no file');
    assert.deepEqual(stub.posts,[]);
  },

  // §11-4: reload when already cancelled — honest notice, no file, forget.
  'case-04-already-cancelled': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-4',[cancelledState()]);
    await setJobKey(p,'job-b3-4');
    await boot(p,origin);
    await waitFooter(p,'Render đã bị huỷ.');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,[]);
    assert.deepEqual(stub.posts,[]);
  },

  // §11-5: reload when failed — server message (and fallback), no file, forget.
  'case-05-server-error': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-5a',[errorState('Lỗi tổng hợp stub')]);
    await setJobKey(p,'job-b3-5a');
    await boot(p,origin);
    await waitFooter(p,'Lỗi tổng hợp stub');
    assert.equal(await p.locator('footer [role="alert"]').count(),1);
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,[]);
    stub.jobStates.set('job-b3-5b',[errorState(null)]);
    await setJobKey(p,'job-b3-5b');
    await p.reload();
    await waitBootstrap(p,'ready');
    await waitFooter(p,'Render đã mất.');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,[]);
    assert.deepEqual(stub.posts,[]);
  },

  // §11-6: reload after server restart — 404 poll, honest loss alert, one poll,
  // forget; second reload silent.
  'case-06-404-restart-loss': async (p,origin,stub) => {
    await setJobKey(p,'job-b3-6');
    await boot(p,origin);
    await waitFooter(p,'Render đã mất vì Studio khởi động lại. Hãy xuất lại.');
    assert.equal(await p.locator('footer [role="alert"]').count(),1);
    assert.deepEqual(stub.polls,['job-b3-6'],'polling must stop after the 404');
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,[]);
    assert.deepEqual(stub.posts,[]);
    const calls = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1500);
    assert.equal(stub.calls(),calls,'second reload must issue zero render requests');
  },

  // §11-7: done job whose /file was already claimed — actionable download error,
  // busy cleared, forget; a subsequent export succeeds.
  'case-07-file-404-spent-job': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-7',[doneState()]);
    stub.fileClaims.add('job-b3-7');
    await setJobKey(p,'job-b3-7');
    await boot(p,origin);
    await waitFooter(p,'Không tải được video đã render.');
    assert.equal(await p.locator('footer [role="alert"]').count(),1);
    assert.equal(await jobKey(p),null);
    assert.equal(await trigger(p).isEnabled(),true,'busy state must clear after a download failure');
    assert.equal(await p.locator('footer .render-progress').count(),0);
    // Recovery: a fresh export in the same session completes cleanly.
    await freshExport(p,stub,'job-1');
    assert.deepEqual(stub.posts.map(post => post.jobId),['job-1']);
    assert.equal(await jobKey(p),null);
  },

  // §11-8: malformed/unsafe ids — cleared cleanly, zero requests.
  'case-08-malformed-ids': async (p,origin,stub) => {
    const log = renderTraffic(p);
    await p.goto(origin);
    for (const id of ['', '   ', '../evil', 'a/b', 'id?x=1']) {
      await setJobKey(p,id);
      await p.reload();
      await waitBootstrap(p,'ready');
      await p.waitForTimeout(1200);
      assert.deepEqual(log,[],`malformed id ${JSON.stringify(id)} triggered render traffic`);
      assert.equal(await jobKey(p),null,`malformed id ${JSON.stringify(id)} was not cleared`);
    }
    assert.deepEqual(stub.calls(),0);
    assert.deepEqual(stub.posts,[]);
  },

  // §11-9: bootstrap gating — consent/failed boots stay inert; recovery reset
  // forgets; declined migration never restores.
  'case-09-bootstrap-gating': async (p,origin,stub,context) => {
    // (a) consent: V1 pending → zero traffic, id inert; accepting reaches READY
    // without restoring on this boot.
    await seedV1(p);
    await setJobKey(p,'job-b3-9a');
    await p.goto(origin);
    await waitBootstrap(p,'consent');
    await p.waitForTimeout(1500);
    assert.deepEqual(renderTrafficOf(p),[],'consent boot must issue zero render requests');
    assert.equal(await jobKey(p),'job-b3-9a','consent boot must leave the id inert');
    await p.getByRole('button',{name:'Đồng ý chuyển sang V2',exact:true}).click();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1500);
    assert.deepEqual(renderTrafficOf(p),[],'the consenting boot must not restore');
    // (b) declined: READY-with-decline never restores; fresh start forgets.
    // Isolated in a fresh context: 09(a) migrated this context's V2 db, which
    // would make a second consent boot boot straight to READY.
    const bContext = await context.browser().newContext();
    const declined = await bContext.newPage();
    const declinedLog = renderTraffic(declined);
    await openSeedPage(declined,origin);
    await seedV1(declined);
    await setJobKey(declined,'job-b3-9b');
    await declined.goto(origin);
    await waitBootstrap(declined,'consent');
    await declined.getByRole('button',{name:'Để sau',exact:true}).click();
    await waitBootstrap(declined,'ready');
    await declined.waitForTimeout(1500);
    assert.equal(await declined.evaluate(() => document.querySelector('.studio')?.getAttribute('data-migration')),'declined');
    assert.deepEqual(declinedLog,[],'a declined boot must not restore');
    declined.on('dialog',d => d.accept());
    await declined.getByRole('button',{name:'Bắt đầu lại với project V2 mới',exact:true}).click();
    await waitBootstrap(declined,'ready');
    assert.equal(await jobKeyOf(declined),null,'a fresh start must forget the stale id');
    const declinedCalls = declinedLog.length;
    await declined.reload();
    await waitBootstrap(declined,'ready');
    await declined.waitForTimeout(1200);
    assert.equal(declinedLog.length,declinedCalls,'a forgotten id must stay silent across reload');
    await bContext.close();
    // (c) failed: storage open error → inert; recovery with an empty store resets
    // the editor and forgets the id before READY.
    await context.addInitScript(IDB_FAIL);
    await seedV2(p);
    await p.evaluate(() => sessionStorage.setItem('b3-idb-fail','1'));
    await setJobKey(p,'job-b3-9c');
    await p.goto(origin);
    await waitBootstrap(p,'failed');
    await p.waitForTimeout(1200);
    assert.deepEqual(renderTrafficOf(p),[],'a failed boot must issue zero render requests');
    await p.evaluate(async () => {
      const [v1, v2] = await Promise.all([import('/session.mjs'), import('/session-v2.mjs')]);
      const del = name => new Promise((resolve) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      });
      await del(v1.DB_NAME);
      await del(v2.DB_NAME_V2);
    });
    await p.evaluate(() => sessionStorage.removeItem('b3-idb-fail'));
    await p.getByRole('button',{name:'Thử lại',exact:true}).click();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1200);
    assert.deepEqual(renderTrafficOf(p),[],'the recovery reset must not poll a stale id');
    assert.equal(await jobKey(p),null,'the recovery reset must forget the stale id');
    assert.deepEqual(stub.posts,[],'no case in 09 may submit a render');
  },

  // §11-10: stale overlapping poll and late cancel 404 cannot overwrite the
  // restored completion notice or a subsequent export's live state.
  'case-10-stale-poll-late-cancel': async (p,origin,stub) => {
    // (a) a gated first poll lands after the job already completed.
    let releaseGate;
    const gate = new Promise(resolve => { releaseGate = resolve; });
    stub.jobStates.set('job-b3-10',[doneState()]);
    stub.pollGates.set('job-b3-10#0',{gate,body:runningState(2)});
    await setJobKey(p,'job-b3-10');
    await boot(p,origin);
    const download = p.waitForEvent('download',{timeout:20000});
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    await download;
    releaseGate();
    await p.waitForTimeout(1500);
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    assert.equal(await p.locator('footer .render-progress').count(),0,'a stale poll must not resurrect the progress strip');
    assert.equal(await cancelButton(p).count(),0);
    // (b) a restored job whose stale 90% poll and late 404 cancel are released while a
    // subsequent fresh export is actively running — neither may corrupt its live state.
    stub.jobStates.set('job-b3-10b',[runningState(2),runningState(2),doneState()]);
    let releaseStalePoll;
    const stalePollGate = new Promise(resolve => { releaseStalePoll = resolve; });
    stub.pollGates.set('job-b3-10b#0',{gate:stalePollGate,body:runningState(9)});
    let releaseCancel;
    const cancelGate = new Promise(resolve => { releaseCancel = resolve; });
    stub.cancelGates.set('job-b3-10b',{gate:cancelGate,status:404,body:{error:'That render job no longer exists.'}});
    await setJobKey(p,'job-b3-10b');
    await p.reload();
    await waitBootstrap(p,'ready');
    // poll #0 held in flight; the next poll returns 20% (states[1]).
    await waitStatusText(p,text => text.includes('20%'));
    await cancelButton(p).click(); // cancel POST held behind cancelGate
    const restoredDownload = p.waitForEvent('download',{timeout:20000});
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    await restoredDownload;
    // Fresh export while the restored job's stale responses are still in flight.
    stub.pendingScript = [runningState(3)];
    let releaseFreshDone;
    const freshDoneGate = new Promise(resolve => { releaseFreshDone = resolve; });
    stub.pollGates.set('job-1#1',{gate:freshDoneGate,body:doneState()});
    await trigger(p).click();
    await dialog(p).waitFor();
    const freshDownload = p.waitForEvent('download',{timeout:20000});
    await dialog(p).getByRole('button',{name:'Xuất MP4',exact:true}).click();
    await waitStatusText(p,text => text.includes('30%') && text.includes('3/10 khung'));
    const liveBefore = await p.locator('footer .render-progress [role="status"]').textContent();
    // Release BOTH stale gates while job-1 is actively running.
    releaseStalePoll();
    releaseCancel();
    await p.waitForTimeout(1000);
    const liveAfter = await p.locator('footer .render-progress [role="status"]').textContent();
    assert.equal(liveAfter,liveBefore,'a stale restored poll and late 404 cancel must not corrupt the fresh export live state');
    assert.equal(await p.locator('footer [role="alert"]').count(),0,'a stale restored 404 cancel must not surface an error');
    releaseFreshDone();
    await waitFooter(p,'Đã xuất MP4.');
    await freshDownload;
    assert.equal(await jobKey(p),null);
    assert.deepEqual(stub.fileRequests,['job-b3-10','job-b3-10b','job-1']);
  },

  // §11-11: while a restored job is active, a duplicate export cannot be admitted.
  'case-11-concurrency-guard': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-12',[runningState(2),doneState()]);
    await setJobKey(p,'job-b3-12');
    await boot(p,origin);
    await waitStatusText(p,text => text.includes('Đang render khung hình'));
    assert.equal(await trigger(p).isDisabled(),true,'the export trigger must be disabled while restored');
    assert.equal(await p.locator('.topbar').getByRole('button',{name:'Project video mới',exact:true}).isDisabled(),true);
    const download = p.waitForEvent('download',{timeout:20000});
    await p.waitForTimeout(1400);
    assert.deepEqual(stub.posts,[],'no second job may be admitted while restored');
    assert.deepEqual([...new Set(stub.polls)],['job-b3-12'],'only the restored job may be watched');
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    await download;
  },

  // §11-12: after any terminal restoration outcome, a fresh export succeeds.
  'case-12-post-restoration-recovery': async (p,origin,stub) => {
    // done → fresh export
    stub.jobStates.set('job-b3-13a',[doneState()]);
    await setJobKey(p,'job-b3-13a');
    await boot(p,origin);
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    await freshExport(p,stub,'job-1');
    // cancelled → fresh export
    stub.jobStates.set('job-b3-13b',[cancelledState()]);
    await setJobKey(p,'job-b3-13b');
    await p.reload();
    await waitBootstrap(p,'ready');
    await waitFooter(p,'Render đã bị huỷ.');
    await freshExport(p,stub,'job-2');
    // 404 → fresh export
    await setJobKey(p,'job-b3-13c');
    await p.reload();
    await waitBootstrap(p,'ready');
    await waitFooter(p,'Render đã mất vì Studio khởi động lại. Hãy xuất lại.');
    await freshExport(p,stub,'job-3');
    assert.deepEqual(stub.posts.map(post => post.jobId),['job-1','job-2','job-3']);
  },

  // §11-13: ordinary editing and autosave during a restored watch.
  'case-13-editing-while-restored': async (p,origin,stub) => {
    stub.jobStates.set('job-b3-14',[runningState(1),runningState(3),doneState()]);
    await setJobKey(p,'job-b3-14');
    await boot(p,origin);
    await waitStatusText(p,text => text.includes('Đang render khung hình'));
    await p.locator('.inspector').getByRole('tab',{name:'Lời',exact:true}).click();
    await p.locator('#lyrics').fill('[00:00.00]Bản phục hồi');
    await p.getByRole('button',{name:'Áp dụng lời',exact:true}).click();
    assert.equal(await cancelButton(p).isVisible(),true,'the restored job must survive the edit');
    assert.deepEqual(stub.posts,[],'editing never submits a render');
    const download = p.waitForEvent('download',{timeout:20000});
    await waitFooter(p,'Đã tải video của render đang chạy trước khi nạp lại trang.');
    await download;
    const deadline = Date.now()+15000;
    let saved = null;
    while (Date.now()<deadline) {
      const state = await readSessions(p);
      const cues = state.v2.current ? JSON.parse(state.v2.current.json).cues.map(cue => cue.text) : [];
      if (cues.includes('Bản phục hồi')) { saved = cues; break; }
      await p.waitForTimeout(80);
    }
    assert.ok(saved,'the edit must autosave to IndexedDB during the restored watch');
    assert.equal(await jobKey(p),null);
  },

  // §11-14: import and reset forget the remembered id; reloads stay silent.
  'case-14-import-reset-forget': async (p,origin,stub) => {
    // (a) reset
    stub.jobStates.set('job-b3-15a',[runningState(1)]);
    await setJobKey(p,'job-b3-15a');
    await boot(p,origin);
    await waitStatusText(p,text => text.includes('Đang render khung hình'));
    await p.locator('aside.inspector').getByRole('tab',{name:'Project',exact:true}).click();
    await p.locator('aside.inspector').getByRole('button',{name:'Bắt đầu lại',exact:true}).click();
    assert.equal(await jobKey(p),null,'resetEditor must forget the job id');
    const callsA = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1200);
    assert.equal(stub.calls(),callsA,'a reset id must not reattach after reload');
    // (b) import
    stub.jobStates.set('job-b3-15b',[runningState(1)]);
    await setJobKey(p,'job-b3-15b');
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.locator('aside.inspector').getByRole('tab',{name:'Project',exact:true}).click();
    const projectJson = await p.evaluate(async () => {
      const {createEditorV2, toProjectV2} = await import('/editor-v2.mjs');
      const {cloneTemplateStyle} = await import('/style-templates.mjs');
      const project = toProjectV2(createEditorV2({version:2,width:720,height:1280,
        durationInFrames:60,style:cloneTemplateStyle('classic'),cues:[]}));
      return JSON.stringify(project);
    });
    await p.setInputFiles('#project-file',{name:'imported.json',mimeType:'application/json',
      buffer:Buffer.from(projectJson,'utf8')});
    await p.waitForTimeout(1500);
    assert.equal(await jobKey(p),null,'loadProjectV2 must forget the job id');
    const callsB = stub.calls();
    await p.reload();
    await waitBootstrap(p,'ready');
    await p.waitForTimeout(1200);
    assert.equal(stub.calls(),callsB,'an imported-document id must not reattach after reload');
    assert.deepEqual(stub.posts,[]);
  },
};

// Per-page request logs for the multi-page case 09.
const renderTrafficOf = p => renderTrafficOfLog.get(p) ?? [];
const renderTrafficOfLog = new Map();
const jobKeyOf = p => p.evaluate(key => sessionStorage.getItem(key), JOB_KEY);

// ---- runner --------------------------------------------------------------------
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const failures = [];
try {
  browser = await launchBrowser();
  for (const name of Object.keys(cases)) {
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    context.setDefaultTimeout(15000);
    const errors = [];
    context.on('page',page => {
      page.on('pageerror',error => errors.push(error.message));
      renderTrafficOfLog.set(page,renderTraffic(page));
    });
    const page = await context.newPage();
    const stub = makeStub(page);
    await openSeedPage(page,origin);
    console.log(`CASE ${name}`);
    try {
      await cases[name](page,origin,stub,context);
      assert.deepEqual(errors,[],`uncaught page errors in ${name}`);
      console.log(`PASS ${name}`);
    } catch (error) {
      failures.push(name);
      console.error(`FAIL ${name}: ${error.stack}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
console.log(`${Object.keys(cases).length-failures.length}/${Object.keys(cases).length} passed${failures.length?`; failed: ${failures.join(', ')}`:''}`);
if (failures.length) process.exitCode = 1;