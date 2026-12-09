import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {start} from '../app/server/index.mjs';
import {buildPrompt,settingsInput,validatePlan,configDefault} from '../app/server/creative/schema.mjs';
import {migrateVisualConfig} from '../app/shared/image-generation-v2.ts';
import {inspectProduction} from '../app/shared/creative-review.ts';
import {newIdentity,newScene,newShot,emptyVisual,briefPreset,timedShots} from '../app/shared/creative-v2.ts';

function plan(){
  const mira=newIdentity(),forest=newIdentity(),lantern=newIdentity();
  const a=newScene(15),b=newScene(15);
  return {schemaVersion:2,title:'Moonlit lantern',logline:'Mira crosses a grove.',storyArc:'She leaves the lights and looks back.',script:{Setup:'A sudden gust',Resolution:'A quiet goodbye'},continuity:'Keep the lantern orange.',
    characters:[{name:'Mira',description:'Green coat',identity:{...mira,fields:{Clothing:'Travel coat'}}}],
    environments:[{name:'Forest',description:'A cedar grove',identity:forest}],props:[{...lantern,name:'Lantern',description:'Orange glass'}],
    artDirection:{...emptyVisual(),fields:{'Art style':'Painted','Color palette':'Amber'}},
    scenes:[a,b].map((production,i)=>({title:['Entrance','Departure'][i],seconds:15,beat:'Mira crosses the grove.',narration:'Quietly she walks into the trees.',dialogue:[],characters:['Mira'],environment:'Forest',shot:'Wide view',art:'Amber',motion:'Swaying foliage',transition:'Cut',audio:'Wind',sourceIds:[],
      production:{...production,shots:[{...newShot(4,'Wide'),characterIds:[mira.id],objectIds:[lantern.id],fields:{Framing:'Establishing shot'}},
        {...newShot(11,'Close'),characterIds:[mira.id],fields:{Framing:'Close-up'},style:i===1?{'Color palette':'Blue'}:{}}]}}))};
}
const routes={default:{provider:'Codex',model:'fixture',reasoning:'default'},overrides:{script:{provider:'Claude Code',model:'fixture',reasoning:'low'}}};
const model={id:'fixture',label:'Local test fixture',reasoning:['default','low']};
test('new shots in sequence mode start with one complete full-frame still while legacy plans stay unchanged',()=>{
  const current=newShot(4,'Lantern room',true),legacy=newShot(4,'Old room');
  assert.equal(current.sequences?.length,1);
  assert.equal(current.sequences?.[0]?.kind,'background');
  assert.equal(current.sequences?.[0]?.fullFrame,true);
  assert.equal(current.sequences?.[0]?.method,'static');
  assert.equal(current.sequences?.[0]?.end,4);
  assert.equal(legacy.sequences,undefined);
});
async function setup(t,generate,dir){
  const workspace=dir??await mkdtemp(join(tmpdir(),'creative-v2-'));
  const adapter={catalog:async()=>[model],generate};let server=await start({port:0,dir:workspace,creativeAdapters:{Codex:adapter,'Claude Code':adapter}});
  t.after(async()=>{await server.close();await rm(workspace,{recursive:true,force:true});});
  const call=async(path,body)=>{
    const r=await fetch(`http://127.0.0.1:${server.port}/api`+path,body===undefined?undefined:{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
    return {status:r.status,body:await r.json()};
  };
  // Most fixtures in this file exercise historical project compatibility. Seed
  // the old workflow marker directly; public creation with a submitted brief selects full-frame.
  const project=async(kind='Folklore')=>{
    const created=await call('/projects',{title:'Mira',kind,format:'16:9',premise:'Follow Mira through an ancient grove.',
      config:{...configDefault,details:{research:'automatic',fields:{'Production plan format':'Legacy'}}}});
    if(created.status!==201)return created;
    const db=new DatabaseSync(join(workspace,'wanderer.sqlite'));
    try{
      const row=db.prepare('SELECT config FROM creative_plans WHERE project_id=?').get(created.body.id);
      const config=JSON.parse(row.config);delete config.details.fields['Production plan format'];
      db.prepare('UPDATE creative_plans SET config=? WHERE project_id=?').run(JSON.stringify(config),created.body.id);
    }finally{db.close();}
    return created;
  };
  const doc=(id,op,body)=>call('/projects/'+id+'/creative/'+op,body);
  const state=()=>call('/state').then(x=>x.body);
  const wait=async(jobId,status)=>{
    if(!jobId)assert.fail('Expected a job ID');
    for(let i=0;i<100;i++){const j=(await state()).jobs.find(x=>x.id===jobId);if(j?.state===status)return j;if(j&&['failed','cancelled','completed'].includes(j.state))assert.fail(JSON.stringify(j));await new Promise(r=>setTimeout(r,10));}
    assert.fail('Job did not reach '+status);
  };
  return {call,project,doc,state,wait,workspace,restart:async()=>{await server.close();server=await start({port:0,dir:workspace,creativeAdapters:{Codex:adapter,'Claude Code':adapter}});}};
}

test('new projects with a submitted brief always enter the full-frame sequence workflow',async t=>{
  const f=await setup(t);
  const config={...configDefault,details:{research:'automatic',fields:{'Production plan format':'Legacy'}}};
  const created=await f.call('/projects',{title:'Full-frame project',kind:'Folklore',format:'9:16',config});
  assert.equal(created.status,201,JSON.stringify(created.body));
  const saved=(await f.state()).creative[created.body.id];
  assert.equal(saved.config.details.fields['Production plan format'],'Sequences');
});
test('a stored rejected creative response can be recovered without another provider request',async t=>{
  let calls=0;
  const f=await setup(t,async()=>{calls++;throw Error('Recovery must not call a provider.');});
  const created=await f.project();
  assert.equal(created.status,201);
  const id=created.body.id,job=randomUUID(),route={provider:'Codex',model:'fixture',reasoning:'default'};
  const invalidJob=randomUUID();
  const db=new DatabaseSync(join(f.workspace,'wanderer.sqlite'));
  try{
    const project=db.prepare('SELECT * FROM projects WHERE id=?').get(id);
    const stored=db.prepare('SELECT config,version FROM creative_plans WHERE project_id=?').get(id);
    const config=JSON.parse(stored.config),visual=migrateVisualConfig(config);
    const prompt=buildPrompt(project,{...config,renderingStyle:visual.renderingStyle},null,null,null,null,null);
    const fingerprint=createHash('sha256').update(JSON.stringify(['creative-production-v2',id,route,prompt])).digest('hex');
    const timestamp=Date.now();
    db.prepare('INSERT INTO creative_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(job,id,'plan',null,'failed','Draft not saved',JSON.stringify(route),null,timestamp,timestamp,'Invalid visual state time.');
    db.prepare('INSERT INTO creative_job_inputs VALUES (?,?,?)').run(job,JSON.stringify({version:stored.version,includeExisting:false}),fingerprint);
    db.prepare('INSERT INTO creative_rejected VALUES (?,?,?)').run(job,JSON.stringify(plan()),timestamp);
    const invalid=plan();invalid.environments[0].identity.id=invalid.characters[0].identity.id;
    db.prepare('INSERT INTO creative_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(invalidJob,id,'plan',null,'failed','Draft not saved',JSON.stringify(route),null,timestamp,timestamp,'Duplicate identity IDs.');
    db.prepare('INSERT INTO creative_job_inputs VALUES (?,?,?)').run(invalidJob,JSON.stringify({version:stored.version,includeExisting:false}),fingerprint);
    db.prepare('INSERT INTO creative_rejected VALUES (?,?,?)').run(invalidJob,JSON.stringify(invalid),timestamp);
  }finally{db.close();}
  const before=await f.state();
  assert.equal(before.jobs.find(x=>x.id===job).creativeRecover,true);
  assert.equal(before.jobs.find(x=>x.id===invalidJob).creativeRecover,false);
  assert.match(before.jobs.find(x=>x.id===invalidJob).creativeRecoveryIssue,/Duplicate identity IDs/);
  const review=await f.call('/jobs/'+job+'/creative-recover-preview',{});
  assert.equal(review.status,200,JSON.stringify(review.body));
  assert.ok(review.body.token);
  assert.equal((await f.call('/jobs/'+job+'/creative-recover',{})).status,409);
  assert.equal(review.body.shots,4);
  const bad=await f.call('/jobs/'+invalidJob+'/creative-recover-preview',{});
  assert.equal(bad.status,200);
  assert.match(bad.body.issues.join(' '),/Duplicate identity IDs/);
  assert.equal(bad.body.token,undefined);
  const edited={...review.body.candidate,logline:'An edited logline.'};
  const unreviewed=await f.call('/jobs/'+job+'/creative-recover',{candidate:JSON.stringify(edited),token:review.body.token});
  assert.equal(unreviewed.status,409);
  assert.deepEqual((await f.state()).creative[id],before.creative[id]);
  const checked=await f.call('/jobs/'+job+'/creative-recover-preview',{candidate:JSON.stringify(edited)});
  assert.equal(checked.status,200,JSON.stringify(checked.body));
  assert.notEqual(checked.body.token,review.body.token);
  assert.equal(checked.body.candidate,undefined);
  const recovered=await f.call('/jobs/'+job+'/creative-recover',{candidate:JSON.stringify(edited),token:checked.body.token});
  assert.equal(recovered.body.draft?.logline,edited.logline);
  assert.equal(recovered.status,200,JSON.stringify(recovered.body));
  assert.equal(recovered.body.version,1);
  assert.equal(recovered.body.draft.scenes.length,2);
  assert.equal(calls,0);
  const state=await f.state(),saved=state.jobs.find(x=>x.id===job);
  assert.equal(saved.state,'completed');
  assert.equal(saved.stage,'Saved response recovered');
  assert.equal(saved.creativeRecover,false);
});

test('V2 plan validates stable identities, summed shot lengths, timed motion and schemas',()=>{
  const p=plan(),opts={production:true,requireV2:true};
  const clean=validatePlan(p,configDefault,'Folklore',true,opts);
  assert.strictEqual(clean.schemaVersion,2);
  assert.strictEqual(clean.characters[0].identity.id,p.characters[0].identity.id);
  assert.deepEqual(timedShots(clean.scenes[0].production.shots).map(x=>[x.start,x.end]),[[0,4],[4,15]]);
  const wrong=structuredClone(p);wrong.scenes[0].production.shots[0].seconds=1;
  assert.throws(()=>validatePlan(wrong,configDefault,'Folklore',true,opts),/Shot lengths/);
  const unknown=structuredClone(p);unknown.scenes[0].production.shots[0].characterIds=['invented'];
  assert.throws(()=>validatePlan(unknown,configDefault,'Folklore',true,opts),/Unknown shot character/);
  const dup=structuredClone(p);dup.scenes[1].production.id=dup.scenes[0].production.id;
  assert.throws(()=>validatePlan(dup,configDefault,'Folklore',true,opts),/Duplicate scene/);
  const config=settingsInput({...configDefault,details:briefPreset('series')});
  assert.equal(config.details.fields['Ending type'],'Cliffhanger');
});

test('planning estimates, style overrides and selective invalidation are deterministic',()=>{
  const previous=plan(), next=structuredClone(previous);
  const library=[{id:'ref',mime:'image/png',title:'Existing forest',role:'Background',approved:100,bytes:1536}];
  previous.environments[0].identity.referenceIds=['ref'];next.environments[0].identity.referenceIds=['ref'];
  next.artDirection.fields['Color palette']='Purple';
  next.scenes[0].production.shots[0].assets=[{kind:'depth map',name:'Forest depth'}];
  const result=inspectProduction({draft:next,previous,config:{...configDefault,details:{research:'disabled',fields:{'Asset generation budget':'0'}}},kind:'Folklore',concept:'Premise',library});
  const shotIds=result.assets.filter(a=>a.category==='background'&&a.status==='Outdated').flatMap(a=>a.uses.map(x=>x.shotId));
  assert.ok(!shotIds.includes(next.scenes[1].production.shots[1].id),'explicit palette override shields this shot');
  assert.ok(shotIds.includes(next.scenes[0].production.shots[0].id));
  assert.equal(result.time,result.newImages*180);
  assert.ok(result.issues.some(x=>x.severity==='Warning'&&x.text.includes('budget')));
  assert.ok(result.issues.some(x=>x.severity==='Unverified'&&x.text.includes('Forest depth')));
  assert.ok(result.assets.some(x=>x.status==='Existing'&&x.compatible.includes('ref')));
});

test('manual edit/history, stable mapping, and server approval checks are zero-provider operations',async t=>{
  let calls=0;const x=await setup(t,async()=>{calls++;throw Error('no provider needed');});
  const id=(await x.project()).body.id;
  const saved=await x.doc(id,'config',{version:0,config:{...configDefault,details:briefPreset('story')}});
  assert.equal(saved.body.config.details.fields['Ending type'],'Meaningful resolution');
  const original=plan();original.scenes[0].production.shots[0].seconds=3;
  let d=await x.doc(id,'draft',{version:1,draft:original});
  assert.equal(d.status,200,JSON.stringify(d.body));
  assert.equal((await x.doc(id,'approve',{version:2,continue:true})).status,400);
  assert.equal((await x.call('/projects/'+id,{step:1})).status,409);
  original.scenes[0].production.shots[0].seconds=4;
  d=await x.doc(id,'draft',{version:2,draft:original});assert.equal(d.status,200);
  const first=await x.doc(id,'approve',{version:3,continue:true});assert.equal(first.status,200,JSON.stringify(first.body));
  assert.equal(first.body.approvedVersion,4);
  const prior=(await x.state()).scenes.filter(s=>s.project_id===id);
  assert.equal((await x.state()).projects.find(p=>p.id===id).step,1);
  assert.equal((await x.call('/projects/'+id,{kind:'Facts & discoveries'})).status,409);
  const unlocked=await x.doc(id,'unlock',{version:4});assert.equal(unlocked.status,200);
  const reversed=structuredClone(unlocked.body.draft);reversed.scenes.reverse();
  d=await x.doc(id,'draft',{version:5,draft:reversed});assert.equal(d.status,200);
  assert.equal((await x.doc(id,'approve',{version:6})).status,200);
  assert.deepEqual((await x.state()).scenes.filter(s=>s.project_id===id).map(s=>s.id),prior.map(s=>s.id).reverse());
  const next=await x.doc(id,'unlock',{version:7});assert.equal(next.status,200);
  const restore=await x.doc(id,'restore',{version:8,restoreVersion:3});assert.equal(restore.status,200,JSON.stringify(restore.body));
  assert.equal(restore.body.draft.scenes[0].title,'Entrance');assert.equal(restore.body.approved,null);
  assert.equal(calls,0);
});

test('one unified plan, targeted narration/shot, and explicit stale-safe retry use the existing Jobs queue',async t=>{
  const calls=[];let fail=false;const full=plan();
  const x=await setup(t,async(route,prompt,schema)=>{
    calls.push({route,prompt,schema});
    if(fail){fail=false;throw Error('provider disconnected');}
    return {result:schema.properties.text?{text:'Softly'}:schema.properties.characterIds?{...full.scenes[0].production.shots[0],title:'Reframed'}:full};
  });
  const id=(await x.project()).body.id;
  assert.equal((await x.call('/ai/routes',routes)).status,200);
  let job=(await x.doc(id,'generate',{version:0})).body.id;
  await x.wait(job,'completed');
  let d=(await x.state()).creative[id];
  assert.equal(calls.length,1);assert.equal(calls[0].schema.properties.schemaVersion.enum[0],2);
  const scene=d.draft.scenes[0], target={type:'text',sceneId:scene.production.id,start:0,end:7,instruction:'Make the opening gentle.'};
  fail=true;
  job=(await x.doc(id,'generate',{version:d.version,target})).body.id;
  await x.wait(job,'failed');
  assert.deepEqual((await x.state()).creative[id].draft,d.draft);
  assert.equal((await x.call('/jobs/'+job+'/creative-retry',{})).status,400);
  await x.restart();
  const retry=await x.call('/jobs/'+job+'/creative-retry',{confirm:true});assert.equal(retry.status,202,JSON.stringify(retry.body));
  await x.wait(retry.body.id,'completed');
  const edited=(await x.state()).creative[id];
  assert.equal(edited.draft.scenes[0].narration,'Softly she walks into the trees.');
  assert.deepEqual(edited.draft.scenes[1],d.draft.scenes[1]);
  assert.equal(calls[2].route.provider,'Claude Code');
  assert.ok(!calls[2].prompt.includes('Departure'));
  assert.equal((await x.call('/jobs/'+job+'/creative-retry',{confirm:true})).status,409);
  const shot=scene.production.shots[0];
  job=(await x.doc(id,'generate',{version:edited.version,target:{type:'shot',sceneId:scene.production.id,shotId:shot.id,instruction:'Improve composition'}})).body.id;
  await x.wait(job,'completed');
  d=(await x.state()).creative[id];
  assert.equal(d.draft.scenes[0].production.shots[0].title,'Reframed');
  assert.equal(d.draft.scenes[0].production.shots[0].id,shot.id);
  assert.equal(d.draft.scenes[0].production.shots[0].seconds,shot.seconds);
  assert.deepEqual(d.draft.scenes[0].production.shots[1],scene.production.shots[1]);
});

test('legacy approved production links migrate idempotently without losing imported scene media',async t=>{
  const x=await setup(t,async()=>{throw Error('no provider expected');});
  const id=(await x.project()).body.id;
  const raw=plan();delete raw.schemaVersion;delete raw.props;delete raw.artDirection;delete raw.script;delete raw.continuity;
  raw.scenes.forEach(s=>delete s.production);
  raw.characters.forEach(s=>delete s.identity);raw.environments.forEach(s=>delete s.identity);
  const d=await x.doc(id,'draft',{version:0,draft:raw});assert.equal(d.status,200);
  assert.equal((await x.doc(id,'approve',{version:1})).status,200);
  const actual=(await x.state()).scenes.filter(s=>s.project_id===id);
  const db=new DatabaseSync(join(x.workspace,'wanderer.sqlite'));
  try{
    db.prepare('UPDATE creative_plans SET draft=? WHERE project_id=?').run(JSON.stringify(raw),id);
    db.prepare('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)').run('legacy-art',actual[0].id,'legacy.png','image/png',123,1);
    db.prepare('UPDATE scenes SET asset_id=? WHERE id=?').run('legacy-art',actual[0].id);
    db.prepare('DELETE FROM creative_scene_keys WHERE project_id=?').run(id);
    db.prepare('DELETE FROM creative_history WHERE project_id=?').run(id);
  }finally{db.close();}
  await x.restart();
  const upgraded=(await x.state()).creative[id];
  assert.equal(upgraded.approvedVersion,2);
  assert.equal(upgraded.draft.scenes[0].production.id,actual[0].id);
  assert.equal(upgraded.draft.scenes[0].production.shots.length,1);
  assert.equal((await x.state()).scenes.find(s=>s.id===actual[0].id).asset_id,'legacy-art');
  await x.restart();
  assert.deepEqual((await x.state()).creative[id].draft,upgraded.draft);
});

test('locked identity and art direction cannot be overwritten in a single save',async t=>{
  const x=await setup(t,async()=>{throw Error('no provider expected');});const id=(await x.project()).body.id;
  let d=await x.doc(id,'draft',{version:0,draft:plan()});assert.equal(d.status,200);
  d.body.draft.characters[0].identity.approved=true;d.body.draft.characters[0].identity.locked=true;
  d.body.draft.artDirection.approved=true;d.body.draft.artDirection.locked=true;
  d=await x.doc(id,'draft',{version:1,draft:d.body.draft});assert.equal(d.status,200);
  const modified=structuredClone(d.body.draft);
  modified.characters[0].description='Changed design';modified.characters[0].identity.locked=false;
  assert.equal((await x.doc(id,'draft',{version:2,draft:modified})).status,400);
  d.body.draft.artDirection.fields['Color palette']='Red';
  assert.equal((await x.doc(id,'draft',{version:2,draft:d.body.draft})).status,400);
});

test('opt-in sequence planning uses one structured request and rejects an incomplete response without overwriting the saved plan',async t=>{
  const {forestPlan}=await import('../benchmarks/sequence-v3/plan.mjs');
  let calls=0;
  const x=await setup(t,async (_route,prompt,schema)=>{
    assert.match(prompt,/Add sequence plans and motionIntents to every shot/);
    assert.ok(schema.properties.scenes.items.properties.production.properties.shots.items.properties.sequences);
    const result=forestPlan();
    // Provider responses use temporary relationship keys. Persistent action IDs are assigned when the server saves the validated draft.
    for(const q of result.scenes[0].production.shots)for(const seq of q.sequences??[])for(const action of seq.actions??[]){action.key=action.id;delete action.id;}
    for(const q of result.scenes[0].production.shots)for(const seq of q.sequences)if(seq.method==='layered')seq.method='static';
    if(++calls===2)delete result.scenes[0].production.shots[1].sequences;
    return {result};
  });
  const id=(await x.project()).body.id;
  assert.equal((await x.call('/ai/routes',routes)).status,200);
  const cfg={...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  assert.equal((await x.doc(id,'config',{version:0,config:cfg})).status,200);
  const first=await x.doc(id,'generate',{version:1});
  await x.wait(first.body.id,'completed');
  const saved=(await x.state()).creative[id];
  assert.equal(saved.draft.scenes[0].production.shots[1].sequences.length,9);
  assert.equal(calls,1);
  const second=await x.doc(id,'generate',{version:saved.version,force:true});
  await x.wait(second.body.id,'failed');
  assert.deepEqual((await x.state()).creative[id].draft,saved.draft);
  const approved=await x.doc(id,'approve',{version:saved.version});
  assert.equal(approved.status,200,JSON.stringify(approved.body));
  await x.restart();
  assert.deepEqual((await x.state()).creative[id].draft,saved.draft);
});

test('review flags independently authored timed speech without modifying legacy cues',()=>{
  const draft=plan(),scene=draft.scenes[0],shot=scene.production.shots[0],speakerId=draft.characters[0].identity.id;
  shot.fields.Narration='Updated narration';
  shot.dialogue=[{speakerId,line:'Updated dialogue'}];
  shot.sequences=[
    {kind:'dialogue',method:'audio',start:1,description:'Recorded dialogue',subjectId:speakerId},
    {kind:'narration',method:'audio',start:0,description:'Recorded narration'},
  ];
  const before=structuredClone(shot.sequences);
  const inspect=()=>inspectProduction({draft,config:configDefault,kind:'Folklore',concept:'Premise',library:[]}).issues;
  assert.equal(inspect().filter(x=>x.severity==='Warning'&&/timed (narration|dialogue).*differs?/.test(x.text)).length,3);
  assert.deepEqual(shot.sequences,before);
  scene.narration='Recorded narration';
  shot.fields.Narration='Recorded   narration';
  shot.dialogue[0].line='Recorded dialogue';
  assert.equal(inspect().filter(x=>/timed (narration|dialogue).*differs?/.test(x.text)).length,0);
});

test('scoped repairs can be requested again; duplicate starts and superseded proposals are rejected',async t=>{
  const {forestPlan}=await import('../benchmarks/sequence-v3/plan.mjs');
  const draft=forestPlan({withActions:true}), shot=draft.scenes[0].production.shots[0];
  const walk=shot.sequences.find(s=>s.kind==='character'), a=walk.actions[0];
  walk.method='rig';a.productionMethod='rig';
  const close=draft.scenes[0].production.shots[1], closeWalk=close.sequences.find(s=>s.kind==='character');
  Object.assign(closeWalk,{method:'rig',actionSchemaVersion:1,actionCycle:structuredClone(walk.actionCycle),actions:[{...structuredClone(a),id:'forest-close-walk'}]});
  let spend=0;
  const f=await setup(t,async(route,prompt)=>{
    spend++;assert.equal(route.provider,'Codex');
    assert.match(prompt,/scope|targeted/);
    assert.equal(prompt.includes('Concerned close-up'),spend===3);
    if(spend===2)throw new Error('Fixture provider failure');
    const targets=spend===3?[walk,closeWalk]:[walk];
    return {result:{replacements:targets.map(seq=>({sequenceId:seq.id,method:'frames',effect:'',actions:seq.actions.map(action=>({
      actionId:action.id,motionType:action.motionType??'walk',
      visualStates:[{at:0,description:'Plant left heel',prompt:'Left heel contacts ground'},{at:.5,description:'Pass right foot during weight transfer',prompt:'Right boot passes'}],
    }))}))},
      actualModel:'fixture',usage:{inputTokens:100,outputTokens:80}};
  });
  const id=(await f.project()).body.id;
  assert.equal((await f.call('/ai/routes',routes)).status,200);
  const config={...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.doc(id,'config',{version:0,config});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const version=saved.body.version, op='scoped-production-repair';
  const preview=await f.doc(id,op,{version,operation:'review'});
  assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.candidates.length,2);assert.equal(spend,0);
  const request={version,operation:'start',shotIds:[shot.id],route:preview.body.route};
  assert.equal((await f.doc(id,op,request)).status,400);
  assert.equal((await f.doc(id,op,{...request,confirm:true,route:{...request.route,model:'changed'}})).status,409);
  const started=await f.doc(id,op,{...request,confirm:true});
  assert.equal(started.status,202,JSON.stringify(started.body));
  const job=await f.wait(started.body.id,'completed');assert.equal(job.stage,'Repair proposal ready');assert.equal(spend,1);
  await f.restart();
  const review=await f.doc(id,op,{version,operation:'review'});
  assert.equal(review.body.attempt.proposal.length,1);
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
  assert.equal((await f.doc(id,op,{...request,confirm:true})).status,409);
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:started.body.id})).status,409);
  const premature=await f.doc(id,op,{...request,confirm:true,previousJobId:started.body.id});
  assert.equal(premature.status,409);
  assert.equal(spend,1);
  assert.equal((await f.doc(id,op,{version,operation:'dismiss',jobId:started.body.id})).status,409);
  const dismissed=await f.doc(id,op,{version,operation:'dismiss',jobId:started.body.id,confirm:true});
  assert.equal(dismissed.status,200,JSON.stringify(dismissed.body));
  const afterDismiss=await f.doc(id,op,{version,operation:'review'});
  assert.equal(afterDismiss.body.attempt.proposal.length,0);
  assert.equal(afterDismiss.body.attempt.results[0].dismissed,true);
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:started.body.id,confirm:true})).status,409);
  const second=await f.doc(id,op,{...request,confirm:true,previousJobId:started.body.id});
  assert.equal(second.status,202,JSON.stringify(second.body));
  await f.wait(second.body.id,'failed');
  const failed=await f.doc(id,op,{version,operation:'review'});
  assert.equal(failed.body.attempt.proposal,null);
  assert.equal(failed.body.attempt.jobId,second.body.id);
  assert.equal(spend,2);
  const third=await f.doc(id,op,{...request,confirm:true,previousJobId:second.body.id,shotIds:[shot.id,close.id]});
  assert.equal(third.status,202,JSON.stringify(third.body));
  await f.wait(third.body.id,'completed');
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:started.body.id,confirm:true})).status,409);
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:third.body.id,confirm:true,sequenceId:'unknown'})).status,409);
  const firstApproval=await f.doc(id,op,{version,operation:'apply',jobId:third.body.id,confirm:true,sequenceId:walk.id});
  assert.equal(firstApproval.status,200,JSON.stringify(firstApproval.body));
  assert.equal(firstApproval.body.approved,null);
  assert.equal(firstApproval.body.draft.scenes[0].production.shots[0].sequences.find(s=>s.id===walk.id).method,'frames');
  assert.deepEqual(firstApproval.body.draft.scenes[0].production.shots[1],saved.body.draft.scenes[0].production.shots[1]);
  await f.restart();
  const pending=await f.doc(id,op,{version:firstApproval.body.version,operation:'review'});
  assert.deepEqual(pending.body.attempt.proposal.map(c=>c.sequenceId),[closeWalk.id]);
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:third.body.id,confirm:true})).status,409);
  const applied=await f.doc(id,op,{version:firstApproval.body.version,operation:'apply',jobId:third.body.id,confirm:true});
  assert.equal(applied.status,200,JSON.stringify(applied.body));assert.equal(applied.body.approved,null);
  assert.equal(applied.body.draft.scenes[0].production.shots[0].sequences.find(s=>s.id===walk.id).method,'frames');
  const repairedClose=applied.body.draft.scenes[0].production.shots[1];
  assert.equal(repairedClose.sequences.find(s=>s.id===closeWalk.id).method,'frames');
  assert.deepEqual(repairedClose.fields,saved.body.draft.scenes[0].production.shots[1].fields);
  const rescanned=await f.doc(id,op,{version:applied.body.version,operation:'review'});
  assert.equal(rescanned.status,200);
  assert.deepEqual(rescanned.body.candidates,[]);
  assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:started.body.id,confirm:true})).status,409);
  assert.equal(spend,3);
});

test('a partial repair keeps valid changes but leaves incomplete, duplicated and out-of-scope actions untouched',async()=>{
  const {forestPlan}=await import('../benchmarks/sequence-v3/plan.mjs');
  const {scopedRepair}=await import('../app/server/creative/scoped-repair.mjs');
  const draft=forestPlan({withActions:true}),[wide,close]=draft.scenes[0].production.shots;
  const first=wide.sequences.find(s=>s.kind==='character'),second=close.sequences.find(s=>s.kind==='character');
  first.method='rig';first.actions[0].productionMethod='rig';
  Object.assign(second,{method:'rig',actionSchemaVersion:1,actionCycle:structuredClone(first.actionCycle),actions:[{...structuredClone(first.actions[0]),id:'close-gait'}]});
  const initial=structuredClone(draft);
  const replacement={sequenceId:first.id,method:'frames',effect:'',actions:[{actionId:first.actions[0].id,motionType:'walk',
    visualStates:[{at:0,description:'Heel lands',prompt:'Front foot makes contact'},{at:.5,description:'Opposite boot passes',prompt:'Weight transfers'}]}]};
  const invalid={...replacement,sequenceId:second.id,actions:[]};
  const repair=scopedRepair(draft,[wide.id,close.id]);
  const partial=repair.apply({replacements:[replacement,invalid,{...replacement,sequenceId:'unknown'}]});
  assert.deepEqual(partial.changes.map(c=>c.sequenceId),[first.id]);
  assert.deepEqual(partial.skipped.map(c=>c.sequenceId),[second.id]);
  assert.match(partial.skipped[0].reason,/omitted authored actions/);
  assert.deepEqual(partial.draft.scenes[0].production.shots[1],initial.scenes[0].production.shots[1]);
  assert.deepEqual(draft,initial);
  const rejected=repair.apply({replacements:[replacement,replacement,invalid]});
  assert.deepEqual(rejected.changes,[]);
  assert.deepEqual(rejected.draft,initial);
  assert.equal(rejected.results.length,3);
  assert.ok(rejected.results.every(r=>!r.usable));
  assert.equal(rejected.results[0].actions[0].states[0].description,'Heel lands');
  assert.equal(partial.results.at(-1).reason,'This result is outside the selected repair scope.');
});

test('unusable scoped results are saved, reviewable after restart and impossible to approve',async t=>{
  const {forestPlan}=await import('../benchmarks/sequence-v3/plan.mjs');
  const draft=forestPlan({withActions:true}), shot=draft.scenes[0].production.shots[0];
  const walk=shot.sequences.find(s=>s.kind==='character');
  walk.method='rig';walk.actions[0].productionMethod='rig';
  let spend=0;
  const states=[{at:0,description:'Left foot plants',prompt:'Left boot touches ground'},
    {at:.5,description:'Right foot passes',prompt:'Right boot passes the left'},
    {at:1,description:'Right foot lands',prompt:'Right boot touches ground'}];
  const f=await setup(t,async()=>{
    spend++;
    return {result:{replacements:[{sequenceId:walk.id,method:'procedural',effect:'rain',actions:walk.actions.map(a=>({
      actionId:a.id,motionType:a.motionType??'walk',visualStates:states,
    }))}]}};
  });
  const id=(await f.project()).body.id, op='scoped-production-repair';
  assert.equal((await f.call('/ai/routes',routes)).status,200);
  const configured=await f.doc(id,'config',{version:0,config:{...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const version=saved.body.version;
  const preview=await f.doc(id,op,{version,operation:'review'});
  const start=await f.doc(id,op,{version,operation:'start',route:preview.body.route,confirm:true,shotIds:[shot.id]});
  assert.equal(start.status,202);
  assert.equal((await f.wait(start.body.id,'completed')).stage,'Repair results saved');
  await f.restart();
  const review=await f.doc(id,op,{version,operation:'review'});
  assert.deepEqual(review.body.attempt.proposal,[]);
  assert.equal(review.body.attempt.results[0].usable,false);
  assert.match(review.body.attempt.results[0].reason,/original category/);
  assert.deepEqual(review.body.attempt.results[0].actions[0].states,states);
  for(const sequenceId of [undefined,walk.id]){
    assert.equal((await f.doc(id,op,{version,operation:'apply',jobId:start.body.id,confirm:true,sequenceId})).status,409);
  }
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
  assert.equal(spend,1);
});

test('bulk local repair preserves unselected blockers, revisions and artwork requirements without provider requests',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const {planAssets}=await import('../app/server/sequence/assets.mjs');
  let calls=0;
  const f=await setup(t,async()=>{calls++;throw Error('Local repair must not dispatch AI.');});
  const id=(await f.project()).body.id;
  const config={...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.doc(id,'config',{version:0,config});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const input=plan();input.logline='';
  const shots=input.scenes.flatMap(s=>s.production.shots);
  for(const [i,shot] of shots.entries()){
    const sequence={...newSequence(shot.seconds),fullFrame:true,description:'Complete shot composition',method:i<2?'frames':'static'};
    if(i<2){sequence.poses=['0s - Mira waits',(shot.seconds/2)+'s - Mira looks back',shot.seconds+'s - Mira faces forward'];sequence.frameHint=3;}
    shot.sequences=[sequence];
  }
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft:input});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const version=saved.body.version,op='timing-repair';
  const preview=await f.doc(id,op,{version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.total,3);assert.equal(preview.body.repairable,2);
  assert.equal(preview.body.unresolved[0].repairability,'creative');
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
  const body={version,proposal:preview.body.proposal,selected:[preview.body.changes[0].id]};
  assert.equal((await f.doc(id,op,body)).status,400);
  assert.equal((await f.doc(id,op,{...body,confirm:true,selected:[preview.body.changes[0].id,'unknown']})).status,400);
  assert.equal((await f.doc(id,op,{...body,confirm:true,proposal:'stale'})).status,409);
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
  const one=await f.doc(id,op,{...body,confirm:true});
  assert.equal(one.status,200,JSON.stringify(one.body));
  assert.deepEqual(one.body.timingRepair,{before:3,resolved:1,remaining:2,changed:1,aiRequests:0,aiTokens:0});
  assert.equal(one.body.approved,null);
  const expected=structuredClone(saved.body.draft);
  expected.scenes[0].production.shots[0].sequences[0].poses[2]=preview.body.changes[0].after;
  assert.deepEqual(one.body.draft,expected);
  assert.ok(one.body.history.some(v=>v.version===version));
  assert.equal((await f.doc(id,op,{...body,confirm:true})).status,409);
  const second=await f.doc(id,op,{version:one.body.version});
  assert.equal(second.body.repairable,1);
  const applied=await f.doc(id,op,{version:one.body.version,proposal:second.body.proposal,confirm:true,selected:second.body.changes.map(x=>x.id)});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  assert.equal(applied.body.timingRepair.remaining,1);
  assert.equal(applied.body.approved,null);
  const again=await f.doc(id,op,{version:applied.body.version});
  assert.equal(again.body.repairable,0);assert.equal(again.body.total,1);
  // Compare valid recipes with identical visual descriptions and different timestamps.
  const prior=structuredClone(applied.body.draft);
  for(const shot of prior.scenes[0].production.shots)shot.sequences[0].poses[2]=(shot.seconds-.25)+'s - Mira faces forward';
  const old=planAssets(prior,{config:saved.body.config});
  const approvedAssets=[...old.assets.values()].map((asset,i)=>({fingerprint:asset.fingerprint,assetId:'approved-'+i,approved:1}));
  const next=planAssets(applied.body.draft,{config:saved.body.config,approvedAssets});
  assert.deepEqual([...next.assets.keys()],[...old.assets.keys()]);
  assert.ok([...next.assets.values()].every(asset=>asset.assetId));
  assert.notDeepEqual([...next.assets.values()].map(a=>a.duration),[...old.assets.values()].map(a=>a.duration));
  assert.equal(calls,0);
});

test('local repair recovers a missing derived full-frame hint and a static held action speed in a historical draft',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const {proposeLocalRepairs}=await import('../app/shared/local-plan-repair.ts');
  let calls=0;
  const f=await setup(t,async()=>{calls++;throw Error('No provider should run.');});
  const id=(await f.project()).body.id;
  const config={...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.doc(id,'config',{version:0,config});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const input=plan();
  const shots=input.scenes.flatMap(s=>s.production.shots);
  for(const shot of shots)shot.sequences=[{...newSequence(shot.seconds),fullFrame:true,description:'Complete shot'}];
  const seq=shots[1].sequences[0];
  seq.actionSchemaVersion=1;
  seq.actions=[{id:'hold-1',name:'Hold',category:'character',subjectId:input.characters[0].identity.id,channel:'body',timing:{type:'interval',start:0,end:2},objective:'Stay still',description:'Hold the position',initialState:'Still',progression:[],finalState:'Still',direction:'',speed:1,intensity:50,transition:{duration:0,easing:'linear'},hold:true,productionMethod:'static',keyStates:[],guidance:{},dependencies:{previous:[],next:[],concurrent:[],requires:[],conflicts:[]},details:{}}];
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft:input});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const historical=structuredClone(saved.body.draft);
  delete historical.scenes[0].production.shots[0].sequences[0].frameHint;
  historical.scenes[0].production.shots[1].sequences[0].actions[0].speed=0;
  const db=new DatabaseSync(join(f.workspace,'wanderer.sqlite'));
  try{db.prepare('UPDATE creative_plans SET draft=? WHERE project_id=?').run(JSON.stringify(historical),id);}finally{db.close();}
  const proposed=proposeLocalRepairs(historical);
  assert.equal(proposed.changes.length,2);
  assert.deepEqual(proposed.draft,saved.body.draft);
  const op='timing-repair',version=saved.body.version;
  const preview=await f.doc(id,op,{version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.repairable,2);
  assert.deepEqual((await f.state()).creative[id].draft,historical);
  const first=await f.doc(id,op,{version,proposal:preview.body.proposal,confirm:true,selected:[preview.body.changes[0].id]});
  assert.equal(first.status,200,JSON.stringify(first.body));
  assert.equal(first.body.timingRepair.remaining,1);
  const next=await f.doc(id,op,{version:first.body.version});
  assert.equal(next.body.repairable,1);
  const applied=await f.doc(id,op,{version:first.body.version,proposal:next.body.proposal,confirm:true,selected:next.body.changes.map(c=>c.id)});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  assert.deepEqual(applied.body.draft,saved.body.draft);
  assert.equal(applied.body.approved,null);
  assert.equal(applied.body.timingRepair.remaining,0);
  assert.equal(calls,0);
});

test('local identity repair groups exact registered aliases without changing identities, references or shot content',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const {proposeLocalRepairs}=await import('../app/shared/local-plan-repair.ts');
  let calls=0;
  const f=await setup(t,async()=>{calls++;throw Error('Local identity repair must not dispatch AI.');});
  const id=(await f.project()).body.id;
  const cfg={...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.doc(id,'config',{version:0,config:cfg});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const input=plan();
  for(const shot of input.scenes.flatMap(s=>s.production.shots))shot.sequences=[{...newSequence(shot.seconds),fullFrame:true,description:'Complete shot',subjectId:input.environments[0].identity.id}];
  input.scenes[0].production.shots[0].dialogue=[{speakerId:input.characters[0].identity.id,line:'The lantern is lit.'}];
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft:input});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const historical=structuredClone(saved.body.draft),shot=historical.scenes[0].production.shots[0];
  shot.characterIds=[' MIRA '];shot.objectIds=['Lantern'];shot.dialogue[0].speakerId='mira';shot.sequences[0].subjectId='Forest';
  const db=new DatabaseSync(join(f.workspace,'wanderer.sqlite'));
  try{db.prepare('UPDATE creative_plans SET draft=? WHERE project_id=?').run(JSON.stringify(historical),id);}finally{db.close();}
  const proposal=proposeLocalRepairs(historical);
  assert.equal(proposal.changes.length,1);
  assert.equal(proposal.changes[0].edits.length,4);
  assert.deepEqual(proposal.draft,saved.body.draft);
  const version=saved.body.version,op='timing-repair';
  const preview=await f.doc(id,op,{version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.repairable,1);
  assert.deepEqual((await f.state()).creative[id].draft,historical);
  const fixed=await f.doc(id,op,{version,proposal:preview.body.proposal,confirm:true,selected:preview.body.changes.map(x=>x.id)});
  assert.equal(fixed.status,200,JSON.stringify(fixed.body));
  assert.deepEqual(fixed.body.draft,saved.body.draft);assert.equal(fixed.body.approved,null);
  assert.equal(fixed.body.timingRepair.remaining,0);assert.equal(calls,0);
});
test('unknown and ambiguous identity references and duplicate persistent IDs remain manual blockers',async()=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const {proposeLocalRepairs}=await import('../app/shared/local-plan-repair.ts');
  const input=plan(),shot=input.scenes[0].production.shots[0];
  shot.sequences=[{...newSequence(shot.seconds),fullFrame:true,description:'Complete shot',subjectId:'Forest'}];
  input.props.push({...newIdentity(),name:'Forest',description:'An unrelated prop'});
  let report=proposeLocalRepairs(input);
  assert.equal(report.changes.length,0);
  assert.ok(report.manual.some(x=>/identity references require review/.test(x.text)));
  assert.deepEqual(report.draft,input);
  input.props.pop();
  shot.sequences[0].subjectId=input.props[0].id;
  report=proposeLocalRepairs(input);
  assert.equal(report.changes.length,0);
  assert.ok(report.manual.length);
  shot.sequences[0].subjectId=input.environments[0].identity.id;
  input.scenes[1].production.shots[0].id=shot.id;
  report=proposeLocalRepairs(input);
  assert.equal(report.changes.length,0);
  assert.ok(report.manual.some(x=>/Duplicate shot ID/.test(x.text)));
  const review=inspectProduction({draft:input,config:{...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}},kind:'Folklore',concept:'Premise',library:[]});
  assert.ok(review.issues.some(i=>i.severity==='Blocking'&&i.repairability==='review'&&/Duplicate shot ID/.test(i.text)));
});

test('local repair transaction rolls back draft, history and project changes on persistence failure',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  let calls=0;
  const f=await setup(t,async()=>{calls++;throw Error('Unexpected AI dispatch.');});
  const id=(await f.project()).body.id;
  const config={...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.doc(id,'config',{version:0,config});
  assert.equal(configured.status,200,JSON.stringify(configured.body));
  const input=plan();
  for(const shot of input.scenes.flatMap(s=>s.production.shots))shot.sequences=[{...newSequence(shot.seconds),fullFrame:true,description:'Complete shot'}];
  const target=input.scenes[0].production.shots[0],seq=target.sequences[0];
  Object.assign(seq,{method:'frames',frameHint:2,poses:['0s - Mira waits',target.seconds+'s - Mira turns']});
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft:input});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const preview=await f.doc(id,'timing-repair',{version:saved.body.version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.repairable,1);
  const apply={version:saved.body.version,proposal:preview.body.proposal,confirm:true,selected:preview.body.changes.map(c=>c.id)};
  const db=new DatabaseSync(join(f.workspace,'wanderer.sqlite'));
  const snapshot=()=>({
    plan:db.prepare('SELECT * FROM creative_plans WHERE project_id=?').get(id),
    history:db.prepare('SELECT * FROM creative_history WHERE project_id=? ORDER BY version').all(id),
    project:db.prepare('SELECT * FROM projects WHERE id=?').get(id)
  });
  try{
    const before=snapshot();
    db.exec("CREATE TRIGGER test_repair_history_failure BEFORE INSERT ON creative_history BEGIN SELECT RAISE(ABORT,'Injected history write failure'); END;");
    const failed=await f.doc(id,'timing-repair',apply);
    assert.ok(failed.status>=400,JSON.stringify(failed.body));
    assert.deepEqual(snapshot(),before);
    db.exec('DROP TRIGGER test_repair_history_failure');
    // The original receipt is still valid after a genuine rollback.
    const repaired=await f.doc(id,'timing-repair',apply);
    assert.equal(repaired.status,200,JSON.stringify(repaired.body));
    assert.equal(repaired.body.version,saved.body.version+1);
    assert.equal(repaired.body.timingRepair.resolved,1);
    assert.equal(repaired.body.approved,null);assert.equal(calls,0);
  }finally{db.close();}
});
test('local repair receipt rejects changed project context even without a new draft revision',async t=>{
  const {newSequence}=await import('../app/shared/sequences.ts');
  const f=await setup(t,async()=>{throw Error('Unexpected AI dispatch.');});
  const id=(await f.project()).body.id;
  const configured=await f.doc(id,'config',{version:0,config:{...configDefault,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const input=plan();
  for(const shot of input.scenes.flatMap(s=>s.production.shots))shot.sequences=[{...newSequence(shot.seconds),fullFrame:true,description:'Complete shot'}];
  const shot=input.scenes[0].production.shots[0];
  Object.assign(shot.sequences[0],{method:'frames',frameHint:2,poses:['0s - Mira waits',shot.seconds+'s - Mira turns']});
  const saved=await f.doc(id,'draft',{version:configured.body.version,draft:input});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const preview=await f.doc(id,'timing-repair',{version:saved.body.version});
  assert.equal(preview.body.repairable,1);
  const db=new DatabaseSync(join(f.workspace,'wanderer.sqlite'));
  try{db.prepare('UPDATE projects SET premise=? WHERE id=?').run('Changed premise',id);}finally{db.close();}
  const rejected=await f.doc(id,'timing-repair',{version:saved.body.version,proposal:preview.body.proposal,confirm:true,selected:preview.body.changes.map(c=>c.id)});
  assert.equal(rejected.status,409,JSON.stringify(rejected.body));
  assert.deepEqual((await f.state()).creative[id].draft,saved.body.draft);
});

test('targeted action refinement retains sibling dependencies and rejects a new shot-level collision',async()=>{
 const {newSequence}=await import('../app/shared/sequences.ts');
 const {targetedRefinement}=await import('../app/server/creative/production.mjs');
 const draft=plan(),scene=draft.scenes[0],shot=scene.production.shots[0],subjectId=draft.characters[0].identity.id;
 const dependencies=previous=>({previous,next:[],concurrent:[],requires:[],conflicts:[]});
 const hold=(id,start,end,previous=[])=>({id,name:id,category:'character',subjectId,channel:'body',timing:{type:'interval',start,end},objective:'Stay still',description:'Hold the position',initialState:'Still',progression:[],finalState:'Still',direction:'',speed:1,intensity:50,transition:{duration:0,easing:'linear'},hold:true,productionMethod:'static',keyStates:[],guidance:{},dependencies:dependencies(previous),details:{}});
 const sequence=(id,action)=>({...newSequence(4),id,name:id,kind:'character',subjectId,track:id,description:'Character pose',actionSchemaVersion:1,actions:[action]});
 shot.sequences=[sequence('first-seq',hold('first',0,2)),sequence('second-seq',hold('second',2,4,['first']))];
 const target=targetedRefinement({type:'action',sceneId:scene.production.id,shotId:shot.id,sequenceId:'second-seq',actionId:'second'},draft,configDefault);
 const {id,...fields}=shot.sequences[1].actions[0];
 const response={action:{...fields,key:'refined'}};
 const original=structuredClone(draft);
 const accepted=target.apply(response);
 assert.deepEqual(accepted.scenes[0].production.shots[0].sequences[1].actions[0].dependencies.previous,['first']);
 assert.deepEqual(accepted.scenes[0].production.shots[0].sequences[0],shot.sequences[0]);
 assert.throws(()=>target.apply({action:{...response.action,timing:{type:'interval',start:1,end:3}}}),/Overlapping actions conflict/);
 assert.deepEqual(draft,original);
});

test('four-scene planning batches preserve saved work, resume missing scenes and explicitly regenerate all',async t=>{
  const raw=plan();
  const scenes=Array.from({length:4},(_,i)=>({...raw.scenes[0],title:'Scene '+(i+1),seconds:[8,7,8,7][i]}));
  const requests=[];
  let failThird=true;
  const f=await setup(t,async(_route,prompt,schema)=>{
    let result;
    if(schema.properties?.scenes&&!schema.properties.scenes.items.properties.production){
      result={title:raw.title,logline:raw.logline,storyArc:raw.storyArc,script:[],characters:raw.characters.map(({name,description})=>({name,description})),environments:raw.environments.map(({name,description})=>({name,description})),props:[],scenes:scenes.map(({title,seconds,beat,narration,dialogue,characters,environment,sourceIds})=>({title,seconds,beat,narration,dialogue,characters,environment,sourceIds}))};
    }else{
      const brief=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1)),s=brief.scene;
      requests.push(s.title);
      const invalid=failThird&&s.title==='Scene 3';
      if(invalid)failThird=false;
      result={objective:s.beat,emotion:'Quiet',style:[],shots:[{title:s.title+' wide',seconds:s.seconds-(invalid?4:0),fields:[{key:'Objective',value:s.beat},{key:'Framing',value:'Wide view'}],characterIds:brief.characters.map(x=>x.id),objectIds:[],camera:'Static',narration:s.narration,dialogue:[],states:[{at:0,description:'Complete forest view',change:'new-composition',preserve:'Same forest',visibleSubjectIds:[brief.environment[0].id],focus:'Forest',framing:'Wide view',visibleText:''}],movements:[]}]};
    }
    return {result,actualModel:'fixture',usage:{input:210,output:300,reasoning:null}};
  });
  const cfg={...configDefault,sceneCount:4,duration:30,renderingStyle:'Photorealistic',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const created=await f.call('/projects',{title:'Four scenes',kind:'Original short story',format:'16:9',premise:'Mira crosses the grove.',config:cfg});
  assert.equal(created.status,201,JSON.stringify(created.body));
  const id=created.body.id;
  assert.equal((await f.call('/ai/routes',routes)).status,200);
  const current=async()=>(await f.state()).creative[id];
  let doc=await current();
  const script=await f.doc(id,'generate',{version:doc.version,stage:'script'});
  assert.equal(script.status,202,JSON.stringify(script.body));
  await f.wait(script.body.id,'completed');
  doc=await current();
  const approved=await f.doc(id,'approve-script',{version:doc.version,confirmSources:true});
  assert.equal(approved.status,200,JSON.stringify(approved.body));
  doc=await current();
  const ids=doc.staging.scenes.map(x=>x.id);
  const all=await f.doc(id,'generate',{version:doc.version,stage:'scene-shots',sceneBatch:'all',sceneIds:ids,force:true});
  assert.equal(all.status,202,JSON.stringify(all.body));
  await f.wait(all.body.id,'failed');
  doc=await current();
  assert.deepEqual(requests,['Scene 1','Scene 2','Scene 3']);
  assert.deepEqual(doc.staging.scenes.map(x=>x.planned),[true,true,false,false]);
  const saved=structuredClone(doc.draft.scenes.slice(0,2));
  const rejected=await f.doc(id,'generate',{version:doc.version,stage:'scene-shots',sceneBatch:'missing',sceneIds:ids,force:true});
  assert.equal(rejected.status,400);
  const missing=await f.doc(id,'generate',{version:doc.version,stage:'scene-shots',sceneBatch:'missing',sceneIds:ids.slice(2),force:true});
  assert.equal(missing.status,202,JSON.stringify(missing.body));
  await f.wait(missing.body.id,'completed');
  doc=await current();
  assert.deepEqual(doc.draft.scenes.slice(0,2),saved);
  assert.equal(doc.staging.complete,true);
  assert.equal(doc.approved,null);
  const repeat=await f.doc(id,'generate',{version:doc.version,stage:'scene-shots',sceneBatch:'all',sceneIds:ids,force:true});
  assert.equal(repeat.status,202,JSON.stringify(repeat.body));
  await f.wait(repeat.body.id,'completed');
  assert.deepEqual(requests,['Scene 1','Scene 2','Scene 3','Scene 3','Scene 4','Scene 1','Scene 2','Scene 3','Scene 4']);
  assert.equal((await current()).staging.complete,true);
});
