import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { start } from '../app/server/index.mjs';
import { emptyVisual,newIdentity,newScene,newShot } from '../app/shared/creative-v2.ts';
import { newSequence } from '../app/shared/sequences.ts';

const dir=await mkdtemp(join(tmpdir(),'wanderer-browser-'));
let providerRequests=0;
const fullFrame=(seconds,title)=>({...newSequence(seconds),name:title,fullFrame:true,description:`Complete full-frame illustration for ${title}.`});
const shot=(seconds,title)=>({...newShot(seconds,title),sequences:[fullFrame(seconds,title)],motionIntents:[]});
const scene=(title,seconds)=>{
  const production=newScene(seconds);
  production.objective=`Show ${title.toLowerCase()}.`;
  production.shots=[shot(seconds,title+' wide')];
  return {title,seconds,beat:`${title} begins.`,narration:'A traveler listens to the forest.',dialogue:[],characters:[],environment:'Forest',shot:'A wide cinematic view',art:'Dark illustrated forest at dusk',motion:'Leaves move in the wind',transition:'Cut',audio:'Soft wind',sourceIds:[],production};
};
const draft={schemaVersion:2,title:'Forest at Dusk',logline:'A traveler hears the forest.',storyArc:'She pauses and listens.',script:{Setup:'A traveler enters the forest.'},characters:[],
  environments:[{name:'Forest',description:'A cedar forest at dusk.',identity:newIdentity()}],props:[],artDirection:{fields:{'Art style':'Dark comic illustration'}},continuity:'Keep the cedar forest and dusk palette consistent.',scenes:[scene('The Entrance',15),scene('The Whisper',15)]};
const creativeAdapters={Codex:{catalog:async()=>[{id:'fixture-model',label:'Fixture model',reasoning:['default','low']}],
  generate:async()=>{providerRequests++;return {result:structuredClone(draft),actualModel:'fixture-model',usage:{input:210,output:300,reasoning:null}};}}};
const server=await start({port:0,dir,creativeAdapters});
const url=`http://127.0.0.1:${server.port}`;
const chrome=process.env.WANDERER_BROWSER;
let browser;
try {
  browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(()=>localStorage.setItem('wanderer.newVideo.config',JSON.stringify({details:{research:'disabled',fields:{'Production plan format':''}}})));
  const crashes=[];page.on('pageerror',err=>crashes.push(err.message));
  await page.goto(url);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).click();
  await page.getByRole('heading',{name:'New video',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Content type').inputValue(),'Original short story');
  assert.equal(await page.getByLabel('Aspect ratio').inputValue(),'16:9');
  await page.getByText('Full-frame shots',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Production plan format').count(),0,'new projects cannot select the retired production mode');
  await page.getByLabel('Project title').fill('Forest at Dusk');
  await page.getByLabel('Content type').selectOption('Folklore');
  await page.getByLabel('Story idea').fill('A traveler pauses when the forest whispers.');
  await page.evaluate(async()=>{
    const response=await fetch('/api/ai/routes',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},
      body:JSON.stringify({default:{provider:'Codex',model:'fixture-model',reasoning:'low'},overrides:{}})});
    if(!response.ok)throw new Error(await response.text());
  });
  const generate=page.getByRole('button',{name:'Generate Creative Plan'});
  await generate.click();
  await page.getByRole('dialog',{name:/with AI/}).getByRole('button',{name:'Yes, use AI'}).click();
  await page.getByRole('heading',{name:'Forest at Dusk'}).waitFor();
  await page.getByRole('tab',{name:/Scene & Shot Planning/}).click();
  await page.getByRole('tab',{name:/Shot/}).first().waitFor();
  const review=page.getByRole('tab',{name:/Review & Approval/});
  await review.click();
  await page.getByRole('region',{name:'Production readiness'}).getByText('30s · 2 scenes · 2 shots',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Approve plan',exact:true}).click();
  await page.getByText('Plan approved. Scenes are available in Visuals & Animation.').waitFor();
  assert.equal(providerRequests,1);
  await page.getByRole('button',{name:'Continue to Visuals'}).click();
  await page.getByText('Sequence artwork',{exact:false}).first().waitFor().catch(()=>{});
  await page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Visuals & Animation/}).waitFor();
  const legacyId=await page.evaluate(async()=>{
    const state=await (await fetch('/api/state')).json();
    const config=structuredClone(Object.values(state.creative)[0].config);
    delete config.details.fields['Production plan format'];
    const response=await fetch('/api/projects',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},
      body:JSON.stringify({title:'Archived legacy fixture',kind:'Folklore',format:'16:9',config})});
    if(!response.ok)throw new Error(await response.text());return (await response.json()).id;
  });
  // Simulate a project created by the archived application; public creation no
  // longer permits selecting its production format.
  const legacyDb=new DatabaseSync(join(dir,'wanderer.sqlite'));
  try{
    const row=legacyDb.prepare('SELECT config FROM creative_plans WHERE project_id=?').get(legacyId);
    const config=JSON.parse(row.config);delete config.details.fields['Production plan format'];
    legacyDb.prepare('UPDATE creative_plans SET config=? WHERE project_id=?').run(JSON.stringify(config),legacyId);
  }finally{legacyDb.close();}
  const archivedState=await fetch(url+'/api/state').then(r=>r.json());
  assert.equal(archivedState.creative[legacyId].config.details.fields['Production plan format'],undefined,
    'fixture should represent an old project without the sequence format marker');
  await page.goto(url+'#project='+legacyId);
  await page.reload(); // Hash-only navigation would keep React's pre-migration state in memory.
  await page.getByRole('status',{name:'Archived legacy project'}).getByRole('heading',{name:'Archived production format'}).waitFor();
  assert.deepEqual(crashes,[]);
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mobile.goto(url+'#create-video');
  await mobile.getByRole('heading',{name:'New video',exact:true}).waitFor();
  await mobile.getByText('Full-frame shots',{exact:true}).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
  console.log('Browser checks passed: stale local settings cannot select a legacy mode, V2 full-frame plan and approval, Visuals & Animation entry, legacy archive notice, mobile layout.');
}finally{
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
