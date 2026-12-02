import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '../app/server/index.mjs';
import { createStore } from '../app/server/store.mjs';
import { createHeavyLock } from '../app/server/heavy-lock.mjs';
import { validatePng, ImageError } from '../app/server/imagegen/png.mjs';
import { buildWorkflow, buildPrompts, dimensions, models, validateWorkflow } from '../app/server/imagegen/workflow.mjs';
import { loopbackUrl } from '../app/server/imagegen/comfyui.mjs';

// ---- helpers: PNG fixtures and a mock ComfyUI (HTTP + a minimal WebSocket) ----
const chunk=(type,data)=>{
  const body=Buffer.concat([Buffer.from(type,'latin1'),data]);
  const out=Buffer.alloc(12+data.length);
  out.writeUInt32BE(data.length,0);body.copy(out,4);out.writeUInt32BE(crc32(body),8+data.length);return out;
};
function png(width,height,{color=2}={}){
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=color;
  const rowBytes=width*(color===6?4:3);
  const raw=Buffer.alloc((rowBytes+1)*height);
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function frame(text){
  const data=Buffer.from(text);
  const head=data.length<126?Buffer.from([0x81,data.length]):Buffer.from([0x81,126,data.length>>8,data.length&255]);
  return Buffer.concat([head,data]);
}
async function mockComfy({checkpoints=['sd_xl_base_1.0.safetensors','animagine-xl-3.1.safetensors'],badImage=false}={}){
  const state={jobs:new Map(),calls:[],hold:false,gate:null,sockets:new Map(),allSockets:new Set(),submissions:0,dropNextSubmit:false,badImage};
  const release=()=>{state.hold=false;state.gate?.();state.gate=null;};
  async function simulate(job){
    job.status='in_progress';
    const {steps,width,height}={steps:job.workflow[5].inputs.steps,width:job.workflow[4].inputs.width,height:job.workflow[4].inputs.height};
    for(let step=1;step<=steps;step++){
      if(job.cancelled)return;
      if(state.hold&&step===5)await new Promise(ok=>{state.gate=ok;});
      if(job.cancelled)return;
      state.sockets.get(job.clientId)?.write(frame(JSON.stringify({type:'progress',data:{value:step,max:steps,prompt_id:job.id}})));
      await sleep(3);
    }
    job.image=state.badImage?png(512,512):png(width,height);
    job.status='completed';
    state.sockets.get(job.clientId)?.write(frame(JSON.stringify({type:'execution_success',data:{prompt_id:job.id}})));
  }
  const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://x');const path=url.pathname;
    const body=await new Promise(ok=>{const c=[];req.on('data',d=>c.push(d));req.on('end',()=>ok(Buffer.concat(c).toString()));});
    if(path==='/system_stats')return send(res,200,{system:{comfyui_version:'0.43.0',ram_free:4e9,ram_total:16e9},devices:[{name:'mps'}]});
    if(path==='/object_info/CheckpointLoaderSimple')return send(res,200,{CheckpointLoaderSimple:{input:{required:{ckpt_name:[checkpoints]}}}});
    if(path==='/prompt'&&req.method==='POST'){
      state.submissions++;
      const data=JSON.parse(body);
      const job={id:data.prompt_id,clientId:data.client_id,workflow:data.prompt,status:'pending',cancelled:false};
      state.jobs.set(job.id,job);state.calls.push(['submit',job.id]);
      void simulate(job);
      if(state.dropNextSubmit){state.dropNextSubmit=false;req.socket.destroy();return;}
      return send(res,200,{prompt_id:job.id,number:state.submissions,node_errors:{}});
    }
    const jobMatch=/^\/api\/jobs\/([^/]+)(\/cancel)?$/.exec(path);
    if(jobMatch){
      const job=state.jobs.get(jobMatch[1]);
      if(jobMatch[2]){state.calls.push(['cancel',jobMatch[1]]);if(job&&job.status!=='completed'){job.cancelled=true;job.status='cancelled';release();return send(res,200,{cancelled:true});}return send(res,200,{cancelled:false});}
      if(!job)return send(res,404,{error:'Job not found'});
      return send(res,200,{id:job.id,status:job.status});
    }
    if(path==='/interrupt'){state.calls.push(['interrupt',JSON.parse(body||'{}')]);return send(res,200,{});}
    if(path==='/queue')return send(res,200,{queue_running:[],queue_pending:[]});
    const history=/^\/history\/([^/]+)$/.exec(path);
    if(history){const job=state.jobs.get(history[1]);
      return send(res,200,job&&job.status==='completed'?{[job.id]:{outputs:{7:{images:[{filename:`temp_${job.id.slice(0,8)}_.png`,subfolder:'',type:'temp'}]}},status:{status_str:'success',completed:true}}}:{});}
    if(path==='/view'){
      const id=[...state.jobs.values()].find(j=>url.searchParams.get('filename')?.includes(j.id.slice(0,8)));
      if(!id?.image){res.writeHead(404);return res.end();}
      res.writeHead(200,{'content-type':'image/png'});return res.end(id.image);
    }
    res.writeHead(404);res.end();
  });
  server.on('upgrade',(req,socket)=>{
    const key=req.headers['sec-websocket-key'];
    const clientId=new URL(req.url,'http://x').searchParams.get('clientId');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+
      createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
    state.sockets.set(clientId,socket);state.allSockets.add(socket);socket.on('close',()=>state.allSockets.delete(socket));socket.on('error',()=>{});socket.on('data',()=>{});
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const url=`http://127.0.0.1:${server.address().port}`;
  return {url,state,release,hold(){state.hold=true;},
    close:async()=>{for(const s of state.allSockets)s.destroy();server.closeAllConnections();await new Promise(ok=>server.close(ok));}};
}

async function app(t,{mock,dir:given}={}){
  const dir=given??await mkdtemp(join(tmpdir(),'wanderer-imagegen-'));
  let server=await start({port:0,dir,imagegenClient:{pollMs:30}});
  const api=()=>`http://127.0.0.1:${server.port}/api`;
  t.after(async()=>{await server?.close();if(!given)await rm(dir,{recursive:true,force:true});});
  const post=async(path,body)=>{const r=await fetch(api()+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body??{})});return {status:r.status,body:await r.json()};};
  const state=()=>fetch(api()+'/state').then(r=>r.json());
  const f={dir,post,state,get:path=>fetch(api()+path).then(async r=>({status:r.status,body:await r.json()})),
    stop:async()=>{await server.close();server=null;},restart:async()=>{server=await start({port:0,dir,imagegenClient:{pollMs:30}});}};
  if(mock)await post('/imagegen/settings',{url:mock.url});
  return f;
}
async function sceneFor(f,format='16:9'){
  const {body:{id}}=await f.post('/projects',{title:'Gen',kind:'Folklore',format});
  const s=await f.post(`/projects/${id}/scenes`,{title:'Ridge'});
  return {project:id,scene:s.body.id};
}
async function until(fn,message='timed out',ms=4000){
  const end=Date.now()+ms;
  for(;;){const v=await fn();if(v)return v;if(Date.now()>end)assert.fail(message);await sleep(20);}
}
const job=async(f,id)=>(await f.state()).jobs.find(j=>j.id===id);
const request={model:'sdxl',kind:'background',positive:'a moonlit ridge',negative:'blurry',count:1,seed:7};

// ---- pure pieces ----
test('only the local computer is accepted as the ComfyUI address',()=>{
  assert.equal(loopbackUrl('http://127.0.0.1:8188/'),'http://127.0.0.1:8188');
  assert.equal(loopbackUrl('http://localhost:8188'),'http://localhost:8188');
  for(const bad of ['http://example.com:8188','http://192.168.1.5:8188','https://127.0.0.1:8188','http://user:pw@127.0.0.1:8188','nonsense','file:///etc/passwd'])
    assert.throws(()=>loopbackUrl(bad),bad);
});
test('PNG validation checks structure, checksums, decoding and size, not only the signature',()=>{
  const good=png(64,32);
  assert.deepEqual(validatePng(good,{expect:{width:64,height:32}}),{width:64,height:32,alpha:false,bytes:good.length});
  assert.equal(validatePng(png(16,16,{color:6})).alpha,true);
  const corrupt=Buffer.from(good);corrupt[40]^=0xff;
  assert.throws(()=>validatePng(corrupt),/checksum|corrupt|decoded/i);
  assert.throws(()=>validatePng(good.subarray(0,good.length-20)),ImageError);
  assert.throws(()=>validatePng(Buffer.from('not an image at all, but long enough to pass the length check, definitely')),/not a PNG/);
  assert.throws(()=>validatePng(good,{expect:{width:128,height:32}}),/not the requested/);
  assert.throws(()=>validatePng(png(5000,10)),/outside the allowed/);
  assert.throws(()=>validatePng(png(200,100),{maxPixels:10_000}),/outside the allowed/);
});
test('the standard seven-node workflow is built in code, validated and limited to the two models',()=>{
  const flow=buildWorkflow({checkpoint:'sd_xl_base_1.0.safetensors',positive:'p',negative:'n',width:1024,height:576,seed:3,...models.sdxl.defaults});
  assert.deepEqual(Object.values(flow).map(n=>n.class_type),['CheckpointLoaderSimple','CLIPTextEncode','CLIPTextEncode','EmptyLatentImage','KSampler','VAEDecode','PreviewImage']);
  assert.equal(flow[5].inputs.sampler_name,'dpmpp_2m');assert.equal(flow[5].inputs.scheduler,'karras');
  const base={positive:'p',negative:'n',width:1024,height:576,seed:3,...models.sdxl.defaults};
  assert.throws(()=>buildWorkflow({...base,checkpoint:'other-model.safetensors'}),/Only Stable Diffusion XL/);
  assert.throws(()=>buildWorkflow({...base,checkpoint:'sd_xl_base_1.0.safetensors',width:1001}),/multiples of 8/);
  assert.throws(()=>buildWorkflow({...base,checkpoint:'sd_xl_base_1.0.safetensors',sampler:'ddim'}),/sampler/);
  assert.throws(()=>buildWorkflow({...base,checkpoint:'sd_xl_base_1.0.safetensors',positive:'  '}),/positive prompt/);
  assert.throws(()=>validateWorkflow({...flow,8:{class_type:'LoraLoader',inputs:{}}},{checkpoints:['sd_xl_base_1.0.safetensors']}),/seven-node/);
  assert.deepEqual(dimensions('draft','16:9'),[1024,576]);assert.deepEqual(dimensions('draft','16:9','character'),[576,1024],'characters are portrait in any project');assert.deepEqual(dimensions('high','16:9','object'),[1024,1024]);assert.deepEqual(dimensions('high','9:16'),[768,1344]);assert.deepEqual(dimensions('high','1:1'),[1024,1024]);
});
test('prompts match each model: sentences for SDXL, tags and quality words for Animagine',()=>{
  const ctx={kind:'character',characters:[{name:'Kael',description:'a slender young adventurer with messy black hair, grey-brown tunic, crimson scarf'}],art:'Cinematic anime, cold blue dusk'};
  const tags=buildPrompts('animagine',ctx);
  assert.match(tags.positive,/^masterpiece, best quality/);assert.match(tags.positive,/crimson scarf/);assert.match(tags.positive,/single character/);
  assert.match(tags.negative,/lowres/);assert.match(tags.negative,/character sheet/,'one figure, not a sheet of views');
  const sdxl=buildPrompts('sdxl',ctx);
  assert.match(sdxl.positive,/Full-body illustration of a single character, a slender young adventurer/);
  assert.match(buildPrompts('sdxl',{kind:'background',environment:'a ruined temple'}).positive,/no people/);
  assert.match(buildPrompts('animagine',{kind:'background',environment:'a ruined temple'}).positive,/no humans/);
});
test('the heavy-job lock is exclusive, owned, and frees itself when stale',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-lock-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let clock=1000;
  const store=createStore(join(dir,'l.sqlite'));
  const lock=createHeavyLock({store,staleMs:60_000,now:()=>clock});
  assert.equal(lock.acquire('export','job-a'),true);
  assert.equal(lock.acquire('imagegen','job-b'),false,'an image job cannot start during a render');
  assert.deepEqual(lock.holder(),{kind:'export',owner:'job-a'});
  lock.beat('job-a');clock+=30_000;assert.equal(lock.acquire('imagegen','job-b'),false,'a heartbeat keeps the lock alive');
  clock+=61_000;assert.equal(lock.acquire('imagegen','job-b'),true,'a stale lock (dead owner) is recovered');
  lock.release('job-a');assert.deepEqual(lock.holder(),{kind:'imagegen',owner:'job-b'},'only the owner can release');
  lock.releaseKind('imagegen');assert.equal(lock.holder(),null);
  store.close();
});

// ---- the app with a mock ComfyUI ----
test('status reports the connection and which of the two models are installed',async t=>{
  const mock=await mockComfy({checkpoints:['sd_xl_base_1.0.safetensors','something-else.safetensors']});t.after(()=>mock.close());
  const f=await app(t,{mock});
  const {body}=await f.get('/imagegen/status');
  assert.equal(body.connection.ok,true);assert.equal(body.connection.version,'0.43.0');
  assert.equal(body.installed.sdxl,'sd_xl_base_1.0.safetensors');assert.equal(body.installed.animagine,null);
  assert.equal((await f.post('/imagegen/settings',{url:'http://example.com:8188'})).status,400);
  await f.post('/imagegen/settings',{url:'http://127.0.0.1:9'});
  const down=(await f.get('/imagegen/status')).body;
  assert.equal(down.connection.ok,false);assert.match(down.connection.error,/not reachable/);
});

test('generates one image: real progress, a validated draft saved with its settings, no scene picture changed',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.hold();
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const started=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  assert.equal(started.status,202);
  const mid=await until(async()=>{const j=await job(f,started.body.id);return j?.stage.includes('step 4 of 25')&&j;},'progress never reached step 4');
  assert.equal(mid.state,'running');assert.equal(mid.total,25);assert.equal(mid.done,4);
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,409,'only one image at a time');
  mock.release();
  const done=await until(async()=>{const j=await job(f,started.body.id);return j?.state==='completed'&&j;},'job never completed');
  assert.equal(done.done,25);
  const s=await f.state();
  const [r]=s.imagegen.results;
  assert.equal(r.state,'candidate');assert.equal(r.meta.model,'sdxl');assert.equal(r.meta.seed,7);assert.equal(r.meta.width,1024);assert.equal(r.meta.height,576);
  assert.equal(r.meta.steps,25);assert.equal(r.meta.sampler,'dpmpp_2m');assert.match(r.meta.rights,/license/);
  assert.equal(s.scenes.find(x=>x.id===scene).asset_id,null,'the scene picture is never replaced automatically');
  assert.ok(s.assets.some(a=>a.id===r.id&&a.mime==='image/png'));
  assert.equal(mock.state.submissions,1);
  const files=await readdir(join(f.dir,'media'));assert.ok(files.includes(r.id));assert.ok(!files.some(n=>n.endsWith('.part')));
  const workflow=[...mock.state.jobs.values()][0].workflow;
  assert.equal(workflow[1].inputs.ckpt_name,'sd_xl_base_1.0.safetensors');assert.equal(workflow[7].class_type,'PreviewImage');
  // The user decides: use it as the scene picture, then it cannot be discarded.
  assert.equal((await f.post(`/imagegen/results/${r.id}/use`)).status,200);
  assert.equal((await f.state()).scenes.find(x=>x.id===scene).asset_id,r.id);
  assert.equal((await f.post(`/imagegen/results/${r.id}/discard`)).status,409);
});

test('Animagine is used for characters by default, with its own sampler settings and portrait size',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {scene}=await sceneFor(f,'9:16');
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,{kind:'character',positive:'masterpiece, 1person',negative:'lowres',quality:'high',count:2,seed:100});
  assert.equal(r.status,202);
  await until(async()=>(await job(f,r.body.id))?.state==='completed','job never completed',6000);
  const jobs=[...mock.state.jobs.values()];
  assert.equal(jobs.length,2,'two images are generated one after another');
  assert.equal(jobs[0].workflow[1].inputs.ckpt_name,'animagine-xl-3.1.safetensors');
  assert.equal(jobs[0].workflow[5].inputs.sampler_name,'euler_ancestral');assert.equal(jobs[0].workflow[5].inputs.steps,28);
  assert.deepEqual([jobs[0].workflow[4].inputs.width,jobs[0].workflow[4].inputs.height],[768,1344]);
  assert.deepEqual(jobs.map(j=>j.workflow[5].inputs.seed),[100,101]);
  const {results}=(await f.state()).imagegen;
  assert.equal(results.length,2);assert.ok(results.every(x=>x.meta.flags.includes('Has a background (not transparent)')),'characters are flagged: no transparency yet');
});

test('cancel stops only Wanderer’s own job through the targeted endpoint and never the global interrupt',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.hold();
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  assert.equal((await f.post(`/jobs/${r.body.id}/cancel`)).status,202);
  const j=await until(async()=>{const x=await job(f,r.body.id);return x?.state==='cancelled'&&x;});
  assert.match(j.detail,/Cancelled/);
  const id=[...mock.state.jobs.keys()][0];
  assert.deepEqual(mock.state.calls.filter(c=>c[0]==='cancel'),[['cancel',id]]);
  assert.equal(mock.state.calls.filter(c=>c[0]==='interrupt').length,0,'the global interrupt is never used');
  assert.equal((await f.state()).imagegen.results.length,0);
  // The lock is released: a new generation can start.
  mock.state.hold=false;
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,202);
});

test('a lost reply after submitting never creates a duplicate image',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.state.dropNextSubmit=true;
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  const done=await until(async()=>{const j=await job(f,r.body.id);return j&&j.state!=='running'&&j;},'job did not finish',8000);
  assert.equal(done.state,'completed');
  assert.equal(mock.state.submissions,1,'the job list was checked first, so nothing was submitted twice');
  assert.equal((await f.state()).imagegen.results.length,1);
});

test('after a restart Wanderer reattaches to a job ComfyUI is still running and saves its image',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.hold();
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  await f.stop();                                         // Wanderer closes; ComfyUI keeps working
  await f.restart();
  const resumed=await job(f,r.body.id);
  assert.equal(resumed.state,'running','the job is reattached, not marked interrupted');
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,409,'the lock is held again');
  mock.release();
  const done=await until(async()=>{const j=await job(f,r.body.id);return j?.state==='completed'&&j;},'reattached job never completed');
  assert.equal(done.state,'completed');assert.equal(mock.state.submissions,1);
  assert.equal((await f.state()).imagegen.results.length,1);
});

test('an unreachable ComfyUI after a restart marks the job interrupted instead of hanging',async t=>{
  const mock=await mockComfy();mock.hold();
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  await until(async()=>(await job(f,r.body.id))?.stage.includes('step 4 of 25'));
  await f.stop();mock.release();await mock.close();
  await f.restart();
  const j=await job(f,r.body.id);
  assert.equal(j.state,'interrupted');assert.match(j.detail,/could not reconnect/);
});

test('an image that fails validation is rejected, nothing is saved and the lock is released',async t=>{
  const mock=await mockComfy({badImage:true});t.after(()=>mock.close());
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const r=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  const j=await until(async()=>{const x=await job(f,r.body.id);return x?.state==='failed'&&x;});
  assert.match(j.detail,/failed validation.*not the requested 1024×576/);
  const s=await f.state();assert.equal(s.imagegen.results.length,0);assert.equal(s.assets.length,0);
  const files=await readdir(join(f.dir,'media'));assert.equal(files.length,0);
  mock.state.badImage=false;
  assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,request)).status,202,'the next attempt can start');
});

test('refuses cleanly when ComfyUI is down or the chosen model is not installed',async t=>{
  const mock=await mockComfy({checkpoints:['sd_xl_base_1.0.safetensors']});t.after(()=>mock.close());
  const f=await app(t,{mock});const {scene}=await sceneFor(f);
  const missing=await f.post(`/scenes/${scene}/imagegen/generate`,{...request,model:'animagine'});
  assert.equal(missing.status,409);assert.match(missing.body.error,/not installed.*never downloads/);
  await f.post('/imagegen/settings',{url:'http://127.0.0.1:9'});
  const down=await f.post(`/scenes/${scene}/imagegen/generate`,request);
  assert.equal(down.status,503);assert.match(down.body.error,/not reachable/);
  assert.equal((await f.state()).jobs.length,0,'no job row is left behind');
  for(const bad of [{positive:' '},{model:'flux'},{quality:'ultra'},{count:9},{seed:-1},{sampling:{steps:0}},{sampling:{sampler:'ddim'}}])
    assert.equal((await f.post(`/scenes/${scene}/imagegen/generate`,{...request,...bad})).status,400,JSON.stringify(bad));
});

test('a character on a wide project is still generated portrait',async t=>{
  const f=await app(t);const {scene}=await sceneFor(f,'16:9');
  const p=await f.post(`/scenes/${scene}/imagegen/prompt`,{kind:'character'});
  assert.deepEqual([p.body.width,p.body.height],[576,1024]);
  const bg=await f.post(`/scenes/${scene}/imagegen/prompt`,{kind:'background'});
  assert.deepEqual([bg.body.width,bg.body.height],[1024,576]);
});

test('prompts are prepared locally from the plan and the project size',async t=>{
  const f=await app(t);
  const {project,scene}=await sceneFor(f,'9:16');
  const p=await f.post(`/scenes/${scene}/imagegen/prompt`,{model:'animagine',kind:'character'});
  assert.equal(p.status,200);assert.equal(p.body.model,'animagine');assert.equal(p.body.width,576);assert.equal(p.body.height,1024);
  assert.match(p.body.positive,/masterpiece/);
  assert.ok(project);
});
