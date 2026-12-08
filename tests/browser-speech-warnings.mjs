// Script Writing shows speech duration warnings, in a real browser, at desktop and phone widths.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const words=n=>Array.from({length:n},(_,i)=>'word'+i).join(' ');

test('over-length speech is flagged in Script Writing without blocking the script',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Speech',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const draft={title:'Speech',logline:'L',storyArc:'A',
    characters:[{name:'Mara',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Long',seconds:4,beat:'B',narration:words(20),dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]},
      {title:'Quiet',seconds:6,beat:'B',narration:'',dialogue:[],characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]}]};
  const saved=await f.post(base+'/creative/draft',{version:1,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  for(const [width,height] of [[1280,900],[390,844]]){
    const page=await chrome.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
    await page.getByRole('tab',{name:/Script Writing/}).click();
    const warnings=page.locator('.speech-warnings');
    await warnings.waitFor();
    assert.match(await warnings.innerText(),/Long — 9s estimated speech \/ 4s scene — exceeds by 5s\./);
    assert.doesNotMatch(await warnings.innerText(),/Quiet/,'a silent scene is not flagged');
    assert.equal(await page.getByRole('note').filter({hasText:'About 9s of speech in 4s'}).count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width,'no sideways scrolling');
    if(process.env.WANDERER_SPEECH_SCREENSHOT)await warnings.screenshot({path:`${process.env.WANDERER_SPEECH_SCREENSHOT}-${width}.png`});
    assert.deepEqual(errors,[]);
    await page.close();
  }
  const saved2=(await f.state()).creative[id].draft;
  assert.equal(saved2.scenes[0].narration,words(20),'the script text is unchanged');
});
