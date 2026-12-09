// Batch redo of shot pictures, with a fake ComfyUI: nothing is generated for real.
import assert from 'node:assert/strict';
import test from 'node:test';
import {app,mockComfy,until,job} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

test('a batch redo makes one new version of each named picture with its own prompt',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{fullFrame:true});
  const before=(await f.get(setup.scope)).body.assets.filter(a=>a.candidates.length);
  assert.ok(before.length>=2);
  const [one,two]=before;
  const corrections={[one.fingerprint]:{positive:'first suggested prompt',negative:'first excluded'},[two.fingerprint]:{positive:'second suggested prompt'}};
  const send=body=>f.post(setup.scope,body);
  assert.equal((await send({corrections,replace:true})).status,409,'needs confirmation');
  assert.equal((await send({corrections,confirm:true})).status,400,'only remakes');
  assert.equal((await send({corrections,replace:true,confirm:true,positive:'x'})).status,400);
  assert.equal((await send({corrections:{[one.fingerprint]:{positive:' '}},replace:true,confirm:true})).status,400);
  assert.equal((await send({corrections:{nothing:{positive:'x'}},replace:true,confirm:true})).status,409);
  assert.equal(mock.state.submissions,0);
  const run=await send({corrections,replace:true,confirm:true});
  assert.equal(run.status,202,JSON.stringify(run.body));
  await until(async()=>(await job(f,run.body.id))?.state==='completed');
  assert.equal(mock.state.submissions,2);
  const after=(await f.get(setup.scope)).body.assets;
  for(const old of [one,two]){
    const now=after.find(a=>a.fingerprint===old.fingerprint);
    assert.equal(now.candidates.length,old.candidates.length+1,'older versions are kept');
    const made=now.candidates.find(c=>!old.candidates.some(o=>o.id===c.id));
    assert.match(made.meta.positive,old===one?/first suggested prompt/:/second suggested prompt/);
  }
  assert.match(after.find(a=>a.fingerprint===one.fingerprint).candidates.map(c=>c.meta?.negative??'').join(' '),/first excluded/);
  for(const other of before.slice(2))assert.equal(after.find(a=>a.fingerprint===other.fingerprint).candidates.length,other.candidates.length);
});
