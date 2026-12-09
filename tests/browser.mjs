import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { start } from '../app/server/index.mjs';
import { emptyVisual,newIdentity,newScene,newShot } from '../app/shared/creative-v2.ts';
import { newSequence } from '../app/shared/sequences.ts';

const dir=await mkdtemp(join(tmpdir(),'wanderer-browser-'));
let providerRequests=0,failSecondSceneOnce=false;
const fullFrame=(seconds,title)=>({...newSequence(seconds),name:title,fullFrame:true,description:`Complete full-frame illustration for ${title}.`});
const shot=(seconds,title)=>({...newShot(seconds,title),sequences:[fullFrame(seconds,title)],motionIntents:[]});
const scene=(title,seconds)=>{
  const production=newScene(seconds);
  production.objective=`Show ${title.toLowerCase()}.`;
  production.shots=[shot(seconds,title+' wide')];
  return {title,seconds,beat:`${title} begins.`,narration:'A traveler listens to the forest.',dialogue:[],characters:[],environment:'Forest',shot:'A wide cinematic view',art:'Dark illustrated forest at dusk',motion:'Leaves move in the wind',transition:'Cut',audio:'Soft wind',sourceIds:[],production};
};
const draft={schemaVersion:2,title:'Forest at Dusk',logline:'A traveler hears the forest.',storyArc:'She pauses and listens.',script:{Setup:'A traveler enters the forest.'},characters:[],
  environments:[{name:'Forest',description:'A cedar forest at dusk.',identity:newIdentity()}],props:[],artDirection:{fields:{'Art style':'Dark comic illustration'}},continuity:'Keep the cedar forest and dusk palette consistent.',scenes:[scene('The Entrance',15),scene('The Whisper',15)]};
const creativeAdapters={Codex:{catalog:async()=>[{id:'fixture-model',label:'Fixture model',reasoning:['default','low']}],
  generate:async(_route,prompt,schema)=>{providerRequests++;let result;
    if(schema.properties?.scenes&&!schema.properties.scenes.items.properties.production){
      result={title:draft.title,logline:draft.logline,storyArc:draft.storyArc,script:[{key:'Setup',value:draft.script.Setup}],characters:[],environments:draft.environments.map(({name,description})=>({name,description})),props:[],scenes:draft.scenes.map(({title,seconds,beat,narration,dialogue,characters,environment,sourceIds})=>({title,seconds,beat,narration,dialogue,characters,environment,sourceIds}))};
    }else if(schema.properties?.shots){
      const brief=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1)),s=brief.scene;
      result={objective:s.beat,emotion:'Quiet',style:[],shots:[{title:s.title+' wide',seconds:s.seconds,fields:[{key:'Objective',value:s.beat},{key:'Framing',value:'Wide view'}],characterIds:[],objectIds:[],camera:'Static',narration:s.narration,dialogue:[],states:[{at:0,description:'Complete forest view',change:'new-composition',preserve:'Same forest',visibleSubjectIds:[brief.environment[0].id],focus:'Forest',framing:'Wide view',visibleText:''}],movements:[]}]};
      if(failSecondSceneOnce&&s.title==='The Whisper'){failSecondSceneOnce=false;result.shots[0].seconds=s.seconds-Math.max(3,Math.ceil(s.seconds*0.4));}   // too far off for the automatic repair
    }else if(schema.properties?.replacements){
      const input=JSON.parse(prompt.slice(prompt.lastIndexOf('Return the requested JSON only. ')+'Return the requested JSON only. '.length));
      // Hold the mock job briefly so the browser sees the running-to-completed transition.
      await new Promise(resolve=>setTimeout(resolve,600));
      result={replacements:input.shots.some(q=>q.title.includes('empty fixture'))?[]:input.shots.flatMap(q=>q.sequences.map(s=>{
        const subjectId=s.requiredMovements[0]?.subjectId??s.repairConstraints.allowedVisibleSubjectIds[0];
        return {sequenceId:s.id,method:'frames',effect:'',actions:[],...(s.missingMovement?{existingStateAt:0,movements:[{subjectId,type:'environment-motion',visible:'The doors close',start:0,end:10,evidence:'Doors visibly close'}]}:{}),states:[{at:5,description:s.missingMovement?'The doors close across the view':'The same forest with visibly swaying branches',visibleSubjectIds:[subjectId],preserve:'Same setting and lighting'}]};
      }))};
    }else result=structuredClone(draft);
    return {result,actualModel:'fixture-model',usage:{input:210,output:300,reasoning:null}};
  }}};
const server=await start({port:0,dir,creativeAdapters});
const url=`http://127.0.0.1:${server.port}`;
const chrome=process.env.WANDERER_BROWSER;
let browser;
try {
  browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(()=>localStorage.setItem('wanderer.newVideo.config',JSON.stringify({details:{research:'disabled',fields:{'Production plan format':''}}})));
  const crashes=[];page.on('pageerror',err=>crashes.push(err.message));
  await page.goto(url);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Create Video'}).click();
  await page.getByRole('heading',{name:'New video',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Content type').inputValue(),'Original short story');
  assert.equal(await page.getByLabel('Aspect ratio').inputValue(),'16:9');
  await page.getByText('Full-frame shots',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Actions per shot',{exact:true}).count(),0,'retired action quota is not shown');
  assert.equal(await page.getByLabel('Production plan format').count(),0,'new projects cannot select the retired production mode');
  await page.getByLabel('Project title').fill('Forest at Dusk');
  await page.getByLabel('Content type').selectOption('Folklore');
  await page.getByLabel('Story idea').fill('A traveler pauses when the forest whispers.');
  await page.evaluate(async()=>{
    const response=await fetch('/api/ai/routes',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},
      body:JSON.stringify({default:{provider:'Codex',model:'fixture-model',reasoning:'low'},overrides:{}})});
    if(!response.ok)throw new Error(await response.text());
  });
  const generate=page.getByRole('button',{name:'Generate Creative Plan'});
  await generate.click();
  await page.getByRole('dialog',{name:/with AI/}).getByRole('button',{name:'Yes, use AI'}).click();
  await page.getByRole('heading',{name:'Forest at Dusk'}).waitFor();
  await page.getByRole('tab',{name:/Script Writing/}).click();
  await page.getByRole('button',{name:'Approve Script',exact:true}).waitFor();
  const review=page.getByRole('tab',{name:/Review & Approval/});
  // Review & Approval stays closed until every scene is planned.
  assert.equal(await review.isDisabled(),true);
  assert.equal(providerRequests,1,'script generation must not automatically call scene planning');
  await page.getByRole('tab',{name:/Script Writing/}).click();
  await page.getByRole('button',{name:'Approve Script',exact:true}).click();
  await page.getByRole('tab',{name:/Visual Identity/}).and(page.locator('[aria-selected="true"]')).waitFor();
  await page.getByRole('tab',{name:/Scene & Shot Planning/}).click();
  const next=page.getByRole('button',{name:'Generate Missing Scenes',exact:true});
  const allScenes=page.getByRole('button',{name:'Generate All Scenes',exact:true});
  await allScenes.waitFor();
  assert.equal(await page.getByRole('button',{name:'Generate next missing scene',exact:true}).count(),0);
  await next.waitFor();
  // Simulate an already approved project saved by a release with the old quota.
  const legacyQuotaId=await page.evaluate(async()=>Object.keys((await (await fetch('/api/state')).json()).creative)[0]);
  const legacyQuotaDb=new DatabaseSync(join(dir,'wanderer.sqlite'));
  try{
    const saved=legacyQuotaDb.prepare('SELECT config FROM creative_plans WHERE project_id=?').get(legacyQuotaId);
    const oldConfig=JSON.parse(saved.config);oldConfig.minActionsPerShot=3;
    legacyQuotaDb.prepare('UPDATE creative_plans SET config=? WHERE project_id=?').run(JSON.stringify(oldConfig),legacyQuotaId);
  }finally{legacyQuotaDb.close();}
  const oldProject=await page.evaluate(async id=>(await (await fetch('/api/state')).json()).creative[id],legacyQuotaId);
  assert.equal(oldProject.config.minActionsPerShot,undefined);
  assert.equal(oldProject.staging.scriptApproved,true,'retiring the quota must not revoke script approval');
  assert.equal(await next.isEnabled(),true);
  // Exercise a bounded batch whose first scene is saved before a later invalid result.
  failSecondSceneOnce=true;
  await allScenes.click();
  await page.getByRole('dialog',{name:/Generate all scenes & shots/}).getByRole('button',{name:'Yes, use AI'}).click();
  const failed=await page.waitForFunction(async()=>{
    const state=await (await fetch('/api/state')).json();
    const job=state.jobs.find(j=>j.process==='scene-shots'&&j.state==='failed');
    if(!job)return false;
    const creative=state.creative[job.project_id];
    return {job,creative};
  });
  const {job,creative}=await failed.jsonValue();
  const receiptDb=new DatabaseSync(join(dir,'wanderer.sqlite'),{readOnly:true});
  try{
    const receipts=receiptDb.prepare('SELECT ordinal,result,spec,prompt_hash,schema_hash,result_meta FROM creative_response_receipts WHERE job_id=? ORDER BY ordinal').all(job.id);
    assert.equal(receipts.length,2,'each individual batch answer is durable before validation');
    assert.deepEqual(receipts.map(x=>JSON.parse(x.result).shots[0].seconds),[15,9]);
    assert.ok(receipts.every(x=>x.prompt_hash.length===64&&x.schema_hash.length===64&&JSON.parse(x.result_meta).usage.input===210));
    assert.notEqual(JSON.parse(receipts[0].spec).sceneId,JSON.parse(receipts[1].spec).sceneId);
  }finally{receiptDb.close();}
  assert.equal(providerRequests,3);
  assert.equal(creative.staging.scriptApproved,true);
  assert.deepEqual(creative.staging.scenes.map(x=>x.planned),[true,false]);
  assert.equal(creative.approved,null);
  const historyCheck=await page.evaluate(async projectId=>{
    const base='/api/projects/'+projectId+'/creative/';
    const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)});if(!r.ok)throw Error(await r.text());return r.json();};
    const history=await (await fetch(base+'response-history')).json();
    const failed=history.items.find(x=>x.state==='failed'&&x.ordinal===2);
    const detail=await post('response-detail',{receipt:failed.id});
    const preview=await post('response-retention',{keep:0});
    // Explicit test-only cleanup: retain every receipt from failed batch.
    const applied=await post('response-retention',{keep:0,token:preview.token,confirm:true});
    const after=await (await fetch(base+'response-history')).json();
    return {history,detail,preview,applied,after};
  },job.project_id);
  assert.equal(historyCheck.history.total,3);
  assert.equal(JSON.parse(historyCheck.detail.result).shots[0].seconds,9);
  assert.equal(historyCheck.preview.count,1);
  assert.equal(historyCheck.applied.count,1);
  assert.equal(historyCheck.after.total,2);
  assert.ok(historyCheck.after.items.every(x=>x.state==='failed'));
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async text=>{window.__copiedResponse=text;},
  }}));
  await page.getByRole('button',{name:/^Jobs \(/}).click();
  await page.getByRole('button',{name:/^AI response history · Forest at Dusk$/}).click();
  const responseDialog=page.getByRole('dialog',{name:'AI response history'});
  const savedResponse=responseDialog.getByText('scene-shots · response 2',{exact:true}).locator('..');
  await savedResponse.getByRole('button',{name:'View original response'}).click();
  assert.equal(await savedResponse.getByLabel('Original response').inputValue(),historyCheck.detail.result);
  await savedResponse.getByRole('button',{name:'Copy JSON'}).click();
  await savedResponse.getByRole('status').getByText('Copied to clipboard.').waitFor();
  assert.equal(await page.evaluate(()=>window.__copiedResponse),historyCheck.detail.result);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async()=>{throw Error('Clipboard denied');},
  }}));
  await savedResponse.getByRole('button',{name:'Copy JSON'}).click();
  await savedResponse.getByRole('status').getByText('Could not copy. Select and copy the response below.').waitFor();
  assert.equal(providerRequests,3,'copying a saved response must not call AI');
  await responseDialog.getByRole('button',{name:'Close',exact:true}).last().click();
  const recovered=await page.evaluate(async id=>{
    const post=async(path,body)=>{
      const res=await fetch('/api/jobs/'+id+'/'+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw new Error(JSON.stringify(data));return data;
    };
    const preview=await post('creative-recover-preview',{});
    if(!preview.issues?.length||!preview.candidate)throw new Error('Expected saved failed scene result');
    const candidate=preview.candidate;
    candidate.shots[0].seconds=15;
    const corrected=await post('creative-recover-preview',{candidate});
    if(corrected.issues.length||!corrected.token)throw new Error(JSON.stringify(corrected));
    return post('creative-recover',{candidate,token:corrected.token});
  },job.id);
  assert.equal(recovered.staging.complete,true);
  assert.deepEqual(recovered.draft.scenes[0],creative.draft.scenes[0]);
  assert.equal(providerRequests,3,'recovery must not call the AI provider');
  await page.getByRole('heading',{name:'Generate Scenes & Shots',exact:true}).locator('..').getByText('2 of 2 scenes planned').waitFor();
  const progression=page.locator('[aria-label="Full-frame visual progression"]:visible');
  await progression.waitFor();
  await progression.getByLabel('Complete composition').waitFor();
  assert.equal(await page.getByText('No actions planned',{exact:true}).count(),0);
  assert.equal(await next.isEnabled(),false);
  assert.equal(await allScenes.isEnabled(),true,'all scenes can be explicitly regenerated');
  const reuse=await page.evaluate(async projectId=>{
    const state=await (await fetch('/api/state')).json(),creative=state.creative[projectId];
    const res=await fetch('/api/projects/'+projectId+'/creative/generate',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify({version:creative.version,stage:'scene-shots',sceneId:creative.staging.scenes[0].id,reuseSaved:true})});
    if(!res.ok)throw new Error(await res.text());return res.json();
  },job.project_id);
  assert.equal(reuse.cached,true);
  assert.equal(providerRequests,3,'compatible staged cache reuse must not dispatch another provider request');
  await page.getByRole('heading',{name:'Generate Scenes & Shots',exact:true}).locator('..').getByText('2 of 2 scenes planned').waitFor();
  await review.click();
  await page.getByText('Project production estimates & totals',{exact:true}).click();
  await page.getByRole('region',{name:'Production readiness'}).getByText('30s · 2 scenes · 2 shots',{exact:true}).waitFor();
  const sceneReview=page.getByRole('region',{name:'Scene review: The Entrance',exact:true});
  await sceneReview.getByText('1 shot',{exact:true}).waitFor();
  await sceneReview.getByText('1 planned image',{exact:true}).waitFor();
  await sceneReview.getByText('Shots, artwork, motion & audio · 1',{exact:true}).click();
  await sceneReview.getByText('Shot 1 · The Entrance wide',{exact:true}).waitFor();
  await sceneReview.getByText('Still artwork',{exact:true}).click();
  await sceneReview.getByText('Complete forest view',{exact:true}).waitFor();
  assert.equal(providerRequests,3,'reviewing scene production details must not dispatch AI');
  await page.getByRole('button',{name:'Approve plan',exact:true}).click();
  await page.getByText('Plan approved. Scenes are available in Visuals & Animation.').waitFor();
  assert.equal(providerRequests,3);
  await page.getByRole('button',{name:'Continue to Visuals'}).click();
  await page.getByText('Sequence artwork',{exact:false}).first().waitFor().catch(()=>{});
  await page.getByRole('navigation',{name:'Production steps'}).getByRole('button',{name:/Visuals & Animation/}).waitFor();
  const legacyId=await page.evaluate(async()=>{
    const state=await (await fetch('/api/state')).json();
    const config=structuredClone(Object.values(state.creative)[0].config);
    delete config.details.fields['Production plan format'];
    const response=await fetch('/api/projects',{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},
      body:JSON.stringify({title:'Archived legacy fixture',kind:'Folklore',format:'16:9',config})});
    if(!response.ok)throw new Error(await response.text());return (await response.json()).id;
  });
  // Simulate a project created by the archived application; public creation no
  // longer permits selecting its production format.
  const legacyDb=new DatabaseSync(join(dir,'wanderer.sqlite'));
  try{
    const row=legacyDb.prepare('SELECT config FROM creative_plans WHERE project_id=?').get(legacyId);
    const config=JSON.parse(row.config);delete config.details.fields['Production plan format'];
    legacyDb.prepare('UPDATE creative_plans SET config=? WHERE project_id=?').run(JSON.stringify(config),legacyId);
  }finally{legacyDb.close();}
  const archivedState=await fetch(url+'/api/state').then(r=>r.json());
  assert.equal(archivedState.creative[legacyId].config.details.fields['Production plan format'],undefined,
    'fixture should represent an old project without the sequence format marker');
  await page.goto(url+'#project='+legacyId);
  await page.reload(); // Hash-only navigation would keep React's pre-migration state in memory.
  await page.getByRole('status',{name:'Archived legacy project'}).getByRole('heading',{name:'Archived production format'}).waitFor();
  assert.deepEqual(crashes,[]);
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mobile.goto(url+'#create-video');
  await mobile.getByRole('heading',{name:'New video',exact:true}).waitFor();
  await mobile.getByText('Full-frame shots',{exact:true}).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
  // Exercise the real repair UI on a phone viewport without generating a plan or images.
  const request=async(path,body)=>{
    const response=await fetch(url+'/api'+path,body===undefined?undefined:{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(body)});
    const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value;
  };
  const state=await request('/state');
  const config=structuredClone(Object.values(state.creative).find(c=>c.approved).config);
  // A warnings-only full-frame project must reveal proposals without a manual rescan.
  const warningProject=await request('/projects',{title:'Warning-only motion repair',kind:'Folklore',format:'16:9',premise:draft.logline,config});
  const warningBase='/projects/'+warningProject.id+'/creative/';
  const warningDraft=structuredClone(recovered.draft);
  delete warningDraft.stagedPlanning;
  warningDraft.title='Warning-only motion repair';
  const envId=warningDraft.environments[0].identity.id;
  for(const s of warningDraft.scenes){
    const q=s.production.shots[0],seq=q.sequences.find(x=>x.fullFrame);
    q.motionIntents=[{id:'intent-'+q.id,subjectId:envId,type:'environment-motion',visible:'The branches sway in the wind',start:0,end:10,evidence:'Forest movement',importance:'required',actionIds:[],sequenceIds:[seq.id],coverage:'unresolved',reason:''}];
  }
  const savedWarning=await request(warningBase+'draft',{version:(await request('/state')).creative[warningProject.id].version,draft:warningDraft});
  await page.goto(url+'#project='+warningProject.id);await page.reload();
  await page.getByRole('tab',{name:/Review & Approval/}).click();
  const motionPanel=page.getByRole('region',{name:'Motion planning review'});
  await motionPanel.waitFor();
  await page.getByText('No blocking issues',{exact:true}).waitFor();
  assert.equal(await motionPanel.getByRole('button',{name:'Preview safe local repairs (0)',exact:true}).count(),0);
  await motionPanel.getByText(/No safe automatic fixes available/).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:/Select .* for repair/}).count(),0,'selection hidden by default');
  // Nested warning and asset rows must not inherit the scene timeline grid.
  const sceneFinding=page.getByRole('region',{name:'Scene review: The Entrance',exact:true}).locator('.ready-issue.warning').first();
  await sceneFinding.waitFor();
  await sceneFinding.getByText('Needs attention · Warning',{exact:true}).waitFor();
  await page.getByText(/production concerns? needs? attention/).waitFor();
  const warningStyle=await sceneFinding.evaluate(row=>{
    const style=getComputedStyle(row), label=getComputedStyle(row.querySelector('.ready-warning-label'));
    return {border:style.borderLeftColor,background:style.backgroundColor,label:label.color,weight:Number(label.fontWeight)};
  });
  assert.equal(warningStyle.border,warningStyle.label,'warning uses the attention accent');
  assert.ok(warningStyle.weight>=700&&warningStyle.background!=='rgba(0, 0, 0, 0)','warning label and card stand out');
  const checkWarningLayout=()=>sceneFinding.evaluate(row=>{
    const actions=row.querySelector('.ready-issue-actions'),text=row.querySelector('.ready-issue-text');
    const bounds=row.getBoundingClientRect(),area=actions.getBoundingClientRect(),message=text.getBoundingClientRect();
    const buttons=[...actions.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,width:r.width};});
    return {display:getComputedStyle(row).display,connector:getComputedStyle(row,'::before').content,rowWidth:bounds.width,actionWidth:area.width,messageBottom:message.bottom,actionTop:area.top,buttons,contained:buttons.every(b=>b.left>=bounds.left-1&&b.right<=bounds.right+1),overflow:row.scrollWidth>row.clientWidth+1};
  });
  const desktopFinding=await checkWarningLayout();
  assert.equal(desktopFinding.display,'flex');
  assert.equal(desktopFinding.connector,'none');
  assert.ok(desktopFinding.actionWidth>desktopFinding.rowWidth*.8&&desktopFinding.actionTop>=desktopFinding.messageBottom-1,JSON.stringify(desktopFinding));
  assert.ok(desktopFinding.buttons.length>=2&&desktopFinding.buttons.every(b=>Math.abs(b.top-desktopFinding.buttons[0].top)<2),JSON.stringify(desktopFinding));
  await page.setViewportSize({width:390,height:844});
  const phoneFinding=await checkWarningLayout();
  assert.equal(phoneFinding.display,'flex');
  assert.ok(phoneFinding.actionWidth>phoneFinding.rowWidth*.7&&phoneFinding.contained&&!phoneFinding.overflow,JSON.stringify(phoneFinding));
  await page.setViewportSize({width:1440,height:900});
  await motionPanel.getByRole('button',{name:'Batch repair mode',exact:true}).click();
  await page.getByRole('checkbox',{name:/Select .* for repair/}).first().waitFor();
  const select=motionPanel.getByRole('button',{name:'Select all eligible',exact:true});
  await select.waitFor();await select.click();
  await motionPanel.getByRole('button',{name:'Request AI repair proposals (2)',exact:true}).click();
  await page.getByRole('dialog',{name:'Request a repair proposal?'}).getByRole('button',{name:'Yes, use AI'}).click();
  const approveTwo=page.getByRole('button',{name:'Approve all AI proposals (2)',exact:true});
  await approveTwo.waitFor({timeout:30000});
  assert.equal(await approveTwo.isEnabled(),true);
  assert.equal(providerRequests,4,'loading proposals did not call the provider again');
  assert.equal((await request('/state')).creative[warningProject.id].version,savedWarning.version,'proposal does not mutate saved draft');
  // Reload and approve one proposal: the remaining one must stay visible.
  await page.reload();await page.getByRole('tab',{name:/Review & Approval/}).click();
  await approveTwo.waitFor();
  const issueScene=page.getByRole('region',{name:'Scene review: The Entrance',exact:true});
  await issueScene.getByText('Warnings · 1',{exact:true}).waitFor();
  await issueScene.getByRole('button',{name:'Approve',exact:true}).click();
  const approveOne=page.getByRole('button',{name:'Approve all AI proposals (1)',exact:true});
  await approveOne.waitFor();
  await approveOne.click();
  await page.getByText('All proposed changes approved. Artwork and playback still need verification.',{exact:true}).waitFor();
  assert.equal(providerRequests,4);
  assert.equal((await request('/state')).creative[warningProject.id].version,savedWarning.version+2);
  assert.deepEqual(crashes,[]);
  // Missing-movement warning opens only the AI confirmation directly from Review.
  const missingProject=await request('/projects',{title:'Missing movement dialog fixture',kind:'Folklore',format:'16:9',premise:draft.logline,config});
  const missingBase='/projects/'+missingProject.id+'/creative/';
  const missingDraft=structuredClone(recovered.draft);
  delete missingDraft.stagedPlanning;
  missingDraft.title='Missing movement dialog fixture';
  const missingShot=missingDraft.scenes[0].production.shots[0];
  missingShot.title='Doors shut';
  missingShot.motionIntents=[];
  const missingSaved=await request(missingBase+'draft',{version:(await request('/state')).creative[missingProject.id].version,draft:missingDraft});
  await page.goto(url+'#project='+missingProject.id);await page.reload();
  await page.getByRole('tab',{name:/Review & Approval/}).click();
  const missingRow=page.getByRole('region',{name:'Scene review: The Entrance',exact:true});
  const generateMissing=missingRow.getByRole('button',{name:'Generate missing movement with AI',exact:true});
  await generateMissing.click();
  const confirmMissing=page.getByRole('dialog',{name:'Generate missing movement with AI?',exact:true});
  await confirmMissing.waitFor();
  assert.equal(await page.getByRole('dialog',{name:'Shot repair',exact:true}).count(),0,'no intermediate scope dialog');
  assert.equal(await page.locator('dialog[open]').count(),1,'one confirmation only');
  await confirmMissing.getByText(/Doors shut/).waitFor();
  assert.equal(providerRequests,4,'opening the confirmation does not spend tokens');
  await confirmMissing.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.textContent?.includes('Generate missing movement with AI'));
  assert.equal((await request('/state')).creative[missingProject.id].version,missingSaved.version);
  assert.equal(providerRequests,4,'cancelling the proposal does not call AI');
  await generateMissing.click();
  await confirmMissing.waitFor();
  await confirmMissing.getByRole('button',{name:'Yes, use AI',exact:true}).click();
  await missingRow.getByRole('button',{name:'Approve',exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('dialog[open]').count(),0,'completed proposals appear inline, not in a second popup');
  assert.equal(providerRequests,5,'one explicitly confirmed repair request');
  assert.equal((await request('/state')).creative[missingProject.id].version,missingSaved.version,'proposal requires separate approval');
  await missingRow.getByRole('button',{name:'Review proposal · No AI',exact:true}).click();
  await page.getByRole('dialog',{name:'Repair results',exact:true}).waitFor();
  assert.equal(providerRequests,5,'opening saved proposals does not spend tokens');
  await page.getByRole('dialog',{name:'Repair results',exact:true}).getByRole('button',{name:'Close repair',exact:true}).click();
  // An empty provider response is not a successful proposal. Inspect it
  // without opening an AI confirmation or incrementing provider requests.
  const emptyProject=await request('/projects',{title:'Empty replacement fixture',kind:'Folklore',format:'16:9',premise:draft.logline,config});
  const emptyBase='/projects/'+emptyProject.id+'/creative/';
  const emptyDraft=structuredClone(missingDraft);emptyDraft.title='Empty replacement fixture';
  emptyDraft.scenes[0].production.shots[0].title='Doors shut — empty fixture';
  const emptySaved=await request(emptyBase+'draft',{version:(await request('/state')).creative[emptyProject.id].version,draft:emptyDraft});
  await page.goto(url+'#project='+emptyProject.id);await page.reload();
  await page.getByRole('tab',{name:/Review & Approval/}).click();
  const emptyRow=page.getByRole('region',{name:'Scene review: The Entrance',exact:true});
  await emptyRow.getByRole('button',{name:'Generate missing movement with AI',exact:true}).click();
  await page.getByRole('dialog',{name:'Generate missing movement with AI?',exact:true}).getByRole('button',{name:'Yes, use AI',exact:true}).click();
  await emptyRow.getByText(/No proposal returned — draft unchanged/).waitFor({timeout:30000});
  assert.equal(providerRequests,6);
  assert.equal((await request('/state')).creative[emptyProject.id].version,emptySaved.version);
  await emptyRow.getByRole('button',{name:'View failed response · No AI',exact:true}).click();
  const failedRepairDialog=page.getByRole('dialog',{name:'Repair results',exact:true});
  await failedRepairDialog.waitFor();
  await failedRepairDialog.getByText(/provider returned no replacement/i).waitFor();
  assert.equal(await page.getByRole('button',{name:'Yes, use AI',exact:true}).count(),0);
  assert.equal(providerRequests,6,'viewing failure never calls the provider');
  await failedRepairDialog.getByRole('button',{name:'Close repair',exact:true}).click();
  await emptyRow.getByRole('button',{name:'Retry with AI',exact:true}).click();
  const retry=page.getByRole('dialog',{name:'Retry rejected repair for this shot?',exact:true});
  await retry.waitFor();
  await retry.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(providerRequests,6,'cancelling retry never calls the provider');
  const repairProject=await request('/projects',{title:'Mobile timing repair fixture',kind:'Folklore',format:'9:16',premise:draft.logline,config});
  const repairBase='/projects/'+repairProject.id+'/creative/';
  const repairVersion=(await request('/state')).creative[repairProject.id].version;
  const repairDraft=structuredClone(draft);
  repairDraft.title='Mobile timing repair fixture';
  for(const scene of repairDraft.scenes){
    const q=scene.production.shots[0];
    Object.assign(q.sequences[0],{kind:'background',fullFrame:true,method:'frames',frameHint:2,poses:['0s - Forest is still',q.seconds+'s - Leaves move']});
  }
  const initialRepair=await request(repairBase+'draft',{version:repairVersion,draft:repairDraft});
  await mobile.goto(url+'#project='+repairProject.id);await mobile.reload();
  await mobile.getByRole('tab',{name:/Scene & Shot Planning/}).click();
  await mobile.locator('[aria-label="Full-frame visual progression"]:visible').getByRole('textbox',{name:/^Visual state 1/}).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
  await mobile.getByRole('tab',{name:/Review & Approval/}).click();
  const all=mobile.getByRole('button',{name:/Fix All Blockers \(2 safe\)/});
  await all.waitFor();assert.equal(await all.isEnabled(),true);
  const approve=mobile.getByRole('button',{name:'Approve & Continue to Visuals',exact:true});
  assert.equal(await approve.isEnabled(),false);
  await all.click();
  let dialog=mobile.getByRole('dialog',{name:'Fix All Blockers',exact:true});
  await dialog.waitFor();
  const fit=await dialog.evaluate(el=>({width:el.getBoundingClientRect().width,viewport:window.innerWidth,scroll:el.scrollWidth,client:el.clientWidth}));
  assert.ok(fit.width<=fit.viewport&&fit.scroll<=fit.client+1,JSON.stringify(fit));
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal((await request('/state')).creative[repairProject.id].version,initialRepair.version);
  await all.click();await dialog.waitFor();
  await dialog.getByRole('checkbox').nth(2).uncheck();
  assert.equal(await dialog.getByRole('checkbox').first().evaluate(el=>el.indeterminate),true);
  await dialog.getByRole('button',{name:'Apply 1 safe fixes',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await mobile.getByRole('status').filter({hasText:'Resolved 1 of 2 blockers; 1 remain.'}).waitFor();
  const partial=(await request('/state')).creative[repairProject.id];
  assert.equal(partial.approved,null);
  assert.equal(partial.version,initialRepair.version+1);
  assert.equal(partial.draft.scenes[0].production.shots[0].sequences[0].poses[1],'14.5s - Leaves move');
  assert.equal(partial.draft.scenes[1].production.shots[0].sequences[0].poses[1],'15s - Leaves move');
  assert.equal(await approve.isEnabled(),false);
  await mobile.getByRole('button',{name:/Fix All Blockers \(1 safe\)/}).click();
  await dialog.waitFor();
  await dialog.getByRole('button',{name:'Apply 1 safe fixes',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await mobile.getByRole('status').filter({hasText:'Resolved 1 of 1 blockers; 0 remain.'}).waitFor();
  const repaired=(await request('/state')).creative[repairProject.id];
  assert.equal(repaired.approved,null);
  assert.equal(repaired.version,initialRepair.version+2);
  for(const scene of repaired.draft.scenes)assert.equal(scene.production.shots[0].sequences[0].poses[1],'14.5s - Leaves move');
  await approve.waitFor();assert.equal(await approve.isEnabled(),true);
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.equal(providerRequests,6,'local repair UI made no additional AI requests');
  console.log('Browser checks passed: legacy isolation, full-frame approval, mobile layout and reviewed partial local repairs with explicit approval.');
}finally{
  await browser?.close();
  await server.close();
  await rm(dir,{recursive:true,force:true});
}
