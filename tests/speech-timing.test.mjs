// The shared speech timing analysis, overlap rules and the speech-aware planner instructions.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {estimateSeconds,compareTiming,sceneTiming,speechOverlaps} from '../app/shared/speech-timing.ts';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');

test('one estimator: 145 words per minute, rounded up, empty speech is zero',()=>{
  assert.equal(estimateSeconds(words(145)),60);
  assert.equal(estimateSeconds(words(20)),9);
  assert.equal(estimateSeconds('   '),0);
});

test('surplus and deficit are reported against the allocated time',()=>{
  assert.deepEqual(compareTiming(17,20),{allocated:17,speech:20,surplus:0,deficit:3});
  assert.deepEqual(compareTiming(20,9),{allocated:20,speech:9,surplus:11,deficit:0});
  assert.equal(sceneTiming({seconds:20,narration:'',dialogue:[{line:words(145)}]}).deficit,40);
});

test('overlaps: narration with dialogue, two dialogue lines and one speaker overlapping are refused',()=>{
  const cue=(id,kind,start,end,speaker='Mara',shotId='q1')=>({id,kind,speaker,start,end,shotId});
  assert.equal(speechOverlaps([cue('n','narration',0,4,null),cue('d','dialogue',2,5)]).length,1);
  assert.equal(speechOverlaps([cue('d1','dialogue',0,3,'Mara'),cue('d2','dialogue',2,4,'Eli')])[0].reason,'Two dialogue lines overlap.');
  assert.equal(speechOverlaps([cue('d1','dialogue',0,3,'Mara'),cue('d2','dialogue',2,4,'Mara')])[0].reason,'The same speaker overlaps.');
});

test('touching cues and cues in different shots do not overlap',()=>{
  assert.deepEqual(speechOverlaps([{id:'a',kind:'dialogue',speaker:'Mara',start:0,end:2,shotId:'q1'},{id:'b',kind:'dialogue',speaker:'Eli',start:2,end:4,shotId:'q1'}]),[]);
  assert.deepEqual(speechOverlaps([{id:'a',kind:'dialogue',speaker:'Mara',start:0,end:4,shotId:'q1'},{id:'b',kind:'dialogue',speaker:'Eli',start:1,end:3,shotId:'q2'}]),[]);
});

test('the planner is told to fit speech into shot time without rewriting approved wording',async()=>{
  const {scenePlanningPrompt}=await import('../app/server/creative/staged.mjs');
  const {configDefault}=await import('../app/shared/creative.ts');
  const p={title:'T',title_custom:0,premise:'P',kind:'Original short story',format:'16:9'};
  const scene={title:'S',seconds:20,beat:'B',narration:words(20),dialogue:[{speaker:'Mara',line:words(10)}],characters:['Mara'],environment:'Station',sourceIds:[]};
  const draft={title:'T',logline:'L',storyArc:'A',characters:[{name:'Mara',description:'K',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'E',identity:{id:'env'}}],props:[],scenes:[scene],artDirection:{fields:{}},continuity:''};
  const text=scenePlanningPrompt(draft,scene,p,{...configDefault,duration:20,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}});
  assert.match(text,/about 145 words per minute/);
  assert.match(text,/Never overlap narration with dialogue/);
  assert.match(text,/preserve approved speech verbatim/);
});

test('planning receipts: changing scene length invalidates them, and the instruction text does not',async()=>{
  const {sceneBasis,scriptFingerprint}=await import('../app/server/creative/staged.mjs');
  const {configDefault}=await import('../app/shared/creative.ts');
  const p={title:'T',title_custom:0,premise:'P',kind:'Original short story',format:'16:9'};
  const config={...configDefault,duration:20,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const scene={title:'S',seconds:20,beat:'B',narration:words(20),dialogue:[],characters:[],environment:'Station',sourceIds:[]};
  const draft={title:'T',logline:'L',storyArc:'A',characters:[],environments:[{name:'Station',description:'E',identity:{id:'env'}}],props:[],scenes:[scene],artDirection:{fields:{}},continuity:''};
  const before=sceneBasis(draft,scene,p,config);
  assert.equal(sceneBasis(draft,scene,p,config),before,'the same inputs give the same receipt basis');
  const longer={...draft,scenes:[{...scene,seconds:21}]};
  assert.notEqual(sceneBasis(longer,longer.scenes[0],p,config),before,'a new scene length makes the old receipt stale');
  assert.equal(typeof scriptFingerprint(draft,p,config),'string');
});
