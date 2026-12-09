import {formatCheckpointPrompt,promptBudgetEvidence} from '../sequence/visual-spec.mjs';
import {renderingStyleRegistryVersion,renderingStyleByName} from '../../shared/rendering-styles.ts';
import {compileReferencePrompt} from '../../shared/reference-prompt.ts';
import {compileImagePrompt,migrateVisualConfig,generationPreset,stableSeed,chooseGenerationMethod,chooseFullFrameMethod,selectShotReference,shotReferenceConditioning,renderingStyles} from '../../shared/image-generation-v2.ts';
import {routeCheckpoint} from './registry.mjs';
import {inspectArtwork} from './inspection.mjs';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { open, rename, rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { createComfyClient, ImageGenError, loopbackUrl } from './comfyui.mjs';
import { validatePng, ImageError } from './png.mjs';
import { removeBackground as matte } from './matte.mjs';
import {macSubjectMask} from './subject-mask.mjs';
import {eraseCutout} from './erase-mask.mjs';
import {describeFrame} from '../sequence/prepare.mjs';
import { setupFor } from './setup.mjs';
import { createInstaller } from './installer.mjs';
import { readFile } from 'node:fs/promises';
import { buildWorkflow, dimensions, modelIds, models, samplers, schedulers } from './workflow.mjs';

const kinds=['background','character','object'];
const qualities=['draft','standard','high'];
const pause=(ms,signal)=>new Promise((ok,fail)=>{
  if(signal?.aborted)return fail(signal.reason);
  const t=setTimeout(ok,ms);
  signal?.addEventListener('abort',()=>{clearTimeout(t);fail(signal.reason);},{once:true});
});
const defaultSettings=()=>({
  url:'http://127.0.0.1:8188',quality:'draft',
  roleDefaults:{background:'sdxl',character:'animagine',object:'sdxl'},explicitRoleDefaults:[],customStyles:{},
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
 * Local image generation through the user's own ComfyUI (compatible SDXL checkpoints).
 * One generation at a time, shared with video rendering through the heavy-job lock. Results are saved as drafts;
 * nothing replaces a scene picture or enters the library until the user chooses it.
 */
export function createImageGen({store,media,publish,lock,requirements=null,exporter=null,clientOptions={},recoverTimeoutMs=3000,progressMs=750}){
  const installer=createInstaller({publish});
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS imagegen_settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imagegen_jobs (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), request TEXT NOT NULL, current_index INTEGER NOT NULL DEFAULT 0,
      prompt_id TEXT, client_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS imagegen_inspections (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, signature TEXT NOT NULL, items TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS imagegen_job_retries (parent_id TEXT PRIMARY KEY, retry_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imagegen_image_tasks (job_id TEXT NOT NULL, task_index INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, result_id TEXT, error TEXT, PRIMARY KEY(job_id,task_index));
    CREATE TABLE IF NOT EXISTS imagegen_dispatch_evidence (prompt_id TEXT PRIMARY KEY,job_id TEXT NOT NULL,task_index INTEGER NOT NULL,workflow TEXT NOT NULL,created INTEGER NOT NULL,accepted INTEGER);
    CREATE TABLE IF NOT EXISTS imagegen_unresolved (job_id TEXT PRIMARY KEY, prompt_id TEXT NOT NULL, since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS imagegen_results (
      id TEXT PRIMARY KEY REFERENCES assets(id), job_id TEXT NOT NULL, scene_id TEXT NOT NULL, project_id TEXT NOT NULL,
      state TEXT NOT NULL, meta TEXT NOT NULL, created INTEGER NOT NULL
    );
  `);
  // Results can belong to a requirement in the project's asset list (added after the first release; idempotent).
  if(!all('PRAGMA table_info(imagegen_results)').some(c=>c.name==='requirement_id'))store.exec('ALTER TABLE imagegen_results ADD COLUMN requirement_id TEXT');
  // How often a retry changed the seed. Retries recorded before this column always changed it.
  if(!all('PRAGMA table_info(imagegen_image_tasks)').some(c=>c.name==='reseeds'))store.exec('ALTER TABLE imagegen_image_tasks ADD COLUMN reseeds INTEGER NOT NULL DEFAULT 0; UPDATE imagegen_image_tasks SET reseeds=attempts');
  const active=new Map();
  let closing=false;
  // How long an unknown ComfyUI outcome may hold the heavy-job lock before Wanderer gives it back, with a notice.
  const unresolvedMs=clientOptions.unresolvedMs??120_000;
  const jobIds=()=>new Set(all('SELECT job_id FROM imagegen_jobs').map(x=>x.job_id));
  const settings=()=>{
    const stored=get('SELECT data FROM imagegen_settings WHERE id=1');
    const base=defaultSettings();
    if(!stored)return base;
    try{const s=JSON.parse(stored.data);return {...base,...s,explicitRoleDefaults:s.explicitRoleDefaults??Object.keys(base.roleDefaults).filter(k=>s.roleDefaults?.[k]&&s.roleDefaults[k]!==base.roleDefaults[k]),roleDefaults:{...base.roleDefaults,...s.roleDefaults},models:Object.fromEntries(modelIds.map(id=>[id,{...base.models[id],...s.models?.[id]}]))};}
    catch{return base;}
  };
  const client=(extra={})=>createComfyClient({baseUrl:settings().url,...clientOptions,...extra});
  const projectOf=sceneId=>{
    const s=get('SELECT * FROM scenes WHERE id=?',sceneId);
    if(!s)throw err(404,'Scene not found.');
    return {scene:s,project:get('SELECT * FROM projects WHERE id=?',s.project_id)};
  };
  const notice=(job,title,detail)=>run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),job,title,detail,Date.now());
  const decodeResult=r=>({...r,meta:JSON.parse(r.meta)});
  const results=()=>all("SELECT * FROM imagegen_results WHERE state!='discarded' ORDER BY created DESC LIMIT 300").map(decodeResult);
  // Every candidate of one project's references. The newest-300 list above is shared by all projects and would hide older ones.
  const referenceResults=projectId=>all("SELECT * FROM imagegen_results WHERE project_id=? AND requirement_id IS NOT NULL AND state!='discarded' ORDER BY created DESC",projectId).map(decodeResult);
  // The app state is reloaded on every change, so it omits the bulky provenance fields. Sequence details still carry them.
  const stateResults=()=>results().map(r=>{const {dispatchedWorkflow,compiler,visualContext,referenceSelection,...meta}=r.meta;return {...r,meta};});

  // Each candidate has its own seed. A retry changes it only after a rejected picture (see reseeds).
  const seedFor=(item,candidate,reseeds=0)=>(item.seed+candidate+reseeds*item.count)>>>0;
  /** Seeds already spent on each reference ('r:' id) or frame ('s:' fingerprint), including discarded and failed attempts. */
  function seedHistory(projectId){
    const spent=new Map();
    const add=(key,seed)=>{if(!spent.has(key))spent.set(key,new Set());spent.get(key).add(seed);};
    const keyFor=(requirementId,sequenceKey)=>requirementId?'r:'+requirementId:sequenceKey?'s:'+sequenceKey:null;
    for(const row of all('SELECT meta,requirement_id FROM imagegen_results WHERE project_id=?',projectId)){
      const meta=JSON.parse(row.meta),key=keyFor(row.requirement_id,meta.sequenceKey);
      if(key&&Number.isFinite(meta.seed))add(key,meta.seed);
    }
    for(const job of all('SELECT r.job_id,r.request FROM imagegen_jobs r JOIN jobs j ON j.id=r.job_id JOIN scenes s ON s.id=j.scene_id WHERE s.project_id=?',projectId)){
      const reseeds=new Map(all('SELECT task_index,reseeds FROM imagegen_image_tasks WHERE job_id=?',job.job_id).map(t=>[t.task_index,t.reseeds]));
      let index=0;
      for(const item of JSON.parse(job.request).items??[]){
        const key=keyFor(item.requirementId,item.sequenceKey);
        for(let c=0;c<item.count;c++,index++)if(key)for(let a=0;a<=(reseeds.get(index)??0);a++)add(key,seedFor(item,c,a));
      }
    }
    return spent;
  }
  const unusedSeed=(base,spent,count=1)=>{
    let seed=base>>>0;
    while(spent&&Array.from({length:count},(_,i)=>(seed+i)>>>0).some(x=>spent.has(x)))seed=(seed+1)>>>0;
    return seed;
  };

  function averages(){
    const out={};
    for(const r of results().slice(0,60)){
      if(r.meta.matteOf||!Number.isFinite(r.meta.seconds)||r.meta.seconds<=0)continue; // a background-removed copy took no generation time
      const key=`${r.meta.model}:${r.meta.quality}`;
      (out[key]??=[]).push(r.meta.seconds);
    }
    return Object.fromEntries(Object.entries(out).map(([k,v])=>[k,+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(3)]));
  }
  async function status(){
    const s=settings();
    // Keep legacy built-in keys present even when ComfyUI is down or a model is absent.
    let connection,installed={sdxl:null,animagine:null},system=[],registry=[],diskFreeBytes=null,extras=null;
    try{
      const c=client();
      const h=await c.health(),found=await c.checkpoints();
      connection={ok:true,version:h.version,ramFree:h.ramFree,ramTotal:h.ramTotal,device:h.device};
      registry=decorateRegistry(found.registry);Object.assign(installed,Object.fromEntries(registry.filter(r=>r.compatible).map(r=>[r.id,r.filename])));
      const x=extras=await c.extras().catch(()=>null),lists=await c.folderLists();
      const folders=Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,v[0]]));
      if(folders.checkpoints){const disk=await statfs(folders.checkpoints).catch(()=>null);if(disk)diskFreeBytes=disk.bavail*disk.bsize;}
      system=[
        {id:'compatible-checkpoint',label:'Compatible SDXL checkpoint',need:'required',ok:registry.some(r=>r.compatible),detail:'At least one compatible checkpoint is needed; rendering-style compatibility is checked for each request.'},
        {id:'sdxl',label:'Stable Diffusion XL checkpoint',need:'optional · general-purpose recipe',ok:!!found.sdxl,detail:found.sdxl??'Put sd_xl_base_1.0.safetensors in ComfyUI/models/checkpoints.'},
        {id:'animagine',label:'Animagine XL checkpoint',need:'optional · anime recipe',ok:!!found.animagine,detail:found.animagine??'Put animagine-xl-3.1.safetensors in ComfyUI/models/checkpoints.'},
        ...(x?[
          {id:'ipadapter-node',label:'IP-Adapter nodes (ComfyUI_IPAdapter_plus)',need:'optional · character consistency',ok:x.ipadapterNode,detail:x.ipadapterNode?'Loaded.':'Not loaded. Install the custom node in ComfyUI/custom_nodes, then restart ComfyUI.'},
          {id:'ipadapter-model',label:'IP-Adapter model',need:'optional · character consistency',ok:!!x.ipadapterModel,detail:x.ipadapterModel??(x.ipadapterNode?'Put ip-adapter-plus_sdxl_vit-h.safetensors in ComfyUI/models/ipadapter.':'Listed once the IP-Adapter nodes are loaded.')},
          {id:'clip-vision',label:'CLIP Vision model',need:'optional · character consistency',ok:!!x.clipVision,detail:x.clipVision??'Put CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors in ComfyUI/models/clip_vision.'},
          // Cutouts are retired. An installed model is still listed so it can be removed.
          ...(x.bgRemovalModel?[{id:'bg-removal',label:'Background-removal model',need:'not used',ok:true,detail:x.bgRemovalModel+'. Wanderer no longer makes cutouts, so you can delete it.'}]:[]),
        ]:[{id:'extras',label:'Optional add-ons',need:'optional',ok:false,detail:'Could not read ComfyUI’s node list.'}]),
      ];
      system=await Promise.all(system.map(async item=>({...item,setup:item.ok?null:setupFor(item.id,folders),manage:await installer.describe(item.id,lists)})));
    }catch(e){connection={ok:false,error:e instanceof ImageGenError?e.message:'Could not check ComfyUI.'};}
    const item=(label,value,reason)=>({label,state:value===null?'unverified':value?'supported':'unsupported',
      reason:value===null?'The local dependency could not be verified.':value?'Detected in this installation. The selected recipe is checked again before generation.':reason});
    const localProduction=[
      item('Compatible image checkpoint',connection.ok?registry.some(r=>r.compatible):null,'No compatible checkpoint was found.'),
      item('Reference-conditioned artwork',connection.ok&&extras?!!(extras.referenceNodes&&extras.ipadapterModel&&extras.clipVision):null,'Requires IP-Adapter Advanced and matching SDXL ViT-H and CLIP Vision models.'),
      item('OpenPose guide image',connection.ok&&extras?!!(extras.poseGraph&&extras.poseModel):null,'Requires a compatible SDXL pose ControlNet model and nodes.'),
      item('Extract a pose from a photo',connection.ok&&extras?!!(extras.poseGraph&&extras.poseModel&&extras.poseNode):null,'Requires the compatible pose model and a pose preprocessor.'),
      item('Image-to-image',connection.ok&&extras?!!extras.imageToImage:null,'Requires the local image loading, scaling, and VAE encoding nodes.'),
      item('Inpainting',connection.ok&&extras?!!extras.inpaintGraph:null,'Requires the local inpainting graph and a compatible source mask.'),
    ];
    return {settings:s,connection,installed,system,registry,diskFreeBytes,localProduction,capabilities:{interpolation:{available:false,reason:'No evaluated local interpolation backend configured; native keyframe playback remains available.'},separateStyleReference:{available:null,reason:'Checked before dispatch against installed IPAdapterAdvanced style transfer support.'}},imageJobs:all(`SELECT job_id,COUNT(*) AS total,SUM(state='completed') AS completed,SUM(state='failed') AS failed,SUM(state='blocked') AS blocked,SUM(state NOT IN ('completed','failed','blocked')) AS remaining FROM imagegen_image_tasks GROUP BY job_id`),busy:lock.holder(),averages:averages(),models:Object.fromEntries(modelIds.map(id=>[id,{label:models[id].label,use:models[id].use}]))};
  }
  /** Install or remove one known model file, only on the user's confirmed request. */
  async function manageModel(id,action,body){
    if(action==='cancel')return installer.cancel(id);
    if(body?.confirm!==true)throw err(409,action==='install'?'Confirm the download first.':'Confirm the delete first.','confirm_required');
    const token=randomUUID();
    if(!lock.acquire('model-management',token))throw err(409,'Wait for the current media job or model operation to finish.','busy');
    const heart=setInterval(()=>lock.beat(token),10_000);heart.unref();
    const done=()=>{clearInterval(heart);lock.release(token);publish();exporter?.kick?.();};
    let installing=false;
    try{
      const lists=await client().folderLists();
      if(action==='delete')return await installer.remove(id,lists);
      // install() resolves after preflight; keep the media lock until the actual download
      // and its filesystem cleanup have finished.
      const result=await installer.install(id,lists);
      installing=true;
      void Promise.resolve(installer.wait(id)).then(done,done);
      return result;
    }finally{if(!installing)done();}
  }
  async function deleteCheckpoint(body){
    if(body?.confirm!==true)throw err(409,'Confirm moving this installed checkpoint to Trash.','confirm_required');
    const token=randomUUID();
    if(!lock.acquire('model-management',token))throw err(409,'Wait for the current generation or video render before deleting a checkpoint.','busy');
    try{
      const found=await client().checkpoints();
      if(!found.registry.some(r=>r.filename===body.filename))throw err(404,'Choose a discovered checkpoint.');
      return await installer.removeCheckpoint(body.filename,await client().folderLists());
    }finally{lock.release(token);publish();exporter?.kick?.();}
  }
  function saveSettings(body){
    const current=settings();
    const next={...current};
    if(body.url!==undefined)next.url=loopbackUrl(body.url);
    if(body.quality!==undefined){if(!qualities.includes(body.quality))throw err(400,'Choose Draft, Cinematic or High quality.');next.quality=body.quality;}
    if(body.roleDefaults){
      for(const [k,v] of Object.entries(body.roleDefaults)){
        if(v===null&&kinds.includes(k)){
          next.roleDefaults={...next.roleDefaults,[k]:defaultSettings().roleDefaults[k]};
          next.explicitRoleDefaults=next.explicitRoleDefaults.filter(role=>role!==k);
          continue;
        }
        if(!kinds.includes(k)||typeof v!=='string'||v.length>240||(!modelIds.includes(v)&&(!/^[\w .()\/\\-]+\.safetensors$/i.test(v)||v.split(/[\\/]/).includes('..'))))throw err(400,'Choose a compatible SDXL checkpoint.');
        next.roleDefaults={...next.roleDefaults,[k]:v};
        next.explicitRoleDefaults=[...new Set([...next.explicitRoleDefaults,k])];
      }
    }
    if(body.customStyles!==undefined){
      if(!body.customStyles||typeof body.customStyles!=='object'||Array.isArray(body.customStyles)||Object.keys(body.customStyles).length>100)throw err(400,'Invalid custom checkpoint styles.');
      for(const [file,styles] of Object.entries(body.customStyles))if(file.length>240||!Array.isArray(styles)||!styles.length||styles.some(x=>!renderingStyles.includes(x)))throw err(400,'Declare supported rendering styles for each custom SDXL checkpoint.');
      next.customStyles={...body.customStyles};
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

  const decorateRegistry=registry=>(registry??[]).map(r=>({...r,styles:r.custom?(settings().customStyles?.[r.filename]??[]):r.styles}));
  function referenceCompatibility(projectId,id,kind,renderingStyle){
    if(!id)return {ok:false,reason:'No approved reference'};
    const entry=get(`SELECT a.id,a.mime,a.bytes,l.role,r.meta FROM library_entries l JOIN assets a ON a.id=l.asset_id LEFT JOIN imagegen_results r ON r.id=a.id WHERE l.id=? AND l.approved IS NOT NULL`,id);
    const roles=kind==='character'?['Character','Reference sheet','Expression sheet','Action sheet','Other']:kind==='object'?['Object','Reference sheet','Other']:kind==='style'?null:kind==='full-frame'?['Background','Character','Object','Reference sheet','Expression sheet','Action sheet','Other']:['Background','Reference sheet','Other'];
    if(!entry||!['image/png','image/jpeg','image/webp'].includes(entry.mime)||entry.bytes>16*1024*1024||roles&&!roles.includes(entry.role))return {ok:false,reason:'Reference is unavailable or incompatible with this asset role'};
    if(requirements?.staleLibrary(projectId,id))return {ok:false,reason:'Reference is outdated'};
    const meta=entry.meta?JSON.parse(entry.meta):null;
    if(meta?.renderingStyle&&renderingStyle&&meta.renderingStyle!==renderingStyle)return {ok:false,reason:'Reference uses a different rendering style'};
    return {ok:true,entry};
  }
  function resolveFrameReference(projectId,context,primaryId,visual,guided=false){
    const prefs=visual.generation,renderingStyle=visual.renderingStyle;
    let referenceSelection=null;
        const candidates=context.identities.flatMap(identity=>{
          const current=requirements?.referenceFor(projectId,identity.kind,identity.name);
          const ids=[...new Set([...(identity.referenceIds??[]),...(current?.library_id?[current.library_id]:[])])];
          const enabled=identity.kind==='character'?prefs.characterConsistency:identity.kind==='background'?prefs.environmentConsistency:true;
          return (ids.length?ids:[null]).map(id=>{
            const suitability=referenceCompatibility(projectId,id,identity.kind,renderingStyle);
            return {id:id??identity.kind+':'+identity.name,name:identity.name,kind:identity.kind,identityId:identity.id,current:!!id&&id===current?.library_id,enabled:(context.primaryConditioningId?identity.id===context.primaryConditioningId:enabled&&(!guided||primaryId===identity.id)),
              available:suitability.ok,unavailableReason:suitability.reason};
          });
        });
        referenceSelection=selectShotReference(candidates,context.framing,context.focus);
        referenceSelection={...referenceSelection,references:referenceSelection.references.map((r,i)=>candidates[i]?.enabled&&!candidates[i]?.available?{...r,reason:candidates[i].unavailableReason??r.reason}:r)};
        if(guided||context.primaryConditioningId)referenceSelection={...referenceSelection,limitation:'Guided production conditions the primary visible identity. Other identities remain textual guidance.',references:referenceSelection.references.map((r,i)=>candidates[i]?.identityId!==primaryId?{...r,reason:'Not the primary conditioning identity for this state; textual guidance remains'}:r)};

    return {candidates,selection:referenceSelection};
  }
  function projectPolicy(id){
    const row=get('SELECT config,draft,approved FROM creative_plans WHERE project_id=?',id);
    const config=row?JSON.parse(row.config):null;
    const draft=row?.draft?JSON.parse(row.draft):null;
    const visual=migrateVisualConfig(config??{},row?.approved||draft?.artDirection?.approved?draft?.artDirection?.fields:undefined);
    return {config,visual,preset:generationPreset(config?.quality??'Draft',visual.generation)};
  }
  const localAsset=(projectId,id,name)=>{
    const a=get('SELECT a.id,a.mime,a.bytes FROM assets a JOIN scenes s ON s.id=a.scene_id WHERE a.id=? AND s.project_id=?',id,projectId);
    if(!a||!['image/png','image/jpeg','image/webp'].includes(a.mime)||a.bytes>16*1024*1024)throw err(400,'Choose a local '+name+' image from this project (up to 16 MB).');
    return {asset:a.id,mime:a.mime};
  };
  async function resolveItems(items,{found,comfy=client()}={}){
    found??=await comfy.checkpoints();
    const registry=decorateRegistry(found.registry),prefs=settings();
    for(const item of items){
      const {project}=projectOf(item.sceneId),{config,visual,preset}=projectPolicy(project.id);
      if(visual.requiresStyleConfirmation)throw err(409,'Confirm the rendering style in Creative Studio before generating new artwork. Existing artwork is kept.','style_confirmation');
      const picked=(()=>{try{return routeCheckpoint({registry,override:item.modelOverride??(!config?item.model:null),overrideScope:item.sequenceKey?'Frame':'Asset',project:visual.generation.checkpoint,
        style:config?visual.renderingStyle:(item.model==='animagine'?'Anime':'Illustrated'),global:prefs.explicitRoleDefaults.includes(item.kind)?prefs.roleDefaults[item.kind]:null});}catch(e){throw err(409,e.message,'no_model');}})();
      item.model=picked.id;item.label=picked.label;item.checkpoint=picked.filename;item.verifiedCheckpoint=picked.verified;item.routing=picked.reason;
      if(item.requirementId){
        const r=requirements.one(item.requirementId),built=requirementPrompt(r,picked.id,project);
        if(!item.positiveExplicit)item.positive=built.positive;
        if(!item.negativeExplicit)item.negative=built.negative;
        item.compiler=built.compiler;item.identityRevision=r.identityRevision;item.warnings??=[];
        const notes=[built.compiler.omitted.length&&!item.positiveExplicit?'Left out of the prompt: '+built.compiler.omitted.join(', ')+'.':null,
          built.compiler.visibleText?'Lettering in the picture is not guaranteed to be correct. Check it before approval.':null];
        for(const note of notes)if(note&&!item.warnings.includes(note))item.warnings.push(note);
      }
      if(item.recipeSampling){const defaults=settings().models[picked.id]??settings().models.sdxl;item.sampler=defaults.sampler;item.scheduler=defaults.scheduler;}
      item.visualTheme=visual.visualTheme;item.requestedCheckpoint=item.modelOverride??visual.generation.checkpoint??null;
      item.renderingStyle=config?visual.renderingStyle:(item.model==='animagine'?'Anime':'Illustrated');
      if(item.fullFrame&&item.compiler?.resolvedSpecification){
        const formatted=formatCheckpointPrompt(item.positive,{model:picked.id,renderingStyle:item.renderingStyle,explicit:item.positiveExplicit===true,prioritizeSubject:item.fullFrame===true,fragments:item.compiler.resolvedSpecification.fragments});
        item.positive=formatted.positive;item.compiler={...item.compiler,checkpointStrategy:formatted.strategy,budgetEvidence:promptBudgetEvidence(item.positive,item.negative,{checkpoint:item.checkpoint,explicit:item.positiveExplicit===true})};
      }
      item.warnings??=[];if(item.compiler?.budgetEvidence?.overConservativeBudget)item.warnings.push('Explicit prompt exceeds the conservative automatic budget; exact encoder token counts are unverified.');if(picked.warning&&!item.warnings.includes(picked.warning))item.warnings.push(picked.warning);item.inspectionPolicy=visual.generation.inspection?'standard':'technical-only';
      if(item.reference){
        const meta=get('SELECT meta FROM imagegen_results WHERE id=?',item.reference.asset);const ref=meta?JSON.parse(meta.meta):null;
        if(ref?.renderingStyle&&ref.renderingStyle!==item.renderingStyle)throw err(409,'The approved reference uses another rendering style. Choose a compatible reference.','reference_style');
      }
      if(item.source){const prior=get('SELECT meta FROM imagegen_results WHERE id=?',item.source.asset);if(prior&&JSON.parse(prior.meta).renderingStyle&&JSON.parse(prior.meta).renderingStyle!==item.renderingStyle)throw err(409,'The source frame has a different rendering style. Choose another source.','source_style');}
      const inputs={previous:!!item.source||!!item.dependency,reference:!!item.reference,pose:!!item.pose,mask:!!item.source?.mask,continuity:visual.generation.frameContinuity,sourceExplicit:item.sourceExplicit};
      const decision=item.fullFrame?chooseFullFrameMethod({...inputs,change:item.stateChange??'unknown'}):chooseGenerationMethod({...inputs,change:item.change??''});
      item.method=decision.method;
      if(!['image-to-image','expression-guided'].includes(item.method)||item.source)item.dependency=null;
      if(item.source&&!['image-to-image','expression-guided','inpainting'].includes(item.method)){
        if(item.sourceExplicit&&!(item.fullFrame&&item.stateChange==='new-composition')){item.method=item.pose?'pose-guided':'image-to-image';item.denoise??=.45;}
        else {item.source=null;item.compositionReference=null;}
      }
      item.denoise??=decision.denoise;
      if(item.fullFrame){item.continuityDecision={...decision,method:item.method,denoise:item.denoise,change:item.stateChange??'unknown',explicitDenoise:item.denoiseExplicit===true};item.warnings.push(decision.reason);}
      if(!item.source&&!item.dependency&&item.denoise!==1){if(item.denoiseExplicit)throw err(400,'Denoise below 1 needs a source image.');item.denoise=1;}
      if(!item.reference&&!item.requirementId&&['character','background'].includes(item.kind)&&config&&visual.generation[item.kind==='character'?'characterConsistency':'environmentConsistency'])item.warnings.push('No approved compatible identity reference is available; review continuity or generate references first.');
      if(visual.generation.poseGuidance==='auto'&&!item.pose&&/walk|run|gesture/i.test(item.change??''))item.warnings.push('This action benefits from a pose guide. Choose a local guide in frame details; automatic text guidance does not guarantee body pose.');
      item.maxRetries??=config?Math.min(visual.generation.maxRetries,preset.retries):0;
      item.effectiveSettings={style:item.renderingStyle,quality:item.quality,poseGuidance:visual.generation.poseGuidance,
        seedMode:visual.generation.seedMode,frameContinuity:visual.generation.frameContinuity,
        identityConsistency:item.kind==='character'?visual.generation.characterConsistency:item.kind==='background'?visual.generation.environmentConsistency:null,
        inspection:item.inspectionPolicy,retries:item.maxRetries};
    }
    const extras=items.some(i=>i.reference||i.pose||i.source||i.dependency)?await comfy.extras():null;
    for(const item of items){
      if(item.reference){
        if(!extras?.referenceNodes||!extras.ipadapterModel||!extras.clipVision)throw err(409,'Reference conditioning needs IP-Adapter Advanced and matching SDXL ViT-H models. No unconditioned generation was started.','missing_reference_nodes');
        if((item.reference.styleReference||item.reference.styleOnly)&&!extras.separateStyleReference)throw err(409,'Separate style conditioning needs IPAdapterAdvanced with style transfer support. No reference was discarded.','missing_style_nodes');
        Object.assign(item.reference,{adapter:extras.ipadapterModel,clip:extras.clipVision});
      }
      if(item.pose){
        if(!extras?.poseGraph||!extras.poseModel||item.pose.detect&&!extras.poseNode)throw err(409,'Pose guidance needs an SDXL OpenPose ControlNet and the preprocessor for a photo. No unconditioned job was started.','missing_pose_nodes');
        item.pose.model=extras.poseModel;
      }
      if((item.source||item.dependency)&&!(item.source?.mask?extras?.inpaintGraph:extras?.imageToImage))throw err(409,'Install LoadImage, ImageScale and '+(item.source?.mask?'VAEEncodeForInpaint':'VAEEncode')+' nodes for '+item.method+'. No substitute was started.','missing_source_nodes');
    }
    return items;
  }
  /** Prompt text built from the creative plan's scene, environment and cast. No AI request. */
  function prompt(sceneId,body){
    const {scene,project}=projectOf(sceneId);
    const s=settings();
    const kind=kinds.includes(body.kind)?body.kind:'background';
    const model=typeof body.model==='string'?body.model:s.roleDefaults[kind];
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
    const visual=projectPolicy(project.id).visual;
    const text=compileImagePrompt({subject:cast[0]?.description??scene.title,fields:cast[0]?.identity?.fields??{},environment:setting?.description??project.premise??scene.title,
      perspective:shot?.shot??'',style:visual.renderingStyle,theme:visual.visualTheme,kind,tags:model==='animagine'});
    return {model,kind,quality,width,height,...text};
  }

  function parse(sceneId,body){
    const {scene,project}=projectOf(sceneId);
    const s=settings();
    const kind=kinds.includes(body.kind)?body.kind:'background';
    const model=body.model===undefined?s.roleDefaults[kind]:body.model;
    if(typeof model!=='string'||model.length>240||(!modelIds.includes(model)&&(!/^[\w .()\/\\-]+\.safetensors$/i.test(model)||model.split(/[\\/]/).includes('..'))))throw err(400,'Choose a compatible SDXL checkpoint.');
    const policy=projectPolicy(project.id);
    const quality=body.quality===undefined?(policy.config?policy.preset.quality:s.quality):body.quality;
    if(!qualities.includes(quality))throw err(400,'Choose Draft, Cinematic or High quality.');
    const positive=typeof body.positive==='string'?body.positive.trim():'';
    const negative=typeof body.negative==='string'?body.negative.trim():'';
    if(!positive)throw err(400,'Write a positive prompt first.');
    if(positive.length>4000||negative.length>4000)throw err(400,'Prompts can be at most 4000 characters.');
    const count=body.count===undefined?1:number(body.count,1,4,'Image count',true);
    const seed=body.seed===undefined||body.seed===null?randomInt(1,2**32):number(body.seed,0,2**32-1,'Seed',true);
    const sampling=checkSampling({...(s.models[model]??s.models.sdxl),...(policy.config?{steps:policy.preset.steps,cfg:policy.preset.cfg}:{}),...(body.sampling??{})},models[model]?.label??model);
    let width,height;
    try{[width,height]=dimensions(quality,project.format,kind,body.shape??'auto');}catch(e){throw err(400,e.message);}
    return {scene,project,item:{sceneId:scene.id,requirementId:null,name:null,model,modelOverride:body.model??null,kind,quality,positive,negative,count,seed,width,height,transparent:false,...sampling}};
  }

  // ---- the project's asset list: batch planning ----
  const hasImages=r=>!!requirements.referenceFor(r.project_id,r.kind,r.name)||!!get("SELECT id FROM imagegen_results WHERE requirement_id=? AND state!='discarded' AND (json_extract(meta,'$.identityRevision')=? OR (json_extract(meta,'$.identityRevision') IS NULL AND ?=0))",r.identity_source??r.id,(r.identity_source?requirements.one(r.identity_source):r).identityRevision,+r.referenceStale);
  function requirementPrompt(r,model,project){
    const plan=get('SELECT * FROM creative_plans WHERE project_id=?',r.project_id);
    const draft=plan?.draft?JSON.parse(plan.draft):null;
    const visual=projectPolicy(project.id).visual;
    const entries=r.kind==='character'?draft?.characters:r.kind==='background'?draft?.environments:draft?.props;
    const profile=entries?.find(x=>x.name.toLowerCase()===r.name.toLowerCase()),fields=(profile?.identity??profile)?.fields??{};
    const built=compileReferencePrompt({kind:r.kind,name:r.name,description:r.description,fields,style:visual.renderingStyle,theme:visual.visualTheme,tags:model==='animagine'});
    // A hand-written prompt is used as written, apart from a specified ethnicity it does not mention.
    const ethnicity=(fields['Ethnicity and race']??'').split(/[;.\n]/)[0].trim();
    const manual=r.prompt&&ethnicity&&!r.prompt.toLowerCase().includes(ethnicity.toLowerCase())?(ethnicity+', '+r.prompt).slice(0,4000):r.prompt;
    return {positive:manual??built.positive,negative:r.negative??built.negative,compiler:{...built.compiler,omitted:manual?[]:built.omitted,visibleText:built.visibleText}};
  }
  function itemFor(r,{quality,count,project,s,spent}){
    const model=r.model??s.roleDefaults[r.kind];
    const scenes=all('SELECT id FROM scenes WHERE project_id=? ORDER BY created,rowid',project.id).map(x=>x.id);
    const sceneId=r.scenes.find(id=>scenes.includes(id))??scenes[0];
    if(!sceneId)throw err(409,'Add a scene first. Generated images are saved to a scene.','no_scene');
    const policy=projectPolicy(project.id);if(policy.config)quality=policy.preset.quality;
    const [width,height]=dimensions(quality,project.format,r.kind);
    // A manual seed is used exactly, every time. Automatic seeds move past those already spent.
    const manual=policy.visual.generation.seedMode==='manual';
    const seed=manual?policy.visual.generation.seed:unusedSeed(stableSeed(r.key),spent.get('r:'+r.id),count);
    return {sceneId,requirementId:r.id,name:r.name,recipeSampling:true,model,modelOverride:r.model,kind:r.kind,quality,count,transparent:false,seed,seedFixed:manual,width,height,
      ...requirementPrompt(r,model,project),...checkSampling({...s.models[model]??s.models.sdxl,...(policy.config?{steps:policy.preset.steps,cfg:policy.preset.cfg}:{})},models[model]?.label??model)};
  }
  const seedsUsed=(spent,item)=>Array.from({length:item.count},(_,c)=>spent.get('r:'+item.requirementId)?.has(seedFor(item,c))===true);
  /** One-off corrections made while inspecting. They change neither the saved identity nor its approval. */
  function applyOverrides(items,overrides){
    if(overrides===undefined)return;
    if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw err(400,'Invalid prompt corrections.');
    for(const item of items){
      const own=overrides[item.requirementId];
      if(!own)continue;
      for(const key of ['positive','negative'])if(own[key]!==undefined){
        if(typeof own[key]!=='string'||own[key].length>4000||key==='positive'&&!own[key].trim())throw err(400,'Prompts must be text up to 4000 characters, with a positive prompt.');
        item[key]=own[key];item[key+'Explicit']=true;
      }
      if(own.seed!==undefined){item.seed=number(own.seed,0,2**32-1,'Seed',true);item.seedFixed=true;}
      // Settings recorded on an earlier candidate. A model that is no longer installed is refused, never swapped.
      if(own.model!==undefined){
        if(!modelIds.includes(own.model))throw err(400,'That model is not available.');
        item.model=item.modelOverride=own.model;
      }
      for(const key of ['width','height'])if(own[key]!==undefined){
        item[key]=number(own[key],512,1536,'Picture size',true);
        if(item[key]%8)throw err(400,'Picture size must be a multiple of 8.');
      }
      if(own.quality!==undefined&&qualities.includes(own.quality))item.quality=own.quality;
      if(['steps','cfg','sampler','scheduler'].some(key=>own[key]!==undefined)){
        Object.assign(item,checkSampling({steps:own.steps??item.steps,cfg:own.cfg??item.cfg,sampler:own.sampler??item.sampler,scheduler:own.scheduler??item.scheduler},models[item.model]?.label??item.model));
        item.recipeSampling=false;
      }
    }
  }
  /** What a batch would generate: items grouped by model (so each ~7 GB checkpoint loads once), the image count and a measured time estimate. */
  async function planBatch(projectId,body){
    const project=get('SELECT * FROM projects WHERE id=?',projectId);
    if(!project)throw err(404,'Project not found.');
    if(!requirements)throw err(501,'The asset list is not available.');
    const s=settings();
    const quality=body.quality===undefined?s.quality:body.quality;
    if(!qualities.includes(quality))throw err(400,'Choose Draft, Cinematic or High quality.');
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
    chosen=[...new Map(chosen.map(r=>[r.identity_source??r.id,r.identity_source?requirements.one(r.identity_source):r])).values()];
    const spent=seedHistory(projectId);
    const items=chosen.map(r=>itemFor(r,{quality,count,project,s,spent})).sort((a,b)=>modelIds.indexOf(a.model)-modelIds.indexOf(b.model));
    applyOverrides(items,body.overrides);
    const signature=signatureOf(projectId);
    await resolveItems(items);items.sort((a,b)=>a.checkpoint.localeCompare(b.checkpoint));
    if(signature!==signatureOf(projectId))throw err(409,'Production inputs changed during inspection. Inspect again.','recipe_changed');
    for(const item of items)item.seedUsed=seedsUsed(spent,item);
    const byModel={};for(const i of items)byModel[i.model]=(byModel[i.model]??0)+i.count;
    const effectiveQuality=items[0].quality;
    const avg=averages();
    const known=Object.keys(byModel).every(m=>avg[`${m}:${effectiveQuality}`]!==undefined);
    const estimateSeconds=known?Object.entries(byModel).reduce((sum,[m,n])=>sum+n*avg[`${m}:${effectiveQuality}`],0):null;
    // The inspected recipe is kept here, so generation uses exactly what was shown.
    const inspectionId=randomUUID(),now=Date.now();
    run('DELETE FROM imagegen_inspections WHERE created<?',now-86_400_000);
    run('INSERT INTO imagegen_inspections VALUES (?,?,?,?,?)',inspectionId,projectId,signature,JSON.stringify(items),now);
    return {inspectionId,items,images:items.reduce((n,i)=>n+i.count,0),byModel,swaps:Math.max(0,Object.keys(byModel).length-1),estimateSeconds,quality:effectiveQuality,
      assets:items.map(i=>({requirementId:i.requirementId,name:i.name,kind:i.kind,model:i.model,count:i.count}))};
  }

  // Sampling reports every step and each publish makes open windows reload the app state, so step reports are
  // coalesced. Stage changes are always published at once.
  let progressAt=0,progressTimer=null;
  function publishNow(){clearTimeout(progressTimer);progressTimer=null;progressAt=Date.now();publish();}
  function publishStep(){
    const wait=progressAt+progressMs-Date.now();
    if(wait<=0)publishNow();
    else progressTimer??=setTimeout(publishNow,wait).unref();
  }
  function setProgress(job,total,done,stage,step=false){
    run('UPDATE jobs SET done=?,total=?,stage=?,updated=? WHERE id=?',done,total,stage,Date.now(),job);lock.beat(job);
    if(step)publishStep();else publishNow();
  }
  async function saveImage({job,item,seed,promptId,bytes,seconds,version}){
    let info;
    try{info=validatePng(bytes,{expect:{width:item.width,height:item.height}});}
    catch(e){if(e instanceof ImageError)throw err(502,`ComfyUI returned an image that failed validation: ${e.message}`,'bad_image');throw e;}
    const {scene}=projectOf(item.sceneId);
    const duplicate=get("SELECT id FROM imagegen_results WHERE job_id=? AND json_extract(meta,'$.promptId')=?",job,promptId);
    if(duplicate)return duplicate.id;
    const prior=item.source?get('SELECT meta FROM imagegen_results WHERE id=?',item.source.asset):null;
    const previous=item.inspectionPolicy!=='technical-only'&&prior?JSON.parse(prior.meta).inspection:null;
    const inspection=inspectArtwork(bytes,{width:item.width,height:item.height,alpha:item.transparent,previous});
    if(inspection.blocking.length)throw err(502,inspection.blocking.join(' '),'bad_image');
    const key=randomUUID(),file=join(media,key),staged=file+'.part';
    const fd=await open(staged,'wx',0o600);
    try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
    await rename(staged,file);
    const label=item.label??models[item.model]?.label??item.model;
    const evidence=get('SELECT workflow,accepted FROM imagegen_dispatch_evidence WHERE prompt_id=? AND job_id=?',promptId,job);
    const meta={fullFrame:item.fullFrame===true,visualStateId:item.visualStateId??null,visualRequirementFingerprint:item.sequenceKey??null,recipeFingerprint:evidence?.accepted?createHash('sha256').update(evidence.workflow).digest('hex'):null,actualReferenceDependencies:[item.reference,item.reference?.styleReference].filter(r=>r?.asset).map(r=>({libraryId:r.libraryId??null,asset:r.asset})),continuityDecision:item.continuityDecision??null,dispatchedWorkflow:evidence?.accepted?JSON.parse(evidence.workflow):null,dispatchEvidence:evidence?.accepted?'confirmed':evidence?'submission-unconfirmed':'not-recorded',visualTheme:item.visualTheme??null,requestedCheckpoint:item.requestedCheckpoint??null,actualCheckpoint:item.checkpoint,requestedRenderingStyle:item.renderingStyle,effectiveRenderingStyle:item.renderingStyle,renderingStyleRegistryVersion,stylePrompt:renderingStyleByName(item.renderingStyle)?.positive??null,negativeStylePrompt:renderingStyleByName(item.renderingStyle)?.negative??null,referenceSelection:item.referenceSelection??null,visualContext:item.visualContext??null,identityRevision:item.identityRevision,styleRevision:item.styleRevision,referenceDependencies:item.referenceDependencies??null,effectiveSettings:item.effectiveSettings,checkpoint:item.checkpoint,renderingStyle:item.renderingStyle,method:item.method,routing:item.routing,denoise:item.denoise,reference:item.reference,source:item.source,compositionReference:item.compositionReference??null,pose:item.pose,inspectionPolicy:item.inspectionPolicy,compiler:item.compiler,inspection,version:2,model:item.model,label,kind:item.kind,quality:item.quality,seed,width:info.width,height:info.height,steps:item.steps,cfg:item.cfg,
      sampler:item.sampler,scheduler:item.scheduler,positive:item.positive,negative:item.negative,seconds,promptId,comfyVersion:version,alpha:info.alpha,
      name:item.name,...(item.sequenceKey?{sequenceKey:item.sequenceKey,frameBaseKey:item.frameBaseKey,needsAlpha:item.transparent}:{}),
      ...(item.actionId?{actionId:item.actionId,actionFrame:item.actionFrame,actionRequirementId:item.actionRequirementId}:{}),
      flags:[...(item.warnings??[]),...inspection.warnings],
      rights:`Generated locally with ${label}. Check the model license before publishing.`};
    try{
      tx(()=>{
        const now=Date.now();
        run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',key,scene.id,`${item.name??label} ${info.width}×${info.height} seed ${seed}.png`,'image/png',bytes.length,now);
        run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,?)",
          key,job,scene.id,scene.project_id,JSON.stringify(meta),now,item.requirementId);
        run('UPDATE projects SET updated=? WHERE id=?',now,scene.project_id);
        if(item.requirementId)requirements?.setError(item.requirementId,null);
      });
    }catch(e){await rm(file,{force:true}).catch(()=>{});throw e;}
    return key;
  }
  // Failures of one image (a bad render, a rejected workflow) are recorded on that asset and the batch carries on.
  // Losing the connection, cancelling or shutting down always stops the whole batch.
  const itemFailure=e=>e instanceof ImageError||(e instanceof ImageGenError&&['failed','no_image','bad_image','job_lost','image_gone','rejected','stale_recipe'].includes(e.code));

  async function runJob(job,req,{resume=null,comfy=client(),version='unknown'}={}){
    const controller=new AbortController(),task={controller,promise:null,promptId:null};
    active.set(job,task);
    const clientId=get('SELECT client_id FROM imagegen_jobs WHERE job_id=?',job).client_id;
    // One flat list of images: each asset in turn, its candidates one after another.
    const tasks=req.items.flatMap(item=>Array.from({length:item.count},(_,c)=>({item,c})));
    const dependencyIndices=new Map(tasks.flatMap(({item},index)=>item.sequenceKey?[[item.sequenceKey,index]]:[]));
    const total=tasks.reduce((n,x)=>n+x.item.steps,0);
    const beat=setInterval(()=>lock.beat(job),15_000);
    let saved=all("SELECT result_id FROM imagegen_image_tasks WHERE job_id=? AND state='completed'",job).length;const failures=[];
    task.promise=(async()=>{
      try{
        let offset=tasks.slice(0,resume?.index??0).reduce((n,x)=>n+x.item.steps,0);
        for(let i=resume?.index??0;i<tasks.length;i++){
          controller.signal.throwIfAborted();
          const {item:recipe,c}=tasks[i];
          // All new artwork is opaque, including jobs queued while cutouts existed.
          let item={...recipe,transparent:false};
          const prior=get('SELECT * FROM imagegen_image_tasks WHERE job_id=? AND task_index=?',job,i);
          if(prior&&['completed','failed','blocked'].includes(prior.state)){if(prior.state!=='completed')failures.push({name:item.name,message:prior.error});offset+=item.steps;continue;}
          if(item.dependency){
            const sourceIndex=dependencyIndices.get(item.dependency);
            const source=sourceIndex===undefined?null:get(`SELECT a.id,a.mime FROM imagegen_image_tasks t
              JOIN imagegen_results r ON r.id=t.result_id AND r.state!='discarded'
              JOIN assets a ON a.id=r.id WHERE t.job_id=? AND t.task_index=? AND t.state='completed'`,job,sourceIndex);
            if(!source){
              const message='Waiting for the preceding frame. Retry that frame before generating this one.';
              run("UPDATE imagegen_image_tasks SET state='blocked',error=? WHERE job_id=? AND task_index=?",message,job,i);
              failures.push({name:item.name,message});offset+=item.steps;
              run('UPDATE imagegen_jobs SET current_index=?,prompt_id=NULL WHERE job_id=?',i+1,job);
              continue;
            }
            item={...item,source:{asset:source.id,mime:source.mime,provisional:true},compositionReference:{asset:source.id,mime:source.mime,kind:'provisional preceding state'}};
          }
          const resumed=!!(resume&&i===resume.index&&resume.promptId&&prior?.state!=='retry');
          const attempt=prior?.attempts??0,seed=seedFor(item,c,prior?.reseeds??0);
          run("INSERT INTO imagegen_image_tasks (job_id,task_index,state,attempts) VALUES (?,?,'running',?) ON CONFLICT(job_id,task_index) DO UPDATE SET state='running'",job,i,attempt);
          const promptId=resumed?resume.promptId:randomUUID();
          task.promptId=promptId;
          run('UPDATE imagegen_jobs SET current_index=?,prompt_id=? WHERE job_id=?',i,promptId,job);
          const label=`Image ${i+1} of ${tasks.length} · ${item.name?item.name+' · ':''}${item.checkpoint??item.label??models[item.model]?.label??item.model} · ${item.method??'text-to-image'}`;
          const started=Date.now();
          const existing=resumed?get("SELECT id FROM imagegen_results WHERE job_id=? AND json_extract(meta,'$.promptId')=?",job,promptId):null;
          if(existing){run("UPDATE imagegen_image_tasks SET state='completed',result_id=? WHERE job_id=? AND task_index=?",existing.id,job,i);saved++;offset+=item.steps;continue;}
          try{
            // The progress channel opens first so no early step is missed; it follows this one image.
            const listener=comfy.listen({promptId,clientId,onProgress:(value,max)=>
              setProgress(job,total,offset+Math.min(item.steps,Math.round(value/max*item.steps)),`${label} · step ${value} of ${max}`,true)});
            let outcome;
            try{
              await listener.opened;
              if(!resumed){
                assertDispatchCurrent(req,item);
                let reference=null,pose=null,source=null;
                if(item.reference){
                  setProgress(job,total,offset,label+' · preparing local reference');
                  const {asset,mime,...options}=item.reference;
                  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
                  const filename=await comfy.uploadReference(await readFile(join(media,asset)),mime,'wanderer-ref-'+promptId+'.'+ext,controller.signal);
                  reference={...options,filename};
                  if(item.reference.styleReference){const style=item.reference.styleReference,ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[style.mime];
                    reference.styleReference={weight:style.weight,filename:await comfy.uploadReference(await readFile(join(media,style.asset)),style.mime,'wanderer-style-'+promptId+'.'+ext,controller.signal)};}

                }
                if(item.pose){
                  const {asset,mime,...options}=item.pose;
                  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
                  setProgress(job,total,offset,label+' · preparing pose guide');
                  pose={...options,filename:await comfy.uploadReference(await readFile(join(media,asset)),mime,'wanderer-pose-'+promptId+'.'+ext,controller.signal)};
                }
                if(item.source){
                  const {asset,mime,mask}=item.source;const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
                  setProgress(job,total,offset,label+' · preparing '+item.method);
                  source={filename:await comfy.uploadReference(await readFile(join(media,asset)),mime,'wanderer-source-'+promptId+'.'+ext,controller.signal)};
                  if(mask)source.mask=await comfy.uploadReference(await readFile(join(media,mask)), 'image/png','wanderer-mask-'+promptId+'.png',controller.signal);
                }
                const workflow=buildWorkflow({checkpoint:item.checkpoint,positive:item.positive,negative:item.negative,width:item.width,height:item.height,
                  seed,steps:item.steps,cfg:item.cfg,sampler:item.sampler,scheduler:item.scheduler,reference,pose,source,denoise:item.denoise??1,verifiedCheckpoint:item.verifiedCheckpoint});
                assertDispatchCurrent(req,item);
                assertRequirementCurrent(item);
                setProgress(job,total,offset,`${label} · queued in ComfyUI`);
                run('INSERT INTO imagegen_dispatch_evidence VALUES (?,?,?,?,?,NULL)',promptId,job,i,JSON.stringify(workflow),Date.now());
                await submitSafely({comfy,workflow,promptId,clientId,signal:controller.signal});
                run('UPDATE imagegen_dispatch_evidence SET accepted=? WHERE prompt_id=?',Date.now(),promptId);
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
            // A completed, identified ComfyUI result proves acceptance even after a restart.
            run('UPDATE imagegen_dispatch_evidence SET accepted=COALESCE(accepted,?) WHERE prompt_id=? AND job_id=?',Date.now(),promptId,job);
            const resultId=await saveImage({job,item,seed,promptId,bytes,seconds:(Date.now()-started)/1000,version});
            run("UPDATE imagegen_image_tasks SET state='completed',result_id=?,error=NULL WHERE job_id=? AND task_index=?",resultId,job,i);
            saved++;
            publishNow(); // The finished draft is available before the next image starts.
          }catch(e){
            if(!itemFailure(e)||controller.signal.aborted||closing)throw e;
            if(attempt<(item.maxRetries??0)&&e.code!=='stale_recipe'){
              // A lost job or image is repeated as it was. Only a rejected picture gets another seed.
              const reseed=!item.seedFixed&&(e.code==='bad_image'||e instanceof ImageError)?1:0;
              run("UPDATE imagegen_image_tasks SET state='retry',attempts=attempts+1,reseeds=reseeds+?,error=? WHERE job_id=? AND task_index=?",reseed,e.message,job,i);
              setProgress(job,total,offset,label+' · targeted retry '+(attempt+1));i--;continue;
            }
            run("UPDATE imagegen_image_tasks SET state='failed',error=? WHERE job_id=? AND task_index=?",e.message,job,i);
            failures.push({name:item.name,message:e.message});
            if(item.requirementId)requirements?.setError(item.requirementId,e.message);
          }
          offset+=item.steps;
          run('UPDATE imagegen_jobs SET current_index=?,prompt_id=NULL WHERE job_id=?',i+1,job);
        }
        if(!saved&&failures.length)throw err(502,failures[0].message,'failed');
        const now=Date.now();
        const note=failures.length?`${saved} saved, ${failures.length} failed: ${failures.slice(0,2).map(f=>`${f.name??'image'} (${f.message})`).join('; ')}`:
          resume&&saved<tasks.length?`Resumed after a restart. ${saved} of ${tasks.length} images were saved; start again for the rest.`:null;
        tx(()=>{
          run("UPDATE jobs SET state='completed',stage=?,done=total,updated=?,detail=? WHERE id=?",`Saved ${saved} of ${tasks.length} images${failures.length?' · '+failures.length+' failed':''}`,now,note,job);
          notice(job,'Local images ready',`${saved} image${saved===1?'':'s'} saved as drafts${failures.length?`, ${failures.length} failed`:''}. Choose the ones to keep.`);
        });
      }catch(e){
        if(closing)return; // graceful shutdown: leave the job running so it can be reattached on restart
        const stopped=controller.signal.aborted;
        let detail=stopped?(saved?`Cancelled. ${saved} image${saved===1?'':'s'} already saved ${saved===1?'was':'were'} kept.`:'Cancelled. Nothing was changed.'):
          e instanceof ImageGenError||e instanceof ImageError?e.message:`Image generation failed unexpectedly (${String(e?.message??e).slice(0,140)}). Nothing was replaced.`;
        if(!stopped&&!(e instanceof ImageGenError||e instanceof ImageError))console.error('[imagegen] unexpected failure:',e);
        if(task.promptId){
          if(stopped)await comfy.cancel(task.promptId).catch(()=>{});
          // The heavy-job lock is handed to a watcher until ComfyUI reports a terminal state; released below only when none is pending.
          if(await comfyStillWorking(comfy,task.promptId)){
            if(lock.transfer(job,'cancel:'+job)){
              run('INSERT OR REPLACE INTO imagegen_unresolved (job_id,prompt_id,since) VALUES (?,?,?)',job,task.promptId,Date.now());
              void watchUnresolved(job,task.promptId);
            }
            detail=(stopped?'Cancelled in Wanderer. ':'Stopped in Wanderer. ')+'ComfyUI may still be finishing this image, so Wanderer keeps the image lock until it stops.';
          }
        }
        const state=stopped||e?.code==='cancelled'?'cancelled':e?.code==='unreachable'?'interrupted':'failed';
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,state==='cancelled'?'Cancelled':state==='interrupted'?'Connection lost':'Image not generated',detail,Date.now(),job);
          notice(job,state==='cancelled'?'Image generation cancelled':'Image generation failed',detail);
        });
      }finally{
        clearInterval(beat);
        // The next waiting image job takes the lock before a queued video export can.
        if(!closing){lock.release(job);active.delete(job);publish();void pump();exporter?.kick?.();}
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

  /** True unless ComfyUI has reported a terminal state. An unreachable ComfyUI is unknown, so it counts as still working. */
  async function comfyStillWorking(comfy,promptId){
    try{const s=await comfy.job(promptId);return !(s===null||['completed','failed','cancelled'].includes(s));}
    catch{return true;}
  }
  /** Holds the heavy-job lock for a cancelled ComfyUI job until it stops; gives it back after `unresolvedMs` of ComfyUI being unreachable. */
  async function watchUnresolved(job,promptId){
    const owner='cancel:'+job,nap=ms=>new Promise(ok=>setTimeout(ok,ms));
    let unreachableSince=null,nextCancel=0;
    const finish=(reason)=>{
      tx(()=>{
        run('DELETE FROM imagegen_unresolved WHERE job_id=?',job);
        if(reason==='unreachable')run('UPDATE jobs SET detail=detail||? WHERE id=?',` ComfyUI could not be reached within ${Math.round(unresolvedMs/1000)} seconds, so Wanderer released the image lock. Check ComfyUI before starting another job.`,job);
        else run('UPDATE jobs SET detail=detail||? WHERE id=?',' ComfyUI has now stopped.',job);
      });
      if(reason==='unreachable')notice(job,'ComfyUI could not be reached','Wanderer released the image lock. Check ComfyUI before starting another image or video job.');
      lock.release(owner);publish();void pump();exporter?.kick?.();
    };
    for(;;){
      if(closing)return; // shutting down: the row stays, and recover() watches it again after the restart
      lock.beat(owner);
      let state;
      try{
        state=await client({timeoutMs:recoverTimeoutMs}).job(promptId);
        unreachableSince=null;
      }catch{
        unreachableSince??=Date.now();
        if(Date.now()-unreachableSince>=unresolvedMs)return finish('unreachable');
        await nap(1000);continue;
      }
      if(state===null||['completed','failed','cancelled'].includes(state))return finish('stopped');
      if(Date.now()>=nextCancel){nextCancel=Date.now()+15_000;await client({timeoutMs:recoverTimeoutMs}).cancel(promptId).catch(()=>{});}
      await nap(1000);
    }
  }

  /** Common start for one image or a whole batch: checks ComfyUI and the models, takes the heavy-job lock, records the job and runs it. */
  const signatureOf=projectId=>{
    const project=get('SELECT format FROM projects WHERE id=?',projectId);
    const plan=get('SELECT config,draft,approved FROM creative_plans WHERE project_id=?',projectId);
    const refs=all('SELECT id,description,prompt,negative,identity_source,library_id,chosen_asset_id FROM asset_requirements WHERE project_id=? ORDER BY id',projectId);
    const bindings=all('SELECT fingerprint,original_id,asset_id,approved FROM sequence_frames WHERE project_id=? ORDER BY fingerprint',projectId);
    const libraries=all('SELECT id,asset_id,approved FROM library_entries ORDER BY id');
    return createHash('sha256').update(JSON.stringify([project,plan,refs,bindings,libraries,settings()])).digest('hex');
  };
  // Include candidate availability in the short-lived compilation lease, without changing persisted retry signatures.
  const reviewRevision=projectId=>get("SELECT name FROM sqlite_master WHERE type='table' AND name='sequence_visual_reviews'")?all('SELECT fingerprint,candidate_id,basis,review FROM sequence_visual_reviews WHERE project_id=? ORDER BY fingerprint,candidate_id,basis',projectId):[];
  const generationRevision=projectId=>createHash('sha256').update(JSON.stringify([signatureOf(projectId),all('SELECT id,state,meta FROM imagegen_results WHERE project_id=? ORDER BY id',projectId),reviewRevision(projectId)])).digest('hex');
  // Unlike the compilation lease, this revision must not change merely because
  // the running job saves a new candidate. It guards the authored inputs,
  // approved dependencies and visual reviews until each new dispatch.
  const legacyDispatchRevision=projectId=>createHash('sha256').update(JSON.stringify([signatureOf(projectId),reviewRevision(projectId)])).digest('hex');
  // Snapshot the exact selected libraries and approved continuity inputs. Keep
  // the authored plan and model settings conservative until per-state leases exist.
  const dispatchRevision=(projectId,items)=> {
    if(!items)return legacyDispatchRevision(projectId);
    const project=get('SELECT format FROM projects WHERE id=?',projectId);
    const plan=get('SELECT config,draft,approved FROM creative_plans WHERE project_id=?',projectId);
    const libraryIds=[...new Set(items.flatMap(i=>[i.reference?.libraryId,i.reference?.styleReference?.libraryId]).filter(Boolean))].sort();
    const sourceIds=new Set(items.map(i=>i.source?.asset).filter(Boolean));
    const openingKeys=new Set(items.map(i=>i.openingFingerprint).filter(Boolean));
    const bindings=all('SELECT fingerprint,original_id,asset_id,approved FROM sequence_frames WHERE project_id=? ORDER BY fingerprint',projectId).filter(b=>sourceIds.has(b.original_id)||openingKeys.has(b.fingerprint));
    const reviews=reviewRevision(projectId).filter(r=>sourceIds.has(r.candidate_id)||openingKeys.has(r.fingerprint));
    const libraries=libraryIds.map(id=>[id,get('SELECT asset_id,approved FROM library_entries WHERE id=?',id)??null,requirements?.staleLibrary(projectId,id)??false]);
    return createHash('sha256').update(JSON.stringify([project,plan,settings(),libraries,bindings,reviews])).digest('hex');
  };
  /** A queued reference is submitted only while its own prompt, identity and picture dependencies are unchanged. Unrelated edits never block it. */
  function assertRequirementCurrent(item){
    if(!item.requirementId)return;
    const r=requirements?.one(item.requirementId);
    const project=projectOf(item.sceneId).project;
    const built=r?requirementPrompt(r,item.model,project):null;
    const changed=!r||r.identityRevision!==item.identityRevision||(!item.positiveExplicit&&built.positive!==item.positive)||(!item.negativeExplicit&&built.negative!==item.negative);
    const missing=[item.reference?.asset,item.reference?.styleReference?.asset,item.pose?.asset].filter(Boolean)
      .some(a=>!get('SELECT id FROM assets WHERE id=?',a)||get("SELECT id FROM imagegen_results WHERE id=? AND state='discarded'",a));
    if(changed||missing)throw err(409,'This reference changed after it was queued. Its saved pictures are kept; generate it again from the current instructions.','stale_recipe');
  }
  function assertDispatchCurrent(req,item){
    if(!req.dispatchRevision||!item.sequenceKey)return;
    const projectId=projectOf(item.sceneId).project.id;
    if(req.dispatchRevision!==dispatchRevision(projectId,req.dispatchRevisionVersion===2?req.items:undefined))throw err(409,'Production inputs changed during generation. Saved drafts are kept; inspect the remaining artwork and start a current request.','recipe_changed');
    for(const asset of [item.source?.asset,item.reference?.asset,item.reference?.styleReference?.asset,item.pose?.asset,item.source?.mask].filter(Boolean)){
      if(!get('SELECT id FROM assets WHERE id=?',asset)||get("SELECT id FROM imagegen_results WHERE id=? AND state='discarded'",asset))
        throw err(409,'A saved generation dependency is no longer available. Inspect the remaining artwork and start a current request.','recipe_changed');
    }
  }
  // One image job runs at a time; later requests wait their turn, first in, first out.
  const waitingLimit=20;
  const liveImageJob=state=>get(`SELECT g.job_id,g.request FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id WHERE j.state=? ORDER BY j.created,j.rowid LIMIT 1`,state);
  // Only what this job was built from: other approvals and finished drafts must not cancel it.
  const waitingRevision=(projectId,items)=>createHash('sha256').update(JSON.stringify([dispatchRevision(projectId,items),
    items.filter(i=>i.requirementId).map(i=>[get('SELECT description,prompt,negative,identity_source FROM asset_requirements WHERE id=?',i.requirementId)??null,requirements?.one(i.requirementId).identityRevision??null]),
    items.flatMap(i=>[i.source?.asset,i.source?.mask,i.reference?.asset,i.reference?.styleReference?.asset,i.pose?.asset].filter(Boolean))
      .map(asset=>!!get('SELECT id FROM assets WHERE id=?',asset)&&!get("SELECT id FROM imagegen_results WHERE id=? AND state='discarded'",asset))])).digest('hex');
  function endWaiting(id,state,stage,detail,title){
    tx(()=>{
      run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',state,stage,detail,Date.now(),id);
      if(title)notice(id,title,detail);
    });
    publish();
  }
  let pumping=false,pumpTimer=null;
  async function pump(){
    if(closing||pumping||liveImageJob('running'))return;
    const row=liveImageJob('queued');
    if(!row)return;
    // Something else heavy holds the Mac (a render, preparation): look again shortly.
    if(!lock.acquire('imagegen',row.job_id)){clearTimeout(pumpTimer);pumpTimer=setTimeout(()=>void pump(),2000);pumpTimer.unref();return;}
    pumping=true;
    let started=false;
    try{
      const request=JSON.parse(row.request),comfy=client();
      let health=null;
      try{health=await comfy.health();}catch{}
      if(closing||get('SELECT state FROM jobs WHERE id=?',row.job_id)?.state!=='queued')return;
      let current=null;
      try{current=request.queuedRevision===waitingRevision(projectOf(request.items[0].sceneId).project.id,request.items);}catch(e){console.error('[imagegen] could not check waiting job '+row.job_id+':',e);}
      if(current===null)endWaiting(row.job_id,'failed','Not generated','Wanderer could not check this waiting job (details are in the server log). Nothing was generated; start it again.','Waiting image not generated');
      else if(!current)endWaiting(row.job_id,'failed','Not generated','The direction, references or image settings changed while this was waiting. Nothing was generated; start it again.','Waiting image not generated');
      else if(!health)endWaiting(row.job_id,'interrupted','Connection lost','ComfyUI was not reachable when this job reached the front of the line. Retry it from Jobs.','Image generation interrupted');
      else{
        const now=Date.now();
        run("UPDATE jobs SET state='running',stage='Starting ComfyUI job',created=?,updated=? WHERE id=?",now,now,row.job_id);
        started=true;publish();
        void runJob(row.job_id,request,{comfy,version:health.version});
      }
    }catch(e){
      console.error('[imagegen] could not start a waiting job:',e);
      endWaiting(row.job_id,'failed','Not generated','This waiting job could not be started. Start it again.','Waiting image not generated');
    }finally{
      pumping=false;
      if(!started){lock.release(row.job_id);if(!closing){void pump();exporter?.kick?.();}}
    }
  }
  /** The pictures each running or waiting job has yet to make, so their buttons can be locked. */
  function pendingTargets(projectId=null){
    const found=new Map();
    for(const row of all("SELECT g.job_id,g.request FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id JOIN scenes s ON s.id=j.scene_id WHERE j.state IN ('running','queued') AND (? IS NULL OR s.project_id=?)",projectId,projectId)){
      const tasks=new Map(all('SELECT task_index,state FROM imagegen_image_tasks WHERE job_id=?',row.job_id).map(t=>[t.task_index,t.state]));
      const targets=[];let index=0;
      for(const item of JSON.parse(row.request).items??[]){
        const count=item.count??1,key=item.requirementId??item.sequenceKey;
        if(key&&Array.from({length:count},(_,c)=>tasks.get(index+c)).some(state=>!['completed','failed','blocked'].includes(state)))targets.push(key);
        index+=count;
      }
      found.set(row.job_id,targets);
    }
    return found;
  }
  const retryableJobs=()=>new Set(all(`SELECT DISTINCT r.job_id FROM imagegen_jobs r JOIN jobs j ON j.id=r.job_id
    JOIN imagegen_image_tasks t ON t.job_id=r.job_id AND t.state!='completed' LEFT JOIN imagegen_job_retries u ON u.parent_id=r.job_id
    WHERE u.parent_id IS NULL AND j.state IN ('failed','interrupted','cancelled','completed') AND json_extract(r.request,'$.signature') IS NOT NULL`).map(x=>x.job_id));

  function recipeReceipt(projectId,item,signature=signatureOf(projectId)){
    // Only production inputs, not warnings or presentation labels. The receipt
    // is recomputed from server-resolved data; it conveys no extra authority.
    const keys=['sceneId','sequenceKey','frameBaseKey','model','checkpoint','renderingStyle','positive','negative','width','height','seed','count','steps','cfg','sampler','scheduler','method','denoise','reference','source','pose','dependency','stateChange','referenceDependencies','identityRevision','styleRevision','transparent','maxRetries'];
    // A seed used after inspection changes the receipt, so one inspection cannot silently repeat a picture.
    const used=seedHistory(projectId).get('s:'+item.sequenceKey)?.has(item.seed)===true;
    return createHash('sha256').update(JSON.stringify(['inspected-sequence-recipe-v2',projectId,signature,used,keys.map(k=>[k,item[k]??null])])).digest('hex');
  }
  async function startJob(items,{name,retry=null,inspectionReceipt=null,expectedRevision=null,prepared=false}){
    const comfy=client();
    let health,found;
    try{health=await comfy.health();found=await comfy.checkpoints();}
    catch(e){throw e instanceof ImageGenError?e:err(503,'ComfyUI is not reachable.','unreachable');}
    const projectId=projectOf(items[0].sceneId).project.id;
    if(expectedRevision!==null&&expectedRevision!==generationRevision(projectId))throw err(409,'Production inputs changed before generation preparation. Inspect and try again.','recipe_changed');
    const scopedRetry=retry?.dispatchRevisionVersion===2&&items.every(i=>i.sequenceKey&&!i.requirementId);
    const retryLease=()=>dispatchRevision(projectId,items);
    const beforeResolve=scopedRetry?retryLease():signatureOf(projectId);
    if(!retry&&!prepared)await resolveItems(items,{found,comfy});
    if(beforeResolve!==(scopedRetry?retryLease():signatureOf(projectId)))throw err(409,'Production inputs changed during generation preparation. Inspect and try again.','recipe_changed');
    if(expectedRevision!==null&&expectedRevision!==generationRevision(projectId))throw err(409,'Production inputs changed during recipe resolution. Inspect and try again.','recipe_changed');
    if(inspectionReceipt){if(items.length!==1||inspectionReceipt!==recipeReceipt(projectId,items[0],beforeResolve))throw err(409,'The inspected generation recipe changed. Re-inspect this frame before generating.','recipe_changed');}
    if(retry){
      // Keep the exact saved model/prompt/seed, and reject changed settings rather than silently rerouting.
      const current=scopedRetry?retryLease():signatureOf(projectId);
      if(current!==(scopedRetry?retry.dispatchRevision:retry.signature))throw err(409,'The project, image settings or references changed. Start a new generation from the current plan.');
      const proposed=await resolveItems(structuredClone(items),{found,comfy});
      const graphKeys=['checkpoint','reference','pose','source','method','denoise','dependency','positive','negative','sampler','scheduler'];
      for(let i=0;i<items.length;i++)if(graphKeys.some(k=>JSON.stringify(items[i][k])!==JSON.stringify(proposed[i][k])))
        throw err(409,'The installed image recipe has changed. Start a new generation from the current plan.');
      for(const item of items)if(item.requirementId&&item.identityRevision!==requirements.one(item.requirementId).identityRevision)
        throw err(409,'The reference appearance changed. Generate a current reference instead.');
      if(current!==(scopedRetry?retryLease():signatureOf(projectId))||items.some(i=>i.sequenceKey)&&retry.dispatchRevision!==dispatchRevision(projectId,retry.dispatchRevisionVersion===2?items:undefined))throw err(409,'Production inputs or visual reviews changed during retry. Try from the current plan.','recipe_changed');
      if(get('SELECT retry_id FROM imagegen_job_retries WHERE parent_id=?',retry.parent))throw err(409,'This job already has a retry. Open the newest job in Jobs.');
    }
    if(!retry)items.sort((a,b)=>a.checkpoint.localeCompare(b.checkpoint));
    if(!retry&&items.some(item=>item.dependency)){
      const pending=[...items],emitted=new Set();items.length=0;
      while(pending.length){
        const index=pending.findIndex(item=>!item.dependency||emitted.has(item.dependency));
        if(index<0)throw err(409,'This selection has conflicting frame dependencies. Generate one shot at a time.','frame_dependency');
        const [item]=pending.splice(index,1);items.push(item);
        if(item.sequenceKey)emitted.add(item.sequenceKey);
      }
    }
    const sceneId=items[0].sceneId;
    // One picture is never in line twice, whichever tab or device asked. Checked and inserted without an await between.
    const inLine=new Set([...pendingTargets(projectId).values()].flat());
    const repeated=items.find(i=>inLine.has(i.requirementId??i.sequenceKey));
    if(repeated)throw err(409,(repeated.name?repeated.name+' is':'This picture is')+' already generating or waiting in the queue. Wait for it, or cancel it in Jobs.','duplicate');
    const queued=!!(liveImageJob('running')||liveImageJob('queued'));
    if(queued&&get("SELECT COUNT(*) AS n FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id WHERE j.state='queued'").n>=waitingLimit)
      throw err(409,waitingLimit+' image jobs are already waiting. Cancel one or let them finish first.','queue_full');
    if(!queued&&get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",sceneId))throw err(409,'This scene already has an active media job.','busy');
    const job=randomUUID();
    if(!queued&&!lock.acquire('imagegen',job)){
      const who=lock.holder();
      throw err(409,who?.kind==='export'?'A video render is running. Image generation waits so the Mac is not overloaded.':'Another heavy job is running. Try again when it finishes.','busy');
    }
    const total=items.reduce((n,i)=>n+i.count*i.steps,0);
    const request={items,signature:signatureOf(projectId),queuedRevision:waitingRevision(projectId,items),...(items.some(i=>i.sequenceKey)?{dispatchRevisionVersion:2,dispatchRevision:dispatchRevision(projectId,items)}:{})};
    try{
      tx(()=>{
        run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,sceneId,name,queued?'queued':'running',queued?'Waiting for its turn':'Starting ComfyUI job',0,total,Date.now(),Date.now(),null);
        run('INSERT INTO imagegen_jobs VALUES (?,?,0,NULL,?)',job,JSON.stringify(request),randomUUID());
        if(retry)run('INSERT INTO imagegen_job_retries VALUES (?,?)',retry.parent,job);
        const count=items.reduce((n,i)=>n+i.count,0);
        for(let i=0;i<count;i++){
          const previous=retry?.completed.get(i);
          run('INSERT INTO imagegen_image_tasks (job_id,task_index,state,result_id) VALUES (?,?,?,?)',job,i,previous?'completed':'pending',previous??null);
        }
      });
    }catch(e){lock.release(job);throw e;}
    publish();
    if(queued){void pump();return {id:job,queued:true,message:'Added to the queue. It starts after the images ahead of it.'};}
    void runJob(job,request,{comfy,version:health.version});
    return {id:job};
  }
  async function retryJob(id){
    if(!retryableJobs().has(id))throw err(409,'This job has no retryable images or already has a newer attempt.');
    const saved=get('SELECT r.*,j.name FROM imagegen_jobs r JOIN jobs j ON j.id=r.job_id WHERE r.job_id=?',id);
    const {items,signature,dispatchRevision:originalDispatchRevision,dispatchRevisionVersion}=JSON.parse(saved.request);
    const scopedRetry=dispatchRevisionVersion===2&&items?.length&&items.every(i=>i.sequenceKey&&!i.requirementId);
    if(!items?.length||!scopedRetry&&signature!==signatureOf(projectOf(items[0].sceneId).project.id))
      throw err(409,'The project, image settings or references changed. Start a new generation from the current plan.');
    if(items.some(i=>i.sequenceKey)&&(!originalDispatchRevision||originalDispatchRevision!==dispatchRevision(projectOf(items[0].sceneId).project.id,dispatchRevisionVersion===2?items:undefined)))throw err(409,'The saved sequence review or production inputs changed, or image settings or references changed, or the old job has no review lease. Inspect the current artwork and start a new generation.','recipe_changed');
    const completed=new Map(all("SELECT task_index,result_id FROM imagegen_image_tasks WHERE job_id=? AND state='completed'",id).map(t=>[t.task_index,t.result_id]));
    if(saved.prompt_id&&!completed.has(saved.current_index)){
      const current=await client().job(saved.prompt_id);
      if(['in_progress','pending','running'].includes(current))throw err(409,'ComfyUI is still processing the original image. Do not retry it yet.');
      if(current==='completed'){
        const existing=get("SELECT id FROM imagegen_results WHERE job_id=? AND json_extract(meta,'$.promptId')=?",id,saved.prompt_id);
        if(!existing)throw err(409,'ComfyUI already completed the last image. Recover or import its output before retrying.');
        completed.set(saved.current_index,existing.id);
      }
    }
    return startJob(items,{name:saved.name.startsWith('Retry · ')?saved.name:'Retry · '+saved.name,retry:{parent:id,signature,completed,dispatchRevision:originalDispatchRevision,dispatchRevisionVersion}});
  }
  async function generate(sceneId,body){
    const {item}=parse(sceneId,body);
    const started=await startJob([item],{name:`Local image · ${item.checkpoint??item.label??models[item.model]?.label??item.model} · ${item.method??'text-to-image'}`});
    return {...started,seed:item.seed};
  }
  /** Generate exactly an inspected recipe. More than three images also needs confirmation (it keeps the Mac busy for a long time). */
  async function batch(projectId,body){
    const saved=typeof body.inspectionId==='string'?get('SELECT * FROM imagegen_inspections WHERE id=? AND project_id=?',body.inspectionId,projectId):null;
    if(!saved)throw err(409,'Inspect the prompts before generating.','inspection_required');
    const items=JSON.parse(saved.items),images=items.reduce((n,i)=>n+i.count,0);
    if(body.requirementIds){
      const owners=new Set(body.requirementIds.map(id=>requirements.one(id).identity_source??id));
      if(owners.size!==items.length||items.some(item=>!owners.has(item.requirementId)))throw err(409,'The selection changed after inspection. Inspect again before generating.','recipe_changed');
    }
    if(images>3&&body.confirm!==true)throw err(409,`This will generate ${images} images and keep this Mac busy. Confirm to continue.`,'confirm_required');
    const changed=why=>err(409,why+' Inspect again before generating.','recipe_changed');
    if(saved.signature!==signatureOf(projectId))throw changed('The project, image settings or references changed after inspection.');
    const spent=seedHistory(projectId);
    if(items.some(item=>JSON.stringify(seedsUsed(spent,item))!==JSON.stringify(item.seedUsed)))throw changed('An inspected seed has been used since.');
    const current=await resolveItems(structuredClone(items));
    const recipe=item=>JSON.stringify(['checkpoint','positive','negative','width','height','steps','cfg','sampler','scheduler','method','denoise','identityRevision','renderingStyle'].map(k=>item[k]??null));
    if(items.some((item,i)=>recipe(item)!==recipe(current[i])))throw changed('The installed models or prompt rules changed after inspection.');
    const started=await startJob(items,{name:`Local images · ${items.length} asset${items.length===1?'':'s'}`,prepared:true});
    run('DELETE FROM imagegen_inspections WHERE id=?',body.inspectionId);
    return {...started,images};
  }

  async function sequenceItems(project,rows,options={},inspectOnly=false){
    const s=settings(),{config,visual,preset}=projectPolicy(project.id),prefs=visual.generation;
    if(options.bypassConsistency!==undefined&&typeof options.bypassConsistency!=='boolean')throw err(400,'Choose whether to allow a frame without a reference.');
    if(options.model!==undefined&&!modelIds.includes(options.model))throw err(400,'Choose a supported image model.');
    if(options.stateChange!==undefined&&!['unknown','subtle','structural','new-composition'].includes(options.stateChange))throw err(400,'Choose a valid visual change magnitude.');
    if((options.stateChange==='new-composition'||options.pureTextToImage===true||options.independentComposition===true)&&(options.sourceId||options.maskId))throw err(400,'A new composition cannot also request a source or mask.');
    for(const key of ['checkpoint','referenceId','styleReferenceId','sourceId','maskId'])if(options[key]!==undefined&&(typeof options[key]!=='string'||options[key].length>240||/[\x00\r\n]/.test(options[key])))throw err(400,'Invalid '+key+'.');
    const spent=seedHistory(project.id);
    return Promise.all(rows.map(async row=>{
      const fullFrame=row.fullFrame===true||row.role==='full-frame';
      const kind=['character','expression','face','mouth'].includes(row.role)?'character':row.role==='object'?'object':'background';
      const override=options.checkpoint??row.choice??options.model??row.checkpoint;
      const model=override??s.roleDefaults[kind],quality=preset.quality;
      const referenceEnabled=fullFrame?(prefs.characterConsistency||prefs.environmentConsistency):kind==='character'?prefs.characterConsistency:kind==='background'?prefs.environmentConsistency:true;
      const identityRefs=referenceEnabled?(row.identityRefs??row.refs??[]):[];
      const styleRefs=options.pureTextToImage===true||options.disableStyleReference===true?[]:row.styleRefs??[];
      if(!fullFrame&&identityRefs.length>1&&!options.referenceId||styleRefs.length>1&&!options.styleReferenceId)
        throw err(409,'This workflow needs one identity and at most one style reference. Select the compatible references explicitly.','multiple_references');
      let referenceSelection=null;
      if(fullFrame&&row.visualContext){
        const resolved=resolveFrameReference(project.id,row.visualContext,row.conditioningIdentity?.id,visual,row.guidedReview===true);
        const candidates=resolved.candidates;referenceSelection=resolved.selection;
        if(options.referenceId){
          const selected=candidates.find(r=>r.id===options.referenceId&&r.available&&r.enabled);
          const known=candidates.find(r=>r.id===options.referenceId);
          // An explicit library selection may deliberately differ from the visible
          // identities. Keep that choice inspectable; do not imply suitability.
          referenceSelection={...referenceSelection,selectedId:options.referenceId,
            references:[...referenceSelection.references.map(r=>({...r,selected:r.id===options.referenceId,
              reason:r.id===options.referenceId?(selected?'Explicit user selection of a compatible visible identity':'Explicit override: visible identity suitability is unverified'):'Omitted in favor of explicit user selection'})),
              ...(!known?[{id:options.referenceId,name:'External identity override',kind:'unverified',selected:true,reason:'Explicit selection is not linked to any visible registered identity'}]:[])]};
        }
      }
      if(!fullFrame&&options.pureTextToImage===true)throw err(400,'Pure text-to-image correction is supported for complete-shot artwork.');
      const compositionOnly=fullFrame&&(options.compositionOnly===true||options.pureTextToImage===true);
      if(options.pureTextToImage===true&&(options.styleReferenceId||options.poseAssetId))throw err(400,'Pure text-to-image cannot use style or pose reference images.');
      if(compositionOnly&&(rows.length!==1||!Number.isSafeInteger(options.frame)||options.bypassConsistency!==true||options.referenceId))throw err(400,'Independent composition without identity conditioning requires explicit one-frame confirmation and no identity override.');
      if(compositionOnly&&referenceSelection)referenceSelection={...referenceSelection,selectedId:null,references:referenceSelection.references.map(r=>({...r,selected:false,reason:'Explicit composition-only generation'}))};
      const refId=compositionOnly?null:options.referenceId||(referenceSelection?referenceSelection.selectedId:identityRefs[0]);
      let reference=null;
      if(refId){
        if(requirements?.staleLibrary(project.id,refId))throw err(409,'This identity reference is outdated. Review and approve the current reference first.','reference_stale');
        const a=get(`SELECT a.id,a.mime,a.bytes,l.role FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.id=? AND l.approved IS NOT NULL`,refId);
        if(!a||!['image/png','image/jpeg','image/webp'].includes(a.mime)||a.bytes>16*1024*1024)throw err(409,'An approved compatible reference is required.','reference_missing');
        const compatibleRoles={character:['Character','Reference sheet','Expression sheet','Action sheet','Other'],background:fullFrame?['Background','Character','Object','Reference sheet','Expression sheet','Action sheet','Other']:['Background','Reference sheet','Other'],object:['Object','Reference sheet','Other']};
        if(!compatibleRoles[kind].includes(a.role))throw err(409,'The approved image has a different asset role. Choose a '+kind+' identity reference, or use the separate style reference field.','reference_role');
        // Full-frame backgrounds guide the location's look, not its camera
        // geometry. A corridor reference must not force every shot into a
        // corridor view. Explicit selections retain their requested strength.
        const selectedKind=referenceSelection?.references.find(r=>r.id===refId&&r.kind!=='unverified')?.kind??(a.role==='Background'?'background':a.role==='Object'?'object':a.role==='Character'||a.role==='Expression sheet'||a.role==='Action sheet'?'character':kind);
        const conditioning=fullFrame?shotReferenceConditioning({kind:selectedKind,weight:preset.referenceWeight,explicit:!!options.referenceId,hasStyle:!!(options.styleReferenceId||styleRefs.length),framing:row.visualContext?.framing,override:prefs.referenceConditioning,strength:prefs.referenceStrength}):null;
        reference={asset:a.id,mime:a.mime,weight:conditioning?.weight??preset.referenceWeight,
          ...(conditioning?{purpose:conditioning.purpose,startAt:conditioning.startAt,endAt:conditioning.endAt,reason:conditioning.reason,...(conditioning.styleOnly?{styleOnly:true}:{})}:{}),libraryId:refId};
      }else if(referenceEnabled&&!row.visualContext){
        const r=requirements?.referenceFor(project.id,kind,row.subjectName??'');
        if(r)reference={...localAsset(project.id,r.chosen_asset_id,'reference'),weight:preset.referenceWeight,libraryId:r.library_id,version:r.versions.find(v=>v.asset_id===r.chosen_asset_id&&v.library_id===r.library_id)?.version??1};
      }
      const consistencySetting=kind==='character'?'characterConsistency':kind==='background'?'environmentConsistency':null;
      const requiresReference=fullFrame?(row.guidedReview||row.visualContext?.primaryConditioningId)?!!(row.conditioningIdentity&&(row.conditioningIdentity.kind!=='object'||row.visualContext?.primaryConditioningId)):row.visualContext?.explicitVisibility?row.visualContext.identities.some(i=>i.kind==='character'?prefs.characterConsistency:i.kind==='background'?prefs.environmentConsistency:false):!!(row.subjectId&&(prefs.characterConsistency||prefs.environmentConsistency)):
        !!(row.subjectId&&consistencySetting&&config?.generation?.[consistencySetting]===true);
      const bypass=options.bypassConsistency===true&&rows.length===1&&Number.isSafeInteger(options.frame);
      const warnings=[];
      if(fullFrame&&reference?.reason)warnings.push(reference.reason);
      if(fullFrame&&options.referenceId&&referenceSelection?.references.some(r=>r.selected&&r.reason.startsWith('Explicit override')||r.selected&&r.kind==='unverified'))
        warnings.push('Explicit identity override is not verified as suitable for this visible state. It may reproduce an unrelated subject, pose or background. Inspect the generated composition before approval.');
      if(compositionOnly)warnings.push('Explicit composition-only generation: no identity image conditioning; visual identity is unverified.');
      const conflicts=row.compiler?.conflicts??[];
      if(conflicts.some(c=>c.severity==='blocking')&&!inspectOnly)throw err(409,conflicts.filter(c=>c.severity==='blocking').map(c=>c.detail).join(' '),'visual_conflict');
      warnings.push(...conflicts.map(c=>c.detail));
      if(row.compiler?.reviewWarnings?.length)warnings.push(...row.compiler.reviewWarnings);
      if(row.compiler?.overrides?.length)warnings.push('Current state overrides inherited directions: '+row.compiler.overrides.join(', ')+'.');
      if(fullFrame&&identityRefs.length>1)warnings.push('This ComfyUI workflow conditions one identity image per frame; other character and environment identities are included in the complete-shot prompt.');
      if(row.referenceOutdated)warnings.push('The saved identity reference is outdated. Previous artwork is preserved but no longer current.');
      if((requiresReference||row.referenceOutdated)&&!reference){
        if(!inspectOnly&&!bypass)throw err(409,'Approve a compatible '+kind+' reference for '+(row.subjectName||row.name)+' before generation. A one-frame bypass is available in the prompt inspector.','reference_missing');
        warnings.push(bypass?'Explicit one-frame bypass: generation will run without the required identity reference.':'This frame cannot generate yet. Approve its identity reference, or explicitly allow a one-frame bypass.');
      }
      const styleRef=options.disableStyleReference===true||options.pureTextToImage===true?null:options.styleReferenceId||styleRefs[0];
      if(styleRef){
        const compatibility=referenceCompatibility(project.id,styleRef,'style',visual.renderingStyle);
        if(!compatibility.ok)throw err(409,compatibility.reason,'reference_style');
        if(requirements?.staleLibrary(project.id,styleRef))throw err(409,'This style reference is outdated. Review and approve a current style reference first.','reference_stale');
        const a=get(`SELECT a.id,a.mime,a.bytes FROM library_entries l JOIN assets a ON a.id=l.asset_id WHERE l.id=? AND l.approved IS NOT NULL`,styleRef);
        if(!a||!['image/png','image/jpeg','image/webp'].includes(a.mime)||a.bytes>16*1024*1024)throw err(409,'Select an approved local style reference.','reference_missing');
        if(reference)reference.styleReference={asset:a.id,mime:a.mime,weight:.35,libraryId:styleRef};
        else reference={asset:a.id,mime:a.mime,weight:.35,styleOnly:true,libraryId:styleRef};
      }
      const customConditioning=['referenceWeight','referenceStart','referenceEnd'].some(key=>options[key]!==undefined);
      if(customConditioning){
        if(!fullFrame||rows.length!==1||!Number.isSafeInteger(options.frame))throw err(400,'Conditioning calibration applies to exactly one complete-shot frame.');
        if(!reference||reference.styleOnly)throw err(400,'Select an identity reference before adjusting its conditioning.');
        if(options.referenceWeight!==undefined)reference.weight=number(options.referenceWeight,.05,1,'Reference weight');
        if(options.referenceStart!==undefined)reference.startAt=number(options.referenceStart,0,1,'Reference sampling start');
        if(options.referenceEnd!==undefined)reference.endAt=number(options.referenceEnd,0,1,'Reference sampling end');
        if((reference.startAt??0)>=(reference.endAt??1))throw err(400,'Reference sampling must end after it starts.');
        warnings.push('Explicit conditioning adjustment for this candidate. No calibrated preset or artistic success is implied.');
      }
      const [width,height]=dimensions(quality,project.format,kind);
      const own=options.corrections?.[row.fingerprint];
      const positive=own?.positive??options.positive??row.prompt,negative=own?.negative??options.negative??row.negative;
      if(row.compiler?.omissions?.length)warnings.push('Prompt compiler omitted: '+row.compiler.omissions.map(o=>o.field).join(', ')+'. Review the effective text.');
      if(row.compiler?.mixedLegacyInstructionsOmitted)warnings.push('Whole-action and mixed legacy artwork directions are excluded from animated states. Review the current state and explicit composition fields.');
      if(row.compiler?.textLimitation)warnings.push(row.compiler.textLimitation);
      if(row.compiler?.textConflict)warnings.push('Visible text and authored negative guidance may conflict. Review the negative prompt.');
      if(row.compiler?.requiredOmissions?.length&&options.positive===undefined&&!own){
        if(!inspectOnly)throw err(409,'Essential visual instructions exceed the prompt budget. Inspect and explicitly correct the positive prompt before generation.','prompt_budget');
        warnings.push('Essential visual instructions exceed the prompt budget; generation requires an explicit corrected positive prompt.');
      }
      if(typeof positive!=='string'||!positive.trim()||typeof negative!=='string'||positive.length>4000||negative.length>4000)throw err(400,'Prompts must be text up to 4000 characters, with a positive prompt.');
      let source=options.pureTextToImage===true||options.independentComposition===true?null:(options.sourceId?localAsset(project.id,options.sourceId,'source'):row.previous&&prefs.frameContinuity?localAsset(project.id,row.previous,'preceding accepted frame'):null);
      if(options.maskId){
        if(!source)throw err(400,'Inpainting requires a source image.');
        const mask=localAsset(project.id,options.maskId,'mask');if(mask.mime!=='image/png')throw err(400,'Use a PNG mask with transparent pixels marking the correction region.');
        const info=validatePng(await readFile(join(media,mask.asset)),{expect:{width,height}});
        if(!info.alpha)throw err(400,'The inpainting mask needs an alpha channel. Transparent pixels mark the correction region.');source.mask=mask.asset;
      }
      const seedFixed=options.seed!==undefined||prefs.seedMode==='manual';
      const seed=options.seed!==undefined?number(options.seed,0,2**32-1,'Seed',true):prefs.seedMode==='manual'?prefs.seed:unusedSeed(stableSeed(prefs.seedMode==='sequence'?project.id+row.sequenceId:row.fingerprint),spent.get('s:'+row.fingerprint));
      return {sceneId:row.sceneId,requirementId:null,sequenceKey:row.fingerprint,frameBaseKey:row.baseFingerprint,visualStateId:row.visualStateId??null,openingFingerprint:row.openingFingerprint??null,name:row.name,model,modelOverride:override??null,fullFrame,
        quality,kind,positive,negative,positiveExplicit:own!==undefined||options.positive!==undefined,width,height,seed,seedFixed,warnings,recipeSampling:true,transparent:false,count:1,reference,source,sourceExplicit:!!options.sourceId,dependency:!source&&prefs.frameContinuity&&!options.pureTextToImage&&!options.independentComposition?row.dependency:null,change:row.change,
        pose:prefs.poseGuidance==='off'||options.pureTextToImage===true?null:row.pose??null,compiler:row.compiler,stateChange:fullFrame?(options.pureTextToImage||options.independentComposition?'new-composition':options.stateChange)??(options.sourceId||options.maskId?'unknown':row.visualContext?.stateChange??'unknown'):undefined,denoiseExplicit:options.denoise!==undefined,denoise:options.denoise===undefined?undefined:number(options.denoise,.01,1,'Denoise'),
        actionId:row.actionId??null,actionFrame:row.actionFrame??null,actionRequirementId:row.requirementId??null,identityRevision:row.identityRevision??null,styleRevision:row.styleRevision??null,referenceDependencies:row.referenceDependencies??null,
        compositionReference:source?{asset:source.asset,mime:source.mime,kind:options.sourceId?'selected source':row.actionId?'accepted action frame':'accepted sequence frame'}:null,
        referenceSelection,visualContext:row.visualContext??null,maxRetries:Math.min(prefs.maxRetries,preset.retries),...checkSampling({...s.models[model]??s.models.sdxl,steps:preset.steps,cfg:preset.cfg},models[model]?.label??model)};
    }));
  }
  async function inspectSequences(project,rows,options={},expectedRevision=generationRevision(project.id)){
    if(expectedRevision!==generationRevision(project.id))throw err(409,'Production inputs changed before inspection. Inspect again.','recipe_changed');
    const signature=signatureOf(project.id),items=await resolveItems(await sequenceItems(project,rows,options,true));
    if(expectedRevision!==generationRevision(project.id)||signature!==signatureOf(project.id))throw err(409,'Production inputs changed during inspection. Inspect again.','recipe_changed');
    return items.map(item=>({...item,inspectionReceipt:recipeReceipt(project.id,item,signature)}));
  }
  async function generateSequences(project,rows,{confirm=false,...options}={},expectedRevision=generationRevision(project.id)){
    if(!rows.length)throw err(409,'No missing frames match this selection.','nothing');
    if(rows.length>120)throw err(409,'Generate up to 120 selected images at a time. Choose a smaller scope.','scope_size');
    if(rows.length>3&&!confirm)throw err(409,'Confirm before generating '+rows.length+' images locally.','confirm_required');
    if(options.inspectionReceipt!==undefined&&(typeof options.inspectionReceipt!=='string'||!/^[a-f0-9]{64}$/.test(options.inspectionReceipt)))throw err(400,'Invalid inspected generation receipt.');
    if(expectedRevision!==generationRevision(project.id))throw err(409,'Production inputs changed before recipe construction. Inspect and try again.','recipe_changed');
    return startJob(await sequenceItems(project,rows,options),{name:'Sequence visuals · '+rows.length+(rows.length===1?' image':' images'),inspectionReceipt:options.inspectionReceipt??null,expectedRevision});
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
    }catch(e){
      // Stop ComfyUI too, so the heavy-job lock is not released while it is still working.
      if(signal.aborted)await comfy.cancel(promptId).catch(()=>{});
      throw e;
    }finally{listener.close();}
  }

  /** Restart recovery: reattach to a job ComfyUI is still running (or already finished); otherwise mark it interrupted. */
  async function recover(){
    lock.releaseKind('imagegen');lock.releaseKind('image-matte');
    for(const {job_id,prompt_id} of all('SELECT job_id,prompt_id FROM imagegen_unresolved')){
      if(lock.acquire('imagegen','cancel:'+job_id))void watchUnresolved(job_id,prompt_id);
    }
    // Waiting jobs never start by themselves after a restart.
    for(const {job_id} of all("SELECT g.job_id FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id WHERE j.state='queued'"))
      endWaiting(job_id,'interrupted','Interrupted','Wanderer restarted before this waiting job began. Nothing was generated; retry it from Jobs.','Image generation interrupted');
    const rows=all("SELECT j.job_id,j.request,j.current_index,j.prompt_id FROM imagegen_jobs j JOIN jobs x ON x.id=j.job_id WHERE x.state='running'");
    for(const row of rows){
      const interrupt=detail=>tx(()=>{
        run("UPDATE jobs SET state='interrupted',stage='Interrupted',detail=?,updated=? WHERE id=?",detail,Date.now(),row.job_id);
        notice(row.job_id,'Image generation interrupted',detail);
      });
      if(!row.prompt_id){
        try{const comfy=client({timeoutMs:recoverTimeoutMs}),health=await comfy.health();if(lock.acquire('imagegen',row.job_id)){void runJob(row.job_id,JSON.parse(row.request),{resume:{index:row.current_index,promptId:null},comfy:client(),version:health.version});continue;}}catch{}
        interrupt('Wanderer stopped between images and ComfyUI is unavailable. Completed images were kept.');continue;
      }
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
      // A picture discarded since it was replaced must not come back as the scene picture.
      const prev=meta.previousAssetId&&get('SELECT id FROM assets WHERE id=?',meta.previousAssetId)&&!get("SELECT id FROM imagegen_results WHERE id=? AND state='discarded'",meta.previousAssetId)?meta.previousAssetId:null;
      if(get('SELECT id FROM scenes WHERE id=? AND asset_id=?',r.scene_id,r.id))run('UPDATE scenes SET asset_id=? WHERE id=?',prev,r.scene_id);
      if(prev)run("UPDATE imagegen_results SET state='used' WHERE id=? AND state='candidate'",prev);
      run("UPDATE imagegen_results SET state='candidate' WHERE id=?",r.id);
      run('UPDATE projects SET updated=? WHERE id=?',Date.now(),r.project_id);
    });
    publish();return {id:r.id};
  }
  /** Save a separate candidate; never replace the source or its approved library entry. */
  async function removeBackground(resultId,{refine=false,sequenceJob,signal}={}){
    const selected=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!selected)throw err(404,'Generated image not found.');
    const chosen=JSON.parse(selected.meta);
    if(refine&&chosen.matteMethod==='mac-subject-tight-v1')throw err(409,'This image already has the tighter cutout. The saved image was not changed.','matte');
    if(chosen.alpha&&!refine)throw err(409,'This image already has a transparent background.');
    if(sequenceJob&&(!refine||!chosen.sequenceKey||lock.holder()?.owner!==sequenceJob))throw err(409,'Start cutout refinement from Scene Assets.');
    if(refine&&!sequenceJob&&chosen.kind==='background')throw err(409,'Use subject cutout on a character or object, not on scenery.');
    const sourceId=refine?(sequenceJob?chosen.cutoutSource:chosen.matteOf):null;
    const r=sourceId?get("SELECT * FROM imagegen_results WHERE id=? AND project_id=? AND scene_id=? AND state!='discarded'",sourceId,selected.project_id,selected.scene_id):selected;
    if(!r)throw err(409,'The original image for this cutout is unavailable.');
    const meta=JSON.parse(r.meta),tight=refine&&!!sourceId&&['mac-subject-v1','mac-subject-tight-v1'].includes(chosen.matteMethod);
    if(sequenceJob&&meta.sequenceKey!==chosen.sequenceKey)throw err(409,'The original image does not belong to this frame.');
    const method=refine?(tight?'mac-subject-tight-v1':'mac-subject-v1'):'plain-background';
    const existing=all("SELECT id,meta,requirement_id FROM imagegen_results WHERE scene_id=? AND state!='discarded'",r.scene_id).find(x=>{
      const prior=JSON.parse(x.meta);
      return (sequenceJob?prior.cutoutSource===r.id&&prior.sequenceKey===meta.sequenceKey:prior.matteOf===r.id)&&
        (prior.matteMethod??'plain-background')===method&&(selected.requirement_id??r.requirement_id??null)===(x.requirement_id??null);
    });
    if(existing)return {id:existing.id,reused:true};
    const owner=refine&&!sequenceJob?randomUUID():null;
    if(owner&&!lock.acquire('image-matte',owner))throw err(409,'Wait for the current image or render job to finish.');
    const beat=owner?setInterval(()=>lock.beat(owner),10_000):null;
    try{
      let result;
      try{result=refine?await macSubjectMask(join(media,r.id),signal,{tight}):matte(await readFile(join(media,r.id)));}
      catch(e){if(e instanceof ImageError)throw err(422,e.message,'matte');throw e;}
      signal?.throwIfAborted();
      if(tight){
        const previous=await readFile(join(media,selected.id));
        if(previous.equals(result.png))throw err(422,'The tighter cleanup did not change this cutout. The existing version was kept.','matte');
      }
      const inspection=inspectArtwork(result.png,{alpha:true});
      if(inspection.blocking.length)throw err(422,'Could not preserve a visible subject. The reference was not changed.','matte');
      const key=randomUUID(),file=join(media,key),staged=file+'.part';
      const next={...meta,inspection,alpha:true,flags:[...inspection.warnings],...(sequenceJob?{cutoutSource:r.id}:{matteOf:r.id}),matteMethod:method,seconds:0,rights:meta.rights};
      try{
        const fd=await open(staged,'wx',0o600);
        try{await fd.writeFile(result.png);await fd.sync();}finally{await fd.close();}
        await rename(staged,file);
        tx(()=>{
          const now=Date.now(),asset=get('SELECT name FROM assets WHERE id=?',r.id);
          run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',key,r.scene_id,(asset?.name??'image').replace(/\.png$/,'')+(refine?' refined cutout.png':' no background.png'),'image/png',result.png.length,now);
          run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,?)",
            key,sequenceJob??r.job_id,r.scene_id,r.project_id,JSON.stringify(next),now,selected.requirement_id??r.requirement_id??null);
        });
      }catch(e){await Promise.all([rm(file,{force:true}),rm(staged,{force:true})]).catch(()=>{});throw e;}
      publish();return {id:key,removed:Math.round(result.removed*100)};
    }finally{
      if(beat)clearInterval(beat);
      if(owner){lock.release(owner);publish();exporter?.kick?.();}
    }
  }
  async function editCutout(id,strokes){
    const source=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",id);
    if(!source)throw err(404,'Artwork not found.');
    const meta=JSON.parse(source.meta);
    const prepared=meta.sequenceKey?get('SELECT asset_id FROM sequence_frame_versions WHERE project_id=? AND fingerprint=? AND original_id=?',source.project_id,meta.sequenceKey,id):null;
    if(meta.sequenceKey?!prepared||meta.needsAlpha===false:!meta.alpha||meta.kind==='background')
      throw err(409,'Choose a prepared transparent image to edit.');
    const owner=randomUUID();
    if(!lock.acquire('image-matte',owner))throw err(409,'Wait for the current image or render job to finish.');
    const key=randomUUID(),path=join(media,key),part=path+'.part';
    try{
      const original=await readFile(join(media,prepared?.asset_id??id));
      if(!validatePng(original).alpha)throw err(409,'This artwork was not prepared as a transparent cutout.');
      const edited=eraseCutout(original,strokes),geometry=describeFrame(edited,true);
      const inspection=inspectArtwork(edited,{alpha:true});
      if(inspection.blocking.length)throw new ImageError('The edit did not leave usable artwork.');
      const next={...meta,alpha:true,seconds:0,inspection,flags:[...inspection.warnings],matteMethod:'manual-erase-v1',
        ...(meta.sequenceKey?{cutoutSource:meta.cutoutSource??id}:{matteOf:meta.matteOf??id})};
      const fd=await open(part,'wx',0o600);
      try{await fd.writeFile(edited);await fd.sync();}finally{await fd.close();}
      await rename(part,path);
      tx(()=>{
        const now=Date.now(),asset=get('SELECT name FROM assets WHERE id=?',id);
        run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',key,source.scene_id,(asset?.name??'Artwork').replace(/\.png$/i,'')+' edited cutout.png','image/png',edited.length,now);
        run("INSERT INTO imagegen_results (id,job_id,scene_id,project_id,state,meta,created,requirement_id) VALUES (?,?,?,?,'candidate',?,?,?)",
          key,source.job_id,source.scene_id,source.project_id,JSON.stringify(next),now,source.requirement_id);
        if(prepared)run('INSERT INTO sequence_frame_versions VALUES (?,?,?,?,?,?,?)',source.project_id,meta.sequenceKey,key,key,
          JSON.stringify(geometry),createHash('sha256').update(edited).digest('hex'),now);
      });
      return {id:key,message:'Edited cutout saved as a draft. Existing approvals are unchanged.'};
    }catch(e){
      await Promise.all([rm(path,{force:true}),rm(part,{force:true})]).catch(()=>{});
      if(e instanceof ImageError)throw err(422,e.message,'matte');
      throw e;
    }finally{lock.release(owner);publish();exporter?.kick?.();}
  }
  function discard(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state!='discarded'",resultId);
    if(!r)throw err(404,'Generated image not found.');
    if(get('SELECT id FROM asset_requirements WHERE chosen_asset_id=?',r.id)||get('SELECT asset_id FROM sequence_frames WHERE original_id=? OR asset_id=?',r.id,r.id)||get('SELECT id FROM library_entries WHERE asset_id=? AND approved IS NOT NULL',r.id))throw err(409,'This artwork is approved or used as a reference. Keep it or explicitly approve another version first.');
    if(get('SELECT id FROM scenes WHERE asset_id=?',r.id))throw err(409,'This image is the scene’s current picture. Use another picture first.');
    run("UPDATE imagegen_results SET state='discarded' WHERE id=?",r.id);
    publish();return {id:r.id};
  }
  /** Undo a discard: the image returns to the candidate pool. It never becomes the scene picture or an approved version by itself. */
  function restore(resultId){
    const r=get("SELECT * FROM imagegen_results WHERE id=? AND state='discarded'",resultId);
    if(!r)throw err(404,'Discarded image not found.');
    run("UPDATE imagegen_results SET state='candidate' WHERE id=?",r.id);
    publish();return {id:r.id};
  }
  return {pendingTargets,generationRevision,referenceCompatibility,resolveFrameReference,requirements,status,manageModel,deleteCheckpoint,saveSettings,settings,prompt,generate,generateSequences,inspectSequences,segmentFrame,batch,planBatch,recover,use,unuse,discard,restore,removeBackground,editCutout,results,referenceResults,stateResults,jobIds,retryJob,retryableJobs,
    cancel(id){
      const t=active.get(id);
      if(t){t.controller.abort(err(409,'Cancelled.','cancelled'));return true;}
      if(!get("SELECT g.job_id FROM imagegen_jobs g JOIN jobs j ON j.id=g.job_id WHERE g.job_id=? AND j.state='queued'",id))return false;
      endWaiting(id,'cancelled','Cancelled','Cancelled while waiting. Nothing was generated.');return true;
    },
    async close(){closing=true;clearTimeout(progressTimer);await installer.close();const tasks=[...active.values()];for(const t of tasks)t.controller.abort();await Promise.allSettled(tasks.map(t=>t.promise));},
  };
}
