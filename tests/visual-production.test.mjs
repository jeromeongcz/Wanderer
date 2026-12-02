import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {draftLayer} from '../app/shared/visual-production.ts';
import {validatePng} from '../app/server/imagegen/png.mjs';
import {buildWorkflow,dimensions} from '../app/server/imagegen/workflow.mjs';
import {mockComfy} from './helpers/imagegen-fixtures.mjs';
import {newScene,newShot,newIdentity} from '../app/shared/creative-v2.ts';

function plan(){
  const forest=newIdentity(),ch=newIdentity();
  const proto=newScene(30);
  return {schemaVersion:2,title:'Moonlit forest',logline:'A lantern leads Mira.',storyArc:'Mira reaches the grove and rests.',characters:[{name:'Mira',description:'A traveler',identity:ch}],
    environments:[{name:'Forest',description:'A cedar grove',identity:forest}],props:[],scenes:[{
      title:'Trail',seconds:30,beat:'Follow the moonlit path',narration:'Shine, little lantern.',dialogue:[],characters:['Mira'],environment:'Forest',shot:'Wide',art:'Moonlight',motion:'Quiet fog',audio:'Wind',transition:'Cut',sourceIds:[],
      production:{...proto,shots:[{...newShot(15,'Approach'),characterIds:[ch.id]},{...newShot(15,'At the grove'),characterIds:[ch.id]}]}
    }]};
}
async function app(t){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-visuals-'));
  const server=await start({port:0,dir});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const url=`http://127.0.0.1:${server.port}/api`;
  async function call(path,body){
    const r=await fetch(url+path,body?{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)}:{});
    return {status:r.status,body:await r.json()};
  }
  async function wait(id){
    for(let i=0;i<150;i++){
      const s=await call('/state');
      const j=s.body.jobs.find(j=>j.id===id);
      if(j&&j.state!=='running'){assert.equal(j.state,'completed',j.detail);return s.body;}
      await new Promise(ok=>setTimeout(ok,25));
    }
    assert.fail('Local artwork job timed out');
  }
  return {dir,url,call,wait};
}
test('reference conditioning is a fixed, optional graph and standard dimensions are bounded',()=>{
  const input={checkpoint:'sd_xl_base_1.0.safetensors',positive:'Moonlit forest',negative:'text',width:256,height:256,seed:1,steps:3,cfg:5,sampler:'euler',scheduler:'normal'};
  const base=buildWorkflow(input);
  assert.equal(Object.keys(base).length,7);
  const ref={filename:'wanderer-ref-abcdef12-abcd-4abc-abcd-abcdef123456.png [temp]',adapter:'ip-adapter-plus_sdxl_vit-h.safetensors',clip:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',weight:.6};
  const conditioned=buildWorkflow({...input,reference:ref});
  assert.equal(conditioned[11].class_type,'IPAdapterAdvanced');
  assert.deepEqual(conditioned[5].inputs.model,['11',0]);
  assert.throws(()=>buildWorkflow({...input,reference:{...ref,filename:'else.png'}}),/temporary image/);
  assert.deepEqual(dimensions('standard','16:9'),[1152,648]);
});
test('approved plan handoff, local artwork refinement, scene versions and dependency approval',async t=>{
  const {url,call,wait}=await app(t);
  const id=(await call('/projects',{title:'Fixture',kind:'Folklore',format:'16:9'})).body.id;
  const prefix='/projects/'+id;
  assert.equal((await call(prefix+'/visual-production')).body.approved,false);
  const draft=plan();
  assert.equal((await call(prefix+'/creative/draft',{version:0,draft})).status,200);
  const ok=await call(prefix+'/creative/approve',{version:1,continue:true});assert.equal(ok.status,200,JSON.stringify(ok.body));
  const scene=(await call('/state')).body.scenes.find(s=>s.project_id===id);
  const generation=await call('/scenes/'+scene.id+'/artwork/generate',{preset:'Moonlit Ridge',seed:158});
  const s=await wait(generation.body.id);
  const asset=s.scenes.find(x=>x.id===scene.id).asset_id;
  const original=Buffer.from(await (await fetch(url+'/assets/'+asset)).arrayBuffer());
  assert.deepEqual([validatePng(original).width,validatePng(original).height],[960,540]);
  const imported=await fetch(url+'/scenes/'+scene.id+'/visual-library-import?role=Object&rights=Original', {method:'POST',headers:{
    'content-type':'image/png','x-file-name':'asset.png','x-wanderer':'1'},body:original});
  assert.equal(imported.status,201,await imported.text());
  assert.equal((await call('/state')).body.scenes.find(x=>x.id===scene.id).asset_id,asset);
  assert.ok((await call(prefix+'/visual-production')).body.library[ (await call('/state')).body.library.find(x=>x.title==='asset.png').id ].projectId===id);
  const add=await call('/assets/'+asset+'/library',{role:'Character',title:'Mira',license:'Original local test image',tags:['fixture']});
  const libraryId=add.body.id;assert.equal(add.status,200,JSON.stringify(add.body));
  await call('/library/'+libraryId+'/approve',{});
  const report=await call(prefix+'/visual-production');
  assert.equal(report.body.shots[scene.id].length,2);
  const entry=report.body.rows.find(x=>x.title==='Mira');
  assert.equal(entry.uses.length,2);
  assert.equal((await call(prefix+'/visual-production',{op:'assign',key:entry.key,libraryId})).status,200);
  const shot=report.body.shots[scene.id][0].id;
  const composition='/scenes/'+scene.id+'/visual-composition';
  const doc={layers:[draftLayer(asset,'Landscape','Background'),{...draftLayer(asset,'Mira','Character',libraryId,entry.identityId),x:.62,rotation:8}]};
  assert.equal((await call(composition,{op:'approve',shot,version:0,confirm:true})).status,409);
  let result=await call(composition,{op:'save',shot,version:0,doc});
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal((await call(composition,{op:'approve',shot,version:1})).status,400);
  result=await call(composition,{op:'approve',shot,version:1,confirm:true});
  assert.equal(result.body.approvedVersion,1);
  assert.equal((await call('/library/'+libraryId+'/visual-metadata',{version:0,op:'archive'})).status,409);
  doc.layers.reverse();
  result=await call(composition,{op:'save',shot,version:1,doc});
  assert.equal(result.body.stale,true);
  assert.equal(result.body.doc.layers[0].title,'Mira');
  assert.equal((await call(composition+'?shot='+shot+'&version=1')).body.doc.layers[0].title,'Landscape');
  const fx=await call('/scenes/'+scene.id+'/artwork/refine',{libraryId,title:'Local refined',size:320,crop:{x:.1,y:.1,width:.8,height:.8},
    brightness:1.15,contrast:1.05,saturation:1.2});
  assert.equal(fx.status,202,JSON.stringify(fx.body));
  const state=await wait(fx.body.id),refined=state.library.find(x=>x.parent_id===libraryId);
  assert.ok(refined,'local refinement created a related library draft');
  assert.equal(refined.approved,null);
  assert.equal(state.scenes.find(x=>x.id===scene.id).asset_id,asset,'scene picture was not replaced');
  const bytes=Buffer.from(await (await fetch(url+'/assets/'+refined.asset_id)).arrayBuffer());
  assert.equal(validatePng(bytes).width,320);
  assert.notDeepEqual(bytes,original);
  assert.deepEqual(Buffer.from(await (await fetch(url+'/assets/'+asset)).arrayBuffer()),original);
});

test('reference dispatch detects dependencies before queueing and submits one owned temporary image',async t=>{
  const unavailable=await mockComfy(),comfy=await mockComfy({referenceNodes:true});
  t.after(async()=>{await unavailable.close();await comfy.close();});
  const {call,wait}=await app(t);
  const id=(await call('/projects',{title:'Reference fixture',kind:'Folklore',format:'16:9'})).body.id;
  const scene=(await call('/projects/'+id+'/scenes',{title:'Scene'})).body.id;
  let g=await call('/scenes/'+scene+'/artwork/generate',{preset:'Moonlit Ridge',seed:19});
  const source=(await wait(g.body.id)).scenes.find(x=>x.id===scene).asset_id;
  const {body:l}=await call('/assets/'+source+'/library',{role:'Reference sheet',title:'Approved fixture',license:'Original local fixture',tags:[]});
  assert.equal((await call('/library/'+l.id+'/approve',{})).status,200);
  const input={model:'sdxl',kind:'background',mode:'environment',positive:'moonlit ridge',referenceId:l.id,referenceStrength:.7,resolution:{width:256,height:256}};
  await call('/imagegen/settings',{url:unavailable.url});
  const refused=await call('/scenes/'+scene+'/imagegen/generate',input);
  assert.equal(refused.status,409);assert.match(refused.body.error,/reference workflow requires/);assert.equal(unavailable.state.submissions,0);
  await call('/imagegen/settings',{url:comfy.url});
  g=await call('/scenes/'+scene+'/imagegen/generate',input);
  assert.equal(g.status,202,JSON.stringify(g.body));
  const state=await wait(g.body.id);
  assert.equal(comfy.state.submissions,1);
  assert.equal(comfy.state.calls.filter(x=>x[0]==='reference').length,1);
  const submitted=[...comfy.state.jobs.values()][0];
  assert.equal(submitted.workflow[11].inputs.weight,.7);
  assert.match(submitted.workflow[8].inputs.image,/ \[temp\]$/);
  assert.equal(state.imagegen.results.find(r=>r.job_id===g.body.id).meta.referenceId,l.id);
  assert.equal(state.scenes.find(x=>x.id===scene).asset_id,source);
});
