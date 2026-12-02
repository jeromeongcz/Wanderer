import { randomInt, randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createComfyClient, ImageGenError, loopbackUrl } from './comfyui.mjs';
import { validatePng, ImageError } from './png.mjs';
import { buildPrompts, buildWorkflow, dimensions, modelIds, models, samplers, schedulers } from './workflow.mjs';

const kinds=['background','character','object'];
const qualities=['draft','high'];
const pause=(ms,signal)=>new Promise((ok,fail)=>{
  if(signal?.aborted)return fail(signal.reason);
  const t=setTimeout(ok,ms);
  signal?.addEventListener('abort',()=>{clearTimeout(t);fail(signal.reason);},{once:true});
});
const defaultSettings=()=>({
  url:'http://127.0.0.1:8188',quality:'draft',
  roleDefaults:{background:'sdxl',character:'animagine',object:'sdxl'},
  models:Object.fromEntries(modelIds.map(id=>[id,{...models[id].defaults}])),
});
const err=(status,message,code)=>new ImageGenError(status,message,code);
const number=(value,low,high,name,whole=false)=>{
  if(typeof value!=='number'||!Number.isFinite(value)||value<low||value>high||(whole&&!Number.isInteger(value)))throw err(400,`${name} must be ${whole?'a whole number ':'a number '}from ${low} to ${high}.`);
  return value;
};
function checkSampling(s,name){
  return {steps:number(s?.steps,1,60,`${name} steps`,true),cfg:number(s?.cfg,1,20,`${name} CFG scale`),
    sampler:samplers.includes(s?.sampler)?s.sampler:(()=>{throw err(400,`${name}: choose a supported sampler.`);})(),
    scheduler:schedulers.includes(s?.scheduler)?s.scheduler:(()=>{throw err(400,`${name}: choose a supported scheduler.`);})()};
}

/**
 * Local image generation through the user's own ComfyUI (Stable Diffusion XL and Animagine XL only).
 * One generation at a time, shared with video rendering through the heavy-job lock. Results are saved as drafts;
 * nothing replaces a scene picture or enters the library until the user chooses it.
 */
export function createImageGen({store,media,publish,lock,exporter=null,clientOptions={},recoverTimeoutMs=3000}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS imagegen_settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imagegen_jobs (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), request TEXT NOT NULL, current_index INTEGER NOT NULL DEFAULT 0,
      prompt_id TEXT, client_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS imagegen_results (
      id TEXT PRIMARY KEY REFERENCES assets(id), job_id TEXT NOT NULL, scene_id TEXT NOT NULL, project_id TEXT NOT NULL,
      state TEXT NOT NULL, meta TEXT NOT NULL, created INTEGER NOT NULL
    );
  `);
  const active=new Map();
  let closing=false;
  const jobIds=()=>new Set(all('SELECT job_id FROM imagegen_jobs').map(x=>x.job_id));
  const settings=()=>{
    const stored=get('SELECT data FROM imagegen_settings WHERE id=1');
    const base=defaultSettings();
    if(!stored)return base;
    try{const s=JSON.parse(stored.data);return {...base,...s,roleDefaults:{...base.roleDefaults,...s.roleDefaults},models:{sdxl:{...base.models.sdxl,...s.models?.sdxl},animagine:{...base.models.animagine,...s.models?.animagine}}};}
    catch{return base;}
  };
  const client=(extra={})=>createComfyClient({baseUrl:settings().url,...clientOptions,...extra});
  const projectOf=sceneId=>{
    const s=get('SELECT * FROM scenes WHERE id=?',sceneId);
    if(!s)throw err(404,'Scene not found.');
    return {scene:s,project:get('SELECT * FROM projects WHERE id=?',s.project_id)};
  };
  const notice=(job,title,detail)=>run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),job,title,detail,Date.now());
  const results=()=>all("SELECT * FROM imagegen_results WHERE state!='discarded' ORDER BY created DESC LIMIT 300").map(r=>({...r,meta:JSON.parse(r.meta)}));

  function averages(){
    const out={};
    for(const r of results().slice(0,60)){
      const key=`${r.meta.model}:${r.meta.quality}`;
      (out[key]??=[]).push(r.meta.seconds);
    }
    return Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Math.round(v.reduce((a,b)=>a+b,0)/v.length)]));
  }
  async function status(){
    const s=settings();
    let connection,installed={};
    try{
      const c=client();
      const h=await c.health(),found=await c.checkpoints();
      connection={ok:true,version:h.version,ramFree:h.ramFree,ramTotal:h.ramTotal,device:h.device};
      installed=Object.fromEntries(modelIds.map(id=>[id,found[id]]));
    }catch(e){connection={ok:false,error:e instanceof ImageGenError?e.message:'Could not check ComfyUI.'};}
    return {settings:s,connection,installed,busy:lock.holder(),averages:averages(),models:Object.fromEntries(modelIds.map(id=>[id,{label:models[id].label,use:models[id].use}]))};
  }
  function saveSettings(body){
    const current=settings();
    const next={...current};
    if(body.url!==undefined)next.url=loopbackUrl(body.url);
    if(body.quality!==undefined){if(!qualities.includes(body.quality))throw err(400,'Choose Draft or High quality.');next.quality=body.quality;}
    if(body.roleDefaults){
      for(const [k,v] of Object.entries(body.roleDefaults)){
        if(!kinds.includes(k)||!modelIds.includes(v))throw err(400,'Choose Stable Diffusion XL or Animagine XL.');
        next.roleDefaults={...next.roleDefaults,[k]:v};
      }
    }
    if(body.models){
      for(const id of Object.keys(body.models)){
        if(!modelIds.includes(id))throw err(400,'Unknown model.');
        next.models={...next.models,[id]:checkSampling({...current.models[id],...body.models[id]},models[id].label)};
      }
    }
    run('INSERT INTO imagegen_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(next));
    publish();return next;
  }

  /** Prompt text built from the creative plan's scene, environment and cast. No AI request. */
  function prompt(sceneId,body){
    const {scene,project}=projectOf(sceneId);
    const s=settings();
    const kind=kinds.includes(body.kind)?body.kind:'background';
    const model=modelIds.includes(body.model)?body.model:s.roleDefaults[kind];
    const quality=qualities.includes(body.quality)?body.quality:s.quality;
    const link=get('SELECT position FROM creative_links WHERE scene_id=?',scene.id);
    const plan=get('SELECT * FROM creative_plans WHERE project_id=?',scene.project_id);
    const draft=plan?.draft?JSON.parse(plan.draft):null;
    const config=plan?.config?JSON.parse(plan.config):{};
    const shot=link&&draft?.scenes[link.position];
    const cast=shot?.characters.map(n=>draft.characters.find(c=>c.name===n)).filter(Boolean)??[];
    const setting=draft?.environments.find(e=>e.name===shot?.environment);
    const [width,height]=dimensions(quality,project.format,kind);
    const text=buildPrompts(model,{kind,art:shot?.art??'',shot:shot?.shot??'',environment:setting?.description??project.premise??scene.title,
      characters:cast.length?cast:[{name:scene.title,description:scene.title}],style:config.style??''});
    return {model,kind,quality,width,height,...text};
  }

  function parse(sceneId,body){
    const {scene,project}=projectOf(sceneId);
    const s=settings();
    const kind=kinds.includes(body.kind)?body.kind:'background';
    const model=body.model===undefined?s.roleDefaults[kind]:body.model;
    if(!modelIds.includes(model))throw err(400,'Choose Stable Diffusion XL or Animagine XL.');
    const quality=body.quality===undefined?s.quality:body.quality;
    if(!qualities.includes(quality))throw err(400,'Choose Draft or High quality.');
    const positive=typeof body.positive==='string'?body.positive.trim():'';
    const negative=typeof body.negative==='string'?body.negative.trim():'';
    if(!positive)throw err(400,'Write a positive prompt first.');
    if(positive.length>4000||negative.length>4000)throw err(400,'Prompts can be at most 4000 characters.');
    const count=body.count===undefined?1:number(body.count,1,4,'Image count',true);
    const seed=body.seed===undefined||body.seed===null?randomInt(1,2**32):number(body.seed,0,2**32-1,'Seed',true);
    const sampling=checkSampling({...s.models[model],...(body.sampling??{})},models[model].label);
    const [width,height]=dimensions(quality,project.format,kind);
    return {scene,project,req:{model,kind,quality,positive,negative,count,seed,width,height,...sampling}};
  }

  function setProgress(job,total,done,stage){
    run('UPDATE jobs SET done=?,total=?,stage=?,updated=? WHERE id=?',done,total,stage,Date.now(),job);lock.beat(job);publish();
  }
  async function saveImage({job,scene,req,index,promptId,bytes,seconds,version}){
    let info;
    try{info=validatePng(bytes,{expect:{width:req.width,height:req.height}});}
    catch(e){if(e instanceof ImageError)throw err(502,`ComfyUI returned an image that failed validation: ${e.message}`,'bad_image');throw e;}
    const key=randomUUID(),file=join(media,key),staged=file+'.part';
    const fd=await open(staged,'wx',0o600);
    try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
    await rename(staged,file);
    const seed=req.seed+index,label=models[req.model].label;
    const meta={model:req.model,label,kind:req.kind,quality:req.quality,seed,width:info.width,height:info.height,steps:req.steps,cfg:req.cfg,
      sampler:req.sampler,scheduler:req.scheduler,positive:req.positive,negative:req.negative,seconds,promptId,comfyVersion:version,alpha:info.alpha,
      flags:req.kind==='character'&&!info.alpha?['Has a background (not transparent)']:[],
      rights:`Generated locally with ${label}. Check the model license before publishing.`};
    try{
      tx(()=>{
        const now=Date.now();
        run('INSERT INTO assets VALUES (?,?,?,?,?,?)',key,scene.id,`${label} ${info.width}×${info.height} seed ${seed}.png`,'image/png',bytes.length,now);
        run("INSERT INTO imagegen_results VALUES (?,?,?,?,'candidate',?,?)",key,job,scene.id,scene.project_id,JSON.stringify(meta),now);
        run('UPDATE projects SET updated=? WHERE id=?',now,scene.project_id);
      });
    }catch(e){await rm(file,{force:true}).catch(()=>{});throw e;}
    return key;
  }

  async function runJob(job,sceneId,req,{resume=null,comfy=client(),version='unknown'}={}){
    const controller=new AbortController(),task={controller,promise:null,promptId:null};
    active.set(job,task);
    const {scene}=projectOf(sceneId);
    const clientId=get('SELECT client_id FROM imagegen_jobs WHERE job_id=?',job).client_id;
    const total=req.count*req.steps;
    const beat=setInterval(()=>lock.beat(job),15_000);
    let saved=0;
    task.promise=(async()=>{
      try{
        for(let i=resume?.index??0;i<req.count;i++){
          controller.signal.throwIfAborted();
          const promptId=resume&&i===resume.index?resume.promptId:randomUUID();
          task.promptId=promptId;
          run('UPDATE imagegen_jobs SET current_index=?,prompt_id=? WHERE job_id=?',i,promptId,job);
          const label=`Image ${i+1} of ${req.count} · ${models[req.model].label}`;
          const started=Date.now();
          // The progress channel opens first so no early step is missed; it follows this one image.
          const listener=comfy.listen({promptId,clientId,onProgress:(value,max)=>
            setProgress(job,total,i*req.steps+Math.min(req.steps,Math.round(value/max*req.steps)),`${label} · step ${value} of ${max}`)});
          let outcome;
          try{
            await listener.opened;
            if(!(resume&&i===resume.index)){
              const workflow=buildWorkflow({checkpoint:req.checkpoint,positive:req.positive,negative:req.negative,width:req.width,height:req.height,
                seed:req.seed+i,steps:req.steps,cfg:req.cfg,sampler:req.sampler,scheduler:req.scheduler});
              setProgress(job,total,i*req.steps,`${label} · queued in ComfyUI`);
              await submitSafely({comfy,workflow,promptId,clientId,signal:controller.signal});
            }
            setProgress(job,total,i*req.steps,`${label} · sampling`);
            outcome=await watchSafely({comfy,promptId,clientId,signal:controller.signal,listener});
          }finally{listener.close();}
          if(outcome.status==='cancelled')throw controller.signal.reason??err(409,'The image was cancelled in ComfyUI.','cancelled');
          if(outcome.status!=='completed')throw err(502,`ComfyUI could not generate the image${outcome.error?`: ${String(outcome.error).slice(0,160)}`:'.'}`,'failed');
          setProgress(job,total,(i+1)*req.steps,`${label} · saving`);
          const {images,error}=await comfy.result(promptId);
          if(!images.length)throw err(502,error?`ComfyUI reported an error: ${String(error).slice(0,160)}`:'ComfyUI finished without an image.','no_image');
          // PreviewImage output lives in ComfyUI's temp folder, so it is fetched and persisted right away.
          const bytes=await comfy.fetchImage(images[0]);
          await saveImage({job,scene,req,index:i,promptId,bytes,seconds:Math.round((Date.now()-started)/1000),version});
          saved++;
          if(resume)break;
        }
        const now=Date.now();
        tx(()=>{
          run("UPDATE jobs SET state='completed',stage='Saved',done=total,updated=?,detail=? WHERE id=?",now,
            resume&&saved<req.count?`Resumed after a restart. ${saved} of ${req.count} images were saved; start again for the rest.`:null,job);
          notice(job,'Local image ready',`${saved} image${saved===1?'':'s'} saved as drafts for ${scene.title}. Use one in the scene or save it to the library.`);
        });
      }catch(e){
        if(closing)return; // graceful shutdown: leave the job running so it can be reattached on restart
        const stopped=controller.signal.aborted;
        let detail=stopped?'Cancelled. Images already saved were kept.':e instanceof ImageGenError||e instanceof ImageError?e.message:'Image generation failed. Nothing was replaced.';
        if(stopped&&task.promptId){
          const r=await comfy.cancel(task.promptId).catch(()=>({confirmed:false}));
          if(!r.confirmed)detail='Cancelled in Wanderer, but ComfyUI may still be finishing this image. Cancel it in ComfyUI if needed.';
        }
        const state=stopped||e?.code==='cancelled'?'cancelled':e?.code==='unreachable'?'interrupted':'failed';
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,state==='cancelled'?'Cancelled':state==='interrupted'?'Connection lost':'Image not generated',detail,Date.now(),job);
          notice(job,state==='cancelled'?'Image generation cancelled':'Image generation failed',detail);
        });
      }finally{
        clearInterval(beat);
        if(!closing){lock.release(job);active.delete(job);publish();exporter?.kick?.();}
      }
    })();
    return task.promise;
  }

  // After a lost connection, check ComfyUI's job list before ever resubmitting, so one image is never generated twice.
  async function submitSafely({comfy,workflow,promptId,clientId,signal}){
    try{await comfy.submit({workflow,promptId,clientId});return;}
    catch(e){
      if(e.code!=='unreachable')throw e;
      for(let attempt=0;attempt<4;attempt++){
        await pause(attempt?4000:1500,signal);
        try{
          const known=await comfy.job(promptId);
          if(known!==null)return;                      // it got through: do not resubmit
          await comfy.submit({workflow,promptId,clientId});return;
        }catch(again){if(again.code!=='unreachable')throw again;}
      }
      throw e;
    }
  }
  async function watchSafely({comfy,promptId,clientId,signal,listener}){
    for(let attempt=0;;attempt++){
      try{return await comfy.watch({promptId,clientId,signal,listener});}
      catch(e){
        if(e.code==='job_lost')throw err(502,'ComfyUI no longer has this image job. Generate it again.','job_lost');
        if(e.code!=='unreachable'||attempt>=3)throw e;
        await pause(5000,signal);
      }
    }
  }

  async function generate(sceneId,body){
    const {scene,project,req}=parse(sceneId,body);
    const comfy=client();
    let health,found;
    try{health=await comfy.health();found=await comfy.checkpoints();}
    catch(e){throw e instanceof ImageGenError?e:err(503,'ComfyUI is not reachable.','unreachable');}
    const checkpoint=found[req.model];
    if(!checkpoint)throw err(409,`${models[req.model].label} is not installed in ComfyUI. Wanderer never downloads models automatically.`,'no_model');
    if(get("SELECT job_id FROM imagegen_jobs j JOIN jobs x ON x.id=j.job_id WHERE x.state='running'"))
      throw err(409,'An image is already being generated. Wait for it to finish or cancel it.','busy');
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",scene.id))throw err(409,'This scene already has an active media job.','busy');
    const job=randomUUID();
    if(!lock.acquire('imagegen',job)){
      const who=lock.holder();
      throw err(409,who?.kind==='export'?'A video render is running. Image generation waits so the Mac is not overloaded.':'Another heavy job is running. Try again when it finishes.','busy');
    }
    const full={...req,checkpoint};
    try{
      tx(()=>{
        run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,scene.id,`Local image · ${models[req.model].label}`,'running','Starting ComfyUI job',0,req.count*req.steps,Date.now(),Date.now(),null);
        run('INSERT INTO imagegen_jobs VALUES (?,?,0,NULL,?)',job,JSON.stringify(full),randomUUID());
      });
    }catch(e){lock.release(job);throw e;}
    publish();
    void runJob(job,scene.id,full,{comfy,version:health.version});
    return {id:job,seed:req.seed};
  }

  /** Restart recovery: reattach to a job ComfyUI is still running (or already finished); otherwise mark it interrupted. */
  async function recover(){
    lock.releaseKind('imagegen');
    const rows=all("SELECT j.job_id,j.request,j.current_index,j.prompt_id,x.scene_id FROM imagegen_jobs j JOIN jobs x ON x.id=j.job_id WHERE x.state='running'");
    for(const row of rows){
      const interrupt=detail=>tx(()=>{
        run("UPDATE jobs SET state='interrupted',stage='Interrupted',detail=?,updated=? WHERE id=?",detail,Date.now(),row.job_id);
        notice(row.job_id,'Image generation interrupted',detail);
      });
      if(!row.prompt_id){interrupt('Wanderer stopped before the image was submitted. Generate it again.');continue;}
      try{
        const comfy=client({timeoutMs:recoverTimeoutMs});
        const state=await comfy.job(row.prompt_id);
        if(['completed','in_progress','pending'].includes(state)&&lock.acquire('imagegen',row.job_id)){
          const health=await comfy.health();
          void runJob(row.job_id,row.scene_id,JSON.parse(row.request),{resume:{index:row.current_index,promptId:row.prompt_id},comfy:client(),version:health.version});
          continue;
        }
      }catch{/* ComfyUI is not reachable: fall through */}
      interrupt('Wanderer restarted and could not reconnect to this image job. Generate it again.');
    }
  }

  function use(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!r)throw err(404,'Generated image not found.');
    tx(()=>{
      run('UPDATE scenes SET asset_id=? WHERE id=?',r.id,r.scene_id);
      run("UPDATE imagegen_results SET state='used' WHERE id=?",r.id);
      run('UPDATE projects SET updated=? WHERE id=?',Date.now(),r.project_id);
    });
    publish();return {id:r.id};
  }
  function discard(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!r)throw err(404,'Generated image not found.');
    if(get('SELECT id FROM scenes WHERE asset_id=?',r.id))throw err(409,'This image is the scene’s current picture. Use another picture first.');
    run("UPDATE imagegen_results SET state='discarded' WHERE id=?",r.id);
    publish();return {id:r.id};
  }
  return {status,saveSettings,settings,prompt,generate,recover,use,discard,results,jobIds,
    cancel(id){const t=active.get(id);if(!t)return false;t.controller.abort(err(409,'Cancelled.','cancelled'));return true;},
    async close(){closing=true;const tasks=[...active.values()];for(const t of tasks)t.controller.abort();await Promise.allSettled(tasks.map(t=>t.promise));},
  };
}
