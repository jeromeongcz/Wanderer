import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {hasBackgroundCoverage,sequenceCameraCapability,sequenceMethodCapability} from '../app/shared/production-capabilities.ts';
import {proposeSafeBackgrounds,safeBackground} from '../app/shared/scene-plan-repair.ts';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {app} from './helpers/imagegen-fixtures.mjs';

const bg=(start,end,method='static')=>({kind:'background',method,start,end});
test('background coverage handles intentional cuts and rejects a gap or procedural backdrop',()=>{
  assert.ok(hasBackgroundCoverage(3,[bg(1,3),bg(0,1)]));
  assert.ok(!hasBackgroundCoverage(3,[bg(0,1),bg(1.01,3)]));
  assert.ok(!hasBackgroundCoverage(3,[bg(0,3,'procedural')]));
  assert.ok(!hasBackgroundCoverage(3,[bg(0,4)]));
});
test('repair preserves authored background spans and unsupported motion; it is stable and idempotent',()=>{
  const p=forestPlan(),shot=p.scenes[0].production.shots[0];
  shot.fields.Background='A stone stairwell';
  const env=p.environments.find(x=>x.name===p.scenes[0].environment);
  const sequences=shot.sequences.filter(q=>q.kind!=='background');
  sequences[0].method='rig';shot.sequences=sequences;
  const original=structuredClone(p);
  const a=proposeSafeBackgrounds(p),b=proposeSafeBackgrounds(p);
  assert.deepEqual(a,b);
  assert.deepEqual(p,original);
  const fixed=a.draft.scenes[0].production.shots[0];
  assert.equal(fixed.sequences[0].subjectId,env.identity.id);
  assert.equal(fixed.sequences[0].description,shot.fields.Background);
  assert.deepEqual(fixed.sequences.slice(1),sequences);
  assert.equal(proposeSafeBackgrounds(a.draft).changes.length,0);
  assert.equal(safeBackground({...shot,sequences:[{...bg(0,1),id:'clip',track:'background'}]},env.identity.id),null);
  assert.equal(safeBackground(shot,''),null);
  assert.equal(safeBackground({...shot,fields:{}},env.identity.id),null);
});
test('baseline preserves the 37 reported findings and rejects rig and layered methods',async()=>{
  const snapshot=JSON.parse(await readFile(new URL('./fixtures/production-capability-baseline.json',import.meta.url),'utf8'));
  const shots=snapshot.scenes.flatMap(s=>s.shots);
  assert.equal(shots.length,9);
  const count={background:shots.filter(q=>!hasBackgroundCoverage(q.seconds,q.sequences)).length,
    rig:shots.flatMap(q=>q.sequences).filter(s=>s.method==='rig'&&sequenceMethodCapability(s.method)==='unsupported').length,
    layered:shots.flatMap(q=>q.sequences).filter(s=>s.method==='layered'&&sequenceMethodCapability(s.method)==='unsupported').length,
    camera:shots.filter(q=>q.camera!=='Static').length,
    'image-workflow':shots.flatMap(q=>q.legacyAssetKinds).filter(k=>!['foreground','background','other'].includes(k)).length,
    speech:shots.filter(q=>q.shotSpeechWarning).length+snapshot.scenes.filter(s=>s.sceneSpeechWarning).length};
  assert.deepEqual(count,snapshot.counts);assert.equal(Object.values(count).reduce((a,b)=>a+b,0),37);
  assert.equal(sequenceCameraCapability('Tilt').state,'supported');
  assert.match(sequenceCameraCapability('Tracking').approximation,/not automatic/);
  assert.match(sequenceCameraCapability('Dolly').approximation,/not a 3D dolly/);
  assert.equal(sequenceCameraCapability('Cinematic').state,'unsupported');
});
test('repair preview is read-only, apply requires exact revision and proposal, backup preserves old draft',async t=>{
  const f=await app(t,{});
  const p=forestPlan(), shot=p.scenes[0].production.shots[0];
  shot.fields.Background='Stone trail and ferns';
  shot.sequences=shot.sequences.filter(s=>s.kind!=='background');
  const created=await f.post('/projects',{title:'Capability fixture',kind:'Folklore',format:'9:16',premise:p.logline});
  const base='/projects/'+created.body.id+'/creative/';
  const config={...configDefault,duration:p.scenes.reduce((n,x)=>n+x.seconds,0),details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.post(base+'config',{version:0,config});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const saved=await f.post(base+'draft',{version:configured.body.version,draft:p});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const version=saved.body.version;
  const preview=await f.post(base+'production-repair',{version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.changes.length,1);
  assert.equal((await f.state()).creative[created.body.id].version,version);
  assert.equal((await f.post(base+'production-repair',{version,proposal:'forged'})).status,409);
  const applied=await f.post(base+'production-repair',{version,proposal:preview.body.proposal});
  assert.equal(applied.status,200,JSON.stringify(applied.body));assert.equal(applied.body.version,version+1);
  assert.equal(applied.body.approved,null);
  assert.equal((await f.post(base+'production-repair',{version,proposal:preview.body.proposal})).status,409);
  const backupDir=join(f.dir,'plan-repair-backups');
  const files=await readdir(backupDir);
  assert.equal(files.length,1);
  const backup=new DatabaseSync(join(backupDir,files[0]),{readOnly:true});
  try{assert.equal(backup.prepare('SELECT version FROM creative_plans WHERE project_id=?').get(created.body.id).version,version);}
  finally{backup.close();}
});
import {validateMotionIntents} from '../app/server/creative/motion-intent.mjs';
test('explicit intent requires the same motion type, subject, distinct images and full time coverage',()=>{
  const req={id:'stairs',subjectId:'actor',visible:'Step down several stair treads',type:'stair-descent',start:0,end:3,evidence:'Shot direction',importance:'required',actionIds:['steps']};
  const action={id:'steps',subjectId:'actor',category:'character',motionType:'stair-descent',productionMethod:'frames',
    timing:{type:'interval',start:0,end:3},visualStates:[{at:0,description:'Plant lead foot'},{at:2,description:'Transfer weight and pass'}]};
  const seq={kind:'character',subjectId:'actor',start:0,end:3,speed:1,method:'frames',actionSchemaVersion:1,actions:[action]};
  const evaluate=(s=seq,r=req,opts={})=>validateMotionIntents([r],{sequences:[s],seconds:3,subjects:['actor'],...opts})[0];
  assert.equal(evaluate().coverage,'covered');
  assert.equal(evaluate({...seq,actions:[{...action,motionType:'blink'}]}).coverage,'unresolved');
  assert.equal(evaluate({...seq,method:'static'}).coverage,'unresolved');
  assert.equal(evaluate({...seq,actions:[{...action,timing:{type:'interval',start:0,end:2}}]}).coverage,'unresolved');
  assert.equal(evaluate({...seq,actions:[{...action,visualStates:[action.visualStates[0],action.visualStates[0]]}]}).coverage,'unresolved');
  assert.equal(evaluate(seq,{...req,actionIds:['temp']},{ai:true,actionRefs:new Map([['temp','steps']])}).actionIds[0],'steps');
  assert.throws(()=>evaluate(seq,{...req,end:4}),/Invalid motion intent/);
});

test('creative approval rejects mismatched intended motion but accepts matched poses with no image generation',async t=>{
  const f=await app(t,{}),p=forestPlan({withActions:true}),shot=p.scenes[0].production.shots[0];
  for(const q of p.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>s.method!=='layered');
  const walk=shot.sequences.find(s=>s.kind==='character'),a=walk.actions[0];
  a.motionType='blink';
  a.visualStates=[{id:'contact',at:0,description:'Left boot contacts ground',prompt:'Planted pose'},{id:'pass',at:.5,description:'Right foot passes while left bears weight',prompt:'Passing pose'}];
  shot.motionIntents=[{id:'movement',subjectId:'traveler',type:'walk',visible:'Walk with weight transfer',evidence:'Shot direction',start:0,end:shot.seconds,importance:'required',actionIds:[a.id]}];
  const project=await f.post('/projects',{title:'Motion approval fixture',kind:'Folklore',format:'16:9',premise:p.logline}),id=project.body.id;
  const base='/projects/'+id+'/creative/';
  const config=await f.post(base+'config',{version:0,config:{...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const save=async version=>{const r=await f.post(base+'draft',{version,draft:p});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
  const wrong=await save(config.body.version);
  assert.equal(wrong.draft.scenes[0].production.shots[0].motionIntents[0].coverage,'unresolved');
  const denied=await f.post(base+'approve',{version:wrong.version});
  assert.equal(denied.status,400,JSON.stringify(denied.body));assert.match(denied.body.error,/Walk with weight transfer/i);
  a.motionType='walk';
  const right=await save(wrong.version);
  assert.equal(right.draft.scenes[0].production.shots[0].motionIntents[0].coverage,'covered');
  const allowed=await f.post(base+'approve',{version:right.version});
  assert.equal(allowed.status,200,JSON.stringify(allowed.body));
});
