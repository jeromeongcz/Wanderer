/** End-to-end local app benchmark. The ComfyUI transport fixture serves authored art, not diffusion. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {writeFile,mkdir,mkdtemp,rm,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {forestPlan} from './plan.mjs';
import {app,mockComfy,until,job} from '../../tests/helpers/imagegen-fixtures.mjs';
import {configDefault} from '../../app/server/creative/schema.mjs';
import {probe} from '../../app/server/export/native.mjs';

const target=process.env.WANDERER_SEQUENCE_OUTPUT;
const edited=process.env.WANDERER_SEQUENCE_EDITED==='1';
test('60-second local sequence app path: prepared art via fixture, real local narration, full native HyperFrames export',async t=>{
  const assets=await mkdtemp(join(tmpdir(),'wanderer-v3-art-'));
  t.after(()=>rm(assets,{recursive:true,force:true}));
  const prepared=spawnSync('python',['benchmarks/sequence-v3/prepare.py',assets],{stdio:'inherit'});
  assert.equal(prepared.status,0);
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock});
  const poseLabels=['left heel contact','left weight drops','right foot passes','left heel lifts','right heel contact','right weight drops','left foot passes','right heel lifts'];
  mock.state.makeImage=(width,height,n)=>{
    const workflow=[...mock.state.jobs.values()].find(x=>x.number===n).workflow;
    const text=workflow[2].inputs.text;
    const pose=poseLabels.findIndex(x=>text.includes(x));
    const input=pose>=0?'walk-'+pose+'.png':text.includes('tree-line')?'mid.png':text.includes('foliage')?'front.png':'distance.jpg';
    const r=spawnSync('python',['-c',
      'from PIL import Image; import sys; i=Image.open(sys.argv[1]); p=sys.argv[4]; i=Image.alpha_composite(i.convert("RGBA"),Image.open(p).convert("RGBA")) if p else i; i.resize((int(sys.argv[2]),int(sys.argv[3])),Image.Resampling.LANCZOS).save(sys.stdout.buffer,format="PNG")',
      join(assets,input),String(width),String(height),pose>=0?join(assets,'lantern-'+pose+'.png'):''],{maxBuffer:8*1024*1024});
    assert.equal(r.status,0,String(r.stderr));return r.stdout;
  };
  const plan=forestPlan({minutes:true,withActions:true});
  const titles=['The tree line','The old path','Through the fog','The distant glow','Wind among cedars','Beyond the forest'];
  const lines=[
    ['The forest grew quiet as the traveler followed the last light.','Then the trees seemed to lean closer.'],
    ['The old trail vanished under a carpet of cedar needles.','The lantern swung, but its flame held.'],
    ['Mist crossed the path in long, pale ribbons.','The traveler listened and kept walking.'],
    ['A faint glow flickered between the trunks ahead.','It was too steady to be fireflies.'],
    ['A cold wind stirred the branches overhead.','For a moment, the forest felt alive.'],
    ['The last trees parted and the sky opened.','Behind the traveler, the forest fell silent.']
  ];
  plan.title='Forest Journey: The Last Light';
  for(const [i,s] of plan.scenes.entries()){
    s.title=titles[i];s.narration=lines[i].join(' ');
    for(const [j,q] of s.production.shots.entries()){
      q.sequences=q.sequences.filter(seq=>seq.method!=='layered');
      const voice=q.sequences.find(seq=>seq.kind==='narration');
      voice.description=lines[i][j];voice.start=.15;
      q.fields.Narration=voice.description;
      if(i===4)q.sequences.find(x=>x.kind==='environment').action='wind';
      if(i===2&&j===0)q.fields.Transition='Dip to black';
      if(j===1)q.sequences.find(x=>x.kind==='camera').action='close-up tracking push-in';
      const ambience={...voice,id:q.id+'-ambience',name:'Forest ambience',kind:'ambience',track:'ambience',description:'quiet wind in the forest',start:0};
      q.sequences.push(ambience);
    }
  }
  const created=await f.post('/projects',{title:plan.title,kind:'Folklore',format:'16:9',premise:plan.logline});assert.equal(created.status,201);
  const base='/projects/'+created.body.id;
  const cfg={...configDefault,duration:60,quality:'Cinematic',generation:{characterConsistency:false,environmentConsistency:false},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const configured=await f.post(base+'/creative/config',{version:0,config:cfg});assert.equal(configured.status,200,JSON.stringify(configured.body));
  const saved=await f.post(base+'/creative/draft',{version:configured.body.version,draft:plan});assert.equal(saved.status,200,JSON.stringify(saved.body));
  const approved=await f.post(base+'/creative/approve',{version:saved.body.version,continue:true});assert.equal(approved.status,200,JSON.stringify(approved.body));
  const opts={sceneId:null,resolution:'720p',fps:24,quality:'draft',captions:'embedded',transition:'Cut'};
  const post=async(path,data,status=200)=>{const r=await f.post(base+path,data);assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  await post('/export',opts,409);
  const start=performance.now();
  async function run(path,data){
    const x=await post(path,data,202);
    await until(async()=>{
      const j=await job(f,x.id);
      if(j&&['failed','cancelled','interrupted'].includes(j.state))assert.fail(JSON.stringify(j));
      return j?.state==='completed';
    },path+' timed out',240_000);
    return x.id;
  }
  await run('/sequences',{confirm:true});
  const imagerySeconds=(performance.now()-start)/1000;
  await run('/sequences/prepare',{});
  await post('/sequences/approve-frames',{});
  await run('/sequences/audio',{});
  const sheet=(await f.get(base+'/sequences')).body;
  assert.equal(sheet.shots.length,12);assert.ok(sheet.approvals.shots.every(x=>x.ready),JSON.stringify(sheet.approvals));
  const actionFrames=sheet.assets.filter(x=>x.actionId==='forest-walk-gait-v1');
  assert.equal(actionFrames.length,3,'the first Forest Journey shot carries three structured action-state requirements');
  assert.ok(actionFrames.every(x=>x.binding?.approved),'fixture-generated action-state artwork was prepared and explicitly approved through the existing review path');
  assert.equal(sheet.sequences.find(x=>x.sequenceId==='shot-0-0-walk').actionRequirements[0].capabilityStatus,'available-but-unverified');
  const preview=await post('/sequences/preview',{sceneId:'scene-0'});assert.equal(preview.seconds,10);
  assert.equal(preview.shots.length,2);assert.ok(preview.shots[0].audio.some(x=>x.kind==='narration'));
  const animated=preview.shots[0].layers.find(x=>x.kind==='character');
  assert.ok(animated?.actionSchedule?.states.length>=3,'approved structured action states drive the shared preview schedule');
  const at30=await post('/sequences/output-rate',{fps:30});assert.equal(at30.fps,30);
  const preview30=await post('/sequences/preview',{sceneId:'scene-0'});assert.equal(preview30.fps,30);
  assert.ok(preview30.shots[0].layers.find(x=>x.kind==='character')?.actionSchedule?.fps===30,'changing output rate recompiles action visibility and schedule');
  await post('/sequences/output-rate',{fps:24});
  if(process.env.WANDERER_SEQUENCE_BROWSER){
    const {chromium}=await import('playwright-core');
    const browser=await chromium.launch({executablePath:process.env.WANDERER_SEQUENCE_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
    try{
      const page=await browser.newPage({viewport:{width:390,height:844}});
      await page.goto(f.url()+'/#project='+created.body.id,{waitUntil:'domcontentloaded'});
      const workspace=page.getByRole('region',{name:'Automatic sequence production'});
      await workspace.getByRole('button',{name:'Animation',exact:true}).click();
      await workspace.getByLabel('Scene',{exact:true}).selectOption('scene-0');
      await workspace.getByRole('button',{name:'Generate motion preview'}).click();
      const play=workspace.getByRole('button',{name:'Play preview'});
      await play.waitFor();await play.click();await workspace.getByRole('button',{name:'Pause preview'}).waitFor();
      await workspace.getByRole('button',{name:'Pause preview'}).click();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    }catch(e){console.log(await browser.contexts()[0]?.pages()[0]?.locator('body').innerText());throw e;}finally{await browser.close();}
  }
  const whole=await post('/sequences/preview',{all:true});
  assert.equal(whole.seconds,60);assert.equal(whole.shots[11].playEnd,60);
  await post('/sequences/approve-shots',{});
  const postApproval=(await f.get(base+'/sequences')).body.approvals;
  assert.ok(postApproval.visuals,'all fixture shots are ready after action visibility revalidation: '+JSON.stringify(postApproval.shots.filter(x=>!x.approved)));
  await post('/compose/approve',{version:0});
  if(edited){
    const timeline=(await f.get(base+'/sequences/composition')).body;
    const [first,second,...remaining]=timeline.shots;
    const edits=[{id:second.id,end:3},{id:first.id,hidden:[first.layers.find(l=>l.kind==='foreground').id],
      audio:{[first.audio.find(a=>a.kind==='ambience').id]:.5}},...remaining.map(q=>({id:q.id}))];
    await post('/sequences/composition',{version:timeline.version,edits});
    await post('/sequences/composition',{version:timeline.version,edits},409);
    await post('/export',opts,409);
    const cut=await post('/sequences/preview',{all:true,composition:true});
    assert.equal(cut.seconds,59);assert.equal(cut.shots[0].id,second.id);
    assert.ok(!cut.shots[1].layers.some(l=>l.kind==='foreground'));
    assert.equal((await post('/sequences/preview',{all:true})).seconds,60);
    await post('/compose/approve',{version:0});
    if(process.env.WANDERER_SEQUENCE_BROWSER){
      await post('',{step:2});
      const {chromium}=await import('playwright-core');
      const browser=await chromium.launch({executablePath:process.env.WANDERER_SEQUENCE_BROWSER,args:['--no-sandbox','--disable-dev-shm-usage']});
      try{
        const page=await browser.newPage({viewport:{width:390,height:844}});
        await page.goto(f.url()+'/#project='+created.body.id,{waitUntil:'domcontentloaded'});
        const editor=page.getByRole('region',{name:'Automatic composition'});
        await editor.getByText('Multitrack timeline',{exact:true}).click();
        const firstTrim=editor.getByLabel(second.title+' trim end',{exact:true}).first();
        await firstTrim.fill('3.25');
        assert.equal(await firstTrim.inputValue(),'3.25');
        await editor.getByRole('button',{name:'Undo',exact:true}).click();
        assert.equal(await firstTrim.inputValue(),'3');
        const button=editor.getByRole('button',{name:'Preview all scenes'});
        await button.click();
        const play=editor.getByRole('button',{name:'Play preview'});
        await play.click();await editor.getByRole('button',{name:'Pause preview'}).click();
        await editor.getByLabel('Preview position').fill('1');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
      }finally{await browser.close();}
    }
  }
  const expectedSeconds=edited?59:60;
  const renderStart=performance.now(), exported=await run('/export',opts);
  const renderSeconds=(performance.now()-renderStart)/1000;
  const result=(await f.state()).exports.find(e=>e.id===exported).result;
  assert.equal(result.frames,expectedSeconds*24);assert.equal(result.seconds,expectedSeconds);assert.equal(result.audio,true);
  assert.ok(result.quality.captionCount>=12);
  assert.equal((await post('/export',opts,202)).reused,true);
  const stats={edited,seconds:expectedSeconds,scenes:6,shots:12,assetImages:mock.state.submissions,actionStateRequirements:actionFrames.length,imagerySeconds,renderSeconds,frames:result.frames,outputChecks:result.quality,providerRequests:0,source:'Prepared artwork via local protocol fixture; not a live ComfyUI run'};
  console.log(JSON.stringify(stats));
  if(target){
    const dir=resolve(target);await mkdir(dir,{recursive:true});
    const out=join(dir,edited?'Wanderer-The-Last-Light-Edited.mp4':'Wanderer-V3-The-Last-Light.mp4');
    await copyFile(join(f.dir,'exports',exported+'.mp4'),out);const info=await probe(out);
    assert.equal(+info.format.duration,expectedSeconds);
    await writeFile(join(dir,'metrics.json'),JSON.stringify(stats,null,2)+'\n');
  }
  const first=(await f.state()).creative[created.body.id];
  await post('/creative/unlock',{version:first.version});
  const stale=(await f.state()).exports.find(e=>e.id===exported);
  assert.equal(stale.sequenceStale,true,'existing output remains playable but becomes historical');
  await post('/export',opts,409);
});
