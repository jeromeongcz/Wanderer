import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {app,job,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {newSequence} from '../app/shared/sequences.ts';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {probe} from '../app/server/export/native.mjs';
import {visualReviewCriteria} from '../app/shared/visual-review.ts';

const colors=[[210,35,35],[35,210,35],[35,35,210]];
const dominant=rgb=>rgb.indexOf(Math.max(...rgb))===0&&rgb[0]>rgb[1]+80&&rgb[0]>rgb[2]+80?0:
  rgb[1]>rgb[0]+80&&rgb[1]>rgb[2]+80?1:rgb[2]>rgb[0]+80&&rgb[2]>rgb[1]+80?2:-1;
function plate(index){
  const width=160,height=90,rgba=Buffer.alloc(width*height*4);
  const [r,g,b]=colors[index];
  for(let i=0;i<rgba.length;i+=4){rgba[i]=r;rgba[i+1]=g;rgba[i+2]=b;rgba[i+3]=255;}
  return encodePng({width,height,rgba});
}
test('reviewed final-state repair survives native HyperFrames export and browser scrubbing',async t=>{
  const f=await app(t),draft=forestPlan(),scene=draft.scenes[0],shot=scene.production.shots[0];
  scene.seconds=3;scene.narration='';scene.production.shots=[shot];
  shot.seconds=3;shot.camera='Static';shot.fields={Framing:'Wide shot'};shot.motions=[];shot.dialogue=[];
  const sequence={...newSequence(3),id:'repair-native-frame',fullFrame:true,subjectId:'cedar-forest',name:'Complete shot',description:'Three successive complete views',method:'frames',frameHint:3,poses:['0s - First view','1s - Second view','3s - Final view']};
  sequence.stateDirections=[{state:'Final view',change:'structural',preserve:'Keep the framing constant',visibleSubjectIds:['cedar-forest'],framing:'Static wide view',visibleText:'',foreground:'Final complete view'}];
  shot.sequences=[sequence];
  shot.motionIntents=[{id:'reveal',subjectId:'cedar-forest',type:'reveal',visible:'Reveal three successive views',evidence:'Shot direction',start:0,end:3,importance:'required',actionIds:[],sequenceIds:[sequence.id]}];
  const created=await f.post('/projects',{title:'Repair timing fixture',kind:'Folklore',format:'16:9',premise:draft.logline});
  assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.id,base='/projects/'+id;
  const post=async(path,body,status=200)=>{const r=await f.post(base+path,body);assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const cfg=await post('/creative/config',{version:0,config:{...configDefault,duration:3,quality:'Draft',generation:{characterConsistency:false,environmentConsistency:false},details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await post('/creative/draft',{version:cfg.version,draft});
  const repair=await post('/creative/timing-repair',{version:saved.version});assert.equal(repair.repairable,1);
  const fixed=await post('/creative/timing-repair',{version:saved.version,proposal:repair.proposal,confirm:true,selected:repair.changes.map(c=>c.id)});
  assert.equal(fixed.approved,null);assert.equal(fixed.timingRepair.aiRequests,0);
  assert.equal(fixed.draft.scenes[0].production.shots[0].sequences[0].poses[2],'2.5s - Final view');
  assert.deepEqual(fixed.draft.scenes[0].production.shots[0].sequences[0].stateDirections,sequence.stateDirections);
  await post('/creative/approve',{version:fixed.version,continue:true});
  const scope=(await f.get(base+'/sequences')).body;
  assert.equal(scope.assets.length,3);
  assert.match(scope.assets[2].prompt,/Keep the framing constant/);
  assert.doesNotMatch(scope.assets[0].prompt,/Keep the framing constant/);
  for(const asset of scope.assets){
    const response=await fetch(f.url()+'/api'+base+'/sequences/import/'+asset.fingerprint,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'fixture.png'},body:plate(asset.frame)});
    assert.equal(response.status,201,await response.clone().text());
  }
  async function run(path,body){
    const next=await post(path,body,202);
    await until(async()=>{const j=await job(f,next.id);if(j&&['failed','interrupted','cancelled'].includes(j.state))assert.fail(JSON.stringify(j));return j?.state==='completed';},'Native repaired timing fixture',90000);
    return next.id;
  }
  await run('/sequences/prepare',{});await post('/sequences/approve-frames',{});
  const preview=await post('/sequences/preview',{all:true,fps:30});
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  const page=await chrome.newPage({viewport:{width:1280,height:1000}});
  await page.goto(f.url()+'/#project='+id);
  const ws=page.getByRole('region',{name:'Automatic sequence production'});
  await ws.getByRole('button',{name:'Animation',exact:true}).click();
  await ws.getByRole('button',{name:'Generate motion preview'}).click();
  const seek=ws.getByLabel('Preview position');await seek.waitFor();
  const moments=[[0,0],[.9,0],[1,1],[2.4,1],[2.5,2],[2.9,2]];
  for(const [at,expected] of moments){
    await seek.fill(String(at));
    await until(async()=>{
      const rgb=await page.evaluate(()=>{
        const c=document.querySelector('canvas.sequence-preview');if(!c)return null;
        return [...c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data].slice(0,3);
      });
      return rgb&&dominant(rgb)===expected;
    },'Repaired preview at '+at,4000);
  }
  // Visual acceptance must be independent of successful technical playback.
  const reviewed=(await f.get(base+'/sequences')).body.assets[2],candidate=reviewed.candidates.find(c=>c.id===reviewed.binding.original_id);
  assert.ok(candidate.visualReviewBasis);
  const review={fingerprint:reviewed.fingerprint,candidateId:candidate.id,basis:candidate.visualReviewBasis,confirm:true,notes:'Synthetic test only',checks:Object.fromEntries(visualReviewCriteria.map(c=>[c.id,c.id==='state'?'issue':c.optional?'not-applicable':'pass']))};
  await post('/sequences/visual-review',review);
  await post('/sequences/approve-shots',{shotId:shot.id,expectedVersions:preview.reviewVersions,fps:30},409);
  await post('/compose/approve',{version:0,fps:30},409);
  const stillPreview=await post('/sequences/preview',{all:true,fps:30});
  assert.deepEqual(stillPreview.reviewVersions,preview.reviewVersions);
  await post('/sequences/visual-review',{...review,checks:{...review.checks,state:'pass'},notes:'Synthetic inspection completed'});
  await post('/sequences/approve-shots',{expectedVersions:preview.reviewVersions,fps:30});
  await post('/compose/approve',{version:0,fps:30});
  const rendered=await run('/export',{sceneId:null,resolution:'720p',fps:30,quality:'draft',captions:'off',transition:'Cut'});
  const file=join(f.dir,'exports',rendered+'.mp4'),info=await probe(file);
  assert.equal(+info.format.duration,3);
  assert.equal(+info.streams.find(s=>s.codec_type==='video').nb_frames,90);
  for(const [at,expected] of moments){
    const result=spawnSync('ffmpeg',['-v','error','-ss',String(at),'-i',file,'-vf','scale=16:16','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1024*1024});
    assert.equal(result.status,0,String(result.stderr));assert.equal(result.stdout.length,16*16*3);
    const rgb=[...result.stdout.subarray((8*16+8)*3,(8*16+8)*3+3)];
    assert.equal(dominant(rgb),expected,'Native export state at '+at+'s');
  }
});
