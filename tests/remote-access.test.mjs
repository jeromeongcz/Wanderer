import {request as httpsRequest} from 'node:https';
import {request as httpRequest} from 'node:http';
import {Readable} from 'node:stream';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {start} from '../app/server/index.mjs';
import {readRemoteAccess,readPort} from '../app/server/remote-access.mjs';
import {mockComfy,until,request} from './helpers/imagegen-fixtures.mjs';

const host='studio.example-tailnet.ts.net';
const origin='https://'+host;
const remote={WANDERER_ALLOWED_HOSTS:host,WANDERER_ALLOWED_ORIGINS:origin};
test('remote configuration requires exact, paired HTTPS entries and a valid optional port',()=>{
  assert.equal(readRemoteAccess({}).hosts.size,0);
  for(const [h,o] of [['*',origin],['*.example-tailnet.ts.net',origin],[host,origin+'/path'],[host,'http://'+host],
    [host,'https://different.example.net'],[host,''],['',origin],[host,origin+'/'],[host,origin+','],
    [host,'https://a@'+host],[host+':65536',origin],[host+'.',origin]]){
    assert.throws(()=>readRemoteAccess({WANDERER_ALLOWED_HOSTS:h,WANDERER_ALLOWED_ORIGINS:o}),/WANDERER_ALLOWED/);
  }
  assert.deepEqual([...readRemoteAccess({...remote,WANDERER_ALLOWED_HOSTS:host+', second.example.net',WANDERER_ALLOWED_ORIGINS:origin+', https://second.example.net'}).hosts],[host,'second.example.net']);
  assert.equal(readPort(undefined),4317);assert.equal(readPort('4317'),4317);assert.throws(()=>readPort('65536'));
});

test('server dotenv loader preserves explicitly exported process settings',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-dotenv-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'.env');await writeFile(file,'WANDERER_ALLOWED_HOSTS='+host+'\nWANDERER_PORT=4317\n');
  const output=execFileSync(process.execPath,['--input-type=module','-e',
    'import {loadLocalEnvironment} from "./app/server/remote-access.mjs"; loadLocalEnvironment(process.argv[1]); console.log(process.env.WANDERER_ALLOWED_HOSTS,process.env.WANDERER_PORT);',file],
    {env:{PATH:process.env.PATH,WANDERER_PORT:'8367'},encoding:'utf8'});
  assert.equal(output.trim(),host+' 8367');
});

function client({hostname,port,tls=false}){
  return (path,{method='GET',headers={},signal,body}={})=>new Promise((resolve,reject)=>{
    const req=(tls?httpsRequest:httpRequest)({hostname,port,path:path==='/'?'/':'/api'+path,method,headers,signal},res=>{
      resolve(new Response(Readable.toWeb(res),{status:res.statusCode,headers:res.headers}));
    });
    req.on('error',reject);req.end(body);
  });
}
async function fixture(t,environment,port=0){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-remote-'));
  const s=await start({dir,port,remoteEnvironment:environment,imagegenClient:{pollMs:20}});
  t.after(async()=>{await s.close();await rm(dir,{recursive:true,force:true});});
  return client({hostname:'127.0.0.1',port:s.port});
}
test('localhost is the default and forwarded headers cannot change the host policy',async t=>{
  const call=await fixture(t,{});
  assert.equal((await call('/state')).status,200);
  assert.equal((await call('/state',{headers:{host,'x-forwarded-host':'localhost'}})).status,403);
});

test('remote API, SSE job events, generated asset reads and approvals use the exact HTTPS origin',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  // Optional: a separately scoped Tailscale Serve port fronts this disposable fixture.
  const smoke=process.env.WANDERER_VERIFY_TAILSCALE_URL?new URL(process.env.WANDERER_VERIFY_TAILSCALE_URL):null;
  if(smoke&&(smoke.protocol!=='https:'||!smoke.hostname.endsWith('.ts.net')||!smoke.port||smoke.href!==smoke.origin+'/'))
    throw new Error('Use an HTTPS Tailscale Serve hostname with a dedicated port for this smoke test.');
  const host=smoke?.host??remote.WANDERER_ALLOWED_HOSTS,origin=smoke?.origin??remote.WANDERER_ALLOWED_ORIGINS;
  const local=await fixture(t,{WANDERER_ALLOWED_HOSTS:host,WANDERER_ALLOWED_ORIGINS:origin},smoke?14317:0);
  const call=smoke?client({hostname:smoke.hostname,port:Number(smoke.port),tls:true}):local;
  if(smoke){const page=await call('/');assert.equal(page.status,200);assert.match(await page.text(),/Wanderer/);}
  const post=(path,body,headers={})=>call(path,{method:'POST',headers:{
    host,origin,'x-wanderer':'1','content-type':'application/json',...headers},body:JSON.stringify(body)});
  assert.equal((await call('/state',{headers:{host}})).status,200);
  assert.equal((await post('/projects',{}, {origin:'https://another.example.net'})).status,403);
  assert.equal((await post('/projects',{}, {'x-wanderer':'0'})).status,403);
  assert.equal((await call('/projects',{method:'POST',headers:{host,'x-wanderer':'1','content-type':'application/json'},body:'{}'})).status,403);
  assert.equal((await local('/projects',{method:'POST',headers:{origin,'x-wanderer':'1','content-type':'application/json'},body:'{}'})).status,403);
  assert.equal((await post('/imagegen/settings',{url:mock.url})).status,200);
  const created=await post('/projects',{title:'Remote fixture',kind:'Folklore',format:'16:9'});
  assert.equal(created.status,201);
  const {id}=await created.json();
  const scene=await (await post('/projects/'+id+'/scenes',{title:'Remote shot'})).json();
  const controller=new AbortController();
  try {
    const updates=await call('/events',{headers:{host},signal:controller.signal});
    assert.match(updates.headers.get('content-type'),/text\/event-stream/);
    const stream=updates.body.getReader();
    assert.match(Buffer.from((await stream.read()).value).toString(),/event: change/);
    const response=await post('/scenes/'+scene.id+'/imagegen/generate',request);
    assert.equal(response.status,202,await response.clone().text());
    const {id:job}=await response.json();
    const activity=await until(async()=>{
      const state=await (await call('/state',{headers:{host}})).json();
      return state.jobs.some(j=>j.id===job&&j.state==='completed')?state:null;
    });
    assert.match(Buffer.from((await stream.read()).value).toString(),/event: change/);
    const candidate=activity.imagegen.results[0].id;
    const asset=await call('/assets/'+candidate,{headers:{host,range:'bytes=0-7'}});
    assert.equal(asset.status,206);
    assert.equal(Buffer.from(await asset.arrayBuffer()).toString('hex'),'89504e470d0a1a0a');
    const applied=await post('/imagegen/results/'+candidate+'/use',{});assert.equal(applied.status,200);
    const promoted=await post('/assets/'+candidate+'/library',{title:'Remote PNG',role:'Background',license:'Fixture',tags:[]});
    assert.equal(promoted.status,200,await promoted.clone().text());
    const entry=await promoted.json(),approved=await post('/library/'+entry.id+'/approve',{});
    assert.equal(approved.status,200,await approved.clone().text());
  }finally{controller.abort();}
});
