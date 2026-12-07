import assert from 'node:assert/strict';
import test from 'node:test';
import {validateActionCollection,validateActionExtension,actionOccurrences,analyzeActionCompatibility} from '../app/server/creative/actions.mjs';
import {roundHalfUpMilliseconds} from '../app/shared/actions.ts';
import {generationScope,planAssets} from '../app/server/sequence/assets.mjs';
import {repairShot,uniqueIds} from '../app/server/creative/repair.mjs';
import {identityAliases,resolveIdentityAlias} from '../app/shared/identity-reference-repair.ts';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault,validatePlan} from '../app/server/creative/schema.mjs';

const action=(key='walk',timing={type:'interval',start:0,end:1},extra={})=>({key,name:'Walk phase',category:'character',subjectId:'traveler',channel:'legs',timing,objective:'Advance through the forest',description:'Transfer weight and move the leading foot forward',initialState:'right foot planted',progression:[{at:.25,state:'weight over right foot',note:''}],finalState:'left foot planted',direction:'forward',speed:1,intensity:50,transition:{duration:.05,easing:'ease-in-out'},hold:false,productionMethod:'frames',keyStates:['right foot contact','passing position','left foot contact'],guidance:{positive:'preserve full-body identity',negative:'no scenery',framing:'full body',perspective:'side',lighting:'moonlit',transparency:'transparent',generationBackground:'white',alignment:'ground contact'},dependencies:{previous:[],next:[],concurrent:[],requires:[],conflicts:[]},details:{weightTransfer:'right to left',groundContact:'alternating'},...extra});
const sequence=(actions,{loop=false,speed=1,start=0,end=2,actionCycle}={})=>({id:'seq',name:'Walk',kind:'character',subjectId:'traveler',track:'a',start,end,speed,loop,hold:false,method:'frames',perspective:'side',description:'A traveler walks',action:'walking',positive:'',negative:'',alpha:true,poses:['contact','pass'],frameHint:2,continuity:'',reuseKey:'',characters:['traveler'],objects:[],environments:['forest'],actions,actionSchemaVersion:1,...(actionCycle?{actionCycle}:{})});

test('AI frame actions recover missing visual states from described movement only',()=>{
  const input=sequence([action('look',{type:'interval',start:0,end:1},{visualStates:[]})]);
  const before=structuredClone(input);
  const recovered=validateActionExtension(input,{ai:true}).actions[0].visualStates;
  assert.deepEqual(recovered.map(s=>s.description),['right foot planted','weight over right foot','left foot planted']);
  assert.equal(recovered[0].at,0);
  assert.ok(recovered.at(-1).at<1);
  assert.deepEqual(input,before);
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))};
  assert.throws(()=>validateActionExtension(manual),/at least two visual states/);
  const noEnding=sequence([action('unclear',undefined,{visualStates:[],finalState:'right foot planted'})]);
  assert.throws(()=>validateActionExtension(noEnding,{ai:true}),/at least two visual states/);
});

test('AI preserves misplaced known details and shows a final pose before the action ends',()=>{
  const input=sequence([action('doors',{type:'interval',start:0,end:8},{category:'environment',subjectId:'forest',channel:'environment',
    details:{position:'closed then open',orientation:'facing the corridor',lightingChange:'flicker'},
    visualStates:[{at:0,description:'Doors closed'},{at:8,description:'Doors open'}]})],{end:8});
  const before=structuredClone(input);
  const result=validateActionExtension(input,{ai:true}).actions[0];
  assert.deepEqual(result.details,{lightingChange:'flicker'});
  assert.match(result.description,/position: closed then open/);
  assert.match(result.description,/orientation: facing the corridor/);
  assert.deepEqual(result.visualStates.map(s=>s.at),[0,7.9]);
  assert.deepEqual(input,before);
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))};
  assert.throws(()=>validateActionExtension(manual),/does not apply/);
});

test('AI reconciles object/environment metadata only for uniquely registered subjects',()=>{
  const input=sequence([action('doors',undefined,{category:'object',subjectId:'forest',channel:'object',
    details:{position:'doors shut',orientation:'front'},visualStates:[]})]);
  const before=structuredClone(input),result=validateActionExtension(input,{ai:true}).actions[0];
  assert.equal(result.category,'environment');
  assert.equal(result.channel,'environment');
  assert.match(result.description,/position: doors shut/);
  assert.match(result.description,/registered subject reconciliation/);
  assert.deepEqual(input,before);
  assert.doesNotThrow(()=>validateActionExtension({...input,actions:[result]}));
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))};
  assert.throws(()=>validateActionExtension(manual),/outside its object category/);
  assert.equal(validateActionExtension({...input,objects:['forest']},{ai:true}).actions[0].category,'object');
  const unknown=structuredClone(input);unknown.actions[0].subjectId='missing';
  assert.throws(()=>validateActionExtension(unknown,{ai:true}),/outside its object category/);
  const ambiguousChannel=structuredClone(input);ambiguousChannel.actions[0].channel='hands';
  assert.throws(()=>validateActionExtension(ambiguousChannel,{ai:true}),/Movement channel/);
});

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

test('small full-frame schedule drift rescales dependent states once and keeps strict saves',()=>{
  const input={...sequence([action('one',{type:'interval',start:0,end:2},{visualStates:[{at:0,description:'Begin'},{at:1,description:'Mid'}]}),
    action('two',{type:'interval',start:2,end:4.4},{visualStates:[{at:0,description:'Turn'},{at:2,description:'Finish'}]})],{end:4}),fullFrame:true};
  const before=structuredClone(input),out=validateActionExtension(input,{ai:true});
  assert.equal(out.actions[1].timing.end,4);
  assert.equal(out.actions[1].visualStates[1].at,1.818);
  assert.equal(out.actions[0].progression[0].at,.227);
  assert.match(out.actions[1].description,/Review: fitted AI action schedule/);
  assert.deepEqual(input,before);
  assert.deepEqual(validateActionExtension({...input,...out}).actions,out.actions);
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:key}))};
  assert.throws(()=>validateActionExtension(manual),/exceeds its scheduled sequence/);
  assert.throws(()=>validateActionExtension({...input,end:2},{ai:true}),/exceeds its scheduled sequence/);
  assert.throws(()=>validateActionExtension({...input,fullFrame:false},{ai:true}),/exceeds its scheduled sequence/);
});

test('plan duration normalization scales shot actions, states and poses before validation and reopen',()=>{
  for(const [sourceSeconds,seconds] of [[7,5],[8,6]]){
    const raw=forestPlan(),scene=raw.scenes[0],shot=scene.production.shots[0];
    scene.seconds=sourceSeconds;scene.production.shots=[shot];shot.seconds=sourceSeconds;
    const seq={...sequence([
      action('first',{type:'interval',start:0,end:2}),
      action('second',{type:'interval',start:2,end:4}),
      action('last',{type:'interval',start:4,end:sourceSeconds},{visualStates:[{at:0,description:'Begin turn'},{at:sourceSeconds-4-.2,description:'Finished turn'}]})
    ],{end:sourceSeconds}),kind:'background',subjectId:'cedar-forest',fullFrame:true,alpha:false,
      poses:['0s - Begin',`${sourceSeconds-1}s - Finish`]};
    shot.sequences=[seq];shot.motions=[];shot.camera='Static';
    const before=structuredClone(raw),cfg={...configDefault,duration:seconds};
    const draft=validatePlan(raw,cfg,'Folklore',true,{ai:true,production:true,requireV2:true,requireSequences:true});
    const normalized=draft.scenes[0].production.shots[0].sequences[0];
    assert.equal(normalized.end,seconds);
    assert.equal(normalized.actions[2].timing.end,seconds);
    assert.equal(normalized.actions[2].visualStates[1].at,Math.round((sourceSeconds-4-.2)*seconds/sourceSeconds*1000)/1000);
    assert.equal(normalized.poses[1],`${Math.round((sourceSeconds-1)*seconds/sourceSeconds*1000)/1000}s - Finish`);
    assert.doesNotThrow(()=>validatePlan(JSON.parse(JSON.stringify(draft)),cfg,'Folklore',false,{production:true,requireV2:true,requireSequences:true}));
    assert.deepEqual(raw,before);
  }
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

test('AI repairs a missing action cycle on a repeating structured sequence; manual validation stays strict',()=>{
  const repeating=sequence([action('gait',{type:'interval',start:0,end:3})],{loop:true,end:3});
  delete repeating.actionCycle;
  const raw={id:'shot',seconds:3,characterIds:['traveler'],objectIds:[],dialogue:[],motions:[],assets:[],sequences:[repeating]};
  const repaired=repairShot(raw,{cast:['traveler'],props:[],environment:'forest'}).sequences[0];
  repaired.characters=['traveler'];
  assert.deepEqual(repaired.actionCycle,{duration:3,phase:0,finalBehavior:'truncate'});
  assert.doesNotThrow(()=>validateActionExtension(repaired,{ai:true}));
  assert.throws(()=>validateActionExtension(repeating,{ai:false}),/explicit action cycle/);
  const withNull=structuredClone(raw);withNull.sequences[0].actionCycle=null;
  assert.equal(repairShot(withNull,{cast:['traveler'],props:[],environment:'forest'}).sequences[0].actionCycle.duration,3);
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
test('AI rebases clearly absolute visual-state times within a later action, while manual saves stay strict',()=>{
  const states=[{at:2,description:'Facing the elevator panel',prompt:'Complete elevator frame'},
    {at:5,description:'Button is pressed',prompt:'Same frame with the pressed button'}];
  const input=sequence([action('press',{type:'interval',start:2,end:5},{visualStates:states})],{end:5});
  const before=structuredClone(input);
  const repaired=validateActionCollection(input.actions,{sequence:input,ai:true});
  assert.deepEqual(repaired[0].visualStates.map(s=>s.at),[0,2.9]);
  assert.deepEqual(input,before);
  const manual={...input,actions:input.actions.map(({key,...a})=>({...a,id:'press'}))};
  assert.throws(()=>validateActionCollection(manual.actions,{sequence:manual}),/Invalid visual state time/);
  const ambiguous=sequence([action('press',{type:'interval',start:2,end:5},{visualStates:[{...states[0],at:1},states[1]]})],{end:5});
  assert.throws(()=>validateActionCollection(ambiguous.actions,{sequence:ambiguous,ai:true}),/Invalid visual state time/);
});

test('late camera cues are rebased without compressing their action-local states',()=>{
  for(const [start,end] of [[.6,1.4],[2,7],[3,9]]){
    const duration=Math.round((end-start)*1000)/1000;
    const seq=sequence([action('camera',{type:'interval',start,end},{category:'camera',subjectId:'',channel:'camera',productionMethod:'procedural',details:{},progression:[],
      visualStates:[{at:0,description:'Begin'},{at:duration,description:'End'}]})],{start,end});
    const before=structuredClone(seq),out=validateActionExtension(seq,{ai:true});
    assert.deepEqual(out.actions[0].timing,{type:'interval',start:0,end:duration});
    assert.deepEqual(out.actions[0].visualStates.map(s=>s.at),[0,duration]);
    assert.deepEqual(seq,before);
  }
});

test('static zero speed is repaired, moving zero speed remains invalid and independent errors are collected',()=>{
  const still=action('hold',{type:'interval',start:0,end:1},{speed:0,hold:true,productionMethod:'static'});
  assert.equal(validateActionExtension(sequence([still]),{ai:true}).actions[0].speed,1);
  const {key,...manual}=still;
  assert.throws(()=>validateActionExtension(sequence([{...manual,id:key}])),/Invalid action speed/);
  const moving=action('move',undefined,{name:'Moving action',speed:0});
  const timing=action('state',undefined,{name:'Off-clock action',visualStates:[{at:0,description:'Begin'},{at:3,description:'End'}]});
  assert.throws(()=>validateActionExtension(sequence([moving,timing]),{ai:true}),err=>{
    assert.equal(err.issues.length,2);
    assert.match(err.issues[0],/Moving action.*speed: 0/);
    assert.match(err.issues[1],/Off-clock action.*state time: 3/);
    return true;
  });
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

test('creative plan retains walking direction without requiring a predefined character action',()=>{
  const input=forestPlan({withActions:true});
  const shot=input.scenes[0].production.shots[0];
  shot.fields.Poses='Traveler walks toward the trees.';
  shot.sequences=shot.sequences.filter(sequence=>sequence.kind!=='character');
  const plan=validatePlan(input,{...configDefault,duration:8},'Folklore',true,
    {production:true,requireV2:true,requireSequences:true,requireMovementCoverage:true});
  assert.equal(plan.scenes[0].production.shots[0].fields.Poses,'Traveler walks toward the trees.');
});

test('AI shot normalization leaves missing coverage for explicit review',()=>{
  const shot=forestPlan({withActions:true}).scenes[0].production.shots[0];
  const withoutBackground={...shot,sequences:shot.sequences.filter(sequence=>sequence.kind!=='background')};
  const repaired=repairShot(withoutBackground,{cast:['traveler'],environment:'forest',complete:true});
  assert.ok(repaired.sequences.every(sequence=>sequence.kind!=='background'));
  assert.ok(repaired.sequences.some(sequence=>sequence.kind==='character'));
});

test('AI shot normalization preserves visual states and unsupported motion for explicit review',()=>{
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
  assert.equal(output.method,'rig');
  assert.equal(output.actions[0].productionMethod,'rig');
  assert.deepEqual(output.actions[0].visualStates,walk.actions[0].visualStates);
  assert.equal(walk.method,'rig');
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

test('action validation agrees with the rounded playback clock at fractional speeds',()=>{
  for(const [start,end,speed,local] of [[0,1,1.2345,1.235],[2,3,1.2345,1.235],[.3,1.3,1.2345,1.235]]){
    const input=sequence([action('fractional',{type:'interval',start:0,end:local})],{start,end,speed});
    const result=validateActionExtension(input,{ai:true});
    const reopened=validateActionExtension({...input,...result});
    assert.deepEqual(reopened,result);
    assert.equal(result.actions[0].timing.end,local);
    assert.equal([...actionOccurrences({...input,...result})][0].endMs,roundHalfUpMilliseconds(end));
    const tooLong={...input,actions:[{...result.actions[0],timing:{type:'interval',start:0,end:local+.002}}]};
    assert.throws(()=>validateActionExtension(tooLong),/exceeds its scheduled sequence/);
  }
});
test('rounded local endpoints that actually exceed the wall clock are rejected',()=>{
  const input=sequence([action('slow',{type:'interval',start:0,end:.334})],{end:1,speed:.3335});
  assert.throws(()=>validateActionExtension(input,{ai:true}),/exceeds its scheduled sequence/);
});

test('registered identity aliases reconcile generated shot membership and dialogue without guessing',()=>{
  const members=[{name:'Traveler',id:'character-traveler'},{name:'Guide',id:'character-guide'}];
  const aliases=identityAliases(members,true),cast=members.map(x=>x.id);
  assert.equal(resolveIdentityAlias(' TRAVELER ',aliases,cast),'character-traveler');
  assert.equal(resolveIdentityAlias('Guide',aliases,['character-traveler'],cast),null);
  assert.equal(resolveIdentityAlias('constructor',aliases,cast),null);
  const raw={id:'shot',seconds:4,characterIds:['Traveler'],objectIds:[],dialogue:[{speakerId:'Traveler',line:'Keep going.'}],motions:[],assets:[]};
  const fixed=repairShot(raw,{cast,subjectAliases:{character:aliases}});
  assert.deepEqual(fixed.characterIds,['character-traveler']);
  assert.deepEqual(fixed.dialogue,[{speakerId:'character-traveler',line:'Keep going.'}]);
  assert.equal(raw.dialogue[0].speakerId,'Traveler');
});
test('generated duplicate sequences are remapped only when the shot scope resolves the link',()=>{
  const shots=[{id:'one',sequences:[{id:'seq'}],motionIntents:[{sequenceIds:['seq']}]},{id:'two',sequences:[{id:'seq'}],motionIntents:[{sequenceIds:['seq']}]}];
  uniqueIds([{production:{shots}}]);
  assert.notEqual(shots[0].sequences[0].id,shots[1].sequences[0].id);
  assert.deepEqual(shots[1].motionIntents[0].sequenceIds,[shots[1].sequences[0].id]);
  const ambiguous={id:'three',sequences:[{id:'same'},{id:'same'}],motionIntents:[{sequenceIds:['same']}]};
  assert.throws(()=>uniqueIds([{production:{shots:[ambiguous]}}]),/ambiguous motion-intent references/);
});

test('repeated events use their authored interior cycle offset and shared playback clock',()=>{
  const input=sequence([action('pulse',{type:'event',at:.4,eventKind:'trigger'},{category:'environment',subjectId:'forest',channel:'environment',initialState:'',finalState:'',progression:[],productionMethod:'procedural',details:{targetLayer:'mist'}})],{loop:true,speed:2,start:.5,end:2,actionCycle:{duration:1,phase:.2,finalBehavior:'truncate'}});
  input.actions=validateActionCollection(input.actions,{sequence:input,ai:true});
  assert.deepEqual([...actionOccurrences(input)].map(x=>x.atMs),[600,1100,1600]);
});
