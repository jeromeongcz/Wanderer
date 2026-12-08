// Placing exact text on complete shot artwork, in a real browser at desktop and phone widths.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {newSequence,staticVisualState} from '../app/shared/sequences.ts';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {decodePng} from '../app/server/imagegen/matte.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';

const wording="Don't get off at the ground floor. That's where they found your body.";
function plate(){
  const width=320,height=180,rgba=Buffer.alloc(width*height*4);
  for(let i=0;i<rgba.length;i+=4){rgba[i]=40;rgba[i+1]=60;rgba[i+2]=90;rgba[i+3]=255;}
  return encodePng({width,height,rgba});
}

test('exact wording is placed, saved as a new version and edited again',async t=>{
  const f=await app(t),draft=forestPlan(),scene=draft.scenes[0],shot=scene.production.shots[0];
  scene.seconds=3;scene.narration='';scene.production.shots=[shot];
  shot.seconds=3;shot.camera='Static';shot.motions=[];shot.dialogue=[];shot.motionIntents=[];
  shot.sequences=[{...newSequence(3),id:'phone-message',fullFrame:true,subjectId:'cedar-forest',name:'Phone message',description:'A message on a phone',method:'static',frameHint:1,
    stateDirections:[{state:staticVisualState,change:'subtle',preserve:'',visibleText:wording}]}];
  const {body:{id}}=await f.post('/projects',{title:'Lettering',kind:'Folklore',format:'16:9',premise:draft.logline}),base='/projects/'+id;
  const post=async(path,body)=>{const r=await f.post(base+path,body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
  const cfg=await post('/creative/config',{version:0,config:{...configDefault,duration:3,quality:'Draft',generation:{characterConsistency:false,environmentConsistency:false},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await post('/creative/draft',{version:cfg.version,draft});
  await post('/creative/approve',{version:saved.version,continue:true});
  const rows=async()=>(await f.get(base+'/sequences')).body.assets;
  const key=(await rows())[0].fingerprint;
  assert.equal((await fetch(f.url()+'/api'+base+'/sequences/import/'+key,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'plate.png'},body:plate()})).status,201);
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  for(const [width,height] of [[1280,900],[390,844]]){
    const page=await chrome.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.url()+'/#project='+id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.locator('nav[aria-label="Workspace sections"]').waitFor({state:'attached'});
    const tools=panel.locator('.sequence-more-tools');
    if(await tools.count()&&!(await tools.evaluate(el=>el.open)))await tools.locator('summary').click();
    await panel.getByRole('button',{name:'Asset Requirements',exact:true}).click();
    await panel.getByText('Frame details and versions',{exact:true}).click();
    const card=panel.locator('.frame-card').first();
    await card.getByText('Versions & tools',{exact:true}).click();
    const versions=card.getByRole('group',{name:'Saved frame versions'});
    const first=width===1280;
    if(first){await versions.getByText(/Check the lettering before approval/).waitFor();await versions.getByRole('button',{name:'Add text'}).click();}
    else await versions.getByRole('button',{name:'Edit text'}).click();
    const dialog=page.getByRole('dialog',{name:/Text on/});
    const box=dialog.getByRole('textbox',{name:/^Wording/});
    assert.equal(await box.inputValue(),wording,'the authored wording is filled in');
    const save=dialog.getByRole('button',{name:'Save as new version'});
    await until(()=>save.isEnabled(),'picture did not load',10000);
    // Drag the box: its position field follows.
    const canvas=dialog.locator('canvas'),bounds=await canvas.boundingBox(),top=dialog.getByRole('spinbutton',{name:/^From top/});
    const before=Number(await top.inputValue());
    const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height*(before/100+.04);
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+bounds.height*.2,{steps:5});await page.mouse.up();
    assert.ok(Number(await top.inputValue())>before+10,'dragging moves the text');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth)<=width);
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'the dialog does not scroll sideways');
    if(process.env.WANDERER_TEXT_SCREENSHOT)await page.screenshot({path:`${process.env.WANDERER_TEXT_SCREENSHOT}-${width}.png`});
    const count=(await rows())[0].candidates.length;
    await save.click();
    await dialog.waitFor({state:'detached'});
    await until(async()=>(await rows())[0].candidates.length===count+1,'new version was not saved',10000);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  const [row]=await rows(),[latest,,original]=row.candidates;
  assert.equal(latest.meta.textLayer.source,original.id,'editing starts from the picture without text');
  assert.equal(latest.meta.textLayer.boxes[0].text,wording);
  assert.equal(row.binding??null,null,'nothing is approved automatically');
  const pixels=async asset=>decodePng(Buffer.from(await(await fetch(f.url()+'/api/assets/'+asset)).arrayBuffer()));
  const drawn=await pixels(latest.id),plain=await pixels(original.id);
  assert.deepEqual([drawn.width,drawn.height],[plain.width,plain.height]);
  assert.notDeepEqual(drawn.rgba,plain.rgba,'the text is part of the picture');
});
