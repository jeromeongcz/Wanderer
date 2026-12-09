// A fake AI and temporary storage: nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../app/server/store.mjs';
import {createCreative} from '../app/server/creative/engine.mjs';
import {createProviders,CreativeError} from '../app/server/creative/providers.mjs';
import {createArtworkReview,readReview} from '../app/server/creative/artwork-review.mjs';

const route={provider:'Codex',model:'model-a',reasoning:'default'};
const redo={verdict:'redo',followedPrompt:'no',summary:'It shows a church bell.',checks:[{asked:'Bicycle bell',status:'missed',seen:'A church bell'}],reasons:['The bell is a church bell.'],suggestedPrompt:'small blue bicycle bell',suggestedNegative:'church bell'};
const usable={verdict:'usable',followedPrompt:'yes',summary:'It matches.',checks:[],reasons:[],suggestedPrompt:'',suggestedNegative:''};

async function harness(t,{answer=()=>usable,chosen=route,catalog=[{id:'model-a',label:'A',reasoning:['default']}]}={}){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-review-')),media=join(dir,'media');await mkdir(media);
  const store=createStore(join(dir,'db.sqlite')),sent=[];
  const adapter={catalog:async()=>catalog,generate:async(r,prompt,schema,max,signal,images)=>{sent.push({prompt,images});return {result:await answer(sent.length,signal)};}};
  const creative=createCreative({store,publish(){},adapters:{Codex:adapter,'OpenRouter Free':adapter}});
  t.after(async()=>{await creative.close();store.close?.();await rm(dir,{recursive:true,force:true});});
  const project='11111111-1111-4111-8111-111111111111';
  store.run("INSERT INTO projects (id,title,format,kind,updated) VALUES (?,?,?,?,?)",project,'Bell','16:9','Folklore',1);
  store.run('INSERT INTO creative_routes VALUES (1,?)',JSON.stringify({default:chosen,overrides:{}}));
  for(const id of ['ref','one','two']){await writeFile(join(media,id),'png');store.run('INSERT INTO assets (id,project_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)',id,project,id,'image/png',3,1);}
  const frame=(fingerprint,sceneId,shotId,resultId)=>({fingerprint,frame:0,prompt:'direction '+fingerprint,uses:[{sceneId,shotId}],candidates:resultId?[{id:resultId}]:[],binding:null,
    visualContext:{framing:'Close',focus:'Bell',identities:[{name:'Bell',kind:'object'}]}});
  // Extra requirements and candidates can be added by a test; the Bell reference is always there.
  const world={assets:[frame('f1','s1','a','one'),frame('f2','s2','b','two'),frame('f3','s2','b',null)],description:'A blue bell',requirements:[],candidates:[]};
  const review=createArtworkReview({store,media,creative,publish(){},
    sequences:{inspect:()=>({shots:[{id:'a',title:'Shot A',sceneId:'s1',sceneTitle:'One'},{id:'b',title:'Shot B',sceneId:'s2',sceneTitle:'Two'}],assets:world.assets})},
    requirements:{list:()=>[{id:'r1',project_id:project,kind:'object',name:'Bell',description:world.description,identityRevision:'v1',chosen_asset_id:'ref',referenceStatus:'approved',referenceStale:false},...world.requirements]},
    imagegen:{referenceResults:()=>[{id:'ref',requirement_id:'r1',meta:{identityRevision:'v1'}},...world.candidates]}});
  const job=id=>store.get('SELECT * FROM creative_jobs WHERE id=?',id);
  const finished=async id=>{while(job(id).state==='running')await new Promise(r=>setTimeout(r,5));return job(id);};
  const start=body=>review.start(project,{route:chosen,confirm:true,...body});
  const verdicts=()=>Object.fromEntries(review.list(project).items.map(i=>[i.key,i.review&&(i.review.outdated?'outdated':i.review.verdict)]));
  return {store,review,project,media,sent,world,job,finished,start,verdicts,creative};
}

test('each scope reviews only its own unreviewed pictures, with the shot’s references attached',async t=>{
  const h=await harness(t,{answer:n=>n===1?redo:usable});
  await h.finished(h.start({scope:'references'}).id);
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].images.length,1);
  assert.equal((await h.finished(h.start({scope:'scene',sceneId:'s2'}).id)).state,'completed');
  assert.equal(h.sent.length,2,'the frame without a picture is not sent');
  assert.equal(h.sent[1].images.length,2,'frame plus its approved reference');
  const done=await h.finished(h.start({scope:'all'}).id);
  assert.equal(h.sent.length,3,'reviewed pictures are not sent again');
  assert.match(done.detail,/1 usable, 0 to redo/);
  assert.deepEqual(h.verdicts(),{'reference:r1':'redo','frame:f1':'usable','frame:f2':'usable','frame:f3':null});
  assert.throws(()=>h.start({scope:'all'}),/no picture here/);
  await h.finished(h.start({scope:'one',key:'reference:r1'}).id);
  assert.equal(h.verdicts()['reference:r1'],'usable','review again replaces the verdict');
  h.world.description='A red bell';
  assert.equal(h.verdicts()['reference:r1'],'outdated');
});

test('the point-by-point result is saved with what was asked, and older reviews still read',async t=>{
  const h=await harness(t,{answer:()=>redo});
  await h.finished(h.start({scope:'one',key:'frame:f1'}).id);
  const item=h.review.list(h.project).items.find(i=>i.key==='frame:f1');
  assert.equal(item.asked.direction,'direction f1');
  assert.equal(item.review.followedPrompt,'no');
  assert.equal(item.review.checks[0].seen,'A church bell');
  h.store.run('UPDATE artwork_reviews SET detail=NULL');
  const older=h.review.list(h.project).items.find(i=>i.key==='frame:f1').review;
  assert.equal(older.verdict,'redo');assert.equal(older.summary,undefined);
});

test('an older saved version can be reviewed on its own and is listed with the others',async t=>{
  const h=await harness(t,{answer:n=>n===1?redo:usable});
  h.world.assets[0].candidates=[{id:'one'},{id:'two'}];
  await h.finished(h.start({scope:'one',key:'frame:f1',resultId:'two'}).id);
  assert.equal(h.sent[0].images[0].path.endsWith('two'),true);
  assert.deepEqual(h.review.reviews(h.project).reviews.map(r=>[r.key,r.resultId,r.review.verdict,r.review.outdated]),[['frame:f1','two','redo',false]]);
  assert.equal(h.verdicts()['frame:f1'],null,'the newest version is still unreviewed');
  assert.throws(()=>h.start({scope:'one',key:'frame:f1',resultId:'gone'}),/no longer here/);
  assert.equal(h.sent.length,1);
});

test('unreadable answers are not saved, and three in a row stop the run',async t=>{
  assert.equal(readReview('{"verdict":"maybe","reasons":[]}'),null);
  assert.equal(readReview({...redo,suggestedPrompt:''}),null);
  assert.equal(readReview(JSON.stringify(redo)).prompt,'small blue bicycle bell');
  assert.equal(readReview({...redo,summary:''}),null);
  assert.equal(readReview({...redo,checks:[{asked:'x',status:'maybe',seen:''}]}).detail.checks.length,0);
  const h=await harness(t,{answer:()=>'not json'});
  const job=await h.finished(h.start({scope:'all'}).id);
  assert.equal(job.state,'failed');assert.match(job.detail,/Three answers/);
  assert.equal(h.store.all('SELECT * FROM artwork_reviews').length,0);
});

test('a usage limit or cancel keeps finished reviews and pauses nothing else',async t=>{
  const limited=await harness(t,{answer:n=>{if(n===2){const e=new CreativeError(429,'Limit reached.');e.code='limit';throw e;}return usable;}});
  assert.equal((await limited.finished(limited.start({scope:'all'}).id)).state,'limit');
  assert.equal(limited.store.all('SELECT * FROM artwork_reviews').length,1);
  assert.throws(()=>limited.start({scope:'all'}),/paused after a usage limit/);
  let release;
  const h=await harness(t,{answer:(n,signal)=>n===1?usable:new Promise((resolve,reject)=>{release=resolve;signal.addEventListener('abort',()=>reject(new Error('stop')));})});
  const {id}=h.start({scope:'all'});
  while(!release)await new Promise(r=>setTimeout(r,5));
  assert.ok(h.creative.cancel(id));
  const job=await h.finished(id);
  assert.equal(job.state,'cancelled');assert.match(job.detail,/1 of 3/);
});

test('nothing is sent without confirmation, a matching route or a picture-capable AI',async t=>{
  const h=await harness(t);
  assert.throws(()=>h.review.start(h.project,{scope:'all',route}),/Confirm/);
  assert.throws(()=>h.start({scope:'all',route:{...route,model:'other'}}),/changed/);
  const router=await harness(t,{chosen:{provider:'OpenRouter Free',model:'x/y:free',reasoning:'default'}});
  assert.throws(()=>router.start({scope:'all'}),/cannot review pictures/);
  const blind=await harness(t,{catalog:[{id:'model-a',label:'A',reasoning:['default'],textOnly:true}]});
  assert.match((await blind.finished(blind.start({scope:'all'}).id)).detail,/cannot look at pictures/);
  assert.equal(h.sent.length+router.sent.length+blind.sent.length,0);
  await assert.rejects(createProviders({getKey:()=>'k'})['OpenRouter Free'].generate({model:'x/y:free',reasoning:'default'},'p',{},null,undefined,[{path:'x'}]),/cannot review pictures/);
});

test('a reference that cannot be sent is left out of the prompt, so the others keep their picture numbers',async t=>{
  const h=await harness(t,{answer:()=>redo});
  // Bell's reference is over the size limit, so it is not sent. Kael's reference is then the second picture.
  h.store.run('UPDATE assets SET bytes=? WHERE id=?',6*1024*1024,'ref');
  h.world.requirements.push({id:'r2',project_id:h.project,kind:'character',name:'Kael',description:'A young adventurer',identityRevision:'v1',chosen_asset_id:'ref2',referenceStatus:'approved',referenceStale:false});
  h.world.candidates.push({id:'ref2',requirement_id:'r2',meta:{identityRevision:'v1'}});
  h.world.assets[0].visualContext.identities.push({name:'Kael',kind:'character'});
  h.store.run('INSERT INTO assets (id,project_id,name,mime,bytes,created) VALUES (?,?,?,?,?,?)','ref2',h.project,'ref2','image/png',3,1);
  await writeFile(join(h.media,'ref2'),'png');
  const job=await h.finished(h.start({scope:'one',key:'frame:f1'}).id);
  assert.equal(job.state,'completed');
  assert.equal(h.sent.length,1);
  assert.deepEqual(h.sent[0].images.map(i=>i.path.split('/').pop()),['one','ref2'],'the frame and the reference that was sent');
  assert.match(h.sent[0].prompt,/"picture":2,"name":"Kael"/,'Kael is picture 2, as he is in the images');
  assert.doesNotMatch(h.sent[0].prompt,/"name":"Bell","kind":"object"/,'the unsent reference is not listed');
  assert.match(job.detail,/1 picture not sent \(missing or over 5 MB\)/);
});
