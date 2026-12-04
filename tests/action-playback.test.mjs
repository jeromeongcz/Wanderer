import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleActionOccurrence,actionStateAtFrame} from '../app/shared/action-playback.ts';

const action=(overrides={})=>({id:'act',speed:1,timing:{type:'interval',start:0,end:.2},initialState:'ready',progression:[{at:.1,state:'moving'}],keyStates:[],finalState:'done',transition:{duration:.08,easing:'ease-in-out'},...overrides});

test('action presentation obeys authored interval and preserves useful final hold at 24 and 30 fps',()=>{
  for(const fps of [24,30]){
    const scheduled=scheduleActionOccurrence(action(),{actionId:'act',type:'interval',startMs:0,endMs:200},fps);
    assert.equal(scheduled.startFrame,0);
    assert.equal(scheduled.endFrame,Math.ceil(.2*fps));
    const final=scheduled.states.find(x=>x.state==='done');
    assert.ok(final);
    assert.ok(final.endFrame-final.startFrame>=1);
    assert.equal(actionStateAtFrame(scheduled,scheduled.endFrame),null);
  }
});

test('sub-frame intervals are warned and never extended',()=>{
  for(const fps of [24,30]){
    const scheduled=scheduleActionOccurrence(action(),{actionId:'act',type:'interval',startMs:1,endMs:2},fps);
    assert.equal(scheduled.startFrame,Math.ceil(fps/1000-1e-9));
    assert.equal(scheduled.endFrame,Math.ceil(2*fps/1000-1e-9));
    assert.ok(scheduled.warnings.length>0);
    assert.equal(scheduled.states.length,0);
  }
});

test('action speed changes state cadence without changing evaluator boundaries',()=>{
  const occurrence={actionId:'act',type:'interval',startMs:0,endMs:400};
  const normal=scheduleActionOccurrence(action({timing:{type:'interval',start:0,end:.4}}),occurrence,30);
  const faster=scheduleActionOccurrence(action({speed:2,timing:{type:'interval',start:0,end:.4}}),occurrence,30);
  assert.equal(normal.startFrame,faster.startFrame);
  assert.equal(normal.endFrame,faster.endFrame);
  assert.ok(actionStateAtFrame(faster,2)?.state==='moving');
});

test('explicit visual states play in authored order at their saved times',()=>{
  const walking=action({timing:{type:'interval',start:0,end:3},visualStates:[
    {id:'plant',at:0,description:'Foot plants',prompt:''},
    {id:'shift',at:1,description:'Weight shifts',prompt:''},
    {id:'land',at:2,description:'Next foot lands',prompt:''},
  ]});
  const scheduled=scheduleActionOccurrence(walking,{actionId:'act',type:'interval',startMs:0,endMs:3000},30);
  assert.deepEqual(scheduled.states.map(state=>[state.assetIndex,state.startFrame,state.endFrame]),[[0,0,30],[1,30,60],[2,60,90]]);
  assert.equal(actionStateAtFrame(scheduled,45)?.state,'Weight shifts');
});
