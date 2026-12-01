import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {makeTimeline,subtitleFile,dimensions} from '../app/server/export/native.mjs';
import {optionsInput} from '../app/server/export/engine.mjs';
import {defaultExport} from '../app/shared/export.ts';
import {defaultSound} from '../app/shared/sound.ts';

test('timeline quantizes exact frame counts and preserves cue offsets',()=>{
  const voice={slot:'voice',captions:[{start:0,end:.7,text:'A line'}]};
  const sound={spec:{...defaultSound,voiceOffset:.2},tracks:[voice]};
  const t=makeTimeline([{seconds:3.01},{seconds:2.02,sound}],30);
  assert.equal(t.timeline[1].start,3);
  assert.equal(t.frames,151);
  assert.match(subtitleFile(t.timeline),/00:00:03,200 --> 00:00:03,900/);
  assert.deepEqual(dimensions('9:16','1080p'),[1080,1920]);
  assert.deepEqual(dimensions('1:1','720p'),[720,720]);
  assert.throws(()=>optionsInput({...defaultExport,fps:31}));
});

test('exports use an immutable ordered scene snapshot, support range playback, and reuse only exact renders',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-export-'));
  let received,release;
  const fake=Buffer.from('renderer fixture MP4 bytes');
  const renderer=async(snapshot,params)=>{
    received.push(snapshot);
    params.progress('Rendering native frames',1,96);
    await new Promise(resolve=>{release=resolve;});
    const destination=join(params.dir,'result.mp4');
    await writeFile(destination,fake);
    return {destination,srt:'fixture',width:1280,height:720,seconds:4,frames:96,audio:false};
  };
  received=[];
  const server=await start({dir,port:0,renderer});
  t.after(async()=>{release?.();await server.close();await rm(dir,{recursive:true,force:true});});
  const root=`http://127.0.0.1:${server.port}/api`, state=()=>fetch(root+'/state').then(r=>r.json());
  const post=async(path,b)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(b)});
    return [r.status,await r.json()];
  };
  const wait=async(fn)=>{
    for(let i=0;i<80;i++){const q=await fn();if(q)return q;await new Promise(r=>setTimeout(r,10));}
    assert.fail('Timed out waiting on export');
  };
  const [,p]=await post('/projects',{title:'Test export',kind:'Folklore',format:'16:9'});
  const [,s]=await post('/projects/'+p.id+'/scenes',{title:'Opening'});
  const path='/projects/'+p.id+'/export';
  const opts={...defaultExport,resolution:'720p',fps:24,captions:'srt'};
  assert.equal((await post(path,opts))[0],422);
  const pic=await fetch(root+'/scenes/'+s.id+'/import',{method:'POST',headers:{'x-wanderer':'1','x-file-name':'still.png','content-type':'image/png'},
    body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64')});
  assert.equal(pic.status,201);
  const asset=(await pic.json()).id;
  const [code,queued]=await post(path,opts);
  assert.equal(code,202);
  const running=await wait(async()=>(await state()).exports.find(e=>e.id===queued.id&&e.done===1));
  assert.equal(running.total,96);
  assert.equal(received[0].scenes[0].asset.id,asset);
  assert.equal((await post(path,opts))[0],409);
  release();
  await wait(async()=>(await state()).exports.find(e=>e.id===queued.id&&e.state==='completed'));
  const playback=await fetch(root+'/exports/'+queued.id+'/mp4',{headers:{range:'bytes=0-7'}});
  assert.equal(playback.status,206);
  assert.deepEqual(Buffer.from(await playback.arrayBuffer()),fake.subarray(0,8));
  assert.equal(await (await fetch(root+'/exports/'+queued.id+'/srt')).text(),'fixture');
  assert.deepEqual((await post(path,opts))[1],{id:queued.id,reused:true});
  assert.equal(received.length,1);
  assert.ok((await state()).notices.some(n=>n.title==='Export ready'));
});
