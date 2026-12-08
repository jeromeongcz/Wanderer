import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {app,mockComfy,job,until,sceneFor,request as imageRequest,generateReferences} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const consistent={characterConsistency:true,environmentConsistency:true};
async function sequenceProject(f,{quality='Draft',generation={characterConsistency:false,environmentConsistency:false}}={}){
  const {body:{id}}=await f.post('/projects',{title:'Forest',kind:'Folklore',format:'16:9',premise:'A lantern in the forest.'});
  const base='/projects/'+id;
  const config={...configDefault,duration:8,quality,renderingStyle:'Anime',generation,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  await f.post(base+'/creative/config',{version:0,config});
  const draft=forestPlan();
  for(const q of draft.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>['background','character','camera','narration','environment'].includes(s.kind));
  const saved=await f.post(base+'/creative/draft',{version:1,draft});
  assert.equal((await f.post(base+'/creative/approve',{version:saved.body.version})).status,200);
  const shot=draft.scenes[0].production.shots[1],sequence=shot.sequences.find(s=>s.kind==='character');
  return {id,base,frame:{shotId:shot.id,sequenceId:sequence.id,frame:2}};
}
async function finished(f,started){
  assert.equal(started.status,202,JSON.stringify(started.body));
  await until(async()=>(await job(f,started.body.id))?.state!=='running','job did not finish',8000);
  return job(f,started.body.id);
}
const seeds=mock=>[...mock.state.jobs.values()].map(j=>Object.values(j.workflow).find(n=>n.inputs?.seed!==undefined).inputs.seed);
const sheet=async(f,base)=>(await f.get(base+'/sequences')).body;
const reference=async(f,p)=>{await f.post(p.base+'/asset-list/sync');return (await f.state()).imagegen.requirements.find(r=>r.project_id===p.id&&r.kind==='character');};
const makeReference=(f,p,r)=>generateReferences(f,p.id,{scope:'selected',requirementIds:[r.id],confirm:true});

test('another reference uses a new seed, also after the previous one was discarded',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f,{generation:consistent}),r=await reference(f,p);
  await finished(f,await makeReference(f,p,r));
  await finished(f,await makeReference(f,p,r));
  for(const result of (await f.state()).imagegen.results)assert.equal((await f.post('/imagegen/results/'+result.id+'/discard')).status,200);
  await finished(f,await makeReference(f,p,r));
  assert.equal(new Set(seeds(mock)).size,3);
});

test('an automatic retry changes the seed, and a later request does not repeat a failed one',async t=>{
  const mock=await mockComfy({badImage:true});t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f,{quality:'Cinematic',generation:{...consistent,maxRetries:1}}),r=await reference(f,p);
  assert.equal((await finished(f,await makeReference(f,p,r))).state,'failed');
  assert.equal(seeds(mock).length,2,'one automatic retry');
  await finished(f,await makeReference(f,p,r));
  assert.equal(new Set(seeds(mock)).size,4);
});

test('generating a discarded frame again does not recreate it',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f);
  const go=async()=>finished(f,await f.post(p.base+'/sequences',p.frame));
  await go();
  const first=(await sheet(f,p.base)).assets.find(a=>a.candidates.length).candidates[0];
  assert.equal((await f.post('/imagegen/results/'+first.id+'/discard')).status,200);
  await go();
  const second=(await sheet(f,p.base)).assets.find(a=>a.candidates.length).candidates[0];
  assert.notEqual(second.meta.seed,first.meta.seed);
});

test('reference candidates stay listed after other work fills the newest-300 list',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f,{generation:consistent}),r=await reference(f,p);
  await finished(f,await makeReference(f,p,r));
  const [mine]=(await f.state()).imagegen.results;
  const other=await sceneFor(f);
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));
  const asset=db.prepare('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)');
  const result=db.prepare("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate','{}',?,NULL)");
  for(let i=0;i<300;i++){asset.run('other-'+i,other.scene,'x','image/png',100,Date.now());result.run('other-'+i,mine.job_id,other.scene,other.project,Date.now()+1000+i);}
  db.close();
  assert.ok(!(await f.state()).imagegen.results.some(x=>x.id===mine.id),'it has left the shared list');
  assert.deepEqual((await sheet(f,p.base)).referenceCandidates.map(x=>x.id),[mine.id]);
});

test('app state omits bulky provenance that sequence details still provide',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f);
  await finished(f,await f.post(p.base+'/sequences',p.frame));
  const [listed]=(await f.state()).imagegen.results;
  assert.equal(listed.meta.dispatchedWorkflow,undefined);
  assert.equal(listed.meta.compiler,undefined);
  assert.ok(Number.isFinite(listed.meta.seconds));
  const detailed=(await sheet(f,p.base)).assets.find(a=>a.candidates.length).candidates[0];
  assert.ok(detailed.meta.dispatchedWorkflow);
});

test('sampling steps are coalesced into far fewer change events',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),{scene}=await sceneFor(f);
  const stop=new AbortController();let events=0;
  const stream=await fetch(f.url()+'/api/events',{signal:stop.signal});
  const reading=(async()=>{for await(const chunk of stream.body)events+=Buffer.from(chunk).toString().split('event: change').length-1;})().catch(()=>{});
  const done=await finished(f,await f.post(`/scenes/${scene}/imagegen/generate`,{...imageRequest,sampling:{steps:60}}));
  stop.abort();await reading;
  assert.equal(done.state,'completed');
  assert.ok(events>0&&events<20,events+' events for 60 steps');
});

test('segmentation keeps the heavy-job lock alive and cancelling it stops ComfyUI',async t=>{
  const mock=await mockComfy({matte:true});t.after(()=>mock.close());
  const f=await app(t,{mock}),p=await sequenceProject(f);
  await finished(f,await f.post(p.base+'/sequences',p.frame));
  const row=(await sheet(f,p.base)).assets.find(a=>a.candidates.length);
  t.mock.timers.enable({apis:['setInterval']});
  const started=await f.post(p.base+'/sequences/prepare',{fingerprint:row.fingerprint,candidateId:row.candidates[0].id,segment:true});
  assert.equal(started.status,202,JSON.stringify(started.body));
  await until(async()=>mock.state.submissions===2,'segmentation was not submitted');
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));
  db.prepare('UPDATE heavy_lock SET heartbeat=1').run();
  t.mock.timers.tick(10_000);
  assert.ok(db.prepare('SELECT heartbeat FROM heavy_lock').get().heartbeat>1,'heartbeat refreshed');
  db.close();
  t.mock.timers.reset();
  const promptId=[...mock.state.jobs.keys()].at(-1);
  assert.equal((await f.post('/jobs/'+started.body.id+'/cancel')).status,202);
  await until(async()=>mock.state.calls.some(([kind,id])=>kind==='cancel'&&id===promptId),'ComfyUI was not told to stop');
  await until(async()=>(await job(f,started.body.id))?.state==='cancelled');
});
