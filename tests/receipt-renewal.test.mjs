// Deterministic receipt renewal after approved scene lengths change: only valid receipts renew, stale ones need replanning.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sceneBasis,renewPlanningReceipts,stagedStatus,onlyTimingChanged} from '../app/server/creative/staged.mjs';
import {retimeDraft} from '../app/server/creative/speech-rebalance.mjs';
import {configDefault} from '../app/shared/creative.ts';

const p={title:'T',title_custom:0,premise:'P',kind:'Original short story',format:'16:9'};
const config={...configDefault,duration:12,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
const shot=(id,seconds)=>({id,title:'Shot '+id,seconds,characterIds:[],objectIds:[],fields:{Narration:''},dialogue:[],sequences:[],motions:[],motionIntents:[]});
const scene=(n,seconds)=>({title:'Scene '+n,seconds,beat:'Beat '+n,narration:'',dialogue:[],characters:[],environment:'Station',sourceIds:[],
  shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',production:{id:'p'+n,shots:[shot('q'+n,seconds)]}});
const draftWith=(scenes,planned)=>({title:'T',logline:'L',storyArc:'A',characters:[],environments:[{name:'Station',description:'E',identity:{id:'env'}}],props:[],
  scenes,artDirection:{fields:{}},continuity:'',stagedPlanning:{approvedScript:'approved',planned}});
const noValidation=()=>{};
const receiptsFor=scenes=>Object.fromEntries(scenes.map(s=>[s.production.id,sceneBasis(draftWith(scenes,{}),s,p,config)]));

test('valid receipts renew for the scenes whose length changed, with the record kept',()=>{
  const scenes=[scene(1,4),scene(2,4),scene(3,4)];
  const old=draftWith(scenes,receiptsFor(scenes));
  const next=retimeDraft(old,[6,4,2],noValidation);
  const renewed=renewPlanningReceipts(old,next,p,config,{sourceRevision:7});
  const status=stagedStatus({...next,stagedPlanning:renewed.stagedPlanning},p,config);
  assert.deepEqual(status.scenes.map(s=>s.planned),[true,true,true],'the retimed scenes and their neighbours are current');
  const first=renewed.renewals.find(r=>r.title==='Scene 1');
  assert.equal(first.origin,'deterministic-retiming');assert.equal(first.previousSeconds,4);assert.equal(first.revisedSeconds,6);assert.equal(first.sourceRevision,7);
  assert.notEqual(first.previousFingerprint,first.newFingerprint);
  assert.deepEqual(renewed.replanScenes,[]);
});

test('a receipt that was already stale is not renewed and its scene needs replanning',()=>{
  const scenes=[scene(1,4),scene(2,4)];
  const planned=receiptsFor(scenes);planned.p2='stale';
  const old=draftWith(scenes,planned);
  const next=retimeDraft(old,[6,2],noValidation);
  const renewed=renewPlanningReceipts(old,next,p,config,{sourceRevision:1});
  assert.deepEqual(renewed.replanScenes.map(r=>r.title),['Scene 2']);
  const status=stagedStatus({...next,stagedPlanning:renewed.stagedPlanning},p,config);
  assert.equal(status.scenes[1].planned,false);
});

test('a neighbour renews only when its own content is unchanged',()=>{
  const scenes=[scene(1,4),scene(2,4),scene(3,4)];
  const old=draftWith(scenes,receiptsFor(scenes));
  const next=retimeDraft(old,[4,6,2],noValidation);
  const renewed=renewPlanningReceipts(old,next,p,config,{sourceRevision:1});
  assert.ok(renewed.renewals.some(r=>r.title==='Scene 1'&&r.reason==='Neighbouring scene length changed.'));
  // Changing a neighbour's own words as well would make its receipt unsafe to renew.
  const edited=structuredClone(next);edited.scenes[0].beat='A different beat';
  const renewed2=renewPlanningReceipts(old,edited,p,config,{sourceRevision:1});
  assert.ok(renewed2.replanScenes.some(r=>r.title==='Scene 1'));
});

test('stale plans are restorable only when nothing but timing changed',()=>{
  const scenes=[scene(1,4),scene(2,4)];
  const old=draftWith(scenes,receiptsFor(scenes));
  const retimed=retimeDraft(old,[6,2],noValidation);
  assert.equal(onlyTimingChanged(old,retimed,p,config),true);
  const reworded=structuredClone(retimed);reworded.scenes[0].narration='Different words.';
  assert.equal(onlyTimingChanged(old,reworded,p,config),false);
  const reshot=structuredClone(retimed);reshot.scenes[0].production.shots[0].title='Another shot';
  assert.equal(onlyTimingChanged(old,reshot,p,config),false);
  const recast=structuredClone(retimed);recast.environments[0].description='A different place';
  assert.equal(onlyTimingChanged(old,recast,p,config),false);
});
