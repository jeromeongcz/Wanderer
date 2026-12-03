import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {app,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {installedMacVoices} from '../app/server/audio/macos-voice.mjs';
import {defaultExport} from '../app/shared/export.ts';

test('a damaged export cannot hide unrelated projects or valid export history',async t=>{
  const f=await app(t),p=await f.post('/projects',{title:'Independent project',kind:'Folklore',format:'16:9'});
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));t.after(()=>db.close());
  const add=db.prepare('INSERT INTO export_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  add.run('damaged',p.body.id,'completed','Export ready','{invalid','old',1,1,1,1,null,null);
  add.run('good',p.body.id,'completed','Export ready',JSON.stringify(defaultExport),'new',1,1,2,2,null,JSON.stringify({duration:4,width:1280,height:720}));
  const state=await f.get('/state');
  assert.equal(state.status,200);
  assert.ok(state.body.projects.some(x=>x.id===p.body.id));
  assert.equal(state.body.exports.find(e=>e.id==='good').result.width,1280);
  assert.match(state.body.exports.find(e=>e.id==='damaged').detail,/unreadable/);
});

test('choosing a macOS narrator persists the voice and produces a playable local WAV',async t=>{
  const voice=installedMacVoices().find(x=>x.label.includes('Samantha'))??installedMacVoices()[0];
  if(!voice){t.skip('No supported macOS voice installed');return;}
  const f=await app(t),p=await f.post('/projects',{title:'Local narration',kind:'Folklore',format:'16:9',premise:'A forest.'});
  const base='/projects/'+p.body.id,draft=forestPlan();
  for(const q of draft.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>['background','narration','camera'].includes(s.kind));
  const q=draft.scenes[0].production.shots[0],cue=q.sequences.find(s=>s.kind==='narration');
  cue.description='The lantern was still lit.';
  const cfg={...configDefault,duration:8,language:'English',generation:{characterConsistency:false,environmentConsistency:false},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const settings=await f.post(base+'/creative/config',{config:cfg,version:0});
  const saved=await f.post(base+'/creative/draft',{draft,version:settings.body.version});
  const approved=await f.post(base+'/creative/approve',{version:saved.body.version,continue:true});assert.equal(approved.status,200,JSON.stringify(approved.body));
  const url=base+'/sequences';
  assert.equal((await f.post(url+'/voice',{sequenceId:cue.id,voice:'mac:does-not-exist'})).status,400);
  assert.equal((await f.post(url+'/voice',{sequenceId:cue.id,voice:voice.id})).status,200);
  const job=await f.post(url+'/audio',{sequenceId:cue.id});assert.equal(job.status,202,JSON.stringify(job.body));
  const end=await until(async()=>{const x=(await f.state()).jobs.find(j=>j.id===job.body.id);return x&&x.state!=='running'?x:null;});
  assert.equal(end.state,'completed',end.detail);
  const item=(await f.get(url)).body.audio.find(x=>x.id===cue.id);
  assert.equal(item.voice,voice.id);
  assert.equal(item.engine,'macOS system voice');
  const bytes=await f.file('/assets/'+item.assetId);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.ok(bytes.length>12000);
});

test('an unreadable queued export fails just that job and reports a useful retry message',async t=>{
 const f=await app(t),p=await f.post('/projects',{title:'Damaged saved queue',kind:'Folklore',format:'16:9'});
 const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));t.after(()=>db.close());
 db.prepare('INSERT INTO export_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
   .run('f7ed2288-b762-46f1-b645-ba59278e6d5d',p.body.id,'paused','Paused',JSON.stringify(defaultExport),'invalid',null,null,1,1,null,null);
 db.prepare('INSERT INTO export_plans VALUES (?,?,?,?,?)')
   .run('f7ed2288-b762-46f1-b645-ba59278e6d5d','{invalid',0,0,null);
 const endpoint='/jobs/f7ed2288-b762-46f1-b645-ba59278e6d5d/native';
 assert.equal((await f.post(endpoint,{action:'resume'})).status,200);
 const found=(await f.state()).exports.find(x=>x.id==='f7ed2288-b762-46f1-b645-ba59278e6d5d');
 assert.equal(found.state,'failed');
 assert.match(found.detail,/Other jobs are not affected/);
 const retry=await f.post(endpoint,{action:'retry'});
 assert.equal(retry.status,409);
 assert.match(retry.body.error,/Start a new export/);
});
