import test from 'node:test';
import assert from 'node:assert/strict';
import {rebalanceSeconds,fitStateTimes,repairShotPlan} from '../app/server/creative/auto-repair.mjs';

test('durations are rebalanced to the exact total, in proportion, at least one second each',()=>{
 assert.deepEqual(rebalanceSeconds([5,5,5],14),[5,5,4]);
 assert.equal(rebalanceSeconds([4,4,4],14).reduce((n,s)=>n+s,0),14);
 assert.deepEqual(rebalanceSeconds([1,1,1],4)?.reduce((n,s)=>n+s,0),4);
 assert.equal(rebalanceSeconds([1,1,1],2),null,'cannot fit three shots into two seconds');
 assert.equal(rebalanceSeconds([0,3],3),null,'invalid input is left for the checks to report');
 assert.ok(rebalanceSeconds([9,1],6).every(s=>s>=1));
});

test('state times are kept when valid and spread evenly, in order, when they are not',()=>{
 assert.deepEqual(fitStateTimes([0,3],4),[0,3]);
 const spread=fitStateTimes([0,2,4],4);
 assert.deepEqual(spread.length,3);assert.equal(spread[0],0);assert.ok(spread.every((t,i)=>t<4&&(i===0||t>spread[i-1])));
 assert.equal(fitStateTimes([],4),null);
});

const shot=(title,seconds,cast,states)=>({title,seconds,characterIds:cast,objectIds:[],states,movements:[]});
const ctx={sceneSeconds:8,characterIds:['a','b'],propIds:['p'],nameOf:id=>id.toUpperCase()};

test('a registered character or prop that a state shows joins the shot, with a note',()=>{
 const input=[shot('One',8,['a'],[{at:0,visibleSubjectIds:['a','b','p']}])];
 const {shots,notes}=repairShotPlan(input,ctx);
 assert.deepEqual(shots[0].characterIds,['a','b']);assert.deepEqual(shots[0].objectIds,['p']);
 assert.equal(notes.length,2);
 assert.deepEqual(input[0].characterIds,['a'],'the input is not modified');
});

test('unknown identities are left for the checks to reject, not invented into the cast',()=>{
 const {shots,notes}=repairShotPlan([shot('One',8,['a'],[{at:0,visibleSubjectIds:['stranger']}])],ctx);
 assert.deepEqual(shots[0].characterIds,['a']);assert.deepEqual(notes,[]);
});

test('a small length miss is rebalanced and states are refit; a large one is left alone',()=>{
 const near=repairShotPlan([shot('A',4,['a'],[{at:0,visibleSubjectIds:[]},{at:3,visibleSubjectIds:[]}]),shot('B',3,['a'],[{at:0,visibleSubjectIds:[]}])],ctx);
 assert.equal(near.shots.reduce((n,s)=>n+s.seconds,0),8);assert.match(near.notes[0],/Rebalanced/);
 const far=repairShotPlan([shot('A',30,['a'],[{at:0,visibleSubjectIds:[]}])],ctx);
 assert.equal(far.shots[0].seconds,30);assert.deepEqual(far.notes,[]);
});

test('a last state with no screen time is spread through the shot',()=>{
 const {shots,notes}=repairShotPlan([shot('A',8,['a'],[{at:0,visibleSubjectIds:[]},{at:8,visibleSubjectIds:[]}])],ctx);
 assert.ok(shots[0].states[1].at<8);assert.match(notes[0],/spread evenly/);
});

test('a plan that needs no repair comes back unchanged with no notes',()=>{
 const input=[shot('A',8,['a'],[{at:0,visibleSubjectIds:['a']},{at:4,visibleSubjectIds:['a']}])];
 const {shots,notes}=repairShotPlan(input,ctx);
 assert.deepEqual(shots,input);assert.deepEqual(notes,[]);
});
