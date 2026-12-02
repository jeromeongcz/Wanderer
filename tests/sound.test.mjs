import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {soundSpec,synthAmbience} from '../app/server/audio/engine.mjs';
import {nativeAudio} from '../app/server/audio/native-track.mjs';
import {defaultSound,mouthAt,duckByVoice} from '../app/shared/sound.ts';

test('local ambience is deterministic PCM and mix prevents excessive gains',()=>{
  const a=synthAmbience(2),b=synthAmbience(2);
  assert.deepEqual(a,b);
  assert.equal(a.toString('ascii',0,12).slice(8),'WAVE');
  assert.equal(a.readUInt32LE(24),24000);
  assert.equal(a.readUInt32LE(40),96000);
  const loudest=Math.max(...Array.from({length:48000},(_,i)=>Math.abs(a.readInt16LE(44+2*i))));
  assert.ok(loudest>1000&&loudest<10000);
  assert.throws(()=>soundSpec({...defaultSound,voiceGain:.9}));
  assert.throws(()=>soundSpec({...defaultSound,color:'invalid'}));
});
test('caption and viseme clock, voice offset, and bounded native ducking segments',()=>{
  const p=[[0,.1,'pau'],[.1,.2,'aa'],[.2,.3,'m']];
  assert.equal(mouthAt(p,.05).open,0);
  assert.equal(mouthAt(p,.15).open,.8);
  assert.equal(mouthAt(p,.25).open,0);
  const s={...defaultSound,voiceOffset:.55};
  assert.equal(duckByVoice(s,{duration:2},.54),1);
  assert.equal(duckByVoice(s,{duration:2},.6),.36);
  assert.equal(duckByVoice(s,{duration:2},2.6),1);
  const markup=nativeAudio({slot:'bed',duration:4,voiceDuration:2,src:'bed.wav'},s,4);
  assert.equal((markup.match(/<audio/g)||[]).length,3);
  assert.match(markup,/data-start="0\.5500" data-media-start="0\.5500" data-duration="2\.0000"/);
});
test('server synthesizes, caches and stores local tracks and keeps picture on WAV import/replacement',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-sound-')),server=await start({dir,port:0});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const root=`http://127.0.0.1:${server.port}/api`;
  const post=async(path,b)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(b)});
    return [r.status,await r.json()];
  };
  const upload=(path,mime,data)=>fetch(root+path,{method:'POST',headers:{'x-wanderer':'1','content-type':mime,'x-file-name':'fixture'},body:data});
  const state=()=>fetch(root+'/state').then(r=>r.json());
  const [,project]=await post('/projects',{title:'Forest Voices',kind:'Folklore',format:'16:9'});
  const [,scene]=await post('/projects/'+project.id+'/scenes',{title:'Voice'});
  const p='/scenes/'+scene.id;
  const picture=await upload(p+'/import','image/png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64'));
  assert.equal(picture.status,201);
  const keep=(await picture.json()).id;
  const [code,job]=await post(p+'/sound/synthesize',{slot:'bed',seconds:4});
  assert.equal(code,202);
  let row;
  for(let i=0;i<100;i++){
    row=(await state()).jobs.find(j=>j.id===job.id);
    if(row?.state!=='running')break;
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(row.state,'completed',row.detail);
  assert.deepEqual((await post(p+'/sound/synthesize',{slot:'bed',seconds:4}))[1],{reused:true});
  const valid=await upload(p+'/sound/import/voice','audio/wav',synthAmbience(1));
  assert.equal(valid.status,201);
  const sound=(await valid.json()).id;
  const bad=await upload(p+'/sound/import/voice','audio/wav',Buffer.alloc(100));
  assert.equal(bad.status,415);
  const saved=await state();
  assert.equal(saved.scenes[0].asset_id,keep);
  assert.equal(saved.sound[scene.id].tracks.find(t=>t.slot==='voice').asset_id,sound);
  assert.equal((await post(p+'/sound/save',{version:0,spec:{...defaultSound,effect:'Rain'}}))[0],200);
  assert.equal((await state()).sound[scene.id].spec.effect,'Rain');
  assert.equal((await post(p+'/sound/save',{version:0,spec:defaultSound}))[0],409);
});
