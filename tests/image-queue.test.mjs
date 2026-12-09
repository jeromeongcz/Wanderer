// The image queue against a fake ComfyUI: one image at a time, later requests wait their turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import {app,mockComfy,until,job} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

async function setup(t){
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),project=await sequenceControlFixture(f,{fullFrame:true});
  const sheet=(await f.get(project.scope)).body,assets=sheet.assets.filter(a=>a.candidates.length);
  const remake=(asset,positive)=>f.post(project.scope,{corrections:{[asset.fingerprint]:{positive}},replace:true,confirm:true});
  const finished=id=>until(async()=>{const j=await job(f,id);return j&&!['running','queued'].includes(j.state)&&j;},'job never finished');
  return {mock,f,project,assets,remake,finished};
}

test('a second and third request wait, then run one at a time in order, each with its own seed',async t=>{
  const {mock,f,project,assets,remake,finished}=await setup(t),[one,two]=assets;
  mock.hold();
  const a=await remake(one,'first'),b=await remake(two,'second'),c=await remake(one,'third');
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
  assert.match(sent[0],/first/);assert.match(sent[1],/second/);assert.match(sent[2],/third/);
  const made=(await f.get(project.scope)).body.assets.find(x=>x.fingerprint===one.fingerprint).candidates.filter(x=>!one.candidates.some(o=>o.id===x.id));
  assert.equal(made.length,2);assert.notEqual(made[0].meta.seed,made[1].meta.seed,'two requests for one picture must differ');
});

test('a waiting job can be cancelled, and the next one still runs',async t=>{
  const {mock,f,assets,remake,finished}=await setup(t),[one,two]=assets;
  mock.hold();
  const a=await remake(one,'first'),b=await remake(two,'second'),c=await remake(one,'third');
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
  const {mock,f,assets,remake}=await setup(t),[one,two]=assets;
  mock.hold();
  await remake(one,'first');const b=await remake(two,'second');
  for(let i=0;i<19;i++)assert.equal((await remake(one,'more '+i)).status,202);
  const full=await remake(one,'too many');
  assert.equal(full.status,409);assert.match(full.body.error,/already waiting/);
  await until(()=>mock.state.submissions===1);
  await f.stop();await f.restart();
  const after=await job(f,b.body.id);
  assert.equal(after.state,'interrupted');assert.equal(after.imageRetry,true);
  assert.equal(mock.state.submissions,1);
  mock.release();
});
