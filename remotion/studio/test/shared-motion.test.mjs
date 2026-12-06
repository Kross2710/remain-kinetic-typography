import test from 'node:test';
import assert from 'node:assert/strict';
import {PRESETS, validateEffect, validateMotion, resolveMotion, opacityOnlyPreset} from '../effects.mjs';
import {karaokeFill,holdDrift,lineDrift,webEntry,wordRise,inkFrame,webFlowOffset,webFlowPast} from '../shared-motion.mjs';
import {parseProjectFile,serializeProject} from '../editor.mjs';

const make=(preset,motion)=>({...PRESETS[preset],motion});

test('shared motion inherits across presets, with explicit per-cue off and project-only flow',()=>{
  const base=make('classic',{enter:true,wipe:true,flow:true});
  const local={wipe:false,ink:true};
  assert.deepEqual(resolveMotion(base,local),{enter:true,wipe:false,ink:true,drift:false,flow:true});
  assert.deepEqual(resolveMotion(make('whisper',base.motion),{wipe:true}),{enter:true,wipe:true,ink:false,drift:false,flow:true});
});

test('motion settings survive project JSON and API validation without changing legacy effect data',()=>{
  const base=make('aurora',{enter:true,wipe:true,flow:true});
  const local={wipe:false,ink:true};
  const p={width:720,height:1280,durationInFrames:60,effect:base,cues:[{text:'Lời hát',start:0,words:[{text:'Lời',start:0},{text:'hát',start:1}],effect:PRESETS.classic,motion:local}]};
  const decoded=parseProjectFile(serializeProject({project:p}));
  assert.deepEqual(decoded.effect,base);
  assert.deepEqual(decoded.cues[0].motion,local);
  assert.deepEqual(decoded.cues[0].effect,PRESETS.classic);
  assert.deepEqual(validateEffect(PRESETS.classic),PRESETS.classic);
});

test('fade is opt-in and round-trips as true or omitted',()=>{
  const project={width:720,height:1280,durationInFrames:60,cues:[]};
  const roundTrip=effect=>parseProjectFile(serializeProject({project:{...project,effect}})).effect;
  assert.equal(Object.hasOwn(roundTrip(PRESETS.classic),'fade'),false);
  assert.equal(roundTrip(PRESETS.hk97).fade,true);
  assert.equal(roundTrip(PRESETS['indie-rnb']).fade,true);
  assert.throws(()=>roundTrip({...PRESETS.hk97,fade:false}),/hiệu ứng chữ không hợp lệ/i);
});

test('rejects unknown motion ids, non-booleans, per-line flow',()=>{
  assert.throws(()=>validateEffect(make('classic',{wipe:'true'})),/chuyển động/i);
  assert.throws(()=>validateEffect(make('classic',{custom:true})),/chuyển động/i);
  assert.throws(()=>validateMotion({flow:true},'line'),/project/i);
  const web=make('web-match',{wipe:true});
  assert.deepEqual(validateEffect(web),web,'Saved settings can survive a trip through Web Match');
  assert.deepEqual(resolveMotion(web,{ink:true}),{enter:false,wipe:false,ink:false,drift:false,flow:false});
});




test('karaoke advances through the current glyph over the cut-off word duration',()=>{
  const fill=karaokeFill;
  assert.equal(fill(9,10,30,4,0),0);
  assert.ok(Math.abs(fill(10.1,10,30,4,0)-.5)<1e-10);
  assert.equal(fill(10.1,10,30,4,1),0);
  assert.equal(fill(10.8,10,30,4,3),1);
});

test('Web entry and ink are bounded and retain the held reveal delay',()=>{
  assert.deepEqual(webEntry(0),{opacity:0,lift:14,zoom:.99,blur:10});
  assert.deepEqual(webEntry(12),{opacity:1,lift:0,zoom:1.04,blur:0});
  assert.equal(wordRise(0,0),110);
  assert.equal(wordRise(1.1,0),0);
  assert.equal(inkFrame(.1,.05,3).opacity,.04);
  assert.equal(inkFrame(2,.05,3).opacity,1);
});

test('Web flow eases from the reached position when the next cue interrupts it',()=>{
  const scroll=webFlowOffset;
  assert.equal(scroll([0,1],[100,200],1),-100);
  const during=scroll([0,1],[100,200],1.3);
  assert.ok(during< -100 && during> -200);
  assert.equal(scroll([0,1,1.3],[100,200,300],1.3),during);
  assert.equal(scroll([0,1,1.3],[100,200,300],8),-300);
});


test('Outgoing lines preserve fade and blur through closely spaced cue boundaries',()=>{
  const fading=webFlowPast([1],1.22);
  assert.ok(fading.opacity<1 && fading.opacity>.62);
  assert.deepEqual(webFlowPast([1,1.22],1.22),fading);
  const settled=webFlowPast([1,1.22],12);
  assert.equal(settled.opacity,.47);
  assert.equal(settled.zoom,.9);
});

test('hold drift is zero during entry and eases into a bounded upward float',()=>{
  assert.equal(holdDrift(0,1.2),0);
  assert.equal(holdDrift(1.2,1.2),0);
  assert.equal(holdDrift(1.19,1.2),0,'Zero before the entry settles');
  const saturated=holdDrift(7.2,1.2); // 6s past entry -> fully eased
  assert.ok(saturated<0 && saturated>-.2,'Saturates below the -0.2 em cap');
  const mid=holdDrift(4.2,1.2); // 3s past entry
  assert.ok(mid>saturated && mid<0,'Eases in without overshooting');
});

test('drift-only: hold drift is anchored to the base preset default entry',()=>{
  const effect=PRESETS.aurora; // entry .65s, stagger .045s
  const wordCount=10;
  const entryEnd=effect.entry+(wordCount-1)*effect.stagger;
  assert.equal(lineDrift(0,undefined,effect,wordCount),0,'zero while the first words are still entering');
  assert.equal(lineDrift(entryEnd,undefined,effect,wordCount),0,'zero while the last word is still entering');
  assert.ok(lineDrift(entryEnd+1,undefined,effect,wordCount)<0,'eases in only after the entry settles');
  assert.equal(lineDrift(0,1.25,effect,wordCount),0,'a shared entry end takes precedence over the default entry');
});

const none={enter:false,wipe:false,ink:false,drift:false,flow:false};
const heavyMotion={enter:true,wipe:true,ink:true,drift:true,flow:true};
const switchPreset=(effect,preset)=>({...PRESETS[preset],motion:effect.motion});

test('cinematic presets ignore inherited and per-cue motion without deleting it',()=>{
  assert.equal(opacityOnlyPreset('hk97'),true);
  assert.equal(opacityOnlyPreset('indie-rnb'),true);
  assert.equal(opacityOnlyPreset('classic'),false);
  const saved={...PRESETS.classic,motion:{...heavyMotion}};
  for(const preset of ['hk97','indie-rnb']){
    const cinematic=switchPreset(saved,preset);
    assert.deepEqual(cinematic.motion,heavyMotion,'preset switch keeps the saved motion object');
    assert.deepEqual(validateEffect(cinematic).motion,heavyMotion);
    const cue={enter:true,wipe:true,ink:true,drift:true};
    assert.deepEqual(resolveMotion(cinematic,cue),none,'project cinematic preset blocks cue motion');
    assert.deepEqual(resolveMotion(saved,cue,PRESETS[preset]),none,'a cinematic line override blocks inherited motion');
    const restored=switchPreset(cinematic,'classic');
    assert.deepEqual(restored.motion,heavyMotion);
    assert.deepEqual(resolveMotion(restored),heavyMotion,'switching back to Classic restores every saved motion');
    assert.deepEqual(resolveMotion(cinematic,{wipe:false},PRESETS.classic),{enter:true,wipe:false,ink:true,drift:true,flow:true},'a legacy line on a cinematic project uses saved motion again');
  }
  const project={width:1280,height:720,durationInFrames:90,effect:switchPreset(saved,'hk97'),cues:[{text:'hello world',start:0,words:[{text:'hello',start:0},{text:'world',start:.2}],motion:{enter:true,wipe:true}}]};
  const decoded=parseProjectFile(serializeProject({project}));
  assert.deepEqual(decoded.effect.motion,heavyMotion);
  assert.deepEqual(decoded.cues[0].motion,{enter:true,wipe:true});
  assert.equal(decoded.effect.preset,'hk97');
});

test('drift is a recognised text motion that round-trips through the project file',()=>{
  const base=make('classic',{drift:true});
  assert.deepEqual(validateEffect(base),base);
  assert.deepEqual(resolveMotion(base),{enter:false,wipe:false,ink:false,drift:true,flow:false});
  const p={width:720,height:1280,durationInFrames:60,effect:base,cues:[{text:'Trôi nhẹ',start:0,words:[{text:'Trôi',start:0},{text:'nhẹ',start:0.2}]}]};
  const decoded=parseProjectFile(serializeProject({project:p}));
  assert.equal(decoded.effect.motion.drift,true);
});
