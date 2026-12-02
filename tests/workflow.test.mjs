import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { start } from '../app/server/index.mjs';
import { createStore } from '../app/server/store.mjs';
import { settingsInput, validatePlan, buildPrompt } from '../app/server/creative/schema.mjs';
import { configDefault } from '../app/shared/creative.ts';

test('five-step project states migrate to four steps once and never again', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-migrate-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'old.sqlite');
  // A database created by the previous five-step release (user_version 0, no title_custom column).
  const old=new DatabaseSync(file);
  old.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, format TEXT NOT NULL, kind TEXT NOT NULL,
    premise TEXT NOT NULL DEFAULT '', step INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`);
  for(let step=0;step<=4;step++)old.prepare('INSERT INTO projects VALUES (?,?,?,?,?,?,?)').run('p'+step,'Old '+step,'16:9','Folklore','notes',step,1);
  old.close();
  const read=()=>{const s=createStore(file);const rows=s.all('SELECT id,step,title,premise,title_custom FROM projects ORDER BY id');s.db?.close?.();return rows;};
  const first=read();
  // Old Create(0) and Creative Studio(1) -> Creative Studio(0); Visuals(2)->1; Compose(3)->2; Export(4)->3.
  assert.deepEqual(first.map(r=>r.step),[0,0,1,2,3]);
  assert.ok(first.every(r=>r.title.startsWith('Old')&&r.premise==='notes'&&r.title_custom===1),'titles, notes and customised titles are kept');
  assert.deepEqual(read().map(r=>r.step),[0,0,1,2,3],'a second open must not shift steps again');
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64');
const onePlan=title=>({title,logline:'L',storyArc:'A',characters:[{name:'Mira',description:'witch'}],environments:[{name:'Grove',description:'forest'}],
  scenes:[{title:'Opening',seconds:30,beat:'b',narration:'n',dialogue:[],characters:['Mira'],environment:'Grove',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]}]});

test('four-step API: steps unlock only after the previous step is approved',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-steps-'));
  const server=await start({port:0,dir});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const api=`http://127.0.0.1:${server.port}/api`;
  const post=(path,body)=>fetch(api+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
  const state=()=>fetch(api+'/state').then(r=>r.json());
  const made=await post('/projects',{title:'',kind:'Folklore',format:'16:9'});
  assert.equal(made.status,201);
  const {id}=await made.json();
  let s=await state();
  const p=s.projects.find(x=>x.id===id);
  assert.equal(p.step,0);assert.equal(p.title,'Untitled video');assert.equal(p.title_custom,0);
  assert.equal(s.gates[id].max,0);
  // Invalid numbers are still rejected outright; forward steps are refused until approved.
  assert.equal((await post('/projects/'+id,{step:4})).status,400);
  assert.equal((await post('/projects/'+id,{step:-1})).status,400);
  for(const step of [1,2,3]){
    const r=await post('/projects/'+id,{step});
    assert.equal(r.status,409);assert.match((await r.json()).error,/Approve the creative plan/);
  }
  // 1. Approve the plan -> Visuals & Animation opens.
  const draft=await (await post(`/projects/${id}/creative/draft`,{version:0,draft:onePlan('Plan')})).json();
  assert.equal((await post(`/projects/${id}/creative/approve`,{version:draft.version})).status,200);
  assert.equal((await state()).gates[id].max,1);
  assert.equal((await post('/projects/'+id,{step:2})).status,409,'cannot skip Visuals');
  assert.equal((await post('/projects/'+id,{step:1})).status,200);
  // 2. Visuals: the scene needs media AND approved motion before Compose opens.
  const scene=(await state()).scenes.find(x=>x.project_id===id);
  assert.match((await (await post('/projects/'+id,{step:2})).json()).error,/artwork and approved motion/);
  const up=await fetch(api+`/scenes/${scene.id}/import`,{method:'POST',headers:{'x-wanderer':'1','content-type':'image/png','x-file-name':'a.png'},body:png});
  assert.equal(up.status,201);
  for(let i=0;i<80&&!(await state()).scenes.find(x=>x.id===scene.id)?.asset_id;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal((await post('/projects/'+id,{step:2})).status,409,'media alone is not enough');
  const motion=await post(`/scenes/${scene.id}/motion/approve`,{version:0,spec:{seconds:4,camera:'Locked',tracks:[]}});
  assert.equal(motion.status,200);
  assert.equal((await state()).gates[id].max,2);
  assert.equal((await post('/projects/'+id,{step:2})).status,200);
  // 3. Compose: the composition must be approved for the current timeline before Export opens.
  assert.equal((await post('/projects/'+id,{step:3})).status,409);
  assert.equal((await post(`/projects/${id}/compose/approve`,{version:99})).status,409,'stale timeline version');
  assert.equal((await post(`/projects/${id}/compose/approve`,{version:0})).status,200);
  assert.equal((await state()).gates[id].compose,true);
  assert.equal((await post('/projects/'+id,{step:3})).status,200);
  // Editing the timeline withdraws the approval; going back is always allowed.
  assert.equal((await post(`/projects/${id}/timeline`,{op:'add',title:'Extra',version:0})).status,200);
  s=await state();
  assert.equal(s.gates[id].compose,false);assert.ok(s.gates[id].max<3);
  assert.equal((await post('/projects/'+id,{step:0})).status,200);
});

test('publishing kit persists, validates and detects conflicts',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-publish-'));
  const server=await start({port:0,dir});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const api=`http://127.0.0.1:${server.port}/api`;
  const post=(path,body)=>fetch(api+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
  const {id}=await (await post('/projects',{title:'Kit',kind:'Folklore',format:'16:9'})).json();
  const platforms=Object.fromEntries(['youtube','tiktok','facebook','instagram'].map(p=>[p,{title:'t',text:'body'}]));
  const kit={title:'My video',description:'About it',hashtags:['#folklore','#short'],thumbnailAssetId:null,platforms};
  const saved=await post(`/projects/${id}/publish`,{version:0,kit});
  assert.equal(saved.status,200);assert.equal((await saved.json()).version,1);
  assert.equal((await post(`/projects/${id}/publish`,{version:0,kit})).status,409,'stale version is rejected');
  assert.equal((await post(`/projects/${id}/publish`,{version:1,kit:{...kit,hashtags:['no-hash!']}})).status,400);
  assert.equal((await post(`/projects/${id}/publish`,{version:1,kit:{...kit,thumbnailAssetId:'not-in-project'}})).status,400);
  assert.equal((await post(`/projects/${id}/publish`,{version:1,kit:{...kit,title:'x'.repeat(101)}})).status,400);
  const state=await fetch(api+'/state').then(r=>r.json());
  assert.equal(state.publish[id].title,'My video');assert.deepEqual(state.publish[id].hashtags,['#folklore','#short']);
});

test('title follows the creative plan until the user types one',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-title-'));
  const server=await start({port:0,dir});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const api=`http://127.0.0.1:${server.port}/api`;
  const post=(path,body)=>fetch(api+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
  const {id}=await (await post('/projects',{title:'',kind:'Folklore',format:'16:9'})).json();
  const plan=(title,version)=>({version,draft:{title,logline:'L',storyArc:'A',characters:[{name:'Mira',description:'witch'}],
    environments:[{name:'Grove',description:'forest'}],scenes:[{title:'Opening',seconds:30,beat:'b',narration:'n',dialogue:[],characters:['Mira'],
      environment:'Grove',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]}]}});
  const title=async()=>(await fetch(api+'/state').then(r=>r.json())).projects.find(p=>p.id===id).title;
  assert.equal((await post(`/projects/${id}/creative/draft`,plan('Plan One',0))).status,200);
  assert.equal(await title(),'Plan One');
  assert.equal((await post(`/projects/${id}/creative/draft`,plan('Plan Two',1))).status,200);
  assert.equal(await title(),'Plan Two','still following the plan');
  await post(`/projects/${id}`,{title:'Mine'});
  assert.equal((await post(`/projects/${id}/creative/draft`,plan('Plan Three',2))).status,200);
  assert.equal(await title(),'Mine','a typed title is never overwritten');
  await post(`/projects/${id}`,{followPlan:true});
  assert.equal(await title(),'Plan Three');
});

test('requested scene count is sent to the AI and enforced on generated plans only',()=>{
  const scene=(title,seconds)=>({title,seconds,beat:'b',narration:'n',dialogue:[],characters:['Mira'],environment:'Grove',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]});
  const plan=n=>({title:'T',logline:'L',storyArc:'A',characters:[{name:'Mira',description:'witch'}],environments:[{name:'Grove',description:'forest'}],
    scenes:Array.from({length:n},(_,i)=>scene('Scene '+(i+1),30/n))});
  const config=settingsInput({...configDefault,duration:30,sceneCount:3});
  assert.equal(config.sceneCount,3);
  assert.equal(settingsInput({...configDefault,sceneCount:undefined}).sceneCount,0,'older saved briefs mean "AI decides"');
  assert.throws(()=>settingsInput({...configDefault,duration:3,sceneCount:5}),/more scenes than seconds/);
  assert.throws(()=>validatePlan(plan(2),config,'Folklore',true),/exactly 3 scenes/);
  assert.equal(validatePlan(plan(3),config,'Folklore',true).scenes.length,3);
  assert.equal(validatePlan(plan(2),config,'Folklore').scenes.length,2,'a hand-edited draft may change the count');
  assert.match(buildPrompt({title:'P',kind:'Folklore',format:'16:9',premise:''},config),/"requiredSceneCount":3/);
  assert.doesNotMatch(buildPrompt({title:'P',kind:'Folklore',format:'16:9',premise:''},settingsInput(configDefault)),/requiredSceneCount":/);
});
