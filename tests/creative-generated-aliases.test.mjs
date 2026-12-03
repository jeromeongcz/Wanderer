import assert from 'node:assert/strict';
import {test} from 'node:test';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault,validatePlan,validateGeneratedPlan} from '../app/server/creative/schema.mjs';

const kind='Folklore',config={...configDefault,duration:8,dialogue:true,sceneCount:1};
const options={production:true,ai:true,requireV2:true,requireSequences:true};
function response(){
  const raw=forestPlan(),s=raw.scenes[0];
  s.characters=['traveler'];
  s.environment='cedar-forest';
  s.dialogue=[{speaker:'traveler',line:'Look, a light.'}];
  s.shot='';
  return raw;
}
test('generated legacy name slots resolve exact stable IDs and missing overview uses the saved shot titles',()=>{
 const raw=response(),actual=validateGeneratedPlan(raw,config,kind,options);
 assert.equal(actual.review,null);
 assert.deepEqual(actual.draft.scenes[0].characters,['Traveler']);
 assert.equal(actual.draft.scenes[0].environment,'Ancient forest');
 assert.equal(actual.draft.scenes[0].dialogue[0].speaker,'Traveler');
 assert.match(actual.draft.scenes[0].shot,/Full-body tracking/);
 assert.deepEqual(actual.draft.scenes[0].production.shots[0].characterIds,['traveler']);
 assert.deepEqual(raw.scenes[0].characters,['traveler'],'does not mutate the provider response');
 assert.throws(()=>validatePlan(raw,config,kind,true,{...options,ai:false}),/Invalid character reference/);
});
test('unknown names remain invalid; an unexpected scene count keeps a valid editable draft with a warning',()=>{
 const unknown=response();unknown.scenes[0].characters=['missing-id'];
 assert.throws(()=>validateGeneratedPlan(unknown,config,kind,options),/Invalid character reference/);
 const raw=response(),draft=validateGeneratedPlan(raw,{...config,sceneCount:2},kind,options);
 assert.equal(draft.draft.scenes.length,1);
 assert.match(draft.review,/returned 1 scenes instead of 2/);
 assert.throws(()=>validateGeneratedPlan(raw,{...config,sceneCount:2},kind,{...options,requireV2:true,ai:false}),/Invalid character reference/);
});
