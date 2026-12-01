import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {start} from '../app/server/index.mjs';
import {raster} from '../app/server/artwork/raster.mjs';

test('procedural raster is deterministic, spatially colored and supports transparent layers',()=>{
  const input={preset:'Mist on the River',width:192,height:108,seed:42};
  const a=raster(input),b=raster(input);
  assert.deepEqual(a,b);
  assert.notDeepEqual(a,raster({...input,seed:43}));
  assert.equal(a.readUInt32BE(16),192);
  assert.equal(a.readUInt32BE(20),108);
  function raw(bytes){return inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)));}
  assert.ok(new Set(raw(a)).size>30);
  const layer=raw(raster({...input,preset:'Foreground Foliage'}));
  assert.equal(layer[(1+4*96)+3],0);
  assert.ok(layer[4]>0);
});
async function setup(t){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-art-')),app=await start({port:0,dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  const root=`http://127.0.0.1:${app.port}/api`;
  const post=async(path,b)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(b)});
    return {code:r.status,body:await r.json()};
  };
  const state=()=>fetch(root+'/state').then(r=>r.json());
  const scene=async(title,format='16:9')=>{
    const p=await post('/projects',{title,format,kind:'Folklore'});
    assert.equal(p.code,201);
    const s=await post('/projects/'+p.body.id+'/scenes',{title:'Opening'});
    assert.equal(s.code,201);
    return {project:p.body.id,id:s.body.id};
  };
  const art=(id,op,b)=>post('/scenes/'+id+'/artwork/'+op,b);
  const awaitJob=async id=>{
    for(let i=0;i<120;i++){
      const j=(await state()).jobs.find(x=>x.id===id);
      if(j&&j.state!=='running'){assert.equal(j.state,'completed',j.detail);return;}
      await new Promise(r=>setTimeout(r,15));
    }
    assert.fail('Artwork job timed out');
  };
  return {root,post,state,scene,art,awaitJob};
}

test('generate, cache, version and reuse approved raster across projects without changing original bytes',async t=>{
  const f=await setup(t),s=await f.scene('Origin','9:16'),other=await f.scene('Reuse');
  const locally={preset:'Mist on the River',seed:138};
  const gen=await f.art(s.id,'generate',locally);assert.equal(gen.code,202);await f.awaitJob(gen.body.id);
  const a=(await f.state()).scenes.find(x=>x.id===s.id).asset_id;
  assert.deepEqual((await f.art(s.id,'generate',locally)).body,{reused:true});
  const im=Buffer.from(await (await fetch(f.root+'/assets/'+a)).arrayBuffer());
  assert.equal(im.readUInt32BE(16),540);assert.equal(im.readUInt32BE(20),960);
  const entry={title:'River fog',role:'Background',license:'Original procedural artwork',tags:['Moon','River']};
  const p=await f.post('/assets/'+a+'/library',entry);assert.equal(p.code,200);
  assert.deepEqual((await f.post('/assets/'+a+'/library',entry)).body,{id:p.body.id,reused:true});
  assert.equal((await f.art(other.id,'attach',{id:p.body.id})).code,409);
  await f.post('/library/'+p.body.id+'/approve',{});
  const reuse=await f.art(other.id,'attach',{id:p.body.id});
  assert.equal(reuse.code,202);await f.awaitJob(reuse.body.id);
  const copied=(await f.state()).scenes.find(x=>x.id===other.id).asset_id;
  assert.notEqual(copied,a);
  assert.deepEqual(Buffer.from(await (await fetch(f.root+'/assets/'+copied)).arrayBuffer()),im);
  const v=await f.art(s.id,'generate',{...locally,seed:139});
  await f.awaitJob(v.body.id);
  const newer=(await f.state()).scenes.find(x=>x.id===s.id).asset_id;
  await f.post('/assets/'+newer+'/library',{...entry,title:'River fog revision',parent:p.body.id});
  const state=await f.state();assert.equal(state.library.length,2);
  assert.equal(state.library.find(x=>x.parent_id===p.body.id).approved,null);
  assert.equal(state.library.find(x=>x.id===p.body.id).approved>0,true);
  const ref=await f.post('/assets/'+a+'/library',{...entry,role:'Reference sheet',title:'River reference'});
  await f.post('/library/'+ref.body.id+'/approve',{});
  assert.equal((await f.art(other.id,'attach',{id:ref.body.id})).body.linked,true);
  assert.equal((await f.state()).scenes.find(x=>x.id===other.id).asset_id,copied);
  assert.deepEqual((await f.state()).artLayers,[{scene_id:other.id,item_id:ref.body.id}]);
  await f.art(other.id,'detach',{id:ref.body.id});
  assert.equal((await f.state()).artLayers.length,0);
});
test('manual artwork prompt includes project and scene without starting a job',async t=>{
  const f=await setup(t),s=await f.scene('Guardians of the river');
  const prompt=await f.art(s.id,'prompt',{});
  assert.equal(prompt.code,200);
  assert.match(prompt.body.text,/Guardians of the river.+Opening/);
  assert.equal((await f.state()).jobs.length,0);
});
