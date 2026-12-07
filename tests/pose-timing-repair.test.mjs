import test from 'node:test';
import assert from 'node:assert/strict';
import {newSequence} from '../app/shared/sequences.ts';
import {proposeFinalPoseTiming,proposeFinalPoseRepairs} from '../app/shared/pose-timing-repair.ts';
import {sequenceReadiness} from '../app/shared/sequence-readiness.ts';
import {poseDurations} from '../app/shared/image-generation-v2.ts';
import {sequenceFramesAt} from '../app/shared/sequence-frame.ts';
const seq=(end=7,poses=['0s - first','3s - second',end+'s - final'])=>({...newSequence(end),name:'Complete shot',fullFrame:true,method:'frames',poses,frameHint:poses.length});
test('twelve synthetic endpoint blockers are repaired together without altering source or shot duration',()=>{
  const draft={scenes:Array.from({length:3},(_,i)=>({title:'Scene '+i,production:{id:'scene-'+i,shots:Array.from({length:4},(_,j)=>({id:'shot-'+i+'-'+j,title:'Shot '+j,seconds:j%2?8:7,sequences:[{...seq(j%2?8:7),id:'seq-'+i+'-'+j}]}))}}))};
  const before=structuredClone(draft),result=proposeFinalPoseRepairs(draft);
  assert.equal(result.changes.length,12);assert.deepEqual(draft,before);
  for(const scene of result.draft.scenes)for(const shot of scene.production.shots){
    assert.equal(shot.sequences[0].poses.at(-1),(shot.seconds-.5)+'s - final');
    assert.deepEqual(sequenceReadiness(shot,'Cinematic',24),[]);
    assert.deepEqual(sequenceReadiness(shot,'Cinematic',30),[]);
  }
  assert.equal(proposeFinalPoseRepairs(result.draft).changes.length,0);
  const one=proposeFinalPoseRepairs(draft,new Set([result.changes[0].id]));
  assert.equal(one.changes.length,1);assert.deepEqual(one.draft.scenes.slice(1),before.scenes.slice(1));
});
test('short holds preserve all presentation frames; ambiguous schedules remain unchanged',()=>{
  const fix=proposeFinalPoseTiming(seq(1,['0s - first','0.8s - second','1s - final']));
  assert.ok(fix);assert.ok(fix.to>.8&&fix.to<1);
  const durations=poseDurations(fix.poses,3,0,1);
  for(const fps of [24,30]){
    const layer={start:0,end:1,speed:1,phase:0,loop:false,hold:true,frames:durations.map((duration,i)=>({src:String(i),duration}))};
    const visible=new Set(Array.from({length:fps},(_,i)=>sequenceFramesAt(layer,i/fps,fps)[0]?.index));
    assert.deepEqual([...visible],[0,1,2]);
  }
  for(const invalid of [seq(1,['0s - first','0.999s - second','1s - final']),seq(1,['0s - first','2s - final']),seq(1,['first','1s - final']),seq(1,['0s - first','1s - first']),{...seq(),loop:true},{...seq(),fullFrame:false}])
    assert.equal(proposeFinalPoseTiming(invalid),null);
});
test('shot-relative nonzero start and authored speed remain untouched',()=>{
  const s={...seq(8,['2s - first','6s - second','8s - final']),start:2,speed:2};
  const fix=proposeFinalPoseTiming(s);assert.equal(fix.to,7.5);assert.equal(s.speed,2);assert.equal(s.poses.at(-1),'8s - final');
});

test('negligible floating-point boundary drift is repaired as one grouped proposal; real overruns are not guessed',()=>{
  const s={...seq(8,['2.000000000000001s - first','6s - second','8.000000000000002s - final']),start:2};
  const fixed=proposeFinalPoseTiming(s);
  assert.deepEqual(fixed.poses,['2s - first','6s - second','7.5s - final']);
  assert.deepEqual(fixed.edits.map(x=>x.index),[0,2]);
  assert.equal(proposeFinalPoseTiming({...s,poses:fixed.poses}),null);
  assert.equal(proposeFinalPoseTiming({...s,poses:['2s - first','6s - second','8.001s - final']}),null);
  const first=proposeFinalPoseTiming({...s,poses:['2.000000000000001s - first','6s - second','7.5s - final']});
  assert.deepEqual(first.edits.map(x=>x.index),[0]);
  assert.deepEqual(first.poses,fixed.poses);
});

test('duplicate persistent scope IDs are not automatically changed or repaired',()=>{
  const draft={scenes:[{title:'One',production:{id:'one',shots:[{id:'shot',title:'One',seconds:7,sequences:[{...seq(),id:'shared-seq'}]}]}},{title:'Two',production:{id:'two',shots:[{id:'shot',title:'Two',seconds:7,sequences:[{...seq(),id:'shared-seq'}]}]}}]};
  const result=proposeFinalPoseRepairs(draft);
  assert.equal(result.changes.length,0);
  assert.deepEqual(result.draft,draft);
});
