import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp,rm,writeFile } from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { start } from '../app/server/index.mjs';
import { defaultExport } from '../app/shared/export.ts';

test('scene editing, reordering, duplicate, archive, undo/redo and restore keep source media and affect final order only',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-timeline-'));
  let received;
  const server=await start({port:0,dir,renderer:async(snapshot,work)=>{
    received=snapshot;
    const destination=join(work.dir,'result.mp4');
    await writeFile(destination,'fixture');
    return {destination,srt:null,width:1920,height:1080,seconds:3,frames:90,audio:false};
  }});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const root=`http://127.0.0.1:${server.port}/api`;
  const state=()=>fetch(root+'/state').then(r=>r.json());
  const post=async(path,b)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(b)});
    return {code:r.status,body:await r.json()};
  };
  const {body:p}=await post('/projects',{title:'Non-destructive timeline',kind:'Folklore',format:'16:9'});
  const base='/projects/'+p.id;
  const {body:a}=await post(base+'/scenes',{title:'First'});
  const {body:b}=await post(base+'/scenes',{title:'Second'});
  const upload=await fetch(root+'/scenes/'+a.id+'/import',{method:'POST',headers:{
    'x-wanderer':'1','content-type':'video/mp4','x-file-name':'fixture.mp4',
  },body:Buffer.from([0,0,0,16,102,116,121,112,109,112,52,50,0,0,0,0])});
  assert.equal(upload.status,201);
  const asset=(await upload.json()).id;
  let version=0;
  const edit=async(op,b={})=>{
    const r=await post(base+'/timeline',{version,op,...b});
    assert.equal(r.code,200,JSON.stringify(r.body));
    version=r.body.version;return r.body;
  };
  const titles=async()=>(await state()).scenes.map(x=>x.title);
  await edit('edit',{sceneId:a.id,title:'Trimmed',trimIn:1,duration:3});
  await edit('reorder',{order:[b.id,a.id]});
  assert.deepEqual(await titles(),['Second','Trimmed']);
  const dup=await edit('duplicate',{sceneId:a.id});
  assert.equal((await state()).scenes.find(s=>s.id===dup.selection).asset_id,asset);
  await edit('archive',{sceneId:a.id});assert.deepEqual(await titles(),['Second','Trimmed (copy)']);
  await edit('undo');assert.deepEqual(await titles(),['Second','Trimmed','Trimmed (copy)']);
  await edit('redo');assert.deepEqual(await titles(),['Second','Trimmed (copy)']);
  await edit('restore',{seq:1});assert.deepEqual(await titles(),['Trimmed','Second']);
  const late=await post(base+'/timeline',{version:1,op:'undo'});assert.equal(late.code,409);
  const wrong=await post(base+'/timeline',{version,op:'edit',sceneId:b.id,title:'Second',trimIn:1,duration:2});
  assert.equal(wrong.code,400);
  const exp=await post(base+'/export',{...defaultExport,sceneId:a.id});
  assert.equal(exp.code,202);
  for(let i=0;i<60&&!received;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(received.scenes[0].mediaStart,1);
  assert.equal(received.scenes[0].seconds,3);
  assert.equal((await state()).assets.length,1);
});
