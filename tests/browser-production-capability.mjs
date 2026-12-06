import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {configDefault} from '../app/server/creative/schema.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {app} from './helpers/imagegen-fixtures.mjs';

for(const [width,format] of [[390,'9:16'],[1440,'16:9']])test('reviewed visual coverage repair on '+format,async t=>{
  const f=await app(t),draft=forestPlan(),shot=draft.scenes[0].production.shots[0];
  shot.fields.Background='A forest clearing';
  shot.sequences=shot.sequences.filter(s=>s.kind!=='background');
  const next=draft.scenes[0].production.shots[1];
  next.fields.Background='An unrelated river bank';
  next.sequences=next.sequences.filter(s=>s.kind!=='background');
  const p=await f.post('/projects',{title:'Repair fixture',kind:'Folklore',format,premise:draft.logline}),id=p.body.id;
  const base='/projects/'+id+'/creative/';
  const config=await f.post(base+'config',{version:0,config:{...configDefault,duration:draft.scenes.reduce((sum,s)=>sum+s.seconds,0),details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await f.post(base+'draft',{version:config.body.version,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(f.url()+'/#project='+id);
  await page.getByRole('tab',{name:/Scene & Shot Planning/i}).click();
  const sceneWarning=page.locator('.scene-block-row').filter({hasText:'Add a complete shot image or background sequence covering the entire shot.'}).first();
  await sceneWarning.getByText('Scene 1 · Shot 1',{exact:true}).waitFor();
  assert.equal(await sceneWarning.getByRole('button',{name:'Show shot'}).count(),1);
  const plan=page.getByRole('region',{name:'Shot production plan'}).filter({visible:true});
  await page.locator('.shot-card:visible details.advanced-shot > summary').click();
  await plan.getByRole('heading',{name:'What happens in this shot'}).waitFor();
  await plan.getByRole('button',{name:'Edit',exact:true}).first().click();
  assert.equal(await plan.locator('details.action-plan-editor[open]').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await sceneWarning.getByRole('button',{name:'Repair',exact:true}).click();
  assert.equal(await page.getByRole('tab',{name:/Scene & Shot Planning/i}).getAttribute('aria-selected'),'true');
  const repair=page.getByRole('dialog',{name:'Shot repair'});
  await repair.getByText(/A forest clearing/).waitFor();
  assert.equal(await repair.getByText(/An unrelated river bank/).count(),0);
  assert.equal(await repair.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)),true);
  await page.keyboard.press('Escape');
  await repair.waitFor({state:'hidden'});
  await sceneWarning.getByRole('button',{name:'Repair',exact:true}).and(page.locator(':focus')).waitFor();
  await sceneWarning.getByRole('button',{name:'Repair',exact:true}).click();
  await repair.getByText(/A forest clearing/).waitFor();
  assert.equal((await f.state()).creative[id].version,saved.body.version);
  const approve=repair.getByRole('button',{name:'Approve visual coverage repair'});
  const endpoint='**/creative/production-repair';
  await page.route(endpoint,r=>r.fulfill({status:409,json:{error:'Background approval could not save.'}}),{times:1});
  await approve.click();
  await repair.getByRole('alert').filter({hasText:'Background approval could not save.'}).waitFor();
  assert.equal((await f.state()).creative[id].version,saved.body.version);
  await approve.click();
  await repair.waitFor({state:'hidden'});
  await page.getByRole('tab',{name:/Scene & Shot Planning/i}).and(page.locator(':focus')).waitFor();
  const applied=(await f.state()).creative[id];
  assert.equal(applied.version,saved.body.version+1);
  assert.equal(applied.approved,null);
  assert.equal(applied.draft.scenes[0].production.shots[0].sequences[0].kind,'background');
  assert.equal(applied.draft.scenes[0].production.shots[0].sequences[0].fullFrame,false);
  assert.deepEqual(applied.draft.scenes[0].production.shots[1],saved.body.draft.scenes[0].production.shots[1]);
  assert.equal(await page.getByRole('tab',{name:/Scene & Shot Planning/i}).getAttribute('aria-selected'),'true');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test('mobile motion repair closes before confirmation and results open separately',async t=>{
  const f=await app(t),draft=forestPlan({withActions:true}),shot=draft.scenes[0].production.shots[0];
  const seq=shot.sequences.find(s=>s.kind==='character');
  seq.method='rig';
  seq.actions[0].productionMethod='rig';
  const p=await f.post('/projects',{title:'Motion repair fixture',kind:'Folklore',format:'9:16',premise:draft.logline}),id=p.body.id;
  const base='/projects/'+id+'/creative/';
  const config=await f.post(base+'config',{version:0,config:{...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await f.post(base+'draft',{version:config.body.version,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const route={provider:'Codex',model:'fixture',reasoning:'default'};
  let starts=0;
  await page.route('**/creative/scoped-production-repair',async request=>{
    const body=request.request().postDataJSON();
    if(body.operation==='start'){
      assert.equal(body.confirm,true);
      assert.deepEqual(body.shotIds,[shot.id]);
      starts++;
      return request.fulfill({status:202,json:{id:'fake-job'}});
    }
    assert.equal(body.operation,'review');
    return request.fulfill({json:{version:saved.body.version,route,candidates:[{id:shot.id,title:shot.title,sequences:[{id:seq.id,name:seq.name,method:'rig'}]}],
      attempt:starts?{jobId:'fake-job',proposal:[],results:[{sequenceId:seq.id,index:0,title:seq.name,method:'frames',effect:'',usable:false,reason:'Timing does not match',
        actions:[{id:'a',type:'walk',states:[{at:0,description:'Left heel lands',prompt:''}]}]}]}:null}});
  });
  await page.goto(f.url()+'/#project='+id);
  await page.getByRole('tab',{name:/Scene & Shot Planning/i}).click();
  const row=page.locator('.scene-block-row').filter({hasText:/uses rig motion/}).first();
  const repairButton=row.getByRole('button',{name:'Repair',exact:true});
  const resultsButton=row.getByRole('button',{name:'Repair results',exact:true});
  const popup=page.getByRole('dialog',{name:'Shot repair'});
  const confirm=page.getByRole('dialog',{name:'Request a repair proposal for this shot?'});
  const openConfirm=async()=>{
    await repairButton.click();
    await popup.getByRole('button',{name:'Request repair proposal'}).click();
    await confirm.waitFor();
    await popup.waitFor({state:'hidden'});
    assert.equal(await page.locator('dialog[open]').count(),1);
  };
  await openConfirm();
  await confirm.getByRole('button',{name:'Cancel',exact:true}).click();
  await confirm.waitFor({state:'hidden'});
  await repairButton.and(page.locator(':focus')).waitFor();
  assert.equal(starts,0);
  await openConfirm();
  await confirm.getByRole('button',{name:'Yes, use AI'}).click();
  await confirm.waitFor({state:'hidden'});
  await page.getByText(/Repair requested. Check Jobs/).first().waitFor();
  assert.equal(starts,1);
  assert.equal(await page.locator('dialog[open]').count(),0);
  await resultsButton.click();
  const results=page.getByRole('dialog',{name:'Repair results'});
  await results.getByText(/Left heel lands/).waitFor();
  assert.equal(await results.getByRole('button',{name:/approve|request repair/i}).count(),0);
  assert.equal(await page.locator('dialog[open]').count(),1);
  await page.keyboard.press('Escape');
  await resultsButton.and(page.locator(':focus')).waitFor();
  assert.equal(starts,1);
  assert.equal((await f.state()).creative[id].version,saved.body.version);
});

test('bulk repair skips prior unusable shots and bulk approval applies only reviewed usable results',async t=>{
  const f=await app(t),draft=forestPlan({withActions:true}),[wide,close]=draft.scenes[0].production.shots;
  const first=wide.sequences.find(s=>s.kind==='character'),second=close.sequences.find(s=>s.kind==='character');
  first.method='rig';first.actions[0].productionMethod='rig';
  Object.assign(second,{method:'rig',actionSchemaVersion:1,actionCycle:structuredClone(first.actionCycle),actions:[{...structuredClone(first.actions[0]),id:'bulk-close-gait'}]});
  wide.fields.Background='A clearing';
  wide.sequences=wide.sequences.filter(s=>s.kind!=='background');
  const id=(await f.post('/projects',{title:'Bulk repair fixture',kind:'Folklore',format:'9:16',premise:draft.logline})).body.id;
  const base='/projects/'+id+'/creative/';
  const config=await f.post(base+'config',{version:0,config:{...configDefault,duration:8,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await f.post(base+'draft',{version:config.body.version,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const browser=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const route={provider:'Codex',model:'fixture',reasoning:'default'};
  const rejected={sequenceId:first.id,index:0,title:first.name,method:'frames',effect:'',usable:false,reason:'Timing did not match',actions:[]};
  const usable={sequenceId:second.id,index:1,title:second.name,method:'frames',effect:'',usable:true,actions:[]};
  let starts=0, approvals=0;
  await page.route('**/creative/scoped-production-repair',async request=>{
    const body=request.request().postDataJSON();
    if(body.operation==='start'){
      assert.equal(body.confirm,true);assert.deepEqual(body.shotIds,[close.id]);starts++;
      return request.fulfill({status:202,json:{id:'new-batch'}});
    }
    if(body.operation==='apply'){
      assert.equal(body.confirm,true);assert.equal(body.jobId,'new-batch');assert.equal(body.sequenceId,undefined);approvals++;
      const after=structuredClone(saved.body.draft);
      const next=after.scenes[0].production.shots[1].sequences.find(s=>s.id===second.id);
      next.method='frames';next.actions[0].productionMethod='frames';
      const updated=await f.post(base+'draft',{version:body.version,draft:after});
      assert.equal(updated.status,200,JSON.stringify(updated.body));
      return request.fulfill({json:updated.body});
    }
    const candidates=[[wide,first],[close,second]].map(([shot,seq])=>({id:shot.id,title:shot.title,scene:draft.scenes[0].title,sequences:[{id:seq.id,name:seq.name,method:'rig'}]}));
    return request.fulfill({json:{version:body.version,route,candidates,
      attempt:starts?{jobId:'new-batch',proposal:[{sequenceId:second.id,title:second.name,from:'rig',to:'frames',before:'',after:'',actions:[]}],results:[rejected,usable]}:
        {jobId:'prior',proposal:[],results:[rejected]}}});
  });
  await page.goto(f.url()+'/#project='+id);
  await page.getByRole('tab',{name:/Scene & Shot Planning/i}).click();
  await page.getByRole('button',{name:'Repair all',exact:true}).click();
  const repair=page.getByRole('dialog',{name:'Repair all',exact:true});
  await repair.getByText(/1 safe visual coverage repair/).waitFor();
  await repair.getByText(/1 shot in this batch/).waitFor();
  assert.equal(starts,0);
  await repair.getByRole('button',{name:'Request repair proposals'}).click();
  await repair.waitFor({state:'hidden'});
  const confirm=page.getByRole('dialog',{name:'Request repair proposals for these shots?'});
  await confirm.getByRole('button',{name:'Yes, use AI'}).click();
  await confirm.waitFor({state:'hidden'});
  await page.getByText(/Repair requested. Check Jobs/).first().waitFor();
  await page.getByRole('button',{name:'Approve all',exact:true}).click();
  const approve=page.getByRole('dialog',{name:'Approve all',exact:true});
  await approve.getByText('Not usable · Cannot approve',{exact:true}).waitFor();
  assert.equal(await approve.getByRole('button',{name:'Approve',exact:true}).count(),1);
  await approve.getByRole('button',{name:'Approve all usable (2)',exact:true}).click();
  await approve.waitFor({state:'hidden'});
  const after=(await f.state()).creative[id];
  assert.equal(after.version,saved.body.version+2);
  assert.equal(after.draft.scenes[0].production.shots[0].sequences.find(s=>s.id===first.id).method,'rig');
  assert.equal(after.draft.scenes[0].production.shots[0].sequences[0].kind,'background');
  assert.equal(after.draft.scenes[0].production.shots[1].sequences.find(s=>s.id===second.id).method,'frames');
  assert.equal(starts,1);assert.equal(approvals,1);
});
