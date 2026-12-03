import assert from 'node:assert/strict';
import {test} from 'node:test';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {recoverArtwork} from '../app/server/sequence/artwork-recovery.mjs';
import {planAssets,generationScope} from '../app/server/sequence/assets.mjs';

test('approved legacy shots with only procedural directions get deterministic still artwork',()=>{
  const draft=forestPlan();
  for(const shot of draft.scenes[0].production.shots){
    shot.sequences=shot.sequences.filter(s=>['character','camera','narration'].includes(s.kind))
      .map(s=>s.kind==='character'?{...s,method:'procedural'}:s);
  }
  const before=structuredClone(draft),recovered=recoverArtwork(draft);
  assert.deepEqual(draft,before);
  assert.deepEqual(recoverArtwork(draft),recovered);
  assert.equal(recovered.recovered.length,2);
  const plan=planAssets(recovered.draft,{quality:'Premium'});
  for(const shot of recovered.draft.scenes[0].production.shots){
    const keys=generationScope(plan,{shotId:shot.id});
    assert.ok(keys.some(k=>k.role==='background'));
    assert.ok(keys.some(k=>k.role==='character'&&k.alpha));
    assert.equal(shot.sequences.find(s=>s.kind==='background').end,shot.seconds);
    assert.ok(shot.sequences.some(s=>s.kind==='camera'&&s.method==='procedural'));
  }
  assert.equal(recoverArtwork(recovered.draft).recovered.length,0);
});

test('a shot that already requests artwork is untouched',()=>{
  const original=forestPlan();
  const recovered=recoverArtwork(original);
  assert.equal(recovered.recovered.length,0);
  assert.equal(recovered.draft,original);
});
