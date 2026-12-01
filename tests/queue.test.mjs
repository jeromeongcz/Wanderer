import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {defaultExport} from '../app/shared/export.ts';

async function harness(t){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-queue-'));
  const attempts=[];
  const renderer=async(snapshot,work)=>{
    const action={snapshot,release:null};
    attempts.push(action);
    await new Promise((ok,fail)=>{
      action.release=ok;
      if(work.signal.aborted)fail(Error('Cancelled.'));
      else work.signal.addEventListener('abort',()=>fail(Error('Cancelled.')),{once:true});
    });
    const destination=join(work.dir,'result.mp4');
    await writeFile(destination,'native pipeline fixture');
    return {destination,srt:null,width:1280,height:720,frames:96,seconds:4,audio:false};
  };
  let server=await start({dir,port:0,renderer});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const root=()=>`http://127.0.0.1:${server.port}/api`;
  const post=async(path,b)=>{
    const r=await fetch(root()+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(b)});
    return {code:r.status,body:await r.json()};
  };
  async function wait(fn){
    for(let i=0;i<100;i++){const q=await fn();if(q)return q;await new Promise(r=>setTimeout(r,10));}
    assert.fail('Export state did not arrive');
  }
  const state=()=>fetch(root()+'/state').then(r=>r.json());
  const job=async id=>(await state()).exports.find(x=>x.id===id);
  const stage=(id,s)=>wait(async()=>{const j=await job(id);return j?.state===s?j:null;});
  const edit=(id,action)=>post('/jobs/'+id+'/native',{action});
  const p=(await post('/projects',{title:'Queue test',kind:'Folklore',format:'16:9'})).body;
  const scene=(await post('/projects/'+p.id+'/scenes',{title:'Scene'})).body;
  await post('/scenes/'+scene.id+'/motion/approve',{version:0,spec:{seconds:4,camera:'Locked',tracks:[
    {id:'koi',source:'koi',x:.5,y:.5,size:.4,action:'Swim',intensity:1,speed:1,intro:'Hold',outro:'Hold'}
  ]}});
  return {attempts,state,post,edit,wait,job,stage,
    enqueue:options=>post('/projects/'+p.id+'/export',{...defaultExport,...options}),
    restart:async()=>{await server.close();server=await start({dir,port:0,renderer});}};
}
test('native jobs queue once; pause and priority work; cancel and targeted retry preserve the original job',async t=>{
  const h=await harness(t);
  const a=(await h.enqueue({fps:24})).body.id;
  const b=(await h.enqueue({resolution:'720p'})).body.id;
  const c=(await h.enqueue({quality:'draft'})).body.id;
  const d=(await h.enqueue({captions:'srt'})).body.id;
  await h.stage(a,'running');await h.stage(b,'queued');await h.stage(c,'queued');await h.stage(d,'queued');
  assert.equal((await h.enqueue({resolution:'720p'})).code,409);
  assert.equal((await h.edit(a,'pause')).code,409);
  assert.equal((await h.edit(b,'pause')).code,200);
  assert.equal((await h.edit(c,'priority')).code,200);
  await h.wait(()=>h.attempts[0]?.release);h.attempts[0].release();
  await h.stage(c,'running');await h.stage(b,'paused');
  assert.equal((await h.post('/jobs/'+c+'/cancel',{})).code,202);
  await h.stage(c,'cancelled');
  await h.stage(d,'running');
  assert.equal((await h.edit(b,'resume')).code,200);
  await h.wait(()=>h.attempts[2]?.release);h.attempts[2].release();await h.stage(d,'completed');
  await h.stage(b,'running');
  await h.wait(()=>h.attempts[3]?.release);h.attempts[3].release();
  await h.stage(b,'completed');
  const retry=(await h.edit(c,'retry')).body.id;
  assert.notEqual(retry,c);
  assert.equal((await h.stage(retry,'running')).parent_id,c);
  await h.wait(()=>h.attempts[4]?.release);
  assert.deepEqual(h.attempts[4].snapshot,h.attempts[1].snapshot);
  h.attempts[4].release();
  await h.stage(retry,'completed');
});
test('restart leaves queued exports paused and running exports interrupted; nothing restarts until requested',async t=>{
  const h=await harness(t);
  const active=(await h.enqueue({quality:'draft'})).body.id;
  const queued=(await h.enqueue({quality:'delivery'})).body.id;
  await h.stage(active,'running');await h.stage(queued,'queued');
  await h.wait(()=>h.attempts.length===1);
  await h.restart();
  await h.stage(active,'interrupted');await h.stage(queued,'paused');
  assert.equal(h.attempts.length,1);
  assert.equal((await h.edit(queued,'resume')).code,200);
  await h.stage(queued,'running');
  await h.wait(()=>h.attempts[1]?.release);
  h.attempts[1].release();await h.stage(queued,'completed');
});
