import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile,mkdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname,join,resolve } from 'node:path';
import { start } from '../../app/server/index.mjs';
import { defaultExport } from '../../app/shared/export.ts';
import { defaultSound } from '../../app/shared/sound.ts';
import { motionDefault } from '../../app/shared/motion.ts';

const plate=process.env.WANDERER_ART_PLATE??fileURLToPath(new URL('../phase0/assets/balete.jpg',import.meta.url));
if(!plate)throw new Error('Pass the existing Phase 0 Balete JPG in WANDERER_ART_PLATE.');
const target=resolve(process.argv[2]??'workspace/benchmarks/Wanderer-The-Witch-Who-Stole-the-Moon.mp4');
const dir=await mkdtemp(join(tmpdir(),'wanderer-one-minute-'));
const server=await start({port:0,dir});
const root='http://127.0.0.1:'+server.port+'/api';
const state=()=>fetch(root+'/state').then(r=>r.json());
async function post(path,body,mime='application/json',filename){
  const r=await fetch(root+path,{method:'POST',headers:{'x-wanderer':'1','content-type':mime,
    ...(filename?{'x-file-name':encodeURIComponent(filename)}:{})},body:mime==='application/json'?JSON.stringify(body):body});
  const result=await r.json();if(!r.ok)throw Error(path+' '+JSON.stringify(result));return result;
}
async function wait(id,label){
  const until=Date.now()+18*60_000;
  let last='';
  while(Date.now()<until){
    const j=(await state()).jobs.find(j=>j.id===id);
    if(j?.state==='completed')return j;
    if(j&&!['running','queued'].includes(j.state))throw Error(j.detail||j.stage);
    const status=j?.total?`${j.stage} ${j.done}/${j.total}`:j?.stage;
    if(status!==last){console.log(label,status);last=status;}
    await new Promise(r=>setTimeout(r,label==='Export'?1600:220));
  }
  throw Error('Benchmark did not finish.');
}
const shots=[
  {title:'A lantern calls',line:'On the night the moon disappeared, a lantern called Mara into the forest.',fx:'Fog',color:'#81bca8'},
  {title:'The reflection',line:'A koi carried a pale light. It was the moon’s last reflection, looking for its way home.',plate:'Mist on the River',swim:true,fx:'Snow',color:'#bef3ed'},
  {title:'Mara’s confession',line:'I hid the moon so my village could sleep. Without it, the river forgot the way home.',speaker:true,fx:'Embers',color:'#ffc181'},
  {title:'A silver circle',line:'She opened the lantern. Water rose, and one silver circle grew among the roots.',speaker:true,fx:'Runes',color:'#dbbaff'},
  {title:'The way home',line:'The village woke to the river’s song. The koi followed the moonlight back to the mountain.',plate:'Moonlit Ridge',swim:true,fx:'Snow',color:'#a5e1e9'},
  {title:'The forest remembers',line:'At dawn, a small flame waited at her door. The forest remembered her name.',speaker:true,fx:'Embers',color:'#ffcf94'},
];
try{
  const show=await post('/projects',{title:'The Witch Who Stole the Moon',kind:'Original short story',format:'16:9'});
  let shared=null,ambience=null;
  for(const [index,shot] of shots.entries()){
    const s=await post('/projects/'+show.id+'/scenes',{title:shot.title});
    const path='/scenes/'+s.id;
    if(index===0){
      const a=await post(path+'/import',await readFile(plate),'image/jpeg','Balete forest.jpg');
      shared=(await post('/assets/'+a.id+'/library',{title:'Balete Forest',role:'Background',license:'Existing original Wanderer benchmark artwork',tags:['forest','folklore']})).id;
      await post('/library/'+shared+'/approve',{});
    }else if(shot.plate)await wait((await post(path+'/artwork/generate',{preset:shot.plate,seed:138+index})).id,shot.title);
    else await wait((await post(path+'/artwork/attach',{id:shared})).id,shot.title);
    const motion={...motionDefault,seconds:10,camera:index%2?'Drift left':'Slow push',
      tracks:shot.swim?motionDefault.tracks.map(t=>({...t,y:.76,size:.32,speed:.78,intensity:.9})):[]};
    await post(path+'/motion/approve',{version:0,spec:motion});
    await post(path+'/sound/save',{version:0,spec:{...defaultSound,effect:shot.fx,color:shot.color,speaker:!!shot.speaker,
      captions:true,voiceOffset:1.25,duration:10,strength:.60,scale:.92}});
    await wait((await post(path+'/sound/synthesize',{slot:'voice',text:shot.line})).id,shot.title);
    if(!ambience){
      await wait((await post(path+'/sound/synthesize',{slot:'bed',seconds:10})).id,shot.title);
      const track=(await state()).sound[s.id].tracks.find(t=>t.slot==='bed');
      ambience=Buffer.from(await (await fetch(root+'/assets/'+track.asset_id)).arrayBuffer());
    }else await post(path+'/sound/import/bed',ambience,'audio/wav','Moonlit ambience.wav');
  }
  const before=performance.now();
  const opts={...defaultExport,transition:'Dip to black'};
  const queued=await post('/projects/'+show.id+'/export',opts);
  const complete=await wait(queued.id,'Export');
  assert.equal(complete.result.seconds,60);
  assert.equal(complete.result.frames,1800);
  assert.equal(complete.result.audio,true);
  assert.ok(complete.result.quality.captionCount>=6);
  assert.ok(complete.result.quality.stagedDistinct<complete.result.quality.assetReferences);
  const res=await fetch(root+'/exports/'+queued.id+'/mp4');
  assert.equal(res.status,200);
  await mkdir(dirname(target),{recursive:true});
  await writeFile(target,Buffer.from(await res.arrayBuffer()));
  assert.deepEqual(await post('/projects/'+show.id+'/export',opts),{id:queued.id,reused:true});
  const report={wallSeconds:Number(((performance.now()-before)/1000).toFixed(2)),sourceStorySeconds:60,sample:target.split('/').at(-1),
    textProviderRequests:0,imageProviderRequests:0,result:complete.result};
  await writeFile(target.replace(/\.mp4$/,'.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{await server.close();await rm(dir,{recursive:true,force:true});}
