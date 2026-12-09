import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {app,mockComfy,until,job,productionAssets} from './helpers/imagegen-fixtures.mjs';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

// Artwork has no sub-tabs now: Scene Assets is always on the page. Animation keeps its tabs in a disclosure.
async function openScene(panel){
  const scene=panel.getByRole('button',{name:'Scene Assets',exact:true});
  if(await scene.count())await scene.click();
}

async function openMoreTools(panel){
  // By attribute: role queries skip content inside a closed disclosure, which is where Animation keeps these tabs.
  await panel.locator('.seq-views').waitFor({state:'attached'});
  const tools=panel.locator('.sequence-more-tools');
  if(await tools.count()&&!(await tools.evaluate(el=>el.open)))await tools.locator('summary').click();
}

async function generationDialog(page){
  const dialog=page.getByRole('dialog');
  await dialog.getByText(/Estimated time:/).waitFor();
  await dialog.getByText(/Uses 0 LLM tokens and no paid API./).waitFor();
  return dialog;
}

for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  test('sequence review rejects stale artwork and accepts a fresh preview at '+viewport.width+'px',async t=>{
    const f=await app(t),setup=await sequenceControlFixture(f);
    const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
    try{
      const page=await browser.newPage({viewport});
      await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
      const panel=page.getByRole('region',{name:'Automatic sequence production'});
      await panel.getByRole('button',{name:'Animation',exact:true}).click();
      await openMoreTools(panel);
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
    await openMoreTools(panel);
    await panel.getByText(/Advanced frame tools|Frame details and versions/).first().click();
    const gallery=panel.getByRole('group',{name:'Frame gallery status'});
    await gallery.getByText('1 approved',{exact:true}).waitFor();
    const card=panel.locator('.seq-frames .frame-card').first();
    await card.getByRole('button',{name:/View .* full size/}).click();
    const viewer=page.getByRole('dialog',{name:'Full size frame'});
    await viewer.getByRole('img',{name:/frame 1/}).waitFor();
    await viewer.getByRole('button',{name:'Close'}).click();
    await card.getByText('Versions & tools',{exact:true}).click();
    await card.getByRole('group',{name:'Saved frame versions'}).getByText('Currently used in the shot.').waitFor();
    await card.getByRole('button',{name:/View saved image 1/}).click();
    await viewer.getByRole('img',{name:/saved image 1/}).waitFor();
    await viewer.getByRole('button',{name:'Close'}).click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    if(process.env.WANDERER_FRAME_SCREENSHOT)await card.screenshot({path:process.env.WANDERER_FRAME_SCREENSHOT});
    await card.getByText('Prompt, import & model',{exact:true}).click();
    const summary=card.getByText('Prompt inspector and targeted correction',{exact:true});
    await summary.click();
    const body=summary.locator('..');
    const inspect=body.getByRole('button',{name:'Inspect final generation request'});
    const generate=body.getByRole('button',{name:'Generate corrected candidate'});
    await inspect.click();
    // The button is shown while the inspection is still running, so wait for it to become available.
    await until(()=>generate.isEnabled(),'inspection did not enable generation',15000);
    await body.getByLabel('Checkpoint override').fill('missing-checkpoint');
    assert.equal(await generate.isEnabled(),false);
    await inspect.click();await body.getByRole('alert').filter({hasText:/not installed/}).waitFor();
    assert.equal(await generate.isEnabled(),false);
    await body.getByLabel('Checkpoint override').fill('');
    await inspect.click();await body.getByRole('alert').waitFor({state:'hidden'});
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Generate corrected candidate'&&!b.disabled&&!b.closest('fieldset')?.disabled));
    assert.equal(await generate.isEnabled(),true);
    await generate.click();
    const dialog=await generationDialog(page);
    await dialog.getByText(/1 image for/).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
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
      const generateAll=card.getByRole('button',{name:'Generate missing artwork',exact:true});
      const references=card.getByRole('button',{name:/^Generate all (\d+ )?missing references/});
      const [refBox,artBox]=await Promise.all([references.boundingBox(),generateAll.boundingBox()]);
      // Desktop: references and artwork are side-by-side columns. Phones stack them, references first.
      assert.ok(refBox&&artBox&&(viewport.width>900?refBox.x+refBox.width<=artBox.x:refBox.y+refBox.height<=artBox.y));
      await generateAll.click();
      const allDialog=await generationDialog(page);
      await allDialog.getByText(/2 missing artwork images/).waitFor();
      assert.equal(mock.state.submissions,0);
      await allDialog.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.equal(mock.state.submissions,0);
      assert.equal(await page.getByLabel('Scene strip').count(),0);
      await panel.getByLabel('Scene',{exact:true}).selectOption(setup.sceneId);
      await card.getByText('SCENE SELECTION',{exact:true}).waitFor();
      await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
      await card.getByRole('heading',{name:setup.shot.title,exact:true}).waitFor();
      await panel.getByLabel('Sequence',{exact:true}).selectOption(setup.camera);
      assert.equal(await card.getByRole('button',{name:'Generate missing artwork',exact:true}).isEnabled(),false);
      await card.getByText(/No images are required/).waitFor();
      await panel.getByLabel('Sequence',{exact:true}).selectOption('');
      const endpoint='/api'+setup.scope+'/production-assets';
      const shotResponse=page.waitForResponse(r=>r.url().endsWith(endpoint)&&r.request().method()==='POST');
      await card.getByRole('button',{name:'Generate missing artwork',exact:true}).click();
      const shotDialog=await generationDialog(page);
      await shotDialog.getByText(/1 missing artwork image/).waitFor();
      assert.equal(mock.state.submissions,0);
      await shotDialog.getByRole('button',{name:'Confirm generation'}).click();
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
      await card.getByRole('button',{name:'Generate missing artwork',exact:true}).click();
      await (await generationDialog(page)).getByRole('button',{name:'Confirm generation'}).click();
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
    await openMoreTools(panel);
    // Artwork is one page: no sub-tabs, and the artwork review sits above Scene Assets.
    assert.equal(await panel.locator('nav[aria-label="Workspace sections"]').count(),0);
    assert.equal(await panel.getByText('Artwork and version tools',{exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Artwork generation',exact:true}).count(),0);
    assert.equal(await panel.getByRole('group',{name:'Review'}).first().isVisible(),true);
    const required=panel.getByRole('button',{name:'Review required references',exact:true});
    await required.waitFor();
    await panel.getByRole('list',{name:'Required references'}).getByText('Ancient forest').waitFor();
    const counts=panel.getByRole('group',{name:'Artwork and reference progress'});
    await counts.getByText('1 missing artwork image',{exact:true}).waitFor();
    await counts.getByText('1 missing reference',{exact:true}).waitFor();
    const blockedGenerate=panel.getByRole('button',{name:'Generate missing artwork',exact:true});
    await blockedGenerate.waitFor();
    assert.equal(await blockedGenerate.isDisabled(),true);
    assert.equal(await blockedGenerate.getAttribute('aria-describedby'),'sequence-generation-help');
    await required.click();
    await panel.getByText('References needed for '+setup.shot.title,{exact:true}).waitFor();
    await panel.getByRole('status').filter({hasText:/Create or choose the required references/}).waitFor();
    assert.equal(await panel.getByLabel('Shot',{exact:true}).inputValue(),setup.shot.id);
    assert.equal(await panel.getByRole('button',{name:'References',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(mock.state.submissions,0,'opening review must not start image generation');
    const workspace=panel.getByRole('region',{name:'Reference review'});
    const bulk=panel.getByRole('button',{name:'Generate 1 missing required reference',exact:true});
    await workspace.getByRole('button',{name:'Generate reference candidate',exact:true}).click();
    await (await generationDialog(page)).getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(mock.state.submissions,0);
    // Nothing approved yet: no version history is offered, only candidates.
    assert.equal(await workspace.getByRole('button',{name:/^Version history/}).count(),0);
    await bulk.click();
    // The batch is confirmed before anything runs: names, count, local time and no tokens.
    const batchConfirm=panel.getByRole('region',{name:'Confirm reference batch'});
    await batchConfirm.getByText('1 image.',{exact:false}).waitFor();
    await batchConfirm.getByText('No LLM tokens',{exact:false}).waitFor();
    assert.equal(mock.state.submissions,0,'confirming the batch must not start image generation');
    await batchConfirm.getByRole('button',{name:'Start 1 reference image',exact:true}).click();
    const dialog=await generationDialog(page);
    await dialog.getByText(/1 reference image\./).waitFor();
    await dialog.getByRole('textbox',{name:/^Positive prompt/}).waitFor();
    assert.equal(mock.state.submissions,0);
    await dialog.getByRole('button',{name:'Confirm generation'}).click();
    // New candidates are drafts, reviewed from Review draft (N) rather than version history.
    const history=workspace.getByRole('button',{name:/^Review draft/}).first();
    await history.waitFor();
    await workspace.getByText('Draft · Needs approval',{exact:true}).first().waitFor();
    await history.click();
    await page.getByRole('dialog',{name:/review draft/}).getByRole('button',{name:'Approve this reference',exact:true}).first().waitFor();
    await page.keyboard.press('Escape');await page.getByRole('dialog',{name:/review draft/}).waitFor({state:'hidden'});
    await counts.getByText('0 missing references',{exact:true}).waitFor();
    // With nothing missing, the batch button is replaced by a status; approval stays the next step.
    await panel.getByRole('status').filter({hasText:'No missing references.'}).waitFor();
    assert.equal(await panel.getByRole('button',{name:/^Generate all (\d+ )?missing references/}).isDisabled(),true);
    assert.equal(await panel.getByRole('button',{name:'References',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(mock.state.submissions,1);
    assert.equal(await blockedGenerate.isDisabled(),true);
    await history.click();
    await page.getByRole('dialog',{name:/review draft/}).getByRole('button',{name:'Approve this reference',exact:true}).first().click();
    await panel.getByText('References ready for '+setup.shot.title,{exact:true}).waitFor();
    await blockedGenerate.and(page.locator(':enabled')).waitFor();
    assert.equal(await panel.getByLabel('Shot',{exact:true}).inputValue(),setup.shot.id);
    const alreadyApproved=await f.post(setup.scope+'/production-assets',{shotId:setup.shot.id,referencesOnly:true,confirm:true});
    assert.equal(alreadyApproved.status,202);
    assert.equal('id' in alreadyApproved.body,false);
    assert.match(alreadyApproved.body.message,/No missing references/);
    assert.equal(mock.state.submissions,1,'even a stale reference-only click must not start scene artwork');
  }finally{await browser.close();}
});

test('missing references stay available after scene artwork has been approved',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:true,reference:true});
  const before=(await f.get(setup.scope)).body;
  assert.ok(before.assets.every(a=>a.binding));
  assert.deepEqual(before.referenceNeeds,[]);
  assert.equal(before.missingReferences.length,1);
  const response=await productionAssets(f,setup.scope.replace(/\/sequences$/,''),{referencesOnly:true});
  assert.equal(response.status,202,JSON.stringify(response.body));
  assert.equal(response.body.references,true);
  await until(async()=>(await job(f,response.body.id))?.state==='completed');
  const after=(await f.get(setup.scope)).body;
  assert.deepEqual(after.missingReferences,[]);
  assert.deepEqual(after.assets.map(a=>a.binding),before.assets.map(a=>a.binding));
  assert.equal(mock.state.submissions,1);
});

test('Scene Assets keeps scope and model filters across workspaces and reviews an exact draft',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f);
  const first=(await f.get(setup.scope)).body.assets[0];
  assert.ok(first.binding);
  const sequenceId=setup.shot.sequences.find(s=>s.kind==='background').id;
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await openMoreTools(panel);
    await openScene(panel);
    await panel.getByLabel('Scene',{exact:true}).selectOption(setup.sceneId);
    await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
    await panel.getByLabel('Sequence',{exact:true}).selectOption(sequenceId);
    const gallery=panel.getByRole('region',{name:'Scene Assets gallery'});
    await gallery.getByRole('button',{name:'Prepare generated frames',exact:true}).waitFor();
    await gallery.getByRole('button',{name:'Needs preparation',exact:true}).waitFor();
    await gallery.getByRole('button',{name:/Regenerate .*existing .*in selection/}).waitFor();
    const model=panel.getByLabel('Image model',{exact:true});
    await model.selectOption('sdxl');
    await gallery.getByText('No images match these filters.').waitFor();
    await panel.getByRole('button',{name:'Animation',exact:true}).click();
    await openMoreTools(panel);
    // Animation opens on its motion tools, not on the gallery that Artwork shows.
    await panel.getByRole('button',{name:'Generate motion preview'}).waitFor();
    await openScene(panel);
    assert.equal(await panel.getByLabel('Scene',{exact:true}).inputValue(),setup.sceneId);
    assert.equal(await panel.getByLabel('Shot',{exact:true}).inputValue(),setup.shot.id);
    assert.equal(await panel.getByLabel('Sequence',{exact:true}).inputValue(),sequenceId);
    assert.equal(await model.inputValue(),'sdxl');
    await model.selectOption('local-import');
    const approved=gallery.getByRole('article',{name:/Approved/});
    await approved.getByRole('button',{name:/View .* full size/}).click();
    const artworkViewer=page.getByRole('dialog',{name:'Full size frame'});await artworkViewer.waitFor();
    assert.equal(await artworkViewer.locator('.big-frame img').getAttribute('src'),'/api/assets/'+first.binding.asset_id);
    await page.keyboard.press('Escape');await artworkViewer.waitFor({state:'hidden'});
    await gallery.getByRole('button',{name:'Contact sheet',exact:true}).click();
    await gallery.getByRole('region',{name:'Artwork contact sheet'}).getByRole('button',{name:/full size/}).first().click();
    await artworkViewer.waitFor();await artworkViewer.getByRole('button',{name:'Close',exact:true}).click();
    await gallery.getByRole('button',{name:'Hide contact sheet',exact:true}).click();
    await approved.getByRole('button',{name:'Regenerate'}).click();
    let dialog=await generationDialog(page);
    assert.equal(mock.state.submissions,0);
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await approved.getByRole('button',{name:'Regenerate'}).click();
    const queued=page.waitForResponse(r=>r.url().endsWith(setup.scope)&&r.request().method()==='POST');
    dialog=await generationDialog(page);
    await dialog.getByRole('button',{name:'Confirm generation'}).click();
    const response=await queued;
    assert.equal(response.status(),202,await response.text());
    const {id}=await response.json();
    await until(async()=>(await job(f,id))?.state==='completed');
    await model.selectOption('sdxl');
    await gallery.getByRole('button',{name:'Drafts',exact:true}).click();
    const draft=gallery.getByRole('article',{name:/Draft/});
    let startPrepare,finishPrepare;
    const prepareStarted=new Promise(r=>{startPrepare=r;});
    const prepareHold=new Promise(r=>{finishPrepare=r;});
    await page.route('**'+setup.scope+'/prepare',async route=>{startPrepare();await prepareHold;await route.continue();});
    await draft.getByRole('button',{name:'Prepare for approval'}).click();
    await prepareStarted;
    const bottomBar=page.getByRole('region',{name:'Visuals & Animation actions'});
    await bottomBar.getByText('Preparing scene asset',{exact:true}).waitFor();
    assert.equal(await bottomBar.evaluate(el=>el.classList.contains('working')),true);
    assert.equal(await page.locator('.floating-work').count(),0);
    finishPrepare();
    await draft.getByRole('button',{name:'Approve',exact:true}).click();
    assert.equal((await f.get(setup.scope)).body.assets[0].binding.original_id,first.binding.original_id);
    let startApprove,finishApprove;
    const approveStarted=new Promise(r=>{startApprove=r;});
    const approveHold=new Promise(r=>{finishApprove=r;});
    await page.route('**'+setup.scope+'/approve-frames',async route=>{startApprove();await approveHold;await route.continue();});
    await page.getByRole('dialog').getByRole('button',{name:'Approve artwork',exact:true}).click();
    await approveStarted;
    await bottomBar.getByText('Approving scene asset',{exact:true}).waitFor();
    assert.equal(await bottomBar.evaluate(el=>el.classList.contains('working')),true);
    finishApprove();
    await bottomBar.getByText('Approving scene asset',{exact:true}).waitFor({state:'hidden'});
    await gallery.getByText('No images match these filters.').waitFor();
    await gallery.getByRole('button',{name:'Approved',exact:true}).click();
    await gallery.getByRole('article',{name:/Approved/}).waitFor();
    const updated=(await f.get(setup.scope)).body.assets[0];
    assert.notEqual(updated.binding.original_id,first.binding.original_id);
    assert.ok(updated.candidates.some(c=>c.id===first.binding.original_id));
    assert.equal(mock.state.submissions,1);
    const width=await page.evaluate(()=>document.documentElement.scrollWidth);
    assert.equal(width,390);
    // Artwork opens on Asset Requirements; the gallery keeps its filter when Scene Assets is reopened.
    await panel.getByRole('button',{name:'Artwork',exact:true}).click();
    await openScene(panel);
    await gallery.getByRole('article',{name:/Approved/}).waitFor();
  }finally{await browser.close();}
});

test('the first history click adds earlier images while full-frame production hides layer tools',async t=>{
  const f=await app(t),setup=await sequenceControlFixture(f,{prepare:false,character:true});
  const initial=(await f.get(setup.scope)).body;
  const row=initial.assets.find(a=>a.alpha&&a.uses.some(u=>u.shotId===setup.shot.id));
  assert.ok(row);
  const rgba=Buffer.alloc(64*64*4);
  for(let y=4;y<60;y++)for(let x=4;x<60;x++)rgba.set([220,140,80,255],(y*64+x)*4);
  const bytes=encodePng({width:64,height:64,rgba});
  const ids=[];
  for(let i=0;i<11;i++){
    const result=await fetch(f.url()+'/api'+setup.scope+'/import/'+row.fingerprint,{method:'POST',
      headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'character-'+i+'.png'},body:bytes});
    assert.equal(result.status,201,await result.clone().text());ids.push((await result.json()).id);
  }
  const original=ids.at(-1),scope={fingerprint:row.fingerprint,candidateId:original};
  const jobStart=await f.post(setup.scope+'/prepare',scope);assert.equal(jobStart.status,202);
  await until(async()=>(await job(f,jobStart.body.id))?.state==='completed');
  assert.equal((await f.post(setup.scope+'/approve-frames',scope)).status,200);
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.getByLabel('Scene',{exact:true}).selectOption(setup.sceneId);
    await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
    const glyph=row.uses.find(u=>u.shotId===setup.shot.id).sequenceId;
    await openMoreTools(panel);
    await panel.getByLabel('Sequence',{exact:true}).selectOption(glyph);
    await openScene(panel);
    const assets=panel.getByRole('region',{name:'Scene Assets gallery'});
    assert.equal(await assets.getByRole('article').count(),8);
    await assets.getByRole('button',{name:'Approved',exact:true}).click();
    const card=assets.getByRole('article',{name:/Approved/});
    await card.getByRole('button',{name:'Load earlier versions',exact:true}).click();
    // Earlier versions open in a popup: choose what to load, then load it.
    const picker=page.getByRole('dialog',{name:'Load earlier versions',exact:true});
    await picker.getByRole('button',{name:/^Load selected/}).click();
    await assets.getByRole('article').nth(10).waitFor();
    assert.equal(await assets.getByRole('article').count(),11);
    assert.equal(await assets.getByRole('button',{name:'Load earlier versions',exact:true}).count(),0);
    assert.equal(await assets.getByRole('button',{name:'Erase background'}).count(),0);
    assert.equal(await assets.getByRole('button',{name:'Refine cutout'}).count(),0);
    assert.equal(await assets.getByRole('button',{name:'Refine selected cutouts'}).count(),0);
    await panel.getByRole('button',{name:'Animation',exact:true}).click();
    await openMoreTools(panel);
    await panel.getByRole('button',{name:'Generate Motion',exact:true}).click();
    assert.equal(await panel.getByText('Automatic face and hand tracking',{exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Analyze approved frames locally'}).count(),0);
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
    const generate=panel.getByRole('button',{name:'Generate missing artwork',exact:true});
    await generate.waitFor();
    assert.equal(await generate.isDisabled(),true);
    assert.equal(await panel.getByRole('button',{name:'Review required references',exact:true}).isEnabled(),true);
    const result=await f.post(setup.scope+'/production-assets',{shotId:setup.shot.id,confirm:true});
    assert.equal(result.status,409,JSON.stringify(result.body));
    assert.equal(mock.state.submissions,0);
  }finally{await browser.close();}
});

test('sequence workspace lines up with the project header and stepper',async t=>{
  const f=await app(t),setup=await sequenceControlFixture(f,{prepare:false});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const panel=page.getByRole('region',{name:'Automatic sequence production'});
    await panel.getByLabel('Scene',{exact:true}).waitFor();
    for(const width of [1280,820,390]){
      await page.setViewportSize({width,height:900});
      const boxes=await page.locator('.work').evaluate(work=>{
        const box=s=>work.querySelector(s).getBoundingClientRect().toJSON();
        return {title:box('.project-title'),steps:box('.stepper'),panel:box('.sequence-production-panel'),side:box('.seq-layout .production-side'),
          visual:box('.seq-views button:first-child'),visualIcon:box('.seq-views button:first-child .asset-group-icon'),scrollWidth:document.documentElement.scrollWidth};
      });
      assert.ok(Math.abs(boxes.panel.left-boxes.title.left)<1,JSON.stringify({width,...boxes}));
      assert.ok(Math.abs(boxes.panel.left-boxes.steps.left)<1,JSON.stringify({width,...boxes}));
      assert.ok(Math.abs(boxes[width>1000?'side':'panel'].right-boxes.steps.right)<1,JSON.stringify({width,...boxes}));
      assert.ok(boxes.visualIcon.left-boxes.visual.left>=10&&boxes.visualIcon.left-boxes.visual.left<=20);
      assert.equal(boxes.scrollWidth,width);
    }
  }finally{await browser.close();}
});

test('phone sequence header stays within the viewport without the retired scene preview toggle',async t=>{
  const f=await app(t),setup=await sequenceControlFixture(f,{prepare:false});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    for(const width of [320,390]){
      const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
      await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
      const panel=page.getByRole('region',{name:'Automatic sequence production'});
      const header=panel.locator('.seq-head');
      await header.getByRole('heading',{name:'Sequence Production'}).waitFor();
      assert.equal(await header.getByRole('button',{name:/preview & scenes/}).count(),0);
      const copy=await header.locator('p').boundingBox();
      assert.ok(copy&&copy.width>0&&copy.x+copy.width<=width,JSON.stringify({width,copy}));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      await page.close();
    }
  }finally{await browser.close();}
});

test('model settings refresh, persist role defaults and require confirmation on phone and desktop',async t=>{
  const checkpoint='sd_xl_base_1.0.safetensors', anime='animagine-xl-3.1.safetensors';
  const checkpoints=[checkpoint];
  const mock=await mockComfy({checkpoints});t.after(()=>mock.close());
  const f=await app(t,{mock});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    for(const width of [390,1280]){
      checkpoints.splice(0,checkpoints.length,checkpoint);
      const page=await browser.newPage({viewport:{width,height:880}});
      page.setDefaultTimeout(8000);
      const deletes=[];
      await page.route('**/api/imagegen/checkpoints/delete',async route=>{
        deletes.push(route.request().postDataJSON());
        await route.fulfill({status:409,json:{error:'Fixture: checkpoint is in use.'}});
      });
      await page.goto(f.url(),{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('button',{name:'Image Generation',exact:true}).click();
      const panel=page.locator('.imagegen-settings');
      await panel.getByText('Connected',{exact:true}).waitFor();
      const select=panel.getByLabel('Model for backgrounds', {exact:true});
      await select.selectOption('sdxl');
      await until(async()=>(await f.state()).imagegen.settings.explicitRoleDefaults.includes('background'));
      await page.reload();
      await panel.getByText('Connected',{exact:true}).waitFor();
      assert.equal(await select.inputValue(),'sdxl');
      await select.selectOption('');
      await until(async()=>!(await f.state()).imagegen.settings.explicitRoleDefaults.includes('background'));
      checkpoints.push(anime);
      const refresh=panel.getByRole('button',{name:'Refresh Models',exact:true});
      await refresh.click();
      await panel.getByText('Animagine XL · Compatible SDXL',{exact:true}).waitFor();
      await panel.getByText('Stable Diffusion XL · Compatible SDXL',{exact:true}).click();
      const remove=panel.getByRole('button',{name:'Move checkpoint to Trash',exact:true}).first();
      await remove.click();
      const dialog=page.getByRole('dialog',{name:'Move checkpoint to Trash?'});
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.equal(deletes.length,0);
      await remove.click();
      await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();
      await panel.getByRole('alert').filter({hasText:'Fixture: checkpoint is in use.'}).waitFor();
      assert.deepEqual(deletes,[{filename:checkpoint,confirm:true}]);
      assert.equal(mock.state.submissions,0);
      const layout=await page.evaluate(()=>({width:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('.imagegen-settings *')].filter(x=>x.getBoundingClientRect().right>innerWidth+1).slice(0,16).map(x=>[x.tagName,x.className,x.textContent?.slice(0,60)])}));
      assert.equal(layout.width,width,JSON.stringify(layout));
      await page.close();
    }
  }finally{await browser.close();}
});

test('phone approval records the visual check for that exact version and never starts generation',async t=>{
 const {visualReviewCriteria}=await import('../app/shared/visual-review.ts');
 const mock=await mockComfy();t.after(()=>mock.close());
 const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:false,fullFrame:true});
 const sheet=(await f.get(setup.scope)).body,row=sheet.assets.find(a=>a.fullFrame&&a.uses.some(u=>u.shotId===setup.shot.id));
 assert.ok(row);
 const bytes=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255)});
 const imported=await fetch(f.url()+'/api'+setup.scope+'/import/'+row.fingerprint,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'inspection-fixture.png'},body:bytes});
 assert.equal(imported.status,201,await imported.clone().text());
 const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
  const panel=page.getByRole('region',{name:'Automatic sequence production'});
  await openMoreTools(panel);await openScene(panel);
  await panel.getByLabel('Shot',{exact:true}).selectOption(setup.shot.id);
  const gallery=panel.getByRole('region',{name:'Scene Assets gallery'}),card=gallery.getByRole('article',{name:/Draft/});
  await card.getByRole('button',{name:/View .* full size/}).click();
  const viewer=page.getByRole('dialog',{name:'Full size frame'});await viewer.waitFor();
  const actual=(await f.get(setup.scope)).body.assets.find(a=>a.fingerprint===row.fingerprint).candidates[0];
  assert.equal(await viewer.locator('.big-frame img').getAttribute('src'),'/api/assets/'+actual.id);
  await viewer.locator('.big-frame img').evaluate(img=>img.decode());
  assert.equal(await viewer.locator('.big-frame img').evaluate(img=>img.naturalWidth),32);
  assert.ok(await viewer.evaluate(el=>el.getBoundingClientRect().width<=innerWidth&&el.getBoundingClientRect().height<=innerHeight));
  await viewer.getByRole('button',{name:'Close',exact:true}).click();await viewer.waitFor({state:'hidden'});
  // Approve is the one acceptance: it approves this exact picture and records that its visual checks passed.
  const prepare=card.getByRole('button',{name:'Prepare for approval',exact:true});
  if(await prepare.count()){
    const prepared=page.waitForResponse(r=>r.url().endsWith(setup.scope+'/prepare')&&r.request().method()==='POST');
    await prepare.click();assert.equal((await prepared).status(),202);
  }
  const approve=card.getByRole('button',{name:'Approve',exact:true});
  await approve.waitFor({timeout:30000});
  const response=page.waitForResponse(r=>r.url().endsWith(setup.scope+'/approve-frames')&&r.request().method()==='POST');
  await approve.click();
  const confirm=page.getByRole('dialog').getByRole('button',{name:/Approve artwork/});
  if(await confirm.count())await confirm.click();
  assert.equal((await response).status(),200);
  const accepted=(await f.get(setup.scope)).body.assets.find(a=>a.fingerprint===row.fingerprint);
  assert.notEqual(accepted.binding,null,'approving binds the picture in use');
  assert.equal(accepted.candidates[0].visualReview.status,'accepted');
  await page.setViewportSize({width:320,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  await page.setViewportSize({width:390,height:844});
  assert.equal(mock.state.submissions,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 }finally{await browser.close();}
});


test('finished artwork appears in the mobile gallery before the batch completes',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  mock.hold(2);
  const f=await app(t,{mock}),setup=await sequenceControlFixture(f,{prepare:false});
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(f.url()+'/#project='+setup.id,{waitUntil:'domcontentloaded'});
    const gallery=page.getByRole('region',{name:'Scene Assets gallery'});
    const cards=gallery.locator('.scene-assets-grid .frame-card');
    await gallery.getByText(/No saved artwork/).waitFor();
    await gallery.getByRole('button',{name:'Drafts',exact:true}).click();
    const started=await f.post(setup.scope+'/production-assets',{confirm:true});
    assert.equal(started.status,202,JSON.stringify(started.body));
    await until(()=>!!mock.state.gate,'second image never reached its hold',15000);
    await cards.first().waitFor();
    assert.equal(await cards.count(),1);
    const image=cards.first().locator('img');
    await image.scrollIntoViewIfNeeded();
    await until(()=>image.evaluate(el=>el.complete&&el.naturalWidth>0),'completed draft thumbnail did not load');
    assert.equal((await job(f,started.body.id)).state,'running');
    mock.release();
    await until(async()=>(await job(f,started.body.id))?.state==='completed','batch did not finish',15000);
    await cards.nth(1).waitFor();
    assert.equal(await cards.count(),2);
    assert.equal(await gallery.getByRole('button',{name:'Drafts',exact:true}).getAttribute('aria-pressed'),'true');
  }finally{mock.release();await browser.close();}
});
