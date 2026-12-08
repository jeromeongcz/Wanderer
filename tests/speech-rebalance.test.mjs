// Rebalancing scene lengths for speech: deterministic, total length kept, wording never changed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {app} from './helpers/imagegen-fixtures.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {planTransfers,splitSeconds,retimeShot} from '../app/server/creative/speech-rebalance.mjs';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');
const scene=(title,seconds,speechWords)=>({title,seconds,narration:speechWords?words(speechWords):'',dialogue:[]});

test('spare time moves to the scenes that need it, and the total is kept',()=>{
  // 20 words is 9s of speech: scene A (3s) needs 6s. Scene B (7s, silent) has 7s spare.
  const plan=planTransfers([scene('A',3,20),scene('B',7,0)]);
  assert.deepEqual(plan.seconds,[9,1]);
  assert.equal(plan.seconds.reduce((a,b)=>a+b,0),10);
  assert.deepEqual(plan.transfers,[{from:1,to:0,seconds:6}]);
  assert.deepEqual(plan.unresolved,[]);
});

test('a shortfall is reported, not hidden',()=>{
  const plan=planTransfers([scene('A',3,20),scene('B',3,0)]);
  // B keeps one second, so only 2s can move: A needs 6s, gets 2s and is still 4s short.
  assert.deepEqual(plan.seconds,[5,1]);
  assert.equal(plan.seconds.reduce((a,b)=>a+b,0),6);
  assert.deepEqual(plan.unresolved,[{index:0,missing:4}]);
});

test('no speech over length means no transfers',()=>{
  const plan=planTransfers([scene('A',10,0),scene('B',10,0)]);
  assert.deepEqual(plan.transfers,[]);assert.deepEqual(plan.seconds,[10,10]);
});

test('shots are split proportionally, keep at least one second, and keep the total',()=>{
  assert.deepEqual(splitSeconds([4,4,1,3,2,3],20),[5,5,1,4,2,3]);
  assert.equal(splitSeconds([5,1],6).reduce((a,b)=>a+b,0),6);
  assert.throws(()=>splitSeconds([1,1,1],2),/at least one second/);
});

test('retiming moves times but keeps every authored word',()=>{
  const shot={seconds:4,sequences:[
    {id:'bg',kind:'background',fullFrame:true,start:0,end:4,poses:['0s: Eli holds the camera, index finger poised.','2s: Eli lowers the camera.']},
    {id:'speech',kind:'dialogue',method:'audio',start:1,end:3,description:'Identify yourself.'}],
    motionIntents:[{id:'m',start:1,end:4}],motions:[]};
  const next=retimeShot(shot,6);
  assert.equal(next.seconds,6);
  assert.equal(next.sequences[0].end,6);
  assert.equal(next.sequences[1].description,'Identify yourself.');
  assert.equal(next.sequences[0].poses[0],'0s: Eli holds the camera, index finger poised.');
  assert.equal(next.sequences[0].poses[1],'3s: Eli lowers the camera.');
  assert.equal(next.motionIntents[0].end,6);
});

test('preview changes nothing, a stale proposal is refused, and a confirmed rebalance is saved',async t=>{
  const f=await app(t);
  const {body:{id}}=await f.post('/projects',{title:'Rebalance',kind:'Folklore',format:'16:9'}),base='/projects/'+id;
  assert.equal((await f.post(base+'/creative/config',{version:0,config:{...configDefault,duration:10,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}})).status,200);
  const character={name:'Mara',description:'Keeper.',identity:{id:'char_mara'}};
  const draft={title:'Rebalance',logline:'L',storyArc:'A',characters:[character],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{...scene('Long',3,20),beat:'B',characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]},
      {...scene('Quiet',7,0),beat:'B',characters:['Mara'],environment:'Station',shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]}]};
  const saved=await f.post(base+'/creative/draft',{version:1,draft});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const before=(await f.state()).creative[id];
  const preview=await f.post(base+'/creative/speech-rebalance',{version:before.version});
  assert.equal(preview.status,200,JSON.stringify(preview.body));
  assert.deepEqual(preview.body.changes.map(c=>[c.title,c.from,c.to]),[['Long',3,9],['Quiet',7,1]]);
  assert.equal((await f.state()).creative[id].version,before.version,'a preview saves nothing');
  const stale=await f.post(base+'/creative/speech-rebalance',{version:before.version,confirm:true,proposal:'wrong'});
  assert.equal(stale.status,409);
  const applied=await f.post(base+'/creative/speech-rebalance',{version:before.version,confirm:true,proposal:preview.body.proposal});
  assert.equal(applied.status,200,JSON.stringify(applied.body));
  const after=(await f.state()).creative[id].draft;
  assert.deepEqual(after.scenes.map(s=>s.seconds),[9,1]);
  assert.equal(after.scenes[0].narration,words(20),'the wording is unchanged');
});

test('cue allocation keeps order and wording, covers the shot and gives speech more time than silence',async()=>{
  const {allocateCueTiming}=await import('../app/server/creative/speech-rebalance.mjs');
  const shot={seconds:12,sequences:[
    {id:'c1',kind:'narration',method:'audio',start:0,end:1,description:words(20)},
    {id:'c2',kind:'dialogue',method:'audio',subjectId:'mara',start:6,end:7,description:words(5)}]};
  const out=allocateCueTiming(shot);
  assert.equal(out.fits,true);
  const [a,b]=out.shot.sequences;
  assert.equal(a.description,words(20));assert.equal(b.description,words(5));
  assert.equal(a.start,0);assert.equal(a.end,b.start);assert.equal(b.end,12);
  assert.ok(a.end-a.start>b.end-b.start,'the longer speech gets more time');
});

test('cue allocation reports a shot whose speech cannot fit and leaves it unchanged',async()=>{
  const {allocateCueTiming}=await import('../app/server/creative/speech-rebalance.mjs');
  const shot={seconds:3,sequences:[{id:'c1',kind:'narration',method:'audio',start:0,end:3,description:words(40)}]};
  const out=allocateCueTiming(shot);
  assert.equal(out.fits,false);assert.equal(out.deficit,14);assert.equal(out.shot,shot);
});

test('manual scene lengths must keep the total and be whole seconds',async()=>{
  const {manualRetime}=await import('../app/server/creative/speech-rebalance.mjs');
  const draft={scenes:[{title:'A',seconds:4,narration:'',dialogue:[],production:{id:'a',shots:[{id:'qa',title:'Q',seconds:4,sequences:[],motionIntents:[],motions:[]}]}},{title:'B',seconds:6,narration:'',dialogue:[],production:{id:'b',shots:[{id:'qb',title:'Q',seconds:6,sequences:[],motionIntents:[],motions:[]}]}}]};
  assert.throws(()=>manualRetime(draft,[5,6],()=>{},10),/add up to 10s/);
  assert.throws(()=>manualRetime(draft,[4.5,5.5],()=>{},10),/whole number/);
  assert.throws(()=>manualRetime(draft,[4],()=>{},10),/every scene/);
  const out=manualRetime(draft,[7,3],()=>{},10);
  assert.deepEqual(out.draft.scenes.map(s=>s.seconds),[7,3]);
  assert.deepEqual(out.changes.map(c=>[c.title,c.from,c.to]),[['A',4,7],['B',6,3]]);
});
