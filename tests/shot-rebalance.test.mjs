// Shot-level rebalance inside one scene, manual shot lengths, and the scoped preview: the scene length never changes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {planShotRebalance,manualShotRetime,transferSeconds} from '../app/server/creative/speech-rebalance.mjs';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');
const shot=(id,seconds,narration='')=>({id,title:'Shot '+id,seconds,fields:{Narration:narration},dialogue:[],sequences:[],motions:[],motionIntents:[]});
const draft=()=>({scenes:[{title:'Scene',seconds:8,narration:'',dialogue:[],production:{id:'s1',shots:[shot('a',2,words(20)),shot('b',6),shot('c',0)].map((q,i)=>i===2?{...q,seconds:0}:q)}}]});

test('shot rebalance moves spare time to the shot that needs it and keeps the scene length',()=>{
  const d=draft();
  const r=planShotRebalance(d,0,()=>{});
  const seconds=r.draft.scenes[0].production.shots.map(q=>q.seconds);
  assert.equal(seconds.reduce((a,b)=>a+b,0),8,'the scene length is unchanged');
  assert.equal(r.draft.scenes[0].seconds,8);
  assert.ok(seconds[0]>2,'the speech-heavy shot gains time');
  assert.ok(r.transfers.every(t=>t.sceneIndex===0));
  assert.equal(d.scenes[0].production.shots[0].seconds,2,'the input is not modified');
});

test('manual shot lengths must add up to the scene length',()=>{
  const d={scenes:[{title:'S',seconds:8,narration:'',dialogue:[],production:{id:'s1',shots:[shot('a',4),shot('b',4)]}}]};
  assert.throws(()=>manualShotRetime(d,0,[5,4],()=>{}),/add up to the scene length of 8s/);
  assert.throws(()=>manualShotRetime(d,0,[4],()=>{}),/every shot/);
  const out=manualShotRetime(d,0,[6,2],()=>{});
  assert.deepEqual(out.draft.scenes[0].production.shots.map(q=>q.seconds),[6,2]);
  assert.equal(out.draft.scenes[0].seconds,8);
});

test('a shot-scoped preview saves nothing, and applying it keeps the scene length and the script approval',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Shots',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:8,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const d={title:'Shots',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Scene',seconds:8,beat:'B',narration:'',dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[],
      production:{id:'s1',shots:[{...shot('a',2,words(20)),characterIds:['char_mara']},{...shot('b',6),characterIds:['char_mara']}]}}]};
  const saved=await f.post(base+'/creative/draft',{version:1,draft:d});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const before=(await f.state()).creative[id];
  const preview=await f.post(base+'/creative/speech-rebalance',{version:before.version,scope:'shot',sceneIndex:0});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.requiresScriptReapproval,false);
  assert.equal((await f.state()).creative[id].version,before.version,'the preview saves nothing');
  const applied=await f.post(base+'/creative/speech-rebalance',{version:before.version,scope:'shot',sceneIndex:0,confirm:true,proposal:preview.body.proposal});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  const after=(await f.state()).creative[id].draft.scenes[0];
  assert.equal(after.seconds,8);
  assert.equal(after.production.shots.reduce((n,q)=>n+q.seconds,0),8);
});

test('a silent item never gives away its last second',()=>{
  const r=transferSeconds([{seconds:2,speech:9},{seconds:6,speech:0}]);
  assert.ok(r.seconds.every(v=>v>=1),'no item drops below one second');
  assert.equal(r.seconds.reduce((a,b)=>a+b,0),8);
});

test('lengthening gives every shot room, updates the video length and keeps the words',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Longer',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:8,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const d={title:'Longer',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Scene',seconds:8,beat:'B',narration:words(20),dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[],
      production:{id:'s1',shots:[{...shot('a',2,words(20)),characterIds:['char_mara']},{...shot('b',6),characterIds:['char_mara']}]}}]};
  assert.equal((await f.post(base+'/creative/draft',{version:1,draft:d})).status,200);
  const before=(await f.state()).creative[id];
  const preview=await f.post(base+'/creative/speech-rebalance',{version:before.version,scope:'lengthen'});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.deepEqual([preview.body.duration,preview.body.lengthenTo],[8,15]);
  assert.equal((await f.state()).creative[id].config.duration,8,'the preview saves nothing');
  const applied=await f.post(base+'/creative/speech-rebalance',{version:before.version,scope:'lengthen',confirm:true,proposal:preview.body.proposal});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  const after=(await f.state()).creative[id];
  assert.equal(after.config.duration,15);
  assert.equal(after.draft.scenes[0].seconds,15);
  assert.deepEqual(after.draft.scenes[0].production.shots.map(q=>q.seconds),[9,6]);
  assert.equal(after.draft.scenes[0].narration,words(20));
  const state=await f.state(),notice=state.notices.find(n=>n.title==='Video lengthened');
  assert.match(notice.detail,/Longer: the video is now 15s \(was 8s\); 1 length changed\. Every shot has room for its speech\..*no AI was used/);
  assert.equal(notice.job_id,'');assert.equal(notice.seen,0);
  assert.equal(state.notices.filter(n=>n.title==='Video lengthened').length,1,'a preview leaves no notice');
  await f.post('/notices/read',{id:notice.id});
  assert.equal((await f.state()).notices.find(n=>n.id===notice.id).seen,1);
});
