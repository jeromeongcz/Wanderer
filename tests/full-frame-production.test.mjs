import test from 'node:test';
import assert from 'node:assert/strict';
import {hasBackgroundCoverage} from '../app/shared/production-capabilities.ts';
import {sequenceReadiness} from '../app/shared/sequence-readiness.ts';
import {newSequence,editVisualState,stateDirectionAt,trimSequence,visualStateId} from '../app/shared/sequences.ts';
import {compileShots} from '../app/server/sequence/assemble.mjs';
import {planAssets,historicalPoseVariants,historicalStatePositions} from '../app/server/sequence/assets.mjs';
import {sequenceFramesAt} from '../app/shared/sequence-frame.ts';
import {inspectProduction} from '../app/shared/creative-review.ts';
import {configDefault,validatePlan} from '../app/server/creative/schema.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {evaluateMotionCoverage} from '../app/shared/motion-coverage.ts';
import {validateMotionIntents} from '../app/server/creative/motion-intent.mjs';

const fullFrame=(overrides={})=>({...newSequence(4),id:'full-frame',kind:'background',fullFrame:true,
  method:'static',description:'Complete shot composition',...overrides});

test('one complete still covers a shot; procedural effects do not',()=>{
  assert.equal(hasBackgroundCoverage(4,[fullFrame()]),true);
  assert.equal(hasBackgroundCoverage(4,[fullFrame({kind:'character'})]),false);
  assert.equal(hasBackgroundCoverage(4,[fullFrame({start:.1})]),false);
  assert.equal(hasBackgroundCoverage(4,[fullFrame({method:'procedural'})]),false);
});

test('complete animated states require distinct, ordered states and valid timestamps',()=>{
  const seq=fullFrame({method:'frames',poses:['0s - Mara faces forward','2s - Mara turns toward the window'],frameHint:2});
  assert.deepEqual(sequenceReadiness({seconds:4,sequences:[seq]},'Cinematic'),[]);
  assert.match(sequenceReadiness({seconds:4,sequences:[{...seq,poses:['1s - Mara faces forward','2s - Mara turns']} ]},'Cinematic')[0].text,/start at the sequence start/);
  assert.match(sequenceReadiness({seconds:4,sequences:[{...seq,poses:['0s - Mara faces forward']} ]},'Cinematic')[0].text,/at least two distinct/);
  assert.match(sequenceReadiness({seconds:4,sequences:[{...seq,poses:['0s - A','0.001s - B','0.002s - C'],frameHint:3}]},'Cinematic',30)[0].text,/too short to appear/);
  const repeated={...seq,poses:['0s - Closed hatch','1s - Open hatch','2s - Closed hatch'],frameHint:3};
  assert.deepEqual(sequenceReadiness({seconds:4,sequences:[repeated]},'Cinematic'),[]);
  const draft=forestPlan(),shot=draft.scenes[0].production.shots[0];
  shot.sequences=[{...repeated,end:shot.seconds}];
  const planned=planAssets(draft);
  assert.equal(planned.assets.filter(a=>a.sequenceId===repeated.id).length,3);
  assert.equal(new Set(planned.assets.filter(a=>a.sequenceId===repeated.id).map(a=>a.visualStateId)).size,3);
  const ambiguous={...repeated,stateDirections:[{state:'Closed hatch',change:'structural',preserve:'Same hinges'}]};
  assert.match(sequenceReadiness({seconds:4,sequences:[ambiguous]},'Cinematic')[0].text,/ambiguous repeated/);
});

test('endpoint poses block creative review and AI recovery gives them a final hold without changing shot duration',()=>{
 for(const seconds of [7,8]){
  const raw=forestPlan(),scene=raw.scenes[0],shot=scene.production.shots[0];
  scene.seconds=seconds;scene.production.shots=[shot];shot.seconds=seconds;shot.motions=[];shot.camera='Static';
  shot.sequences=[fullFrame({id:'ending',end:seconds,method:'frames',poses:['0s - Closed doors','3s - Opening doors',`${seconds}s - Open doors`],frameHint:3,alpha:false})];
  const config={...configDefault,duration:seconds,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const report=inspectProduction({draft:raw,config,kind:'Folklore',concept:'Elevator doors',library:[]});
  assert.ok(report.issues.some(x=>x.severity==='Blocking'&&x.shotId===shot.id&&/no screen time/.test(x.text)));
  assert.throws(()=>planAssets(raw),/no screen time/);
  const before=structuredClone(raw),fixed=validatePlan(raw,config,'Folklore',true,{ai:true,production:true,requireV2:true,requireSequences:true});
  const repaired=fixed.scenes[0].production.shots[0];
  assert.equal(repaired.seconds,seconds);
  assert.equal(repaired.sequences[0].poses.at(-1),`${seconds-.5}s - Open doors`);
  assert.doesNotThrow(()=>planAssets(fixed));
  assert.equal(inspectProduction({draft:fixed,config,kind:'Folklore',concept:'Elevator doors',library:[]}).issues.some(x=>x.severity==='Blocking'),false);
  assert.deepEqual(raw,before);
 }
});

test('complete animated states hold the final approved image through shot end',()=>{
  const seq=fullFrame({method:'frames',poses:['0s - Mara faces forward','2s - Mara turns toward the window'],frameHint:2});
  const draft={scenes:[{title:'Bedroom',description:'At night',transition:'cut',production:{id:'scene',shots:[{
    id:'shot',title:'Mara turns',seconds:4,fields:{},characterIds:[],objectIds:[],camera:'Static',dialogue:[],sequences:[seq],
  }]}}]};
  const requirements={sequences:[{sequenceId:seq.id,assets:['frame-a','frame-b']}],combinedRequirements:[]};
  const geometry={x:0,y:0,width:100,height:100,w:100,h:100};
  const frames=new Map([['frame-a',{assetId:'a.png',geometry,digest:'a'}],['frame-b',{assetId:'b.png',geometry,digest:'b'}]]);
  const [compiled]=compileShots(draft,requirements,frames,{fps:30});
  const layer=compiled.layers[0];
  assert.equal(layer.hold,true);
  assert.equal(sequenceFramesAt(layer,3.99,30)[0].frame.src,'b.png');
});

test('full-frame production requires its approved still or every animated frame',()=>{
  const still=fullFrame();
  const draft={scenes:[{title:'S',transition:'cut',production:{id:'scene',shots:[{id:'shot',title:'S',seconds:4,fields:{},characterIds:[],objectIds:[],camera:'Static',dialogue:[],sequences:[still]}]}}]};
  assert.throws(()=>compileShots(draft,{sequences:[{sequenceId:still.id,assets:['missing']}],combinedRequirements:[]},new Map(),{}),/Approve missing artwork/);
});

test('unsupported creative camera direction stays in the plan but cannot compile silently',()=>{
  const still=fullFrame(),draft={scenes:[{title:'S',transition:'cut',production:{id:'scene',shots:[{
    id:'shot',title:'S',seconds:4,fields:{},characterIds:[],objectIds:[],camera:'Cinematic',dialogue:[],sequences:[still],
  }]}}]};
  const requirements={sequences:[{sequenceId:still.id,assets:['frame']}],combinedRequirements:[]};
  const frames=new Map([['frame',{assetId:'approved.png',geometry:{x:0,y:0,width:100,height:100,w:100,h:100},digest:'approved'}]]);
  assert.throws(()=>compileShots(draft,requirements,frames,{}),/No local camera implementation/);
});

test('full-frame requirements include shot identities and avoid duplicate action artwork',()=>{
  const sequence=fullFrame({method:'frames',poses:['0s - faces forward','2s - turns toward window'],frameHint:2,continuity:'Mara keeps the lantern in her left hand.',
    actions:[{id:'move',category:'character',productionMethod:'frames',visualStates:[{description:'turn'}]}]});
  const character={id:'mara',name:'Mara',description:'short black hair and red coat',identity:{id:'mara',referenceIds:['mara-ref'],fields:{Clothing:'red coat'}}};
  const environment={id:'bedroom',name:'Bedroom',description:'blue moonlit bedroom',identity:{id:'bedroom',referenceIds:['room-ref'],fields:{Layout:'window on right'}}};
  const draft={characters:[character],environments:[environment],props:[],continuity:'Keep the blue moonlight and lantern identity across the bedroom shots.',artDirection:{fields:{},referenceIds:['style-ref']},scenes:[{
    title:'Night',objective:'She hears a sound',emotion:'uneasy',description:'Mara hears a sound',environment:'Bedroom',production:{id:'scene',shots:[{
      id:'shot',title:'At the window',description:'Mara holds a lantern',composition:'wide framing',camera:'Slow push in',fields:{Lighting:'blue moonlight'},
      characterIds:['mara'],objectIds:[],seconds:4,sequences:[sequence],
    }]},
  }]};
  const plan=planAssets(draft,{quality:'Cinematic',config:{style:'Illustrated'}});
  assert.equal(plan.sequences[0].assets.length,2);
  assert.equal(plan.sequences[0].actionRequirements.length,0);
  for(const asset of plan.assets.values()){
    assert.match(asset.prompt,/red coat/);
    assert.match(asset.prompt,/blue moonlit bedroom/);
    assert.deepEqual(asset.identityRefs,['mara-ref','room-ref']);
    assert.deepEqual(asset.styleRefs,['style-ref']);
    assert.match(asset.prompt,/Keep the blue moonlight and lantern identity/);
    assert.match(asset.prompt,/Mara keeps the lantern in her left hand/);
    assert.match(asset.prompt,/Preserve identity/);
    assert.match(asset.prompt,/wide framing/);
    assert.match(asset.prompt,/Slow push in/);
    assert.doesNotMatch(asset.prompt,/\bno people\b|environment only|environment establishing layer/);
    assert.match(asset.prompt,/full-frame cinematic/);
  }
});

test('background layer prompts keep their no-people restriction',()=>{
  const room=fullFrame({fullFrame:false});
  const draft={characters:[],environments:[],props:[],artDirection:{fields:{}},scenes:[{title:'Room',description:'A stone bedroom',environment:'Bedroom',production:{id:'scene',shots:[{
    id:'shot',title:'Empty room',seconds:4,fields:{},characterIds:[],objectIds:[],camera:'Static',dialogue:[],sequences:[room],
  }]}}]};
  const plan=planAssets(draft,{config:{style:'Illustrated'}});
  assert.match([...plan.assets.values()][0].prompt,/no people/);
});

test('legacy layered shots still need continuous background coverage',()=>{
  const legacy={kind:'background',method:'static',start:0,end:4};
  const character={kind:'character',method:'frames',start:0,end:4};
  assert.equal(hasBackgroundCoverage(4,[character]),false);
  assert.equal(hasBackgroundCoverage(4,[legacy,character]),true);
  assert.equal(hasBackgroundCoverage(4,[legacy,{...legacy,start:3.5,end:4}]),true);
  assert.equal(hasBackgroundCoverage(4,[{...legacy,end:1},{...legacy,start:1.01}]),false);
});

test('motion coverage is recomputed from visible presentation states, not stale saved flags',()=>{
  const intent={id:'turn',subjectId:'mara',type:'turn',visible:'Mara turns toward the window',evidence:'Shot direction',start:0,end:1,importance:'required',actionIds:[],sequenceIds:['full-frame'],coverage:'covered',reason:''};
  const sequence=fullFrame({end:1,method:'frames',poses:['0s - Facing forward','1s - Facing window'],frameHint:2});
  const draft={scenes:[{title:'Bedroom',transition:'cut',production:{id:'scene',shots:[{id:'shot',title:'Turn',seconds:1,fields:{},characterIds:['mara'],objectIds:[],camera:'Static',dialogue:[],sequences:[sequence],motionIntents:[intent]}]}}]};
  const requirements={sequences:[{sequenceId:sequence.id,assets:['a','b']}],combinedRequirements:[]};
  const geometry={x:0,y:0,width:100,height:100,w:100,h:100};
  const frames=new Map([['a',{assetId:'a.png',geometry,digest:'a'}],['b',{assetId:'b.png',geometry,digest:'b'}]]);
  const original=structuredClone(draft);
  assert.equal(evaluateMotionCoverage(intent,[sequence],30).coverage,'unresolved');
  assert.throws(()=>compileShots(draft,requirements,frames,{fps:30}),/Required movement is not covered/);
  assert.deepEqual(draft,original);
  sequence.poses[1]='0.965s - Facing window';
  assert.equal(evaluateMotionCoverage(intent,[sequence],30).coverage,'covered');
  assert.equal(evaluateMotionCoverage(intent,[sequence],24).coverage,'unresolved');
  assert.throws(()=>compileShots(draft,requirements,frames,{fps:24}),/Required movement is not covered/);
  sequence.poses[1]='0.5s - Facing window';intent.coverage='unresolved';intent.reason='Outdated cached status';
  const refreshed=validateMotionIntents([intent],{sequences:[sequence],seconds:1,subjects:['mara']});
  assert.equal(refreshed[0].coverage,'covered');assert.equal(intent.coverage,'unresolved');
  for(const fps of [24,30]){
    const [compiled]=compileShots(draft,requirements,frames,{fps});
    assert.equal(sequenceFramesAt(compiled.layers[0],0.5,fps)[0].frame.src,'b.png');
  }
  assert.equal(intent.coverage,'unresolved');
  assert.equal(evaluateMotionCoverage({...intent,sequenceIds:['missing']},[sequence],30,true).coverage,'unresolved');
});

test('historical literal-pose artwork is adopted only when ordered visual descriptions and the full recipe still match',()=>{
  const sequence=fullFrame({subjectId:'room',method:'frames',poses:['0s - Mara faces forward','3s - Mara turns'],frameHint:2});
  const old={characters:[],environments:[{name:'Room',description:'Stone room',identity:{id:'room',fields:{},referenceIds:['ref-room']}}],props:[],artDirection:{fields:{},referenceIds:[]},scenes:[{title:'Night',environment:'Room',transition:'Cut',production:{id:'scene',style:{},shots:[{id:'shot',title:'Turn',seconds:4,fields:{},style:{},characterIds:[],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
  const history=historicalPoseVariants([old]);
  const prior=planAssets(old);
  const bindings=prior.assets.map((a,i)=>({fingerprint:a.fingerprint,assetId:'prepared-'+i,approved:1}));
  const preservedFingerprints=new Set(bindings.map(a=>a.fingerprint));
  const current=structuredClone(old);
  current.scenes[0].production.shots[0].sequences[0].poses[1]='3.5s - Mara turns';
  const options={config:{style:'Illustrated'},approvedAssets:bindings,preservedFingerprints,historicalPoses:history};
  const adopted=planAssets(current,options);
  assert.deepEqual(adopted.assets.map(a=>a.fingerprint),prior.assets.map(a=>a.fingerprint));
  assert.deepEqual(adopted.assets.map(a=>a.assetId),bindings.map(a=>a.assetId));
  assert.deepEqual(adopted.assets.map(a=>a.duration),[3.5,.5]);
  assert.equal(old.scenes[0].production.shots[0].sequences[0].poses[1],'3s - Mara turns');
  for(const change of [
    d=>{d.scenes[0].production.shots[0].sequences[0].poses[1]='3.5s - Mara sits';},
    d=>{d.scenes[0].production.shots[0].camera='Wide shot';},
    d=>{d.environments[0].identity.referenceIds=['different-ref'];},
    d=>{d.scenes[0].production.shots[0].sequences[0].id='unrelated';}
  ]){
    const edited=structuredClone(current);change(edited);
    assert.notEqual(planAssets(edited,options).assets[1].assetId,'prepared-1');
  }
  // A changed reference revision must never revive the old approved image.
  const revised=planAssets(old,{identityDependencies:new Map([['background:room','old-revision']])});
  const revisedBindings=revised.assets.map((a,i)=>({fingerprint:a.fingerprint,assetId:'revised-'+i,approved:1}));
  const revisedOptions={...options,approvedAssets:revisedBindings,preservedFingerprints:new Set(revisedBindings.map(a=>a.fingerprint)),identityDependencies:new Map([['background:room','old-revision']])};
  assert.deepEqual(planAssets(current,revisedOptions).assets.map(a=>a.assetId),revisedBindings.map(a=>a.assetId));
  const outdated=planAssets(current,{...revisedOptions,identityDependencies:new Map([['background:room','new-revision']])});
  assert.ok(outdated.assets.every(a=>!a.assetId));
});

test('manual full-frame state direction follows exact descriptions and changes only the intended prompt',()=>{
 const sequence=fullFrame({method:'frames',poses:['0s - Closed hatch','1s - Half open hatch','3s - Open hatch'],frameHint:3});
 const draft={characters:[],environments:[],props:[],artDirection:{fields:{}},scenes:[{title:'Reveal',environment:'',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,fields:{Framing:'Static wide view'},characterIds:[],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const old=planAssets(draft,{config:{style:'Illustrated'}});
 sequence.stateDirections=[{state:'Half open hatch',change:'structural',preserve:'Same brass hinges and viewpoint'}];
 const plan=planAssets(draft,{config:{style:'Illustrated'},preservedFingerprints:new Set(old.assets.map(a=>a.fingerprint))});
 assert.equal(plan.sequences[0].progression.length,3);
 assert.equal(plan.sequences[0].progression[1].at,1);
 assert.equal(plan.sequences[0].progression[1].change,'structural');
 assert.equal(plan.assets[1].visualContext.stateChange,'structural');
 assert.match(plan.assets[1].prompt,/Same brass hinges and viewpoint/);
 assert.doesNotMatch(plan.assets[0].prompt,/Same brass hinges and viewpoint/);
 assert.notEqual(plan.assets[1].fingerprint,old.assets[1].fingerprint);
 assert.equal(plan.assets[0].fingerprint,old.assets[0].fingerprint);
 assert.equal(plan.assets[2].fingerprint,old.assets[2].fingerprint);
});

test('full-frame identity revisions include non-primary visible shot members and explicit style versions',()=>{
 const draft={characters:[{name:'Traveler',description:'Coat',identity:{id:'traveler',fields:{},referenceIds:[]}}],environments:[{name:'Cabin',description:'Cabin',identity:{id:'cabin',fields:{},referenceIds:[]}}],props:[{name:'Compass',id:'compass',description:'Bronze compass',fields:{},referenceIds:[]}],artDirection:{fields:{},referenceIds:['style']},scenes:[{title:'One',environment:'Cabin',production:{id:'scene',shots:[{id:'first',title:'Traveler',seconds:4,fields:{},characterIds:['traveler'],objectIds:['compass'],camera:'Static',sequences:[fullFrame({id:'first-frame',subjectId:'cabin'})]},{id:'second',title:'Empty cabin',seconds:4,fields:{},characterIds:[],objectIds:[],camera:'Static',sequences:[fullFrame({id:'second-frame',subjectId:'cabin'})]}]}}]};
 const config={renderingStyle:'Illustrated',generation:{characterConsistency:true,environmentConsistency:true}};
 const revisions=new Map([['background:cabin','reference:room'],['character:traveler','reference:person-1'],['object:compass','reference:prop-1']]);
 const style=new Map([['style','approved:style-1']]);
 const before=planAssets(draft,{config,identityDependencies:revisions,libraryRevisions:style});
 const approvedAssets=before.assets.map((a,i)=>({fingerprint:a.fingerprint,assetId:'image-'+i,approved:1}));
 const options={config,preservedFingerprints:new Set(approvedAssets.map(a=>a.fingerprint)),approvedAssets,libraryRevisions:style};
 assert.equal(before.assets[0].referenceDependencies.identities.length,3);
 assert.equal(before.assets[1].referenceDependencies.identities.length,1);
 const changed=new Map(revisions);changed.set('character:traveler','reference:person-2');
 const after=planAssets(draft,{...options,identityDependencies:changed});
 assert.notEqual(after.assets[0].fingerprint,before.assets[0].fingerprint);assert.equal(after.assets[0].assetId,null);
 assert.equal(after.assets[1].fingerprint,before.assets[1].fingerprint);assert.equal(after.assets[1].assetId,'image-1');
 const stale=new Map(revisions);stale.set('object:compass','stale:old');assert.equal(planAssets(draft,{...options,identityDependencies:stale}).assets[0].referenceOutdated,true);
 assert.ok(planAssets(draft,{...options,identityDependencies:revisions,libraryRevisions:new Map([['style','approved:style-2']])}).assets.every(a=>!a.assetId));
});

test('explicit per-state visibility excludes off-screen identities and overrides visible text',()=>{
 const sequence=fullFrame({subjectId:'cabin',method:'frames',poses:['0s - Closed hatch','2s - Open hatch'],frameHint:2,stateDirections:[{state:'Open hatch',change:'structural',preserve:'Same hatch and lighting',visibleSubjectIds:['cabin'],focus:'environment',framing:'Close view of the aperture',visibleText:'7'}]});
 const draft={characters:[{name:'Traveler',description:'Blue coat',identity:{id:'traveler',fields:{},referenceIds:['person']}}],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{},referenceIds:['location']}}],props:[],artDirection:{fields:{}},scenes:[{title:'One',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,fields:{Framing:'Wide view','Visible text':'4'},characterIds:['traveler'],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const result=planAssets(draft,{config:{renderingStyle:'Illustrated'},identityDependencies:new Map([['character:traveler','reference:1'],['background:cabin','reference:2']])});
 assert.ok(result.assets[0].visualContext.identities.some(x=>x.name==='Traveler'));
 const last=result.assets[1];assert.equal(last.visualContext.explicitVisibility,true);assert.deepEqual(last.visualContext.identities.map(x=>x.name),['Cabin']);
 assert.doesNotMatch(last.prompt,/Traveler|Blue coat|Visible text: 4/);assert.match(last.prompt,/Visible text: 7/);assert.match(last.prompt,/Close view of the aperture/);
 assert.ok(!last.identityRefs.includes('person'));assert.ok(!last.referenceDependencies.identities.some(([key])=>key==='character:traveler'));
});

test('V5 static visual state can remove off-screen characters and replace contradictory shot prose',()=>{
 const sequence=fullFrame({subjectId:'cabin',stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same elevator architecture',visibleSubjectIds:['cabin'],shotDescription:'An empty elevator with open doors',composition:'Centered empty elevator'}]});
 const draft={characters:[{name:'Traveler',description:'Blue coat',identity:{id:'traveler',fields:{},referenceIds:['person']}}],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{},referenceIds:['location']}}],props:[],artDirection:{fields:{}},scenes:[{title:'One',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Reveal',description:'Traveler stands beside closed doors',seconds:4,fields:{},characterIds:['traveler'],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const result=planAssets(draft,{config:{renderingStyle:'Illustrated'}});
 assert.equal(result.assets.length,1);
 assert.deepEqual(result.assets[0].visualContext.identities.map(x=>x.name),['Cabin']);
 assert.match(result.assets[0].prompt,/An empty elevator with open doors/);
 assert.doesNotMatch(result.assets[0].prompt,/Traveler|closed doors|Blue coat/);
 assert.ok(!result.assets[0].identityRefs.includes('person'));
});

test('V5 guided opening gate requires actual visual acceptance and preserves fast mode',async()=>{
 const {openingGate}=await import('../app/server/sequence/opening-gate.mjs');
 const opening={fingerprint:'opening',uses:[{shotId:'shot',sequenceId:'sequence',frame:0}]};
 const dependent={fingerprint:'dependent',uses:[{shotId:'shot',sequenceId:'sequence',frame:1}]};
 const loaded={plan:{sequences:[{sequenceId:'sequence',fullFrame:true,method:'frames',assets:['opening','dependent']}]},bindings:new Map([['opening',{approved:1}]]),config:{generation:{productionMode:'guided'}},visualAccepted:new Set(),visualRejected:new Map()};
 assert.deepEqual(openingGate(loaded,[opening,dependent]).ready,[opening]);
 loaded.visualAccepted.add('opening');
 assert.deepEqual(openingGate(loaded,[dependent]).ready,[dependent]);
 loaded.visualRejected.set('opening',{status:'needs-correction'});
 assert.equal(openingGate(loaded,[dependent]).waiting.length,1);
 loaded.config.generation.productionMode='fast';
 assert.deepEqual(openingGate(loaded,[dependent]).ready,[dependent]);
});

test('V5 visual occurrence identity survives text edits, insertions, deletion and trimming',()=>{
 const original=fullFrame({method:'frames',poses:['0s - Closed hatch','1s - Open hatch','2s - Closed hatch'],visualStateIds:['opening','middle','ending'],stateDirections:[{stateId:'ending',state:'Closed hatch',change:'structural',preserve:'Same hinges'}]});
 assert.equal(stateDirectionAt(original,0),undefined);
 assert.equal(stateDirectionAt(original,2).preserve,'Same hinges');
 const renamed={...original,...editVisualState(original,2,'2s - Hatch closes again')};
 assert.equal(visualStateId(renamed,2),'ending');
 assert.equal(stateDirectionAt(renamed,2).state,'Hatch closes again');
 const added={...renamed,...editVisualState(renamed,3,'3s - Final hold',()=> 'new-state')};
 assert.equal(visualStateId(added,3),'new-state');
 const removed={...added,...editVisualState(added,1,null)};
 assert.equal(visualStateId(removed,1),'ending');
 assert.equal(stateDirectionAt(removed,1).preserve,'Same hinges');
 const trimmed=trimSequence(renamed,2,4,2);
 assert.equal(trimmed.method,'static');assert.deepEqual(trimmed.visualStateIds,['ending']);
 assert.equal(stateDirectionAt(trimmed,0).preserve,'Same hinges');
});


test('V5 guided dependency planning chooses primary visible focus without requiring unused identity revisions',()=>{
 const sequence=fullFrame({subjectId:'cabin',stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same brass architecture',focus:'environment'}]});
 const draft={characters:[{name:'Traveler',description:'Blue coat',identity:{id:'traveler',fields:{},referenceIds:['person']}}],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{},referenceIds:['location']}}],props:[],artDirection:{fields:{}},scenes:[{title:'One',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,fields:{Framing:'Wide view'},characterIds:['traveler'],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const config={renderingStyle:'Illustrated',generation:{productionMode:'guided',characterConsistency:true,environmentConsistency:true}};
 const revisions=new Map([['background:cabin','reference:room'],['character:traveler','stale:portrait']]);
 const row=planAssets(draft,{config,identityDependencies:revisions}).assets[0];
 assert.equal(row.conditioningIdentity.id,'cabin');assert.deepEqual(row.referenceDependencies.identities,[['background:cabin','reference:room']]);assert.equal(row.referenceOutdated,false);assert.match(row.prompt,/Traveler/);
 revisions.set('character:traveler','reference:new');
 assert.equal(planAssets(draft,{config,identityDependencies:revisions}).assets[0].fingerprint,row.fingerprint);
 revisions.set('background:cabin','reference:new-room');
 assert.notEqual(planAssets(draft,{config,identityDependencies:revisions}).assets[0].fingerprint,row.fingerprint);
});


test('V5 explicit state lighting, atmosphere, perspective and continuity replace inherited structured instructions',()=>{
 const sequence=fullFrame({subjectId:'cabin',method:'frames',poses:['0s - The lamp burns','2s - The lamp extinguishes'],frameHint:2,perspective:'Overhead camera',continuity:'Keep lamp burning',stateDirections:[{state:'The lamp extinguishes',change:'structural',preserve:'Same geometry',lighting:'Moonlight only',atmosphere:'Cold and silent',perspective:'Eye-level view',cameraDirection:'Fixed view',continuity:'Keep the lamp extinguished'}]});
 const draft={characters:[],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{Lighting:'Bright amber lantern',Atmosphere:'Warm haze'},referenceIds:[]}}],props:[],artDirection:{fields:{}},continuity:'Keep lamp burning',scenes:[{title:'One',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Lamp',seconds:4,fields:{Lighting:'Bright amber lantern',Atmosphere:'Warm haze',Continuity:'Keep lamp burning'},characterIds:[],objectIds:[],camera:'Slow push',sequences:[sequence]}]}}]};
 const planned=planAssets(draft,{config:{renderingStyle:'Illustrated'}});
 assert.match(planned.assets[0].prompt,/Bright amber lantern/);
 assert.match(planned.assets[1].prompt,/Moonlight only/);assert.match(planned.assets[1].prompt,/Cold and silent/);
 assert.doesNotMatch(planned.assets[1].prompt,/Bright amber lantern|Warm haze|Overhead camera|Keep lamp burning|Slow push/);
 assert.match(planned.assets[1].prompt,/Eye-level view/);
 assert.ok(planned.assets[1].compiler.resolvedSpecification.overrides.includes('lighting'));
});

test('V5 provider occurrence index disambiguates repeated states and preserves exact identity after regeneration',async()=>{
 const {validateSequences}=await import('../app/server/creative/sequences.mjs');
 const {reconcileVisualOccurrences}=await import('../app/server/creative/production.mjs');
 const seq=fullFrame({method:'frames',poses:['0s - Closed hatch','1s - Open hatch','2s - Closed hatch'],frameHint:3,stateDirections:[{state:'Closed hatch',stateIndex:2,change:'structural',preserve:'Same brass hinges'}]});
 const options={seconds:4,characters:[],objects:[],environment:'',ai:true};
 const [saved]=validateSequences([seq],options);
 assert.deepEqual(saved.visualStateIds,['state-1','state-2','state-3']);
 assert.equal(saved.stateDirections[0].stateId,'state-3');
 assert.equal(stateDirectionAt(saved,0),undefined);
 assert.equal(stateDirectionAt(saved,2).preserve,'Same brass hinges');
 assert.throws(()=>validateSequences([{...seq,stateDirections:[{...seq.stateDirections[0],stateIndex:1}]}],options),/exactly one authored occurrence/);
 const [updated]=validateSequences([{...seq,poses:['0s - Closed hatch','1s - Open hatch','2s - Closed hatch','3s - Empty hallway']}],options);
 const result=reconcileVisualOccurrences(saved,updated);
 assert.deepEqual(result.visualStateIds.slice(0,3),saved.visualStateIds);
 assert.equal(new Set(result.visualStateIds).size,4);
 assert.equal(stateDirectionAt(result,2).stateId,'state-3');
});


test('V5 stable occurrence artwork keys retain unchanged states after an adjacent insertion',()=>{
 const sequence=fullFrame({method:'frames',poses:['0s - Closed hatch','2s - Open hatch'],frameHint:2});
 const draft={characters:[],environments:[],props:[],artDirection:{fields:{}},scenes:[{title:'Reveal',environment:'',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,fields:{Framing:'Static wide view'},characterIds:[],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const config={renderingStyle:'Illustrated'};
 const old=planAssets(draft,{config}),historical=structuredClone(draft);
 const approvedAssets=old.assets.map((a,i)=>({fingerprint:a.fingerprint,assetId:'legacy-'+i,approved:1}));
 sequence.visualStateIds=['state-1','inserted','state-2'];sequence.poses=['0s - Closed hatch','1s - Half open hatch','2s - Open hatch'];
 const options={config,approvedAssets,preservedFingerprints:new Set(old.assets.map(a=>a.fingerprint)),historicalPositions:historicalStatePositions([historical])};
 const migrated=planAssets(draft,options);
 assert.equal(migrated.assets[0].assetId,'legacy-0');assert.equal(migrated.assets[1].assetId,null);assert.equal(migrated.assets[2].assetId,'legacy-1');
 const newKeys=planAssets(draft,{config}).assets.map(a=>a.fingerprint);
 sequence.visualStateIds.splice(1,1);sequence.poses.splice(1,1);
 assert.deepEqual(planAssets(draft,{config}).assets.map(a=>a.fingerprint),[newKeys[0],newKeys[2]]);
});


test('V5.1 conditioning selection consumes resolved framing and explicit visible identity',()=>{
 const sequence=fullFrame({subjectId:'cabin',method:'frames',poses:['0s - Traveler waits','2s - Hatch opens'],frameHint:2,stateDirections:[{state:'Hatch opens',change:'structural',preserve:'Brass cabin',composition:'Wide establishing view of cabin',framing:'Empty wide environment',perspective:'Eye level',primaryConditioningId:'cabin'}]});
 const draft={characters:[{name:'Traveler',description:'Blue coat',identity:{id:'traveler',fields:{},referenceIds:[]}}],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{},referenceIds:[]}}],props:[],artDirection:{fields:{}},scenes:[{title:'Reveal',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,shot:'Portrait of Traveler',composition:'Portrait of Traveler',fields:{Framing:'Portrait of Traveler'},characterIds:['traveler'],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const config={renderingStyle:'Illustrated',generation:{productionMode:'guided',characterConsistency:true,environmentConsistency:true}};
 const [first,last]=planAssets(draft,{config}).assets;
 assert.equal(first.conditioningIdentity.id,'traveler');assert.equal(last.conditioningIdentity.id,'cabin');
 assert.equal(last.visualContext.framing,last.compiler.resolvedSpecification.framing);
 assert.doesNotMatch(last.visualContext.framing,/Portrait of Traveler/);
 assert.match(last.visualContext.framing,/Empty wide environment/);
});

test('V5.1 AI reconciliation preserves protected manual state instructions or rejects removal',async()=>{
 const {reconcileVisualOccurrences}=await import('../app/server/creative/production.mjs');
 const old=fullFrame({method:'frames',poses:['0s - Closed hatch','2s - Open hatch'],visualStateIds:['a','b'],stateDirections:[{state:'Open hatch',stateId:'b',manualOverride:true,change:'structural',preserve:'Brass hinge',lighting:'Blue light'}]});
 const next={...old,stateDirections:[{state:'Open hatch',stateId:'b',change:'subtle',preserve:'New hinge',lighting:'Red light'}]};
 const result=reconcileVisualOccurrences(old,next);
 assert.equal(stateDirectionAt(result,1).lighting,'Blue light');
 assert.equal(stateDirectionAt(result,1).manualOverride,true);
 assert.throws(()=>reconcileVisualOccurrences(old,{...next,poses:['0s - Closed hatch','2s - New hallway'],stateDirections:[]}),/manually directed visual state/);
});


test('V5.1 selected-reference dependency ignores unused alternate revisions and retains exact approved prior evidence',()=>{
 const sequence=fullFrame({subjectId:'cabin',stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same cabin',primaryConditioningId:'cabin'}]});
 const draft={characters:[],environments:[{name:'Cabin',description:'Brass cabin',identity:{id:'cabin',fields:{},referenceIds:['chosen','alternate']}}],props:[],artDirection:{fields:{}},scenes:[{title:'Reveal',environment:'Cabin',production:{id:'scene',shots:[{id:'shot',title:'Reveal',seconds:4,fields:{Framing:'Wide view'},characterIds:[],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const config={renderingStyle:'Illustrated',generation:{productionMode:'guided',environmentConsistency:true}};
 const original={config,libraryRevisions:new Map([['chosen','approved:one'],['alternate','approved:two']])};
 const old=planAssets(draft,original).assets[0];
 const selected={config,libraryRevisions:new Map([['chosen','approved:one'],['alternate','stale:missing']]),resolveReference:()=>({id:'chosen',asset:'one'}),preservedFingerprints:new Set([old.fingerprint]),approvedAssets:[{fingerprint:old.fingerprint,assetId:'old-art',approved:1}],savedReferenceEvidence:[{base:old.baseFingerprint,key:old.fingerprint,libraryId:'chosen',asset:'one',style:null}]};
 const current=planAssets(draft,selected).assets[0];
 assert.equal(current.referenceOutdated,false);
 assert.deepEqual(current.referenceDependencies.libraries,[['chosen','approved:one']]);
 assert.equal(current.assetId,'old-art');assert.equal(current.fingerprint,old.fingerprint);
 const changed=planAssets(draft,{...selected,resolveReference:()=>({id:'chosen',asset:'new-one'})}).assets[0];
 assert.equal(changed.assetId,null);assert.notEqual(changed.fingerprint,old.fingerprint);
});

test('V5.2 per-subject state overrides replace inherited clothing and preserve unaffected identity',async()=>{
 const {validateSequences}=await import('../app/server/creative/sequences.mjs');
 const sequence=fullFrame({method:'frames',poses:['0s - Traveler waits','2s - Traveler changes coat'],frameHint:2,stateDirections:[{state:'Traveler changes coat',change:'structural',preserve:'Same face and location',subjectStates:[{identityId:'traveler',clothing:'Red raincoat',pose:'Standing upright'}]}]});
 const draft={characters:[{name:'Traveler',description:'Traveler in a blue coat',identity:{id:'traveler',fields:{Clothing:'Blue coat',Hair:'Black hair','Facial characteristics':'Freckles'},referenceIds:[]}}],environments:[],props:[],artDirection:{fields:{}},scenes:[{title:'One',environment:'',production:{id:'scene',shots:[{id:'shot',title:'Coat',seconds:4,fields:{Framing:'Wide view'},characterIds:['traveler'],objectIds:[],camera:'Static',sequences:[sequence]}]}}]};
 const [first,last]=planAssets(draft,{config:{renderingStyle:'Illustrated'}}).assets;
 assert.match(first.prompt,/Blue coat/i);assert.match(last.prompt,/Red raincoat/);assert.doesNotMatch(last.prompt,/Blue coat/i);assert.match(last.prompt,/Freckles/);assert.match(last.prompt,/Standing upright/);
 assert.equal(last.compiler.resolvedSpecification.subjectStates[0].identityId,'traveler');
 const options={seconds:4,characters:['traveler'],objects:[],environment:''};
 assert.equal(validateSequences([sequence],options)[0].stateDirections[0].subjectStates[0].clothing,'Red raincoat');
 assert.throws(()=>validateSequences([{...sequence,stateDirections:[{...sequence.stateDirections[0],visibleSubjectIds:[]}]}],options),/distinct visible registered identities/);
});

test('an AI state whose primary identity its visible list leaves out keeps that identity as a visible subject; saved plans still refuse it',async()=>{
 const {validateSequences}=await import('../app/server/creative/sequences.mjs');
 const {repairShot}=await import('../app/server/creative/repair.mjs');
 const sequence=fullFrame({stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same room',visibleSubjectIds:[],primaryConditioningId:'traveler'}]});
 const shot={id:'shot',title:'Room',seconds:4,fields:{},characterIds:['traveler'],objectIds:[],sequences:[sequence]};
 const repaired=repairShot(shot,{cast:['traveler'],props:[],environment:''});
 const [saved]=validateSequences(repaired.sequences,{seconds:4,characters:['traveler'],objects:[],environment:'',ai:true});
 assert.deepEqual(saved.stateDirections[0].visibleSubjectIds,['traveler']);
 assert.equal(saved.stateDirections[0].primaryConditioningId,'traveler');
 assert.throws(()=>validateSequences([sequence],{seconds:4,characters:['traveler'],objects:[],environment:''}),/must be visible in this state/);
});

test('V5.2 specification reports invisible conditioning as a blocking structured conflict',()=>{
 const sequence=fullFrame({stateDirections:[{state:'Static composition',change:'new-composition',preserve:'Same room',visibleSubjectIds:[],primaryConditioningId:'traveler'}]});
 const draft={characters:[{name:'Traveler',identity:{id:'traveler',fields:{}}}],environments:[],props:[],artDirection:{fields:{}},scenes:[{title:'One',environment:'',production:{id:'scene',shots:[{id:'shot',title:'Room',seconds:4,fields:{},characterIds:['traveler'],objectIds:[],sequences:[sequence]}]}}]};
 const row=planAssets(draft,{config:{renderingStyle:'Illustrated'}}).assets[0];
 assert.ok(row.compiler.conflicts.some(c=>c.code==='invisible-primary'&&c.severity==='blocking'));
});
