import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {start} from '../app/server/index.mjs';
import {synthAmbience} from '../app/server/audio/engine.mjs';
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
  await builder.getByRole('button',{name:'Duplicate layer'}).click();
  await builder.getByLabel('Layer name').fill('Foliage pose source');
  await builder.getByRole('checkbox',{name:'Visible',exact:true}).uncheck();
  for(const title of ['Guide mouth','Traveler mouth','Test open-mouth image','Walk body art','Walk left leg art','Walk right leg art','IK upper art','IK lower art','IK tip art']){
    await builder.getByLabel('Add approved asset').selectOption(entry.id);
    await builder.getByLabel('Layer name').fill(title);
    await builder.getByLabel('Layer category').selectOption('Character');
    await builder.getByLabel('Scale',{exact:true}).fill('.2');
    if(title.startsWith('IK ')){
      const x={'IK upper art':'.25','IK lower art':'.33','IK tip art':'.41'}[title];
      await builder.getByLabel('Position X',{exact:true}).fill(x);
    }
    if(title==='Test open-mouth image')await builder.getByRole('checkbox',{name:'Visible',exact:true}).uncheck();
  }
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
  const animations=page.getByRole('tablist',{name:'Animation tabs'});
  await animations.getByRole('tab',{name:'Character Animation'}).click();
  await motion.getByLabel('Set pose at frame').selectOption({label:'Foliage pose source'});
  await motion.getByRole('button',{name:/Remove pose change at/}).waitFor();
  await motion.getByText('Layered walk preset',{exact:true}).click();
  await motion.getByLabel('Walk body',{exact:true}).selectOption({label:'Walk body art'});
  await motion.getByLabel('Walk left leg',{exact:true}).selectOption({label:'Walk left leg art'});
  await motion.getByLabel('Walk right leg',{exact:true}).selectOption({label:'Walk right leg art'});
  await motion.getByRole('button',{name:'Add layered walk',exact:true}).click();
  await motion.getByText('Walk added.',{exact:false}).waitFor();
  assert.ok(await motion.getByRole('button',{name:'Add layered walk',exact:true}).isDisabled());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  const actorLayer=motion.getByLabel('Character or object layer',{exact:true});
  await actorLayer.selectOption({label:'IK lower art'});
  await motion.getByLabel('Attach to parent layer',{exact:true}).selectOption({label:'IK upper art'});
  await actorLayer.selectOption({label:'IK tip art'});
  await motion.getByLabel('Attach to parent layer',{exact:true}).selectOption({label:'IK lower art'});
  await motion.getByText('Two-joint rig',{exact:true}).click();
  await motion.getByLabel('Chain tip',{exact:true}).selectOption({label:'IK tip art'});
  await motion.getByRole('button',{name:'Add two-joint rig',exact:true}).click();
  await motion.getByLabel('IK target X',{exact:true}).fill('36');
  await motion.getByLabel('IK target Y',{exact:true}).fill('35');
  await motion.getByText('2 target keys',{exact:false}).waitFor();
  await animations.getByRole('tab',{name:'Camera & Effects'}).click();
  await motion.getByRole('button',{name:'Apply camera preset'}).click();
  await motion.getByRole('button',{name:'2D Camera',exact:true}).waitFor();
  await motion.getByLabel('Add effect track').selectOption('Fog');
  await motion.getByText('Fog · 0–30s',{exact:true}).click();
  await motion.getByRole('button',{name:'Add effect keyframe at playhead'}).click();
  await motion.getByLabel('Effect keyframe strength').fill('.70');
  await motion.getByRole('button',{name:'Save animation version'}).click();
  await motion.getByText('Animation saved.',{exact:true}).waitFor();
  await page.getByRole('tablist',{name:'Animation tabs'}).getByRole('tab',{name:'Review & Approval'}).click();
  await animations.getByRole('tab',{name:'Voice & Audio'}).click();
  const chooser=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'Import voice'}).click();
  await (await chooser).setFiles({name:'voice-fixture.wav',mimeType:'audio/wav',buffer:synthAmbience(2)});
  await page.getByText('Sound track imported.',{exact:true}).waitFor();
  await page.getByText('Trim and align audio tracks',{exact:true}).click();
  await page.getByRole('button',{name:'Show waveform'}).click();
  await page.getByRole('img',{name:/Audio waveform/}).waitFor();
  await page.getByLabel('Trim in (seconds)',{exact:true}).fill('.2');
  await page.getByLabel('Trim out (seconds)',{exact:true}).fill('1.5');
  await page.getByRole('button',{name:'Save effects and mix'}).click();
  await page.getByText('Effects and mix saved. Play motion to audition.',{exact:true}).waitFor();
  await page.getByText('Edit captions',{exact:true}).click();
  await page.getByRole('button',{name:'Add caption'}).click();
  await page.getByLabel('Caption 1',{exact:true}).fill('The night settles.');
  await page.getByRole('button',{name:'Save captions'}).click();
  await page.getByText('Captions saved. Check them in Scene Preview.',{exact:true}).waitFor();
  await page.getByText('Dialogue clips',{exact:true}).click();
  const dialoguePicker=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'Import dialogue recording'}).click();
  await (await dialoguePicker).setFiles({name:'guide.wav',mimeType:'audio/wav',buffer:synthAmbience(2)});
  await page.getByText('Dialogue recording imported.',{exact:true}).waitFor();
  await page.getByLabel('Dialogue recording',{exact:true}).selectOption({label:'guide.wav'});
  await page.getByRole('button',{name:'Add dialogue clip'}).click();
  await page.getByLabel('Speaker',{exact:true}).fill('Guide');
  await page.getByLabel('Caption (optional)',{exact:true}).fill('Look up.');
  await page.getByRole('button',{name:'Save dialogue clips'}).click();
  await page.getByText('Dialogue saved.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Analyze mouth movement',exact:true}).click();
  await page.getByText('Mouth timing ready. Assign this speaker in Character Animation.',{exact:true}).waitFor();
  if(process.env.WANDERER_RHUBARB_PATH){
    await page.getByRole('button',{name:'Analyze speech sounds',exact:true}).click();
    await page.getByText('Speech-sound timing ready.',{exact:false}).waitFor();
  }
  const installed=(await call('/sound/voices')).voices;
  await page.getByText('Generate a local dialogue recording',{exact:true}).click();
  if(installed.length){
    const selected=installed.at(-1);
    await page.getByLabel('Dialogue voice',{exact:true}).selectOption(selected.id);
    await page.getByLabel('Line to speak',{exact:true}).fill('I see it.');
    await page.getByRole('button',{name:'Generate dialogue recording',exact:true}).click();
    await page.getByText('Synthesis started.',{exact:false}).waitFor();
    await page.getByLabel('Dialogue recording',{exact:true}).selectOption({label:selected.label+' dialogue.wav · I see it.'});
    await page.getByRole('button',{name:'Add dialogue clip'}).click();
    await page.getByRole('button',{name:'Save dialogue clips'}).click();
    await page.getByText('Dialogue saved.',{exact:true}).waitFor();
    const audio=page.getByLabel('Audition selected dialogue recording',{exact:true});
    await audio.evaluate(el=>{el.muted=true;return el.play();});
    await audio.evaluate(el=>el.pause());
    await animations.getByRole('tab',{name:'Character Animation'}).click();
    const actor=motion.getByLabel('Character or object layer',{exact:true});
    await actor.selectOption({label:'Guide mouth'});
    await motion.getByText('Prepared mouth lip sync',{exact:true}).click();
    await motion.getByLabel('Open-mouth image',{exact:true}).selectOption({label:'Test open-mouth image'});
    await motion.getByLabel('Lip-sync source',{exact:true}).selectOption('Guide');
    await actor.selectOption({label:'Traveler mouth'});
    await motion.getByLabel('Open-mouth image',{exact:true}).selectOption({label:'Test open-mouth image'});
    await motion.getByLabel('Lip-sync source',{exact:true}).selectOption('Speaker 2');
    await motion.getByText(/2 of 16 mouths linked/).waitFor();
    await motion.getByRole('button',{name:'Save animation version'}).click();
    await motion.getByText('Animation saved.',{exact:true}).waitFor();
    const stored=await call('/scenes/'+scene.id+'/animation-v2?shot='+p.shots[0].id);
    assert.deepEqual(stored.doc.character.mouths.map(m=>m.speaker),['Guide','Speaker 2']);
    assert.equal(stored.doc.tracks.filter(t=>t.name.startsWith('Walk')).length,3);
    assert.equal(stored.doc.character.limbs[0].keys.length,2);

  }else{
    await page.getByText('No supported local English voices were found.',{exact:false}).waitFor();
  }
  await animations.getByRole('tab',{name:'Review & Approval'}).click();
  const motionReview=page.getByRole('region',{name:'Animation review'});
  await motionReview.getByRole('checkbox',{name:'I reviewed the current animation and timing'}).check();
  await motionReview.getByRole('button',{name:'Approve shot animation'}).click();
  await motionReview.getByText('Animation approved.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log('Real local visual: procedural ridge + alpha foliage, shot selection, persisted transforms and artwork approval, desktop/390px, same visual canvas pixels, keyframed motion changes pixels, character pose and caption controls persist, and shot approval passes.');
}finally{await browser?.close();await server.close();await rm(dir,{recursive:true,force:true});}
