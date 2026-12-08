import assert from 'node:assert/strict';
import {test} from 'node:test';
import {app,mockComfy,job,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

async function project(f,modify=()=>{}){
  const {body:{id}}=await f.post('/projects',{title:'Forest',kind:'Folklore',format:'16:9',premise:'A lantern in the forest.'});
  const base='/projects/'+id;
  const cfg={...configDefault,duration:8,quality:'Draft',renderingStyle:'Anime',generation:{characterConsistency:false,environmentConsistency:false},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  assert.equal((await f.post(base+'/creative/config',{version:0,config:cfg})).status,200);
  const draft=forestPlan();
  for(const q of draft.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>['background','character','camera','narration','environment'].includes(s.kind));
  modify(draft);
  const saved=await f.post(base+'/creative/draft',{version:1,draft});assert.equal(saved.status,200,JSON.stringify(saved.body));
  return {base,draft,approve:()=>f.post(base+'/creative/approve',{version:saved.body.version,continue:true})};
}

test('approved sequence uses existing local image jobs; target exactly one frame and keep unfinished work',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  mock.state.makeImage=(width,height,index)=>{
    const rgba=Buffer.alloc(width*height*4);
    for(let y=height/4|0;y<height*.8;y++)for(let x=width/3|0;x<width*.65;x++){
      const i=(y*width+x)*4;rgba[i]=90+index;rgba[i+1]=170;rgba[i+2]=210;rgba[i+3]=255;
    }
    return encodePng({width,height,rgba});
  };
  const f=await app(t,{mock});
  const {base,draft,approve}=await project(f);
  assert.equal((await f.get(base+'/sequences')).status,409);
  assert.equal((await approve()).status,200);
  const shown=await f.get(base+'/sequences');
  assert.equal(shown.status,200);
  assert.equal(shown.body.assets.length,5);
  assert.equal((await f.post(base+'/sequences',{})).status,409,'large batches need confirmation');
  const q=draft.scenes[0].production.shots[1], seq=q.sequences.find(s=>s.kind==='character');
  const request={shotId:q.id,sequenceId:seq.id,frame:2};
  const started=await f.post(base+'/sequences',request);
  assert.equal(started.status,202,JSON.stringify(started.body));
  await until(async()=>(await job(f,started.body.id))?.state==='completed');
  const after=(await f.get(base+'/sequences')).body.assets.find(a=>a.candidates.length);
  assert.equal(after.uses.length,2);
  assert.equal(after.uses[1].frame,2);
  assert.equal(mock.state.submissions,1);
  const scoped={fingerprint:after.fingerprint,candidateId:after.candidates[0].id};
  assert.equal((await f.post(base+'/sequences/approve-frames',scoped)).status,409);
  const prep=await f.post(base+'/sequences/prepare',scoped);
  assert.equal(prep.status,202,JSON.stringify(prep.body));
  await until(async()=>(await job(f,prep.body.id))?.state==='completed');
  assert.equal((await f.post(base+'/sequences/approve-frames',scoped)).status,200);
  const bound=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===scoped.fingerprint);
  assert.ok(bound.binding.approved);
  assert.ok(bound.candidates[0].prepared.geometry.width<bound.candidates[0].prepared.geometry.w);
  assert.equal(mock.state.submissions,1,'preparing and approving a frame do not invoke ComfyUI');
  assert.equal((await f.post(base+'/sequences',request)).status,409,'an existing candidate prevents needless regeneration');
  const replace=await f.post(base+'/sequences',{...request,replace:true,confirm:true});
  assert.equal(replace.status,202);
  await until(async()=>(await job(f,replace.body.id))?.state==='completed');
  const versions=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===after.fingerprint).candidates;
  assert.equal(versions.length,2);
  assert.notEqual(versions[0].meta.seed,versions[1].meta.seed);
  const repeat=await f.post(base+'/sequences',{...request,replace:true,confirm:true,seed:versions[0].meta.seed});
  assert.equal(repeat.status,202);
  await until(async()=>(await job(f,repeat.body.id))?.state==='completed');
  assert.equal((await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===after.fingerprint).candidates[0].meta.seed,versions[0].meta.seed);
  // the image model can be chosen for a run instead of the Settings default for characters
  assert.equal((await f.post(base+'/sequences',{...request,replace:true,confirm:true,model:'flux'})).status,400);
  const chosen=await f.post(base+'/sequences',{...request,replace:true,confirm:true,model:'sdxl'});
  assert.equal(chosen.status,202,JSON.stringify(chosen.body));
  await until(async()=>(await job(f,chosen.body.id))?.state==='completed');
  const models=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===after.fingerprint).candidates.map(c=>c.model);
  assert.equal(models.filter(m=>m==='sdxl').length,1);assert.equal(models.filter(m=>m==='animagine').length,3);
  // a frame's own model wins over the run's choice, and anything else is refused
  assert.equal((await f.post(base+'/sequences',{...request,replace:true,confirm:true,models:{[after.fingerprint]:'flux'}})).status,400);
  const mine=await f.post(base+'/sequences',{...request,replace:true,confirm:true,model:'animagine',models:{[after.fingerprint]:'sdxl'}});
  assert.equal(mine.status,202,JSON.stringify(mine.body));
  await until(async()=>(await job(f,mine.body.id))?.state==='completed');
  const later=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===after.fingerprint).candidates.map(c=>c.model);
  assert.equal(later.filter(m=>m==='sdxl').length,2);
  // regenerating a whole selection remakes only the frames that already have an image, and always needs confirmation
  assert.equal((await f.post(base+'/sequences',{shotId:q.id,replace:true})).status,409);
  const before=mock.state.submissions;
  const all=await f.post(base+'/sequences',{shotId:q.id,replace:true,confirm:true});
  assert.equal(all.status,202,JSON.stringify(all.body));
  await until(async()=>(await job(f,all.body.id))?.state==='completed');
  assert.equal(mock.state.submissions,before+1);
});

test('importing a prepared PNG creates a review candidate without invoking ComfyUI or touching the legacy scene picture',async t=>{
  const f=await app(t);const {base,approve}=await project(f);
  const approved=await approve();assert.equal(approved.status,200);
  const report=(await f.get(base+'/sequences')).body, key=report.assets[0].fingerprint;
  const bytes=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255)});
  const route=f.url()+'/api'+base+'/sequences/import/';
  const upload=key=>fetch(route+key,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'plate.png'},body:bytes});
  assert.equal((await upload('0'.repeat(32))).status,404);
  const saved=await upload(key);assert.equal(saved.status,201,await saved.clone().text());
  const item=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===key);
  assert.equal(item.candidates.length,1);assert.equal(item.binding,null);
  assert.equal(item.candidates[0].model,'local-import');
  assert.ok((await f.state()).scenes.every(s=>s.asset_id===null));
});

test('approval rejects timed poses that cannot be compiled without harming another project',async t=>{
  const f=await app(t);
  const {approve,base}=await project(f,draft=>{
    const s=draft.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
    s.poses=['0s - initial','1s - slight turn','2s - turn','3s - look','4s - wait'];
    s.frameHint=5;
  });
  const failed=await approve();assert.equal(failed.status,400,JSON.stringify(failed.body));
  assert.match(JSON.stringify(failed.body),/Timed poses require one image per pose/);
  assert.equal((await f.get(base+'/sequences')).status,409);
  const other=await project(f);assert.equal((await other.approve()).status,200);
  assert.equal((await f.state()).projects.length,2);
});

// Flite is an optional system library. Tests of Flite itself are skipped, with the reason, where it is not installed.
const {runSpeech}=await import('../app/server/audio/engine.mjs');
const fliteMissing=await runSpeech('Hi.',new AbortController().signal).then(()=>false,()=>'The Flite speech library is not installed.');

test('selected local dialogue voice is saved, synthesized and reflected in production status',{skip:fliteMissing},async t=>{
  const voice='cmu_us_kal',line='Look there.';
  const signal=new AbortController().signal;
  const [expected,defaultVoice]=await Promise.all([runSpeech(line,signal,voice),runSpeech(line,signal)]);
  assert.notDeepEqual(expected.bytes,defaultVoice.bytes);
  const f=await app(t);
  let sequenceId;
  const {base,approve}=await project(f,draft=>{
    const shot=draft.scenes[0].production.shots[0],narration=shot.sequences.find(s=>s.kind==='narration');
    sequenceId=narration.id;Object.assign(narration,{kind:'dialogue',description:line,subjectId:'traveler'});
  });
  const approved=await approve();assert.equal(approved.status,200,JSON.stringify(approved.body));
  assert.equal((await f.post(base+'/sequences/voice',{sequenceId,voice})).status,200);
  const result=await f.post(base+'/sequences/audio',{sequenceId});assert.equal(result.status,202,JSON.stringify(result.body));
  await until(async()=>(await job(f,result.body.id))?.state==='completed');
  const state=await f.state();
  const wav=state.assets.find(a=>a.mime==='audio/wav');
  assert.ok(wav);
  const bytes=await (await fetch(f.url()+'/api/assets/'+wav.id)).arrayBuffer();
  assert.deepEqual(Buffer.from(bytes),expected.bytes);
  const info=(await f.get(base+'/sequences')).body.audio.find(a=>a.id===sequenceId);
  assert.equal(info.voice,voice);assert.equal(info.hasAudio,true);
});

test('older frame versions remain pageable, preparable and approvable',async t=>{
 const f=await app(t),{base,approve}=await project(f);
 assert.equal((await approve()).status,200);
 const key=(await f.get(base+'/sequences')).body.assets.find(a=>a.role==='background').fingerprint;
 const ids=[];
 for(let i=0;i<11;i++){
  const data=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255-i*2)});
  const r=await fetch(f.url()+'/api'+base+'/sequences/import/'+key,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'plate.png'},body:data});
  assert.equal(r.status,201,await r.clone().text());ids.push((await r.json()).id);
 }
 const sheet=() => f.get(base+'/sequences').then(r=>r.body.assets.find(a=>a.fingerprint===key));
 assert.equal((await sheet()).candidateCount,11);assert.equal((await sheet()).candidates.length,8);
 const history=await f.get(base+'/sequences/history/'+key);
 assert.equal(history.status,200);assert.ok(history.body.next);
 const older=await f.get(base+'/sequences/history/'+key+'?before='+history.body.next);
 assert.equal(older.body.next,null);assert.equal(older.body.items.length,3);
 const old=older.body.items.at(-1).id;
 const prep=await f.post(base+'/sequences/prepare',{fingerprint:key,candidateId:old});
 assert.equal(prep.status,202,JSON.stringify(prep.body));
 await until(async()=>(await job(f,prep.body.id))?.state==='completed');
 assert.equal((await f.post(base+'/sequences/approve-frames',{fingerprint:key,candidateId:old})).status,200);
 const latest=await sheet();
 assert.equal(latest.binding.original_id,old);
 assert.ok(latest.candidates.find(c=>c.id===old)?.prepared);
});

test('failed timed audio jobs retry the saved operation, not a file picker',async t=>{
 const f=await app(t);
 let sequenceId;
 const {base,approve}=await project(f,draft=>{
  const shot=draft.scenes[0].production.shots[0],narration=shot.sequences.find(s=>s.kind==='narration');
  sequenceId=narration.id;Object.assign(narration,{kind:'music',description:'Imported music'});
 });
 assert.equal((await approve()).status,200);
 const start=await f.post(base+'/sequences/audio',{sequenceId});assert.equal(start.status,202);
 await until(async()=>(await job(f,start.body.id))?.state==='failed');
 const original=await job(f,start.body.id);
 assert.equal(original.sequenceRetry,true);
 assert.equal(original.importRetry,false);
 const retry=await f.post('/jobs/'+start.body.id+'/sequence-retry',{});
 assert.equal(retry.status,202,JSON.stringify(retry.body));
 await until(async()=>(await job(f,retry.body.id))?.state==='failed');
 assert.equal((await job(f,retry.body.id)).name,original.name);
 const snapshot=(await f.get(base+'/creative')).body;
 const version=snapshot.version??2+1;
 const unlocked=await f.post(base+'/creative/unlock',{version});
 assert.equal(unlocked.status,200,JSON.stringify(unlocked.body));
 const stale=await f.post('/jobs/'+start.body.id+'/sequence-retry',{});
 assert.equal(stale.status,409);assert.match(JSON.stringify(stale.body),/Creative Plan has changed/);
});

test('script narration edits invalidate only the linked audio and keep recordings in history',async t=>{
 const f=await app(t),{base,draft,approve}=await project(f);
 const ok=await approve();assert.equal(ok.status,200);
 const q=draft.scenes[0].production.shots[0],voice=q.sequences.find(s=>s.kind==='narration').id;
 // This test is about invalidation, not a particular engine: without Flite, use an installed macOS voice.
 if(fliteMissing){
  const {voiceOptions}=await import('../app/server/sequence/audio.mjs');
  const system=voiceOptions().find(v=>v.id.startsWith('mac:'));
  if(!system)return t.skip(fliteMissing+' No macOS voice is available either.');
  assert.equal((await f.post(base+'/sequences/voice',{sequenceId:voice,voice:system.id})).status,200);
 }
 const prepared=await f.post(base+'/sequences/audio',{sequenceId:voice});
 await until(async()=>(await job(f,prepared.body.id))?.state!=='running');
 assert.equal((await job(f,prepared.body.id)).state,'completed');
 const first=(await f.get(base+'/sequences')).body.audio.find(a=>a.id===voice);
 const replacement=await f.post(base+'/sequences/audio',{sequenceId:voice,replaceSpeech:true});
 await until(async()=>(await job(f,replacement.body.id))?.state==='completed');
 const version=(await f.get(base+'/sequences')).body.audio.find(a=>a.id===voice).versions[0];
 assert.equal(version.assetId,first.assetId);
 const restore=await f.post(base+'/sequences/audio-restore',{sequenceId:voice,versionId:version.id});assert.equal(restore.status,200);
 const unlocked=await f.post(base+'/creative/unlock',{version:ok.body.version});
 assert.equal(unlocked.status,200,JSON.stringify(unlocked.body));
 const edited=structuredClone(unlocked.body.draft);
 edited.scenes[0].narration='A lantern lit the path. Then the trees seemed to lean closer.';
 const save=await f.post(base+'/creative/draft',{version:unlocked.body.version,draft:edited});
 assert.equal(save.status,200,JSON.stringify(save.body));
 assert.equal(save.body.draft.scenes[0].production.shots[0].sequences.find(s=>s.id===voice).description,'A lantern lit the path.');
 const approved=await f.post(base+'/creative/approve',{version:save.body.version});assert.equal(approved.status,200);
 const changed=(await f.get(base+'/sequences')).body.audio.find(a=>a.id===voice);
 assert.equal(changed.hasAudio,false);
 assert.ok(changed.versions.some(v=>v.assetId===first.assetId&&!v.compatible));
 assert.equal((await f.post(base+'/sequences/audio-restore',{sequenceId:voice,versionId:version.id})).status,409);
});

test('creative approval is separate from unsupported animation and missing artwork readiness',async t=>{
  const f=await app(t);
  const one=await project(f,draft=>{
    const q=draft.scenes[0].production.shots[0];
    q.sequences.find(s=>s.kind==='character').method='rig';
  });
  const response=await one.approve();
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.equal((await f.post(one.base+'/sequences/preview',{all:true})).status,409);
  const two=await project(f,draft=>{
    const q=draft.scenes[0].production.shots[0];
    q.sequences.find(s=>s.kind==='background').end=q.seconds-1;
  });
  const coverage=await two.approve();
  assert.equal(coverage.status,200,JSON.stringify(coverage.body));
  assert.equal((await f.post(two.base+'/sequences/preview',{all:true})).status,409);
});

test('Generation Quality override drives the actual frame count and checkpoint settings',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});
  const {base}=await project(f);
  const current=(await f.state()).creative[base.split('/').at(-1)];
  const updated=await f.post(base+'/creative/config',{version:current.version,config:{...current.config,generation:{...current.config.generation,quality:'Premium'}}});
  assert.equal(updated.status,200,JSON.stringify(updated.body));
  const ok=await f.post(base+'/creative/approve',{version:updated.body.version});
  assert.equal(ok.status,200,JSON.stringify(ok.body));
  const sheet=(await f.get(base+'/sequences')).body;
  const shot=sheet.shots[0],walk=shot.sequences.find(s=>s.kind==='character');
  const requirements=sheet.assets.filter(a=>a.uses.some(u=>u.sequenceId===walk.id));
  assert.equal(requirements.length,8);
  const result=await f.post(base+'/sequences/inspect-generation',{sequenceId:walk.id,frame:6});
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal(result.body.items[0].steps,35);
  assert.equal(mock.state.submissions,0);
});

test('review tokens reject an edited shot, preserving unrelated approvals',async t=>{
 const {sequenceControlFixture}=await import('./helpers/sequence-control-fixture.mjs');
 const f=await app(t),{scope,shot,other,camera}=await sequenceControlFixture(f);
 const first=await f.post(scope+'/preview',{shotId:shot.id});
 assert.equal(first.status,200);
 const otherVersion=(await f.post(scope+'/preview',{shotId:other.id})).body.reviewVersions;
 assert.equal((await f.post(scope+'/approve-shots',{shotId:other.id,expectedVersions:otherVersion})).status,200);
 assert.equal((await f.post(scope+'/adjust-motion',{sequenceId:camera,speed:1,intensity:1.5})).status,200);
 const stale=await f.post(scope+'/approve-shots',{shotId:shot.id,expectedVersions:first.body.reviewVersions});
 assert.equal(stale.status,409);
 assert.match(JSON.stringify(stale.body),/versions changed/);
 const sheet=(await f.get(scope)).body;
 assert.equal(sheet.approvals.shots.find(s=>s.id===other.id).approved,true);
 assert.equal(sheet.approvals.shots.find(s=>s.id===shot.id).approved,false);
 const next=await f.post(scope+'/preview',{shotId:shot.id});
 assert.notDeepEqual(next.body.reviewVersions,first.body.reviewVersions);
 assert.equal((await f.post(scope+'/approve-shots',{shotId:shot.id,expectedVersions:next.body.reviewVersions})).status,200);
});


test('subject-aware refinement preserves the source and approved cutout',async t=>{
  const source=process.env.WANDERER_NATIVE_CUTOUT_FIXTURE;
  if(process.platform!=='darwin'||!source){t.skip('Requires macOS Vision and a local subject PNG fixture.');return;}
  const {readFile}=await import('node:fs/promises');
  const {decodePng}=await import('../app/server/imagegen/matte.mjs');
  const f=await app(t),{base,approve}=await project(f);
  assert.equal((await approve()).status,200);
  const key=(await f.get(base+'/sequences')).body.assets.find(a=>a.role==='character').fingerprint;
  const req=await fetch(f.url()+'/api'+base+'/sequences/import/'+key,{method:'POST',
    headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'subject.png'},body:await readFile(source)});
  assert.equal(req.status,201,await req.clone().text());
  const info=async()=>(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===key);
  const original=(await info()).candidates[0].id,scope={fingerprint:key,candidateId:original};
  async function prep(options){
    const result=await f.post(base+'/sequences/prepare',{...scope,...options});
    assert.equal(result.status,202,JSON.stringify(result.body));
    const state=await until(async()=>{const j=await job(f,result.body.id);return j?.state!=='running'?j:null;},'cutout job did not finish',75000);
    assert.equal(state.state,'completed',state.detail);
  }
  await prep({});
  assert.equal((await f.post(base+'/sequences/approve-frames',scope)).status,200);
  const old=(await info()).binding;
  assert.equal(old.original_id,original);
  assert.equal((await f.post(base+'/sequences/prepare',{fingerprint:key,refineCutout:true})).status,400);
  await prep({refineCutout:true});
  const next=await info(),draft=next.candidates.find(c=>c.meta.cutoutSource===original);
  assert.ok(draft?.prepared);
  assert.notEqual(draft.id,original);
  assert.deepEqual(next.binding,old);
  const {rgba}=decodePng(await f.file('/assets/'+draft.prepared.asset_id));
  assert.ok(rgba.some((v,i)=>i%4===3&&v===0),'new cutout contains fully transparent pixels');
  await prep({refineCutout:true});
  assert.equal((await info()).candidates.filter(c=>c.meta.cutoutSource===original).length,1);
  assert.deepEqual((await info()).binding,old);
  assert.equal((await f.post(base+'/sequences/approve-frames',{fingerprint:key,candidateId:draft.id})).status,200);
  assert.equal((await info()).binding.original_id,draft.id);
  await prep({candidateId:draft.id,refineCutout:true});
  const tightened=await info();
  assert.equal(tightened.binding.original_id,draft.id);
  const tightDraft=tightened.candidates.find(c=>c.meta.matteMethod==='mac-subject-tight-v1');
  assert.ok(tightDraft?.prepared);
  assert.equal(tightDraft.meta.cutoutSource,original);

});

test('offline ComfyUI reports unverified capabilities and does not enqueue sequence image work',async t=>{
  const mock=await mockComfy();
  const f=await app(t,{mock});const {base,approve}=await project(f);
  assert.equal((await approve()).status,200,'planning approval does not depend on generated artwork');
  await mock.close();
  const status=(await f.get('/imagegen/status')).body;
  assert.equal(status.connection.ok,false);
  assert.ok(status.localProduction.length>0&&status.localProduction.every(x=>x.state==='unverified'));
  const before=(await f.state()).jobs.length;
  const rejected=await f.post(base+'/sequences',{confirm:true});
  assert.ok(rejected.status>=400,JSON.stringify(rejected.body));
  assert.equal((await f.state()).jobs.length,before);
  assert.equal(mock.state.submissions,0);
});

test('reviewed endpoint repair preserves prepared artwork and unrelated approvals after creative reapproval',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const f=await app(t);
  const {base,draft,approve}=await project(f,d=>{
    const scene=d.scenes[0];scene.narration='';
    for(const [i,shot] of scene.production.shots.entries()){
      shot.camera='Static';shot.fields.Narration='';shot.motions=[];
      shot.sequences=[{...newSequence(shot.seconds),id:shot.id+'-full',fullFrame:true,subjectId:'cedar-forest',name:'Complete shot',description:'Complete forest composition',method:i===0?'frames':'static',frameHint:i===0?2:1,poses:i===0?['0s - Traveler faces forward',(shot.seconds-1)+'s - Traveler turns']:[]}];
    }
  });
  const approved=await approve();assert.equal(approved.status,200,JSON.stringify(approved.body));
  const [shot,other]=draft.scenes[0].production.shots,scope=base+'/sequences';
  const initial=(await f.get(scope)).body;
  assert.equal(initial.assets.length,3);
  for(const [i,asset] of initial.assets.entries()){
    const rgba=Buffer.alloc(32*32*4,255);rgba[0]=20+i*50;
    const image=encodePng({width:32,height:32,rgba});
    const imported=await fetch(f.url()+'/api'+scope+'/import/'+asset.fingerprint,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'fixture.png'},body:image});
    assert.equal(imported.status,201,await imported.clone().text());
  }
  const prep=await f.post(scope+'/prepare',{});assert.equal(prep.status,202,JSON.stringify(prep.body));
  await until(async()=>(await job(f,prep.body.id))?.state==='completed','Prepare fixture',30000);
  assert.equal((await f.post(scope+'/approve-frames',{})).status,200);
  const preview=await f.post(scope+'/preview',{all:true,fps:30});assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal((await f.post(scope+'/approve-shots',{fps:30,expectedVersions:preview.body.reviewVersions})).status,200);
  const compose=await f.post(base+'/compose/approve',{version:0,fps:30});assert.equal(compose.status,200,JSON.stringify(compose.body));
  const before=(await f.get(scope)).body;
  assert.equal(before.approvals.visuals,true);assert.equal(before.approvals.compose,true);
  const unlocked=await f.post(base+'/creative/unlock',{version:approved.body.version});
  assert.equal(unlocked.status,200,JSON.stringify(unlocked.body));
  const changed=structuredClone(unlocked.body.draft),target=changed.scenes[0].production.shots[0];
  target.sequences[0].poses[1]=target.seconds+'s - Traveler turns';
  const saved=await f.post(base+'/creative/draft',{version:unlocked.body.version,draft:changed});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const proposal=await f.post(base+'/creative/timing-repair',{version:saved.body.version});
  assert.equal(proposal.status,200,JSON.stringify(proposal.body));assert.equal(proposal.body.repairable,1);
  const repaired=await f.post(base+'/creative/timing-repair',{version:saved.body.version,proposal:proposal.body.proposal,confirm:true,selected:proposal.body.changes.map(c=>c.id)});
  assert.equal(repaired.status,200,JSON.stringify(repaired.body));assert.equal(repaired.body.approved,null);
  assert.equal(repaired.body.draft.scenes[0].production.shots[0].sequences[0].poses[1],(target.seconds-.5)+'s - Traveler turns');
  const again=await f.post(base+'/creative/approve',{version:repaired.body.version,continue:true});assert.equal(again.status,200,JSON.stringify(again.body));
  const after=(await f.get(scope)).body;
  const bindings=sheet=>sheet.assets.map(a=>[a.fingerprint,a.binding?.asset_id,a.binding?.approved]).sort((a,b)=>a[0].localeCompare(b[0]));
  assert.deepEqual(bindings(after),bindings(before));
  assert.ok(after.approvals.shots.find(s=>s.id===other.id).approved);
  assert.equal(after.approvals.shots.find(s=>s.id===shot.id).approved,false);
  assert.equal(after.approvals.shots.find(s=>s.id===shot.id).ready,true);
  assert.equal(after.approvals.compose,false);
  const blocked=await f.post(base+'/export',{sceneId:null,resolution:'720p',fps:30,quality:'draft',captions:'off',transition:'Cut'});
  assert.equal(blocked.status,409,JSON.stringify(blocked.body));
  const updated=await f.post(scope+'/preview',{shotId:shot.id,fps:30});
  assert.equal(updated.status,200,JSON.stringify(updated.body));
  assert.notDeepEqual(updated.body.reviewVersions[shot.id],preview.body.reviewVersions[shot.id]);
  assert.equal((await f.post(scope+'/approve-shots',{shotId:shot.id,fps:30,expectedVersions:updated.body.reviewVersions})).status,200);
  assert.equal((await f.post(base+'/compose/approve',{version:0,fps:30})).status,200);
  assert.equal((await f.get(scope)).body.approvals.compose,true);
});

test('full-frame primary object reference is reconciled, counted and selectable',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});
  const {base,approve}=await project(f,draft=>{
    for(const q of draft.scenes[0].production.shots){
      const bg=q.sequences.find(s=>s.kind==='background');
      q.sequences=[{...bg,fullFrame:true,method:'static',track:'full-frame',description:'Traveler holding a brass lantern in the forest',poses:[],frameHint:1,stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same lantern',visibleSubjectIds:['lantern'],primaryConditioningId:'lantern'}]},...q.sequences.filter(s=>s.kind==='narration')];
    }
  });
  assert.equal((await approve()).status,200);
  const initial=await f.get(base+'/sequences');
  assert.equal(initial.status,200,JSON.stringify(initial.body));
  const key='object:lantern';
  const required=initial.body.references.find(r=>r.key===key);
  assert.ok(required,'full-frame object needs its own persistent requirement');
  assert.equal(initial.body.referenceNeeds.find(r=>r.key===key)?.stage,'missing');
  assert.equal(initial.body.referenceReadiness.find(r=>r.key===key)?.id,required.id);
  assert.equal(initial.body.missingReferences.find(r=>r.key===key)?.id,required.id);
  assert.equal(mock.state.submissions,0,'local reconciliation never renders an image');
  const started=await f.post(base+'/sequences/production-assets',{referencesOnly:true,referenceMode:'missing',referenceKeys:[key],confirm:true});
  assert.equal(started.status,202,JSON.stringify(started.body));
  assert.deepEqual(started.body.referenceIds,[required.id]);
  await until(async()=>(await job(f,started.body.id))?.state==='completed');
  assert.equal(mock.state.submissions,1);
  const after=await f.get(base+'/sequences');
  assert.equal(after.body.referenceReadiness.find(r=>r.key===key)?.stage,'review');
  assert.equal(after.body.referenceNeeds.find(r=>r.key===key)?.stage,'review');
  assert.equal(after.body.references.filter(r=>r.key===key).length,1);
  assert.equal(after.body.missingReferences.some(r=>r.key===key),false);
});
