import test from 'node:test';
import assert from 'node:assert/strict';
import {fitShotsToScene} from '../app/shared/shot-timing.ts';
import {validateGeneratedPlan,configDefault} from '../app/server/creative/schema.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';

test('fits short shots without moving dialogue, asset links or dropping timed poses',()=>{
  const first={id:'a',seconds:3,dialogue:[{speakerId:'mara',line:'Wait.'}],reuseIds:['library-image'],
    motions:[{subjectId:'mara',start:1,end:2,entranceSeconds:.5,exitSeconds:1}],
    sequences:[{id:'body',start:0,end:3,poses:['0s - Look down','1.5s - Look up']}],
  };
  const [res]=fitShotsToScene([first],7);
  assert.equal(res.seconds,7);
  assert.equal(res.sequences[0].end,7);
  assert.deepEqual(res.sequences[0].poses,['0s - Look down','3.5s - Look up']);
  assert.equal(res.motions[0].end,4.666667);
  assert.ok(res.motions[0].exitSeconds<=7-res.motions[0].end);
  assert.deepEqual(res.dialogue,first.dialogue);
  assert.deepEqual(res.reuseIds,first.reuseIds);
  assert.equal(first.seconds,3);
});
test('fits several shots exactly, preserving their order, or refuses when the target is too short',()=>{
  const shots=[{id:'a',seconds:2},{id:'b',seconds:7},{id:'c',seconds:1}];
  const squeezed=fitShotsToScene(shots,5);
  assert.deepEqual(squeezed.map(q=>[q.id,q.seconds]),[['a',1],['b',3],['c',1]]);
  assert.equal(fitShotsToScene(shots,2),null);
  assert.equal(fitShotsToScene(shots,10),shots);
});
test('new provider drafts repair a shot sum before the approval screen',()=>{
  const raw=forestPlan(),scene=raw.scenes[0];
  scene.production.shots=scene.production.shots.slice(0,1);
  const result=validateGeneratedPlan(raw,{...configDefault,duration:8,sceneCount:1},'Folklore',
    {ai:true,production:true,requireSequences:true,requireV2:true});
  assert.equal(result.review,null);
  const [shot]=result.draft.scenes[0].production.shots;
  assert.equal(shot.seconds,8);
  assert.equal(shot.sequences.find(x=>x.kind==='background').end,8);
  assert.equal(shot.sequences.find(x=>x.kind==='narration').description,raw.scenes[0].production.shots[0].sequences.find(x=>x.kind==='narration').description);
});
