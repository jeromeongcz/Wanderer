import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile,mkdir,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { start } from '../../app/server/index.mjs';
import { defaultExport } from '../../app/shared/export.ts';
import { defaultSound } from '../../app/shared/sound.ts';
import { motionDefault } from '../../app/shared/motion.ts';

const input=process.env.WANDERER_TEST_VIDEO;
const plate=process.env.WANDERER_ART_PLATE;
const trimmed=process.argv.includes('--trim');
if(!input||(!plate&&!trimmed))throw new Error('Set paths to the existing Phase 0 Balete Watcher MP4 and JPG.');
const dest=process.argv.slice(2).find(x=>x!=='--trim');
const out=resolve(dest??(trimmed?'workspace/benchmarks/Wanderer-Trimmed-Scene.mp4':'workspace/benchmarks/Wanderer-The-Forest-Remembers.mp4'));
const dir=await mkdtemp(join(tmpdir(),'wanderer-production-demo-'));
const server=await start({port:0,dir});
const origin='http://127.0.0.1:'+server.port;
const state=()=>fetch(origin+'/api/state').then(r=>r.json());
const call=async(path,body,mime='application/json',filename)=>{
  const r=await fetch(origin+'/api'+path,{method:'POST',
    headers:{'x-wanderer':'1','content-type':mime,...(filename?{'x-file-name':encodeURIComponent(filename)}:{})},
    body:mime==='application/json'?JSON.stringify(body):body});
  const result=await r.json();
  if(!r.ok)throw new Error(path+' '+JSON.stringify(result));
  return result;
};
async function wait(id){
  const deadline=Date.now()+20*60_000;
  let previous='';
  while(Date.now()<deadline){
    const row=(await state()).jobs.find(j=>j.id===id);
    if(row?.state==='completed')return row;
    if(row&&row.state!=='running')throw new Error(row.detail||row.stage);
    const label=row?.stage+(row?.total?(' '+row.done+'/'+row.total):'');
    if(label!==previous){console.log(label);previous=label;}
    await new Promise(r=>setTimeout(r,500));
  }
  throw new Error('Benchmark did not complete before deadline.');
}
try{
  const project=await call('/projects',{title:'The Forest Remembers',kind:'Folklore',format:'16:9'});
  const scenes=[];
  for(const title of trimmed?['The lantern']:['The lantern','A light on the river','The forest speaks']){
    scenes.push(await call('/projects/'+project.id+'/scenes',{title}));
  }
  const [first,second,third]=scenes.map(x=>'/scenes/'+x.id);
  await call(first+'/import',await readFile(input),'video/mp4','Balete Watcher.mp4');
  if(trimmed)await call('/projects/'+project.id+'/timeline',{op:'edit',version:0,sceneId:scenes[0].id,title:'Trimmed Lantern',trimIn:.75,duration:1.75});
  else {
  await wait((await call(second+'/artwork/generate',{preset:'Mist on the River',seed:138})).id);
  await call(second+'/motion/approve',{version:0,spec:{...motionDefault,tracks:motionDefault.tracks.map(t=>({...t,y:.79}))}});
  await call(third+'/import',await readFile(plate),'image/jpeg','Balete plate.jpg');
  await call(third+'/motion/approve',{version:0,spec:{seconds:5,camera:'Slow push',tracks:[]}});
  await call(third+'/sound/save',{version:0,spec:{...defaultSound,effect:'Runes',speaker:true,strength:.79,
    color:'#dea9ff',voiceOffset:.28,duration:5}});
  await wait((await call(third+'/sound/synthesize',{slot:'voice',text:'The river carried one light home. The forest remembered.'})).id);
  await wait((await call(third+'/sound/synthesize',{slot:'bed',seconds:5})).id);
  }
  const options=trimmed?{...defaultExport,resolution:'720p',fps:24,sceneId:scenes[0].id}:{...defaultExport,transition:'Dip to black'};
  const before=performance.now();
  const result=await call('/projects/'+project.id+'/export',options);
  assert.equal(result.reused,false);
  const job=await wait(result.id);
  const response=await fetch(origin+'/api/exports/'+result.id+'/mp4');
  assert.equal(response.status,200);
  await mkdir(resolve(out,'..'),{recursive:true});
  await writeFile(out,Buffer.from(await response.arrayBuffer()));
  assert.deepEqual(await call('/projects/'+project.id+'/export',options),{id:result.id,reused:true});
  console.log(JSON.stringify({wallSeconds:((performance.now()-before)/1000).toFixed(2),result:job.result,output:out}));
}finally{
  await server.close();await rm(dir,{recursive:true,force:true});
}
