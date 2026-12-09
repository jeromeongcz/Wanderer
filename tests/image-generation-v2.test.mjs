import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileImagePrompt,migrateVisualConfig,chooseGenerationMethod,chooseFullFrameMethod,selectShotReference,shotReferenceConditioning,generationPreset,stableSeed,poseDurations,workload} from '../app/shared/image-generation-v2.ts';
import {discoverRegistry,routeCheckpoint} from '../app/server/imagegen/registry.mjs';
import {buildWorkflow,models,validateWorkflow} from '../app/server/imagegen/workflow.mjs';
import {inspectArtwork} from '../app/server/imagegen/inspection.mjs';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {createStore} from '../app/server/store.mjs';
import {createCreative} from '../app/server/creative/engine.mjs';
import {configDefault,settingsInput} from '../app/server/creative/schema.mjs';
import {createArtwork} from '../app/server/artwork/library.mjs';
import {createRequirements} from '../app/server/imagegen/requirements.mjs';
import {createImageGen} from '../app/server/imagegen/engine.mjs';
import {createHeavyLock} from '../app/server/heavy-lock.mjs';
import {createSequenceProduction} from '../app/server/sequence/production.mjs';
import {planAssets} from '../app/server/sequence/assets.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {renderingStyleRegistry,renderingStyles,renderingStyleRegistryVersion} from '../app/shared/rendering-styles.ts';

function image(w=32,h=32,n=1){const rgba=Buffer.alloc(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;rgba[i]=n*20;rgba[i+1]=y%255;rgba[i+2]=x%255;rgba[i+3]=x>w*.25&&x<w*.75&&y>h*.1&&y<h*.9?255:0;}return encodePng({width:w,height:h,rgba});}
const wait=async(fn)=>{for(let i=0;i<200;i++){const r=fn();if(r)return r;await new Promise(r=>setTimeout(r,5));}assert.fail('Timed out');};
async function harness(t,{nodes=true,styleTransfer=false,style='Photorealistic',quality='Draft',generation={},checkpoints=['sd_xl_base_1.0.safetensors','animagine-xl-3.1.safetensors'],modify=()=>{},objects=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'wanderer-v2-')),media=join(dir,'media');await mkdir(media);
 const store=createStore(join(dir,'db.sqlite')),events=[],jobs=new Map(),submissions=[];
 const publish=()=>events.push(store.all('SELECT stage,state,done,total FROM jobs'));
 const creative=createCreative({store,publish,adapters:{}}),artwork=createArtwork({store,media,publish}),requirements=createRequirements({store,publish,artwork}),lock=createHeavyLock({store});
 let fail=0,hold=false;
 const fetchImpl=async(url,opt={})=>{
  const u=new URL(url),path=u.pathname;let data={};
  if(path==='/system_stats')data={system:{comfyui_version:'mock-v2',ram_total:16e9,ram_free:4e9}};
  else if(path==='/object_info/CheckpointLoaderSimple')data={CheckpointLoaderSimple:{input:{required:{ckpt_name:[checkpoints]}}}};
  else if(path.startsWith('/object_info/')){
   const node=path.split('/').at(-1),opts={ipadapter_file:[['ip-adapter-plus_sdxl_vit-h.safetensors']],clip_name:[['CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors']],control_net_name:[['openpose-sdxl.safetensors']],...(styleTransfer?{weight_type:[['linear','style transfer']]}:{})};
   if(!nodes)return Response.json({}, {status:404});data={[node]:{input:{required:opts}}};
  }else if(path==='/upload/image')data={name:opt.body.get('image').name,type:'temp',subfolder:''};
  else if(path==='/prompt'){
   const b=JSON.parse(opt.body);submissions.push(b);jobs.set(b.prompt_id,{workflow:b.prompt,state:fail-->0?'failed':'completed',index:submissions.length});data={prompt_id:b.prompt_id};
  }else if(path.startsWith('/api/jobs/')){
   const id=path.split('/')[3],j=jobs.get(id);
   if(path.endsWith('/cancel')){if(j)j.state='cancelled';return Response.json({cancelled:true});}
   if(!j)return Response.json({error:'Job not found'}, {status:404});data={status:j.state==='cancelled'?'cancelled':hold?'in_progress':j.state};
  }else if(path.startsWith('/history/')){
   const id=path.split('/').at(-1),j=jobs.get(id);data={[id]:{outputs:{7:{images:[{filename:id+'.png',type:'temp'}]}}}};
  }else if(path==='/view'){
   const j=jobs.get(u.searchParams.get('filename').slice(0,-4)),size=j.workflow[4].inputs;return new Response(image(size.width,size.height,j.index));
  }else if(path==='/internal/folder_paths')data={};
  else return Response.json({}, {status:404});
  return Response.json(data);
 };
 const imagegen=createImageGen({store,media,publish,lock,requirements,clientOptions:{fetchImpl,WebSocketImpl:null,pollMs:1}});
 const sequences=createSequenceProduction({store,creative,imagegen,publish,media,lock});
 t.after(async()=>{await imagegen.close();await sequences.close();await artwork.close();await creative.close();store.close();await rm(dir,{recursive:true,force:true});});
 const id='v2-project';store.run('INSERT INTO projects (id,title,format,kind,premise,updated) VALUES (?,?,?,?,?,?)',id,'Forest','9:16','Folklore','A forest',Date.now());
 const config={...configDefault,quality,duration:8,renderingStyle:style,generation:{characterConsistency:false,environmentConsistency:false,...generation},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
 creative.saveConfig(id,{version:0,config});
 const draft=forestPlan();for(const q of draft.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>['background','character','camera','environment'].includes(s.kind));
 // Objects a shot uses are required references now; most fixtures test other things and keep the shots object-free.
 if(!objects)for(const q of draft.scenes[0].production.shots)q.objectIds=[];
 modify(draft);
 const saved=creative.saveDraft(id,{version:1,draft});creative.approve(id,{version:saved.version,continue:true});
 return {id,dir,store,media,fetchImpl,creative,artwork,requirements,imagegen,sequences,lock,events,submissions,draft,fail:n=>{fail=n;},hold:value=>{hold=value;},job:id=>store.get('SELECT * FROM jobs WHERE id=?',id)};
}

const productionAssets=async(h,body)=>{
 const first=await h.sequences.productionAssets(h.id,body);
 return first.needsInspection?h.sequences.productionAssets(h.id,{...body,inspectionId:(await h.imagegen.planBatch(h.id,{scope:'selected',requirementIds:first.requirementIds})).inspectionId}):first;
};
// Reference generation runs exactly an inspected recipe.
const inspectedBatch=async(h,body)=>h.imagegen.batch(h.id,{inspectionId:(await h.imagegen.planBatch(h.id,body)).inspectionId,confirm:body.confirm});
test('V2 status preserves legacy null keys for absent built-in checkpoints',async t=>{
 const checkpoints=['sd_xl_base_1.0.safetensors'];
 const h=await harness(t,{checkpoints});
 assert.deepEqual((await h.imagegen.status()).installed,{sdxl:checkpoints[0],animagine:null});
 checkpoints.splice(0,1,'animagine-xl-3.1.safetensors');
 assert.deepEqual((await h.imagegen.status()).installed,{sdxl:null,animagine:checkpoints[0]});
 checkpoints.length=0;
 assert.deepEqual((await h.imagegen.status()).installed,{sdxl:null,animagine:null});
});

test('all 18 rendering techniques validate and compile with local previews and explicit guidance',async()=>{
 assert.equal(renderingStyles.length,18);
 assert.equal(new Set(renderingStyleRegistry.map(s=>s.id)).size,18);
 for(const style of renderingStyleRegistry){
  assert.ok((await readFile(join(process.cwd(),'public',style.thumbnail))).length>0);
  const config=settingsInput({...configDefault,renderingStyle:style.name});
  assert.equal(config.renderingStyle,style.name);
  const prompt=compileImagePrompt({style:style.name,subject:'A traveler',pose:'raising a lantern',kind:'character',role:'character-reference'});
  assert.ok(prompt.positive.includes(style.name));
  assert.ok(prompt.positive.toLowerCase().includes(style.positive.split(',')[0].toLowerCase()));
  assert.equal(prompt.compiler.styleRegistryVersion,renderingStyleRegistryVersion);
 }
 assert.doesNotMatch(compileImagePrompt({style:'Watercolor'}).negative,/\bblurry\b/);
 assert.match(compileImagePrompt({style:'Pixel Art'}).negative,/smooth interpolation/);
 assert.equal(migrateVisualConfig({renderingStyle:'Illustrated'}).renderingStyle,'Illustrated');
});

test('V2 preferences migrate old styles without mutating legacy inputs and validate saved choices',()=>{
 const old={style:'Dark folklore',approved:['asset']},before=structuredClone(old);
 const c=migrateVisualConfig(old);assert.equal(c.visualTheme,'Dark folklore');assert.equal(c.renderingStyle,'Illustrated');assert.deepEqual(old,before);
 assert.equal(migrateVisualConfig({style:'Realistic'}).renderingStyle,'Photorealistic');
 assert.throws(()=>settingsInput({...configDefault,generation:{seed:-1}}));
 assert.equal(generationPreset('Premium',c.generation).steps,35);
 assert.equal(workload(12,3),2160);assert.throws(()=>workload(0,3));
});
test('compiler selects one subject, strips operational/style conflicts, bounds conditioning and stays deterministic',()=>{
 const input={subject:'Mara blue shirt',fields:{Hair:'black hair',Dialogue:'Lola speaks',Clothing:'blue shirt','Required poses':'laughing, crying, lying down',Personality:'talkative'},pose:'eyes lift',positive:'Anime. animate at 30 fps. captions. 00:01. export video. detailed face',style:'Photorealistic',theme:'anime rural dread',negative:'blurry, blurry'};
 const a=compileImagePrompt(input);assert.deepEqual(a,compileImagePrompt(input));
 assert.match(a.positive,/Photorealistic/);assert.match(a.positive,/eyes lift/);assert.doesNotMatch(a.positive,/anime|Lola|fps|caption|export|00:|laughing|crying|talkative/i);
 assert.ok(a.positive.split(/\s+/).length<=72);assert.match(a.negative,/comic panels/);
 assert.equal((a.negative.match(/blurry/g)??[]).length,1);
});
test('registry requires real SDXL tensor evidence for expanded/custom checkpoints and style routing is explicit',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'wanderer-registry-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const name='JuggernautXL_test.safetensors',header=Buffer.from(JSON.stringify({'model.diffusion_model.input_blocks.0.0.weight':{shape:[320,4,3,3]},'model.diffusion_model.attn2.to_k.weight':{shape:[320,2048]},'conditioner.embedders.1.model':{shape:[1]}})),n=Buffer.alloc(8);n.writeBigUInt64LE(BigInt(header.length));await writeFile(join(dir,name),Buffer.concat([n,header]));
 const registry=await discoverRegistry(['animagine-xl-3.1.safetensors',name,'fake.safetensors'],[dir]);
 assert.equal(registry[1].verified,true);assert.equal(registry[2].compatible,false);
 assert.equal(routeCheckpoint({registry,style:'Photorealistic',global:'animagine'}).filename,name);
 assert.throws(()=>routeCheckpoint({registry,style:'Photorealistic',override:'animagine'}),/does not declare/);
 assert.equal((await discoverRegistry([name]))[0].compatible,false);
});
test('dynamic graph combines identity, pose, source latent and regional mask without dropping conditioning',()=>{
 const id='c931233a-1021-4222-ac74-19d431c9a93a',base={checkpoint:'sd_xl_base_1.0.safetensors',positive:'Mara',negative:'',width:576,height:1024,seed:9,...models.sdxl.defaults};
 for(const detect of [false,true])for(const mask of [false,true]){
  const reference={filename:`wanderer-ref-${id}.png [temp]`,adapter:'ip-adapter-plus_sdxl_vit-h.safetensors',clip:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',weight:.6};
  const pose={filename:`wanderer-pose-${id}.png [temp]`,model:'openpose-sdxl.safetensors',strength:.7,detect};
  const source={filename:`wanderer-source-${id}.png [temp]`,...(mask?{mask:`wanderer-mask-${id}.png [temp]`}:{})};
  const flow=buildWorkflow({...base,reference,pose,source,denoise:.32});assert.deepEqual(flow[5].inputs.model,['11',0]);assert.notDeepEqual(flow[5].inputs.latent_image,['4',0]);assert.equal(validateWorkflow(flow,{checkpoints:[base.checkpoint],reference,pose,source}),true);
 }
 assert.equal(chooseGenerationMethod({previous:true,change:'eyes lift'}).method,'expression-guided');
 assert.equal(chooseGenerationMethod({previous:true,reference:true,change:'wide to close-up'}).method,'reference-to-image');
 assert.deepEqual(chooseGenerationMethod({previous:true,reference:true,change:'elevator doors part to reveal an office'}),{method:'image-to-image',denoise:.65});
 assert.deepEqual(poseDurations(['0s - down','1.5s - up','3.5s - turn'],3,0,5),[1.5,2,1.5]);
 assert.throws(()=>poseDurations(['0s - down','0s - turn'],2,0,3));
 assert.equal(stableSeed('seq'),stableSeed('seq'));
});

test('full-frame prompts lead with shot composition before shared location context',()=>{
 const draft=forestPlan(),shot=draft.scenes[0].production.shots[0],sequence=shot.sequences.find(s=>s.kind==='background');
 sequence.fullFrame=true;sequence.alpha=false;
 shot.title='Newspaper reveal';shot.description='Extreme close-up of a newspaper opening to Mateo portrait';
 draft.environments[0].description='A long empty corridor with repeating overhead lights';
 const asset=planAssets(draft,{quality:'Draft',config:{renderingStyle:'Illustrated'}}).assets.find(a=>a.fullFrame);
 assert.ok(asset.prompt.includes('Extreme close-up of a newspaper'));
 assert.ok(asset.prompt.indexOf('Extreme close-up of a newspaper')<asset.prompt.indexOf('long empty corridor'));
});

test('After Hours reference decisions follow shot focus and independent consistency settings',()=>{
 const refs=[{id:'tower',name:'Night Office Tower',kind:'background',enabled:true,available:true},
  {id:'mateo',name:'Mateo',kind:'character',enabled:true,available:true},
  {id:'indicator',name:'Floor indicator',kind:'object',enabled:true,available:true}];
 assert.equal(selectShotReference(refs,'Medium shot of Mateo waiting for the elevator').selectedId,'mateo');
 assert.equal(selectShotReference(refs,'Close-up of the Floor indicator showing the wrong number').selectedId,'indicator');
 assert.equal(selectShotReference(refs,'Wide establishing view of the empty office').selectedId,'tower');
 const independent=selectShotReference(refs.map(r=>({...r,enabled:r.kind!=='background'})),'Wide establishing view');
 assert.notEqual(independent.selectedId,'tower');
 assert.match(independent.references.find(r=>r.id==='tower').reason,/disabled/);
 assert.equal(selectShotReference(refs.map(r=>({...r,available:false})),'Portrait').selectedId,null);
});

test('full-frame dispatch selects the approved character rather than the sequence environment',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true,environmentConsistency:true},modify:d=>{
  for(const scene of d.scenes)for(const shot of scene.production.shots){
   shot.fields.Framing='Medium portrait reaction';shot.sequences=shot.sequences.filter(s=>s.kind==='background');
   shot.sequences[0].fullFrame=true;shot.sequences[0].alpha=false;
  }
 }});
 h.requirements.sync(h.id);
 const job=await inspectedBatch(h,{scope:'selected',requirementIds:h.requirements.list().map(r=>r.id),confirm:true});
 await wait(()=>h.job(job.id).state!=='running');
 for(const r of h.requirements.list()){
  const result=h.imagegen.results().find(x=>x.requirement_id===r.id);
  await h.requirements.approve(r.id,{resultId:result.id});
 }
 const row=h.sequences.inspect(h.id).assets.find(x=>x.fullFrame);
 const item=(await h.sequences.inspectGeneration(h.id,row.uses[0])).items[0];
 assert.equal(item.reference.libraryId,h.requirements.list().find(r=>r.kind==='character').library_id);
 assert.ok(item.referenceSelection.references.some(r=>r.kind==='background'&&!r.selected));
 assert.equal(item.reference.purpose,'character-identity');assert.equal(item.reference.weight,.45);assert.equal(item.reference.startAt,.25);assert.equal(item.reference.endAt,.85);
});

test('Night Office Tower and Mateo readiness includes outdated and missing full-frame identities',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true,environmentConsistency:true},modify:d=>{
  const old=d.characters[0].name;d.characters[0].name='Mateo Reyes';d.environments[0].name='Night Office Tower';
  for(const scene of d.scenes){scene.characters=scene.characters.map(n=>n===old?'Mateo Reyes':n);scene.environment='Night Office Tower';
   for(const shot of scene.production.shots){shot.sequences=shot.sequences.filter(s=>s.kind==='background');shot.sequences[0].fullFrame=true;shot.sequences[0].alpha=false;}}
 }});
 h.requirements.sync(h.id);
 const environment=h.requirements.list().find(r=>r.kind==='background');
 const job=await inspectedBatch(h,{scope:'selected',requirementIds:[environment.id],confirm:true});
 await wait(()=>h.job(job.id).state!=='running');
 const candidate=h.imagegen.results().find(r=>r.requirement_id===environment.id);
 await h.requirements.approve(environment.id,{resultId:candidate.id});
 const saved=JSON.parse(h.store.get('SELECT draft FROM creative_plans WHERE project_id=?',h.id).draft);
 saved.environments[0].description='Changed tower architecture';
 h.store.run('UPDATE creative_plans SET draft=? WHERE project_id=?',JSON.stringify(saved),h.id);
 const state=h.sequences.inspect(h.id);
 assert.equal(state.referenceReadiness.find(r=>r.name==='Mateo Reyes').stage,'missing');
 assert.equal(state.referenceReadiness.find(r=>r.name==='Night Office Tower').stage,'outdated');
 assert.equal(state.referenceNeeds.length,2);
 assert.equal(state.missingReferences.length,1);
 assert.equal(h.requirements.one(environment.id).chosen_asset_id,candidate.id);
});

test('automatic full-frame environment reference guides style without fixing camera geometry',async t=>{
 const h=await harness(t,{styleTransfer:true,generation:{environmentConsistency:true}});
 const scene=h.store.get('SELECT id FROM scenes WHERE project_id=?',h.id).id,asset='environment-ref';
 await writeFile(join(h.media,asset),image());
 h.store.run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',asset,scene,'tower.png','image/png',100,Date.now());
 const entry=await h.artwork.promote(asset,{title:'Tower corridor',role:'Background',license:'Fixture',tags:[],parent:null});h.artwork.approve(entry.id);
 const project=h.store.get('SELECT * FROM projects WHERE id=?',h.id);
 const row={sceneId:scene,fingerprint:'shot-ref',baseFingerprint:'shot-ref',name:'Elevator interior',role:'full-frame',fullFrame:true,
   subjectId:'tower',subjectName:'Tower',identityRefs:[entry.id],styleRefs:[],prompt:'Inside the elevator, closed doors',negative:'',alpha:false,
   frame:0,change:'closed doors',sequenceId:'elevator',referenceOutdated:false};
 const automatic=(await h.imagegen.inspectSequences(project,[row]))[0];
 assert.equal(automatic.reference.styleOnly,true);assert.equal(automatic.reference.weight,.35);
 const explicit=(await h.imagegen.inspectSequences(project,[row],{referenceId:entry.id}))[0];
 assert.equal(explicit.reference.styleOnly,undefined);
 const calibrated=(await h.imagegen.inspectSequences(project,[row],{frame:0,referenceId:entry.id,referenceWeight:.25,referenceStart:.1,referenceEnd:.65}))[0];
 assert.equal(calibrated.reference.weight,.25);assert.equal(calibrated.reference.startAt,.1);assert.equal(calibrated.reference.endAt,.65);
 assert.ok(calibrated.warnings.some(w=>w.includes('Explicit conditioning adjustment')));
 await assert.rejects(h.imagegen.inspectSequences(project,[row],{frame:0,referenceId:entry.id,referenceStart:.9,referenceEnd:.2}),/end after it starts/);
 const emptyState={...row,visualContext:{explicitVisibility:true,identities:[],focus:'environment',framing:'Empty elevator interior'}};
 const offState=(await h.imagegen.inspectSequences(project,[emptyState],{referenceId:entry.id}))[0];
 assert.equal(offState.reference.libraryId,entry.id);
 assert.equal(offState.referenceSelection.selectedId,entry.id);
 assert.ok(offState.referenceSelection.references.some(r=>r.id===entry.id&&r.selected&&r.kind==='unverified'));
 assert.ok(offState.warnings.some(w=>w.includes('not verified as suitable')));
});
test('local inspection compares decoded pixels, validates integrity and reports semantic uncertainty',()=>{
 const bytes=image(),first=inspectArtwork(bytes,{width:32,height:32,alpha:true}),second=inspectArtwork(bytes,{previous:first});
 assert.ok(second.warnings.some(x=>/Identical/.test(x)));assert.deepEqual(second.unverified,['subject identity','pose semantics','shot composition','environment continuity','visible text legibility','comic panel layout','rendering style']);
 assert.ok(!second.warnings.some(x=>/uniform sampled luminance/.test(x)));assert.equal(second.version,2);
 const flat=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255)});
 assert.ok(inspectArtwork(flat).warnings.some(x=>/uniform sampled luminance/.test(x)));
 assert.throws(()=>inspectArtwork(bytes,{width:64,height:64}));assert.throws(()=>inspectArtwork(bytes.subarray(0,30)));
});
test('integrated dispatch uses project quality/style, saves immutable routing, preserves approvals and supports targeted retry',async t=>{
 const h=await harness(t,{quality:'Cinematic'});h.fail(1);
 const report=h.sequences.inspect(h.id),a=report.assets.find(a=>a.role==='character'),scope=a.uses[0];
 const inspect=await h.sequences.inspectGeneration(h.id,scope),item=inspect.items[0];
 assert.equal(item.model,'sdxl');assert.equal(item.width,648);assert.equal(item.steps,28);assert.equal(item.seed,stableSeed(a.fingerprint));
 assert.equal(item.reference,null);
 const started=await h.sequences.generate(h.id,scope);await wait(()=>h.job(started.id).state!=='running');
 assert.equal(h.job(started.id).state,'completed',h.job(started.id).detail);assert.equal(h.submissions.length,2);
 const result=h.imagegen.results()[0];assert.equal(result.meta.checkpoint,'sd_xl_base_1.0.safetensors');assert.equal(result.meta.renderingStyle,'Photorealistic');assert.equal(result.meta.method,'text-to-image');
 assert.equal(h.store.get('SELECT attempts FROM imagegen_image_tasks WHERE job_id=?',started.id).attempts,1);
 assert.ok(h.events.some(rows=>rows.some(j=>/retry/.test(j.stage))));
 await assert.rejects(h.sequences.generate(h.id,scope),/No missing/);
 assert.equal(h.lock.holder(),null);
});
test('production resolves reference prerequisites, versions and shared physical identities before scene generation',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true,environmentConsistency:true}});const started=await productionAssets(h,{confirm:true});
 assert.equal(started.references,true);await wait(()=>h.job(started.id).state!=='running');
 const pending=await productionAssets(h,{confirm:true});assert.equal(pending.awaitingApproval,true);
 for(const r of h.requirements.list()){
  const result=h.imagegen.results().find(a=>a.requirement_id===r.id);if(result)await h.requirements.approve(r.id,{resultId:result.id});
 }
 const char=h.requirements.list().find(r=>r.kind==='character');
 const twin=h.requirements.add(h.id,{kind:'character',name:'Supernatural duplicate'});h.requirements.update(twin.id,{identitySource:char.id});
 assert.equal(h.requirements.referenceFor(h.id,'character','Supernatural duplicate').chosen_asset_id,char.chosen_asset_id);
 assert.equal(h.requirements.one(char.id).versions.length,1);
 assert.throws(()=>h.imagegen.discard(char.chosen_asset_id),/approved|reference/);
 const a=h.sequences.inspect(h.id).assets.find(a=>a.role==='character');const inspect=await h.sequences.inspectGeneration(h.id,a.uses[0]);assert.ok(inspect.items[0].reference);
 const environment=h.requirements.list().find(r=>r.kind==='background');
 await assert.rejects(h.sequences.inspectGeneration(h.id,{...a.uses[0],referenceId:environment.library_id}),/different asset role/);
 const generated=await h.sequences.generate(h.id,a.uses[0]);await wait(()=>h.job(generated.id).state!=='running');assert.equal(h.job(generated.id).state,'completed',h.job(generated.id).detail);
 const flow=h.submissions.at(-1).prompt;assert.equal(flow[11].class_type,'IPAdapterAdvanced');
});
test('required conditioning fails before dispatch and paid/provider calls never occur',async t=>{
 const h=await harness(t,{nodes:false,generation:{characterConsistency:true,environmentConsistency:true}});h.requirements.sync(h.id);
 const r=h.requirements.list().find(r=>r.kind==='character'),scene=h.store.get('SELECT id FROM scenes WHERE project_id=?',h.id).id,asset='ref-local';
 await writeFile(join(h.media,asset),image());h.store.run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',asset,scene,'reference.png','image/png',100,Date.now());
 const entry=await h.artwork.promote(asset,{title:'Reference',role:'Character',license:'Fixture',tags:[],parent:null});h.artwork.approve(entry.id);h.store.run('UPDATE asset_requirements SET chosen_asset_id=?,library_id=? WHERE id=?',asset,entry.id,r.id);
 const a=h.sequences.inspect(h.id).assets.find(a=>a.role==='character');await assert.rejects(h.sequences.generate(h.id,a.uses[0]),/IP-Adapter/);assert.equal(h.submissions.length,0);
});
test('legacy asset keys survive compiler migration and changed specifications invalidate them',()=>{
 const draft=forestPlan(),legacy=planAssets(draft,{quality:'Draft'}),key=legacy.assets[0].fingerprint;
 const v2=planAssets(draft,{quality:'Draft',config:{renderingStyle:'Photorealistic'},preservedFingerprints:new Set([key]),approvedAssets:[{fingerprint:key,assetId:'approved',approved:true}]});
 assert.equal(v2.assets[0].fingerprint,key);assert.equal(v2.assets[0].assetId,'approved');
 draft.environments[0].description='Changed architecture';assert.notEqual(planAssets(draft,{quality:'Draft',config:{renderingStyle:'Photorealistic'},preservedFingerprints:new Set([key])}).assets[0].fingerprint,key);
});


test('accepted previous frame drives img2img for small changes while deterministic keyframe times survive compilation',async t=>{
 const h=await harness(t,{modify:d=>{for(const q of d.scenes[0].production.shots)for(const s of q.sequences)if(s.kind==='character'){s.action='subtle expression change';s.loop=false;}}});
 const seq=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character'),scope={sequenceId:seq.id,frame:0};
 const started=await h.sequences.generate(h.id,scope);await wait(()=>h.job(started.id).state!=='running');
 const row=h.sequences.inspect(h.id).assets.find(a=>a.uses.some(u=>u.sequenceId===seq.id&&u.frame===0)),candidate=row.candidates[0];
 const prepared=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});await wait(()=>h.job(prepared.id).state!=='running');
 h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});
 const next=await h.sequences.inspectGeneration(h.id,{sequenceId:seq.id,frame:1});assert.equal(next.items[0].method,'expression-guided');assert.equal(next.items[0].source.asset,candidate.id);
 const generated=await h.sequences.generate(h.id,{sequenceId:seq.id,frame:1});await wait(()=>h.job(generated.id).state!=='running');
 assert.ok(Object.values(h.submissions.at(-1).prompt).some(n=>n.class_type==='VAEEncode'));
 assert.equal(h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).binding.original_id,candidate.id);
 const second=h.sequences.inspect(h.id).assets.find(a=>a.uses.some(u=>u.sequenceId===seq.id&&u.frame===1));
 const secondCandidate=second.candidates[0];
 const preparedSecond=h.sequences.prepare(h.id,{fingerprint:second.fingerprint,candidateId:secondCandidate.id});
 await wait(()=>h.job(preparedSecond.id).state!=='running');
 h.sequences.approveFrames(h.id,{fingerprint:second.fingerprint,candidateId:secondCandidate.id});
 const replacement=await h.sequences.generate(h.id,{...scope,replace:true,confirm:true});await wait(()=>h.job(replacement.id).state!=='running');
 const newer=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates.find(c=>c.id!==candidate.id);
 const preparedNew=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:newer.id});await wait(()=>h.job(preparedNew.id).state!=='running');
 const approval=h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:newer.id});
 assert.equal(approval.dependentFrames,1);
 const stale=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===second.fingerprint);
 assert.equal(stale.binding.approved,null);assert.equal(stale.lifecycle.status,'outdated');assert.equal(stale.lifecycle.approved,false);assert.equal(stale.lifecycle.needsGeneration,true);
 assert.equal(stale.candidates.find(c=>c.id===secondCandidate.id).sourceOutdated,true);
 assert.throws(()=>h.sequences.approveFrames(h.id,{fingerprint:second.fingerprint,candidateId:secondCandidate.id}),/outdated source/);
 assert.throws(()=>h.sequences.approveFrames(h.id,{fingerprint:second.fingerprint}),/No new prepared/);
 const regenerated=await h.sequences.generate(h.id,{sequenceId:seq.id,frame:1});await wait(()=>h.job(regenerated.id).state!=='running');
 assert.equal(h.job(regenerated.id).state,'completed',h.job(regenerated.id).detail);
 const refreshed=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===second.fingerprint);
 const fresh=refreshed.candidates.find(c=>c.id!==secondCandidate.id);
 assert.equal(fresh.meta.source.asset,newer.id);assert.equal(fresh.sourceOutdated,false);
 assert.equal(refreshed.lifecycle.needsGeneration,false);assert.equal(refreshed.lifecycle.approved,false);
 const prep=h.sequences.prepare(h.id,{fingerprint:second.fingerprint,candidateId:fresh.id});await wait(()=>h.job(prep.id).state!=='running');
 const accepted=h.sequences.approveFrames(h.id,{fingerprint:second.fingerprint});assert.equal(accepted.approved,1);
 const final=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===second.fingerprint);
 assert.equal(final.binding.original_id,fresh.id);assert.equal(final.lifecycle.approved,true);assert.equal(final.lifecycle.status,'approved');
 assert.ok(final.candidates.some(c=>c.id===secondCandidate.id&&c.sourceOutdated));
 // A targeted correction using the currently approved version of the same
 // state must remain current after replacing that version.
 const edited=await h.sequences.generate(h.id,{sequenceId:seq.id,frame:1,replace:true,confirm:true,sourceId:fresh.id});await wait(()=>h.job(edited.id).state!=='running');
 assert.equal(h.job(edited.id).state,'completed',h.job(edited.id).detail);
 const corrected=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===second.fingerprint).candidates.find(c=>c.id!==fresh.id&&c.id!==secondCandidate.id);
 assert.equal(corrected.meta.source.asset,fresh.id);
 const prepCorrection=h.sequences.prepare(h.id,{fingerprint:second.fingerprint,candidateId:corrected.id});await wait(()=>h.job(prepCorrection.id).state!=='running');
 assert.equal(h.sequences.approveFrames(h.id,{fingerprint:second.fingerprint,candidateId:corrected.id}).approved,1);
 const editedFinal=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===second.fingerprint);
 assert.equal(editedFinal.lifecycle.approved,true);assert.equal(editedFinal.binding.original_id,corrected.id);
 assert.equal(editedFinal.candidates.find(c=>c.id===corrected.id).sourceOutdated,false);
});

test('cancel and duplicate prevention share the render lock and preserve completed assets',async t=>{
 const h=await harness(t);h.hold(true);const a=h.sequences.inspect(h.id).assets[0];
 const started=await h.sequences.generate(h.id,a.uses[0]);await wait(()=>h.submissions.length===1);
 await assert.rejects(h.sequences.generate(h.id,a.uses[0]),/already being generated|heavy job/);
 assert.equal(h.imagegen.cancel(started.id),true);await wait(()=>h.job(started.id).state==='cancelled');assert.equal(h.lock.holder(),null);assert.equal(h.imagegen.results().length,0);
});

test('reference and style conditioning are independently chained and rejected when the node lacks style transfer',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true,environmentConsistency:true}});h.requirements.sync(h.id);const ready=await productionAssets(h,{confirm:true});await wait(()=>h.job(ready.id).state!=='running');
 for(const r of h.requirements.list()){const c=h.imagegen.results().find(x=>x.requirement_id===r.id);if(c)await h.requirements.approve(r.id,{resultId:c.id});}
 const refs=h.requirements.list(),a=h.sequences.inspect(h.id).assets.find(a=>a.role==='character');
 await assert.rejects(h.sequences.inspectGeneration(h.id,{...a.uses[0],styleReferenceId:refs[0].library_id}),/style transfer/);
 const id='c931233a-1021-4222-ac74-19d431c9a93a';
 const flow=buildWorkflow({checkpoint:'sd_xl_base_1.0.safetensors',positive:'Mara',negative:'',width:576,height:1024,seed:2,...models.sdxl.defaults,
 reference:{filename:`wanderer-ref-${id}.png [temp]`,adapter:'ip-adapter-plus_sdxl_vit-h.safetensors',clip:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',weight:.6,styleReference:{filename:`wanderer-style-${id}.png [temp]`,weight:.3}}});
 assert.deepEqual(flow[13].inputs.model,['11',0]);assert.equal(flow[13].inputs.weight_type,'style transfer');assert.deepEqual(flow[5].inputs.model,['13',0]);
});

test('Mara/Lola fixture retains exact pose timing and a thirty-second native composition contract',async()=>{
 const {horrorPlan}=await import('../benchmarks/image-generation-v2/plan.mjs');const {validatePlan}=await import('../app/server/creative/schema.mjs');const {compileShots}=await import('../app/server/sequence/assemble.mjs');const {sequenceFrame}=await import('../app/shared/sequence-frame.ts');
 const config={...configDefault,duration:30,quality:'Draft',renderingStyle:'Photorealistic'};
 const draft=validatePlan(horrorPlan(),config,'Folklore',true,{production:true,requireV2:true,requireSequences:true}),plan=planAssets(draft,{quality:'Draft',config});
 const prepared=new Map(plan.assets.map(a=>[a.fingerprint,{assetId:a.fingerprint,digest:a.fingerprint,geometry:{w:64,h:64,x:0,y:0,width:64,height:64}}]));
 const shots=compileShots(draft,plan,prepared,{allowAudio:true});assert.equal(shots.reduce((n,s)=>n+s.seconds,0),30);
 const mara=shots[0].layers.find(l=>l.subjectId==='mara');assert.deepEqual(mara.frames.map(f=>f.duration),[1.5,2,1.5]);assert.equal(sequenceFrame(mara,1.5).src,mara.frames[1].src);assert.equal(sequenceFrame(mara,3.5).src,mara.frames[2].src);
});


test('restart recovery reattaches the current image and completes remaining persisted tasks without duplicates',async t=>{
 const h=await harness(t);h.hold(true);
 const sequence=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
 const started=await h.sequences.generate(h.id,{sequenceId:sequence.id,confirm:true});await wait(()=>h.submissions.length===1);
 await h.imagegen.close();assert.equal(h.job(started.id).state,'running');h.hold(false);
 const restored=createImageGen({store:h.store,media:h.media,publish:()=>{},lock:h.lock,requirements:h.requirements,clientOptions:{fetchImpl:h.fetchImpl,WebSocketImpl:null,pollMs:1}});
 try{await restored.recover();await wait(()=>h.job(started.id).state!=='running');
  assert.equal(h.job(started.id).state,'completed',h.job(started.id).detail);assert.equal(h.submissions.length,4);assert.equal(restored.results().length,4);assert.equal(h.lock.holder(),null);
  const counts=(await restored.status()).imageJobs.find(j=>j.job_id===started.id);assert.deepEqual([counts.completed,counts.remaining,counts.failed],[4,0,0]);
 }finally{await restored.close();}
});

test('safe checkpoint deletion moves only a discovered regular file inside model roots to recoverable Trash',async t=>{
 const {createInstaller}=await import('../app/server/imagegen/installer.mjs');
 const dir=await mkdtemp(join(tmpdir(),'wanderer-delete-'));t.after(()=>rm(dir,{recursive:true,force:true}));const root=join(dir,'models'),trash=join(dir,'trash');await mkdir(root);await mkdir(trash);
 await writeFile(join(root,'custom.safetensors'),'fixture');await writeFile(join(dir,'outside.safetensors'),'private fixture');await symlink(join(dir,'outside.safetensors'),join(root,'linked.safetensors'));
 const installer=createInstaller({files:{},trashDir:trash});
 await assert.rejects(installer.removeCheckpoint('../outside.safetensors',{checkpoints:[root]}),/not found/);
 await assert.rejects(installer.removeCheckpoint('linked.safetensors',{checkpoints:[root]}),/not found/);
 const result=await installer.removeCheckpoint('custom.safetensors',{checkpoints:[root]});assert.equal(await readFile(result.trashed,'utf8'),'fixture');assert.equal(await readFile(join(dir,'outside.safetensors'),'utf8'),'private fixture');
});

test('photo prompts retain explicit style exclusions without imposing them on anime projects',()=>{
 const photoreal=compileImagePrompt({style:'Photorealistic',negative:'anime, heavy painterly shading, faded colors'});
 assert.match(photoreal.negative,/anime, manga, cartoon rendering/);
 assert.match(photoreal.negative,/heavy painterly shading/);
 assert.doesNotMatch(compileImagePrompt({style:'Anime'}).negative,/\banime\b|manga/i);
});

test('batch conditions small changes on fresh candidates without automatically approving them',async t=>{
 const h=await harness(t,{modify:d=>{d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character').action='subtle expression change';}});
 const sequenceId=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character').id;
 const started=await h.sequences.generate(h.id,{sequenceId,confirm:true});
 await wait(()=>h.job(started.id).state!=='running');
 assert.equal(h.job(started.id).state,'completed',h.job(started.id).detail);
 assert.equal(h.submissions.length,4);
 assert.equal(Object.values(h.submissions[0].prompt).some(n=>n.class_type==='VAEEncode'),false);
 assert.ok(h.submissions.slice(1).every(b=>Object.values(b.prompt).some(n=>n.class_type==='VAEEncode')));
 const candidates=h.sequences.inspect(h.id).assets.filter(a=>a.uses.some(u=>u.sequenceId===sequenceId));
 assert.ok(candidates.every(a=>a.candidates.length===1&&!a.binding));
 assert.ok(candidates[1].candidates[0].meta.source.provisional);
});

test('failed frame pauses its dependent frames without burning more image generations',async t=>{
 const h=await harness(t,{modify:d=>{d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character').action='subtle expression change';}});
 const sequenceId=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character').id;
 h.fail(1);
 const started=await h.sequences.generate(h.id,{sequenceId,confirm:true});
 await wait(()=>h.job(started.id).state!=='running');
 assert.equal(h.job(started.id).state,'failed');
 assert.equal(h.submissions.length,1);
 const rows=h.store.all('SELECT state FROM imagegen_image_tasks WHERE job_id=? ORDER BY task_index',started.id);
 assert.deepEqual(rows.map(x=>x.state),['failed','blocked','blocked','blocked']);
 const retry=await h.sequences.generate(h.id,{sequenceId,frame:0});
 await wait(()=>h.job(retry.id).state!=='running');assert.equal(h.job(retry.id).state,'completed');
 const recovered=await h.sequences.generate(h.id,{sequenceId,confirm:true});
 await wait(()=>h.job(recovered.id).state!=='running');assert.equal(h.job(recovered.id).state,'completed');
 assert.equal(h.submissions.length,5);
});

test('legacy atmosphere does not silently become an explicit illustration preference',()=>{
 const legacy={...configDefault,style:'Dark folklore'};
 delete legacy.renderingStyle;
 const saved=settingsInput(legacy);
 assert.equal(saved.visualTheme,'Dark folklore');
 assert.equal(saved.renderingStyle,undefined);
 assert.equal(migrateVisualConfig(saved).requiresStyleConfirmation,true);
 assert.equal(migrateVisualConfig(saved,{'Art style':'Photorealistic horror'}).renderingStyle,'Photorealistic');
 assert.equal(migrateVisualConfig(saved,{'Art style':'Photorealistic horror'}).requiresStyleConfirmation,false);
 assert.equal(migrateVisualConfig(saved,{'Art style':'Not anime'}).requiresStyleConfirmation,true);
 assert.equal(migrateVisualConfig({...saved,renderingStyle:'Illustrated'},{'Art style':'Photorealistic horror'}).renderingStyle,'Illustrated');
});

test('enabled identity consistency blocks direct generation and allows only an explicit one-frame bypass',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true}});
 const asset=h.sequences.inspect(h.id).assets.find(a=>a.role==='character');
 const {sequenceId,frame}=asset.uses[0];
 const inspected=await h.sequences.inspectGeneration(h.id,{sequenceId,frame});
 assert.match(inspected.items[0].warnings.join(' '),/cannot generate yet/);
 await assert.rejects(h.sequences.generate(h.id,{sequenceId,frame}),/Approve a compatible/);
 await assert.rejects(h.sequences.generate(h.id,{sequenceId,confirm:true,bypassConsistency:true}),/Approve a compatible/);
 assert.equal(h.submissions.length,0);
 const start=await h.sequences.generate(h.id,{sequenceId,frame,bypassConsistency:true});
 await wait(()=>h.job(start.id).state!=='running');assert.equal(h.job(start.id).state,'completed');
 assert.match(h.imagegen.results()[0].meta.flags.join(' '),/Explicit one-frame bypass/);
});

test('appearance revisions preserve reference history and invalidate only dependent frames',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true}});
 h.requirements.sync(h.id);
 const traveler=h.requirements.list().find(x=>x.kind==='character');
 const job=await inspectedBatch(h,{scope:'selected',requirementIds:[traveler.id]});
 await wait(()=>h.job(job.id).state!=='running');
 const result=h.imagegen.results().find(x=>x.requirement_id===traveler.id);
 await h.requirements.approve(traveler.id,{resultId:result.id});
 const original=h.requirements.one(traveler.id);
 assert.equal(result.meta.identityRevision,original.identityRevision);
 const peer=h.requirements.add(h.id,{kind:'character',name:'Young Traveler'});
 h.requirements.update(peer.id,{identitySource:traveler.id});
 assert.equal(h.requirements.referenceFor(h.id,'character',peer.name).chosen_asset_id,result.id);
 const prior=h.sequences.inspect(h.id).assets;
 const edit=structuredClone(h.creative.read(h.id).draft);
 edit.characters[0].identity.fields.Personality='Quiet';
 h.store.run('UPDATE creative_plans SET draft=? WHERE project_id=?',JSON.stringify(edit),h.id);
 assert.equal(h.requirements.one(traveler.id).identityRevision,original.identityRevision);
 edit.characters[0].identity.fields.Hair='Silver braids';
 h.store.run('UPDATE creative_plans SET draft=? WHERE project_id=?',JSON.stringify(edit),h.id);
 const stale=h.requirements.one(traveler.id);
 assert.equal(stale.referenceStale,true);
 assert.equal(h.requirements.one(peer.id).referenceStale,true);
 assert.equal(h.requirements.referenceFor(h.id,'character',traveler.name),null);
 assert.equal(stale.versions[0].asset_id,result.id);
 await assert.rejects(h.requirements.approve(traveler.id,{resultId:result.id}),/older appearance/);
 const next=h.sequences.inspect(h.id).assets;
 assert.deepEqual(next.filter(x=>x.role==='background').map(x=>x.fingerprint),prior.filter(x=>x.role==='background').map(x=>x.fingerprint));
 assert.ok(next.filter(x=>x.role==='character').every(x=>x.referenceOutdated&&!prior.some(y=>y.fingerprint===x.fingerprint)));
 const freshJob=await inspectedBatch(h,{scope:'selected',requirementIds:[traveler.id]});
 await wait(()=>h.job(freshJob.id).state!=='running');
 const fresh=h.imagegen.results().find(x=>x.job_id===freshJob.id);
 const chosen=await h.requirements.approve(traveler.id,{resultId:fresh.id});
 assert.notEqual(chosen.libraryId,original.library_id);
 const scope=h.sequences.inspect(h.id).assets.find(x=>x.role==='character').uses[0];
 await assert.rejects(h.sequences.inspectGeneration(h.id,{...scope,referenceId:original.library_id}),/identity reference is outdated/);
 await h.requirements.approve(traveler.id,{resultId:result.id,confirmCurrentIdentity:true});
 assert.equal(h.requirements.one(traveler.id).referenceStale,false);
 assert.equal(h.requirements.one(traveler.id).versions.length,3);
 assert.equal(h.requirements.staleLibrary(h.id,original.library_id),false);
 assert.equal((await h.sequences.inspectGeneration(h.id,scope)).items[0].reference.version,3);
});

test('Jobs retry keeps successful candidates and repeats only unfinished saved recipes',async t=>{
 const h=await harness(t,{generation:{maxRetries:0}});
 h.requirements.sync(h.id);
 const character=h.requirements.list().find(x=>x.kind==='character');
 h.fail(1);
 const first=await inspectedBatch(h,{scope:'selected',requirementIds:[character.id],count:3});
 await wait(()=>h.job(first.id).state!=='running');
 assert.equal(h.imagegen.results().length,2);
 assert.ok(h.imagegen.retryableJobs().has(first.id));
 const before=h.submissions.map(x=>x.prompt[5].inputs.seed);
 const retry=await h.imagegen.retryJob(first.id);
 await wait(()=>h.job(retry.id).state!=='running');
 assert.equal(h.imagegen.results().length,3);
 assert.equal(h.submissions.length,4);
 assert.equal(h.submissions.at(-1).prompt[5].inputs.seed,before[0]);
 assert.equal(h.job(retry.id).state,'completed');
 await assert.rejects(h.imagegen.retryJob(first.id),/newer attempt/);
});

test('Jobs retry refuses a stale saved request without submitting any new image',async t=>{
 const h=await harness(t,{generation:{maxRetries:0}});
 const asset=h.sequences.inspect(h.id).assets.find(x=>x.role==='character');
 h.fail(1);
 const first=await h.sequences.generate(h.id,asset.uses[0]);
 await wait(()=>h.job(first.id).state!=='running');
 assert.ok(h.imagegen.retryableJobs().has(first.id));
 h.imagegen.saveSettings({quality:'high'});
 await assert.rejects(h.imagegen.retryJob(first.id),/settings or references changed/);
 assert.equal(h.submissions.length,1);
});

test('asset-aware prompts reserve room for pose and framing rather than truncating them after identity',()=>{
 const subject='A fictional traveler in a wool coat '.repeat(30);
 const input={subject,pose:'0s - lifts her eyes toward the window',perspective:'eye-level close-up',style:'Photorealistic',kind:'character'};
 const face=compileImagePrompt({...input,role:'expression'});
 const body=compileImagePrompt({...input,role:'character-reference'});
 assert.match(face.positive,/lifts her eyes toward the window/);
 assert.match(face.positive,/eye-level close-up/);
 assert.match(face.positive,/expression detail/);
 assert.match(body.positive,/full body head to toe/);
 assert.ok(face.positive.split(/\s+/).length<=72);
 assert.equal(face.previousPositive,compileImagePrompt(input).positive);
});

test('scoped production submits only references used by that sequence, not its scene peers',async t=>{
 const h=await harness(t,{generation:{characterConsistency:true,environmentConsistency:true}});
 const character=h.draft.scenes[0].production.shots[0].sequences.find(q=>q.kind==='character');
 const started=await productionAssets(h,{sequenceId:character.id,confirm:true});
 assert.equal(started.references,true);
 await wait(()=>h.job(started.id).state!=='running');
 const results=h.imagegen.results().filter(x=>x.job_id===started.id);
 assert.equal(results.length,1);
 assert.equal(h.requirements.one(results[0].requirement_id).kind,'character');
 assert.equal(h.submissions.length,1);
});

test('explicit checkpoint precedence distinguishes frame, project, global and automatic defaults',()=>{
 const registry=[
  {id:'sdxl',filename:'sdxl.safetensors',compatible:true,styles:['Photorealistic','Anime']},
  {id:'animagine',filename:'anime.safetensors',compatible:true,styles:['Anime']},
  {id:'realvis',filename:'realvis.safetensors',compatible:true,styles:['Photorealistic']},
 ];
 const base={registry,style:'Photorealistic'};
 assert.equal(routeCheckpoint(base).id,'realvis');
 assert.equal(routeCheckpoint({...base,global:'sdxl'}).id,'sdxl');
 assert.equal(routeCheckpoint({...base,global:'sdxl',project:'realvis'}).reason,'Project override');
 assert.equal(routeCheckpoint({...base,overrideScope:'Frame',override:'sdxl',project:'realvis'}).reason,'Frame override');
 assert.throws(()=>routeCheckpoint({...base,override:'animagine',global:'sdxl'}),/does not declare support/);
 assert.match(routeCheckpoint({...base,global:'animagine'}).warning,/does not support Photorealistic/);
 assert.match(routeCheckpoint({...base,global:'missing'}).warning,/not installed or verified/);
});

test('saved role preference is used or explained, and automatic routing can be restored',async t=>{
 const h=await harness(t);
 const scope=h.sequences.inspect(h.id).assets.find(a=>a.role==='character').uses[0];
 const inspect=async()=> (await h.sequences.inspectGeneration(h.id,scope)).items[0];
 assert.match((await inspect()).routing,/Automatic/);
 h.imagegen.saveSettings({roleDefaults:{character:'sdxl'}});
 assert.match((await inspect()).routing,/Compatible global default/);
 h.imagegen.saveSettings({roleDefaults:{character:'animagine'}});
 assert.match((await inspect()).warnings.join('\n'),/does not support Photorealistic/);
 h.imagegen.saveSettings({roleDefaults:{character:null}});
 assert.match((await inspect()).routing,/Automatic/);
 assert.equal(h.submissions.length,0);
});

test('complete-shot identity conditioning reduces whole-image influence without discarding explicit choice',()=>{
 const char=shotReferenceConditioning({kind:'character',weight:.75,framing:'Wide shot of a worker inside a factory'});
 const env=shotReferenceConditioning({kind:'background',weight:.75});
 const explicit=shotReferenceConditioning({kind:'character',weight:.75,explicit:true});
 assert.equal(char.weight,.3);assert.equal(char.startAt,.25);assert.equal(char.endAt,.85);
 assert.equal(env.styleOnly,true);assert.equal(env.weight,.35);
 assert.equal(explicit.weight,.75);assert.equal(explicit.startAt,0);assert.equal(explicit.endAt,1);
 const both=shotReferenceConditioning({kind:'background',weight:.65,hasStyle:true});
 assert.equal(both.styleOnly,false); // do not silently drop a second style reference
 const id='c931233a-1021-4222-ac74-19d431c9a93a',reference={...char,filename:'wanderer-ref-'+id+'.png [temp]',adapter:'ip-adapter-plus_sdxl_vit-h.safetensors',clip:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors'};
 const base={checkpoint:'sd_xl_base_1.0.safetensors',positive:'Wide factory view',negative:'',width:576,height:1024,seed:2,...models.sdxl.defaults};
 const flow=buildWorkflow({...base,reference});
 assert.equal(flow[11].inputs.weight,.3);assert.equal(flow[11].inputs.start_at,.25);assert.equal(flow[11].inputs.end_at,.85);
 assert.throws(()=>buildWorkflow({...base,reference:{...reference,startAt:.9,endAt:.2}}),/end after/);
});

test('composition-first state prompts preserve complete state and visible text without inheriting future action lists',()=>{
 const draft=forestPlan(),shot=draft.scenes[0].production.shots[0],sequence=shot.sequences.find(s=>s.kind==='background');
 sequence.fullFrame=true;sequence.alpha=false;sequence.method='frames';sequence.poses=['0s - The dial shows 2:15 above a closed hatch','1s - The hatch opens to reveal a bronze compass'];sequence.frameHint=2;
 sequence.action='Future explosion in the next shot';sequence.positive='Later the compass vanishes';
 shot.fields={Framing:'Wide view across the brass cabin',Foreground:'Closed metal hatch', 'Visible text':'2:15','Visual focus':'environment',Narration:'A narrator describes a dragon',Poses:'Then a dragon appears','Sound effects':'Loud thunder'};
 const plan=planAssets(draft,{quality:'Draft',config:{renderingStyle:'Illustrated'}}),assets=plan.assets.filter(a=>a.sequenceId===sequence.id);
 assert.equal(assets.length,2);assert.match(assets[0].prompt,/The dial shows 2:15 above a closed hatch/);assert.match(assets[1].prompt,/hatch opens to reveal a bronze compass/);
 assert.doesNotMatch(assets[0].prompt,/bronze compass|Future explosion|compass vanishes|narrator|dragon|Loud thunder/);
 assert.match(assets[0].prompt,/Visible text: 2:15/);assert.doesNotMatch(assets[0].negative,/unwanted text|no text/);
 assert.equal(assets[0].compiler.version,10);assert.ok(assets[0].compiler.textLimitation);assert.equal(assets[0].visualContext.focus,'environment');
 const refs=[{id:'character',kind:'character',name:'Traveler',enabled:true,available:true},{id:'environment',kind:'background',name:'Cabin',enabled:true,available:true}];
 assert.equal(selectShotReference(refs,'Medium shot of Traveler','environment').selectedId,'environment');
 sequence.poses[0]='0s - '+('Long visual state with a visible detail '.repeat(120));
 const oversized=planAssets(draft,{quality:'Draft',config:{renderingStyle:'Illustrated'}}).assets.find(a=>a.sequenceId===sequence.id);
 assert.ok(oversized.compiler.requiredOmissions.includes('Current visual state'));
 assert.doesNotMatch(oversized.prompt,/Long visual state/);
});

test('optional opening-frame gate permits only openings until exact artwork approval',async t=>{
 const h=await harness(t,{generation:{approveOpeningFrameFirst:true},modify:d=>{
   const shot=d.scenes[0].production.shots[0],seq=shot.sequences.find(s=>s.kind==='background');
   shot.sequences=[seq];Object.assign(seq,{fullFrame:true,alpha:false,method:'frames',frameHint:3,poses:['0s - The aperture is closed','1s - The aperture begins to open','2s - The aperture is open']});
 }});
 const seq=h.draft.scenes[0].production.shots[0].sequences[0],scope={sequenceId:seq.id};
 const initial=h.sequences.inspect(h.id);assert.equal(initial.openingFrameApproval.enabled,true);assert.equal(initial.openingFrameApproval.waiting.length,2);
 await assert.rejects(h.sequences.generate(h.id,{...scope,frame:1,confirm:true}),/approve the opening frame/);
 const opening=await h.sequences.generate(h.id,{...scope,confirm:true});assert.equal(opening.deferred,2);await wait(()=>h.job(opening.id).state!=='running');
 assert.equal(h.submissions.length,1);assert.equal(Object.values(h.submissions[0].prompt).some(n=>n.class_type==='VAEEncode'),false);
 await assert.rejects(h.sequences.generate(h.id,{...scope,confirm:true}),/approve the opening frame/);
 const row=h.sequences.inspect(h.id).assets.find(a=>a.sequenceId===seq.id&&a.frame===0);
 assert.equal(row.binding,null);
 const prepared=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:row.candidates[0].id});await wait(()=>h.job(prepared.id).state!=='running');
 h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:row.candidates[0].id});
 assert.equal(h.sequences.inspect(h.id).openingFrameApproval.waiting.length,0);
 const rest=await h.sequences.generate(h.id,{...scope,confirm:true});await wait(()=>h.job(rest.id).state!=='running');
 assert.equal(h.job(rest.id).state,'completed',h.job(rest.id).detail);assert.equal(h.submissions.length,3);
 const result=h.sequences.inspect(h.id).assets.filter(a=>a.sequenceId===seq.id);
 assert.equal(result.filter(a=>a.binding).length,1);
 assert.ok(result.slice(1).every(a=>a.candidates.length===1&&!a.binding));
 const replacement=await h.sequences.generate(h.id,{...scope,replace:true,confirm:true});assert.equal(replacement.deferred,2);await wait(()=>h.job(replacement.id).state!=='running');assert.equal(h.submissions.length,4);
});

test('full-frame generation policy does not depend on action vocabulary',()=>{
 // An unspecified change does not inherit the previous frame: it is an independent composition at denoise 1, keeping its references.
 const defaults=chooseFullFrameMethod({previous:true});assert.equal(defaults.method,'text-to-image');assert.equal(defaults.denoise,1);
 assert.equal(chooseFullFrameMethod({previous:true,reference:true}).method,'reference-to-image');
 assert.equal(chooseFullFrameMethod({previous:true,sourceExplicit:true}).method,'image-to-image','a user-selected source is inherited');
 assert.equal(chooseFullFrameMethod({previous:true,sourceExplicit:true}).denoise,.68,'the unchanged preset for an unspecified change');
 assert.equal(chooseFullFrameMethod({previous:true,continuity:false,change:'subtle'}).method,'text-to-image','continuity off stops automatic inheritance');
 assert.equal(chooseFullFrameMethod({previous:true,change:'structural'}).denoise,.75);
 assert.equal(chooseFullFrameMethod({previous:true,change:'subtle'}).denoise,.4);
 assert.equal(chooseFullFrameMethod({previous:true,reference:true,change:'new-composition'}).method,'reference-to-image');
 assert.equal(chooseFullFrameMethod({previous:true,mask:true}).method,'inpainting');
 assert.equal(chooseFullFrameMethod({previous:false}).denoise,1);
});
test('saved generation metadata contains confirmed finalized workflow and resolved source',async t=>{
 const h=await harness(t,{modify:d=>{const s=d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='background');s.fullFrame=true;s.method='frames';s.poses=['0s - A sealed aperture','1s - The aperture uncovers a prism'];s.frameHint=2;s.alpha=false;s.stateDirections=[{state:'The aperture uncovers a prism',change:'subtle',preserve:'Keep the sealed frame and the aperture position'}];}});
 const seq=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.fullFrame);
 const job=await h.sequences.generate(h.id,{sequenceId:seq.id,confirm:true});
 await wait(()=>h.job(job.id).state!=='running');assert.equal(h.job(job.id).state,'completed',h.job(job.id).detail);
 const results=h.imagegen.results().filter(r=>r.job_id===job.id);
 assert.equal(results.length,2);
 for(const result of results){assert.equal(result.meta.dispatchEvidence,'confirmed');assert.deepEqual(result.meta.dispatchedWorkflow,h.submissions.find(s=>s.prompt_id===result.meta.promptId).prompt);}
 const dependent=results.find(r=>r.meta.source?.provisional);assert.ok(dependent);assert.equal(dependent.meta.dispatchedWorkflow[5].inputs.denoise,.4,'only a classified subtle change inherits the preceding frame');
 assert.equal(dependent.meta.compositionReference.asset,dependent.meta.source.asset);
});

test('an unspecified visual change never inherits the preceding frame at dispatch',async t=>{
 const h=await harness(t,{modify:d=>{const s=d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='background');s.fullFrame=true;s.method='frames';s.poses=['0s - A sealed aperture','1s - The aperture uncovers a prism'];s.frameHint=2;s.alpha=false;}});
 const seq=h.draft.scenes[0].production.shots[0].sequences.find(s=>s.fullFrame);
 const job=await h.sequences.generate(h.id,{sequenceId:seq.id,confirm:true});
 await wait(()=>h.job(job.id).state!=='running');assert.equal(h.job(job.id).state,'completed',h.job(job.id).detail);
 const results=h.imagegen.results().filter(r=>r.job_id===job.id);
 assert.equal(results.length,2);
 const denoiseOf=wf=>Object.values(wf).find(n=>n?.inputs?.denoise!==undefined)?.inputs.denoise;
 assert.equal(results.some(r=>r.meta.source?.provisional),false,'no frame is chained to the previous picture');
 for(const r of results){assert.equal(denoiseOf(r.meta.dispatchedWorkflow),1,'independent composition');assert.equal(r.meta.compositionReference,null);}
});

test('human visual review binds to an exact candidate and current directions without approving artwork',async t=>{
 const {visualReviewCriteria}=await import('../app/shared/visual-review.ts');
 const h=await harness(t,{modify:d=>{const s=d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='background');s.fullFrame=true;s.alpha=false;}});
 const row=h.sequences.inspect(h.id).assets.find(a=>a.fullFrame),scope=row.uses[0];
 const job=await h.sequences.generate(h.id,scope);await wait(()=>h.job(job.id).state!=='running');
 const candidate=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates[0];
 assert.ok(candidate.visualReviewBasis);assert.equal(candidate.visualReview,null);
 const checks=Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.optional?'not-applicable':'pass']));
 const request={candidateId:candidate.id,fingerprint:row.fingerprint,basis:candidate.visualReviewBasis,checks,notes:'Checked on preview',confirm:true};
 assert.throws(()=>h.sequences.saveVisualReview(h.id,{...request,basis:'stale'}),/directions changed/);
 assert.throws(()=>h.sequences.saveVisualReview(h.id,{...request,checks:{}}),/Review every/);
 assert.throws(()=>h.sequences.saveVisualReview(h.id,{...request,checks:{...checks,composition:'not-applicable'}}),/Review Correct/);
 const first=h.sequences.saveVisualReview(h.id,{...request,checks:{...checks,state:'issue'}});assert.equal(first.visualReview.status,'needs-correction');
 const accepted=h.sequences.saveVisualReview(h.id,request);assert.equal(accepted.visualReview.status,'accepted');
 const saved=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint);assert.equal(saved.binding,null);assert.equal(saved.candidates[0].visualReview.status,'accepted');
 const next=await h.sequences.generate(h.id,{...scope,replace:true,confirm:true});await wait(()=>h.job(next.id).state!=='running');
 const newer=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates.find(c=>c.id!==candidate.id);
 assert.equal(newer.visualReview,null);assert.notEqual(newer.visualReviewBasis,candidate.visualReviewBasis);
});

test('approving prepared artwork never overwrites a recorded visual rejection; it needs an explicit acknowledgement',async t=>{
 const {visualReviewCriteria}=await import('../app/shared/visual-review.ts');
 const h=await harness(t,{modify:d=>{const s=d.scenes[0].production.shots[0].sequences.find(s=>s.kind==='background');s.fullFrame=true;s.alpha=false;}});
 const row=h.sequences.inspect(h.id).assets.find(a=>a.fullFrame),scope=row.uses[0];
 const job=await h.sequences.generate(h.id,scope);await wait(()=>h.job(job.id).state!=='running');
 const candidate=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates[0];
 const prepared=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});await wait(()=>h.job(prepared.id).state!=='running');
 const checks=Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.id==='state'?'issue':c.optional?'not-applicable':'pass']));
 const request={candidateId:candidate.id,fingerprint:row.fingerprint,basis:candidate.visualReviewBasis,checks,notes:'Wrong pose',confirm:true};
 assert.equal(h.sequences.saveVisualReview(h.id,request).visualReview.status,'needs-correction');
 // Bulk and single approval both refuse; the rejection stays exactly as it was recorded.
 assert.throws(()=>h.sequences.approveFrames(h.id,{}),/needs? correction/);
 assert.throws(()=>h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id}),/Acknowledge/);
 const kept=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates[0].visualReview;
 assert.equal(kept.status,'needs-correction');assert.equal(kept.notes,'Wrong pose');
 assert.equal(h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).binding,null,'nothing was approved');
 // An explicit acknowledgement lets approval proceed, and the original findings stay on the accepted record.
 h.sequences.saveVisualReview(h.id,{...request,acknowledge:true,reviewedAt:kept.reviewedAt,overrideReason:'Intentional for this beat'});
 h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});
 const accepted=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates[0].visualReview;
 assert.equal(accepted.status,'accepted');
 assert.equal(accepted.acknowledgedIssue?.status,'needs-correction');assert.equal(accepted.acknowledgedIssue?.notes,'Wrong pose');assert.equal(accepted.acknowledgedIssue?.override?.reason,'Intentional for this beat');
});

test('an object a shot uses is a required reference and appears in the generate set',async t=>{
 const h=await harness(t,{objects:true,modify:d=>{d.scenes.forEach(sc=>sc.production.shots.forEach(q=>q.sequences?.filter(x=>x.kind==='background').forEach(x=>{x.fullFrame=true;x.alpha=false;})));}});
 const sheet=h.sequences.inspect(h.id);
 const lantern=sheet.referenceReadiness.find(r=>r.kind==='object'&&r.name==='Lantern');
 assert.ok(lantern,'the object used by the shots is listed as a required reference');
 assert.notEqual(lantern.stage,'approved');
});

test('composition-first compiler preserves independent visual beats across documentary, anime and cinematic shots',async()=>{
 const {compileFullFrameVisual}=await import('../app/server/sequence/visual-spec.mjs');
 for(const spec of [
   {style:'Documentary',framing:'Macro view of a laboratory instrument',state:'The engraved scale reads 12:30',next:'A liquid sample crosses the scale',focus:'object',text:'12:30',preserve:'Same instrument and scale'},
   {style:'Anime',framing:'Wide view of a volcanic crater',state:'A bridge spans the glowing fissure',next:'The bridge folds into a ring',focus:'environment',text:'',preserve:'Same crater rim and viewpoint'},
   {style:'Photorealistic',framing:'Low angle inside a tram',state:'A traveler reaches for the overhead rail',next:'The traveler grips the rail with both hands',focus:'character',text:'',preserve:'Same coat, rail and camera'},
 ]){
   const shot={fields:{Framing:spec.framing,'Visual focus':spec.focus,'Visible text':spec.text,Narration:'VOICE_ONLY_MARKER',Poses:spec.next},camera:'Static'};
   const sequence={method:'frames',description:'A complete shot',action:spec.next,positive:'FUTURE_ONLY_MARKER',negative:'',continuity:'Stable location'};
   const input={shot,sequence,scene:{},subjects:[],style:{},visual:{renderingStyle:spec.style,visualTheme:''},draft:{},state:spec.state,stateDirection:{preserve:spec.preserve}};
   const first=compileFullFrameVisual(input),last=compileFullFrameVisual({...input,state:spec.next});
   assert.ok(first.positive.includes(spec.state));assert.ok(first.positive.includes(spec.framing));assert.ok(first.positive.includes(spec.preserve));assert.ok(first.positive.includes(spec.style));
   assert.ok(!first.positive.includes(spec.next));assert.ok(!last.positive.includes(spec.state));assert.ok(last.positive.includes(spec.next));
   assert.doesNotMatch(first.positive,/VOICE_ONLY_MARKER|FUTURE_ONLY_MARKER/);
   assert.deepEqual(first.compiler.requiredOmissions,[]);
   if(spec.text){assert.ok(first.positive.includes(spec.text));assert.doesNotMatch(first.negative,/unwanted text/);assert.ok(first.compiler.textLimitation);}
 }
});

test('inspected recipe receipt rejects changed bindings and accepts unchanged exact seed and prompt',async t=>{
 const h=await harness(t),row=h.sequences.inspect(h.id).assets.find(a=>a.role==='character'),scope=row.uses[0];
 const {items:[item]}=await h.sequences.inspectGeneration(h.id,scope);
 assert.match(item.inspectionReceipt,/^[a-f0-9]{64}$/);
 await assert.rejects(h.sequences.generate(h.id,{...scope,seed:item.seed,inspectionReceipt:item.inspectionReceipt,positive:item.positive+' Changed text'}),/inspected generation recipe changed/);
 assert.equal(h.submissions.length,0);
 const job=await h.sequences.generate(h.id,{...scope,seed:item.seed,inspectionReceipt:item.inspectionReceipt});
 await wait(()=>h.job(job.id).state!=='running');assert.equal(h.job(job.id).state,'completed');
 assert.equal(h.submissions.length,1);
 const result=h.imagegen.results().find(r=>r.job_id===job.id);
 assert.equal(result.meta.seed,item.seed);assert.equal(result.meta.positive,item.positive);
});

test('state composition overrides remove explicitly superseded shot directions and protect essential identity/style under prompt pressure',async()=>{
 const {compileFullFrameVisual}=await import('../app/server/sequence/visual-spec.mjs');
 const shot={composition:'Closed aperture framing',shot:'Old wide framing',fields:{Foreground:'Closed aperture',Background:'Empty hall','Visible text':'3',Lighting:'Cold lamp'}};
 const sequence={method:'frames',description:'Closed aperture before reveal',perspective:'Old camera',action:'Then reveal',positive:'Future pose',negative:'',continuity:''};
 const style={};const visual={renderingStyle:'Illustrated',visualTheme:'Long optional direction '.repeat(300)};
 const subjects=[{kind:'character',subject:{name:'Traveler',description:'Blue coat',identity:{fields:{Hair:'Black'}}}}];
 const result=compileFullFrameVisual({shot,sequence,scene:{},subjects,style,visual,state:'The aperture is open',stateDirection:{composition:'View into opened aperture',foreground:'Open aperture',background:'',framing:'Close view',visibleText:'7',changes:'Aperture opens'},draft:{}});
 assert.match(result.positive,/View into opened aperture/);assert.match(result.positive,/Open aperture/);assert.match(result.positive,/Visible text: 7/);assert.match(result.positive,/Blue coat/);assert.match(result.positive,/Illustrated/);
 assert.doesNotMatch(result.positive,/Closed aperture|Empty hall|Old wide framing|Old camera|Visible text: 3/);
 assert.ok(result.compiler.overrides.includes('foreground'));assert.deepEqual(result.compiler.requiredOmissions,[]);
});

test('failed assessment blocks final shot approval while leaving technical binding and preview available',async t=>{
 const {visualReviewCriteria}=await import('../app/shared/visual-review.ts');
 const h=await harness(t,{modify:d=>{
   const shot=d.scenes[0].production.shots[0],s=shot.sequences.find(s=>s.kind==='background');
   shot.sequences=[s];Object.assign(s,{fullFrame:true,alpha:false,method:'static',frameHint:1,poses:[]});
   shot.motionIntents=[];shot.dialogue=[];shot.motions=[];
 }});
 const shot=h.draft.scenes[0].production.shots[0],row=h.sequences.inspect(h.id).assets.find(a=>a.uses.some(u=>u.shotId===shot.id));
 const job=await h.sequences.generate(h.id,{shotId:shot.id});await wait(()=>h.job(job.id).state!=='running');
 const candidate=h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).candidates[0];
 const prepared=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});await wait(()=>h.job(prepared.id).state!=='running');
 h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});
 const request={fingerprint:row.fingerprint,candidateId:candidate.id,basis:candidate.visualReviewBasis,checks:Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.id==='state'?'issue':c.optional?'not-applicable':'pass'])),notes:'Missing visible change',confirm:true};
 const failed=h.sequences.saveVisualReview(h.id,request).visualReview;
 const status=h.sequences.approvalStatus(h.id).shots.find(s=>s.id===shot.id);
 assert.equal(status.approved,false);assert.equal(status.ready,false);assert.match(status.reason,/Needs correction/);
 assert.ok(h.sequences.inspect(h.id).assets.find(a=>a.fingerprint===row.fingerprint).binding.approved);
 assert.equal(h.sequences.preview(h.id,{shotId:shot.id}).shots.length,1);
 assert.throws(()=>h.sequences.approveShots(h.id,{shotId:shot.id}),/Needs correction/);
 assert.throws(()=>h.sequences.saveVisualReview(h.id,{...request,acknowledge:true,reviewedAt:failed.reviewedAt,overrideReason:''}),/Explain why/);
 const accepted=h.sequences.saveVisualReview(h.id,{...request,acknowledge:true,reviewedAt:failed.reviewedAt,overrideReason:'Intentional stillness for this shot'}).visualReview;
 assert.equal(accepted.status,'needs-correction');assert.ok(accepted.override);
 assert.equal(h.sequences.approvalStatus(h.id).shots.find(s=>s.id===shot.id).approved,false);
 assert.equal(h.sequences.approveShots(h.id,{shotId:shot.id}).shots.find(s=>s.id===shot.id).approved,true);
 h.sequences.saveVisualReview(h.id,request);
 assert.equal(h.sequences.approvalStatus(h.id).shots.find(s=>s.id===shot.id).approved,false);
});


test('V5 checkpoint formatting retains authored content and explicit corrections',async()=>{
 const {formatCheckpointPrompt}=await import('../app/server/sequence/visual-spec.mjs');
 const prompt='Current visual state: empty room with an open hatch';
 assert.equal(formatCheckpointPrompt(prompt,{model:'sdxl',renderingStyle:'Illustrated'}).positive,prompt);
 const anime=formatCheckpointPrompt(prompt,{model:'animagine',renderingStyle:'Anime'});
 assert.equal(anime.positive,'masterpiece, best quality, '+prompt);
 assert.equal(formatCheckpointPrompt(anime.positive,{model:'animagine',renderingStyle:'Anime'}).positive,anime.positive);
 assert.equal(formatCheckpointPrompt(prompt,{model:'animagine',renderingStyle:'Anime',explicit:true}).positive,prompt);
});

test('V5 guided review rejects skipping applicable optional criteria',async()=>{
 const {visualReviewCriteria,validateVisualReview}=await import('../app/shared/visual-review.ts');
 const checks=Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.optional?'not-applicable':'pass']));
 assert.equal(validateVisualReview(checks).status,'accepted');
 assert.throws(()=>validateVisualReview(checks,['text']),/Required visible text/);
 assert.equal(validateVisualReview({...checks,text:'pass'},['text']).status,'accepted');
});

test('V5 queued sequence stops on changed inputs and keeps completed artwork',async t=>{
 const h=await harness(t,{modify:d=>{const q=d.scenes[0].production.shots[0],s=q.sequences.find(s=>s.kind==='background');Object.assign(s,{fullFrame:true,method:'frames',alpha:false,poses:['0s - A sealed aperture','1s - The aperture opens'],frameHint:2});q.sequences=[s];}});
 const seq=h.draft.scenes[0].production.shots[0].sequences[0];h.hold(true);
 const job=await h.sequences.generate(h.id,{sequenceId:seq.id,confirm:true});
 await wait(()=>h.submissions.length===1);
 const config=JSON.parse(h.store.get('SELECT config FROM creative_plans WHERE project_id=?',h.id).config);
 config.generation={...config.generation,frameContinuity:!config.generation.frameContinuity};
 h.store.run('UPDATE creative_plans SET config=? WHERE project_id=?',JSON.stringify(config),h.id);
 h.hold(false);
 await wait(()=>h.job(job.id).state!=='running');
 assert.equal(h.job(job.id).state,'failed');assert.match(h.job(job.id).detail,/Production inputs changed during generation/);
 assert.equal(h.submissions.length,1);assert.equal(h.imagegen.results().filter(r=>r.job_id===job.id).length,1);
});


test('V5 preflight reports observed provider usage without estimating missing tokens',async t=>{
 const h=await harness(t);
 const record=(id,usage)=>h.store.run('INSERT INTO creative_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)',id,h.id,'plan',null,'completed','Draft saved','{}',JSON.stringify({usage}),Date.now(),Date.now(),null);
 record('usage-fixture-1',{input:123,output:45,reasoning:null});record('usage-fixture-2',{input:null,output:5,reasoning:0});
 const usage=h.sequences.inspect(h.id).preflight.resourceUsage;
 assert.equal(usage.imageSamples,0);assert.equal(usage.imageSeconds,0);
 assert.deepEqual(usage.aiByProcess.plan,{jobs:2,input:123,output:50,reasoning:0,inputSamples:1,outputSamples:2,reasoningSamples:1});
});


test('V5.1 retry rejects changed opening review even when technical binding is unchanged',async t=>{
 const h=await harness(t,{generation:{productionMode:'guided',maxRetries:0},modify:d=>{
   const q=d.scenes[0].production.shots[0],s=q.sequences.find(s=>s.kind==='background');
   Object.assign(s,{fullFrame:true,method:'frames',alpha:false,poses:['0s - A sealed aperture','1s - The aperture opens'],frameHint:2});q.sequences=[s];
 }});
 const seq=h.draft.scenes[0].production.shots[0].sequences[0],scope={sequenceId:seq.id};
 const job=await h.sequences.generate(h.id,{...scope,frame:0,confirm:true});
 await wait(()=>h.job(job.id).state!=='running');
 let row=h.sequences.inspect(h.id).assets.find(a=>a.sequenceId===seq.id&&a.frame===0);
 const candidate=row.candidates[0],{visualReviewCriteria}=await import('../app/shared/visual-review.ts');
 const checks=Object.fromEntries(visualReviewCriteria.map(c=>[c.id,'pass']));
 const review={fingerprint:row.fingerprint,candidateId:candidate.id,basis:candidate.visualReviewBasis,checks,notes:'Opening accepted',confirm:true};
 h.sequences.saveVisualReview(h.id,review);
 const prepared=h.sequences.prepare(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});
 await wait(()=>h.job(prepared.id).state!=='running');
 h.sequences.approveFrames(h.id,{fingerprint:row.fingerprint,candidateId:candidate.id});
 h.fail(5);
 const dependent=await h.sequences.generate(h.id,{...scope,frame:1,confirm:true});
 await wait(()=>h.job(dependent.id).state!=='running');
 assert.equal(h.job(dependent.id).state,'failed');
 h.sequences.saveVisualReview(h.id,{...review,checks:{...checks,state:'issue'},notes:'Opening is not correct'});
 const count=h.submissions.length;
 await assert.rejects(h.imagegen.retryJob(dependent.id),/review or production inputs changed/);
 assert.equal(h.submissions.length,count);
});

test('V5.1 pure text recipe omits all image conditioning even when a preceding source exists',async t=>{
 const h=await harness(t,{modify:d=>{const q=d.scenes[0].production.shots[0],s=q.sequences.find(s=>s.kind==='background');Object.assign(s,{fullFrame:true,method:'frames',alpha:false,poses:['0s - A sealed aperture','1s - The aperture opens'],frameHint:2});q.sequences=[s];}});
 const seq=h.draft.scenes[0].production.shots[0].sequences[0];
 const job=await h.sequences.generate(h.id,{sequenceId:seq.id,frame:0,confirm:true});
 await wait(()=>h.job(job.id).state!=='running');
 const {items}=await h.sequences.generate(h.id,{sequenceId:seq.id,frame:1,pureTextToImage:true,bypassConsistency:true},true);
 assert.equal(items[0].reference,null);assert.equal(items[0].source,null);assert.equal(items[0].dependency,null);assert.equal(items[0].pose,null);
 assert.equal(items[0].method,'text-to-image');assert.equal(items[0].denoise,1);
});


test('V5.2 conservative final prompt evidence never claims token measurement',async()=>{
 const {formatCheckpointPrompt,promptBudgetEvidence}=await import('../app/server/sequence/visual-spec.mjs');
 const prompt=Array.from({length:300},()=> 'detail').join(' ');
 assert.equal(formatCheckpointPrompt(prompt,{model:'animagine',renderingStyle:'Anime'}).positive,prompt);
 const measured=promptBudgetEvidence(prompt,'avoid duplicate subjects',{checkpoint:'actual.safetensors'});
 assert.equal(measured.positiveWords,300);assert.equal(measured.tokenizer,'unverified');assert.equal(measured.overConservativeBudget,false);
});

test('V5.2 scoped retry survives unrelated approved library addition',async t=>{
 const h=await harness(t,{generation:{maxRetries:0}});
 const row=h.sequences.inspect(h.id).assets.find(a=>a.role==='character');
 h.fail(1);const first=await h.sequences.generate(h.id,row.uses[0]);await wait(()=>h.job(first.id).state!=='running');
 assert.equal(h.job(first.id).state,'failed');
 const scene=h.store.get('SELECT id FROM scenes WHERE project_id=?',h.id).id,asset='unrelated-reference';
 await writeFile(join(h.media,asset),image());
 h.store.run('INSERT INTO assets (id,scene_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',asset,scene,'unrelated.png','image/png',100,Date.now());
 const entry=await h.artwork.promote(asset,{title:'Unrelated object',role:'Object',license:'Fixture',tags:[],parent:null});h.artwork.approve(entry.id);
 const retry=await h.imagegen.retryJob(first.id);await wait(()=>h.job(retry.id).state!=='running');
 assert.equal(h.job(retry.id).state,'completed',h.job(retry.id).detail);
});

test('project conditioning is opt-in, validated and keeps existing automatic defaults',()=>{
 const defaults=settingsInput(configDefault);
 assert.equal(defaults.generation.referenceConditioning,null);
 assert.equal(defaults.generation.checkpoint,null);
 const input={kind:'character',weight:.75,framing:'Wide shot'};
 const automatic=shotReferenceConditioning(input);
 assert.deepEqual(shotReferenceConditioning({...input,override:null}),automatic);
 assert.equal(automatic.weight,.30);assert.equal(automatic.startAt,.25);assert.equal(automatic.endAt,.85);
 const override={weight:.55,startAt:.1,endAt:.9};
 const saved=settingsInput({...configDefault,generation:{checkpoint:'sdxl',referenceConditioning:override}});
 assert.equal(saved.generation.checkpoint,'sdxl');
 assert.deepEqual(saved.generation.referenceConditioning,override);
 const actual=shotReferenceConditioning({...input,override:saved.generation.referenceConditioning});
 for(const k of Object.keys(override))assert.equal(actual[k],override[k]);
 for(const invalid of [{weight:2,startAt:.1,endAt:.9},{weight:.5,startAt:.9,endAt:.1},{weight:.5,startAt:-1,endAt:.9}])
   assert.throws(()=>settingsInput({...configDefault,generation:{referenceConditioning:invalid}}),/Reference conditioning/);
});
test('complete-shot prompt puts subject and action first, retains authored visual facts and reports character counts',async t=>{
 const {compileFullFrameVisual,formatCheckpointPrompt,promptBudgetEvidence}=await import('../app/server/sequence/visual-spec.mjs');
 const state='Mara raises a brass key';
 const input={shot:{fields:{Framing:'Medium close-up',Lighting:'Amber lamp'},camera:'Static'},sequence:{method:'static',description:state,continuity:'Same blue coat',negative:''},scene:{},subjects:[{kind:'character',subject:{name:'Mara',description:'Young woman',identity:{id:'mara',fields:{Hair:'Black hair',Clothing:'Blue coat'}}}}],style:{'Color palette':'Muted blue'},visual:{renderingStyle:'Illustrated',visualTheme:'Quiet suspense'},state:'',stateDirection:{visibleSubjectIds:['mara']},draft:{}};
 const before=compileFullFrameVisual({...input,previousBudget:true}),after=compileFullFrameVisual(input);
 assert.match(after.positive,/^Visible subjects: Mara, Current visual state: Mara raises a brass key/);
 // For this ASCII fixture the complete subject/action prefix is at most 75 UTF-8 bytes
 // (a conservative upper bound on byte-level BPE content tokens, not a tokenizer measurement).
 const end=after.positive.indexOf(state)+state.length;
 assert.ok(Buffer.byteLength(after.positive.slice(0,end))<=75);
 for(const fact of [state,'Medium close-up','Amber lamp','Same blue coat','Black hair','Blue coat','Muted blue','Quiet suspense','Illustrated'])assert.ok(after.positive.includes(fact),fact);
 assert.equal(after.negative,before.negative);
 assert.ok(after.positive.length<before.positive.length);
 assert.equal(after.compiler.requiredOmissions.length,0);
 assert.equal(promptBudgetEvidence(after.positive,after.negative).tokenizer,'unverified');
 assert.ok(formatCheckpointPrompt(after.positive,{model:'animagine',renderingStyle:'Anime',prioritizeSubject:true}).positive.startsWith('Visible subjects: Mara'));
 t.diagnostic('Positive prompt characters: '+before.positive.length+' → '+after.positive.length+' (synthetic fixture; exact tokenizer unverified)');
});
