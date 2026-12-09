import assert from 'node:assert/strict';
import {configDefault} from '../../app/server/creative/schema.mjs';
import {forestPlan} from '../../benchmarks/sequence-v3/plan.mjs';
import {encodePng} from '../../app/server/imagegen/matte.mjs';
import {until,job} from './imagegen-fixtures.mjs';

export async function sequenceControlFixture(f,{prepare=true,reference=false,budget,character=false,fullFrame=false,objects=false}={}){
  const result=await f.post('/projects',{title:'Sequence controls',kind:'Folklore',format:'16:9',premise:'A quiet forest.'});
  assert.equal(result.status,201);
  const base='/projects/'+result.body.id,draft=forestPlan();
  draft.scenes[0].narration='';
  // Objects a shot uses are required references; these fixtures test other things and keep shots object-free unless asked.
  if(!objects)for(const q of draft.scenes[0].production.shots)q.objectIds=[];
  for(const q of draft.scenes[0].production.shots){
    q.fields.Narration='';
    const background=q.sequences.find(s=>s.kind==='background'),camera=q.sequences.find(s=>s.kind==='camera');
    if(fullFrame){background.fullFrame=true;background.alpha=false;background.method='static';background.poses=[];background.frameHint=1;}
    q.sequences=character?q.sequences.filter(s=>['background','camera','character'].includes(s.kind)):[background,camera];
    if(!prepare&&q===draft.scenes[0].production.shots[1]){background.perspective='Frontal reveal';background.reuseKey='frontal-forest';}
  }
  const cfg={...configDefault,duration:8,generation:{characterConsistency:false,environmentConsistency:reference,referenceGeneration:'manual'},details:{research:'disabled',fields:{'Production plan format':'Sequences',...(budget===undefined?{}:{'Asset generation budget':String(budget)})}}};
  const config=await f.post(base+'/creative/config',{config:cfg,version:0});assert.equal(config.status,200);
  const saved=await f.post(base+'/creative/draft',{draft,version:config.body.version});assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.equal((await f.post(base+'/creative/approve',{continue:true,version:saved.body.version})).status,200);
  const scope=base+'/sequences';
  const sheet=await f.get(scope);
  if(prepare){
    for(const requirement of sheet.body.assets){
      const bytes=encodePng({width:32,height:32,rgba:Buffer.alloc(32*32*4,255)});
      const uploaded=await fetch(f.url()+'/api'+scope+'/import/'+requirement.fingerprint,
        {method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'forest.png'},body:bytes});
      assert.equal(uploaded.status,201,await uploaded.clone().text());
    }
    const prep=await f.post(scope+'/prepare',{});assert.equal(prep.status,202,JSON.stringify(prep.body));
    await until(async()=>(await job(f,prep.body.id))?.state==='completed');
    assert.equal((await f.post(scope+'/approve-frames',{})).status,200);
  }
  const shot=draft.scenes[0].production.shots[0],other=draft.scenes[0].production.shots[1];
  return {id:result.body.id,scope,shot,other,sceneId:draft.scenes[0].production.id,camera:shot.sequences.find(s=>s.kind==='camera').id};
}
