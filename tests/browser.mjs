import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { start } from '../app/server/index.mjs';

const dir=await mkdtemp(join(tmpdir(),'wanderer-browser-'));
let providerRequests=0;
const scene={title:'The roots stir',seconds:30,beat:'The roots wake.',narration:'The woods speak quietly.',dialogue:[],
  characters:[],environment:'Forest',shot:'Wide shot',art:'Fog and green moonlight',motion:'Swaying leaves',
  transition:'Cut',audio:'Wind',sourceIds:[]};
const draft={title:'The Watcher',logline:'A traveler meets the tree.',storyArc:'She listens, then follows the wind.',
  characters:[],environments:[{name:'Forest',description:'An old forest.'}],scenes:[{...scene,title:'The Balete Watcher',seconds:15},{...scene,seconds:15}]};
const creativeAdapters={Codex:{catalog:async()=>[{id:'fixture-model',label:'Fixture model',reasoning:['default','low']}],
  generate:async()=>{providerRequests++;await new Promise(r=>setTimeout(r,400));
    return {result:draft,actualModel:'fixture-model',usage:{input:210,output:300,reasoning:null}};
  }}};
const renderer=async(_snapshot,ctx)=>{
  ctx.progress('Rendering native frames',1,4);
  await new Promise((_,reject)=>{
    if(ctx.signal.aborted)reject(Error('Cancelled'));
    else ctx.signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
  });
};
const server=await start({port:0,dir,creativeAdapters,renderer});
const url=`http://127.0.0.1:${server.port}`;
async function overflowDiagnostics(page,context){
  return page.evaluate(context=>{
    const viewport=innerWidth,documentWidth=document.documentElement.scrollWidth;
    if(documentWidth<=viewport)return '';
    const overflowing=[...document.querySelectorAll('body *')].flatMap(el=>{
      const rect=el.getBoundingClientRect();
      if(!rect.width||!rect.height||rect.right<=viewport&&rect.left>=0)return [];
      return [{tag:el.tagName,classes:el.getAttribute('class')??'',id:el.id,
        label:el.getAttribute('aria-label'),width:rect.width,left:rect.left,right:rect.right,
        clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,overflowX:getComputedStyle(el).overflowX,
        parentClasses:el.parentElement?.getAttribute('class')??''}];
    });
    return `${context}: horizontal overflow\n${JSON.stringify({viewport,documentWidth,overflowing},null,2)}`;
  },context);
}
async function assertCreativeFits(page){
  const sizes=await page.locator('.creative-planner').evaluate(el=>({
    panel:el.clientWidth,content:el.scrollWidth,bar:el.querySelector('.plan-bar').clientWidth,
    barContent:el.querySelector('.plan-bar').scrollWidth,
  }));
  assert.ok(sizes.content<=sizes.panel+1,'Creative Studio content clips: '+JSON.stringify(sizes));
  assert.ok(sizes.barContent<=sizes.bar+1,'Creative Studio actions clip: '+JSON.stringify(sizes));
}
async function assertMobilePlanBar(page){
  const bar=page.getByRole('region',{name:'Creative plan actions'});
  const layout=await bar.evaluate(el=>{
    const buttons=Array.from(el.querySelectorAll('button'));
    const rects=buttons.map(b=>b.getBoundingClientRect());
    return {
      position:getComputedStyle(el).position,
      label:el.querySelector('.plan-bar-title').getBoundingClientRect().height,
      hiddenLabels:buttons.filter(b=>b.textContent.trim()&&parseFloat(getComputedStyle(b).fontSize)<12).length,
      minimumHeight:Math.min(...rects.map(r=>r.height)),
      overlap:rects.some((a,i)=>rects.slice(i+1).some(b=>a.left<b.right-.5&&a.right>b.left+.5&&a.top<b.bottom-.5&&a.bottom>b.top+.5)),
    };
  });
  assert.match(layout.position,/^(static|relative)$/,'The bar must stay in the page flow at phone widths');
  assert.ok(layout.label>0&&layout.hiddenLabels===0&&layout.minimumHeight>=44&&!layout.overlap,JSON.stringify(layout));
}
async function assertCreativeLayout(page, stacked=false){
  const title=await page.locator('.project-title-field').filter({has:page.getByLabel('Project title')}).boundingBox();
  const concept=await page.getByText('Concept',{exact:true}).boundingBox();
  const notes=await page.locator('.project-title-field.story-notes').boundingBox();
  assert.ok(title&&concept&&notes);
  assert.ok(title.y+title.height<concept.y);
  assert.ok(stacked?notes.y>title.y+title.height:notes.x>title.x+title.width);
  if(!stacked)assert.ok(Math.abs(title.y-notes.y)<8);
}
const name='The Witch’s Awakening';
const sceneName='The Balete Watcher';
const sample=process.env.WANDERER_TEST_VIDEO;
const chrome=process.env.WANDERER_BROWSER;
const crashes=[];
let browser;
try {
  browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',err=>crashes.push(err.message));
  await page.goto(url);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).click();
  await page.getByRole('heading',{name:'New video',exact:true}).waitFor();
  await assertCreativeLayout(page);
  assert.equal(await page.getByLabel('Content type').inputValue(),'Original short story');
  assert.equal(await page.getByLabel('Aspect ratio').inputValue(),'16:9');
  assert.equal(await page.getByLabel('Production plan format').inputValue(),'Sequences','new projects default to full-frame shot production');
  assert.equal(await page.getByLabel(/Production quality target/).inputValue(),'Cinematic');
  assert.equal(await page.getByLabel(/Image generation quality/).locator('option:checked').textContent(),'Match production quality');
  await page.getByText('Guides the creative plan. Artwork follows this level unless you choose a different image generation quality below.',{exact:true}).waitFor();
  assert.equal(await page.locator('.header-local-jobs .local + .header-jobs').count(),1);
  await page.getByRole('button',{name:'Jobs (0 active)'}).click();
  await page.getByRole('dialog',{name:'Job Queue'}).waitFor();
  await page.keyboard.press('Escape');
  if(process.env.WANDERER_GALLERY_SCREENSHOT)await page.screenshot({path:process.env.WANDERER_GALLERY_SCREENSHOT,fullPage:true});

  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  phone.on('pageerror',err=>crashes.push(err.message));
  await phone.goto(url);
  await phone.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).tap();
  await phone.getByRole('heading',{name:'New video',exact:true}).waitFor();
  await phone.reload();
  await phone.getByRole('heading',{name:'New video',exact:true}).waitFor();
  await assertCreativeLayout(phone,true);
  for(const width of [320,390]){
    await phone.setViewportSize({width,height:844});
    assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),width,await overflowDiagnostics(phone,'Create Video'));
    await assertCreativeFits(phone);
    await assertMobilePlanBar(phone);
    const [local,jobs]=await phone.locator('.header-local-jobs').locator('.local, .header-jobs').evaluateAll(els=>els.map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height};
    }));
    assert.ok(local.x+local.width<=jobs.x&&jobs.x+jobs.width<=width&&Math.abs(local.y+local.height/2-jobs.y-jobs.height/2)<1);
  }
  await phone.evaluate(()=>window.scrollTo(0,0));
  if(process.env.WANDERER_GALLERY_MOBILE_SCREENSHOT)await phone.screenshot({path:process.env.WANDERER_GALLERY_MOBILE_SCREENSHOT,fullPage:true});
  await phone.getByLabel('Project title').fill('Keep on this device');
  await phone.reload();
  await phone.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).tap();
  assert.equal(await phone.getByLabel('Project title').inputValue(),'Keep on this device');
  assert.equal(await phone.evaluate(async()=> (await (await fetch('/api/state')).json()).projects.length),0);
  await phone.close();

  const createVideo=page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'});
  await page.getByLabel('Project title').fill(name);
  await page.getByLabel('Content type').selectOption('Folklore');
  await page.getByLabel('Story idea').fill('A watcher stands beside the lantern.');
  // Exercise the retained legacy workflow after confirming that new projects default to full-frame sequences.
  await page.getByLabel('Production plan format').selectOption('');
  await page.locator('label').filter({hasText:'Language'}).locator('select').selectOption('Filipino');
  await createVideo.click();
  assert.equal(await page.getByLabel('Project title').inputValue(),name);
  const projectCount=()=>page.evaluate(async ()=>(await (await fetch('/api/state')).json()).projects.length);
  assert.equal(await projectCount(),0);
  await page.evaluate(async()=>{
    const response=await fetch('/api/ai/routes',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},
      body:JSON.stringify({default:{provider:'Codex',model:'fixture-model',reasoning:'low'},overrides:{}})});
    if(!response.ok)throw new Error(await response.text());
  });
  const generate=page.getByRole('button',{name:'Generate Creative Plan'});
  await generate.click();
  const confirmation=page.getByRole('dialog',{name:/with AI/});
  await confirmation.getByRole('button',{name:'Cancel'}).click();
  assert.equal(await projectCount(),0);
  await generate.click();
  await confirmation.getByRole('button',{name:'Yes, use AI'}).click();
  await page.getByRole('heading',{name}).waitFor();
  assert.equal(await projectCount(),1);
  assert.equal(await page.getByLabel('Story idea').inputValue(),'A watcher stands beside the lantern.');
  assert.equal(await page.locator('label').filter({hasText:'Language'}).locator('select').inputValue(),'Filipino');
  const firstPlan=page.locator('.job-toast.ok').filter({hasText:'Creative plan ready'});
  await firstPlan.getByRole('button',{name:'Dismiss notification'}).click();
  await page.getByRole('button',{name:/Notifications \(1 unread/}).click();
  await page.getByRole('button',{name:'Mark all read'}).click();
  await page.getByRole('button',{name:/Notifications \(0 unread/}).waitFor();
  await page.keyboard.press('Escape');
  // V2 atmosphere and rendering style are independent; generation preferences persist without inference.
  await page.getByLabel('Visual atmosphere',{exact:true}).fill('Dark folklore, warm lantern light');
  const renderingStyle=page.locator('label').filter({hasText:'Rendering style'}).locator('select');
  await renderingStyle.selectOption('Photorealistic');
  assert.equal(await page.getByLabel('Visual atmosphere',{exact:true}).inputValue(),'Dark folklore, warm lantern light');
  const imagePreferences=page.locator('details').filter({has:page.getByText('Image generation preferences',{exact:true})});
  assert.equal(await imagePreferences.evaluate(el=>el.open),false);
  await imagePreferences.locator('summary').click();
  const seedManagement=imagePreferences.locator('label').filter({hasText:'Seed management'}).locator('select');
  await seedManagement.selectOption('manual');
  await imagePreferences.getByLabel('Manual seed',{exact:true}).fill('170031');
  await imagePreferences.getByLabel('Maximum retries',{exact:true}).fill('0');
  const [briefSaved]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/creative/config')&&r.request().method()==='POST'),
    page.getByRole('button',{name:'Save Plan',exact:true}).click(),
  ]);
  assert.equal(briefSaved.ok(),true);
  await page.reload();
  await renderingStyle.waitFor();
  assert.equal(await page.getByLabel('Project title').inputValue(),name);
  assert.equal(await page.getByLabel('Content type').inputValue(),'Folklore');
  assert.equal(await renderingStyle.inputValue(),'Photorealistic');
  assert.equal(await page.getByLabel('Visual atmosphere',{exact:true}).inputValue(),'Dark folklore, warm lantern light');
  await imagePreferences.locator('summary').click();
  assert.equal(await seedManagement.inputValue(),'manual');
  assert.equal(await imagePreferences.getByLabel('Manual seed',{exact:true}).inputValue(),'170031');
  assert.equal(await imagePreferences.getByLabel('Maximum retries',{exact:true}).inputValue(),'0');
  assert.equal(providerRequests,1,'V2 preferences must not invoke a provider');
  await page.getByLabel('Story idea').fill('A watcher waits beside the lantern.');
  await page.getByRole('button',{name:'Save notes'}).click();
  await page.getByText('Project saved.').waitFor();
  await page.reload();
  await page.getByLabel('Story idea').waitFor();
  assert.equal(await page.getByLabel('Story idea').inputValue(),'A watcher waits beside the lantern.');
  const visualsStep=page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Visuals & Animation/});
  assert.equal(await visualsStep.isDisabled(),true,'Visuals & Animation pane stays locked until the plan is approved');
  // Approve a one-scene plan through the API (no provider call) so the later steps can open.
  await page.evaluate(async scene=>{
    const id=location.hash.slice(9),h={'content-type':'application/json','x-wanderer':'1'};
    const call=async(path,body)=>{const r=await fetch('/api/projects/'+id+path,{method:'POST',headers:h,body:JSON.stringify(body)});if(!r.ok)throw new Error(await r.text());return r.json();};
    const state=await (await fetch('/api/state')).json();
    const d=await call('/creative/draft',{version:state.creative[id].version,draft:{title:'Pre-approved',logline:'L',storyArc:'A',characters:[],
      environments:[{name:'Forest',description:'An old forest.'}],scenes:[{title:scene,seconds:30,beat:'b',narration:'n',dialogue:[],characters:[],
        environment:'Forest',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]}]}});
    await call('/creative/approve',{version:d.version});
  },sceneName);
  await visualsStep.click();
  const importFile=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Import Preview'}).click()]);
  if(sample) await importFile[0].setFiles(sample);
  else await importFile[0].setFiles({name:'fixture.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64')});
  await page.getByText('1 of 1 scenes have a preview').waitFor();
  if(sample){
    await page.waitForFunction(()=>document.querySelector('video')?.readyState>=1);
    await page.locator('video').evaluate(el=>{el.muted=true;return el.play();});
    await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.25);
    await page.locator('video').evaluate(el=>{el.pause();el.currentTime=1.5;});
    await page.waitForFunction(()=>{const video=document.querySelector('video');return video&&!video.seeking&&Math.abs(video.currentTime-1.5)<.08;});
  } else await page.locator('.preview img').waitFor();
  await page.getByRole('button',{name:/Notifications \(1 unread/}).click();
  const notifications=page.getByRole('dialog',{name:'Notifications'});
  const imported=notifications.getByText('Preview imported',{exact:true});
  await imported.waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await notifications.locator('details[open]').count(),0);
  await imported.click();
  assert.equal(await notifications.locator('details[open]').count(),1);
  const noticeSize=await notifications.boundingBox();
  assert.ok(noticeSize&&noticeSize.x>=0&&noticeSize.x+noticeSize.width<=390);
  await notifications.locator('li').filter({has:page.getByText('Preview imported',{exact:true})}).getByRole('button',{name:'View job'}).click();
  const jobs=page.getByRole('dialog',{name:'Job Queue'});
  await jobs.getByText('Saved',{exact:true}).waitFor();
  const jobsSize=await jobs.boundingBox();
  assert.ok(jobsSize&&jobsSize.x>=0&&jobsSize.x+jobsSize.width<=390);
  assert.equal(await jobs.locator('details[open]').count(),0);
  await jobs.getByText('Details',{exact:true}).first().click();
  assert.equal(await jobs.locator('details[open]').count(),1);
  await page.setViewportSize({width:1440,height:900});
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByText('1 of 1 scenes have a preview').waitFor();
  await page.getByRole('button',{name:/Notifications \(0 unread/}).waitFor();
  if(process.env.WANDERER_SCREENSHOT)await page.screenshot({path:process.env.WANDERER_SCREENSHOT,fullPage:true});
  const savedUrl=page.url();
  await page.getByRole('button',{name:'Appearance',exact:true}).click();
  await page.getByRole('button',{name:'light',exact:true}).click();
  await page.getByRole('button',{name:'Emerald',exact:true}).click();
  await page.getByRole('checkbox',{name:'Reduce motion'}).check();
  await page.getByRole('button',{name:'AI providers',exact:true}).click();
  const codex=page.locator('.provider-card').filter({hasText:'codex · ChatGPT'}).first();
  await codex.getByRole('button',{name:'Refresh models'}).click();
  await codex.getByLabel('Codex model').selectOption('fixture-model');
  await codex.getByLabel('Codex reasoning').selectOption('low');
  await codex.getByRole('button',{name:'Update model'}).click();
  await page.getByText('Global default saved.',{exact:true}).waitFor();
  await page.goto(savedUrl);
  await page.getByRole('heading',{name}).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
  assert.equal(await page.locator('html').evaluate(el=>el.style.getPropertyValue('--accent')),'#28ad83');
  await page.locator('.ai-chip[aria-label*="Idle · fixture-model · low"]').waitFor();
  await page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:'Creative Studio'}).click();
  await page.getByRole('tab',{name:'Review & Approval'}).click();
  await page.getByRole('button',{name:'Unlock draft for editing'}).click();
  await page.getByRole('tab',{name:'Research & Ideas'}).click();
  await page.getByRole('button',{name:'Generate plan'}).click();
  await page.getByRole('dialog',{name:/with AI/}).getByRole('button',{name:'Yes, use AI'}).click();
  await page.locator('.ai-chip[title*="fixture-model · low · Creative Plan"]').waitFor();
  const ready=page.locator('.job-toast.ok').filter({hasText:'Creative plan ready'});
  await ready.waitFor();
  await ready.getByRole('button',{name:'Dismiss notification'}).click();
  await page.getByRole('tab',{name:'Script Writing'}).click();
  await page.getByLabel('Logline').fill('A traveler follows the watcher.');
  await page.getByRole('button',{name:'Save Script Draft',exact:true}).click();
  const cs=page.getByRole('tablist',{name:'Creative Studio sections'});
  assert.equal(await cs.getByRole('tab').count(),5);
  await cs.getByRole('tab',{name:/Scene & Shot Planning/}).click();
  await page.getByRole('button',{name:'Split shot',exact:true}).filter({visible:true}).click();
  await page.getByRole('tab',{name:/^Shot 2:/}).click();
  await page.getByLabel('Shot title',{exact:true}).nth(1).fill('Following view');
  await page.getByRole('button',{name:'Undo draft edit'}).click();
  await page.getByRole('button',{name:'Redo draft edit'}).click();
  assert.equal(await page.getByLabel('Shot title',{exact:true}).nth(1).inputValue(),'Following view');
  await page.getByRole('tab',{name:/^Shot 1:/}).click();
  await page.locator('.shot-card:visible details.advanced-shot > summary').click();
  const sequences=page.getByRole('region',{name:'Shot production plan'}).filter({visible:true});
  await sequences.getByText('0 sequences · 0 actions · 0 visual states',{exact:true}).waitFor();
  await sequences.getByRole('button',{name:'Add sequence',exact:true}).click();
  await sequences.getByRole('button',{name:'Edit',exact:true}).click();
  await page.getByLabel('Description',{exact:true}).fill('Ancient trees in blue dusk');
  const poses=page.getByLabel('Ordered pose or state per line');
  await poses.fill('First state\nSecond state');
  assert.equal(await poses.inputValue(),'First state\nSecond state');
  await page.getByRole('button',{name:'Undo draft edit'}).click();
  assert.equal(await poses.inputValue(),'');
  await page.getByRole('button',{name:'Redo draft edit'}).click();
  assert.equal(await poses.inputValue(),'First state\nSecond state');
  await page.getByRole('button',{name:'Save Scene Draft'}).click();
  await cs.getByRole('tab',{name:/Visual Identity/}).click();
  await page.getByRole('heading',{name:'Project Art Direction'}).waitFor();
  await page.getByLabel('Continuity rules').fill('Keep the lantern warm.');
  await page.getByRole('button',{name:'Save Visual Identity'}).click();
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    for(const name of [/Research & Ideas/,/Script Writing/,/Scene & Shot Planning/,/Visual Identity/,/Review & Approval/]){
      await cs.getByRole('tab',{name}).click();
      await assertCreativeFits(page);
      await assertMobilePlanBar(page);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,await overflowDiagnostics(page,'Creative Studio'));
    }
  }
  await cs.getByRole('tab',{name:'Review & Approval'}).click();
  await page.getByRole('region',{name:'Production readiness'}).getByText('30s · 2 scenes · 3 shots',{exact:true}).waitFor();
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'Approve plan',exact:true}).click();
  await page.getByText('Plan approved. Scenes are available in Visuals & Animation.').waitFor();
  assert.equal(providerRequests,2);
  await page.getByRole('button',{name:'Continue to Visuals'}).click();
  await page.getByText('1 of 2 scenes have a preview').waitFor();
  await page.locator('.scene-card').getByText('The roots stir').waitFor();
  await page.getByRole('button',{name:/The roots stir/}).click();
  await page.getByRole('tab',{name:/Scene picture/}).click();
  await page.getByRole('button',{name:'Local raster preset'}).click();
  await page.getByRole('button',{name:'Create local raster'}).click();
  await page.getByText('2 of 2 scenes have a preview').waitFor();
  await page.locator('.preview img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.preview img')?.naturalWidth===960);
  await page.getByRole('tab',{name:/Library & layers/}).click();
  await page.getByRole('button',{name:'Save this picture to the library'}).click();
  await page.getByLabel('Library title').fill('The Moon');
  await page.getByLabel('License or rights note').fill('Original procedural artwork');
  await page.getByRole('button',{name:'Save asset for review'}).click();
  await page.getByText('Saved as a draft. Open Assets to review and approve it.').waitFor();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Assets',exact:true}).click();
  await page.getByRole('button',{name:'Approve asset'}).click();
  await page.getByText('1 approved',{exact:true}).waitFor();
  await page.goto(savedUrl);
  await page.getByText('2 of 2 scenes have a preview').waitFor();
  await page.getByRole('button',{name:/The roots stir/}).click();
  await page.getByRole('tab',{name:'Motion Editor'}).click();
  const frame=page.getByLabel('Motion canvas',{exact:true});
  await frame.waitFor();
  await page.getByRole('button',{name:'Play motion'}).click();
  await page.waitForFunction(()=>Number(document.querySelector('[aria-label="Motion timeline"]').value)>.35);
  const before=await frame.evaluate(c=>c.toDataURL());
  await page.getByRole('button',{name:'Pause motion'}).click();
  await page.getByLabel('Motion timeline').focus();
  await page.keyboard.press('End');
  const after=await frame.evaluate(c=>c.toDataURL());
  assert.notEqual(before,after);
  await page.getByRole('button',{name:'Approve motion'}).click();
  await page.getByRole('region',{name:'Shape the motion'}).getByText('Approved',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Camera & Effects'}).click();
  const sound=page.getByRole('region',{name:'Effects and sound'});
  await sound.getByLabel('Effect preset',{exact:true}).selectOption('Rain');
  await sound.getByRole('button',{name:'Save effects and mix'}).click();
  await sound.getByText('Effects and mix saved. Play motion to audition.').waitFor();
  await page.getByRole('tab',{name:'Voice & Audio'}).click();
  await sound.getByRole('button',{name:'Create moonlit ambience'}).click();
  await sound.getByLabel('Music / ambience',{exact:true}).waitFor();
  // Compose and Refine stays locked until every scene has approved motion.
  const composeStep=page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Compose & Refine/});
  assert.equal(await composeStep.isDisabled(),true);
  await page.getByRole('button',{name:/The Balete Watcher/}).click();
  await page.getByRole('tab',{name:'Motion Editor'}).click();
  await page.getByRole('button',{name:'Approve motion'}).click();
  await page.getByRole('region',{name:'Shape the motion'}).getByText('Approved',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),await overflowDiagnostics(page,'Visuals & Animation / Motion Editor'));
  await page.getByRole('button',{name:/Jobs \(0 active/}).click();
  await page.getByRole('dialog',{name:'Job Queue'}).waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Continue to Compose and Refine'}).click();
  await page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Compose & Refine/}).waitFor();
  const editor=page.getByRole('region',{name:'Timeline editor'});
  await editor.getByRole('button',{name:'Duplicate scene'}).click();
  await editor.getByText(/\(copy\)/).first().waitFor();
  await editor.getByRole('button',{name:'Undo',exact:true}).click();
  await editor.getByRole('button',{name:'Redo',exact:true}).waitFor();
  await editor.getByRole('button',{name:'Redo',exact:true}).click();
  await editor.getByText(/\(copy\)/).first().waitFor();
  const exportStep=page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Export & Publish/});
  assert.equal(await exportStep.isDisabled(),true,'Export & Publish stays locked until the composition is approved');
  await page.getByRole('button',{name:'Approve composition'}).click();
  await page.getByText('Composition approved').first().waitFor();
  await page.getByRole('button',{name:'Continue to Export & Publish'}).click();
  await page.getByRole('button',{name:'Render MP4'}).waitFor();
  await page.getByRole('button',{name:'Render MP4'}).click();
  await page.getByText('Native export added. See Jobs for live status.').waitFor();
  await page.getByLabel('Export resolution').selectOption('720p');
  await page.getByRole('button',{name:'Render MP4'}).click();
  await page.getByText(/1 project export\(s\) queued or paused/).waitFor();
  await page.getByRole('button',{name:/Jobs \(1 active/}).click();
  await page.getByLabel('Filter job state').selectOption('queued');
  await page.getByRole('button',{name:'Pause before render'}).click();
  await page.getByLabel('Filter job state').selectOption('paused');
  await page.getByRole('button',{name:'Resume export'}).waitFor();
  await page.getByRole('button',{name:'Resume export'}).click();
  await page.getByLabel('Filter job state').selectOption('queued');
  await page.getByRole('button',{name:'Pause before render'}).waitFor();
  await page.getByRole('dialog',{name:'Job Queue'}).getByRole('button',{name:'Cancel',exact:true}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Series',exact:true}).click();
  await page.getByLabel('New series title').fill('The Watchers');
  await page.getByRole('button',{name:'Create series'}).click();
  await page.getByLabel('Series premise').fill('A keeper watches over the forest.');
  await page.getByRole('button',{name:'Save Bible'}).click();
  await page.getByText('Series Bible saved.').waitFor();
  await page.getByRole('button',{name:'Episodes',exact:true}).click();
  await page.getByRole('button',{name:'Create an Original series project'}).waitFor();
  assert.deepEqual(crashes,[]);
  console.log(`Browser checks passed: deferred project creation and mobile header, combined Creative Studio plan/visuals workspace, three user-facing stages with legacy four-step persistence, persisted ${sample?'MP4 playback/seek':'image preview'}, V2 independent atmosphere/rendering style and persisted image preferences without inference, notifications, queue, theme, simulated AI route and active job, edited/approved storyboard, local raster and asset approval, playable motion preview, local soundtrack and effects, non-destructive timeline history, native queue controls, Series Bible, mobile layout`);
}finally{
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
