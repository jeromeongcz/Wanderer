import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPlanStash} from '../app/client/plan-stash.ts';

const storage=(values=new Map())=>({values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)});
const edit={version:3,baseConfig:{duration:30},baseDraft:{title:'Saved'},config:{duration:30},draft:{title:'Edited'},editJson:null};

test('unsaved plan edits survive leaving the planner and reloading, until dropped',()=>{
  const disk=storage(),stash=createPlanStash(()=>disk);
  stash.write('a',edit);
  assert.deepEqual(stash.read('a',3),edit);
  assert.deepEqual(createPlanStash(()=>disk).read('a',3),edit,'a reload reads them from storage');
  assert.equal(stash.read('b',3),null,'each project has its own copy');
  stash.drop('a');
  assert.equal(createPlanStash(()=>disk).read('a',3),null);
});

test('edits stay available after the saved plan moves on, but not against an older plan',()=>{
  const stash=createPlanStash(()=>storage());
  stash.write('a',edit);
  assert.equal(stash.read('a',5).version,3,'the planner can report the conflict');
  assert.equal(stash.read('a',1),null);
});

test('without usable storage, edits stay in memory and a reload is flagged as risky',()=>{
  const disk=storage();disk.values.set('wanderer.planEdits.a',JSON.stringify({...edit,draft:{title:'Older'}}));
  disk.setItem=()=>{throw new Error('Quota exceeded');};
  const stash=createPlanStash(()=>disk);
  stash.write('a',edit);
  assert.deepEqual(stash.read('a',3).draft,{title:'Edited'});
  assert.equal(stash.atRisk(),true);
  assert.equal(disk.values.size,0,'no older copy is left behind');
  stash.drop('a');
  assert.equal(stash.atRisk(),false);
});

test('damaged stored data is ignored',()=>{
  const disk=storage();disk.values.set('wanderer.planEdits.a','{not json');
  assert.equal(createPlanStash(()=>disk).read('a',3),null);
});
