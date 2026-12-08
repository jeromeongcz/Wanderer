// A shot-only timing change must leave an approved script approved, from the screen as well as the server.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'word'+i).join(' ');

test('rebalancing the shots of a scene does not unlock the approved script',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Approved',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:8,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const shot=(sid,seconds,narration='')=>({id:sid,title:'Shot '+sid,seconds,characterIds:['char_mara'],objectIds:[],fields:{Narration:narration},dialogue:[],sequences:[],motions:[],motionIntents:[]});
  const draft={title:'Approved',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Scene',seconds:8,beat:'B',narration:words(8),dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[],
      production:{id:'s1',shots:[shot('a',2,words(8)),shot('b',6)]}}]};
  assert.equal((await f.post(base+'/creative/draft',{version:1,draft})).status,200);
  // Mark the saved plan as a staged script, then approve it through the app.
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));
  const saved=JSON.parse(db.prepare('SELECT draft FROM creative_plans WHERE project_id=?').get(id).draft);
  db.prepare('UPDATE creative_plans SET draft=? WHERE project_id=?').run(JSON.stringify({...saved,stagedPlanning:{approvedScript:null,planned:{}}}),id);db.close();
  const approved=await f.post(base+'/creative/approve-script',{version:(await f.state()).creative[id].version});
  assert.equal(approved.status,200,JSON.stringify(approved.body));
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  const page=await chrome.newPage({viewport:{width:390,height:844}}),posted=[];
  page.on('request',r=>{if(r.method()==='POST')posted.push(r.url());});
  await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Speech & Timing/}).click();
  await page.getByRole('button',{name:'Rebalance Shots in Scene'}).click();
  const dialog=page.getByRole('dialog',{name:'Rebalance timing'});
  await dialog.getByRole('button',{name:'Apply changes'}).click();
  await dialog.waitFor({state:'detached'});
  await page.getByText('Timing updated. The script approval is unchanged.').waitFor();
  const after=(await f.state()).creative[id];
  assert.equal(after.staging.scriptApproved,true);
  assert.ok(after.draft.scenes[0].production.shots[0].seconds>2);
  assert.equal(posted.some(url=>url.endsWith('/unlock-script')),false);
});

test('keeping or lengthening is offered, and lengthening asks for the script again',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Longer',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const scene=(title,seconds,narration)=>({title,seconds,beat:'B',narration,dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]});
  await f.post(base+'/creative/draft',{version:1,draft:{title:'Longer',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],scenes:[scene('Long',4,words(20)),scene('Quiet',6,'')]}});
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));
  const saved=JSON.parse(db.prepare('SELECT draft FROM creative_plans WHERE project_id=?').get(id).draft);
  db.prepare('UPDATE creative_plans SET draft=? WHERE project_id=?').run(JSON.stringify({...saved,stagedPlanning:{approvedScript:null,planned:{}}}),id);db.close();
  assert.equal((await f.post(base+'/creative/approve-script',{version:(await f.state()).creative[id].version})).status,200);
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  const page=await chrome.newPage({viewport:{width:390,height:844}});
  await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Speech & Timing/}).click();
  const choice=page.getByRole('group',{name:'Keep or lengthen'});
  await choice.getByRole('button',{name:'Keep 10s'}).waitFor();
  if(process.env.WANDERER_CHOICE_SCREENSHOT)await choice.screenshot({path:process.env.WANDERER_CHOICE_SCREENSHOT+'-choice.png'});
  await choice.getByRole('button',{name:'Lengthen to 15s'}).click();
  const dialog=page.getByRole('dialog',{name:'Lengthen the video'});
  await dialog.getByRole('button',{name:'Keep 10s'}).waitFor();
  if(process.env.WANDERER_CHOICE_SCREENSHOT)await page.screenshot({path:process.env.WANDERER_CHOICE_SCREENSHOT+'-dialog.png'});
  await dialog.getByRole('button',{name:'Unlock script and apply'}).click();
  await dialog.waitFor({state:'detached'});
  await page.getByText('The video is now 15s. Check the script, then approve it again.').waitFor();
  const after=(await f.state()).creative[id];
  assert.equal(after.config.duration,15);
  assert.equal(after.staging.scriptApproved,false);
  assert.equal(await choice.count(),0,'nothing is left over its time');
  const note=page.getByRole('region',{name:'Speech and timing'}).getByRole('note',{name:'Latest timing change'});
  await note.getByText(/the video is now 15s \(was 10s\)/).waitFor();
  assert.match(await note.innerText(),/Video lengthened[\s\S]*no AI was used/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=390);
  if(process.env.WANDERER_CHOICE_SCREENSHOT)await page.getByRole('region',{name:'Speech and timing'}).screenshot({path:process.env.WANDERER_CHOICE_SCREENSHOT+'-notice.png'});
});
