import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../app/server/index.mjs';
import { CreativeError, createProviders, isVerifiedPrice } from '../app/server/creative/providers.mjs';
import { configDefault, planSchema } from '../app/server/creative/schema.mjs';

export const fakeModel={id:'fixture-model',label:'Fixture model',reasoning:['default','low']};
const codex={provider:'Codex',model:fakeModel.id,reasoning:'low'};
const claude={provider:'Claude Code',model:fakeModel.id,reasoning:'default'};
const fakeShot=(title='The forest listens',seconds=15)=>({
  title,seconds,beat:'The wanderer finds the path.',narration:'The forest remembers.',dialogue:[],
  characters:['Wanderer'],environment:'Forest',shot:'Wide, low camera',art:'Cinematic foliage',motion:'Leaves turn toward camera',
  transition:'Cut',audio:'Tree creak',sourceIds:[],
});
const fakeDraft=()=>({
  title:'The Watcher',logline:'A wanderer hears her name.',storyArc:'She enters the trees, searches for the voice, and decides to stay.',
  characters:[{name:'Wanderer',description:'A traveler with a lantern.'}],
  environments:[{name:'Forest',description:'Balete roots skirting a path.'}],
  scenes:[fakeShot(),fakeShot('The lantern',15)],
});
const adapters=(fn)=>Object.fromEntries(['Codex','Claude Code','OpenRouter Free'].map(provider=>[provider,{
  catalog:async()=>[fakeModel],generate:(...args)=>fn(provider,...args),
}]));
const result=(plan)=>({result:plan,actualModel:fakeModel.id,actualReasoning:null,usage:{input:230,output:450,reasoning:null}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function setup(t,engines){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-p2-'));
  let server=await start({port:0,dir,creativeAdapters:engines});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const root=()=>`http://127.0.0.1:${server.port}/api`;
  const post=async(path,body)=>{
    const r=await fetch(root()+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)});
    return {code:r.status,body:await r.json()};
  };
  const getState=()=>fetch(root()+'/state').then(r=>r.json());
  const project=async(kind='Folklore')=>{
    const r=await post('/projects',{kind,title:'The Watcher',format:'16:9'});
    assert.equal(r.code,201);
    return r.body.id;
  };
  const c=(id,path,b)=>post('/projects/'+id+'/creative/'+path,b);
  const wait=async(id,state)=>{
    for(let i=0;i<80;i++){
      const j=(await getState()).jobs.find(j=>j.id===id);
      if(j&&j.state===state)return j;
      await sleep(15);
    }
    assert.fail('Unexpected job state: '+JSON.stringify((await getState()).jobs.find(j=>j.id===id)));
  };
  return {getState,post,project,c,wait,restart:async()=>{await server.close();server=await start({port:0,dir,creativeAdapters:engines});}};
}

test('routes fail closed; snapshots survive changes; matching validated plan uses no new inference',async(t)=>{
  const calls=[];let deliver,received;
  let ready=new Promise(ok=>received=ok);
  let release=new Promise(ok=>deliver=ok);
  const f=await setup(t,adapters(async(...args)=>{calls.push(args);received();await release;return result(fakeDraft());}));
  const id=await f.project();
  assert.equal((await f.post('/ai/routes',{default:{...codex,reasoning:'invented'},overrides:{}})).code,400);
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{scene:claude}})).code,200);
  const started=await f.c(id,'generate',{version:0});
  assert.equal(started.code,202);
  await ready;
  assert.equal((await f.c(id,'generate',{version:0})).code,409);
  assert.equal((await f.post('/ai/routes',{default:claude,overrides:{scene:claude}})).code,200);
  const live=(await f.getState()).jobs.find(j=>j.id===started.body.id);
  assert.deepEqual(live.route,codex);
  assert.equal(live.done,null);
  deliver();
  const job=await f.wait(started.body.id,'completed');
  assert.equal(job.resultMeta.usage.output,450);
  assert.equal((await f.getState()).creative[id].draft.scenes.length,2);
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{scene:claude}})).code,200);
  assert.deepEqual((await f.c(id,'generate',{version:1})).body,{cached:true});
  assert.equal(calls.length,1);
  await f.restart();
  assert.deepEqual((await f.getState()).aiRoutes.default,codex);
  assert.equal((await f.getState()).creative[id].version,2);
});

test('scene overrides refine only one scene; approval preserves manually created scenes',async(t)=>{
  const calls=[];
  const f=await setup(t,adapters(async(provider,route,prompt,schema)=>{
    calls.push({provider,route,prompt,schema});
    return result(fakeShot('New opening',15));
  }));
  const id=await f.project();
  assert.equal((await f.post('/projects/'+id+'/scenes',{title:'Existing manual scene'})).code,201);
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{scene:claude}})).code,200);
  assert.equal((await f.c(id,'draft',{version:0,draft:fakeDraft()})).code,200);
  const r=await f.c(id,'generate',{version:1,scene:0,change:'Emphasize the shadows'});
  assert.equal(r.code,202);
  await f.wait(r.body.id,'completed');
  const c=(await f.getState()).creative[id];
  assert.equal(c.draft.scenes[0].title,'New opening');
  const {production,...legacy}=c.draft.scenes[1];
  assert.ok(production.id);assert.deepEqual(legacy,fakeDraft().scenes[1]);
  assert.equal(calls.length,1);assert.equal(calls[0].provider,'Claude Code');
  assert.match(calls[0].prompt,/Emphasize the shadows/);
  assert.equal((await f.c(id,'approve',{version:2})).code,200);
  const s=await f.getState();
  assert.deepEqual(s.scenes.map(s=>s.title),['Existing manual scene','New opening','The lantern']);
  assert.equal((await f.c(id,'generate',{version:3})).code,409);
  assert.equal((await f.c(id,'unlock',{version:3})).code,200);
  assert.equal((await f.c(id,'approve',{version:4})).code,200);
  assert.equal((await f.getState()).scenes.length,3);
});

test('factual approval validates stable reviewed source references and explicit confirmation',async(t)=>{
  const f=await setup(t,adapters(async()=>{assert.fail('Must not call provider.');}));
  const id=await f.project('Facts & discoveries');
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{}})).code,200);
  assert.equal((await f.c(id,'generate',{version:0})).code,400);
  const evidence={id:'S2',title:'Reviewed source',url:'https://example.org/research',excerpt:'The tree grows on the river bank.',verified:true};
  assert.equal((await f.c(id,'config',{version:0,config:{...configDefault,sources:[{...evidence,url:'javascript:alert(1)'}]}})).code,400);
  assert.equal((await f.c(id,'config',{version:0,config:{...configDefault,mode:'Manual',sources:[evidence]}})).code,200);
  assert.equal((await f.c(id,'generate',{version:1})).code,409);
  assert.equal((await f.c(id,'draft',{version:1,draft:fakeDraft()})).code,400);
  const draft=fakeDraft();
  for(const s of draft.scenes)s.sourceIds=['S2'];
  assert.equal((await f.c(id,'draft',{version:1,draft})).code,200);
  assert.equal((await f.c(id,'approve',{version:2})).code,400);
  assert.equal((await f.c(id,'approve',{version:2,confirmSources:true})).code,200);
  assert.equal((await f.getState()).creative[id].config.sources[0].id,'S2');
});

test('limits persist, no fallback or automatic retry; existing draft survives invalid provider output',async(t)=>{
  let attempts=0;
  const f=await setup(t,adapters(async(provider)=>{
    attempts++;
    assert.equal(provider,'Codex');
    if(attempts===1)throw new CreativeError(429,'Provider usage limit reached.','limit');
    return result({...fakeDraft(),scenes:[{...fakeShot('Output with unknown environment',5),environment:'Unknown'}]});
  }));
  const id=await f.project();
  await f.c(id,'draft',{version:0,draft:fakeDraft()});
  const savedPlan=(await f.getState()).creative[id].draft;
  await f.post('/ai/routes',{default:codex,overrides:{}});
  const r=await f.c(id,'generate',{version:1});
  await f.wait(r.body.id,'limit');
  assert.ok((await f.getState()).notices.some(n=>n.title==='Provider limit reached'));
  await f.restart();
  assert.equal((await f.c(id,'generate',{version:1})).code,429);
  assert.equal(attempts,1);
  await f.post('/ai/clear-limit',{provider:'Codex'});
  assert.equal(attempts,1);
  const again=await f.c(id,'generate',{version:1});
  await f.wait(again.body.id,'failed');
  assert.deepEqual((await f.getState()).creative[id].draft,savedPlan);
});

test('cancel and concurrent edits never overwrite the current draft',async(t)=>{
  let release,started;
  const f=await setup(t,adapters(async()=>{
    started();
    await new Promise(r=>release=r);
    return result(fakeDraft());
  }));
  const id=await f.project();await f.post('/ai/routes',{default:codex,overrides:{}});
  let ready=new Promise(r=>started=r);
  const cancel=await f.c(id,'generate',{version:0});
  await ready;
  await f.post('/jobs/'+cancel.body.id+'/cancel',{});
  release();
  await f.wait(cancel.body.id,'cancelled');
  assert.equal((await f.getState()).creative[id],undefined);
  ready=new Promise(r=>started=r);
  const concurrent=await f.c(id,'generate',{version:0});
  await ready;
  await f.c(id,'draft',{version:0,draft:{...fakeDraft(),title:'Local edit'}});
  release();
  const job=await f.wait(concurrent.body.id,'failed');
  assert.match(job.detail,/changed/);
  assert.equal((await f.getState()).creative[id].draft.title,'Local edit');
});

const zero={prompt:'0',completion:'0',request:'0',image:'0'};
const freeId='fixture/free-model:free';
const freeModel={id:freeId,name:'Free fixture',pricing:zero,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['structured_outputs']};
const freeEndpoint={model_id:freeId,tag:'fixture-endpoint',pricing:zero,supported_parameters:['structured_outputs'],max_completion_tokens:3000};
const freeRoute={provider:'OpenRouter Free',model:freeId,reasoning:'default'};
function router({model=freeModel,endpoint=freeEndpoint,response={model:freeId,choices:[{finish_reason:'stop',message:{content:'{}'}}]}}={}){
  const calls=[];
  const fetcher=async(url,init)=>{
    calls.push({url,...init});
    if(url.endsWith('/models'))return Response.json({data:[model,{...model,id:'fixture/paid-slug'}]});
    if(url.endsWith('/endpoints'))return Response.json({data:{id:freeId,endpoints:[endpoint]}});
    return Response.json(response);
  };
  return {adapter:createProviders({fetcher,getKey:()=> 'simulated-only'})['OpenRouter Free'],calls};
}

test('OpenRouter zero-price proof rejects missing, unknown, tiny nonzero and nonfree variants',async()=>{
  assert.ok(isVerifiedPrice(zero));
  for(const price of [{'prompt':'0','completion':'0'},{...zero,image:null},{...zero,completion:'1e-400'},{...zero,internal_reasoning:'0.001'}]){
    assert.equal(isVerifiedPrice(price),false);
  }
  for(const options of [{model:{...freeModel,pricing:{...zero,prompt:'0.01'}}},{endpoint:{...freeEndpoint,pricing:{...zero,request:'0.01'}}}]){
    const {adapter,calls}=router(options);
    await assert.rejects(adapter.generate(freeRoute,'test',planSchema,1200,new AbortController().signal));
    assert.ok(calls.every(c=>c.method==='GET'));
  }
});

test('OpenRouter pins one endpoint with zero price caps, sends one inference, and rejects model substitutions',async()=>{
  const {adapter,calls}=router();
  assert.deepEqual(await adapter.catalog(),[{id:freeId,label:'Free fixture',reasoning:['default']}]);
  await adapter.generate(freeRoute,'fixture only',planSchema,1200,new AbortController().signal);
  const posts=calls.filter(x=>x.method==='POST');
  assert.equal(posts.length,1);
  const b=JSON.parse(posts[0].body);
  assert.deepEqual(b.provider,{only:['fixture-endpoint'],allow_fallbacks:false,require_parameters:true,max_price:{prompt:0,completion:0,request:0,image:0}});
  assert.equal(b.model,freeId);assert.equal(b.max_tokens,1200);assert.equal(b.models,undefined);
  assert.ok(calls.filter(x=>x.method==='GET').every(x=>!x.headers.authorization));
  // No output cap is sent unless a caller asks for one (the app never does for free models).
  const open=router();
  await open.adapter.generate(freeRoute,'fixture only',planSchema,null,new AbortController().signal);
  assert.equal('max_tokens' in JSON.parse(open.calls.find(x=>x.method==='POST').body),false);
  const substitution=router({response:{model:'a/different-model'}});
  await assert.rejects(substitution.adapter.generate(freeRoute,'test',planSchema,1200,new AbortController().signal),/different/);
});

test('AI-suggested research sources arrive unverified, are validated, use the research route and never auto-verify',async(t)=>{
  const seen=[];
  const f=await setup(t,adapters(async(provider,route,prompt,schema)=>{
    seen.push({provider,route,prompt,schema});
    return result({sources:[
      {title:'Folklore overview',url:'https://example.org/folklore',excerpt:'Balete trees feature in local lore.'},
      {title:'Unsafe',url:'http://example.org/plain',excerpt:'x'},
    ].slice(0,seen.length===1?1:2)});
  }));
  const id=await f.project('Folklore');
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{research:claude}})).code,200);
  // Needs a topic first.
  assert.equal((await f.c(id,'generate',{version:0,sources:true})).code,400);
  assert.equal((await f.post('/projects/'+id,{premise:'Balete trees and the voices people hear in them.'})).code,200);
  const started=await f.c(id,'generate',{version:0,sources:true});
  assert.equal(started.code,202);
  await f.wait(started.body.id,'completed');
  assert.equal(seen[0].provider,'Claude Code','the research route, not the plan route, is used');
  assert.deepEqual(Object.keys(seen[0].schema.properties),['sources']);
  const doc=(await f.getState()).creative[id];
  assert.equal(doc.config.sources.length,1);
  assert.equal(doc.config.sources[0].verified,false,'suggestions are never pre-verified');
  assert.equal(doc.config.sources[0].url,'https://example.org/folklore');
  assert.equal(doc.draft,null,'suggesting sources does not touch the plan');
  // A plain-HTTP suggestion makes the whole result invalid; nothing is saved.
  const second=await f.c(id,'generate',{version:doc.version,sources:true});
  const job=await f.wait(second.body.id,'failed');
  assert.match(job.detail,/HTTPS/);
  assert.equal((await f.getState()).creative[id].config.sources.length,1);
});

test('refining a scene: no instruction lets the AI decide, a typed instruction is followed',async(t)=>{
  const prompts=[];
  const f=await setup(t,adapters(async(provider,route,prompt,schema)=>{
    prompts.push(prompt);
    const draft=fakeDraft();
    if(schema.properties.scenes)return result(draft);
    return result({...fakeShot('The lantern',15),beat:'Refined '+prompts.length});
  }));
  const id=await f.project();
  assert.equal((await f.post('/ai/routes',{default:codex,overrides:{}})).code,200);
  const first=await f.c(id,'generate',{version:0});
  await f.wait(first.body.id,'completed');
  let version=(await f.getState()).creative[id].version;
  // No instruction: accepted, and the prompt tells the model to decide, with neighbouring scenes for context.
  const auto=await f.c(id,'generate',{version,scene:1,change:''});
  assert.equal(auto.code,202);
  await f.wait(auto.body.id,'completed');
  const autoPrompt=prompts.at(-1);
  assert.match(autoPrompt,/gave no instruction, so decide what to improve/);
  assert.match(autoPrompt,/"improve":"AI decides"/);
  assert.match(autoPrompt,/"previousScene":\{"title":"The forest listens"/);
  assert.doesNotMatch(autoPrompt,/"change":/);
  // Typed instruction: followed, no "AI decides" mode.
  version=(await f.getState()).creative[id].version;
  const typed=await f.c(id,'generate',{version,scene:1,change:'Emphasize the shadows'});
  assert.equal(typed.code,202);
  await f.wait(typed.body.id,'completed');
  const typedPrompt=prompts.at(-1);
  assert.match(typedPrompt,/"change":"Emphasize the shadows"/);
  assert.match(typedPrompt,/Follow the user's requested change/);
  assert.doesNotMatch(typedPrompt,/improve":"AI decides/);
});
