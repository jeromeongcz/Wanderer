import assert from 'node:assert/strict';
import {test} from 'node:test';
import {app,mockComfy,job,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

async function project(f){
  const {body:{id}}=await f.post('/projects',{title:'Forest',kind:'Folklore',format:'16:9',premise:'A lantern in the forest.'});
  const base='/projects/'+id;
  const cfg={...configDefault,duration:8,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  assert.equal((await f.post(base+'/creative/config',{version:0,config:cfg})).status,200);
  const draft=forestPlan();
  for(const q of draft.scenes[0].production.shots)q.sequences=q.sequences.filter(s=>['background','character','camera','narration','environment'].includes(s.kind));
  const saved=await f.post(base+'/creative/draft',{version:1,draft});assert.equal(saved.status,200,JSON.stringify(saved.body));
  return {base,draft,approve:()=>f.post(base+'/creative/approve',{version:saved.body.version,continue:true})};
}

test('approved sequence uses existing local image jobs; target exactly one frame and keep unfinished work',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  mock.state.makeImage=(width,height,index)=>{
    const rgba=Buffer.alloc(width*height*4);
    for(let y=height/4|0;y<height*.8;y++)for(let x=width/3|0;x<width*.65;x++){
      const i=(y*width+x)*4;rgba[i]=90+index;rgba[i+1]=170;rgba[i+2]=210;rgba[i+3]=255;
    }
    return encodePng({width,height,rgba});
  };
  const f=await app(t,{mock});
  const {base,draft,approve}=await project(f);
  assert.equal((await f.get(base+'/sequences')).status,409);
  assert.equal((await approve()).status,200);
  const shown=await f.get(base+'/sequences');
  assert.equal(shown.status,200);
  assert.equal(shown.body.assets.length,5);
  assert.equal((await f.post(base+'/sequences',{})).status,409,'large batches need confirmation');
  const q=draft.scenes[0].production.shots[1], seq=q.sequences.find(s=>s.kind==='character');
  const request={shotId:q.id,sequenceId:seq.id,frame:2};
  const started=await f.post(base+'/sequences',request);
  assert.equal(started.status,202,JSON.stringify(started.body));
  await until(async()=>(await job(f,started.body.id))?.state==='completed');
  const after=(await f.get(base+'/sequences')).body.assets.find(a=>a.candidates.length);
  assert.equal(after.uses.length,2);
  assert.equal(after.uses[1].frame,2);
  assert.equal(mock.state.submissions,1);
  const scoped={fingerprint:after.fingerprint,candidateId:after.candidates[0].id};
  assert.equal((await f.post(base+'/sequences/approve-frames',scoped)).status,409);
  const prep=await f.post(base+'/sequences/prepare',scoped);
  assert.equal(prep.status,202,JSON.stringify(prep.body));
  await until(async()=>(await job(f,prep.body.id))?.state==='completed');
  assert.equal((await f.post(base+'/sequences/approve-frames',scoped)).status,200);
  const bound=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===scoped.fingerprint);
  assert.ok(bound.binding.approved);
  assert.ok(bound.candidates[0].prepared.geometry.width<bound.candidates[0].prepared.geometry.w);
  assert.equal(mock.state.submissions,1,'preparing and approving a frame do not invoke ComfyUI');
  assert.equal((await f.post(base+'/sequences',request)).status,409,'an existing candidate prevents needless regeneration');
  const replace=await f.post(base+'/sequences',{...request,replace:true,confirm:true});
  assert.equal(replace.status,202);
  await until(async()=>(await job(f,replace.body.id))?.state==='completed');
  assert.equal((await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===after.fingerprint).candidates.length,2);
});

test('importing a prepared PNG creates a review candidate without invoking ComfyUI or touching the legacy scene picture',async t=>{
  const f=await app(t);const {base,approve}=await project(f);
  const approved=await approve();assert.equal(approved.status,200);
  const report=(await f.get(base+'/sequences')).body, key=report.assets[0].fingerprint;
  const bytes=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255)});
  const route=f.url()+'/api'+base+'/sequences/import/';
  const upload=key=>fetch(route+key,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'plate.png'},body:bytes});
  assert.equal((await upload('0'.repeat(32))).status,404);
  const saved=await upload(key);assert.equal(saved.status,201,await saved.clone().text());
  const item=(await f.get(base+'/sequences')).body.assets.find(a=>a.fingerprint===key);
  assert.equal(item.candidates.length,1);assert.equal(item.binding,null);
  assert.equal(item.candidates[0].model,'local-import');
  assert.ok((await f.state()).scenes.every(s=>s.asset_id===null));
});
