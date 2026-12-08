// Speech & Timing workspace: navigation, overview, scene status and the shot inspector, at desktop and phone widths.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'word'+i).join(' ');

test('the Speech & Timing workspace lists scene timing and inspects shots',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Timing',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const scene=(title,seconds,narration)=>({title,seconds,beat:'B',narration,dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]});
  const draft={title:'Timing',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[scene('Long',4,words(20)),scene('Quiet',6,'')]};
  assert.equal((await f.post(base+'/creative/draft',{version:1,draft})).status,200);
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  for(const [width,height] of [[1280,900],[390,844]]){
    const page=await chrome.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
    await page.getByRole('tab',{name:/Speech & Timing/}).click();
    const workspace=page.getByRole('region',{name:'Speech and timing'});
    await workspace.waitFor();
    assert.match(await workspace.innerText(),/estimated speech/);
    const row=workspace.getByRole('row').filter({hasText:'Long'});
    assert.match(await row.innerText(),/Rebalance available/);
    await workspace.getByRole('button',{name:'Long'}).click();
    assert.match(await workspace.innerText(),/Long: shots/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width,'no sideways scrolling');
    const cut=await workspace.evaluate(el=>[el,...el.querySelectorAll('*')].filter(x=>x.getBoundingClientRect().right>window.innerWidth+1).map(x=>x.tagName+'.'+x.className).slice(0,5));
    assert.deepEqual(cut,[],'nothing is cut off at the right edge');
    // Every action keeps a readable label, on phones too.
    for(const name of ['Preview manual scene lengths','Rebalance Scene Timing','Rebalance Shots in Scene','Rebalance All Timing','Preview manual shot lengths']){
      const size=await workspace.getByRole('button',{name}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
      assert.ok(size>=12,name+' has a visible label');
    }
    if(process.env.WANDERER_TIMING_SCREENSHOT)await workspace.screenshot({path:`${process.env.WANDERER_TIMING_SCREENSHOT}-${width}.png`});
    assert.deepEqual(errors,[]);
    await page.close();
  }
  // Nothing is changed by opening the workspace.
  assert.deepEqual((await f.state()).creative[id].draft.scenes.map(s=>s.seconds),[4,6]);
});
