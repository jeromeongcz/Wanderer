import assert from 'node:assert/strict';
import test from 'node:test';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault,validatePlan,buildPrompt,sequencePlanSchema,planSchema} from '../app/server/creative/schema.mjs';
import {cutSequences} from '../app/shared/sequences.ts';
const verify=(p,duration=8,options={})=>validatePlan(p,{...configDefault,duration},'Folklore',true,{production:true,requireV2:true,requireSequences:true,...options});
test('open-ended movement without structured action phases remains valid creative direction',()=>{
  const p=forestPlan({withActions:true});
  const movement=p.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
  movement.actions=[];
  movement.fullFrame=false;
  movement.action='The diver swims toward the sunken cemetery and turns to look back.';
  const checked=verify(p,8,{ai:true});
  const saved=checked.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
  assert.equal(saved.action,movement.action);
  assert.deepEqual(saved.actions,[]);
});
test('sequence plans support overlapping independent tracks and a 60-second contract',()=>{
  for(const length of [8,60]){
    const checked=verify(forestPlan({minutes:length===60}),length);
    assert.equal(checked.scenes.reduce((sum,s)=>sum+s.seconds,0),length);
    assert.ok(checked.scenes.every(s=>s.production.shots.every(q=>q.sequences.length>=8)));
  }
  const p=forestPlan({withActions:true}), seq=p.scenes[0].production.shots[0].sequences;
  assert.equal(cutSequences(seq,2,3,true)[0].start,0);
  assert.notEqual(cutSequences(seq,2,3,true)[0].id,seq[0].id);
  seq[1].track=seq[0].track;
  assert.throws(()=>verify(p),/Overlapping/);
  seq[1].track='trees';seq[1].end=5.5;
  assert.throws(()=>verify(p),/Invalid sequence end/);
  seq[1].end=5;seq[1].subjectId='phantom';
  assert.throws(()=>verify(p),/Invalid sequence subject "phantom" in sequence "tree line"\. Allowed: cedar-forest\./);
  seq[1].subjectId='cedar-forest';seq[1].id=seq[0].id;
  assert.throws(()=>verify(p),/Duplicate sequence/);
});
test('sequence generation has its own output schema and legacy contracts still load without mutation',()=>{
  const p=forestPlan({withActions:true});delete p.scenes[0].production.shots[0].sequences;
  assert.throws(()=>verify(p),/sequences per shot/);
  const parsed=validatePlan(p,{...configDefault,duration:8},'Folklore',true,{production:true});
  assert.equal(parsed.scenes[0].production.shots[0].sequences,undefined);
  const schema=s=>s.properties.scenes.items.properties.production.properties.shots.items.properties;
  assert.ok(schema(sequencePlanSchema).sequences);
  const sequenceVariants=schema(sequencePlanSchema).sequences.items.anyOf;
  const frameVariant=sequenceVariants.find(v=>v.properties.method.enum.includes('frames'));
  const stillVariant=sequenceVariants.find(v=>!v.properties.method.enum.includes('frames'));
  assert.deepEqual(frameVariant.properties.method.enum,['frames']);
  assert.equal(frameVariant.properties.poses.minItems,2);
  assert.equal(frameVariant.properties.poses.uniqueItems,undefined);
  assert.equal(frameVariant.properties.poses.maxItems,24);
  assert.equal(stillVariant.properties.poses.minItems,undefined);
  assert.equal(stillVariant.properties.poses.maxItems,24);
  assert.equal(schema(planSchema).sequences,undefined);
  const prompt=buildPrompt({title:'Forest',kind:'Folklore',format:'16:9',premise:'Travel'}, {...configDefault,details:{fields:{'Production plan format':'Sequences'}}},null,null,null,null);
  assert.match(prompt,/Add sequence plans and motionIntents to every shot/);
  assert.match(prompt,/For every sequence with method "frames", provide at least two distinct, ordered pose descriptions/);
});

import {planAssets,generationScope} from '../app/server/sequence/assets.mjs';
test('asset planning reuses equal frames, stays perspective- and version-aware, and targets one failed frame',()=>{
  const p=verify(forestPlan({withActions:true}));
  const plan=planAssets(p,{budget:7,layered:true});
  const close=p.scenes[0].production.shots[1],seq=close.sequences.find(s=>s.kind==='character');
  assert.equal(plan.summary.missing,14);
  assert.equal(plan.summary.exceedsBudget,true);
  const [one,...rest]=generationScope(plan,{shotId:close.id,sequenceId:seq.id,frame:2});
  assert.equal(rest.length,0);assert.equal(one.uses.length,2);
  assert.match(one.prompt,/right foot passes/);
  const approved={approved:true,assetId:'artwork',fingerprint:one.fingerprint};
  assert.equal(generationScope(planAssets(p,{approvedAssets:[approved]}),{sequenceId:seq.id,frame:2}).length,0);
  seq.perspective='front view';
  const diff=generationScope(planAssets(p),{sequenceId:seq.id,frame:2})[0];
  assert.notEqual(diff.fingerprint,one.fingerprint);
  assert.deepEqual(generationScope(plan,{failedFingerprints:new Set([one.fingerprint])}).map(x=>x.fingerprint),[one.fingerprint]);
  assert.equal(generationScope(planAssets(p,{quality:'Draft'}),{sequenceId:seq.id}).length,4);
  const action=plan.sequences.find(s=>s.sequenceId==='shot-0-0-walk').actionRequirements[0];
  assert.equal(action.artworks,3);
  const actionFrames=generationScope(plan,{sequenceId:'shot-0-0-walk',actionId:'forest-walk-gait-v1'});
  assert.equal(actionFrames.length,3);
  assert.match(actionFrames[1].prompt,/weight transfers through mid-stride/);
  assert.equal(generationScope(plan,{sequenceId:'shot-0-0-walk',actionId:'forest-walk-gait-v1',actionFrame:1}).length,1);
});

import {assembleShots,frameAt} from '../app/server/sequence/playback.mjs';
test('assembly preserves gait phase across adjacent compatible shots with frame-accurate, seek-safe timing',()=>{
  const p=verify(forestPlan({withActions:true})),prepared={};
  for(const q of p.scenes[0].production.shots)for(const s of q.sequences){
    if(!['audio','procedural'].includes(s.method))prepared[s.id]={frames:Array.from({length:s.method==='frames'?8:1},(_,i)=>({src:'asset-'+i,duration:s.method==='frames'?.15:8}))};
  }
  const [wide,close]=assembleShots(p,prepared);
  assert.equal(wide.end,5);assert.equal(close.end,8);
  const character=close.layers.find(x=>x.kind==='character');
  assert.equal(character.phase,5);
  assert.equal(frameAt(character,0).src,'asset-1');
  assert.equal(frameAt(character,3),null);
  const copy=structuredClone(p);copy.scenes[0].production.shots[1].sequences.find(s=>s.kind==='character').perspective='front view';
  assert.equal(assembleShots(copy,prepared)[1].layers.find(x=>x.kind==='character').phase,0);
  assert.throws(()=>assembleShots(p,{}),/Missing prepared frames/);
});

import {compileShots} from '../app/server/sequence/assemble.mjs';
import {sequenceFrame,sequenceFramesAt} from '../app/shared/sequence-frame.ts';
test('generic compilation rejects missing frames, keeps a selected shot independent, and shares deterministic seeking',()=>{
  const p=verify(forestPlan({withActions:true}));
  for(const q of p.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>s.method!=='layered');
  const plan=planAssets(p);
  assert.throws(()=>compileShots(p,plan,new Map(),{allowAudio:true}),/Approve missing artwork/);
  const frames=new Map(plan.assets.map((x,i)=>[x.fingerprint,{assetId:'picture-'+i,digest:x.fingerprint,geometry:{x:0,y:0,width:80,height:80,w:80,h:80}}]));
  const [wide,close]=compileShots(p,plan,frames,{allowAudio:true});
  assert.equal(close.start,5);
  assert.equal(wide.layers.find(x=>x.kind==='character').zoom,.69);
  assert.equal(close.layers.find(x=>x.kind==='character').phase,5);
  assert.ok(sequenceFrame(close.layers.find(x=>x.kind==='character'),1).src.startsWith('picture-'));
  const gait=wide.layers.find(x=>x.kind==='character');
  assert.equal(gait.actionSchedule?.fps,30);
  assert.ok(gait.actionSchedule?.states.length>=3);
  assert.ok(sequenceFramesAt(gait,.2,30)[0]?.frame.src.startsWith('picture-'));
  assert.equal(wide.effects[0].kind,'fog');
  assert.equal(compileShots(p,plan,frames,{shotId:close.id,allowAudio:true}).length,1);
});

test('action-only frame sequences compile with explicit visual state artwork',()=>{
  const p=verify(forestPlan({withActions:true}));
  for(const shot of p.scenes[0].production.shots)shot.sequences=shot.sequences.filter(sequence=>sequence.method!=='layered');
  const walk=p.scenes[0].production.shots[0].sequences.find(sequence=>sequence.kind==='character');
  const action=walk.actions[0];
  action.visualStates=[
    {id:'first',at:0,description:'First foot plants',prompt:'Foot on ground'},
    {id:'middle',at:.4,description:'Weight transfers',prompt:'Weight moving forward'},
    {id:'last',at:.8,description:'Next foot lands',prompt:'Other foot on ground'},
  ];
  const plan=planAssets(p);
  assert.equal(plan.sequences.find(sequence=>sequence.sequenceId===walk.id).assets.length,0);
  const frames=new Map(plan.assets.map((asset,index)=>[asset.fingerprint,{assetId:'picture-'+index,digest:asset.fingerprint,geometry:{x:0,y:0,width:80,height:80,w:80,h:80}}]));
  const shot=compileShots(p,plan,frames,{allowAudio:true})[0];
  const layer=shot.layers.find(sequence=>sequence.kind==='character');
  assert.equal(layer.actionSchedule.states.length%3,0);
  assert.deepEqual(layer.actionSchedule.states.slice(0,3).map(state=>state.state),action.visualStates.map(state=>state.description));
});

test('combined pose requirements cover only observed overlapping frame states and retain attachment guidance',()=>{
  const raw=forestPlan({withActions:true}),walk=raw.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
  const hands=structuredClone(walk.actions[0]);
  hands.id='forest-walk-hand-action';hands.name='Raise lantern';hands.channel='arms';hands.timing={type:'interval',start:.2,end:.8};
  hands.initialState='lantern low';hands.progression=[{at:.3,state:'hand lifts'}];hands.finalState='lantern raised';hands.keyStates=[];
  hands.objective='Raise the lantern while walking.';hands.details={handGesture:'right hand grips the lantern'};
  walk.actions.push(hands);
  const object=raw.scenes[0].production.shots[0].sequences.find(s=>s.kind==='object');
  const p=verify(raw),plan=planAssets(p,{fps:24,layered:true,attachments:new Map([[object.id,{parent:walk.id,track:'right-hand'}]])});
  assert.ok(plan.combinedRequirements.length>0);
  assert.ok(plan.combinedRequirements.every(x=>x.actions.length===2&&x.spans.length>0));
  const requirements=plan.combinedRequirements;
  assert.ok(requirements.every(x=>x.states.length===2));
  const asset=plan.assets.find(x=>x.combinedActionIds?.includes(hands.id));
  assert.ok(asset);
  assert.match(asset.prompt,/attached right-hand layer/);
  assert.match(asset.prompt,/Preserve active underlying movement/);
});

test('unsupported articulated action blocks shot readiness instead of falling through to static sequence playback',()=>{
  const p=forestPlan({withActions:true}),walk=p.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
  walk.actions[0].productionMethod='static';
  const checked=verify(p),plan=planAssets(checked,{layered:true});
  const frames=new Map(plan.assets.map((x,i)=>[x.fingerprint,{assetId:'picture-'+i,digest:x.fingerprint,geometry:{x:0,y:0,width:16,height:32,w:16,h:32}}]));
  assert.throws(()=>compileShots(checked,plan,frames),/Articulated movement cannot be represented by static translation/);
});

import {audioKey,mixTracks,bindMouth} from '../app/server/sequence/audio.mjs';
test('audio preparation keys never depend on shot position, duck only overlapping speech, and bind matching speakers',()=>{
  const seq={kind:'dialogue',subjectId:'sara',start:0,end:4,description:'Hello.',action:''};
  assert.equal(audioKey(seq,'English'),audioKey({...seq,start:4,end:8},'English'));
  assert.notEqual(audioKey(seq,'English'),audioKey({...seq,description:'Goodbye.'},'English'));
  const speech={kind:'dialogue',subjectId:'sara',start:1,duration:1,phones:[[0,.2,'m'],[.2,.7,'ao'],[.7,1,'ah']]};
  const tracks=mixTracks([speech,{kind:'ambience',start:0,duration:3}]).filter(t=>t.kind==='ambience');
  assert.deepEqual(tracks.map(t=>[t.start,t.offset,t.duration]),[[0,0,1],[1,1,1],[2,2,1]]);
  assert.ok(tracks[1].gain<tracks[0].gain);
  const layers=[{kind:'mouth',subjectId:'sara',frames:['closed','open','round']},{kind:'mouth',subjectId:'other',frames:['closed','open','round']}];
  const result=bindMouth({layers},[speech]);
  assert.deepEqual(result.layers[0].mouthCues.map(x=>x.frame),[0,2,1]);
  assert.equal(result.layers[1].mouthCues,undefined);
});

test('local motion adjustment changes playback, not image requirements',()=>{
  const p=verify(forestPlan({withActions:true}));
  for(const q of p.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>s.method!=='layered');
  const plan=planAssets(p);
  const frames=new Map(plan.assets.map((x,i)=>[x.fingerprint,{assetId:'p-'+i,digest:x.fingerprint,geometry:{x:0,y:0,width:10,height:40,w:10,h:40}}]));
  const seq=p.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
  const adjustment=new Map([[seq.id,{speed:1.4,intensity:.5}]]);
  const before=compileShots(p,plan,frames,{allowAudio:true})[0].layers.find(x=>x.kind==='character');
  const after=compileShots(p,plan,frames,{allowAudio:true,adjustments:adjustment})[0].layers.find(x=>x.kind==='character');
  assert.equal(after.speed,1.4);
  assert.equal(after.travel,before.travel/2);
  assert.deepEqual(after.frames,before.frames);
});

import {buildWorkflow,models,validateWorkflow} from '../app/server/imagegen/workflow.mjs';
test('reference-conditioned graph sends the selected sampler through the validated local adapter',()=>{
  const checkpoint='sd_xl_base_1.0.safetensors';
  const reference={filename:'wanderer-ref-00000000-0000-4000-8000-000000000000.png [temp]',adapter:'ip-adapter-plus_sdxl_vit-h.safetensors',clip:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',weight:.65};
  const req={checkpoint,positive:'Traveler side view',negative:'watermark',width:576,height:1024,seed:3,...models.sdxl.defaults};
  const graph=buildWorkflow({...req,reference});
  assert.equal(graph['11'].class_type,'IPAdapterAdvanced');
  assert.deepEqual(graph['5'].inputs.model,['11',0]);
  const styleOnly=buildWorkflow({...req,reference:{...reference,styleOnly:true}});
  assert.equal(styleOnly['11'].inputs.weight_type,'style transfer');
  assert.deepEqual(styleOnly['5'].inputs.model,['11',0]);
  assert.throws(()=>buildWorkflow({...req,reference:{...reference,adapter:'incompatible.safetensors'}}),/ViT-H adapter/);
  assert.throws(()=>validateWorkflow(graph,{checkpoints:[checkpoint]}),/standard seven-node text-to-image graph/);
});
