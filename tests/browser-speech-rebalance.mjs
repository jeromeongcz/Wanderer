// Rebalancing scene lengths for speech, from Script Writing, in a real browser at desktop and phone widths.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'word'+i).join(' ');

test('a rebalance is previewed, confirmed and saved from Script Writing',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Rebalance',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const scene=(title,seconds,narration)=>({title,seconds,beat:'B',narration,dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]});
  const draft={title:'Rebalance',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[scene('Long',4,words(20)),scene('Quiet',6,'')]};
  assert.equal((await f.post(base+'/creative/draft',{version:1,draft})).status,200);
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  for(const [width,height] of [[1280,900],[390,844]]){
    const page=await chrome.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
    await page.getByRole('tab',{name:/Script Writing/}).click();
    const control=page.getByRole('button',{name:'Rebalance scene lengths for speech'});
    await control.waitFor({timeout:20000});
    await control.click();
    const panel=page.getByRole('dialog',{name:'Rebalance scene lengths'});
    await panel.waitFor();
    assert.match(await panel.innerText(),/Long: 4s → 9s/);
    assert.match(await panel.innerText(),/Quiet: 6s → 1s/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width,'no sideways scrolling');
    if(process.env.WANDERER_REBALANCE_SCREENSHOT)await panel.screenshot({path:`${process.env.WANDERER_REBALANCE_SCREENSHOT}-${width}.png`});
    // Cancelling changes nothing; the phone pass is only a preview.
    await panel.getByRole('button',{name:'Cancel'}).click();
    await panel.waitFor({state:'detached'});
    assert.deepEqual((await f.state()).creative[id].draft.scenes.map(s=>s.seconds),[4,6],'cancelling saves nothing');
    assert.deepEqual(errors,[]);
    await page.close();
  }
  // Applying happens once, after both previews, so the phone pass still sees the original lengths.
  const page=await chrome.newPage({viewport:{width:1280,height:900}});
  await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:/Script Writing/}).click();
  await page.getByRole('button',{name:'Rebalance scene lengths for speech'}).click();
  const panel=page.getByRole('dialog',{name:'Rebalance scene lengths'});
  await panel.waitFor();
  await panel.getByRole('button',{name:'Apply changes'}).click();
  await panel.waitFor({state:'detached'});
  const saved=(await f.state()).creative[id].draft;
  assert.deepEqual(saved.scenes.map(s=>s.seconds),[9,1]);
  assert.equal(saved.scenes[0].narration,words(20),'the wording is unchanged');
  await page.close();
});
