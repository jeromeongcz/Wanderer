import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPrompt, configDefault, settingsInput } from '../app/server/creative/schema.mjs';
import {inspectProduction} from '../app/shared/creative-review.ts';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';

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
test('actions-per-shot format offers AI choice or a checked minimum of two or three',()=>{
  const sequence={details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  assert.match(ask({...sequence,minActionsPerShot:2}),/Each shot must contain at least 2 distinct structured actions/);
  assert.match(ask({...sequence,minActionsPerShot:3}),/Each shot must contain at least 3 distinct structured actions/);
  assert.match(ask({...sequence,minActionsPerShot:3}),/visualStates.at value is elapsed seconds from that action's start/);
  assert.match(ask(sequence),/Let the story determine how many distinct structured actions/);
  assert.equal(settingsInput({...configDefault,minActionsPerShot:2}).minActionsPerShot,2);
  assert.equal(settingsInput({...configDefault,minActionsPerShot:3}).minActionsPerShot,3);
  assert.equal(settingsInput({...configDefault,minActionsPerShot:0}).minActionsPerShot,undefined);
  assert.throws(()=>settingsInput({...configDefault,minActionsPerShot:1}),/actions per shot/);
});
test('review identifies each shot below the selected action minimum without discarding the draft',()=>{
  const draft=forestPlan({withActions:true});
  const config={...configDefault,duration:8,minActionsPerShot:2,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const review=inspectProduction({draft,config,kind:'Folklore',concept:'Forest story',library:[]});
  const missing=review.issues.filter(x=>x.severity==='Blocking'&&x.text.includes('planned action'));
  assert.equal(missing.length,2);
  assert.deepEqual(missing.map(x=>x.shotId),['shot-0-0','shot-0-1']);
  assert.match(missing[0].text,/has 1 planned action; add at least 2 distinct actions/);
  assert.match(missing[1].text,/has 0 planned actions; add at least 2 distinct actions/);
  const ai=inspectProduction({draft,config:{...config,minActionsPerShot:undefined},kind:'Folklore',concept:'Forest story',library:[]});
  assert.equal(ai.issues.filter(x=>x.text.includes('planned action')).length,0);
});
