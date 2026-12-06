import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPrompt, configDefault, settingsInput } from '../app/server/creative/schema.mjs';

const project={title:'T',kind:'Folklore',format:'16:9',premise:'p'};
const ask=extra=>buildPrompt(project,{...configDefault,...extra},null,null,'',null);
test('AI plans are asked for several shots per scene and full-frame states for meaningful movement',()=>{
  assert.match(ask(),/normally 2 or 3/);
  assert.match(ask({shotsPerScene:3}),/Give every scene 3 shots/);
  const sequencePrompt=ask({details:{research:'disabled',fields:{'Production plan format':'Sequences'}}});
  assert.match(sequencePrompt,/Use method "static" with one image when the shot has no meaningful visual change/);
  assert.match(sequencePrompt,/use method "frames" with ordered complete compositions for meaningful character, object or environmental visual changes/);
  assert.doesNotMatch(ask(),/frames sequence/);
});
test('the shots-per-scene setting is validated, and AI decides is not stored',()=>{
  assert.equal(settingsInput({...configDefault,shotsPerScene:3}).shotsPerScene,3);
  assert.equal(settingsInput({...configDefault,shotsPerScene:0}).shotsPerScene,undefined);
  assert.throws(()=>settingsInput({...configDefault,shotsPerScene:9}),/shots per scene/);
});
