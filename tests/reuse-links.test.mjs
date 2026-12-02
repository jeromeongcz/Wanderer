import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokenLink } from '../app/shared/creative-review.ts';
import { validateShot } from '../app/server/creative/production.mjs';

const lost='3f2b6c1a-9d4e-4b7a-8c21-5e0f9a7b6d43';
test('a shot or action name in a reuse link is not a lost library image',()=>{
  const library=[{id:'ref',approved:1,mime:'image/png'},{id:'draft',approved:null,mime:'image/png'}];
  assert.equal(brokenLink('shot_02a',library),false);
  assert.equal(brokenLink('ref',library),false);
  assert.equal(brokenLink('draft',library),true,'a real entry that is not approved still blocks');
  assert.equal(brokenLink(lost,library),true,'a library ID that no longer exists still blocks');
});
test('links invented by the AI are dropped; links the user made are kept',()=>{
  const raw={id:'s1',title:'The Fading',seconds:3,reuseIds:['shot_02a']};
  assert.deepEqual(validateShot(raw,[],[],{ai:true}).reuseIds,[]);
  assert.deepEqual(validateShot({...raw,reuseIds:[lost]},[],[]).reuseIds,[lost]);
});
