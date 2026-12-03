import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {createProviders} from '../app/server/creative/providers.mjs';

const id='example/model:free',sparse={prompt:'0',completion:'0'};
const entry=(id,pricing)=>({id,pricing,architecture:{input_modalities:['text'],output_modalities:['text']},supported_parameters:['structured_outputs']});
test('sparse :free text records work without accepting missing token prices or any paid field',async()=>{
  const attempts=[];
  const {catalog,generate}=createProviders({getKey:()=> 'fixture',fetcher:async(url,opts)=>{
    const path=new URL(url).pathname;
    if(path.endsWith('/models'))return Response.json({data:[
      entry(id,sparse),entry('example/unproved:free',{prompt:'0'}),entry('example/request-fee:free',{...sparse,request:'0.01'}),
      entry('example/unknown:free',{...sparse,cache_read:null}),entry('example/paid',sparse),
    ]});
    if(path.endsWith('/endpoints'))return Response.json({data:{id,endpoints:[
      {model_id:id,tag:'provider/paid',pricing:{...sparse,request:'0.01'},supported_parameters:['structured_outputs']},
      {model_id:id,tag:'provider/us',pricing:{...sparse,discount:0},supported_parameters:['structured_outputs']},
    ]}});
    attempts.push(JSON.parse(opts.body));
    return Response.json({model:id,choices:[{finish_reason:'stop',message:{content:'{}'}}]});
  }})['OpenRouter Free'];
  assert.deepEqual((await catalog()).map(m=>m.id),[id]);
  assert.equal((await generate({model:id,reasoning:'default'},'fixture',{type:'object'},null)).actualModel,id);
  assert.equal(attempts.length,1);
  assert.deepEqual(attempts[0].provider,{only:['provider/us'],allow_fallbacks:false,require_parameters:true,max_price:{prompt:0,completion:0,request:0,image:0}});
});

test('verified key saves even with an empty model catalog, and bad replacement preserves it',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-openrouter-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const value='sk-or-v1-fixture-test-valid';
  const seen=[];
  const adapters=createProviders({fetcher:async(url,options)=>{
    const path=new URL(url).pathname;seen.push(path);
    if(path.endsWith('/key'))return options.headers.authorization==='Bearer '+value
      ?Response.json({data:{is_management_key:false}}):Response.json({}, {status:401});
    if(path.endsWith('/models'))return Response.json({data:[]});
    assert.fail('Key verification must not call inference.');
  }});
  const server=await start({dir,port:0,creativeAdapters:adapters,remoteEnvironment:{}});
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.port+'/api/ai';
  const post=(path,body)=>fetch(base+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
  const saved=await post('/openrouter-key',{key:value});
  assert.equal(saved.status,200);
  assert.deepEqual(await saved.json(),{configured:true,source:'saved'});
  assert.deepEqual(seen,['/api/v1/key']);
  assert.equal((await stat(join(dir,'openrouter.key'))).mode&0o777,0o600);
  assert.equal((await post('/catalog',{provider:'OpenRouter Free'})).status,503);
  assert.equal((await post('/openrouter-key',{key:'sk-or-v1-fixture-test-invalid'})).status,503);
  const state=await (await fetch(base+'/openrouter-key')).json();
  assert.deepEqual(state,{configured:true,source:'saved'});
});
