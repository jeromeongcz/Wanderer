// Phase 5: one bounded replanning request through a mocked provider adapter. Nothing reaches a live model.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {start} from '../app/server/index.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');
const shot=(id,seconds,narration='')=>({id,title:'Shot '+id,seconds,characterIds:['char_mara'],objectIds:[],fields:{Narration:narration},dialogue:[],sequences:[],motions:[],motionIntents:[]});

async function finish(post,base,version,attemptId){
  for(let i=0;i<200;i++){const r=await post(base+'/creative/speech-replan',{version,attemptId});if(r.body.status!=='running')return r;await new Promise(x=>setTimeout(x,20));}
  throw new Error('the attempt did not finish');
}
async function setup(t,answers,hold=false){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-replan-'));
  const calls=[];
  const catalog=[{id:'gpt-test',reasoning:['medium']}];
  const adapter={catalog:async()=>catalog,generate:async(route,input,schema,budget,signal)=>{calls.push({route,input});if(hold)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))));const next=answers.shift();return {result:typeof next==='string'?next:JSON.stringify(next),actualModel:'mock-model',usage:{input:10,output:5}};}};
  const server=await start({port:0,dir,creativeAdapters:{Codex:adapter,'Claude Code':adapter,'OpenRouter Free':adapter},imagegenClient:{pollMs:30}});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const api=`http://127.0.0.1:${server.port}/api`;
  const post=async(path,body)=>{const r=await fetch(api+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const get=async()=>(await (await fetch(api+'/state',{headers:{'x-wanderer':'1'}})).json());
  assert.equal((await post('/ai/routes',{default:{provider:'Codex',model:'gpt-test',reasoning:'medium'},overrides:{}})).status,200);
  const {body:{id}}=await post('/projects',{title:'Replan',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  await post(base+'/creative/config',{version:0,config:{...configDefault,duration:8,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const draft={title:'Replan',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Scene',seconds:8,beat:'B',narration:'',dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[],
      production:{id:'s1',shots:[shot('a',2,words(20)),shot('b',6)]}}]};
  assert.equal((await post(base+'/creative/draft',{version:1,draft})).status,200);
  return {post,get,base,id,calls,finish:(v,a)=>finish(post,base,v,a)};
}

test('the preview describes one bounded request and sends nothing',async t=>{
  const {post,get,base,id,calls}=await setup(t,[]);
  const version=(await get()).creative[id].version;
  const preview=await post(base+'/creative/speech-replan',{version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.equal(preview.body.preview.requests,1);
  assert.equal(preview.body.preview.route.provider,'Codex');
  assert.equal(calls.length,0,'no request is sent before confirmation');
  assert.equal((await get()).creative[id].version,version);
});

test('a confirmed run validates the answer; a valid proposal applies only when confirmed',async t=>{
  const {post,get,base,id,calls,finish:done}=await setup(t,[{scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:5},{shotId:'b',seconds:3}]}]}]);
  const version=(await get()).creative[id].version;
  const preview=await post(base+'/creative/speech-replan',{version});
  const started=await post(base+'/creative/speech-replan',{version,confirm:true,routeHash:preview.body.routeHash,confirmRun:true});
  assert.equal(started.status,200,JSON.stringify(started.body));
  assert.equal(started.body.status,'running','the request runs in the background');
  const run=await done(version,started.body.attemptId);
  assert.equal(run.body.status,'ready');
  assert.equal(run.body.stage,'Ready for review');
  assert.equal(calls.length,1,'exactly one request');
  assert.match(calls[0].input,/Do not change any wording/);
  assert.equal((await get()).creative[id].draft.scenes[0].production.shots[0].seconds,2,'nothing saved yet');
  const refused=await post(base+'/creative/speech-replan-apply',{version,attemptId:run.body.attemptId});
  assert.equal(refused.status,400,'applying needs confirmation');
  const applied=await post(base+'/creative/speech-replan-apply',{version,attemptId:run.body.attemptId,confirm:true});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  const saved=(await get()).creative[id].draft.scenes[0];
  assert.deepEqual(saved.production.shots.map(q=>q.seconds),[5,3]);
  assert.equal(saved.seconds,8,'the scene length is unchanged');
  const again=await post(base+'/creative/speech-replan-apply',{version,attemptId:run.body.attemptId,confirm:true});
  assert.equal(again.status,409,'a stale proposal cannot be applied twice');
});

test('a proposal that fails local validation is recorded and cannot be applied',async t=>{
  const {post,get,base,id,finish:done}=await setup(t,[{scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:9},{shotId:'b',seconds:3}]}]}]);
  const version=(await get()).creative[id].version;
  const preview=await post(base+'/creative/speech-replan',{version});
  const started=await post(base+'/creative/speech-replan',{version,confirm:true,routeHash:preview.body.routeHash,confirmRun:true});
  const run=await done(version,started.body.attemptId);
  assert.equal(run.body.status,'rejected');
  assert.match(run.body.issues.join(' '),/add up to 12s/);
  const applied=await post(base+'/creative/speech-replan-apply',{version,attemptId:run.body.attemptId,confirm:true});
  assert.equal(applied.status,409);
});

test('a run needs the current route and an explicit confirmation',async t=>{
  const {post,get,base,id}=await setup(t,[]);
  const version=(await get()).creative[id].version;
  assert.equal((await post(base+'/creative/speech-replan',{version,confirm:true,routeHash:'wrong',confirmRun:true})).status,409);
  const preview=await post(base+'/creative/speech-replan',{version});
  assert.equal((await post(base+'/creative/speech-replan',{version,confirm:true,routeHash:preview.body.routeHash})).status,400);
});

test('a running request can be cancelled, and a cancelled attempt cannot be applied',async t=>{
  const {post,get,base,id,calls}=await setup(t,[],true);
  const version=(await get()).creative[id].version;
  const preview=await post(base+'/creative/speech-replan',{version});
  const started=await post(base+'/creative/speech-replan',{version,confirm:true,routeHash:preview.body.routeHash,confirmRun:true});
  assert.equal(started.body.status,'running');
  await new Promise(x=>setTimeout(x,30));
  assert.equal(calls.length,1,'one request was sent');
  const cancelled=await post(base+'/creative/speech-replan',{version,attemptId:started.body.attemptId,cancel:true});
  assert.equal(cancelled.body.status,'cancelled');
  const applied=await post(base+'/creative/speech-replan-apply',{version,attemptId:started.body.attemptId,confirm:true});
  assert.equal(applied.status,409);
});
