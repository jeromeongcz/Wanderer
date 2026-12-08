// Reference prompts, seeds and inspect-before-generate. Temporary workspaces and a mock ComfyUI only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {app,mockComfy,job,until,generateReferences} from './helpers/imagegen-fixtures.mjs';
import {compileReferencePrompt} from '../app/shared/reference-prompt.ts';
import {configDefault} from '../app/server/creative/schema.mjs';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/reference-identities.json',import.meta.url)));
const compiled=name=>{const c=cases.find(x=>x.name===name);return {c,...compileReferencePrompt({...c,style:'Photorealistic',theme:'Cinematic fantasy'})};};

test('authored identity details reach the reference prompt, ahead of framing and style',()=>{
  for(const c of cases){
    const r=compiled(c.name);
    for(const word of c.promptMustMention)assert.match(r.positive.toLowerCase(),new RegExp(word),c.name+' mentions '+word);
    for(const word of c.negativeMustNotMention)assert.doesNotMatch(r.negative,new RegExp('\\b'+word+'\\b'),c.name+' does not exclude '+word);
    assert.doesNotMatch(r.positive,/follow this|preserve|keep it consistent|specified identity|prop_/i,c.name+' carries no instructions');
  }
  const mateo=compiled('Mateo Reyes').positive;
  assert.ok(mateo.indexOf('White office shirt')<mateo.indexOf('one person'));
  assert.ok(mateo.indexOf('one person')<mateo.indexOf('Photorealistic'));
  assert.doesNotMatch(mateo,/elevator|frightened/,'story events stay out of a character reference');
});

test('object and environment references keep people out; required lettering is not suppressed',()=>{
  const paper=compiled('Future newspaper');
  assert.doesNotMatch(paper.positive,/anatomy|no text/);
  assert.match(paper.negative,/person, people, hands/);
  assert.doesNotMatch(paper.negative,/\bface\b/,'the page carries a photograph');
  assert.doesNotMatch(paper.positive,/\bheld\b/);
  assert.equal(paper.visibleText,true);
  assert.match(paper.positive,/Missing Office Worker Finally Found After 20 Years\./,'the headline is whole');
  const office=compiled('Night Office Tower');
  assert.match(office.positive,/no people/);assert.match(office.negative,/people/);assert.match(office.positive,/no text/);
  assert.doesNotMatch(compileReferencePrompt({kind:'background',name:'Forest',description:'Ancient cedars',style:'Illustrated'}).positive,/subjects/);
});

test('an object prompt starts with its name, which says what the object is',()=>{
  const bell=compileReferencePrompt({kind:'object',name:'Blue Bicycle Bell',description:"Nico's bell, which he leaves beside the frame."});
  assert.match(bell.positive,/^Blue Bicycle Bell, Nico's bell/);
  assert.match(compileReferencePrompt({kind:'object',name:'Lantern'}).positive,/^Lantern, only the object/,'never repeated');
  assert.match(compileReferencePrompt({kind:'object',name:'Lantern',description:'Brass.',tags:true}).positive,/^masterpiece, best quality, Lantern, Brass,/);
  assert.doesNotMatch(compileReferencePrompt({kind:'object',name:"Eli's Portrait",description:'The frame she brings.'}).negative,/\bface\b/,'a portrait keeps its face');
  assert.doesNotMatch(compileReferencePrompt({kind:'character',name:'Nico',description:'A boy in a blue shirt.'}).positive,/Nico/);
});

test('a field that does not fit is left out whole and named',()=>{
  const long=Array.from({length:130},(_,i)=>'detail'+i).join(' ');
  const r=compileReferencePrompt({kind:'object',name:'Lantern',description:'A brass lantern.',fields:{Materials:long,Colors:'Warm gold.'}});
  assert.deepEqual(r.omitted,['Materials']);
  assert.doesNotMatch(r.positive,/detail0/);
  assert.match(r.positive,/A brass lantern, Warm gold/);
});

const plan={title:'E',logline:'L',storyArc:'A',characters:[{name:'Kael',description:'a young adventurer with a crimson scarf'}],environments:[{name:'Temple',description:'a black stone temple'}],
  scenes:[{title:'Arrival',seconds:15,beat:'b',narration:'n',dialogue:[],characters:['Kael'],environment:'Temple',shot:'s',art:'a',motion:'m',transition:'Cut',audio:'x',sourceIds:[]}]};
async function setup(t,{generation={},quality='Draft',mock:options}={}){
  const mock=await mockComfy(options);t.after(()=>mock.close().catch(()=>{}));
  const f=await app(t,{mock});
  const {body:{id}}=await f.post('/projects',{title:'E',kind:'Folklore',format:'16:9'});
  await f.post(`/projects/${id}/creative/config`,{version:0,config:{...configDefault,duration:15,quality,renderingStyle:'Illustrated',generation}});
  const d=await f.post(`/projects/${id}/creative/draft`,{version:1,draft:plan});
  assert.equal((await f.post(`/projects/${id}/creative/approve`,{version:d.body.version})).status,200);
  await f.post(`/projects/${id}/asset-list/sync`);
  const requirement=async()=>(await f.state()).imagegen.requirements.find(r=>r.project_id===id&&r.key==='character:kael');
  const r=await requirement(),selection={scope:'selected',requirementIds:[r.id]};
  return {f,mock,id,r,requirement,selection,base:`/projects/${id}/imagegen/`};
}
const seedOf=j=>Object.values(j.workflow).find(n=>n.inputs?.seed!==undefined).inputs.seed;
const seeds=mock=>[...mock.state.jobs.values()].map(seedOf);
async function finished(f,started,ms=8000){
  assert.equal(started.status,202,JSON.stringify(started.body));
  await until(async()=>(await job(f,started.body.id))?.state!=='running','job did not finish',ms);
  return job(f,started.body.id);
}

test('reference generation needs an inspection and submits exactly what was inspected',async t=>{
  const {f,mock,base,selection}=await setup(t);
  const direct=await f.post(base+'batch',{...selection,confirm:true});
  assert.equal(direct.status,409);assert.match(direct.body.error,/Inspect the prompts/);
  const inspected=await f.post(base+'plan',selection);
  assert.equal(mock.state.submissions,0,'inspecting dispatches nothing');
  const [item]=inspected.body.items;
  await finished(f,await f.post(base+'batch',{inspectionId:inspected.body.inspectionId}));
  const workflow=[...mock.state.jobs.values()][0].workflow,texts=Object.values(workflow).filter(n=>n.class_type==='CLIPTextEncode').map(n=>n.inputs.text);
  assert.deepEqual(seeds(mock),[item.seed]);
  assert.deepEqual(texts.sort(),[item.positive,item.negative].sort());
  assert.equal((await f.post(base+'batch',{inspectionId:inspected.body.inspectionId})).status,409,'one inspection, one generation');
});

test('a change after inspection, or an inspected seed used since, dispatches nothing',async t=>{
  const {f,mock,base,r,selection,id}=await setup(t);
  const stale=await f.post(base+'plan',selection);
  await f.post(`/asset-list/${r.id}/update`,{description:'an older ranger'});
  const refused=await f.post(base+'batch',{inspectionId:stale.body.inspectionId});
  assert.equal(refused.status,409);assert.match(refused.body.error,/changed after inspection/);
  assert.equal(mock.state.submissions,0);
  const first=await f.post(base+'plan',selection),second=await f.post(base+'plan',selection);
  assert.equal(first.body.items[0].seed,second.body.items[0].seed);
  await finished(f,await f.post(base+'batch',{inspectionId:first.body.inspectionId}));
  const spent=await f.post(base+'batch',{inspectionId:second.body.inspectionId});
  assert.equal(spent.status,409);assert.match(spent.body.error,/seed has been used/);
  assert.equal(mock.state.submissions,1,'no seed is substituted');
});

test('corrections apply once and leave the saved identity and approval unchanged',async t=>{
  const {f,mock,base,r,requirement,selection,id}=await setup(t);
  await finished(f,await generateReferences(f,id,selection));
  const [candidate]=(await f.state()).imagegen.results;
  assert.equal((await f.post(`/asset-list/${r.id}/approve`,{resultId:candidate.id})).status,200);
  const corrected=await f.post(base+'plan',{...selection,overrides:{[r.id]:{positive:'a ranger in green',seed:99}}});
  assert.equal(corrected.body.items[0].positive,'a ranger in green');
  await finished(f,await f.post(base+'batch',{inspectionId:corrected.body.inspectionId}));
  assert.equal(seeds(mock)[1],99);
  const after=await requirement();
  assert.equal(after.referenceStatus,'approved');assert.equal(after.identityRevision,r.identityRevision);assert.equal(after.prompt,null);
});

test('a manual seed is used exactly, every time',async t=>{
  const {f,mock,selection,id}=await setup(t,{generation:{seedMode:'manual',seed:1234}});
  for(let i=0;i<3;i++)await finished(f,await generateReferences(f,id,selection));
  assert.deepEqual(seeds(mock),[1234,1234,1234]);
});

test('a lost job or image is retried with the original seed',async t=>{
  const {f,mock,selection,id}=await setup(t,{quality:'Cinematic',generation:{maxRetries:1}});
  mock.hold();
  const started=await generateReferences(f,id,selection);
  const first=await until(async()=>[...mock.state.jobs.values()][0],'nothing submitted');
  const seed=seedOf(first);
  mock.state.jobs.delete(first.id);mock.release();
  await finished(f,started,20000);
  assert.equal(mock.state.submissions,2,'one bounded retry');
  assert.deepEqual(seeds(mock),[seed]);
});

test('a dropped submit reply is recovered without submitting again',async t=>{
  const {f,mock,selection,id}=await setup(t);
  mock.state.dropNextSubmit=true;
  assert.equal((await finished(f,await generateReferences(f,id,selection),20000)).state,'completed');
  assert.equal(mock.state.submissions,1);
});

test('a lost connection starts no automatic retry',async t=>{
  const {f,mock,selection,id}=await setup(t,{quality:'Cinematic',generation:{maxRetries:1}});
  mock.hold();
  const started=await generateReferences(f,id,selection);
  await until(async()=>mock.state.submissions===1,'nothing submitted');
  await mock.close();
  const ended=await finished(f,started,60000);
  assert.equal(ended.state,'interrupted');
  assert.equal(mock.state.submissions,1);
});

test('retrying a job saved while cutouts existed makes one opaque image',async t=>{
  const {f,mock,selection,id}=await setup(t);
  mock.state.failNumbers.add(1);
  const failed=await finished(f,await generateReferences(f,id,selection));
  assert.equal(failed.state,'failed');
  const db=new DatabaseSync(join(f.dir,'wanderer.sqlite'));
  const request=JSON.parse(db.prepare('SELECT request FROM imagegen_jobs WHERE job_id=?').get(failed.id).request);
  request.items[0].transparent=true;
  db.prepare('UPDATE imagegen_jobs SET request=? WHERE job_id=?').run(JSON.stringify(request),failed.id);db.close();
  assert.equal((await finished(f,await f.post(`/jobs/${failed.id}/image-retry`))).state,'completed');
  const {results}=(await f.state()).imagegen;
  assert.equal(results.length,1);assert.equal(results[0].meta.alpha,false);
});

test('a result recorded shortly after ComfyUI reports success is still saved',async t=>{
  const {f,mock,selection,id}=await setup(t);
  mock.state.historyLag=3;
  assert.equal((await finished(f,await generateReferences(f,id,selection),20000)).state,'completed');
  assert.equal(mock.state.submissions,1);
  assert.equal((await f.state()).imagegen.results.length,1);
});

test('reusing a candidate repeats its model, size and sampling even after defaults change',async t=>{
  const {f,mock,base,r,selection,id}=await setup(t);
  await finished(f,await generateReferences(f,id,selection));
  const [{meta}]=(await f.state()).imagegen.results;
  const {seed,positive,negative,model,quality,width,height,sampler,scheduler}=meta;
  const reused={seed,positive,negative,model,quality,width,height,sampler,scheduler,steps:meta.steps+3,cfg:meta.cfg+1};
  const inspected=await f.post(base+'plan',{...selection,overrides:{[r.id]:reused}});
  assert.equal(inspected.status,200,JSON.stringify(inspected.body));
  const [item]=inspected.body.items;
  for(const [key,value] of Object.entries(reused))assert.equal(item[key],value,key);
  await finished(f,await f.post(base+'batch',{inspectionId:inspected.body.inspectionId}));
  const sampled=Object.values([...mock.state.jobs.values()][1].workflow).find(n=>n.inputs?.seed!==undefined).inputs;
  assert.deepEqual([sampled.seed,sampled.steps,sampled.cfg,sampled.sampler_name,sampled.scheduler],[seed,reused.steps,reused.cfg,sampler,scheduler]);
  for(const bad of [{model:'other'},{width:511},{width:1001},{steps:100000},{sampler:'nope'}])
    assert.equal((await f.post(base+'plan',{...selection,overrides:{[r.id]:bad}})).status,400,JSON.stringify(bad));
});
