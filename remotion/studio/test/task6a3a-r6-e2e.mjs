// From remotion/: node studio/test/task6a3a-r6-e2e.mjs
//
// Task 6A.3-A-R6 — Committed Snapshot Ownership Correction (finding F2).
//
// A pending project-file replacement intent owns exactly one project generation and
// may only be spent against the committed React snapshot that carries that same
// generation. An early lifecycle flush (pagehide / visibilitychange) that runs
// between the synchronous intent enqueue and React's commit must NOT issue a
// replacement transaction against the previous document: that would retire the
// previous document's legacy recovery keys (IA-02/R2-B) and produce a stale
// intermediate commit. The writer defers instead — the intent stays unconsumed, no
// transaction runs, nothing is retired, no success is published — and the commit of
// the matching snapshot wakes the writer through the ordinary autosave gate.
//
// R7 checks the visible document at flush and transaction start, including
// identical imports, hidden visibility, held writers and reset. Lifecycle events
// and quota errors are synthetic. Chromium performs the reads, writes, aborts,
// completion callbacks and media probes. The original independent runners are
// replayed separately. EVIDENCE retains compact journals across navigation.
//
// Native MP4 export is live since 6A.3-B.2, but this suite never exports (it tracks
// zero /api/render requests throughout); render-job restoration stays disabled until B.3.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {mkdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {startStudioServer} from '../server.mjs';
import {importLyrics} from '../project.mjs';
import {cloneTemplateStyle} from '../style-templates.mjs';
import {parseProjectFileV2, serializeProjectV2} from '../project-v2.mjs';
import {launchBrowser, openSeedPage, readSessions, seedV1, waitBootstrap} from './v2-session-fixture.mjs';

const sha = x => createHash('sha256').update(x).digest('hex');
const digest = x => sha(JSON.stringify(x, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));
const eq = (a, b, msg) => assert.equal(digest(a), digest(b), msg);
const wav = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
  'sine=frequency=635:duration=3', '-f', 'wav', 'pipe:1']);
// The original independent F2 cast: `One`/`Final` documents with distinct clip mediaIds,
// so the replacement that retires `clip:first` is unambiguously the incoming document's.
const fixture = (label, key) => JSON.parse(serializeProjectV2({project: {
  version: 2, width: 720, height: 1280, durationInFrames: 600, style: cloneTemplateStyle('classic'),
  cues: importLyrics(`[00:00.00]${label}\n[00:08.00]Tail`, 20), sections: [],
  renderRange: {startFrame: 15, endFrame: 480}, media: {audio: 'focus.wav'},
  ...(key ? {videoTrack: [{id: 'item-' + key, mediaId: key, name: 'shared.mp4', sourceFrames: 60,
    inFrame: 0, outFrame: 30, muted: true}]} : {}),
}}));
const A = fixture('One', 'first'), B = fixture('Middle', 'transient'), C = fixture('Final', 'last');
const CONFLICT_TEXT = 'Phiên đã thay đổi ở tab khác.';
const FAILED_TEXT = 'Không thể tự lưu';
const QUOTA_TEXT = 'Không lưu được media V2';

// ---- deterministic in-page audit (the independent review's journal) ----------------
// `rows` journals every readwrite transaction of `remain-studio-v2` with its prior
// `current` read (the intermediate-transaction evidence), `actions` injects quota
// failures and suspends a tx.oncomplete delivery, `events` records the ordering of
// commits, deliveries, pagehide and the takeover side effect.
const trace = () => {
  const j = window.journal = {active: 0, max: 0, seq: 0, rows: [], events: [], actions: [], expired: false};
  j.note = (kind, data = {}) => j.events.push({t: performance.timeOrigin + performance.now(), kind, ...data});
  const txFn = IDBDatabase.prototype.transaction, get = IDBObjectStore.prototype.get,
    put = IDBObjectStore.prototype.put;
  const byTx = new WeakMap();
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = txFn.apply(this, args);
    if (this.name === 'remain-studio-v2' && tx.mode === 'readwrite') {
      const row = {n: ++j.seq, footer: document.querySelector('footer > div')?.textContent.slice(0, 80)}; j.rows.push(row); byTx.set(tx, row);
      j.max = Math.max(j.max, ++j.active); j.note('begin', {n: row.n});
      for (const kind of ['complete', 'abort']) tx.addEventListener(kind, () => {
        --j.active; row.status = kind; j.note(kind, {n: row.n, id: row.id || null});
      });
    }
    return tx;
  };
  IDBObjectStore.prototype.get = function (key) {
    const q = get.call(this, key), row = byTx.get(this.transaction);
    if (row && key === 'current' && this.name === 'session' && !('seen' in row)) {
      row.seen = true;
      q.addEventListener('success', () => { row.prior = q.result?.writeId ?? null; j.note('read-current', {n: row.n, prior: row.prior}); });
    }
    return q;
  };
  IDBObjectStore.prototype.put = function (record, key) {
    const tx = this.transaction, row = byTx.get(tx);
    if (!row || this.name !== 'session' || key !== 'current') return put.call(this, record, key);
    const action = j.actions.shift() || 'normal';
    Object.assign(row, {action, id: record.writeId, doc: JSON.parse(record.json),
      retired: record.supersededLegacyMedia, versions: record.attachmentVersions});
    j.note('attempt', {n: row.n, id: row.id, action});
    if (action === 'quota') throw new DOMException('quota injection', 'QuotaExceededError');
    const result = put.call(this, record, key);
    const complete = tx.oncomplete;
    if (!complete) throw new Error('no engine completion');
    tx.oncomplete = function (e) {
      const deliver = () => { j.note('delivery', {n: row.n}); row.delivered = true; complete.call(tx, e); };
      if (action.includes('pause')) { j.resume = deliver; j.note('suspended', {n: row.n}); } else deliver();
    };
    if (action.includes('hold')) {
      const until = performance.now() + 15000;
      j.held = true; j.note('held', {n: row.n});
      const spin = () => {
        if (performance.now() > until) { j.expired = true; tx.abort(); return; }
        if (j.abort) { j.abort = false; j.held = false; j.note('requested-abort', {n: row.n}); tx.abort(); return; }
        if (j.held) get.call(this, 'current').onsuccess = spin;
      };
      result.addEventListener('success', spin);
    }
    return result;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') j.note('hidden');
  }, true);
  window.addEventListener('pagehide', () => j.note('pagehide'), true);
};
const audit = p => p.evaluate(() => {
  const {active, max, rows, events, expired} = journal;
  return {active, max, rows, events, expired};
});
const tab = (p, name) => p.locator('.library').getByRole('tab', {name, exact: true}).click();
const frames = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const alert = p => p.locator('.panel[role=alert]').filter({hasText: CONFLICT_TEXT});
const pagehide = p => p.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
const plan = (p, ...actions) => p.evaluate(a => { journal.actions = a; }, actions);
const hold = p => p.waitForFunction(() => journal.held && journal.active === 1);
const paused = p => p.waitForFunction(() => !!journal.resume && !journal.active);
const resume = p => p.evaluate(() => { const fn = journal.resume; delete journal.resume; fn(); });
const done = async (p, count) => {
  await p.waitForFunction(n => journal.rows.length >= n && !journal.active && !journal.resume, count);
  await frames(p);
  const j = await audit(p);
  assert.equal(j.expired, false, 'a hold expired');
  assert.equal(j.max, 1, 'a single serialized writer');
  assert.equal(j.rows.length, count, `expected ${count} transactions, got ${j.rows.length}`);
  return j.rows;
};
const imported = async (p, name, doc) => {
  await tab(p, 'Project');
  await p.setInputFiles('#lib-project-file',
    {name: name + '.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc))});
  await p.waitForFunction(s => document.querySelector('footer > div')?.textContent.includes('Đã nạp ' + s + '.json.'), name);
  await frames(p);
  await p.evaluate(name => { journal.note('accepted', {name}); }, name);
};
const attach = async p => {
  await tab(p, 'Media');
  await p.setInputFiles('#lib-audio-file', {name: 'focus.wav', mimeType: 'audio/wav', buffer: wav});
};
async function portable(p) {
  await tab(p, 'Project');
  const d = p.waitForEvent('download');
  await p.locator('.library').getByRole('button', {name: 'Lưu project', exact: true}).click();
  const text = readFileSync(await (await d).path(), 'utf8');
  parseProjectFileV2(text);
  return JSON.parse(text);
}
let ev;
async function snapshot(p, label) {
  const s = (await readSessions(p)).v2;
  assert.ok(s.current?.writeId, `snapshot ${label}: a durable record exists`);
  const v = {id: s.current.writeId, doc: JSON.parse(s.current.json),
    keys: [...s.current.supersededLegacyMedia].sort(), versions: s.current.attachmentVersions,
    blobs: s.blobHashes, blobKeys: s.blobKeys};
  ev[label] = v;
  return v;
}
function expected(v, doc, clips = [], audio = false) {
  eq(v.doc, doc, 'canonical document');
  eq(v.keys, ['audio', 'video', ...clips.map(x => 'clip:' + x)].sort(), 'supersession');
  eq(v.blobKeys, audio ? ['audio'] : [], 'blob keys');
  if (audio) {
    assert.equal(v.blobs.audio.hash, sha(wav));
    assert.ok(v.blobs.audio.version);
    eq(v.versions, {audio: v.blobs.audio.version}, 'blob version');
  } else {
    eq(v.versions, {}, 'empty attachment versions');
    eq(v.blobs, {}, 'empty blobs');
  }
}
async function verify(p, id, doc, keys, audio = false, conflict = 0) {
  const s = await snapshot(p, 'final');
  expected(s, doc, keys, audio);
  assert.equal(s.id, id);
  assert.equal(await alert(p).count(), conflict);
  ev.local = await portable(p);
  if (!conflict) eq(ev.local, s.doc, 'visible export before reload');
  ev.journal = await audit(p);
  assert.equal(ev.journal.expired, false);
  assert.equal(ev.journal.max, 1);
  assert.equal(ev.journal.active, 0);
  await p.reload();
  await waitBootstrap(p, 'ready');
  await frames(p);
  eq(await snapshot(p, 'reload'), s, 'durable readback');
  ev.exported = await portable(p);
  eq(ev.exported, s.doc, 'reloaded export');
  await pagehide(p);
  await frames(p);
  eq(await snapshot(p, 'idleReload'), s, 'stable reload');
  assert.equal(await alert(p).count(), 0);
}
async function changed(p, old, label) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const s = (await readSessions(p)).v2;
    if (s.current?.writeId && s.current.writeId !== old.id) return snapshot(p, label);
    await p.waitForTimeout(40);
  }
  assert.fail(`No commit: ${label}`);
}
// File.text resolves in a microtask before this posted task. Check the ordering
// against the takeover side effect and the rendered filename, even for A -> A.
async function earlyFlush(p, options = {}) {
  await p.evaluate(({hidden, drain, reset}) => {
    const real = File.prototype.text;
    const remove = Storage.prototype.removeItem;
    const stamp = () => ({
      footer: document.querySelector('footer > div').textContent.slice(0, 80),
      count: journal.rows.length,
      saved: document.querySelector('.library-project-actions').previousElementSibling.textContent,
    });
    Storage.prototype.removeItem = function (key) {
      if (key === 'remain-studio-v2-job-id') journal.note('takeover-side-effect');
      return remove.call(this, key);
    };
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      journal.note('gap', stamp());
      if (hidden) {
        Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
        try {
          document.dispatchEvent(new Event('visibilitychange'));
        } finally {
          delete document.visibilityState;
        }
      } else {
        window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
      }
      journal.note('returned', stamp());
      if (drain) {
        // A second posted task can run after the new render. Deliver here so
        // the promise continuation runs at this task's microtask checkpoint.
        const deliver = journal.resume;
        delete journal.resume;
        deliver();
        journal.note('resumed', stamp());
      }
      if (reset) {
        const button = [...document.querySelectorAll('.library button')]
          .find(el => el.textContent === 'Bắt đầu lại');
        if (!button?.offsetWidth || button.disabled) throw Error('reset unavailable');
        journal.note('reset', stamp());
        button.click();
      }
    };
    File.prototype.text = async function () {
      const text = await real.call(this);
      if (this.name === 'incoming.json') {
        journal.note('file-read', stamp());
        channel.port2.postMessage(null);
      }
      return text;
    };
  }, options);
}

function checkGap(j, {hidden, drain, reset} = {}) {
  const {events, rows} = j;
  const index = kind => events.findIndex(e => e.kind === kind);
  const event = kind => events[index(kind)];
  const sequence = ['file-read', 'takeover-side-effect', 'gap', hidden ? 'hidden' : 'pagehide', 'returned'];
  let last = -1;
  for (const kind of sequence) {
    last = events.findIndex((e, i) => i > last && e.kind === kind);
    assert.ok(last >= 0, 'missing or out-of-order event ' + kind);
  }
  const gap = event('gap');
  assert.ok(!gap.footer.includes('incoming.json'), 'flush must precede matching render');
  assert.equal(gap.footer, event('file-read').footer);
  assert.equal(gap.count, event('file-read').count, 'no early write before flush');
  assert.equal(event('returned').footer, gap.footer);
  assert.equal(event('returned').count, gap.count, 'no transaction during flush');
  assert.match(gap.saved, /tự lưu/);
  assert.equal(gap.saved, event('file-read').saved);
  assert.equal(event('returned').saved, gap.saved, 'no save success during deferral');
  assert.equal(j.max, 1);
  assert.equal(j.expired, false);
  if (drain) {
    assert.ok(index('complete') >= 0);
    assert.ok(index('complete') < index('suspended') && index('suspended') < index('gap'));
    assert.ok(last < index('delivery') && index('delivery') < index('resumed'));
    assert.equal(event('resumed').footer, gap.footer);
    assert.equal(event('resumed').count, gap.count);
    assert.equal(event('resumed').saved, gap.saved);
  }
  if (reset) {
    assert.ok(index('reset') > last);
    assert.equal(event('reset').footer, gap.footer);
    assert.equal(events.filter(e => e.kind === 'takeover-side-effect').length, 2);
  }
  const attempts = rows.slice(gap.count);
  assert.ok(attempts.length > 0, 'required writer wake');
  for (const row of attempts) {
    assert.ok(row.footer.includes(reset ? 'Project mẫu đang mở.' : 'incoming.json'),
      'transaction must begin with the matching rendered snapshot');
  }
  return attempts;
}

function checkWrite(row, prior, doc, status = 'complete') {
  assert.equal(row.prior, prior, 'CAS baseline');
  assert.ok(row.id && row.id !== prior, 'new writeId');
  assert.equal(row.status, status);
  assert.equal(Boolean(row.delivered), status === 'complete');
  eq(row.doc, doc, 'attempted canonical document');
}

async function provenance(p, label) {
  const {v1, v2} = await readSessions(p);
  const [backup, marker, current] = await p.evaluate(async () => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('remain-studio-v2'));
    try {
      const store = db.transaction('session').objectStore('session');
      return await Promise.all(['legacy-v1-backup', 'migration-state', 'current'].map(k => read(store.get(k))));
    } finally {
      db.close();
    }
  });
  assert.ok(backup.json);
  assert.equal(backup.json, v2.backupJson);
  assert.equal(current.writeId, v2.current.writeId);
  return ev[label] = {v1: digest(v1), backup: digest(backup), marker: digest(marker), current: digest(current)};
}

// Hold a genuine detached audio probe. The stale callback must release its URL
// without rebinding a File to the incoming project.
async function holdProbe(p) {
  await p.evaluate(() => {
    const create = document.createElement;
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = url => {
      if (url === journal.probeUrl) journal.note('probe-revoked');
      revoke(url);
    };
    document.createElement = function (tag, ...args) {
      const el = create.call(this, tag, ...args);
      if (tag === 'audio') el.addEventListener('loadedmetadata', event => {
        if (el.isConnected || !el.onloadedmetadata || journal.probe) return;
        event.stopImmediatePropagation();
        journal.probeUrl = el.src;
        journal.note('probe-held', {trusted: event.isTrusted});
        journal.probe = () => {
          journal.note('probe-delivered');
          el.onloadedmetadata(event);
        };
      }, {capture: true, once: true});
      return el;
    };
  });
  await tab(p, 'Media');
  await p.setInputFiles('#lib-audio-file', {name: 'stale.wav', mimeType: 'audio/wav', buffer: wav});
  await p.waitForFunction(() => !!journal.probe);
}

const boot = async p => {
  await p.goto(origin);
  await waitBootstrap(p, 'ready');
  await frames(p);
  await p.waitForFunction(() => journal.active === 0);
  (ev.bootstrap ??= []).push(await audit(p));
  await p.evaluate(() => {
    if (journal.rows.some(r => r.id)) throw new Error('unexpected current write during boot');
    journal.rows = []; journal.events = []; journal.max = 0; journal.seq = 0;
  });
};

async function abortAndRecover(p, early) {
  await openSeedPage(p, origin);
  await seedV1(p, {cueText: '[00:00.00]Legacy',
    media: {audio: {name: 'focus.wav', version: 'legacy-audio', bytesBase64: wav.toString('base64')}}});
  const v1 = (await readSessions(p)).v1;
  assert.equal(v1.blobHashes.audio.hash, sha(wav));
  await p.goto(origin);
  await waitBootstrap(p, 'consent');
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (x, k) {
      if (this.name === 'media' && k === 'audio' && this.transaction.db.name === 'remain-studio-v2') {
        throw new DOMException('quota injection', 'QuotaExceededError');
      }
      return put.call(this, x, k);
    };
  });
  await p.getByRole('button', {name: 'Đồng ý chuyển sang V2', exact: true}).click();
  await waitBootstrap(p, 'ready');
  await frames(p);
  const pre = await snapshot(p, 'pre');
  eq(pre.keys, []); eq(pre.blobs, {});
  assert.equal(pre.doc.cues[0].text, 'Legacy');
  assert.equal((await readSessions(p)).v2.migration.canRetryMediaCopy, true);
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (x, k) {
      const q = put.call(this, x, k);
      if (this.transaction.db.name === 'remain-studio-v2' && k === 'current'
          && JSON.parse(x.json).cues[0].text === 'Final') {
        journal.note('abort-incoming', {id: x.writeId});
        this.transaction.abort();
      }
      return q;
    };
  });
  const before = await provenance(p, 'beforeAbort');
  if (early) await earlyFlush(p);
  await imported(p, 'incoming', C);
  if (!early) await pagehide(p);
  await p.locator('.panel[role=alert]').filter({hasText: FAILED_TEXT}).waitFor();
  await p.waitForFunction(() => !journal.active);
  await p.waitForTimeout(650);
  ev.journal = await audit(p);
  assert.ok(ev.journal.rows.some(r => r.doc?.cues[0].text === 'Final' && r.status === 'abort'),
    'the incoming replacement transaction aborts for real');
  ev.failedStatus = await p.locator('.library-project-actions').evaluate(el => el.previousElementSibling.textContent);
  assert.equal(ev.failedStatus, 'chưa tự lưu', 'no success for the aborted draft');
  const after = await snapshot(p, 'postAbort');
  eq(after, pre, 'unchanged durable record and rights');
  eq(await provenance(p, 'afterAbort'), before, 'unchanged V1, archive, marker and current');
  const j = ev.journal;
  if (early) checkGap(j);
  else {
    const accepted = j.events.findIndex(e => e.kind === 'accepted');
    assert.ok(accepted >= 0 && j.events.findIndex(e => e.kind === 'pagehide') > accepted);
  }
  const migrationIndex = j.rows.findIndex(r => r.id === pre.id);
  assert.ok(migrationIndex >= 0);
  assert.equal(j.rows[migrationIndex].status, 'complete');
  const attempts = j.rows.slice(migrationIndex + 1);
  assert.ok(attempts.length > 0);
  for (const row of attempts) checkWrite(row, pre.id, C, 'abort');
  assert.equal(await alert(p).count(), 0);
  assert.equal((await readSessions(p)).v2.migration.canRetryMediaCopy, true,
    'the deferred early flush must not consume retry eligibility');
  // A second tab opens the durable winner while the losing tab is still alive.
  const q = await p.context().newPage();
  await boot(q);
  eq(await snapshot(q, 'otherInitial'), after);
  await q.reload();
  await waitBootstrap(q, 'ready');
  await frames(q);
  eq(await snapshot(q, 'reload'), after);
  eq(await portable(q), pre.doc);
  const retry = q.getByRole('button', {name: 'Thử sao chép lại media V1', exact: true});
  await retry.click();
  await retry.waitFor({state: 'hidden'});
  await waitBootstrap(q, 'ready');
  await frames(q);
  const recovered = await snapshot(q, 'recovered');
  eq(recovered.doc, pre.doc);
  assert.notEqual(recovered.id, pre.id);
  eq(recovered.keys, pre.keys);
  eq(recovered.blobKeys, ['audio']);
  eq(recovered.versions, {audio: 'legacy-audio'});
  assert.equal(recovered.blobs.audio.version, 'legacy-audio');
  const restored = await provenance(q, 'afterRetry');
  assert.equal(restored.backup, before.backup);
  assert.equal(restored.v1, before.v1);
  eq((await readSessions(q)).v1, v1);
  ev.other = await audit(q);
  const writes = ev.other.rows.filter(r => r.id);
  assert.equal(writes.length, 1);
  checkWrite(writes[0], pre.id, pre.doc);
  assert.equal(writes[0].id, recovered.id);
  await q.close();
  assert.equal(recovered.blobs.audio?.hash, sha(wav),
    'uncommitted import must leave the prior valid recovery available');
  assert.equal(after.id, pre.id);
  eq(after.keys, pre.keys);

}

// ---- scenarios ----------------------------------------------------------------------
const SCENARIOS = {
  // 1. Original independent F2 probe (idle): an early lifecycle flush from inside the
  //    incoming file read. The writer must defer — the previous clip is retired only
  //    with the incoming document, in exactly two committed documents.
  async 'f2-idle-early-flush'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    await earlyFlush(p);
    await imported(p, 'incoming', C);
    await p.waitForFunction(() => journal.rows.length >= 2 && !journal.active && !journal.resume);
    await p.waitForTimeout(900);
    const j = await audit(p);
    const committed = j.rows.filter(r => r.id && r.status === 'complete');
    ev.docs = committed.map(r => [r.doc.cues[0].text, r.retired]);
    await verify(p, committed.at(-1).id, C, ['first']);
    const attempts = checkGap(j);
    assert.equal(attempts.length, 1);
    checkWrite(attempts[0], prior.id, C);
    assert.equal(committed.length, j.rows.length);
    const takeover = j.events.findIndex(e => e.kind === 'takeover-side-effect');
    const hide = j.events.findIndex(e => e.kind === 'pagehide');
    assert.ok(takeover >= 0 && hide > takeover, 'pagehide must follow accepted file');
    assert.equal(committed.length, 2,
      `the early flush must not commit the stale document, got: ${ev.docs.map(d => d[0])}`);
    assert.equal(committed.find(r => r.retired.includes('clip:first'))?.doc.cues[0].text, 'Final',
      'the previous clip must first retire with the incoming document');
  },

  // 2. Original independent F2 probe (busy): the same early flush while the writer is
  //    occupied (the first write's delivery is suspended). No stale intermediate
  //    document may appear; the held delivery resolves after the early flush.
  async 'f2-busy-early-flush'(p) {
    await boot(p);
    await plan(p, 'pause');
    await imported(p, 'prior', A);
    await paused(p);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    await earlyFlush(p, {drain: true});
    await imported(p, 'incoming', C);
    await p.waitForFunction(() => journal.rows.length >= 2 && !journal.active && !journal.resume);
    await p.waitForTimeout(900);
    const j = await audit(p);
    const committed = j.rows.filter(r => r.id && r.status === 'complete');
    ev.docs = committed.map(r => [r.doc.cues[0].text, r.retired]);
    await verify(p, committed.at(-1).id, C, ['first']);
    const attempts = checkGap(j, {drain: true});
    assert.equal(attempts.length, 1);
    checkWrite(attempts[0], prior.id, C);
    assert.equal(committed.length, j.rows.length);
    const takeover = j.events.findIndex(e => e.kind === 'takeover-side-effect');
    const hide = j.events.findIndex(e => e.kind === 'pagehide');
    assert.ok(takeover >= 0 && hide > takeover, 'pagehide must follow accepted file');
    assert.ok(j.events.findIndex(e => e.kind === 'delivery') > hide,
      'the held delivery resolves after the early flush');
    assert.equal(committed.length, 2, `no stale intermediate document, got: ${ev.docs.map(d => d[0])}`);
    assert.equal(committed.find(r => r.retired.includes('clip:first'))?.doc.cues[0].text, 'Final',
      'the previous clip must first retire with the incoming document');
  },

  // 3. Original independent F2 probe (V1 retry): a metadata-only migration keeps the
  //    legacy audio recovery available; an early flush must not retire it against the
  //    stale document, and the incoming import aborts for real. The prior document and
  //    its recovery stay valid and the retry in a second tab still recovers the Blob.
  async 'f2-v1-retry-early-flush'(p) {
    await abortAndRecover(p, true);
  },

  // 4. Same real abort and recovery in normal order, with the original extra flush.
  async 'f2-normal-order-abort'(p) {
    await abortAndRecover(p, false);
  },

  // 5. Control — abort after the previous document committed: the incoming replacement
  //    transaction aborts for real; nothing about the aborted document becomes durable,
  //    the previous valid document survives, and an abort is not a conflict.
  async 'f2-abort-after-commit'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (x, k) {
        if (!journal.allowRetry && this.transaction.db.name === 'remain-studio-v2' && k === 'current'
            && JSON.parse(x.json).cues[0].text === 'Final') {
          journal.note('abort-incoming', {id: x.writeId});
          this.transaction.abort();
        }
        return put.call(this, x, k);
      };
    });
    await imported(p, 'incoming', C);
    await p.locator('.panel[role=alert]').filter({hasText: FAILED_TEXT}).waitFor();
    await p.waitForFunction(() => !journal.active);
    await p.waitForTimeout(650);
    ev.journal = await audit(p);
    assert.ok(ev.journal.rows.some(r => r.doc?.cues[0].text === 'Final' && r.status === 'abort'),
      'the incoming replacement transaction aborts for real');
    const after = await snapshot(p, 'postAbort');
    eq(after.doc, prior.doc, 'the committed previous document survives the abort');
    assert.equal(after.id, prior.id, 'the durable writeId is unchanged');
    eq(after.keys, prior.keys);
    eq(after.versions, prior.versions);
    assert.equal(await alert(p).count(), 0, 'an abort is not a conflict');
    ev.beforeRetry = ev.journal;
    assert.equal(ev.beforeRetry.rows.length, 2);
    checkWrite(ev.beforeRetry.rows[1], prior.id, C, 'abort');
    // Remove the test fault only after verifying the failed durable state.
    // A lifecycle retry must still retire the previous clip as a replacement.
    await p.evaluate(() => { journal.allowRetry = true; });
    await pagehide(p);
    const rows = await done(p, 3);
    checkWrite(rows[2], prior.id, C);
    assert.ok(rows[2].retired.includes('clip:first'));
    await verify(p, rows[2].id, C, ['first']);
  },

  // 6. Control — identical canonical replacement with an early flush: dedup must NOT
  //    swallow the replacement (the identical import still owns the previous document's
  //    boundary), and the early flush must not commit the stale document first.
  async 'f2-identical-canonical-early-flush'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    await earlyFlush(p);
    await imported(p, 'incoming', A);
    await p.waitForFunction(() => journal.rows.length >= 2 && !journal.active && !journal.resume);
    await p.waitForTimeout(900);
    const j = await audit(p);
    const committed = j.rows.filter(r => r.id && r.status === 'complete');
    ev.docs = committed.map(r => [r.doc.cues[0].text, r.retired]);
    assert.equal(committed.length, 2,
      `the early flush must not commit the stale document; the identical replacement commits once, got: ${ev.docs.map(d => d[0])}`);
    const attempts = checkGap(j);
    assert.equal(attempts.length, 1);
    checkWrite(attempts[0], prior.id, A);
    eq(committed[1].doc, A, 'the identical canonical replacement still commits');
    assert.ok(committed[1].retired.includes('clip:first'),
      `an identical replacement is not deduplicated away: ${committed[1].retired}`);
    const state = await snapshot(p, 'state');
    expected(state, A, ['first']);
    assert.equal(state.id, attempts[0].id);
    await verify(p, state.id, A, ['first']);
  },

  // 7. Preserve the original idle flush control before the single replacement.
  async 'f2-multiple-flushes-one-replacement'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    for (let i = 0; i < 3; i++) { await pagehide(p); await frames(p); }
    await p.waitForTimeout(400);
    assert.equal((await audit(p)).rows.length, 1, 'flushes without a pending intent do not churn the record');
    await earlyFlush(p);
    await imported(p, 'incoming', B);
    await p.waitForFunction(() => journal.rows.length >= 2 && !journal.active && !journal.resume);
    await p.waitForTimeout(900);
    const j = await audit(p);
    checkGap(j);
    checkWrite(j.rows[1], prior.id, B);
    assert.equal(j.rows.length, 2);
    assert.equal(j.max, 1, 'a single serialized writer');
    assert.equal(j.expired, false);
    const committed = j.rows.filter(r => r.id && r.status === 'complete');
    assert.equal(committed.length, 2,
      `multiple early flushes coalesce into one replacement, got: ${committed.map(r => r.doc.cues[0].text)}`);
    eq(committed[1].doc, B, 'the single replacement carries the newest accepted document');
    assert.ok(committed[1].retired.includes('clip:first'), 'it owns the previous document boundary');
    await verify(p, committed.at(-1).id, B, ['first']);
  },

  // 8. Control — quota fallback with an early flush: the deferred flush issues no stale
  //    transaction; the post-commit replacement's first attempt hits the quota and the
  //    metadata-only fallback commits atomically with the supersession, exactly once.
  async 'f2-quota-fallback-early-flush'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A, []);
    await plan(p, 'quota');
    await earlyFlush(p);
    await imported(p, 'incoming', C);
    await p.waitForFunction(() => journal.rows.length >= 3 && !journal.active && !journal.resume);
    await p.waitForTimeout(900);
    const j = await audit(p);
    assert.equal(j.max, 1, 'a single serialized writer');
    assert.equal(j.expired, false);
    assert.equal(j.rows.length, 3,
      `no stale transaction during the gap; quota abort then metadata-only fallback, got ${j.rows.length}`);
    assert.equal(j.rows[0].doc.cues[0].text, 'One');
    checkGap(j);
    checkWrite(j.rows[1], prior.id, C, 'abort');
    checkWrite(j.rows[2], prior.id, C);
    assert.equal(j.rows[1].id, j.rows[2].id);
    eq(j.rows[1].retired, j.rows[2].retired);
    assert.equal(j.rows[1].action, 'quota');
    assert.equal(j.rows[1].status, 'abort');
    assert.equal(j.rows[2].doc.cues[0].text, 'Final', 'the metadata-only fallback commits the incoming document');
    assert.ok(j.rows[2].retired.includes('clip:first'), 'the fallback commits atomically with the supersession');
    const state = await snapshot(p, 'state');
    assert.equal(state.id, j.rows[2].id);
    eq(state.blobKeys, [], 'the metadata-only fallback stores no Blob');
    assert.deepEqual(state.blobs, {}, 'no media Blob survives the fallback');
    eq(state.versions, {}, 'no attachment version survives the fallback');
    await tab(p, 'Project');
    await p.getByTestId('workspace-library').getByText(QUOTA_TEXT, {exact: false}).waitFor();
    await verify(p, state.id, C, ['first']);
  },

  // 9. Control — ordinary autosave while a replacement is pending: the first write's
  //    delivery is suspended; the pending intent's wake-ups (including a lifecycle
  //    flush) must not issue a stale transaction; after the delivery resolves the
  //    intent commits against its own eligible snapshot.
  async 'f2-ordinary-autosave-while-pending'(p) {
    await boot(p);
    await plan(p, 'pause');
    await imported(p, 'prior', A);
    await paused(p);
    const first = await snapshot(p, 'prior');
    expected(first, A, []);
    await imported(p, 'incoming', B);
    await p.locator('.topbar select').first().selectOption('wide');
    await p.locator('.stage.wide').waitFor();
    const wide = {...B, width: 1280, height: 720};
    await pagehide(p);
    await p.waitForTimeout(650);
    eq(await snapshot(p, 'whilePending'), first);
    const j = await audit(p);
    assert.equal(j.rows.length, 1, 'the pending replacement never issues a stale transaction');
    assert.equal(j.max, 1, 'a single serialized writer');
    await resume(p);
    const rows = await done(p, 2);
    assert.equal(rows[0].id, first.id);
    assert.equal(rows[1].doc.cues[0].text, 'Middle',
      'the pending intent commits after its snapshot becomes eligible');
    assert.ok(rows[1].retired.includes('clip:first'), 'it owns the previous document boundary');
    checkWrite(rows[1], first.id, wide);
    const edited = await snapshot(p, 'edited');
    expected(edited, wide, ['first']);
    await pagehide(p);
    await pagehide(p);
    // Observe an idle interval longer than two debounce periods after commit.
    await p.waitForTimeout(1200);
    await done(p, 2);
    eq(await snapshot(p, 'idle'), edited, 'duplicate flushes and idle preserve ID');
    await verify(p, rows[1].id, wide, ['first']);
  },

  // 10. Control — an explicit reset while the writer is held: the takeover cancels the
  //     obsolete pending replacement intent (a reset is not a project-file import); the
  //     cancelled import never commits and retires nothing; the deferred flush and the
  //     held delivery issue no stale transaction; the reset's own save stays ordinary.
  async 'f2-explicit-reset-before-eligible'(p) {
    await boot(p);
    await plan(p, 'pause');
    await imported(p, 'prior', A);
    await paused(p);
    const first = await snapshot(p, 'first');
    expected(first, A);
    await earlyFlush(p, {reset: true});
    await pagehide(p);
    await frames(p);
    assert.equal((await audit(p)).rows.length, 1, 'held delivery does not write');
    await p.setInputFiles('#lib-project-file',
      {name: 'incoming.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(B))});
    await p.waitForFunction(() => document.querySelector('footer > div')?.textContent.includes('Project mẫu đang mở.'));
    assert.equal((await audit(p)).rows.length, 1);
    await resume(p);
    await p.waitForFunction(() => journal.rows.length >= 2 && !journal.active && !journal.resume,
      null, {timeout: 10000});
    await frames(p);
    const j = await audit(p);
    assert.equal(j.rows.length, 2, 'the cancelled intent never commits; the reset saves ordinarily');
    assert.equal(j.rows[0].doc.cues[0].text, 'One');
    assert.notEqual(j.rows[1].doc.cues[0].text, 'Middle', 'the reset document, not the cancelled import, commits');
    const state = await snapshot(p, 'afterReset');
    checkGap(j, {reset: true});
    checkWrite(j.rows[1], first.id, state.doc);
    assert.equal(j.rows[1].id, state.id);
    assert.equal(state.doc.media.audio, null);
    assert.equal(state.doc.media.video, null);
    eq(await portable(p), state.doc);
    eq(state.keys, ['audio', 'video'], 'the reset retires nothing new');
    await imported(p, 'legitimate', C);
    const rows = await done(p, 3);
    checkWrite(rows[2], state.id, C);
    await verify(p, rows[2].id, C, []);
    assert.equal(await alert(p).count(), 0);
  },

  // 11. Control — a foreign CAS winner after a deferred replacement: the held first
  //     delivery is durable; the second import's intent stays pending; a foreign tab
  //     wins the boundary with an attach; when the held delivery resolves, the pending
  //     replacement attempts CAS against the foreign winner, commits nothing, and
  //     surfaces the conflict through the existing conflict handling.
  async 'f2-foreign-cas-after-early-flush'(p, ctx) {
    await boot(p);
    await plan(p, 'pause');
    await imported(p, 'prior', A);
    await paused(p);
    const first = await snapshot(p, 'suspended');
    eq(first.doc, A);
    await earlyFlush(p);
    await pagehide(p);
    await frames(p);
    assert.equal((await audit(p)).rows.length, 1, 'the deferred flush issues no stale transaction');
    await imported(p, 'incoming', B);
    const q = await ctx.newPage();
    await boot(q);
    await attach(q);
    const winner = await changed(q, first, 'foreign attach');
    await done(q, 1);
    eq(winner.doc, A, 'the foreign winner carries the same document plus the new Blob');
    expected(winner, A, [], true);
    ev.other = await audit(q);
    assert.equal(ev.other.rows.length, 1);
    checkWrite(ev.other.rows[0], first.id, A);
    assert.equal(ev.other.rows[0].id, winner.id);
    await resume(p);
    await done(p, 2);
    const j = await audit(p);
    assert.equal(j.rows.length, 2, 'the deferred replacement attempts CAS exactly once');
    assert.equal(j.rows[0].id, first.id);
    assert.equal(j.rows[1].id, undefined, 'the CAS loser commits nothing');
    assert.equal(j.rows[1].prior, winner.id, 'it read the foreign winner as its prior');
    assert.equal(j.rows[1].status, 'complete');
    await alert(p).waitFor();
    assert.equal(await alert(p).count(), 1, 'the foreign winner surfaces through the existing conflict handling');
    const state = await readSessions(p);
    assert.equal(state.v2.current.writeId, winner.id, 'the foreign winner stays durable');
    eq(JSON.parse(state.v2.current.json), A);
    checkGap(j);
    await pagehide(p);
    await done(p, 2);
    await verify(p, winner.id, A, [], true, 1);
    eq(ev.local, B);
    eq(ev.final, winner);
    await q.close();
  },

  // 12. Hidden visibility during acceptance with a bound File and stale probe.
  async 'f2-hidden-bound-probe'(p) {
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    await attach(p);
    await done(p, 2);
    const bound = await snapshot(p, 'bound');
    expected(bound, A, [], true);
    await holdProbe(p);
    const incoming = {...C, media: {audio: 'next.wav', video: null}};
    await earlyFlush(p, {hidden: true});
    await imported(p, 'incoming', incoming);
    await done(p, 3);
    const detached = await snapshot(p, 'detached');
    expected(detached, incoming, ['first']);
    await p.evaluate(() => journal.probe());
    await p.waitForFunction(() => journal.events.some(e => e.kind === 'probe-revoked'));
    await frames(p);
    const j = await audit(p);
    const attempts = checkGap(j, {hidden: true});
    assert.equal(attempts.length, 1);
    checkWrite(attempts[0], bound.id, incoming);
    assert.equal(attempts[0].id, detached.id);
    assert.ok(j.events.find(e => e.kind === 'probe-held').trusted);
    const index = kind => j.events.findIndex(e => e.kind === kind);
    assert.ok(index('probe-held') < index('gap'));
    assert.ok(index('probe-delivered') > j.events.findIndex(e => e.kind === 'complete' && e.n === 3));
    assert.equal(j.rows.length, 3);
    eq(j.rows[1].versions, bound.versions);
    eq(attempts[0].versions, {});
    await verify(p, detached.id, incoming, ['first']);
    eq(ev.final, detached);
  },

  // 13. Coalescing across a live transaction, distinct from paused callback delivery.
  async 'f2-held-multiple-replacements'(p) {
    // Keep a real ordinary transaction open while two replacements arrive.
    await boot(p);
    await imported(p, 'prior', A);
    await done(p, 1);
    const prior = await snapshot(p, 'prior');
    expected(prior, A);
    await plan(p, 'hold');
    await p.locator('.topbar select').first().selectOption('wide');
    await hold(p);
    await imported(p, 'intermediate', C);
    await earlyFlush(p);
    await imported(p, 'incoming', B);
    await hold(p);
    assert.equal((await audit(p)).rows.length, 2);
    await p.evaluate(() => { journal.note('release'); journal.held = false; });
    await done(p, 3);
    await p.waitForTimeout(900);
    const j = await audit(p);
    const attempts = checkGap(j);
    assert.equal(j.rows.length, 3);
    assert.equal(attempts.length, 1);
    const held = j.events.findIndex(e => e.kind === 'held');
    const middle = j.events.findIndex(e => e.kind === 'accepted' && e.name === 'intermediate');
    const flush = j.events.findIndex(e => e.kind === 'gap');
    const release = j.events.findIndex(e => e.kind === 'release');
    assert.ok(held >= 0 && held < middle && middle < flush && flush < release);
    const ordinary = j.rows[1];
    checkWrite(ordinary, prior.id, {...A, width: 1280, height: 720});
    eq(ordinary.retired.sort(), prior.keys);
    checkWrite(attempts[0], ordinary.id, B);
    assert.ok(attempts[0].retired.includes('clip:first'));
    await verify(p, attempts[0].id, B, ['first']);
  },
};

// ---- harness ----------------------------------------------------------------------
// Keep pre-reload and secondary-tab journals. Compact canonical documents to
// a label and a digest while retaining IDs, provenance, versions and Blob hashes.
function evidence(observations) {
  return JSON.parse(JSON.stringify(observations, (key, value) =>
    ['doc', 'local', 'exported'].includes(key) && value
      ? {cue: value.cues?.[0]?.text?.slice(0, 60), sha256: digest(value)} : value));
}

const EVIDENCE = process.env.EVIDENCE
  ? (process.env.EVIDENCE.startsWith('/') ? process.env.EVIDENCE : join(process.cwd(), process.env.EVIDENCE))
  : null;
if (EVIDENCE) mkdirSync(EVIDENCE, {recursive: true});
const server = await startStudioServer({port: 0, bindHost: '127.0.0.1', dev: true});
const origin = `http://127.0.0.1:${server.address().port}`;
if (EVIDENCE) await writeFile(join(EVIDENCE, 'media-hashes.json'), JSON.stringify({wav: sha(wav)}, null, 2));
let browser;
try {
  browser = await launchBrowser();
  console.log('Chromium', browser.version(), origin);
  const only = process.argv.slice(2);
  for (const [name, fn] of Object.entries(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    const ctx = await browser.newContext({viewport: {width: 1440, height: 900}});
    ctx.setDefaultTimeout(10000);
    ev = {name, errors: [], renders: []};
    const started = Date.now();
    ctx.on('page', page => page.on('pageerror', e => ev.errors.push(e.message.slice(0, 250))));
    ctx.on('request', r => { if (r.url().includes('/api/render')) ev.renders.push(r.url()); });
    await ctx.addInitScript(trace);
    const p = await ctx.newPage();
    try {
      await fn(p, ctx);
      assert.deepEqual(ev.errors, [], `uncaught page errors in ${name}`);
      assert.deepEqual(ev.renders, [], `unexpected render request in ${name} (suite never exports)`);
      ev.journal ??= await audit(p);
      assert.equal(ev.journal.max, 1);
      assert.equal(ev.journal.active, 0);
      assert.equal(ev.journal.expired, false);
      console.log('PASS', name, Date.now() - started);
      if (EVIDENCE) await writeFile(join(EVIDENCE, `${name}.json`), JSON.stringify({
        ...evidence(ev), status: 'pass', ms: Date.now() - started, pageErrors: ev.errors,
        end: evidence(await audit(p).catch(() => null)),
      }, null, 2));
    } catch (error) {
      console.error('FAIL', name, String(error?.stack ?? error).slice(0, 1000));
      process.exitCode = 1;
      if (EVIDENCE) await writeFile(join(EVIDENCE, `${name}.json`), JSON.stringify({
        ...evidence(ev), status: 'fail', ms: Date.now() - started, pageErrors: ev.errors,
        message: String(error?.message ?? error), end: evidence(await audit(p).catch(() => null)),
      }, null, 2));
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
