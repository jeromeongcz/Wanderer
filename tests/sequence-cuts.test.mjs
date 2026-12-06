import test from 'node:test';
import assert from 'node:assert/strict';
import {cutSequences,newSequence,trimSequence,plannedFrames} from '../app/shared/sequences.ts';
import {poseDurations} from '../app/shared/image-generation-v2.ts';
const source={...newSequence(7),kind:'character',method:'frames',poses:['0s - look down','2s - lift eyes','5s - turn toward window'],frameHint:3};
test('splitting a shot carries the active pose and rebases later pose times',()=>{
 const [clip]=cutSequences([source],3,7,true);
 assert.notEqual(clip.id,source.id);
 assert.deepEqual(clip.poses,['0s - lift eyes','2s - turn toward window']);
 assert.deepEqual(poseDurations(clip.poses,plannedFrames(clip,'Draft').count,clip.start,clip.end),[2,2]);
 assert.deepEqual(source.poses,['0s - look down','2s - lift eyes','5s - turn toward window']);
});
test('a clip cut entirely inside a held pose uses one image instead of invalid duplicate motion frames',()=>{
 const clip=trimSequence(source,.5,1.5);
 assert.equal(clip.start,.5);assert.equal(clip.end,1.5);
 assert.equal(clip.method,'static');assert.equal(clip.frameHint,1);
 assert.match(clip.positive,/look down/);
});
test('splitting rebases retained action events to the new sequence start',()=>{
 const action={id:'event-1',timing:{type:'event',at:3,eventKind:'trigger'}};
 const sequence={...newSequence(7),kind:'environment',actionSchemaVersion:1,actions:[action]};
 const [clip]=cutSequences([sequence],2,5);
 assert.equal(clip.actions[0].timing.at,1);
 assert.equal(sequence.actions[0].timing.at,3);
});
test('copying sequences remaps action identities and cross-sequence dependencies',()=>{
 const deps={previous:[],next:[],concurrent:[],requires:[],conflicts:[]};
 const first={id:'a1',dependencies:{...deps,next:['a2']},timing:{type:'event',at:1,eventKind:'trigger'}};
 const second={id:'a2',dependencies:{...deps,previous:['a1']},timing:{type:'event',at:2,eventKind:'trigger'}};
 const source=[{...newSequence(4),id:'s1',actionSchemaVersion:1,actions:[first]},{...newSequence(4),id:'s2',actionSchemaVersion:1,actions:[second]}];
 const actionMap=new Map(),copies=cutSequences(source,0,4,true,actionMap);
 const copiedIds=copies.flatMap(s=>s.actions.map(a=>a.id));
 assert.equal(new Set(copiedIds).size,2);
 assert.equal(copies[0].actions[0].dependencies.next[0],copies[1].actions[0].id);
 assert.equal(copies[1].actions[0].dependencies.previous[0],copies[0].actions[0].id);
 assert.equal(actionMap.get('a1'),copies[0].actions[0].id);
 assert.equal(actionMap.get('a2'),copies[1].actions[0].id);
});
