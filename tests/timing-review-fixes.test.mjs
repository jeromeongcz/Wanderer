// Regressions from the pre-merge review of speech and timing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {splitSeconds,planSpeechRebalance,planShotRebalance,manualShotRetime,retimeShot} from '../app/server/creative/speech-rebalance.mjs';
import {sceneBasis,renewPlanningReceipts} from '../app/server/creative/staged.mjs';
import {configDefault} from '../app/shared/creative.ts';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');
const shot=(id,seconds,narration='',sequences=[])=>({id,title:id,seconds,fields:{Narration:narration},dialogue:[],sequences,motions:[],motionIntents:[]});
const scene=(n,seconds,narration,shots)=>({title:'S'+n,seconds,beat:'b',narration,dialogue:[],characters:[],environment:'E',sourceIds:[],production:{id:'p'+n,shots}});
const total=values=>values.reduce((a,b)=>a+b,0);

test('shot lengths never add up to more than the scene',()=>{
  for(const [olds,length] of [[[20,1,1],5],[[9,1,1,1],4],[[30,1],2]]){
    const parts=splitSeconds(olds,length);
    assert.equal(total(parts),length,olds.join());assert.ok(parts.every(v=>v>=1));
  }
});

test('a scene keeps one second for each of its shots',()=>{
  const draft={scenes:[scene(1,3,words(20),[shot('a',3,words(20))]),scene(2,6,'',[shot('b',2),shot('c',2),shot('d',2)])]};
  const result=planSpeechRebalance(draft,()=>{});
  assert.deepEqual(result.draft.scenes.map(s=>s.seconds),[6,3]);
});

test('actions and action cycles move with their shot',()=>{
  const next=retimeShot(shot('a',8,'',[{id:'q',kind:'background',fullFrame:true,start:0,end:8,actionCycle:{duration:4,phase:2},
    actions:[{timing:{type:'interval',start:5,end:8},progression:[{at:2}],visualStates:[{at:1}],transition:{duration:1}},{timing:{type:'event',at:6}}]}]),4);
  const [first,second]=next.sequences[0].actions;
  assert.deepEqual(first.timing,{type:'interval',start:2.5,end:4});
  assert.deepEqual([first.progression[0].at,first.visualStates[0].at,first.transition.duration,second.timing.at],[1,.5,.5,3]);
  assert.deepEqual(next.sequences[0].actionCycle,{duration:2,phase:1});
});

test('a shot whose length does not change keeps its authored pauses',()=>{
  const cue={id:'c',kind:'narration',method:'audio',start:2,end:4,description:'Hello.'};
  const draft={scenes:[scene(1,10,'Hello.',[shot('a',4,'Hello.',[cue]),shot('b',2),shot('c',4)])]};
  const out=manualShotRetime(draft,0,[4,3,3],()=>{});
  assert.deepEqual(out.draft.scenes[0].production.shots[0].sequences[0],cue);
});

test('rebalancing scenes and shots together keeps every plan current',()=>{
  const p={title:'T',title_custom:0,premise:'P',kind:'Original short story',format:'16:9'},config={...configDefault,duration:20};
  const old={title:'T',logline:'L',storyArc:'A',characters:[],environments:[{name:'E',description:'E'}],props:[],artDirection:{fields:{}},continuity:'',
    scenes:[scene(1,8,words(10),[shot('a',2,words(10)),shot('b',6)]),scene(2,4,words(20),[shot('c',4,words(20))]),scene(3,8,'',[shot('d',8)])]};
  old.stagedPlanning={approvedScript:'x',planned:Object.fromEntries(old.scenes.map(s=>[s.production.id,sceneBasis(old,s,p,config)]))};
  const next=planShotRebalance(planSpeechRebalance(old,()=>{}).draft,0,()=>{}).draft;
  assert.deepEqual(renewPlanningReceipts(old,next,p,config).replanScenes,[]);
});
