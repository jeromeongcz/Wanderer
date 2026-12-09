import assert from 'node:assert/strict';
import { test } from 'node:test';
import {configDefault} from '../app/shared/creative.ts';
import {generationDefaults} from '../app/shared/image-generation-v2.ts';
import { mockComfy, app, until, job, sleep ,generateReferences} from './helpers/imagegen-fixtures.mjs';

const shot=(title,environment,characters)=>({title,seconds:15,beat:'b',narration:'n',dialogue:[],characters,environment,shot:'s',art:'Cinematic anime, cold blue dusk',
  motion:'m',transition:'Cut',audio:'x',sourceIds:[]});
const plan={title:'Ember',logline:'L',storyArc:'A',
  characters:[{name:'Kael',description:'a slender young adventurer with messy black hair and a crimson scarf'},{name:'Voice',description:'a glowing spirit'}],
  environments:[{name:'Temple',description:'a moonlit black stone temple in mist'},{name:'Forest',description:'an old balete forest'}],
  scenes:[shot('Arrival','Temple',['Kael','Voice']),shot('Escape','Forest',['Kael'])]};

async function project(f){
  const {body:{id}}=await f.post('/projects',{title:'Ember',kind:'Folklore',format:'16:9'});
  await f.post(`/projects/${id}/creative/config`,{version:0,config:{...configDefault,renderingStyle:'Illustrated',generation:{...generationDefaults,maxRetries:0}}});
  const d=await f.post(`/projects/${id}/creative/draft`,{version:1,draft:plan});
  assert.equal((await f.post(`/projects/${id}/creative/approve`,{version:d.body.version})).status,200);
  const scenes=(await f.state()).scenes.filter(s=>s.project_id===id);
  return {id,scenes};
}
const reqs=async(f,id)=>(await f.state()).imagegen.requirements.filter(r=>r.project_id===id);
const byKey=(list,key)=>list.find(r=>r.key===key);

test('the asset list is derived from the plan: one background per environment, one shared character per cast member',async t=>{
  const f=await app(t);const {id,scenes}=await project(f);
  const synced=await f.post(`/projects/${id}/asset-list/sync`);
  assert.deepEqual(synced.body,{added:4,updated:0,removed:0});
  const list=await reqs(f,id);
  assert.deepEqual(list.map(r=>r.key).sort(),['background:forest','background:temple','character:kael','character:voice']);
  assert.deepEqual(byKey(list,'character:kael').scenes.sort(),scenes.map(s=>s.id).sort(),'Kael is one asset shared by both scenes');
  assert.deepEqual(byKey(list,'background:temple').scenes,[scenes[0].id]);
  assert.match(byKey(list,'character:kael').description,/crimson scarf/);
  assert.ok(list.every(r=>r.required&&r.source==='plan'));
  assert.deepEqual((await f.post(`/projects/${id}/asset-list/sync`)).body,{added:0,updated:0,removed:0},'syncing again changes nothing');
});

test('manual edits survive a sync; assets can be added, made optional, renamed and removed',async t=>{
  const f=await app(t);const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const kael=byKey(await reqs(f,id),'character:kael');
  assert.equal((await f.post(`/asset-list/${kael.id}/update`,{description:'a tall veteran with a grey beard',model:'sdxl',required:false,prompt:'my own prompt'})).status,200);
  await f.post(`/projects/${id}/asset-list/sync`);
  const after=byKey(await reqs(f,id),'character:kael');
  assert.equal(after.description,'a tall veteran with a grey beard','a hand-edited description is kept');
  assert.equal(after.model,'sdxl');assert.equal(after.required,false);assert.equal(after.prompt,'my own prompt');
  const prop=await f.post(`/projects/${id}/asset-list`,{kind:'object',name:'Ancient altar',description:'a cracked stone altar'});
  assert.equal(prop.status,201);assert.equal(prop.body.source,'manual');
  assert.equal((await f.post(`/projects/${id}/asset-list`,{kind:'object',name:'ancient altar'})).status,409,'names are unique per kind');
  assert.equal((await f.post(`/projects/${id}/asset-list`,{kind:'weapon',name:'x'})).status,400);
  assert.equal((await f.post(`/asset-list/${kael.id}/update`,{model:'flux'})).status,400);
  assert.equal((await f.post(`/asset-list/${prop.body.id}/delete`)).status,200);
  assert.equal((await reqs(f,id)).length,4);
  const noPlan=await f.post('/projects',{title:'Empty',kind:'Folklore',format:'16:9'});
  assert.equal((await f.post(`/projects/${noPlan.body.id}/asset-list/sync`)).status,409);
});

test('a batch plan groups images by model, counts them, and gives no time estimate until one is measured',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const p=await f.post(`/projects/${id}/imagegen/plan`,{scope:'missing',count:1});
  assert.equal(p.status,200);assert.equal(p.body.images,4);
  assert.deepEqual(p.body.byModel,{sdxl:4});assert.equal(p.body.swaps,0);assert.equal(p.body.estimateSeconds,null);
  assert.deepEqual(p.body.items.map(i=>i.model),['sdxl','sdxl','sdxl','sdxl'],'each checkpoint loads once');
  const back=p.body.items.find(i=>i.name==='Temple');
  assert.deepEqual([back.width,back.height],[1152,648]);assert.match(back.positive,/no people/);
  const kael=p.body.items.find(i=>i.name==='Kael');
  assert.deepEqual([kael.width,kael.height],[648,1152],'characters are portrait');assert.match(kael.positive,/one person/);assert.doesNotMatch(kael.positive,/temple|mist/i,'no scene tags on a character');
  const scoped=await f.post(`/projects/${id}/imagegen/plan`,{scope:'scene',sceneId:scenes[1].id});
  assert.deepEqual(scoped.body.assets.map(a=>a.name).sort(),['Forest','Kael']);
  assert.equal((await f.post(`/projects/${id}/imagegen/plan`,{scope:'selected',requirementIds:[]})).status,400);
  assert.equal((await f.post(`/projects/${id}/imagegen/plan`,{scope:'everything'})).status,400);
});

test('more than three images needs confirmation; a batch fills the list and then nothing is missing',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const refused=await generateReferences(f,id,{scope:'missing',count:1});
  assert.equal(refused.status,409);assert.match(refused.body.error,/4 images.*keep this Mac busy.*Confirm/);
  assert.equal(mock.state.submissions,0,'nothing starts before the user confirms');
  const started=await generateReferences(f,id,{scope:'missing',count:1,confirm:true});
  assert.equal(started.status,202);assert.equal(started.body.images,4);
  const done=await until(async()=>{const j=await job(f,started.body.id);return j?.state==='completed'&&j;},'batch never completed',8000);
  assert.equal(done.total,28*4);assert.equal(done.done,done.total);
  const order=[...mock.state.jobs.values()].map(j=>j.workflow[1].inputs.ckpt_name);
  assert.deepEqual(order,['sd_xl_base_1.0.safetensors','sd_xl_base_1.0.safetensors','sd_xl_base_1.0.safetensors','sd_xl_base_1.0.safetensors']);
  const s=await f.state();const list=s.imagegen.requirements.filter(r=>r.project_id===id);
  assert.equal(s.imagegen.results.length,4);
  for(const r of list)assert.equal(s.imagegen.results.filter(x=>x.requirement_id===r.id).length,1,`${r.name} has its image`);
  assert.equal((await f.post(`/projects/${id}/imagegen/plan`,{scope:'missing'})).status,409,'nothing is missing any more');
  const again=await f.post(`/projects/${id}/imagegen/plan`,{scope:'selected',requirementIds:[list[0].id],count:2});
  assert.equal(again.body.images,2,'selected assets can be regenerated for more candidates');
  const timed=await f.post(`/projects/${id}/imagegen/plan`,{scope:'selected',requirementIds:list.map(r=>r.id)});
  assert.equal(typeof timed.body.estimateSeconds,'number','the estimate appears once images have been measured');
});

test('one failed image is recorded on its asset and the rest of the batch continues',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.state.failNumbers.add(2);
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const started=await generateReferences(f,id,{scope:'missing',confirm:true});
  const done=await until(async()=>{const j=await job(f,started.body.id);return j&&j.state!=='running'&&j;},'batch did not finish',8000);
  assert.equal(done.state,'completed');assert.match(done.detail,/3 saved, 1 failed/);
  const s=await f.state();assert.equal(s.imagegen.results.length,3);
  const failed=s.imagegen.requirements.filter(r=>r.last_error);
  assert.equal(failed.length,1);assert.match(failed[0].last_error,/could not generate/);
  // Retrying just that asset clears the error.
  mock.state.failNumbers.clear();
  const retry=await generateReferences(f,id,{scope:'selected',requirementIds:[failed[0].id],count:1});
  assert.equal(retry.status,202);
  await until(async()=>(await job(f,retry.body.id))?.state==='completed');
  const fixed=(await f.state()).imagegen.requirements.find(r=>r.id===failed[0].id);
  assert.equal(fixed.last_error,null);
});

test('a batch where every image fails is reported as failed',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());mock.state.failNumbers=new Set([1,2,3]);
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const r=await generateReferences(f,id,{scope:'selected',requirementIds:(await reqs(f,id)).slice(0,3).map(x=>x.id)});
  assert.equal(r.status,202,'three images need no confirmation');
  const j=await until(async()=>{const x=await job(f,r.body.id);return x&&x.state!=='running'&&x;},'did not finish',8000);
  assert.equal(j.state,'failed');assert.equal((await f.state()).imagegen.results.length,0);
});

test('approving an image saves it to the library, chooses it, and links a character to every scene that uses it',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const kael=byKey(await reqs(f,id),'character:kael');
  const run=await generateReferences(f,id,{scope:'selected',requirementIds:[kael.id],count:2});
  await until(async()=>(await job(f,run.body.id))?.state==='completed');
  const results=(await f.state()).imagegen.results.filter(r=>r.requirement_id===kael.id);
  assert.equal(results.length,2,'two candidates to compare');
  const ok=await f.post(`/asset-list/${kael.id}/approve`,{resultId:results[0].id});
  assert.equal(ok.status,200);assert.equal(ok.body.linkedScenes,2);
  let s=await f.state();
  const entry=s.library.find(l=>l.id===ok.body.libraryId);
  assert.equal(entry.role,'Character');assert.ok(entry.approved);assert.match(entry.license,/Generated locally/);
  assert.deepEqual(s.artLayers.filter(l=>l.item_id===entry.id).map(l=>l.scene_id).sort(),scenes.map(x=>x.id).sort(),'linked as a layer in both scenes');
  assert.equal(s.imagegen.requirements.find(r=>r.id===kael.id).chosen_asset_id,results[0].id);
  assert.equal(s.scenes.find(x=>x.id===scenes[0].id).asset_id,null,'the scene picture is untouched');
  // Choosing the other candidate moves the links; the first library item stays as history.
  const second=await f.post(`/asset-list/${kael.id}/approve`,{resultId:results[1].id});
  s=await f.state();
  assert.deepEqual(s.artLayers.filter(l=>l.item_id===entry.id),[],'the old image is no longer linked');
  assert.equal(s.artLayers.filter(l=>l.item_id===second.body.libraryId).length,2);
  assert.ok(s.library.some(l=>l.id===entry.id),'earlier version kept');
  assert.equal((await f.post(`/asset-list/${kael.id}/delete`)).status,409,'an asset with an approved image cannot be removed');
  assert.equal((await f.post(`/asset-list/${kael.id}/approve`,{resultId:'not-mine'})).status,404);
});

test('a background is approved into the library but never forced onto a scene',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const temple=byKey(await reqs(f,id),'background:temple');
  const run=await generateReferences(f,id,{scope:'selected',requirementIds:[temple.id]});
  await until(async()=>(await job(f,run.body.id))?.state==='completed');
  const [result]=(await f.state()).imagegen.results;
  const ok=await f.post(`/asset-list/${temple.id}/approve`,{resultId:result.id,title:'Moonlit temple'});
  assert.equal(ok.body.linkedScenes,0);
  const s=await f.state();
  assert.equal(s.library.find(l=>l.id===ok.body.libraryId).role,'Background');
  assert.equal(s.scenes.find(x=>x.id===scenes[0].id).asset_id,null);
  assert.equal((await f.post(`/imagegen/results/${result.id}/use`)).status,200,'the user can still choose it as the scene picture');
  assert.equal((await f.state()).scenes.find(x=>x.id===scenes[0].id).asset_id,result.id);
});

test('cancelling a batch keeps the images already saved and clears the lock',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const start=await generateReferences(f,id,{scope:'missing',confirm:true});
  await until(async()=>(await f.state()).imagegen.results.length>=1,'first image never saved');
  mock.hold();
  await until(async()=>{const j=await job(f,start.body.id);return j?.stage.includes('Image 2')&&Number(/step (\d+) of/.exec(j.stage)?.[1]??0)>=2&&j;},'second image never started sampling');
  assert.equal((await f.post(`/jobs/${start.body.id}/cancel`)).status,202);
  const j=await until(async()=>{const x=await job(f,start.body.id);return x?.state==='cancelled'&&x;});
  assert.match(j.detail,/1 image already saved was kept/);
  assert.ok((await f.state()).imagegen.results.length>=1);
  assert.equal(mock.state.calls.filter(c=>c[0]==='interrupt').length,0);
});

// ---- background removal ----
import { writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { encodePng, decodePng, removeBackground } from '../app/server/imagegen/matte.mjs';
import { ImageError, validatePng } from '../app/server/imagegen/png.mjs';

function subject({size=96,bg=[250,250,250],ring=false,noise=false}={}){
  const rgba=Buffer.alloc(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,d=Math.hypot(x-size/2,y-size/2);
    let c=bg;
    if(d<size*0.3&&!(ring&&d<size*0.12))c=[200,30,40];
    if(noise&&c===bg)c=(x+y)%2?[220,40,40]:[40,40,220];
    rgba[i]=c[0];rgba[i+1]=c[1];rgba[i+2]=c[2];rgba[i+3]=255;
  }
  return encodePng({width:size,height:size,rgba});
}
const alphaAt=(png,x,y)=>{const d=decodePng(png);return d.rgba[(y*d.width+x)*4+3];};

test('background removal keeps the subject, clears the plain backdrop, and writes a valid transparent PNG',()=>{
  const {png,removed}=removeBackground(subject());
  assert.equal(validatePng(png).alpha,true);
  assert.equal(alphaAt(png,2,2),0,'corner is transparent');
  assert.equal(alphaAt(png,48,48),255,'subject centre is opaque');
  assert.ok(removed>0.6&&removed<0.9,`removed ${removed}`);
});

test('background enclosed by the subject is kept, and a colourful busy backdrop is refused',()=>{
  const ring=removeBackground(subject({ring:true})).png;
  assert.equal(alphaAt(ring,48,48),255,'a hole inside the subject is not connected to the border, so it stays');
  assert.throws(()=>removeBackground(subject({noise:true})),e=>e instanceof ImageError&&/not plain enough|No plain backdrop/.test(e.message));
  assert.throws(()=>removeBackground(subject({bg:[200,30,40]})),e=>e instanceof ImageError,'nothing left to separate');
});

test('cutout operations are retired; saved artwork is left alone',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const kael=byKey(await reqs(f,id),'character:kael');
  const b=await generateReferences(f,id,{scope:'selected',requirementIds:[kael.id],confirm:true});
  await until(async()=>(await job(f,b.body.id))?.state==='completed');
  const [original]=(await f.state()).imagegen.results;
  for(const action of ['remove-background','refine-cutout','edit-cutout'])
    assert.equal((await f.post(`/imagegen/results/${original.id}/${action}`,{strokes:[]})).status,410,action);
  assert.deepEqual((await f.state()).imagegen.results.map(r=>r.id),[original.id]);
});

test('an image used as the scene picture can be taken out again, restoring the previous picture',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const b=await generateReferences(f,id,{scope:'selected',requirementIds:[byKey(await reqs(f,id),'background:temple').id],count:2,confirm:true});
  await until(async()=>(await job(f,b.body.id))?.state==='completed');
  const [one,two]=(await f.state()).imagegen.results.filter(r=>r.project_id===id);
  const picture=async()=>(await f.state()).scenes.find(s=>s.id===scenes[0].id).asset_id;
  assert.equal(await picture(),null);
  await f.post(`/imagegen/results/${one.id}/use`);await f.post(`/imagegen/results/${two.id}/use`);
  assert.equal(await picture(),two.id);
  assert.equal((await f.post(`/imagegen/results/${two.id}/unuse`)).status,200);
  assert.equal(await picture(),one.id,'the previous picture is back');
  assert.equal((await f.post(`/imagegen/results/${one.id}/unuse`)).status,200);
  assert.equal(await picture(),null,'and then no picture');
  assert.ok((await f.state()).imagegen.results.some(r=>r.id===two.id),'images are kept');
  assert.equal((await f.post(`/imagegen/results/${two.id}/unuse`)).status,404,'only the current picture can be removed');
});

test('taking a picture out of use never restores a previous picture that was discarded',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const b=await generateReferences(f,id,{scope:'selected',requirementIds:[byKey(await reqs(f,id),'background:temple').id],count:2,confirm:true});
  await until(async()=>(await job(f,b.body.id))?.state==='completed');
  const [one,two]=(await f.state()).imagegen.results.filter(r=>r.project_id===id);
  const picture=async()=>(await f.state()).scenes.find(s=>s.id===scenes[0].id).asset_id;
  await f.post(`/imagegen/results/${one.id}/use`);await f.post(`/imagegen/results/${two.id}/use`);
  assert.equal((await f.post(`/imagegen/results/${one.id}/discard`)).status,200,'the replaced picture can be discarded');
  assert.equal((await f.post(`/imagegen/results/${two.id}/unuse`)).status,200);
  assert.equal(await picture(),null,'no picture is restored, because the previous one is discarded');
  assert.deepEqual((await f.state()).imagegen.results.map(r=>r.id),[two.id],'the discarded picture stays out of the list');
});

test('a discarded picture can be restored to the candidates, but never becomes the scene picture by itself',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const b=await generateReferences(f,id,{scope:'selected',requirementIds:[byKey(await reqs(f,id),'background:temple').id],count:2,confirm:true});
  await until(async()=>(await job(f,b.body.id))?.state==='completed');
  const [one,two]=(await f.state()).imagegen.results.filter(r=>r.project_id===id);
  const picture=async()=>(await f.state()).scenes.find(s=>s.id===scenes[0].id).asset_id;
  assert.equal((await f.post(`/imagegen/results/${one.id}/discard`)).status,200);
  assert.deepEqual((await f.state()).imagegen.results.map(r=>r.id),[two.id],'the discarded picture leaves the list');
  assert.equal((await f.post(`/imagegen/results/${one.id}/restore`)).status,200,'the discard can be undone');
  assert.deepEqual((await f.state()).imagegen.results.map(r=>r.id).sort(),[one.id,two.id].sort(),'the restored picture is a candidate again');
  assert.equal(await picture(),null,'restoring does not use the picture as the scene picture');
  assert.equal((await f.post(`/imagegen/results/${one.id}/restore`)).status,404,'restoring a picture that is not discarded is refused');
});

test('a soft grey gradient backdrop is removed, and a subject touching the bottom edge is kept',()=>{
  const size=96,rgba=Buffer.alloc(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,g=255-Math.round(y*0.6);   // white at the top, light grey at the floor
    let c=[g,g,g];
    if(Math.abs(x-48)<14&&y>20)c=[60,50,45];        // a figure whose feet reach the bottom edge
    rgba[i]=c[0];rgba[i+1]=c[1];rgba[i+2]=c[2];rgba[i+3]=255;
  }
  const {png}=removeBackground(encodePng({width:size,height:size,rgba}));
  assert.equal(alphaAt(png,5,90),0,'grey floor is removed');assert.equal(alphaAt(png,5,3),0);
  assert.equal(alphaAt(png,48,90),255,'the figure at the bottom edge stays');
});

test('an approved object is a library Object, linked to its scenes, and usable as a Motion Editor track',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);
  const prop=await f.post(`/projects/${id}/asset-list`,{kind:'object',name:'Ancient altar',description:'a cracked stone altar',scenes:[scenes[0].id]});
  const b=await generateReferences(f,id,{scope:'selected',requirementIds:[prop.body.id],confirm:true});
  await until(async()=>(await job(f,b.body.id))?.state==='completed');
  const result=(await f.state()).imagegen.results.find(r=>r.requirement_id===prop.body.id);
  const ok=await f.post(`/asset-list/${prop.body.id}/approve`,{resultId:result.id});
  assert.equal(ok.status,200);
  const s=await f.state();
  const entry=s.library.find(l=>l.id===ok.body.libraryId);
  assert.equal(entry.role,'Object');
  assert.ok(s.artLayers.some(l=>l.item_id===entry.id&&l.scene_id===scenes[0].id),'linked to the scene that uses it');
  const spec={seconds:4,camera:'Locked',tracks:[{id:'t1',source:entry.id,x:.5,y:.6,size:.2,action:'Still',intensity:1,speed:1,intro:'Fade',outro:'Fade'}]};
  assert.equal((await f.post(`/scenes/${scenes[0].id}/motion/save`,{version:0,spec})).status,200,'an object can be a motion track');
  // an approved object that is not linked yet can be added from the Motion Editor's picker
  const other=await f.post(`/scenes/${scenes[1].id}/artwork/attach`,{id:entry.id});
  assert.equal(other.status,202,'reusing an approved library object in another scene works');
});

test('an existing generated image can be added to an asset from the project’s generated images',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});const {id,scenes}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const list=await reqs(f,id);const temple=byKey(list,'background:temple'),forest=byKey(list,'background:forest');
  const made=await f.post(`/scenes/${scenes[0].id}/imagegen/generate`,{...{model:'sdxl',kind:'background',positive:'a ridge',negative:'x',count:1,seed:5}});
  await until(async()=>(await job(f,made.body.id))?.state==='completed');
  const loose=(await f.state()).imagegen.results.find(r=>!r.requirement_id);
  assert.ok(loose,'an image made in the Scene picture tab belongs to no asset');
  assert.equal((await f.post(`/asset-list/${temple.id}/adopt`,{resultId:loose.id})).status,200);
  assert.equal((await f.state()).imagegen.results.find(r=>r.id===loose.id).requirement_id,temple.id);
  assert.equal((await f.post(`/asset-list/${forest.id}/adopt`,{resultId:'nope'})).status,404);
  await f.post(`/asset-list/${temple.id}/approve`,{resultId:loose.id});
  assert.equal((await f.post(`/asset-list/${forest.id}/adopt`,{resultId:loose.id})).status,409,'an approved image cannot be taken by another asset');
});

test('new character references stay opaque, even when a cutout is asked for',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  mock.state.makeImage=figure;
  const f=await app(t,{mock});const {id}=await project(f);await f.post(`/projects/${id}/asset-list/sync`);
  const kael=byKey(await reqs(f,id),'character:kael');
  const run=await generateReferences(f,id,{scope:'selected',requirementIds:[kael.id],transparent:true,confirm:true});
  await until(async()=>(await job(f,run.body.id))?.state==='completed');
  const mine=(await f.state()).imagegen.results.filter(r=>r.requirement_id===kael.id);
  assert.equal(mine.length,1,'no transparent copy');
  assert.equal(mine[0].meta.alpha,false);assert.deepEqual(mine[0].meta.flags,[]);
});
function figure(w,h,n){
  // An RGB (not RGBA) PNG like ComfyUI's: a red figure on a plain light backdrop.
  const row=w*3,raw=Buffer.alloc((row+1)*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const d=Math.hypot((x-w/2)/(w*0.25),(y-h/2)/(h*0.3)),o=y*(row+1)+1+x*3,c=d<1?[200+(n%50),30,40]:[250,250,250];
    raw[o]=c[0];raw[o+1]=c[1];raw[o+2]=c[2];
  }
  const chunk=(type,body)=>{const head=Buffer.alloc(8);head.writeUInt32BE(body.length,0);head.write(type,4,'latin1');const tail=Buffer.alloc(4);tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4),body])),0);return Buffer.concat([head,body,tail]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
