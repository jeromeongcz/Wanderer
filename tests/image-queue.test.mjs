// The image queue against a fake ComfyUI: one image at a time, later requests wait their turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import {app,mockComfy,until,job,sceneFor,request} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

async function setup(t){
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),project=await sequenceControlFixture(f,{fullFrame:true});
  const sheet=(await f.get(project.scope)).body,assets=sheet.assets.filter(a=>a.candidates.length);
  const remake=(asset,positive)=>f.post(project.scope,{corrections:{[asset.fingerprint]:{positive}},replace:true,confirm:true});
  const finished=id=>until(async()=>{const j=await job(f,id);return j&&!['running','queued'].includes(j.state)&&j;},'job never finished');
  // A third request that is not one of the two pictures: a plain scene image.
  const {scene}=await sceneFor(f),other=()=>f.post(`/scenes/${scene}/imagegen/generate`,request);
  return {mock,f,project,assets,remake,finished,other};
}

test('a second and third request wait, then run one at a time in order',async t=>{
  const {mock,f,project,assets,remake,finished,other}=await setup(t),[one,two]=assets;
  mock.hold();
  const a=await remake(one,'first'),b=await remake(two,'second'),c=await other();
  assert.deepEqual([a.status,b.status,c.status],[202,202,202],JSON.stringify([a.body,b.body,c.body]));
  assert.equal(a.body.queued,undefined);assert.equal(b.body.queued,true);assert.equal(c.body.queued,true);
  await until(()=>mock.state.submissions===1);
  assert.equal((await job(f,b.body.id)).state,'queued');
  assert.equal((await job(f,c.body.id)).stage,'Waiting for its turn');
  assert.equal(mock.state.submissions,1,'nothing else is sent while one runs');
  mock.release();
  for(const run of [a,b,c])assert.equal((await finished(run.body.id)).state,'completed');
  assert.equal(mock.state.submissions,3);
  const sent=[...mock.state.jobs.values()].map(j=>JSON.stringify(j.workflow));
  assert.match(sent[0],/first/);assert.match(sent[1],/second/);
  const again=await remake(one,'again');
  assert.equal(again.status,202,'a finished picture can be asked for again');
  assert.equal((await finished(again.body.id)).state,'completed');
  const made=(await f.get(project.scope)).body.assets.find(x=>x.fingerprint===one.fingerprint).candidates.filter(x=>!one.candidates.some(o=>o.id===x.id));
  assert.equal(made.length,2);assert.notEqual(made[0].meta.seed,made[1].meta.seed,'a repeat request must differ');
});

test('a picture already generating or waiting cannot be added again',async t=>{
  const {mock,f,project,assets,remake,finished}=await setup(t),[one,two]=assets;
  mock.hold();
  const [a,twin]=await Promise.all([remake(one,'first'),remake(one,'double click')]);
  assert.deepEqual([a.status,twin.status].sort(),[202,409],'simultaneous requests: exactly one is accepted');
  const b=await remake(two,'second');
  for(const asset of [one,two]){
    const dup=await remake(asset,'duplicate');
    assert.equal(dup.status,409);assert.match(dup.body.error,/already generating or waiting/);
  }
  const live=(await f.state()).jobs.filter(j=>j.imagegen&&['running','queued'].includes(j.state));
  assert.deepEqual(live.flatMap(j=>j.targets).sort(),[one.fingerprint,two.fingerprint].sort());
  await f.post(`/jobs/${b.body.id}/cancel`,{});
  assert.equal((await remake(two,'after cancel')).status,202,'cancelling frees the picture');
  mock.release();
  await until(async()=>(await f.state()).jobs.filter(j=>j.imagegen).every(j=>!['running','queued'].includes(j.state)));
  assert.equal(mock.state.submissions,2);
});

test('a waiting job can be cancelled, and the next one still runs',async t=>{
  const {mock,f,assets,remake,finished,other}=await setup(t),[one,two]=assets;
  mock.hold();
  const a=await remake(one,'first'),b=await remake(two,'second'),c=await other();
  assert.equal((await f.post(`/jobs/${b.body.id}/cancel`,{})).status,202);
  mock.release();
  assert.equal((await finished(a.body.id)).state,'completed');
  assert.equal((await finished(c.body.id)).state,'completed');
  assert.equal((await job(f,b.body.id)).state,'cancelled');
  assert.equal(mock.state.submissions,2);
});

test('a waiting job is not generated when the image settings change before its turn',async t=>{
  const {mock,f,assets,remake,finished}=await setup(t),[one,two]=assets;
  mock.hold();
  const a=await remake(one,'first'),b=await remake(two,'second');
  const saved=await f.post('/imagegen/settings',{quality:(await f.get('/imagegen/status')).body.settings.quality==='draft'?'high':'draft'});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  await f.post(`/jobs/${a.body.id}/cancel`,{});
  const late=await finished(b.body.id);
  assert.equal(late.state,'failed');assert.match(late.detail,/changed while this was waiting/);
  assert.equal(mock.state.submissions,1);
});

test('waiting jobs do not start by themselves after a restart, and the line is capped',async t=>{
  const {mock,f,assets,remake,other}=await setup(t),[one,two]=assets;
  mock.hold();
  await remake(one,'first');const b=await remake(two,'second');
  for(let i=0;i<19;i++)assert.equal((await other()).status,202);
  const full=await other();
  assert.equal(full.status,409);assert.match(full.body.error,/already waiting/);
  await until(()=>mock.state.submissions===1);
  await f.stop();await f.restart();
  const after=await job(f,b.body.id);
  assert.equal(after.state,'interrupted');assert.equal(after.imageRetry,true);
  assert.equal(mock.state.submissions,1);
  mock.release();
});
