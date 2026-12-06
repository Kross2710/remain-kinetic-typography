import assert from 'node:assert/strict';
import {splitCue} from '../timeline.mjs';

test('splitting a timed lyric partitions the visible window at the retained word mark',()=>{
  const row={text:'One two',start:0,words:[{text:'One',start:0},{text:'two',start:1}],timing:{startFrame:20,endFrame:75,offsetFrames:20}};
  const [left,right]=splitCue([row],0,1);
  assert.deepEqual(left.timing,{startFrame:20,endFrame:50,offsetFrames:20});
  assert.deepEqual(right.timing,{startFrame:50,endFrame:75,offsetFrames:20});
  assert.throws(()=>splitCue([{...row,timing:{...row.timing,startFrame:51}}],0,1));
});
import test from 'node:test';
import {clipCues, validateProject} from '../project.mjs';
import {parseProjectFile, serializeProject} from '../editor.mjs';
import {activeSceneCues,attachCue,splitCueAttachments} from '../lyric-attachment.mjs';
import {moveClip,splitClip} from '../video-track.mjs';

const cue = (start, text = 'lyric') => ({text, start, words:[{text,start}]});
const timed = (startFrame, endFrame, offsetFrames) => ({startFrame,endFrame,offsetFrames});
const project = (cues, durationInFrames = 300, videoTrack) => ({width:720,height:1280,durationInFrames,cues,...(videoTrack===undefined?{}:{videoTrack})});

test('project files retain explicit timing separately from the original lyric clock', () => {
  const initial = {...cue(4), timing:timed(30,90,-90), words:[{text:'lyric',start:4,confirmed:true,emphasis:true}]};
  const input = project([cue(0),initial]);
  assert.deepEqual(parseProjectFile(serializeProject({project:input})).cues,input.cues);
  assert.deepEqual(clipCues(input.cues,3)[1],initial);
  const shortened = project(clipCues([initial],2),60);
  assert.deepEqual(parseProjectFile(serializeProject({project:shortened})).cues,[initial]);
});

test('shortening a mixed project preserves original clocks on implicit cues too', () => {
  const cues = [{...cue(0),timing:timed(0,30,0)},cue(5)];
  const input = project(cues,60);
  assert.deepEqual(parseProjectFile(serializeProject({project:input})).cues,cues);
  assert.throws(() => validateProject(project([cue(0),cue(5)],60)),/Dòng chưa hợp lệ/);
});

test('project validation rejects malformed explicit frame intervals without needing media', () => {
  for (const timing of [null,{},timed(20,20,0),timed(-1,30,0),timed(0,2.5,0),timed(0,9,0.2),timed(0,9,Infinity)]) {
    assert.throws(() => validateProject(project([{...cue(0),timing}])),/khung hình|timeline/);
  }
});

test('trimming an implicit song block freezes its implicit predecessor at the next non-attached start', async () => {
  const {lyricBlocks,editLyricBlock,activeSongCue} = await import('../lyric-blocks.mjs');
  const attached = {...cue(1),attachment:{end:2,segments:[{clipId:'clip',offsetFrames:0}]}};
  const target = {...cue(2),hook:true,words:[{text:'lyric',start:2,confirmed:true}]};
  const original = [cue(0),attached,target,cue(4)];
  const [before,block] = lyricBlocks(original,[],180);
  assert.deepEqual([before.startFrame,before.endFrame,block.startFrame,block.endFrame],[0,60,60,120]);

  const trimmed = editLyricBlock(original,[],180,block,'start',10);
  assert.deepEqual(trimmed[0].timing,timed(0,60,0));
  assert.equal(trimmed[1],attached);
  assert.deepEqual(trimmed[2],{...target,timing:timed(70,120,0)});
  assert.equal(trimmed[3],original[3]);
  assert.equal(activeSongCue(trimmed,59,30).index,0);
  assert.equal(activeSongCue(trimmed,60,30),null);
  assert.deepEqual(activeSongCue(trimmed,70,30),{cue:trimmed[2],index:2,time:70/30,end:4});
  assert.equal(activeSongCue(trimmed,120,30).index,3);
});

test('moving a song block preserves the original animation phase and rejects overlap or out-of-bounds edits', async () => {
  const {lyricBlocks,editLyricBlock,activeSongCue} = await import('../lyric-blocks.mjs');
  const original = [{...cue(0),timing:timed(0,20,0)},{...cue(2),timing:timed(50,70,-10)},cue(4)];
  const blocks = lyricBlocks(original,[],180);
  const [a,b] = blocks;
  assert.deepEqual(b,{index:1,startFrame:50,endFrame:70,canTrimStart:true,canTrimEnd:true});
  assert.equal(editLyricBlock(original,[],180,b,'move',0),original);
  const moved = editLyricBlock(original,[],180,b,'move',30);
  assert.deepEqual(moved[1],{...original[1],timing:timed(80,100,20)});
  assert.equal(activeSongCue(moved,79,30),null);
  assert.deepEqual(activeSongCue(moved,80,30),{cue:moved[1],index:1,time:2,end:80/30});
  assert.equal(activeSongCue(moved,100,30),null);
  assert.throws(() => editLyricBlock(original,[],180,b,'end',51),/chồng|đè/);
  assert.throws(() => editLyricBlock(original,[],180,a,'move',-1),/timeline/);
});

const clip = (id,inFrame,outFrame) => ({id,mediaId:id,name:id,sourceFrames:300,inFrame,outFrame,muted:true});

test('attached explicit timing is clipped and remapped across a split without changing animation time at the cut', async () => {
  const {lyricBlocks,editLyricBlock} = await import('../lyric-blocks.mjs');
  const original = [cue(4)];
  const clips = [clip('lead',0,90),clip('shot',120,240)];
  const attached = attachCue(original,0,clips,'shot',7);
  const shifted = editLyricBlock(attached,clips,210,lyricBlocks(attached,clips,210)[0],'move',-20);
  assert.deepEqual(shifted[0].timing,timed(100,190,-20));
  assert.equal(shifted[0].attachment,attached[0].attachment);

  const split = splitClip(clips,'shot',140,'tail');
  const cues = splitCueAttachments(shifted,'shot','tail');
  const [left,right] = lyricBlocks(cues,split,210);
  assert.deepEqual(left,{index:0,clipId:'shot',startFrame:100,endFrame:140,canTrimStart:true,canTrimEnd:false});
  assert.deepEqual(right,{index:0,clipId:'tail',startFrame:140,endFrame:190,canTrimStart:false,canTrimEnd:true});
  assert.throws(() => editLyricBlock(cues,split,210,left,'end',-5),/timeline/);
  const trimmed = editLyricBlock(cues,split,210,right,'end',-5);
  assert.deepEqual(parseProjectFile(serializeProject({project:project(trimmed,210,split)})).cues,trimmed);
  assert.deepEqual(lyricBlocks(trimmed,split,210)[0],left);
  assert.equal(activeSceneCues(trimmed,split,99,30).length,0);
  assert.deepEqual(activeSceneCues(trimmed,split,139,30),[{cue:trimmed[0],index:0,time:159/30,end:205/30}]);
  assert.deepEqual(activeSceneCues(trimmed,split,140,30),[{cue:trimmed[0],index:0,time:160/30,end:205/30}]);
  assert.equal(activeSceneCues(trimmed,split,185,30).length,0);

  const reordered = moveClip(split,'tail',0);
  assert.equal(lyricBlocks(trimmed,reordered,210)[0].startFrame,0);
  assert.equal(activeSceneCues(trimmed,reordered,0,30)[0].time,160/30);
});

test('scene blocks can overlap song blocks but not the projected window of another scene block', async () => {
  const {lyricBlocks,editLyricBlock} = await import('../lyric-blocks.mjs');
  const clips = [clip('shot',100,250)];
  const attachment = {end:5,segments:[{clipId:'shot',offsetFrames:100}]};
  const cues = [cue(0),{...cue(1),attachment,timing:timed(20,40,0)},{...cue(2),attachment,timing:timed(70,90,0)}];
  const [,first] = lyricBlocks(cues,clips,150);
  const moved = editLyricBlock(cues,clips,150,first,'move',30);
  assert.equal(activeSceneCues(moved,clips,52,30).length,2);
  assert.throws(() => editLyricBlock(cues,clips,150,first,'move',31),/chồng|đè/);
});

test('an explicit song window is not limited by the end of the video track', () => {
  const target = {...cue(1),timing:timed(120,150,90)};
  const clips = [clip('shot',0,100)];
  assert.deepEqual(activeSceneCues([target],clips,120,30),[{cue:target,index:0,time:1,end:2}]);
  assert.deepEqual(activeSceneCues([cue(1)],clips,120,30),[]);
});
