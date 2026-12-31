import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {createEditorV2, editorReducerV2, toProjectV2} from '../editor-v2.mjs';
import {prepareExportSnapshot, buildRenderRequest} from '../export-snapshot.mjs';
import {parseProjectFileV2, serializeProjectV2, validateProjectV2} from '../project-v2.mjs';
import {cloneTemplateStyle, TEMPLATE_IDS} from '../style-templates.mjs';
import {startStudioServer} from '../server.mjs';

const range = {startFrame: 3, endFrame: 27};
const project = (template = 'classic') => ({
  version: 2, width: 720, height: 1280, durationInFrames: 600,
  style: cloneTemplateStyle(template),
  cues: [
    {start: 0.125, text: 'One two', words: [{text: 'One', start: 0.125}, {text: 'two', start: 0.4125, confirmed: true}]},
    {start: 3, text: 'Three', hook: true, words: [{text: 'Three', start: 3}]},
  ],
});
const clip = (id, mediaId) => ({id, mediaId, name: 'same.mp4', sourceFrames: 60,
  inFrame: 0, outFrame: 30, muted: true});
const bound = (bytes, name = 'same.mp4') => ({
  name, blob: new File([bytes], name), version: 'original', seconds: 2,
});
function input(doc, media = {}) {
  const sessionContent = Symbol();
  return {project: doc, sessionContent, projectGeneration: 2, pendingFileReads: 0,
    bindings: {project: doc, sessionContent, committedGeneration: 2, sources: {}, ...media}};
}
const request = data => buildRenderRequest(prepareExportSnapshot(data));
function outgoing(form) {
  const doc = JSON.parse(form.get('project'));
  assert.deepEqual(validateProjectV2(doc), doc);
  return doc;
}
async function file(form, key, name, bytes) {
  const entry = form.get(key);
  assert.ok(entry instanceof File);
  assert.equal(entry.name, name);
  assert.deepEqual(Buffer.from(await entry.arrayBuffer()), Buffer.from(bytes));
}

test('1–5, 8, 10: six canonical templates, both canvases, silent full and selected ranges', () => {
  assert.equal(TEMPLATE_IDS.length, 6);
  for (const id of TEMPLATE_IDS) {
    for (const [width, height] of [[720,1280], [1280,720]]) {
      const doc = toProjectV2(createEditorV2({...project(id), width, height}));
      const data = input({...doc, renderRange: range});
      const full = request({...data, exportRange: null});
      assert.deepEqual([...full.keys()], ['project']);
      assert.deepEqual(outgoing(full), doc);
      assert.deepEqual(outgoing(request(data)), data.project);
      const selection = {startFrame: 300, endFrame: 600};
      assert.deepEqual(outgoing(request({...data, exportRange: selection})), {...doc, renderRange: selection});
      assert.throws(() => request({...data, exportRange: {...selection, endFrame: 601}}));
    }
  }
});

test('4, 6–7: mixed effects, sparse null/none, perspective, timing and background survive JSON', () => {
  const doc = project('whisper');
  doc.style.effects.exit = cloneTemplateStyle('aurora').effects.exit;
  doc.cues[0].styleOverride = {typography: {font: 'cormorant'}, effects: {hookEntrance: null}};
  doc.cues[1].styleOverride = {effects: {hookEntrance: {id: 'none'}}};
  doc.cues[0].perspective = {aspect: 'wide', corners: [
    {x:.1,y:.1}, {x:.9,y:.1}, {x:.9,y:.9}, {x:.1,y:.9},
  ]};
  doc.cues[1].timing = {startFrame: 90, endFrame: 180, offsetFrames: 0};
  doc.sections = [{start: 0, kind: 'intro'}, {start: 3, kind: 'chorus'}];
  doc.showSections = true;
  doc.backgroundEffects = [{id: 'bg', kind: 'whisper-atmosphere', startFrame: 0, endFrame: 200}];
  assert.deepEqual(outgoing(request(input(doc))), doc);
});

test('3, 9, 11–13: portable metadata, short audio, legacy video and empty track', async () => {
  const audio = {name: 'a.wav', blob: new Blob(['music']), version: 'a', seconds: 2};
  const video = bound('legacy');
  const doc = JSON.parse(serializeProjectV2({project: {...project(), videoDurationInFrames: 60},
    media: {audio: audio.name, video: video.name}}));
  assert.throws(() => validateProjectV2(doc));
  const data = input(doc, {audio, video});
  const snapshot = prepareExportSnapshot(data);
  assert.equal(snapshot.attachments.audio.blob, audio.blob);
  const form = buildRenderRequest(snapshot);
  assert.deepEqual([...form.keys()], ['project','audio','video']);
  assert.equal(outgoing(form).durationInFrames, 600);
  assert.equal(outgoing(form).videoDurationInFrames, 60);
  assert.ok(!('media' in outgoing(form)));
  await file(form, 'audio', audio.name, 'music');
  await file(form, 'video', video.name, 'legacy');
  const empty = request(input({...doc, videoTrack: []}, {audio, video}));
  assert.deepEqual(outgoing(empty).videoTrack, []);
  assert.deepEqual([...empty.keys()], ['project','audio']);
  assert.equal(request(data).get('video').name, video.name);
});

test('14–17, 22: shared ID once, same names distinct bytes, dormant video and unused sources excluded', async () => {
  const video = bound('legacy');
  const sources = {a: bound('first'), b: bound('second'), unused: bound('unused')};
  const doc = {...project(), videoTrack: [clip('x','a'), clip('y','a'), clip('z','b')]};
  doc.cues[0].attachment = {end: 0.9, segments: [{clipId: 'x', offsetFrames: 0}]};
  const data = {...input(doc, {sources, video}), gpu: true};
  const snapshot = prepareExportSnapshot(data);
  assert.equal(snapshot.attachments.clips[0].file.blob, sources.a.blob);
  const form = buildRenderRequest(snapshot);
  assert.deepEqual(outgoing(form), doc);
  assert.deepEqual([...form.keys()], ['project','clip-a','clip-b','gpu']);
  assert.equal(form.get('gpu'), '1');
  assert.match(new Request('http://localhost/', {method: 'POST', body: form}).headers.get('content-type'),
    /^multipart\/form-data; boundary=/);
  await file(form, 'clip-a', 'same.mp4', 'first');
  await file(form, 'clip-b', 'same.mp4', 'second');
  assert.equal(data.bindings.video, video);
  assert.equal(request(data).has('video'), false);
  assert.equal(await video.blob.text(), 'legacy');
  assert.throws(() => request({...data, exportRange: {...range, endFrame: 91}}), /clip/);
  delete sources.a;
  assert.throws(() => request(data), /gắn lại.*"a"/);
});

test('9, 16, 18: missing, pending, stale and invalid inputs fail without I/O', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));
  const doc = project();
  const data = input(doc, {audio: bound('old', 'song.wav')});
  for (const change of [{project: {...doc}}, {projectGeneration: 3}, {sessionContent: Symbol()}]) {
    assert.throws(() => request({...data, ...change}), /thay đổi/);
  }
  assert.throws(() => request({...data, pendingFileReads: 1}), /chờ/);
  for (const kind of ['audio','video']) {
    assert.throws(() => request(input({...doc, media: {[kind]: 'missing'}})), /chọn lại.*missing/);
    assert.throws(() => request(input(doc, {expectedMedia: {[kind]: 'missing'}})), /chọn lại.*missing/);
    assert.deepEqual([...request(input(doc, {expectedMedia: {[kind]: null}})).keys()], ['project']);
    for (const expected of [null, 'new']) {
      assert.throws(() => request(input(doc, {[kind]: bound('old'), expectedMedia: {[kind]: expected}})), /gắn lại/);
    }
  }
  for (const key of ['src','path','writeId','migration','recovery','indexedDB','attachmentVersion',
    'layoutPrefs','history','preview','effect','motion']) {
    assert.throws(() => request(input({...doc, [key]: 'blob:private'})));
  }
  assert.throws(() => request(input({...doc, version: 1})));
  assert.throws(() => request(input({...doc, cues: [{...doc.cues[0], effect: {}}]})));
  assert.throws(() => request(input(doc, {audio: bound('x', '/local/file')})));
  assert.throws(() => request(input(doc, {audio: bound('')})));
  const code = await readFile(new URL('../export-snapshot.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /fetch\(|storage|indexedDB|content-type|boundary/i);
  assert.equal(fetch.mock.callCount(), 0);
});

test('19–21: edits, same-name replacement and editor reset preserve captured bytes and history', async () => {
  let editor = createEditorV2(project());
  const doc = toProjectV2(editor);
  const source = bound('before');
  const data = input(doc, {sources: {a: source}});
  doc.videoTrack = [clip('x','a')];
  const before = structuredClone(doc);
  const history = JSON.stringify(editor);
  const snapshot = prepareExportSnapshot(data);
  assert.deepEqual(doc, before);
  assert.equal(JSON.stringify(editor), history);
  assert.ok(Object.isFrozen(snapshot.project.cues[0].words));
  assert.ok(!Object.isFrozen(source.blob));
  assert.throws(() => { snapshot.attachments.clips[0].file.version = 'other'; });
  const json = buildRenderRequest(snapshot).get('project');
  doc.cues[0].words[0].start = 0.9;
  source.blob = bound('after').blob;
  source.version = 'replacement';
  data.bindings.sources = {};
  editor = editorReducerV2(editor, {type:'applyTemplate', templateId:'whisper'});
  assert.equal(editor.past.length, 1);
  editor = editorReducerV2(editor, {type:'reset', project:project('web-match')});
  assert.equal(editor.style.strategy, 'web-match');
  const form = buildRenderRequest(snapshot);
  assert.equal(form.get('project'), json);
  assert.deepEqual(outgoing(form), before);
  assert.equal(snapshot.attachments.clips[0].file.version, 'original');
  await file(form, 'clip-a', 'same.mp4', 'before');
});

function imported(doc) {
  const {media, ...loaded} = parseProjectFileV2(serializeProjectV2({project: doc, renderRange: null}));
  return toProjectV2(createEditorV2(loaded));
}

test('imported clip identifiers fail before multipart or fetch without changing the document', t => {
  const source = bound('x');
  const url = URL.createObjectURL(source.blob);
  t.after(() => URL.revokeObjectURL(url));
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));
  const form = t.mock.method(globalThis, 'FormData');
  function reject(id, mediaId, error) {
    const doc = imported({...project(), durationInFrames: 30, cues: [],
      videoTrack: [{...clip(id, mediaId), sourceFrames: 30}]});
    const before = structuredClone(doc);
    assert.throws(() => request(input(doc, {sources: {[mediaId]: source}})), error);
    assert.deepEqual(doc, before);
  }
  for (const id of [url, '/home/example/private.mp4', 'file:///home/example/raw.mp4', 'C:\\private.mp4']) {
    reject(id, 'a', /clip.*đường dẫn/);
  }
  for (const id of ['a"b', 'a%22', 'a%0D', 'a%0a', 'a\r', 'a\n', 'a\0', 'a\t', 'a/b', 'a\\b']) {
    reject('one', id, /multipart|đường dẫn/);
  }
  assert.equal(form.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

test('8, 23: loopback server admits native and Web Match requests with selected frames', async t => {
  const video = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','color=black:s=160x90:r=30:d=1',
    '-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
  let seen;
  const server = await startStudioServer({port:0, bindHost:'127.0.0.1', render: async job => {
    seen = job;
    await writeFile(job.outputLocation, video);
  }});
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const key = 'take-100%';
  const source = bound(video);
  const first = {...clip('c0', key), sourceFrames: 30};
  const original = imported({...project(), width: 1280, height: 720, cues: [], videoTrack: [first]});
  const lyric = '/home/example/private.mp4 blob:example file:///tmp/song';
  const shared = imported({...original, cues: [{start: 0, text: lyric,
    words: lyric.split(' ').map((text, i) => ({text, start: i * 0.1}))}],
    videoTrack: [first, {...first, id: 'c1'}]});
  assert.equal(shared.cues[0].text, lyric);
  assert.deepEqual(shared.videoTrack.map(c => c.id), ['c0', 'c1']);
  for (const doc of [original, shared]) {
    const snapshot = prepareExportSnapshot(input(doc, {sources: {[key]: source}}));
    assert.equal(snapshot.attachments.clips[0].file.blob, source.blob);
    const body = buildRenderRequest(snapshot);
    const decoded = await new Request(base, {method: 'POST', body}).formData();
    assert.deepEqual([...decoded.keys()], ['project', 'clip-take-100%']);
    assert.deepEqual(outgoing(decoded), doc);
    await file(decoded, 'clip-take-100%', source.name, video);
    if (doc === original) {
      await submit(body);
      assert.deepEqual(Object.keys(seen.inputProps.videoSources), [key]);
    }
  }
  for (const template of ['classic','web-match']) {
    const doc = {...project(template), videoTrack:[clip('one','shared'), clip('two','shared')]};
    const body = request({...input(doc, {sources:{shared:bound(video)}}),
      exportRange:{startFrame: 5, endFrame: 35}, gpu:true});
    assert.equal(outgoing(body).durationInFrames, 600);
    await submit(body);
    assert.deepEqual(seen.frameRange, [5,34]);
    assert.equal(seen.gpu, true);
    assert.equal(seen.inputProps.project.style.strategy, doc.style.strategy);
    assert.equal(seen.inputProps.project.durationInFrames, 60);
    assert.equal(seen.inputProps.project.cues.length, template === 'web-match' ? 1 : 2);
    assert.deepEqual(Object.keys(seen.inputProps.videoSources), ['shared']);
  }

  async function submit(body) {
    seen = undefined;
    const response = await fetch(base + '/api/render', {method:'POST', headers:{Origin:base}, body});
    assert.equal(response.status, 202);
    const url = base + '/api/render/jobs/' + (await response.json()).jobId;
    let job;
    do {
      await delay(50);
      job = await (await fetch(url)).json();
    } while (job.status === 'running');
    assert.equal(job.status, 'done', job.error);
    const download = await fetch(url + '/file');
    assert.equal(download.status, 200);
    await download.arrayBuffer();
  }
});
