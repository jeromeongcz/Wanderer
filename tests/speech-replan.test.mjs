// Targeted AI replanning: the request, the local validation of returned proposals and the apply step. The model is mocked.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildReplanRequest,validateReplanProposal,applyReplanProposal} from '../app/server/creative/speech-replan.mjs';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');
const shot=(id,seconds,narration='')=>({id,title:'Shot '+id,seconds,fields:{Narration:narration},dialogue:[],sequences:[],motions:[],motionIntents:[]});
const draft=()=>({scenes:[{title:'Four Tomorrow',seconds:8,narration:words(20),dialogue:[{speaker:'Mara',line:words(5)}],production:{id:'s1',shots:[shot('a',4,words(20)),shot('b',2),shot('c',2)]}}]});

test('the request holds only the scene timing facts and the protected rules',()=>{
  const req=buildReplanRequest(draft(),[0]);
  assert.equal(req.kind,'speech-timing-replan');
  assert.ok(req.protected.includes('approved narration and dialogue wording'));
  assert.equal(req.scenes[0].shots.length,3);
  assert.equal(req.scenes[0].shots[0].speechSeconds,9);
});

test('a valid mocked proposal passes and is applied with the totals kept',()=>{
  const d=draft();
  const proposal={scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:5},{shotId:'b',seconds:2},{shotId:'c',seconds:1}]}]};
  assert.deepEqual(validateReplanProposal(proposal,d,[0]),[]);
  const next=applyReplanProposal(d,proposal,()=>{});
  assert.deepEqual(next.scenes[0].production.shots.map(q=>q.seconds),[5,2,1]);
  assert.equal(next.scenes[0].seconds,8);
  assert.equal(next.scenes[0].narration,d.scenes[0].narration,'wording is unchanged');
});

test('a proposal that changes wording, speakers, identity, order or totals is rejected',()=>{
  const d=draft();
  assert.match(validateReplanProposal({scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:4},{shotId:'b',seconds:2},{shotId:'c',seconds:2}],narration:'New words.'}]},d,[0]).join(' '),/Unexpected scene field|tried to change wording/);
  assert.match(validateReplanProposal({scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:4,line:'Changed.'},{shotId:'b',seconds:2},{shotId:'c',seconds:2}]}]},d,[0]).join(' '),/tried to change wording/);
  assert.match(validateReplanProposal({scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:5},{shotId:'b',seconds:2},{shotId:'c',seconds:2}]}]},d,[0]).join(' '),/add up to 9s/);
  assert.match(validateReplanProposal({scenes:[{sceneId:'s1',shots:[{shotId:'x',seconds:4},{shotId:'b',seconds:2},{shotId:'c',seconds:2}]}]},d,[0]).join(' '),/keep its identity and order/);
  assert.match(validateReplanProposal({scenes:[{sceneId:'other',shots:[]}]},d,[0]).join(' '),/outside the selected scope/);
  assert.match(validateReplanProposal({scenes:[{sceneId:'s1',shots:[{shotId:'a',seconds:4},{shotId:'b',seconds:2},{shotId:'c',seconds:2}]}],scope:'all'},d,[0]).join(' '),/Unexpected field "scope"/);
});
