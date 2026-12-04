import assert from 'node:assert/strict';
import test from 'node:test';
import {validateActionCollection,validateActionExtension,actionOccurrences,analyzeActionCompatibility} from '../app/server/creative/actions.mjs';
import {roundHalfUpMilliseconds} from '../app/shared/actions.ts';
import {generationScope,planAssets} from '../app/server/sequence/assets.mjs';
import {repairShot} from '../app/server/creative/repair.mjs';
import {repairScenePlan} from '../app/shared/scene-plan-repair.ts';
import {sequenceReadiness} from '../app/shared/sequence-readiness.ts';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault,validatePlan} from '../app/server/creative/schema.mjs';

const action=(key='walk',timing={type:'interval',start:0,end:1},extra={})=>({key,name:'Walk phase',category:'character',subjectId:'traveler',channel:'legs',timing,objective:'Advance through the forest',description:'Transfer weight and move the leading foot forward',initialState:'right foot planted',progression:[{at:.25,state:'weight over right foot',note:''}],finalState:'left foot planted',direction:'forward',speed:1,intensity:50,transition:{duration:.05,easing:'ease-in-out'},hold:false,productionMethod:'frames',keyStates:['right foot contact','passing position','left foot contact'],guidance:{positive:'preserve full-body identity',negative:'no scenery',framing:'full body',perspective:'side',lighting:'moonlit',transparency:'transparent',generationBackground:'white',alignment:'ground contact'},dependencies:{previous:[],next:[],concurrent:[],requires:[],conflicts:[]},details:{weightTransfer:'right to left',groundContact:'alternating'},...extra});
const sequence=(actions,{loop=false,speed=1,start=0,end=2,actionCycle}={})=>({id:'seq',name:'Walk',kind:'character',subjectId:'traveler',track:'a',start,end,speed,loop,hold:false,method:'frames',perspective:'side',description:'A traveler walks',action:'walking',positive:'',negative:'',alpha:true,poses:['contact','pass'],frameHint:2,continuity:'',reuseKey:'',characters:['traveler'],objects:[],environments:['forest'],actions,actionSchemaVersion:1,...(actionCycle?{actionCycle}:{})});

test('AI fits shot-relative phases into the authored cycle without mutating the source',()=>{
  const input=sequence([action('one',{type:'interval',start:0,end:1.5}),action('two',{type:'interval',start:1.5,end:3})],{loop:true,end:3,actionCycle:{duration:1.5,phase:0,finalBehavior:'continue'}});
  const before=structuredClone(input);
  const out=validateActionExtension(input,{ai:true});
  assert.deepEqual(out.actions.map(a=>a.timing),[{type:'interval',start:0,end:.75},{type:'interval',start:.75,end:1.5}]);
  assert.equal(out.actions[0].progression[0].at,.125);
  assert.deepEqual(input,before);
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))};
  assert.throws(()=>validateActionExtension(manual),/exceeds its authored cycle/);
});

test('round-half-up timing and action ID assignment are deterministic at millisecond boundaries',()=>{
  assert.equal(roundHalfUpMilliseconds(.1254),125);assert.equal(roundHalfUpMilliseconds(.1255),126);assert.equal(roundHalfUpMilliseconds(.1256),126);
  const input=sequence([action()]);const out=validateActionCollection(input.actions,{sequence:input,ai:true});
  assert.match(out[0].id,/^[\w-]+$/);assert.notEqual(out[0].id,'walk');
  assert.throws(()=>validateActionCollection([action('x',{type:'interval',start:0,end:.0004})],{sequence:input,ai:true}),/collapsed/);
});

test('unknown action versions remain opaque and are not rewritten',()=>{
  const future={actions:{opaque:'payload'},actionSchemaVersion:7,actionCycle:{future:true}};
  assert.deepEqual(validateActionExtension(future),future);
  assert.throws(()=>validateActionExtension({...future}, {ai:true}),/unsupported/);
});

test('AI converts absolute progression points to elapsed action time and manual saves remain strict',()=>{
  const input=sequence([action('walk',{type:'interval',start:1.5,end:2.7},{progression:[{at:1.6,state:'turn',note:''},{at:2.7,state:'stop',note:''}]})],{end:3});
  const before=structuredClone(input);
  const out=validateActionExtension(input,{ai:true});
  assert.deepEqual(out.actions[0].progression.map(p=>p.at),[.1,1.2]);
  assert.deepEqual(input,before);
  assert.throws(()=>validateActionExtension({...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))}),/progression exceeds/);
});
test('AI fits overflowing progression points proportionally within a cycle',()=>{
  const input=sequence([action('walk',{type:'interval',start:0,end:1},{progression:[{at:.5,state:'mid',note:''},{at:2,state:'end',note:''}]})],{loop:true,actionCycle:{duration:1,phase:0,finalBehavior:'continue'}});
  assert.deepEqual(validateActionExtension(input,{ai:true}).actions[0].progression.map(p=>p.at),[.25,1]);
});

test('sibling sequence dependencies resolve to persistent IDs and remain valid on save',()=>{
  const input=sequence([action('walk',{type:'interval',start:0,end:1},{dependencies:{previous:[],next:['turn'],concurrent:[],requires:[],conflicts:[]}})]);
  const mapped={walk:'saved-walk',turn:'saved-turn'};
  const out=validateActionCollection(input.actions,{sequence:input,ai:true,existingIdsByKey:mapped,dependencyIds:mapped});
  assert.deepEqual(out[0].dependencies.next,['saved-turn']);
  assert.doesNotThrow(()=>validateActionCollection(out,{sequence:input,dependencyIds:{'saved-turn':'saved-turn'}}));
});
test('AI dangling ordering hints become review notes while missing hard dependencies stay errors',()=>{
  const input=sequence([action('walk',{type:'interval',start:0,end:1},{dependencies:{previous:[],next:['missing'],concurrent:[],requires:[],conflicts:[]}})]);
  const out=validateActionCollection(input.actions,{sequence:input,ai:true});
  assert.deepEqual(out[0].dependencies.next,[]);
  assert.match(out[0].description,/Review: unresolved next action reference: missing/);
  assert.throws(()=>validateActionCollection(out.map(a=>({...a,dependencies:{...a.dependencies,next:['missing']}})),{sequence:input}),/Unknown next/);
  input.actions[0].dependencies.requires=['missing'];
  assert.throws(()=>validateActionCollection(input.actions,{sequence:input,ai:true}),/Unknown requires/);
});

test('repeating cycle endpoint events normalize to the next boundary once',()=>{
  const input=sequence([action('boundary',{type:'event',at:1,eventKind:'trigger'},{category:'environment',subjectId:'forest',channel:'environment',initialState:'',finalState:'',progression:[],productionMethod:'procedural',details:{targetLayer:'mist'}})],{loop:true,end:2.5,actionCycle:{duration:1,phase:0,finalBehavior:'truncate'}});
  const actions=validateActionCollection(input.actions,{sequence:input,ai:true});input.actions=actions;
  assert.deepEqual([...actionOccurrences(input)].map(x=>x.atMs),[1000,2000]);
});

test('cycle timing respects speed, initial phase and partial final cycles',()=>{
  const input=sequence([action('cycle',{type:'interval',start:0,end:.5})],{loop:true,speed:2,end:1.25,actionCycle:{duration:1,phase:.25,finalBehavior:'truncate'}});
  input.actions=validateActionCollection(input.actions,{sequence:input,ai:true});
  const out=[...actionOccurrences(input)];assert.deepEqual(out.map(x=>[x.startMs,x.endMs]),[[0,125],[375,625],[875,1125]]);
});

test('track separation does not resolve conflicting movement channels',()=>{
  const a=sequence([{...action('one',{type:'interval',start:0,end:2}),id:'one'}],{start:0,end:2});a.actions[0].id='one';
  const b=sequence([{...action('two'),id:'two'}],{start:1,end:2});b.id='second';b.track='other';b.start=1;b.actions[0].id='two';
  assert.equal(analyzeActionCompatibility([a,b])[0].status,'conflicting');
});

test('action assets receive local requirements and isolated transparency guidance; procedural actions add no artwork',()=>{
  const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
  const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.id==='shot-0-0-walk');
  walk.actionSchemaVersion=1;walk.actions=validateActionCollection([action('gait',{type:'interval',start:0,end:.8})],{sequence:walk,ai:true});
  const estimates=planAssets(plan),row=estimates.sequences.find(x=>x.sequenceId===walk.id),req=row.actionRequirements[0];
  assert.equal(req.artworks,6);assert.equal(req.transparency,'transparent');assert.equal(req.capabilityStatus,'available-but-unverified');assert.ok(req.requirementIds.every(x=>typeof x==='string'));
  const assets=estimates.assets.filter(x=>x.actionId===walk.actions[0].id);
  assert.equal(assets.length,6);assert.ok(assets.every(x=>x.preparation.backgroundRemoval&&x.generationBackground==='white'));
  walk.actions[0].productionMethod='procedural';
  assert.equal(planAssets(plan).sequences.find(x=>x.sequenceId===walk.id).actionRequirements[0].artworks,0);
});

test('editing one explicit visual state keeps other artwork requirements stable',()=>{
  const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
  const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.id==='shot-0-0-walk');
  const stateAction=action('gait',{type:'interval',start:0,end:.8},{visualStates:[
    {at:0,description:'Right foot contacts ground',prompt:'Right foot planted'},
    {at:.4,description:'Weight shifts forward',prompt:'Weight over forward leg'},
    {at:.8,description:'Left foot contacts ground',prompt:'Left foot planted'},
  ]});
  walk.actions=validateActionCollection([stateAction],{sequence:walk,ai:true});
  const before=planAssets(plan).sequences.find(x=>x.sequenceId===walk.id).actionRequirements[0].fingerprints;
  walk.actions[0].visualStates[1].prompt='Weight over forward leg, left arm lifted';
  const after=planAssets(plan).sequences.find(x=>x.sequenceId===walk.id).actionRequirements[0].fingerprints;
  assert.equal(before.length,3);
  assert.equal(before[0],after[0]);
  assert.notEqual(before[1],after[1]);
  assert.equal(before[2],after[2]);
});

test('plan readiness rejects a walking shot without a character action',()=>{
  const input=forestPlan({withActions:true});
  const shot=input.scenes[0].production.shots[0];
  shot.fields.Poses='Traveler walks toward the trees.';
  shot.sequences=shot.sequences.filter(sequence=>sequence.kind!=='character');
  assert.throws(()=>validatePlan(input,{...configDefault,duration:8},'Folklore',true,
    {production:true,requireV2:true,requireSequences:true,requireMovementCoverage:true}),
  /walking shot|character movement/i);
});

test('AI shot normalization supplies a full background alongside movement',()=>{
  const shot=forestPlan({withActions:true}).scenes[0].production.shots[0];
  const withoutBackground={...shot,sequences:shot.sequences.filter(sequence=>sequence.kind!=='background')};
  const repaired=repairShot(withoutBackground,{cast:['traveler'],environment:'forest',complete:true});
  assert.equal(repaired.sequences[0].kind,'background');
  assert.equal(repaired.sequences[0].start,0);
  assert.equal(repaired.sequences[0].end,shot.seconds);
  assert.ok(repaired.sequences.some(sequence=>sequence.kind==='character'));
});

test('AI shot normalization keeps visual states when converting unsupported motion',()=>{
  const shot=forestPlan({withActions:true}).scenes[0].production.shots[0];
  const walk=shot.sequences.find(s=>s.kind==='character');
  walk.method='rig';
  walk.actions[0].productionMethod='rig';
  walk.actions[0].visualStates=[
    {at:0,description:'First foot plants',prompt:'First foot plants'},
    {at:1,description:'Weight shifts',prompt:'Weight shifts'},
    {at:2,description:'Next foot lands',prompt:'Next foot lands'},
  ];
  const repaired=repairShot(shot,{cast:['traveler'],environment:'forest',complete:true});
  const output=repaired.sequences.find(s=>s.id===walk.id);
  assert.equal(output.method,'frames');
  assert.equal(output.actions[0].productionMethod,'frames');
  assert.deepEqual(output.actions[0].visualStates,walk.actions[0].visualStates);
  assert.deepEqual(output.poses.slice(0,3),walk.actions[0].visualStates.map(s=>s.description));
  assert.equal(walk.method,'rig');
});

test('one-click scene repair resolves missing backgrounds and unsupported motion without changing action states',()=>{
  const original=forestPlan({withActions:true});
  const shot=original.scenes[0].production.shots[0];
  shot.sequences=shot.sequences.filter(sequence=>sequence.kind!=='background');
  const walk=shot.sequences.find(sequence=>sequence.kind==='character');
  walk.method='rig';walk.actions[0].productionMethod='rig';
  const before=structuredClone(original),result=repairScenePlan(original);
  const fixed=result.draft.scenes[0].production.shots[0];
  assert.deepEqual([result.backgrounds,result.motions],[1,1]);
  assert.deepEqual(sequenceReadiness(fixed,'Draft'),[]);
  assert.deepEqual(fixed.sequences.find(sequence=>sequence.id===walk.id).actions[0].visualStates,walk.actions[0].visualStates);
  assert.deepEqual(original,before);
  const again=repairScenePlan(result.draft);
  assert.deepEqual([again.backgrounds,again.motions],[0,0]);
});

test('compatible action states share artwork across action IDs while preserving action and frame scopes',()=>{
  const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
  const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.id==='shot-0-0-walk');
  walk.actionSchemaVersion=1;
  const first=validateActionCollection([action('first')],{sequence:walk,ai:true})[0];
  const second={...structuredClone(first),id:'other-action',name:'A differently named but compatible action'};
  walk.actions=[first,second];
  const result=planAssets(plan),frames=result.assets.filter(x=>x.actionId===first.id);
  assert.ok(frames.length>0);
  for(const frame of frames){
    const use=frame.uses.find(x=>x.actionId===second.id);
    assert.ok(use,'compatible action artwork is reused');
    assert.equal(use.requirementId,frame.requirementId);
  }
  const target=frames[0];
  assert.deepEqual(generationScope(result,{sequenceId:walk.id,actionId:first.id,actionFrame:target.actionFrame}),[target]);
  assert.deepEqual(generationScope(result,{sequenceId:walk.id,requirementId:target.requirementId}),[target]);
  assert.ok(generationScope(result,{subjectId:'traveler'}).includes(target));
  assert.deepEqual(generationScope(result,{subjectId:'missing-subject'}),[]);
});

test('articulated movement declared static is surfaced as unsupported, never translated silently',()=>{
  const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
  const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.id==='shot-0-0-walk');
  walk.actionSchemaVersion=1;
  const item=action('static-walk');item.productionMethod='static';
  walk.actions=validateActionCollection([item],{sequence:walk,ai:true});
  const result=planAssets(plan),req=result.sequences.find(x=>x.sequenceId===walk.id).actionRequirements[0];
  assert.equal(req.capabilityStatus,'unsupported');
  assert.match(req.reason,/cannot be represented by static translation/);
  assert.equal(req.artworks,0);
});

test('production changes retain a per-action-frame lineage while changing the current fingerprint',()=>{
  const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
  const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.id==='shot-0-0-walk');
  walk.actionSchemaVersion=1;walk.actions=validateActionCollection([action('lineage')],{sequence:walk,ai:true});
  const first=planAssets(plan).assets.find(x=>x.actionId===walk.actions[0].id);
  walk.actions[0].guidance.lighting='cool rim light';
  const revised=planAssets(plan).assets.find(x=>x.actionId===walk.actions[0].id);
  assert.notEqual(first.fingerprint,revised.fingerprint);
  assert.equal(first.baseFingerprint,revised.baseFingerprint);
});
