import assert from 'node:assert/strict';
import test from 'node:test';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault,validatePlan,buildPrompt,sequencePlanSchema,planSchema} from '../app/server/creative/schema.mjs';
import {cutSequences} from '../app/shared/sequences.ts';
const verify=(p,duration=8)=>validatePlan(p,{...configDefault,duration},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
test('sequence plans support overlapping independent tracks and a 60-second contract',()=>{
  for(const length of [8,60]){
    const checked=verify(forestPlan({minutes:length===60}),length);
    assert.equal(checked.scenes.reduce((sum,s)=>sum+s.seconds,0),length);
    assert.ok(checked.scenes.every(s=>s.production.shots.every(q=>q.sequences.length>=8)));
  }
  const p=forestPlan(), seq=p.scenes[0].production.shots[0].sequences;
  assert.equal(cutSequences(seq,2,3,true)[0].start,0);
  assert.notEqual(cutSequences(seq,2,3,true)[0].id,seq[0].id);
  seq[1].track=seq[0].track;
  assert.throws(()=>verify(p),/Overlapping/);
  seq[1].track='trees';seq[1].end=5.5;
  assert.throws(()=>verify(p),/Invalid sequence end/);
  seq[1].end=5;seq[1].subjectId='phantom';
  assert.throws(()=>verify(p),/Unknown/);
  seq[1].subjectId='cedar-forest';seq[1].id=seq[0].id;
  assert.throws(()=>verify(p),/Duplicate sequence/);
});
test('sequence generation has its own output schema and legacy contracts still load without mutation',()=>{
  const p=forestPlan();delete p.scenes[0].production.shots[0].sequences;
  assert.throws(()=>verify(p),/sequences per shot/);
  const parsed=validatePlan(p,{...configDefault,duration:8},'Folklore',true,{production:true});
  assert.equal(parsed.scenes[0].production.shots[0].sequences,undefined);
  const schema=s=>s.properties.scenes.items.properties.production.properties.shots.items.properties;
  assert.ok(schema(sequencePlanSchema).sequences);
  assert.equal(schema(planSchema).sequences,undefined);
  assert.match(buildPrompt({title:'Forest',kind:'Folklore',format:'16:9',premise:'Travel'}, {...configDefault,details:{fields:{'Production plan format':'Sequences'}}},null,null,null,null),/Add sequences to every shot/);
});
