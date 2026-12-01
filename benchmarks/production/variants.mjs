import assert from 'node:assert/strict';
import { mkdtemp,rm,writeFile,mkdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { start } from '../../app/server/index.mjs';
import { defaultExport } from '../../app/shared/export.ts';
import { defaultSound } from '../../app/shared/sound.ts';
import { defaultTrack } from '../../app/shared/motion.ts';
import { blankBible } from '../../app/shared/series.ts';
import { configDefault } from '../../app/shared/creative.ts';

const mode=process.argv[2];
if(!['b05','b07','b08'].includes(mode))throw Error('Choose b05, b07 or b08.');
const plate=process.env.WANDERER_ART_PLATE??fileURLToPath(new URL('../phase0/assets/balete.jpg',import.meta.url));
if(mode!=='b08'&&!plate)throw Error('Set WANDERER_ART_PLATE to the prior Balete JPG.');
const dir=await mkdtemp(join(tmpdir(),'wanderer-benchmark-')),app=await start({port:0,dir});
const out=resolve('workspace/benchmarks'),root='http://127.0.0.1:'+app.port+'/api';
const state=()=>fetch(root+'/state').then(r=>r.json());
const evidence={id:'S1',title:'NASA Science: Moon Phases',url:'https://science.nasa.gov/moon/moon-phases/',
  excerpt:'The phases depend on our changing view of the sunlit hemisphere. The phase cycle lasts about 29.5 days, and reflected Earth light can dimly illuminate the night side.',verified:true};
let shared=null,ambience=null,browser,page;
const post=async(path,body,mime='application/json',name='')=>{
  const r=await fetch(root+path,{method:'POST',headers:{'x-wanderer':'1','content-type':mime,...(name?{'x-file-name':encodeURIComponent(name)}:{})},
    body:mime==='application/json'?JSON.stringify(body):body});
  const data=await r.json();if(!r.ok)throw Error(path+' '+JSON.stringify(data));return data;
};
async function wait(id,type){
  const end=Date.now()+15*60_000;let last=-1;
  while(Date.now()<end){
    const j=(await state()).jobs.find(x=>x.id===id);
    if(j?.state==='completed')return j;
    if(j&&!['running','queued'].includes(j.state))throw Error(j.detail||j.stage);
    if(type==='export'&&j?.total&&Math.floor(10*j.done/j.total)>last){
      last=Math.floor(10*j.done/j.total);console.log('Native export:',j.done+'/'+j.total);
    }
    await new Promise(r=>setTimeout(r,type==='export'?1600:180));
  }
  throw Error('Local benchmark timed out.');
}
async function diagram({phase,heading,note,explain}){
  if(!page){
    browser=await chromium.launch({executablePath:process.env.HYPERFRAMES_BROWSER_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
    page=await browser.newPage();await page.setContent('<canvas width="1280" height="720"></canvas>');
  }
  const data=await page.evaluate(({phase,heading,note,explain})=>{
    const can=document.querySelector('canvas'),c=can.getContext('2d'),w=1280,h=720;
    const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#0e1834');g.addColorStop(1,'#202b42');c.fillStyle=g;c.fillRect(0,0,w,h);
    let seed=417;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(let n=0;n<280;n++){c.fillStyle='rgba(190,209,245,'+(random()*.40+.08)+')';c.fillRect(random()*w,random()*h,1+random(),1+random());}
    const plate=c.createImageData(332,332);
    for(let y=0;y<332;y++)for(let x=0;x<332;x++){
      const nx=(x-166)/164,ny=(y-166)/164,dist=nx*nx+ny*ny;if(dist>1)continue;
      const z=Math.sqrt(1-dist),light=Math.max(0,nx*Math.sin(phase)+z*Math.cos(phase)),texture=.86+Math.sin(nx*17)*Math.cos(ny*9)*.075+(random()-.5)*.16;
      const value=(note==='Earthshine'?33:12)+212*light**.44*texture;
      const p=(y*332+x)*4;plate.data[p]=value;plate.data[p+1]=value*.98;plate.data[p+2]=value*.88+8;plate.data[p+3]=255;
    }
    c.putImageData(plate,783,140);
    c.fillStyle='#96c8ff';c.font='600 19px system-ui';c.fillText('WANDERER  /  NIGHT SKY NOTES',102,147);
    c.fillStyle='#f3f4fa';c.font='700 53px system-ui';c.fillText(heading,102,242,630);
    c.fillStyle='#b6c9e7';c.font='500 26px system-ui';
    for(const [i,line] of explain.entries())c.fillText(line,104,304+i*40,620);
    c.fillStyle='#a6c6ee';c.font='500 19px system-ui';c.fillText(note+' • illustration',800,515);
    c.fillText('Source: NASA Science / Moon Phases',106,565);
    return can.toDataURL().split(',')[1];
  },{phase,heading,note,explain});
  return Buffer.from(data,'base64');
}
async function project(title,kind,shots,seconds,filename){
  const p=await post('/projects',{title,kind,format:'16:9'});
  let rows=[];
  if(kind==='Facts & discoveries'){
    await post('/projects/'+p.id+'/creative/config',{version:0,config:{...configDefault,duration:60,style:'Documentary',mode:'Manual',sources:[evidence]}});
    const plan={title,logline:'Why the moon seems to change shape.',storyArc:'Explain phases, the full and new moon, and earthshine.',
      characters:[],environments:[{name:'Night sky diagrams',description:'Schematic illustrations, not to scale.'}],
      scenes:shots.map(s=>({title:s.heading,seconds,beat:s.note,narration:s.line,dialogue:[],characters:[],environment:'Night sky diagrams',
        shot:'Close diagram',art:'Local moon shading',motion:'Gentle push',audio:'English narration and quiet pad',transition:'Cut',sourceIds:['S1']}))};
    await post('/projects/'+p.id+'/creative/draft',{version:1,draft:plan});
    await post('/projects/'+p.id+'/creative/approve',{version:2,confirmSources:true});
    rows=(await state()).scenes.filter(s=>s.project_id===p.id);
  }
  for(const [i,shot] of shots.entries()){
    const s=rows[i]??await post('/projects/'+p.id+'/scenes',{title:shot.heading}),path='/scenes/'+s.id;
    if(kind==='Facts & discoveries')await post(path+'/import',await diagram(shot),'image/png','Sourced moon diagram.png');
    else if(!shared){
      const a=await post(path+'/import',await readFile(plate),'image/jpeg','Balete forest.jpg');
      shared=(await post('/assets/'+a.id+'/library',{title:'Coven forest',role:'Background',license:'Existing Wanderer benchmark artwork',tags:['forest']})).id;
      await post('/library/'+shared+'/approve',{});
    }else await wait((await post(path+'/artwork/attach',{id:shared})).id);
    await post(path+'/motion/approve',{version:0,spec:{seconds,camera:i%2?'Drift left':'Slow push',tracks:shot.tracks??[]}});
    await post(path+'/sound/save',{version:0,spec:{...defaultSound,effect:shot.fx??'None',color:shot.color??'#d3a4fa',duration:seconds,
      voiceOffset:.75,speaker:!!shot.speaker,strength:.62}});
    await wait((await post(path+'/sound/synthesize',{slot:'voice',text:shot.line})).id);
    if(!ambience){
      await wait((await post(path+'/sound/synthesize',{slot:'bed',seconds})).id);
      const t=(await state()).sound[s.id].tracks.find(t=>t.slot==='bed');
      ambience=Buffer.from(await (await fetch(root+'/assets/'+t.asset_id)).arrayBuffer());
    }else await post(path+'/sound/import/bed',ambience,'audio/wav','Local ambient bed.wav');
  }
  const opts={...defaultExport,resolution:'720p',fps:24,quality:'draft',transition:'Dip to black'};
  const j=await post('/projects/'+p.id+'/export',opts);
  const {result}=await wait(j.id,'export');
  assert.equal(result.seconds,seconds*shots.length);
  assert.equal(result.audio,true);
  await mkdir(out,{recursive:true});
  const bytes=await fetch(root+'/exports/'+j.id+'/mp4');
  await writeFile(join(out,filename+'.mp4'),Buffer.from(await bytes.arrayBuffer()));
  await writeFile(join(out,filename+'.json'),JSON.stringify({mode,filename,result,imagesGeneratedByProvider:0,textProviderRequests:0},null,2));
  console.log(JSON.stringify({mode,filename,result}));
  return p;
}
try{
  if(mode==='b05'){
    await project('The Guardians Confront', 'Original short story',[
      {heading:'The sentries rise',line:'Two guardians rose between Mara and the lantern.',fx:'Fog',speaker:true},
      {heading:'The river answers',line:'The river answered their challenge with a silver seal.',fx:'Runes',tracks:[
        {...defaultTrack,id:'north',x:.39,y:.71,intro:'From left',outro:'Fade',size:.32},
        {...defaultTrack,id:'south',x:.69,y:.80,intro:'From right',outro:'Fade',size:.25,action:'Awaken'}]},
      {heading:'A light in common',line:'She bowed. The two spirits let her pass.',fx:'Embers',speaker:true},
    ],5,'Wanderer-B05-The-Guardians-Confront');
  }else if(mode==='b07'){
    const show=await post('/series',{title:'The Seventh Coven'});
    await post('/series/'+show.id+'/save',{title:'The Seventh Coven',version:0,bible:{...blankBible,
      premise:'Three custodians trace one missing lantern through the Balete forest.',
      world:'The forest returns a gift only to the person who remembers its owner.',
      facts:[{key:'Lantern color',value:'Amber'}]}});
    const stories=[
      ['The borrowed flame','Mara found a lantern beneath the oldest tree. She called for its owner, and the only answer was her own name.','Find','Mara'],
      ['A name returned','At the river Mara spoke the name she had heard. A faint reflection rose and carried the lantern upstream.','River crossing','Mara carried the lantern'],
      ['The seventh light','The coven left six lights on the steps. The seventh was Mara’s to return, and the forest was waiting.','Lantern returned','At the coven'],
    ];
    for(const [i,[title,line,key,value]] of stories.entries()){
      const p=await project(title,'Original series',[{heading:title,line,fx:i===1?'Fog':'Embers',speaker:true}],15,'Wanderer-B07-Episode-'+(i+1));
      const e=await post('/series/'+show.id+'/episodes',{projectId:p.id,season:1,number:i+1});
      await post('/episodes/'+e.id+'/approve',{title,outline:line,version:0,proposed:[{key,value}],confirmCanon:true});
    }
  }else{
    await project('Why the Moon Changes Shape','Facts & discoveries',[
      {heading:'Reflected sunlight',note:'Full Moon',phase:0,explain:['Moonlight is sunlight','reflected from the lunar surface.'],line:'The moon makes no light of its own. Sunlight bounces off its surface and reaches our eyes.'},
      {heading:'A changing viewpoint',note:'First quarter',phase:Math.PI/2,explain:['The moon orbits Earth.','We see a different fraction of its lit half.'],line:'As the moon orbits Earth, we see different portions of the half lit by the sun.'},
      {heading:'New Moon',note:'New Moon',phase:Math.PI,explain:['The sunlit side faces away.','A new moon is generally not visible.'],line:'At new moon, the day side faces away from us. At full moon, almost all of it is visible.'},
      {heading:'Not Earth’s shadow',note:'Waxing crescent',phase:2.38,explain:['Ordinary phases are geometry.','An eclipse is a separate event.'],line:'Earth’s shadow does not cause the normal phases. The usual changes come from our viewing angle.'},
      {heading:'Earthshine',note:'Earthshine',phase:2.45,explain:['Some sunlight reflects from','Earth to the moon, then back.'],line:'A crescent sometimes shows a faint glow on the dark side. That light has bounced off Earth.'},
      {heading:'The phases repeat',note:'Waning gibbous',phase:-.74,explain:['New moon to new moon:','about 29.5 days.'],line:'From new moon to new moon takes about twenty nine and a half days. The light source stays the same.'},
    ],10,'Wanderer-B08-Why-the-Moon-Changes-Shape');
  }
}finally{await browser?.close();await app.close();await rm(dir,{recursive:true,force:true});}
