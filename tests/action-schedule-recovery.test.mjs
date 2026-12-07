import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeActionSchedule,movementConflicts} from '../app/shared/action-schedule-repair.ts';
import {proposeLegacyRecovery,missingContentIssue} from '../app/server/creative/recovery-proposals.mjs';
const dependencies=(previous=[],next=[])=>({previous,next,concurrent:[],requires:[],conflicts:[]});
const action=(id,start,end,previous=[],channel='legs')=>({id,name:id,subjectId:'mateo',channel,timing:{type:'interval',start,end},dependencies:dependencies(previous),visualStates:[{at:0,description:'first'},{at:1,description:'last'}]});
const sequence=(id,actions,extra={})=>({id,kind:'character',method:'frames',start:0,end:8,speed:1,loop:false,actionSchemaVersion:1,actions,...extra});
const shot=sequences=>({seconds:8,sequences,motions:[],motionIntents:[]});
test('dependency ordering repairs a same-channel collision without changing durations or local states',()=>{
 const draft=shot([sequence('a',[action('walk',0,5)]),sequence('b',[action('enter',0,3,['walk'])])]);
 const original=structuredClone(draft);
 const result=proposeActionSchedule(draft);
 assert.equal(result.conflicts.length,1);
 assert.deepEqual(result.edits,[{sequenceId:'b',actionId:'enter',name:'enter',before:{type:'interval',start:0,end:3},after:{type:'interval',start:5,end:8}}]);
 assert.deepEqual(draft,original);
 draft.sequences[1].actions[0].timing=result.edits[0].after;
 assert.equal(movementConflicts(draft.sequences).length,0);
 assert.deepEqual(draft.sequences[1].actions[0].visualStates,original.sequences[1].actions[0].visualStates);
});
test('scheduler handles sequence-local clocks and speed once',()=>{
 const draft=shot([sequence('a',[action('walk',0,4)]),sequence('b',[action('enter',0,4,['walk'])],{start:1,speed:2})]);
 const result=proposeActionSchedule(draft);
 assert.deepEqual(result.edits[0]?.after,{type:'interval',start:6,end:10});
});
test('ambiguous order, cycles, insufficient time, concurrent dependencies and authored full-frame motion are never auto-retimed',()=>{
 const make=(previous=[],extra={})=>shot([sequence('a',[action('walk',0,5)]),sequence('b',[action('enter',0,3,previous)],extra)]);
 for(const [draft,reason] of [[make(),/no explicit relative order/],[make(['walk'],{end:7}),/No feasible/],[make(['walk'],{fullFrame:true}),/full-frame/]]){
   const result=proposeActionSchedule(draft);assert.equal(result.edits.length,0);assert.match(result.reason,reason);
 }
 const cycle=make(['walk']);cycle.sequences[0].actions[0].dependencies.previous=['enter'];
 assert.match(proposeActionSchedule(cycle).reason,/Circular/);
 const concurrent=make(['walk']);concurrent.sequences[0].actions[0].dependencies.concurrent=['enter'];
 assert.match(proposeActionSchedule(concurrent).reason,/concurrent/);
 const independent=shot([sequence('a',[action('walk',0,5),action('talk',0,3,[],'mouth')])]);
 assert.equal(proposeActionSchedule(independent).conflicts.length,0);
});
const composition=(id,name,end,actions=[])=>({id,name,kind:'background',fullFrame:true,method:'frames',start:0,end,speed:1,loop:false,actions,actionSchemaVersion:1,description:name,poses:['0s: first','2s: last'],continuity:'Same outfit'});
const rawAction=(id)=>{const a=action(id,0,2);delete a.id;return {...a,key:id};};
function nested(){
 const sequences=[composition('q1','Corridor',8,[rawAction('walk')]),{id:'c2',name:'Enter elevator',kind:'camera',method:'procedural',start:0,end:.5,subjectId:'mateo'},composition('q2','Elevator entry',8,[rawAction('enter')]),composition('q3','Impossible stop',7),composition('q4','Doors part',7)];
 return {environments:[{name:'Tower',identity:{id:'tower'}}],scenes:[{title:'After Hours',seconds:30,environment:'Tower',production:{id:'scene',shots:[{id:'original',title:'Leaving the floor',seconds:8,fields:[],characterIds:['mateo'],objectIds:['tower','phone'],dialogue:[],motions:[],assets:[],reuseIds:[],style:[],sequences,motionIntents:[{id:'enter-intent',start:0,end:3,sequenceIds:['q2'],actionIds:['enter']}]}]}}]};
}
test('legacy recovery proposes four independent shots without silently importing missing content',()=>{
 const raw=nested(),before=structuredClone(raw);
 const result=proposeLegacyRecovery(raw);
 assert.ok(result);
 const shots=result.candidate.scenes[0].production.shots;
 assert.deepEqual(shots.map(s=>s.seconds),[8,8,7,7]);
 assert.equal(shots[0].id,'original');
 assert.deepEqual(shots.flatMap(s=>s.sequences.map(q=>q.id)),['q1','c2','q2','q3','q4']);
 assert.equal(shots[1].motionIntents[0].id,'enter-intent');
 assert.deepEqual(shots.flatMap(s=>s.sequences.flatMap(q=>q.actions??[])),raw.scenes[0].production.shots[0].sequences.flatMap(q=>q.actions??[]));
 assert.ok(shots.every(s=>!s.objectIds.includes('tower')));
 assert.match(missingContentIssue(result.candidate,{duration:187}),/157s missing/);
 assert.deepEqual(raw,before);
 assert.equal(missingContentIssue(result.candidate,{duration:30}),null);
});
test('structural proposal refuses cross-shot dependencies or unclear overlays',()=>{
 const raw=nested();raw.scenes[0].production.shots[0].sequences[2].actions[0].dependencies.previous=['walk'];
 assert.equal(proposeLegacyRecovery(raw),null);
 const ambiguous=nested();ambiguous.scenes[0].production.shots[0].sequences.push({id:'overlay',kind:'object'});
 assert.equal(proposeLegacyRecovery(ambiguous),null);
});

test('collision repair leaves unrelated ordering problems untouched',()=>{
 const draft=shot([sequence('a',[action('walk',0,5),action('enter',0,3,['walk'])]),
   sequence('b',[action('gesture',0,4,[],'arms'),action('look',0,2,['gesture'],'head')])]);
 const result=proposeActionSchedule(draft);
 assert.deepEqual(result.edits.map(e=>e.actionId),['enter']);
 assert.deepEqual(result.edits[0].after,{type:'interval',start:5,end:8});
});
test('collision repair propagates timing only to affected ordered dependents',()=>{
 const draft=shot([sequence('a',[action('walk',0,3),action('enter',0,2,['walk']),
   action('speak',2,3,['enter'],'mouth')])]);
 const result=proposeActionSchedule(draft);
 assert.deepEqual(result.edits.map(e=>[e.actionId,e.after.start,e.after.end]),[['enter',3,5],['speak',5,6]]);
});
