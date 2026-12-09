import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseFullFrameMethod,selectShotReference} from '../app/shared/image-generation-v2.ts';

// Composition inheritance: a shot must not reuse the previous frame's pixels
// when its author asked for a new composition, or when continuity is off and
// no source was chosen explicitly.

test('a new composition never inherits the previous frame, even with continuity and an explicit source', () => {
  for (const opts of [
    {previous:true,reference:true,change:'new-composition'},
    {previous:true,reference:true,change:'new-composition',continuity:true,sourceExplicit:true},
  ]) {
    const choice = chooseFullFrameMethod(opts);
    assert.notEqual(choice.method, 'image-to-image', JSON.stringify(opts));
    assert.equal(choice.denoise, 1, JSON.stringify(opts));
    assert.match(choice.reason, /do not inherit/, JSON.stringify(opts));
  }
});

test('with continuity off and no explicit source, the previous frame is not inherited', () => {
  const choice = chooseFullFrameMethod({previous:true,reference:true,continuity:false,change:'subtle'});
  assert.equal(choice.method, 'reference-to-image');
  assert.equal(choice.denoise, 1);
});

test('an explicit source is still used when continuity is off, so the author keeps control', () => {
  const choice = chooseFullFrameMethod({previous:true,continuity:false,sourceExplicit:true,change:'subtle'});
  assert.equal(choice.method, 'image-to-image');
  assert.equal(choice.denoise, .4);
});

// Continuity source selection: an explicit framing or focus choice wins over
// the default score; a disabled or unavailable identity is never selected.

test('the focus target wins over the default score, and a disabled identity is never selected', () => {
  const candidates = [
    {id:'a',name:'Kael',kind:'character',enabled:true,available:true},
    {id:'b',name:'Temple',kind:'object',enabled:true,available:true},
    {id:'c',name:'Lantern',kind:'object',enabled:false,available:true},
  ];
  assert.equal(selectShotReference(candidates,'Kael in a portrait','object').selectedId, 'b');
  assert.equal(selectShotReference(candidates,'Kael in a close-up','object').selectedId, 'b');
  assert.equal(selectShotReference(candidates,'Lantern in a close-up','object').selectedId, 'b');
});
