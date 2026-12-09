import test from 'node:test';
import assert from 'node:assert/strict';
import { app, mockComfy, sceneFor, job, request, until, sleep } from './helpers/imagegen-fixtures.mjs';

// The heavy-job lock holder, as the engine reports it.
const busy=async f=>(await f.get('/imagegen/status')).body.busy;

// P1: a cancelled ComfyUI job may keep rendering. The heavy-job lock must stay with it until ComfyUI confirms a terminal state.

test('unconfirmed cancellation keeps the heavy lock; no second heavy job starts while ComfyUI still runs the cancelled one',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.hold();mock.state.ignoreCancel=true;
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  assert.equal((await f.post(`/jobs/${r.body.id}/cancel`)).status,202);
  await until(async()=>(await job(f,r.body.id))?.state==='cancelled');
  const submitted=mock.state.submissions;
  assert.ok((await busy(f)),'the heavy lock is held while the cancelled ComfyUI job is still running');
  const next=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  assert.equal(next.status,409);assert.match(next.body.error,/Another heavy job is running|video render is running/);
  await sleep(100);
  assert.equal(mock.state.submissions,submitted,'nothing new is submitted to ComfyUI');
  mock.release();                       // ComfyUI reaches its own terminal state
  await until(async()=>!(await busy(f)),'lock released after the terminal state',8000);
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,202);
});

test('an unreachable ComfyUI does not hold the lock forever: it is released after the bounded window with a visible notice',async t=>{
  const mock=await mockComfy();mock.hold();mock.state.ignoreCancel=true;
  const f=await app(t,{mock,clientOptions:{unresolvedMs:400}});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  assert.equal((await f.post(`/jobs/${r.body.id}/cancel`)).status,202);
  await until(async()=>(await job(f,r.body.id))?.state==='cancelled');
  await mock.close();                   // ComfyUI becomes unreachable
  assert.ok((await busy(f)),'held while the outcome is unknown');
  await until(async()=>!(await busy(f)),'released after the bounded window',5000);
  const notice=(await f.state()).notices?.find(n=>/ComfyUI/.test(n.detail??''));
  assert.ok(notice,'the release is reported to the user');
  assert.match(notice.detail,/released the lock|Check ComfyUI/i);
  await f.stop();
});

test('an unresolved cancellation survives an application restart and keeps protecting the Mac',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.hold();mock.state.ignoreCancel=true;
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  assert.equal((await f.post(`/jobs/${r.body.id}/cancel`)).status,202);
  await until(async()=>(await job(f,r.body.id))?.state==='cancelled');
  await f.stop();
  await f.restart();
  await until(async()=>(await busy(f)),'the restarted app re-holds the lock for the still-running ComfyUI job');
  const submitted=mock.state.submissions;
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,409);
  assert.equal(mock.state.submissions,submitted);
  mock.release();
  await until(async()=>!(await busy(f)),'released once ComfyUI finishes',8000);
});

// P1: reference recipes are checked before every dispatch. Only the item's own recipe and dependencies matter.
import { app as appFixture, mockComfy as mockFixture, job as jobOf, until as untilFixture, sceneFor as sceneForFixture, generateReferences as genRefs } from './helpers/imagegen-fixtures.mjs';
import { configDefault } from '../app/server/creative/schema.mjs';

const refPlan={title:'E',logline:'L',storyArc:'A',
  characters:[{name:'Kael',description:'a young adventurer with a crimson scarf'},{name:'Mira',description:'a tall ranger with silver braids'}],
  environments:[{name:'Temple',description:'a black stone temple'}],
  scenes:[{title:'Arrival',seconds:15,beat:'b',narration:'n',dialogue:[],characters:['Kael','Mira'],environment:'Temple',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]}]};

async function referenceProject(t){
  const mock=await mockFixture();t.after(()=>mock.close().catch(()=>{}));
  const f=await appFixture(t,{mock});
  const {body:{id}}=await f.post('/projects',{title:'E',kind:'Folklore',format:'16:9'});
  await f.post(`/projects/${id}/creative/config`,{version:0,config:{...configDefault,duration:15,quality:'Draft',renderingStyle:'Illustrated'}});
  const d=await f.post(`/projects/${id}/creative/draft`,{version:1,draft:refPlan});
  assert.equal((await f.post(`/projects/${id}/creative/approve`,{version:d.body.version})).status,200);
  await f.post(`/projects/${id}/asset-list/sync`);
  const req=name=>async()=>(await f.state()).imagegen.requirements.find(r=>r.project_id===id&&r.key.toLowerCase().endsWith(':'+name));
  return {f,mock,id,base:`/projects/${id}/imagegen/`,kael:await req('kael')(),mira:await req('mira')(),temple:await req('temple')()};
}

test('a reference whose recipe changes during its batch is not submitted with the old instructions',async t=>{
  const {f,mock,base,kael,temple}=await referenceProject(t);
  const selection={scope:'selected',requirementIds:[kael.id,temple.id]};
  mock.hold(1);
  const inspected=await f.post(base+'plan',selection);
  const started=await f.post(base+'batch',{inspectionId:inspected.body.inspectionId});
  assert.equal(started.status,202,JSON.stringify(started.body));
  await untilFixture(async()=>(await jobOf(f,started.body.id))?.stage.includes('step 4 of'),'first reference is sampling');
  // The batch runs the Temple first. Edit Kael, which is still waiting in the queue, while the Temple is sampling.
  assert.equal((await f.post(`/asset-list/${kael.id}/update`,{description:'a young adventurer with a green cloak'})).status,200);
  mock.release();
  await untilFixture(async()=>(await jobOf(f,started.body.id))?.state!=='running','batch did not finish',8000);
  assert.equal(mock.state.submissions,1,'the changed reference is not submitted');
  const j=await jobOf(f,started.body.id);
  assert.match(j.detail,/changed|recipe/i);
  assert.equal((await f.state()).imagegen.results.length,1,'the finished reference is kept');
});

test('an unrelated change during a reference batch does not stop it',async t=>{
  const {f,mock,base,kael,temple,mira}=await referenceProject(t);
  const selection={scope:'selected',requirementIds:[kael.id,temple.id]};
  mock.hold(1);
  const inspected=await f.post(base+'plan',selection);
  const started=await f.post(base+'batch',{inspectionId:inspected.body.inspectionId});
  assert.equal(started.status,202,JSON.stringify(started.body));
  await untilFixture(async()=>(await jobOf(f,started.body.id))?.stage.includes('step 4 of'),'first reference is sampling');
  assert.equal((await f.post(`/asset-list/${mira.id}/update`,{description:'a tall ranger with copper braids'})).status,200);
  mock.release();
  await untilFixture(async()=>(await jobOf(f,started.body.id))?.state!=='running','batch did not finish',8000);
  assert.equal(mock.state.submissions,2,'both selected references are submitted');
  assert.equal((await f.state()).imagegen.results.length,2);
});

// P1: among compatible versions of one identity, the current approved version is preferred over an older one.
import { selectShotReference } from '../app/shared/image-generation-v2.ts';

test('within one identity the current approved reference is chosen over an older compatible version',()=>{
  const result=selectShotReference([
    {id:'a-older-approved',name:'Kael',kind:'character',enabled:true,available:true,current:false},
    {id:'z-current-approved',name:'Kael',kind:'character',enabled:true,available:true,current:true}],'medium shot','');
  assert.equal(result.selectedId,'z-current-approved');
});

test('shot relevance still decides between different identities',()=>{
  const result=selectShotReference([
    {id:'a-temple',name:'Temple',kind:'background',enabled:true,available:true,current:true},
    {id:'z-kael',name:'Kael',kind:'character',enabled:true,available:true,current:true}],'Kael in a close-up','');
  assert.equal(result.selectedId,'z-kael');
});
