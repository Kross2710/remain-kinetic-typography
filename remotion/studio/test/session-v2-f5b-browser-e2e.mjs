// Run from remotion/: node studio/test/session-v2-f5b-browser-e2e.mjs
// Real Chromium IndexedDB; deterministic injected quota, never physical disk exhaustion.
import assert from 'node:assert/strict';
import {ensureBrowser} from '@remotion/renderer';
import {chromium} from 'playwright-core';
import {startStudioServer} from '../server.mjs';

const scenarios = [
  {name:'control', eligible:['audio','video','clip:source']},
  {name:'audio same name', key:'audio', quota:'blob', eligible:['video','clip:source']},
  {name:'versionless audio replacement', key:'audio', quota:'blob', versionless:true, eligible:['video','clip:source']},
  {name:'matching token without stored blob', key:'audio', quota:'blob', dangling:true, eligible:['video','clip:source']},
  {name:'video same name, quota fallback and later autosave', key:'video', quota:'transaction', autosave:true, eligible:['audio','clip:source']},
  {name:'same clip identity, concurrent save during retry', key:'clip:source', quota:'blob', race:true, eligible:['audio','video']},
  {name:'successful replacement then missing-blob autosave', key:'audio', lose:true, eligible:['video','clip:source']},
  {name:'explicit removal and clip deletion with later re-reference', remove:true, reset:true, eligible:['audio']},
];
const server = await startStudioServer({port:0,bindHost:'127.0.0.1',dev:true});
let browser;
try {
  browser = await chromium.launch({executablePath:(await ensureBrowser()).path,args:['--no-sandbox']});
  const url = `http://127.0.0.1:${server.address().port}/quota-repro`;
  for (const scenario of scenarios) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.route(url, r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>F5b storage regression</title>'}));
      await page.goto(url);
      const result = await page.evaluate(async ({key,quota,autosave,race,lose,remove,reset,versionless,dangling})=>{
        const [v1,v2,p] = await Promise.all([import('/session.mjs'),import('/session-v2.mjs'),import('/project-v2.mjs')]);
        const names={audio:'song.wav',video:'background.mp4','clip:source':'clip.mp4'};
        const entry=(key,revision)=>({name:names[key],seconds:1,version:`${revision}:${key}`,blob:new Blob([`${revision}-bytes:${key}`])});
        const hash = async blob => blob ? [...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))]
          .map(byte=>byte.toString(16).padStart(2,'0')).join('') : null;
        const summarize = async snapshot => ({
          hashes:{audio:await hash(snapshot.media.audio?.blob),video:await hash(snapshot.media.video?.blob),'clip:source':await hash(snapshot.clips.source?.blob)},
          missing:snapshot.missingMedia, writeId:snapshot.writeId,
        });
        const beforeV1 = async () => {
          const legacy=await v1.openStudioDb();
          try {
            const snapshot=await v1.loadSession(legacy);
            return {json:snapshot.record.json,hashes:(await summarize(snapshot)).hashes};
          } finally {legacy.close();}
        };
        const track=[{id:'clip',mediaId:'source',name:names['clip:source'],sourceFrames:30,inFrame:0,outFrame:30,muted:true}];
        const legacyProject={width:720,height:1280,durationInFrames:30,cues:[],videoTrack:track};
        const legacyMedia={audio:entry('audio','legacy'),video:entry('video','legacy')};
        const legacy=await v1.openStudioDb();
        const legacyRecord=v1.buildSessionRecord({project:legacyProject,cues:[],length:30,media:legacyMedia});
        await v1.saveSession(legacy,{record:legacyRecord,media:legacyMedia,clips:{source:entry('clip:source','legacy')}});
        legacy.close();
        const legacyBefore=await beforeV1();
        const replacement=key ? entry(key,'replacement') : null;
        if(versionless) delete replacement.version;
        const replacementHash=await hash(replacement?.blob);
        let db=await v2.openStudioDbV2();
        const reopen=async()=>{db.close();db=await v2.openStudioDbV2();return v2.loadSessionV2(db);};
        const provenance=()=>new Promise((resolve,reject)=>{
          const request=db.transaction(v2.SESSION_STORE_V2,'readonly').objectStore(v2.SESSION_STORE_V2).get(v2.SESSION_KEY_V2);
          request.onsuccess=()=>resolve(request.result?.supersededLegacyMedia ?? []);
          request.onerror=()=>reject(request.error);
        });
        const write=async (snapshot,{project=p.parseProjectFileV2(snapshot.record.json),metadata=project.media,media,clips,target=db}={})=>{
          const record=v2.buildSessionRecordV2({project,length:30,media:metadata});
          return v2.saveSessionV2(target,{record,media,clips,expectedWriteId:snapshot.writeId});
        };
        const initialQuota=[];
        const migration=await v2.migrateV1SessionToV2({v2Db:db,estimateQuota:async entries=>{
          initialQuota.push(...entries.keys());
          const requiredBytes=[...entries.values()].reduce((size,item)=>size+item.blob.size,0);
          return {sufficient:false,availableBytes:0,requiredBytes};
        }});
        const initial=await reopen();
        const initialState=await summarize(initial);
        const initialProvenance=await provenance();

        if(dangling) await new Promise((resolve,reject)=>{
          // Simulate a session envelope whose token survived the loss of its blob.
          const tx=db.transaction(v2.SESSION_STORE_V2,'readwrite');
          const store=tx.objectStore(v2.SESSION_STORE_V2);
          const request=store.get(v2.SESSION_KEY_V2);
          request.onsuccess=()=>store.put({...request.result,attachmentVersions:{[key]:replacement.version}},v2.SESSION_KEY_V2);
          tx.oncomplete=resolve;
          tx.onabort=()=>reject(tx.error);
        });
        let save=null, later=null, replacementStored=null, injections=0;
        if (replacement) {
          const quotaDb={transaction(...args){
            const tx=db.transaction(...args);
            const get=tx.objectStore.bind(tx);
            tx.objectStore=name=>{
              const store=get(name);
              const put=store.put.bind(store);
              store.put=(value,recordKey)=>{
                const denyBlob=quota==='blob'&&name===v2.MEDIA_STORE_V2&&recordKey===key;
                const denyCommit=quota==='transaction'&&name===v2.SESSION_STORE_V2&&recordKey===v2.SESSION_KEY_V2&&injections===0;
                if (denyBlob||denyCommit) {
                  injections++;
                  throw new DOMException('Synthetic storage quota exceeded','QuotaExceededError');
                }
                return put(value,recordKey);
              };
              return store;
            };
            return tx;
          }};
          const attachments=key==='clip:source'?{clips:{source:replacement}}:{media:{audio:null,video:null,[key]:replacement}};
          save=await write(initial,{...attachments,target:quota?quotaDb:db});
          const saved=await reopen();
          replacementStored=await hash(key==='clip:source'?saved.clips.source?.blob:saved.media[key]?.blob);
          if (autosave||lose) {
            const project=p.parseProjectFileV2(saved.record.json);
            later=await write(saved,{project:{...project,showSections:true},...(lose?{media:{audio:null,video:null}}:{})});
          }
        }
        if (remove) {
          const parsed=p.parseProjectFileV2(initial.record.json);
          const removed=await write(initial,{project:{...parsed,videoTrack:[]},metadata:{...parsed.media,video:null},media:{audio:null,video:null},clips:{}});
          if (!removed.committed) throw Error('Removal did not commit');
          // Re-reference the same missing identities without supplying any bytes.
          const removedSnapshot=await reopen();
          const project=p.parseProjectFileV2(removedSnapshot.record.json);
          later=await write(removedSnapshot,{project:{...project,videoTrack:track},metadata:{...project.media,video:names.video}});
        }

        const before=await reopen();
        const beforeProvenance=await provenance();
        let raceOutcome=null, afterRace=null, winner=null;
        if(race){
          raceOutcome=await v2.migrateV1SessionToV2({v2Db:db,allowMediaRetry:true,expectedRetryWriteId:before.writeId,hooks:{beforeCommit:async()=>{
            const other=await v2.openStudioDbV2();
            try {winner=await write(before,{target:other,project:{...p.parseProjectFileV2(before.record.json),showSections:true}});}
            finally {other.close();}
          }}});
          afterRace=await summarize(await reopen());
        }
        const pending=await v2.loadSessionV2(db);
        let eligible=[];
        const retry=await v2.migrateV1SessionToV2({v2Db:db,allowMediaRetry:true,expectedRetryWriteId:pending.writeId,estimateQuota:async entries=>{
          eligible=[...entries.keys()];return {sufficient:true};
        }});
        const after=await reopen();
        const finalState=await summarize(after);
        const afterProvenance=await provenance();
        let relinked=null, resetState=null;
        if(replacement){
          const relink=await write(after,key==='clip:source'?{clips:{source:replacement}}:{media:{...after.media,[key]:replacement}});
          if (!relink.committed) throw Error('Manual relink did not commit');
          relinked=await summarize(await reopen());
        }
        if(reset){
          await v2.clearSessionV2(db);
          const outcome=await v2.migrateV1SessionToV2({v2Db:db,allowMediaRetry:true});
          resetState={status:outcome.status,empty:(await reopen())===null};
        }
        db.close();
        const legacyAfter=await beforeV1();
        return {migration:migration.status,initialQuota,initial:initialState,before:await summarize(before),save,later,injections,replacementHash,replacementStored,eligible,
          initialProvenance,beforeProvenance,afterProvenance,
          retry:{status:retry.status,verified:retry.verified,missing:retry.missingMedia},after:finalState,relinked,reset:resetState,
          race:raceOutcome?.status,afterRace,winner: winner?.writeId,
          legacyBefore:legacyBefore.hashes,legacyAfter:legacyAfter.hashes,legacyJsonUnchanged:legacyBefore.json===legacyAfter.json};
      },scenario);
      console.log(JSON.stringify({scenario:scenario.name,...result}));
      assert.equal(result.migration,'completed-metadata-only');
      assert.deepEqual(result.initialQuota,['audio','video','clip:source']);
      assert.ok(Object.values(result.initial.hashes).every(value=>value===null));
      assert.equal(result.retry.status,'completed');
      assert.equal(result.retry.verified,true);
      assert.deepEqual(result.legacyAfter,result.legacyBefore);
      assert.equal(result.legacyJsonUnchanged,true);
      if(scenario.key){
        assert.equal(result.save.committed,true);
        assert.equal(result.save.quotaExceeded,Boolean(scenario.quota));
        assert.equal(result.injections,scenario.quota?1:0);
        assert.equal(result.replacementStored,scenario.quota?null:result.replacementHash);
        assert.equal(result.before.hashes[scenario.key],null);
        assert.equal(result.after.hashes[scenario.key],null,`${scenario.name}: superseded legacy bytes must not return`);
        assert.equal(result.relinked.hashes[scenario.key],result.replacementHash);
        assert.notEqual(result.replacementHash,result.legacyBefore[scenario.key]);
      }
      assert.deepEqual(result.eligible,scenario.eligible);
      const superseded=scenario.key?[scenario.key]:scenario.remove?['clip:source','video']:[];
      assert.deepEqual(result.initialProvenance,[]);
      assert.deepEqual(result.beforeProvenance.sort(),superseded);
      assert.deepEqual(result.afterProvenance.sort(),superseded);
      for(const key of Object.keys(result.after.hashes)){
        assert.equal(result.after.hashes[key],scenario.eligible.includes(key)?result.legacyBefore[key]:null);
      }
      const missing={audio:scenario.key==='audio'?'song.wav':null,video:scenario.key==='video'||scenario.remove?'background.mp4':null,
        clipIds:scenario.key==='clip:source'||scenario.remove?['source']:[]};
      assert.deepEqual(result.after.missing,missing);
      assert.deepEqual(result.retry.missing,missing,'migration completion is not media completeness');
      if(scenario.autosave||scenario.lose||scenario.remove)assert.equal(result.later.committed,true);
      if(scenario.race){
        assert.equal(result.race,'skipped-concurrent-winner');
        assert.equal(result.afterRace.writeId,result.winner);
        assert.deepEqual(result.afterRace.hashes,result.before.hashes);
      }
      if(scenario.reset)assert.deepEqual(result.reset,{status:'already-reset',empty:true});
    } finally {await context.close();}
  }
  console.log(`F5b passed: ${scenarios.length} isolated Chromium scenarios`);
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
