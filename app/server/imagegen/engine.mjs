import { randomInt, randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createComfyClient, ImageGenError, loopbackUrl } from './comfyui.mjs';
import { validatePng, ImageError } from './png.mjs';
import { removeBackground as matte } from './matte.mjs';
import { setupFor } from './setup.mjs';
import { createInstaller } from './installer.mjs';
import { readFile } from 'node:fs/promises';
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
export function createImageGen({store,media,publish,lock,requirements=null,exporter=null,clientOptions={},recoverTimeoutMs=3000}){
  const installer=createInstaller({publish});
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
  // Results can belong to a requirement in the project's asset list (added after the first release; idempotent).
  if(!all('PRAGMA table_info(imagegen_results)').some(c=>c.name==='requirement_id'))store.exec('ALTER TABLE imagegen_results ADD COLUMN requirement_id TEXT');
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
      if(r.meta.matteOf)continue; // a background-removed copy took no generation time
      const key=`${r.meta.model}:${r.meta.quality}`;
      (out[key]??=[]).push(r.meta.seconds);
    }
    return Object.fromEntries(Object.entries(out).map(([k,v])=>[k,Math.round(v.reduce((a,b)=>a+b,0)/v.length)]));
  }
  async function status(){
    const s=settings();
    let connection,installed={},system=[];
    try{
      const c=client();
      const h=await c.health(),found=await c.checkpoints();
      connection={ok:true,version:h.version,ramFree:h.ramFree,ramTotal:h.ramTotal,device:h.device};
      installed=Object.fromEntries(modelIds.map(id=>[id,found[id]]));
      const x=await c.extras().catch(()=>null),lists=await c.folderLists();
      const folders=Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,v[0]]));
      system=[
        {id:'sdxl',label:'Stable Diffusion XL checkpoint',need:'required',ok:!!found.sdxl,detail:found.sdxl??'Put sd_xl_base_1.0.safetensors in ComfyUI/models/checkpoints.'},
        {id:'animagine',label:'Animagine XL checkpoint',need:'required',ok:!!found.animagine,detail:found.animagine??'Put animagine-xl-3.1.safetensors in ComfyUI/models/checkpoints.'},
        ...(x?[
          {id:'ipadapter-node',label:'IP-Adapter nodes (ComfyUI_IPAdapter_plus)',need:'optional · character consistency',ok:x.ipadapterNode,detail:x.ipadapterNode?'Loaded.':'Not loaded. Install the custom node in ComfyUI/custom_nodes, then restart ComfyUI.'},
          {id:'ipadapter-model',label:'IP-Adapter model',need:'optional · character consistency',ok:!!x.ipadapterModel,detail:x.ipadapterModel??(x.ipadapterNode?'Put ip-adapter-plus_sdxl_vit-h.safetensors in ComfyUI/models/ipadapter.':'Listed once the IP-Adapter nodes are loaded.')},
          {id:'clip-vision',label:'CLIP Vision model',need:'optional · character consistency',ok:!!x.clipVision,detail:x.clipVision??'Put CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors in ComfyUI/models/clip_vision.'},
          {id:'bg-removal',label:'Background-removal model',need:'optional · transparent characters',ok:!!x.bgRemovalModel,detail:x.bgRemovalModel??(x.bgRemovalNode?'None installed. Still images use the built-in matte; video frame cut-outs need this model.':'This ComfyUI has no background-removal node. Still images use the built-in matte.')},
        ]:[{id:'extras',label:'Optional add-ons',need:'optional',ok:false,detail:'Could not read ComfyUI’s node list.'}]),
      ];
      system=await Promise.all(system.map(async item=>({...item,setup:item.ok?null:setupFor(item.id,folders),manage:await installer.describe(item.id,lists)})));
    }catch(e){connection={ok:false,error:e instanceof ImageGenError?e.message:'Could not check ComfyUI.'};}
    return {settings:s,connection,installed,system,busy:lock.holder(),averages:averages(),models:Object.fromEntries(modelIds.map(id=>[id,{label:models[id].label,use:models[id].use}]))};
  }
  /** Install or remove one known model file, only on the user's confirmed request. */
  async function manageModel(id,action,body){
    if(action==='cancel')return installer.cancel(id);
    if(body?.confirm!==true)throw err(409,action==='install'?'Confirm the download first.':'Confirm the delete first.','confirm_required');
    if(action==='delete'&&lock.holder())throw err(409,'Something heavy is running. Delete the file after it finishes.','busy');
    const lists=await client().folderLists();
    return action==='install'?installer.install(id,lists):installer.remove(id,lists);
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
    let width,height;
    try{[width,height]=dimensions(quality,project.format,kind,body.shape??'auto');}catch(e){throw err(400,e.message);}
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
    let width,height;
    try{[width,height]=dimensions(quality,project.format,kind,body.shape??'auto');}catch(e){throw err(400,e.message);}
    return {scene,project,item:{sceneId:scene.id,requirementId:null,name:null,model,kind,quality,positive,negative,count,seed,width,height,transparent:body.transparent===undefined?kind!=='background':!!body.transparent,...sampling}};
  }

  // ---- the project's asset list: batch planning ----
  const hasImages=r=>!!r.chosen_asset_id||!!get("SELECT id FROM imagegen_results WHERE requirement_id=? AND state!='discarded'",r.id);
  function requirementPrompt(r,model,project){
    const link=get('SELECT position FROM creative_links WHERE scene_id=?',r.scenes[0]);
    const plan=get('SELECT * FROM creative_plans WHERE project_id=?',r.project_id);
    const draft=plan?.draft?JSON.parse(plan.draft):null;
    const config=plan?.config?JSON.parse(plan.config):{};
    const shot=link&&draft?.scenes[link.position];
    const built=buildPrompts(model,{kind:r.kind,environment:r.description||r.name,object:r.description||r.name,art:shot?.art??'',shot:'',
      characters:r.kind==='character'?[{name:r.name,description:r.description||r.name}]:[],style:config.style??''});
    return {positive:r.prompt??built.positive,negative:r.negative??built.negative};
  }
  function itemFor(r,{quality,count,project,s,transparent}){
    const model=r.model??s.roleDefaults[r.kind];
    const scenes=all('SELECT id FROM scenes WHERE project_id=? ORDER BY created,rowid',project.id).map(x=>x.id);
    const sceneId=r.scenes.find(id=>scenes.includes(id))??scenes[0];
    if(!sceneId)throw err(409,'Add a scene first. Generated images are saved to a scene.','no_scene');
    const [width,height]=dimensions(quality,project.format,r.kind);
    return {sceneId,requirementId:r.id,name:r.name,model,kind:r.kind,quality,count,transparent:transparent??r.kind!=='background',seed:randomInt(1,2**32),width,height,
      ...requirementPrompt(r,model,project),...checkSampling(s.models[model],models[model].label)};
  }
  /** What a batch would generate: items grouped by model (so each ~7 GB checkpoint loads once), the image count and a measured time estimate. */
  function planBatch(projectId,body){
    const project=get('SELECT * FROM projects WHERE id=?',projectId);
    if(!project)throw err(404,'Project not found.');
    if(!requirements)throw err(501,'The asset list is not available.');
    const s=settings();
    const quality=body.quality===undefined?s.quality:body.quality;
    if(!qualities.includes(quality))throw err(400,'Choose Draft or High quality.');
    const count=body.count===undefined?1:number(body.count,1,3,'Candidates per asset',true);
    const rows=requirements.list().filter(r=>r.project_id===projectId);
    let chosen;
    if(body.scope==='selected'){
      if(!Array.isArray(body.requirementIds)||!body.requirementIds.length||body.requirementIds.length>40)throw err(400,'Choose which assets to generate.');
      chosen=body.requirementIds.map(id=>rows.find(r=>r.id===id)??(()=>{throw err(404,'Asset not found.');})());
    }else if(body.scope==='scene'){
      if(typeof body.sceneId!=='string')throw err(400,'Choose a scene.');
      chosen=rows.filter(r=>r.scenes.includes(body.sceneId)&&!hasImages(r)&&(r.required||body.includeOptional===true));
    }else if(body.scope==='missing'||body.scope===undefined){
      chosen=rows.filter(r=>!hasImages(r)&&(r.required||body.includeOptional===true));
    }else throw err(400,'Choose selected, scene or missing assets.');
    if(!chosen.length)throw err(409,'Nothing to generate: every asset already has images.','nothing');
    const items=chosen.map(r=>itemFor(r,{quality,count,project,s,transparent:body.transparent===undefined?undefined:!!body.transparent})).sort((a,b)=>modelIds.indexOf(a.model)-modelIds.indexOf(b.model));
    const byModel={};for(const i of items)byModel[i.model]=(byModel[i.model]??0)+i.count;
    const avg=averages();
    const known=Object.keys(byModel).every(m=>avg[`${m}:${quality}`]!==undefined);
    const estimateSeconds=known?Object.entries(byModel).reduce((sum,[m,n])=>sum+n*avg[`${m}:${quality}`],0):null;
    return {items,images:items.reduce((n,i)=>n+i.count,0),byModel,swaps:Math.max(0,Object.keys(byModel).length-1),estimateSeconds,quality,
      assets:items.map(i=>({requirementId:i.requirementId,name:i.name,kind:i.kind,model:i.model,count:i.count}))};
  }

  function setProgress(job,total,done,stage){
    run('UPDATE jobs SET done=?,total=?,stage=?,updated=? WHERE id=?',done,total,stage,Date.now(),job);lock.beat(job);publish();
  }
  async function saveImage({job,item,index,promptId,bytes,seconds,version}){
    let info;
    try{info=validatePng(bytes,{expect:{width:item.width,height:item.height}});}
    catch(e){if(e instanceof ImageError)throw err(502,`ComfyUI returned an image that failed validation: ${e.message}`,'bad_image');throw e;}
    const {scene}=projectOf(item.sceneId);
    const key=randomUUID(),file=join(media,key),staged=file+'.part';
    const fd=await open(staged,'wx',0o600);
    try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
    await rename(staged,file);
    const seed=item.seed+index,label=models[item.model].label;
    const meta={model:item.model,label,kind:item.kind,quality:item.quality,seed,width:info.width,height:info.height,steps:item.steps,cfg:item.cfg,
      sampler:item.sampler,scheduler:item.scheduler,positive:item.positive,negative:item.negative,seconds,promptId,comfyVersion:version,alpha:info.alpha,
      name:item.name,...(item.sequenceKey?{sequenceKey:item.sequenceKey,needsAlpha:item.transparent}:{}),flags:item.kind==='character'&&!info.alpha?['Has a background (not transparent)']:[],
      rights:`Generated locally with ${label}. Check the model license before publishing.`};
    try{
      tx(()=>{
        const now=Date.now();
        run('INSERT INTO assets VALUES (?,?,?,?,?,?)',key,scene.id,`${item.name??label} ${info.width}×${info.height} seed ${seed}.png`,'image/png',bytes.length,now);
        run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,?)",
          key,job,scene.id,scene.project_id,JSON.stringify(meta),now,item.requirementId);
        run('UPDATE projects SET updated=? WHERE id=?',now,scene.project_id);
        if(item.requirementId)requirements?.setError(item.requirementId,null);
      });
    }catch(e){await rm(file,{force:true}).catch(()=>{});throw e;}
    // Characters and objects are made on a plain backdrop; by default a transparent copy is made right away. The original is kept.
    if(!item.sequenceKey&&item.transparent&&item.kind!=='background'&&!info.alpha){
      try{await removeBackground(key);}
      catch(e){
        if(!(e instanceof ImageGenError))throw e;
        const row=get('SELECT meta FROM imagegen_results WHERE id=?',key),m=JSON.parse(row.meta);
        run('UPDATE imagegen_results SET meta=? WHERE id=?',JSON.stringify({...m,flags:[...m.flags.filter(f=>!/Has a background/.test(f)),'Background could not be removed automatically']}),key);
      }
    }
    return key;
  }
  // Failures of one image (a bad render, a rejected workflow) are recorded on that asset and the batch carries on.
  // Losing the connection, cancelling or shutting down always stops the whole batch.
  const itemFailure=e=>e instanceof ImageError||(e instanceof ImageGenError&&['failed','no_image','bad_image','job_lost','image_gone','rejected'].includes(e.code));

  async function runJob(job,req,{resume=null,comfy=client(),version='unknown'}={}){
    const controller=new AbortController(),task={controller,promise:null,promptId:null};
    active.set(job,task);
    const clientId=get('SELECT client_id FROM imagegen_jobs WHERE job_id=?',job).client_id;
    // One flat list of images: each asset in turn, its candidates one after another.
    const tasks=req.items.flatMap(item=>Array.from({length:item.count},(_,c)=>({item,c})));
    const total=tasks.reduce((n,x)=>n+x.item.steps,0);
    const beat=setInterval(()=>lock.beat(job),15_000);
    let saved=0;const failures=[];
    task.promise=(async()=>{
      try{
        let offset=tasks.slice(0,resume?.index??0).reduce((n,x)=>n+x.item.steps,0);
        for(let i=resume?.index??0;i<tasks.length;i++){
          controller.signal.throwIfAborted();
          const {item,c}=tasks[i];
          const resumed=!!(resume&&i===resume.index);
          const promptId=resumed?resume.promptId:randomUUID();
          task.promptId=promptId;
          run('UPDATE imagegen_jobs SET current_index=?,prompt_id=? WHERE job_id=?',i,promptId,job);
          const label=`Image ${i+1} of ${tasks.length} · ${item.name?item.name+' · ':''}${models[item.model].label}`;
          const started=Date.now();
          try{
            // The progress channel opens first so no early step is missed; it follows this one image.
            const listener=comfy.listen({promptId,clientId,onProgress:(value,max)=>
              setProgress(job,total,offset+Math.min(item.steps,Math.round(value/max*item.steps)),`${label} · step ${value} of ${max}`)});
            let outcome;
            try{
              await listener.opened;
              if(!resumed){
                let reference=null,pose=null;
                if(item.reference){
                  setProgress(job,total,offset,label+' · preparing local reference');
                  const {asset,mime,...options}=item.reference;
                  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
                  const filename=await comfy.uploadReference(await readFile(join(media,asset)),mime,'wanderer-ref-'+promptId+'.'+ext,controller.signal);
                  reference={...options,filename};
                }
                if(item.pose){
                  const {asset,mime,...options}=item.pose;
                  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
                  setProgress(job,total,offset,label+' · preparing pose guide');
                  pose={...options,filename:await comfy.uploadReference(await readFile(join(media,asset)),mime,'wanderer-pose-'+promptId+'.'+ext,controller.signal)};
                }
                const workflow=buildWorkflow({checkpoint:item.checkpoint,positive:item.positive,negative:item.negative,width:item.width,height:item.height,
                  seed:item.seed+c,steps:item.steps,cfg:item.cfg,sampler:item.sampler,scheduler:item.scheduler,reference,pose});
                setProgress(job,total,offset,`${label} · queued in ComfyUI`);
                await submitSafely({comfy,workflow,promptId,clientId,signal:controller.signal});
              }
              setProgress(job,total,offset,`${label} · sampling`);
              outcome=await watchSafely({comfy,promptId,clientId,signal:controller.signal,listener});
            }finally{listener.close();}
            if(outcome.status==='cancelled')throw controller.signal.reason??err(409,'The image was cancelled in ComfyUI.','cancelled');
            if(outcome.status!=='completed')throw err(502,`ComfyUI could not generate the image${outcome.error?`: ${String(outcome.error).slice(0,160)}`:'.'}`,'failed');
            setProgress(job,total,offset+item.steps,`${label} · saving`);
            const {images,error}=await comfy.result(promptId);
            if(!images.length)throw err(502,error?`ComfyUI reported an error: ${String(error).slice(0,160)}`:'ComfyUI finished without an image.','no_image');
            // PreviewImage output lives in ComfyUI's temp folder, so it is fetched and persisted right away.
            const bytes=await comfy.fetchImage(images[0]);
            await saveImage({job,item,index:c,promptId,bytes,seconds:Math.round((Date.now()-started)/1000),version});
            saved++;
          }catch(e){
            if(!itemFailure(e)||controller.signal.aborted||closing)throw e;
            failures.push({name:item.name,message:e.message});
            if(item.requirementId)requirements?.setError(item.requirementId,e.message);
          }
          offset+=item.steps;
          if(resumed)break;
        }
        if(!saved&&failures.length)throw err(502,failures[0].message,'failed');
        const now=Date.now();
        const note=failures.length?`${saved} saved, ${failures.length} failed: ${failures.slice(0,2).map(f=>`${f.name??'image'} (${f.message})`).join('; ')}`:
          resume&&saved<tasks.length?`Resumed after a restart. ${saved} of ${tasks.length} images were saved; start again for the rest.`:null;
        tx(()=>{
          run("UPDATE jobs SET state='completed',stage='Saved',done=total,updated=?,detail=? WHERE id=?",now,note,job);
          notice(job,'Local images ready',`${saved} image${saved===1?'':'s'} saved as drafts${failures.length?`, ${failures.length} failed`:''}. Choose the ones to keep.`);
        });
      }catch(e){
        if(closing)return; // graceful shutdown: leave the job running so it can be reattached on restart
        const stopped=controller.signal.aborted;
        let detail=stopped?(saved?`Cancelled. ${saved} image${saved===1?'':'s'} already saved ${saved===1?'was':'were'} kept.`:'Cancelled. Nothing was changed.'):
          e instanceof ImageGenError||e instanceof ImageError?e.message:`Image generation failed unexpectedly (${String(e?.message??e).slice(0,140)}). Nothing was replaced.`;
        if(!stopped&&!(e instanceof ImageGenError||e instanceof ImageError))console.error('[imagegen] unexpected failure:',e);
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

  /** Common start for one image or a whole batch: checks ComfyUI and the models, takes the heavy-job lock, records the job and runs it. */
  async function startJob(items,{name}){
    const comfy=client();
    let health,found;
    try{health=await comfy.health();found=await comfy.checkpoints();}
    catch(e){throw e instanceof ImageGenError?e:err(503,'ComfyUI is not reachable.','unreachable');}
    const extras=items.some(item=>item.reference||item.pose)?await comfy.extras():null;
    for(const item of items){
      if(item.reference){
        if(!extras?.referenceNodes||!extras.ipadapterModel||!extras.clipVision)throw err(409,'A referenced image needs the IP-Adapter Advanced nodes and matching SDXL ViT-H models. No unconditioned generation was started.','missing_reference_nodes');
        Object.assign(item.reference,{adapter:extras.ipadapterModel,clip:extras.clipVision});
      }
      if(item.pose){
        if(!extras?.poseGraph||!extras.poseModel||item.pose.detect&&!extras.poseNode)throw err(409,'Pose guidance needs an installed SDXL OpenPose ControlNet, and the OpenPose preprocessor if using a photo. No unconditioned job was started.','missing_pose_nodes');
        item.pose.model=extras.poseModel;
      }
      item.checkpoint=found[item.model];
      if(!item.checkpoint)throw err(409,`${models[item.model].label} is not installed in ComfyUI. Wanderer never downloads models automatically.`,'no_model');
    }
    if(get("SELECT job_id FROM imagegen_jobs j JOIN jobs x ON x.id=j.job_id WHERE x.state='running'"))
      throw err(409,'Images are already being generated. Wait for them to finish or cancel.','busy');
    const sceneId=items[0].sceneId;
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",sceneId))throw err(409,'This scene already has an active media job.','busy');
    const job=randomUUID();
    if(!lock.acquire('imagegen',job)){
      const who=lock.holder();
      throw err(409,who?.kind==='export'?'A video render is running. Image generation waits so the Mac is not overloaded.':'Another heavy job is running. Try again when it finishes.','busy');
    }
    const total=items.reduce((n,i)=>n+i.count*i.steps,0);
    try{
      tx(()=>{
        run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,sceneId,name,'running','Starting ComfyUI job',0,total,Date.now(),Date.now(),null);
        run('INSERT INTO imagegen_jobs VALUES (?,?,0,NULL,?)',job,JSON.stringify({items}),randomUUID());
      });
    }catch(e){lock.release(job);throw e;}
    publish();
    void runJob(job,{items},{comfy,version:health.version});
    return {id:job};
  }
  async function generate(sceneId,body){
    const {item}=parse(sceneId,body);
    const started=await startJob([item],{name:`Local image · ${models[item.model].label}`});
    return {...started,seed:item.seed};
  }
  /** Generate several assets in one job. More than three images needs an explicit confirmation (it keeps the Mac busy for a long time). */
  async function batch(projectId,body){
    const plan=planBatch(projectId,body);
    if(plan.images>3&&body.confirm!==true)
      throw err(409,`This will generate ${plan.images} images${plan.estimateSeconds?` (about ${Math.max(1,Math.round(plan.estimateSeconds/60))} minutes)`:''} and keep this Mac busy. Confirm to continue.`,'confirm_required');
    const started=await startJob(plan.items,{name:`Local images · ${plan.assets.length} asset${plan.assets.length===1?'':'s'}`});
    return {...started,images:plan.images,estimateSeconds:plan.estimateSeconds};
  }

  async function generateSequences(project,rows,{confirm=false}={}){
    if(!rows.length)throw err(409,'No missing frames match this selection.','nothing');
    if(rows.length>120)throw err(409,'Generate up to 120 selected images at a time. Choose a smaller scope.','scope_size');
    if(rows.length>3&&!confirm)throw err(409,'Confirm before generating '+rows.length+' images locally.','confirm_required');
    const s=settings(),quality=s.quality;
    const items=rows.map(row=>{
      const kind=['character','expression','face','mouth'].includes(row.role)?'character':row.role==='object'?'object':'background';
      const model=s.roleDefaults[kind];
      const assetRefs=row.refs.map(id=>get(`SELECT a.id,a.mime,a.bytes FROM library_entries l JOIN assets a ON a.id=l.asset_id
        WHERE l.id=? AND l.approved IS NOT NULL`,id));
      if(row.refs.length&&(!assetRefs.every(x=>x&&['image/png','image/jpeg','image/webp'].includes(x.mime)&&x.bytes<=16*1024*1024)))
        throw err(409,'An approved visual reference is missing or incompatible.','reference_missing');
      const reference=assetRefs[0]?{asset:assetRefs[0].id,mime:assetRefs[0].mime,weight:.65}:null;
      const [width,height]=dimensions(quality,project.format,kind);
      const positive=(row.alpha?'Single isolated subject on a uniform untextured backdrop, clean edges. ':'')+row.prompt;
      if(positive.length>4000||row.negative.length>4000)throw err(400,'Shorten the identity or visual guidance to fit the local model prompt limit.');
      return {sceneId:row.sceneId,requirementId:null,sequenceKey:row.fingerprint,name:row.name,model,quality,kind,positive,negative:row.negative,
        width,height,seed:randomInt(1,2**32),transparent:row.alpha,count:1,reference,pose:row.pose??null,...checkSampling(s.models[model],models[model].label)};
    }).sort((a,b)=>modelIds.indexOf(a.model)-modelIds.indexOf(b.model));
    return startJob(items,{name:'Sequence visuals · '+items.length+' images'});
  }

  async function segmentFrame(bytes,signal){
    const comfy=client(),extras=await comfy.extras();
    if(!extras.matteGraph||!extras.bgRemovalModel)throw err(409,'Install a compatible ComfyUI background-removal model and its nodes, or import a transparent PNG.','missing_matte_nodes');
    const promptId=randomUUID(),clientId=randomUUID();
    const filename=await comfy.uploadReference(bytes,'image/png','wanderer-ref-'+promptId+'.png',signal);
    const workflow={
      1:{class_type:'LoadImage',inputs:{image:filename}},
      2:{class_type:'LoadBackgroundRemovalModel',inputs:{bg_removal_name:extras.bgRemovalModel}},
      3:{class_type:'RemoveBackground',inputs:{image:['1',0],bg_removal_model:['2',0]}},
      4:{class_type:'MaskToImage',inputs:{mask:['3',0]}},
      5:{class_type:'PreviewImage',inputs:{images:['4',0]}},
    };
    const listener=comfy.listen({promptId,clientId,onProgress:()=>{}});
    try{
      await listener.opened;signal.throwIfAborted();
      await submitSafely({comfy,workflow,promptId,clientId,signal});
      const outcome=await watchSafely({comfy,promptId,clientId,signal,listener});
      if(outcome.status!=='completed')throw err(502,'ComfyUI did not complete background removal.','matte_failed');
      const {images}=await comfy.result(promptId);
      if(!images.length)throw err(502,'ComfyUI did not return a subject mask.','no_mask');
      return await comfy.fetchImage(images[0]);
    }finally{listener.close();}
  }

  /** Restart recovery: reattach to a job ComfyUI is still running (or already finished); otherwise mark it interrupted. */
  async function recover(){
    lock.releaseKind('imagegen');
    const rows=all("SELECT j.job_id,j.request,j.current_index,j.prompt_id FROM imagegen_jobs j JOIN jobs x ON x.id=j.job_id WHERE x.state='running'");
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
          void runJob(row.job_id,JSON.parse(row.request),{resume:{index:row.current_index,promptId:row.prompt_id},comfy:client(),version:health.version});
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
      const before=get('SELECT asset_id FROM scenes WHERE id=?',r.scene_id)?.asset_id??null;
      const meta=JSON.parse(r.meta);
      // Remember what the scene showed before, so "Stop using" can put it back.
      if(before!==r.id)run('UPDATE imagegen_results SET meta=? WHERE id=?',JSON.stringify({...meta,previousAssetId:before}),r.id);
      if(before&&before!==r.id)run("UPDATE imagegen_results SET state='candidate' WHERE id=? AND state='used'",before);
      run('UPDATE scenes SET asset_id=? WHERE id=?',r.id,r.scene_id);
      run("UPDATE imagegen_results SET state='used' WHERE id=?",r.id);
      run('UPDATE projects SET updated=? WHERE id=?',Date.now(),r.project_id);
    });
    publish();return {id:r.id};
  }
  /** Stops using an image as the scene picture. The scene goes back to what it showed before, or to no picture. The image is kept. */
  function unuse(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state='used'",resultId);
    if(!r)throw err(404,'This image is not the scene picture.');
    const meta=JSON.parse(r.meta);
    tx(()=>{
      const prev=meta.previousAssetId&&get('SELECT id FROM assets WHERE id=?',meta.previousAssetId)?meta.previousAssetId:null;
      if(get('SELECT id FROM scenes WHERE id=? AND asset_id=?',r.scene_id,r.id))run('UPDATE scenes SET asset_id=? WHERE id=?',prev,r.scene_id);
      if(prev)run("UPDATE imagegen_results SET state='used' WHERE id=? AND state='candidate'",prev);
      run("UPDATE imagegen_results SET state='candidate' WHERE id=?",r.id);
      run('UPDATE projects SET updated=? WHERE id=?',Date.now(),r.project_id);
    });
    publish();return {id:r.id};
  }
  /** A transparent copy of a generated image. The original stays; the copy is a new draft on the same asset. */
  async function removeBackground(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!r)throw err(404,'Generated image not found.');
    const meta=JSON.parse(r.meta);
    if(meta.alpha)throw err(409,'This image already has a transparent background.');
    const existing=all("SELECT id,meta FROM imagegen_results WHERE scene_id=? AND state!='discarded'",r.scene_id).find(x=>JSON.parse(x.meta).matteOf===r.id);
    if(existing)return {id:existing.id,reused:true};
    let result;
    try{result=matte(await readFile(join(media,r.id)));}
    catch(e){if(e instanceof ImageError)throw err(422,e.message,'matte');throw e;}
    const key=randomUUID(),file=join(media,key),staged=file+'.part';
    const fd=await open(staged,'wx',0o600);
    try{await fd.writeFile(result.png);await fd.sync();}finally{await fd.close();}
    await rename(staged,file);
    const next={...meta,alpha:true,flags:[],matteOf:r.id,seconds:0,rights:meta.rights};
    try{
      tx(()=>{
        const now=Date.now(),asset=get('SELECT name FROM assets WHERE id=?',r.id);
        run('INSERT INTO assets VALUES (?,?,?,?,?,?)',key,r.scene_id,`${(asset?.name??'image').replace(/\.png$/,'')} no background.png`,'image/png',result.png.length,now);
        run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,?)",
          key,r.job_id,r.scene_id,r.project_id,JSON.stringify(next),now,r.requirement_id??null);
      });
    }catch(e){await rm(file,{force:true}).catch(()=>{});throw e;}
    publish();return {id:key,removed:Math.round(result.removed*100)};
  }
  function discard(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!r)throw err(404,'Generated image not found.');
    if(get('SELECT id FROM scenes WHERE asset_id=?',r.id))throw err(409,'This image is the scene’s current picture. Use another picture first.');
    run("UPDATE imagegen_results SET state='discarded' WHERE id=?",r.id);
    publish();return {id:r.id};
  }
  return {status,manageModel,saveSettings,settings,prompt,generate,generateSequences,segmentFrame,batch,planBatch,recover,use,unuse,discard,removeBackground,results,jobIds,
    cancel(id){const t=active.get(id);if(!t)return false;t.controller.abort(err(409,'Cancelled.','cancelled'));return true;},
    async close(){closing=true;await installer.close();const tasks=[...active.values()];for(const t of tasks)t.controller.abort();await Promise.allSettled(tasks.map(t=>t.promise));},
  };
}
