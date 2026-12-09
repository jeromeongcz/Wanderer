// Approving a picture is also the user's acceptance of its visual checks (guided production relies on it).
import assert from 'node:assert/strict';
import test from 'node:test';
import {app,mockComfy} from './helpers/imagegen-fixtures.mjs';
import {sequenceControlFixture} from './helpers/sequence-control-fixture.mjs';

test('approving a complete-shot picture records that its visual checks passed',async t=>{
  const mock=await mockComfy();t.after(()=>mock.close());
  const f=await app(t,{mock}),project=await sequenceControlFixture(f,{fullFrame:true});
  const sheet=(await f.get(project.scope)).body;
  const frame=sheet.assets.find(a=>a.fullFrame&&a.candidates.length);
  assert.ok(frame,'a complete-shot frame with a picture exists');
  const current=(await f.get(project.scope)).body.assets.find(a=>a.fingerprint===frame.fingerprint);
  assert.notEqual(current.binding,null,'the picture is approved');
  const version=current.candidates[0];
  assert.equal(version.visualReview?.status,'accepted','approval records the acceptance');
  assert.ok(version.visualReview.checks.composition==='pass','required checks passed');
  assert.ok(version.visualReview.checks.progression==='not-applicable'||version.visualReview.checks.progression==='pass');
});
