import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app,mockComfy,until,job} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  test('sequence review rejects stale artwork and accepts a fresh preview at '+viewport.width+'px',async t=>{
    const f=await app(t),setup=await sequenceControlFixture(f);
    const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
    try{
      const page=await browser.newPage({viewport});
      await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
      const panel=page.getByRole('region',{name:'Automatic sequence production'});
      await panel.getByRole('button',{name:'Animation',exact:true}).click();
      await panel.getByRole('button',{name:'Review & Approval',exact:true}).click();
      await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
      const preview=panel.getByRole('button',{name:'Preview selected shot',exact:true});
      const approve=panel.getByRole('button',{name:'Approve selected shot',exact:true});
      await preview.click();await panel.getByRole('region',{name:'Sequence preview'}).waitFor();
      const edit=await f.post(setup.scope+'/adjust-motion',{sequenceId:setup.camera,speed:1,intensity:1.5});
      assert.equal(edit.status,200,JSON.stringify(edit.body));
      await approve.click();
      await panel.getByRole('alert').filter({hasText:/Shot versions changed/}).waitFor();
      await preview.click();await panel.getByRole('region',{name:'Sequence preview'}).waitFor();
      await approve.click();
      await panel.locator('li').filter({hasText:setup.shot.title+' · Approved'}).waitFor();
      const state=(await f.get(setup.scope)).body.approvals;
      assert.equal(state.shots.find(s=>s.id===setup.shot.id).approved,true);
      assert.equal(state.shots.find(s=>s.id===setup.other.id).approved,false);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
    }finally{await browser.close();}
  });
}

test('prompt inspector requires fresh successful inspection after a targeted correction',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f);
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.getByRole('button',{name:'Generate Artwork',exact:true}).click();
    await panel.getByText('Frame details and versions',{exact:true}).click();
    const summary=panel.getByText('Prompt inspector and targeted correction',{exact:true}).first();
    await summary.locator('../..').locator(':scope > summary').click();
    await summary.click();
    const body=summary.locator('..');
    const inspect=body.getByRole('button',{name:'Inspect final generation request'});
    const generate=body.getByRole('button',{name:'Generate corrected candidate'});
    await inspect.click();await generate.waitFor();
    assert.equal(await generate.isEnabled(),true);
    await body.getByLabel('Checkpoint override').fill('missing-checkpoint');
    assert.equal(await generate.isEnabled(),false);
    await inspect.click();await body.getByRole('alert').filter({hasText:/not installed/}).waitFor();
    assert.equal(await generate.isEnabled(),false);
    await body.getByLabel('Checkpoint override').fill('');
    await inspect.click();await body.getByRole('alert').waitFor({state:'hidden'});
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Generate corrected candidate'&&!b.disabled&&!b.closest('fieldset')?.disabled));
    assert.equal(await generate.isEnabled(),true);
    assert.equal(mock.state.submissions,0);
  }finally{await browser.close();}
});

for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  test('scene and shot generation show the selected scope at '+viewport.width+'px',async t=>{
    const mock=await mockComfy();t.after(()=>mock.close());
    mock.hold();
    const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:false});
    const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
    try{
      const page=await browser.newPage({viewport});
      await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
      const panel=page.getByRole('region',{name:'Automatic sequence production'});
      const card=panel.getByRole('region',{name:'Generate artwork for selection'});
      await card.getByRole('button',{name:'Generate all scenes',exact:true}).waitFor();
      assert.equal(await page.getByLabel('Scene strip').count(),0);
      await panel.getByLabel('Scene',{exact:true}).selectOption(setup.sceneId);
      await card.getByRole('button',{name:'Generate scene artwork',exact:true}).waitFor();
      await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
      await card.getByRole('heading',{name:setup.shot.title,exact:true}).waitFor();
      await panel.getByLabel('Sequence',{exact:true}).selectOption(setup.camera);
      assert.equal(await card.getByRole('button',{name:'Generate sequence artwork',exact:true}).isEnabled(),false);
      await card.getByText(/No images are required/).waitFor();
      await panel.getByLabel('Sequence',{exact:true}).selectOption('');
      const endpoint='/api'+setup.scope+'/production-assets';
      const shotResponse=page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='POST');
      await card.getByRole('button',{name:'Generate shot artwork',exact:true}).click();
      const shotRun=await shotResponse;
      assert.equal(shotRun.status(),202,await shotRun.text());
      assert.deepEqual(shotRun.request().postDataJSON(),{sceneId:setup.sceneId,shotId:setup.shot.id,confirm:true});
      const {id}=await shotRun.json();
      await panel.getByText(/Artwork generation queued for this selection/).waitFor();
      await panel.getByRole('button',{name:'Cancel job',exact:true}).waitFor();
      const size=await page.evaluate(()=>({
        width:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
          .slice(0,12).map(el=>[el.tagName,el.className,Math.round(el.getBoundingClientRect().right)]),
      }));
      assert.equal(size.width,viewport.width,JSON.stringify(size));
      mock.release();
      await until(async()=>(await job(f,id))?.state==='completed');
      const sheet=(await f.get(setup.scope)).body;
      assert.ok(sheet.assets.some(a=>a.uses.some(u=>u.shotId===setup.shot.id)&&a.candidates.length));
      const other=sheet.assets.filter(a=>a.uses.every(u=>u.shotId!==setup.shot.id));
      assert.ok(other.length>0&&other.every(a=>!a.candidates.length));
      await panel.getByLabel('Shot',{exact:true}).selectOption('');
      const sceneResponse=page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='POST');
      await card.getByRole('button',{name:'Generate scene artwork',exact:true}).click();
      const sceneRun=await sceneResponse;
      assert.equal(sceneRun.status(),202,await sceneRun.text());
      assert.deepEqual(sceneRun.request().postDataJSON(),{sceneId:setup.sceneId,confirm:true});
      const {id:sceneJob}=await sceneRun.json();
      await until(async()=>(await job(f,sceneJob))?.state==='completed');
      assert.equal(mock.state.submissions,2,'scene generation skips the shot image already produced');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
    }finally{await browser.close();}
  });
}

test('required references send the user directly to review without losing shot selection',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:false,reference:true});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
    await panel.getByRole('button',{name:'Generate shot artwork',exact:true}).click();
    await panel.getByText('References needed for '+setup.shot.title,{exact:true}).waitFor();
    await panel.getByText(/Generate or choose the required references/).waitFor();
    assert.equal(await panel.getByLabel('Shot',{exact:true}).inputValue(),setup.shot.id);
    assert.equal(await panel.getByRole('button',{name:'References',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(mock.state.submissions,0);
  }finally{await browser.close();}
});

test('budget blocker is visible before generation or reference preparation',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:false,reference:true,budget:0});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.getByText(/selection exceeds the saved image budget/).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Generate all scenes',exact:true}).isEnabled(),false);
    const result=await f.post(setup.scope+'/production-assets',{shotId:setup.shot.id,confirm:true});
    assert.equal(result.status,409,JSON.stringify(result.body));
    assert.equal(mock.state.submissions,0);
  }finally{await browser.close();}
});
