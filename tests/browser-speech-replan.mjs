// Phase 5 panel: the preview is described and nothing is sent without a route and an explicit confirmation.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'word'+i).join(' ');

test('the replanning panel describes the request and sends nothing without a provider route',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Replan',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const scene=(title,seconds,narration)=>({title,seconds,beat:'B',narration,dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]});
  assert.equal((await f.post(base+'/creative/draft',{version:1,draft:{title:'Replan',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],scenes:[scene('Long',4,words(20)),scene('Quiet',6,'')]}})).status,200);
  const before=(await f.state()).creative[id].version;
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  const page=await chrome.newPage({viewport:{width:390,height:844}});
  await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Speech & Timing/}).click();
  await page.getByRole('button',{name:'Replan Speech & Timing (AI)'}).click();
  const dialog=page.getByRole('dialog',{name:'Replan speech and timing'});
  await dialog.waitFor();
  // Without a provider route the panel says so and offers no way to send.
  await dialog.getByRole('alert').getByText(/provider route/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Send one request'}).count(),0,'no request without a route');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=390);
  await dialog.getByRole('button',{name:'Cancel'}).click();
  assert.equal((await f.state()).creative[id].version,before,'nothing is saved');
});
