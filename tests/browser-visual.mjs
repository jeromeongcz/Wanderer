import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {start} from '../app/server/index.mjs';
import {newIdentity,newScene} from '../app/shared/creative-v2.ts';

const dir=await mkdtemp(join(tmpdir(),'wanderer-visual-browser-'));
const server=await start({port:0,dir});
const root=`http://127.0.0.1:${server.port}`;
let browser;
async function call(path,body){
  const response=await fetch(root+'/api'+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)});
  const data=await response.json();
  assert.ok(response.ok,`${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}
async function generate(scene,preset,seed){
  const j=await call('/scenes/'+scene.id+'/artwork/generate',{preset,seed});
  for(let i=0;i<100;i++){
    const state=await call('/state'),job=state.jobs.find(x=>x.id===j.id);
    if(j.reused||job?.state==='completed')return state.scenes.find(s=>s.id===scene.id).asset_id;
    assert.notEqual(job?.state,'failed',job?.detail);
    await new Promise(ok=>setTimeout(ok,30));
  }
  assert.fail('Local raster was not saved');
}
try{
  const {id}=await call('/projects',{title:'Moonlit forest visual test',kind:'Folklore',format:'16:9'});
  const p=newScene(30);
  const env={name:'Ridge',description:'Moonlit mountains and pine',identity:newIdentity()};
  const d={schemaVersion:2,title:'Moonlit forest visual test',logline:'A moonlit establishing shot.',storyArc:'The night settles.',characters:[],environments:[env],
    scenes:[{title:'Moonlit ridge',seconds:30,beat:'The moon rises.',narration:'The night settles.',dialogue:[],characters:[],environment:env.name,
      shot:'Wide',art:'Blue moonlight',motion:'Static',transition:'Cut',audio:'Wind',sourceIds:[],production:p}]};
  const draft=await call('/projects/'+id+'/creative/draft',{version:0,draft:d});
  await call('/projects/'+id+'/creative/approve',{version:draft.version,continue:true});
  const scene=(await call('/state')).scenes.find(s=>s.project_id===id);
  const foreground=await generate(scene,'Foreground Foliage',671);
  const entry=await call('/assets/'+foreground+'/library',{title:'Foliage silhouette',role:'Foreground layer',license:'Original procedural fixture',tags:['fixture']});
  await call('/library/'+entry.id+'/approve',{});
  await generate(scene,'Moonlit Ridge',158);
  browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',ex=>errors.push(ex.message));
  await page.goto(root+'/#project='+id);
  const visuals=page.getByRole('tablist',{name:'Visuals tabs'});
  await visuals.waitFor();
  assert.equal(await visuals.getByRole('tab').count(),6);
  await page.getByLabel('Production shot').selectOption({label:'1. Establishing shot · 30s'});
  await visuals.getByRole('tab',{name:'Scene Builder'}).click();
  const builder=page.getByRole('region',{name:'Layered Scene Builder'});
  await builder.getByRole('button',{name:'Start from current scene'}).click();
  await builder.getByRole('button',{name:'Scene picture',exact:true}).waitFor();
  const canvas=builder.getByLabel('Layered composition preview');
  await page.waitForFunction(()=>{const c=document.querySelector('canvas[aria-label="Layered composition preview"]');if(!c)return false;const ctx=c.getContext('2d');return [30,120,270,430].some(y=>{const p=ctx.getImageData(480,y,1,1).data;return p[0]!==21||p[1]!==19||p[2]!==29;});});
  const original=await canvas.evaluate(c=>c.toDataURL());
  await builder.getByLabel('Add approved asset').selectOption(entry.id);
  await builder.getByLabel('Position Y').fill('.56');
  await builder.getByLabel('Position X').fill('.49');
  await builder.getByLabel('Scale',{exact:true}).fill('2.25');
  await page.waitForFunction(before=>{const c=document.querySelector('canvas[aria-label="Layered composition preview"]');return c&&c.toDataURL()!==before;},original);
  const switcher=page.getByRole('group',{name:'Production workspace'});
  await switcher.getByRole('button',{name:/^Animation/}).click();
  assert.equal(await page.getByRole('tablist',{name:'Animation tabs'}).getByRole('tab').count(),6);
  await switcher.getByRole('button',{name:/^Visuals/}).click();
  assert.equal(await page.getByLabel('Production shot').inputValue(),p.shots[0].id);
  assert.equal(await builder.getByLabel('Scale',{exact:true}).inputValue(),'2.25');
  await builder.getByRole('button',{name:'Save composition'}).click();
  await builder.getByText('Composition saved.',{exact:true}).waitFor();
  const edited=await canvas.evaluate(c=>c.toDataURL());
  assert.notEqual(edited,original);
  await visuals.getByRole('tab',{name:'Review & Approval'}).click();
  const review=page.getByRole('region',{name:'Visual review'});
  await review.getByRole('checkbox',{name:'I reviewed the artwork and its visual consistency'}).check();
  await review.getByRole('button',{name:'Approve shot artwork'}).click();
  await review.getByText('Artwork approved for this version.',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  const finished=await review.getByLabel('Layered composition preview').evaluate(c=>c.toDataURL());
  assert.equal(edited,finished,'the saved preview is pixel identical across viewports');
  if(process.env.WANDERER_VISUAL_PNG)await writeFile(process.env.WANDERER_VISUAL_PNG,Buffer.from(finished.split(',')[1],'base64'));
  await switcher.getByRole('button',{name:/^Animation/}).click();
  const motion=page.getByRole('region',{name:'Layered motion editor'});
  const motionCanvas=motion.getByLabel('Animation V2 canvas');
  await motionCanvas.waitFor();
  await motion.getByLabel('Add track').selectOption({label:'Foliage silhouette'});
  await motion.getByLabel('Motion preset').selectOption('Slide');
  await motion.getByRole('button',{name:'Apply preset'}).click();
  await motion.getByRole('button',{name:'Jump to start'}).click();
  const motionStart=await motionCanvas.evaluate(c=>c.toDataURL());
  await motion.getByRole('button',{name:'Jump to end'}).click();
  await page.waitForFunction(from=>document.querySelector('canvas[aria-label="Animation V2 canvas"]')?.toDataURL()!==from,motionStart);
  await motion.getByRole('button',{name:'Save animation version'}).click();
  await motion.getByText('Animation saved.',{exact:true}).waitFor();
  await page.getByRole('tablist',{name:'Animation tabs'}).getByRole('tab',{name:'Review & Approval'}).click();
  const motionReview=page.getByRole('region',{name:'Animation review'});
  await motionReview.getByRole('checkbox',{name:'I reviewed the current animation and timing'}).check();
  await motionReview.getByRole('button',{name:'Approve shot animation'}).click();
  await motionReview.getByText('Animation approved.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log('Real local visual: procedural ridge + alpha foliage, shot selection, persisted transforms and artwork approval, desktop/390px, same visual canvas pixels, keyframed motion changes pixels and passes shot approval.');
}finally{await browser?.close();await server.close();await rm(dir,{recursive:true,force:true});}
