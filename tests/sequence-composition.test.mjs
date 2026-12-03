import test from 'node:test';
import assert from 'node:assert/strict';
import {applyComposition,normalizeComposition} from '../app/server/sequence/composition.mjs';
const shots=[
 {id:'wide',title:'Wide',seconds:5,layers:[{id:'bg',kind:'background',start:0,end:5},{id:'hero',kind:'character'},{id:'prop',kind:'object',attach:{parent:'hero'}}],
  audio:[{id:'line',src:'voice',start:.5,duration:3,offset:0,gain:.8}],cues:[{start:.6,end:3.1,text:'A voice'}]},
 {id:'close',title:'Close',seconds:3,layers:[{id:'bg2',kind:'background',start:0,end:3}],audio:[],cues:[]},
];
test('non-destructive timeline order, crop, track visibility and audio remain deterministic',()=>{
 const before=structuredClone(shots);
 const plan=normalizeComposition(shots,[{id:'close'},{id:'wide',start:1,end:3,hidden:['hero'],audio:{line:.5}}]);
 const [close,wide]=applyComposition(shots,plan);
 assert.equal(close.id,'close');assert.equal(wide.seconds,2);assert.equal(wide.sourceOffset,1);
 assert.deepEqual(wide.layers.map(x=>x.id),['bg']);
 assert.deepEqual(wide.audio,[{id:'line',src:'voice',start:0,duration:2,offset:.5,gain:.4}]);
 assert.deepEqual(wide.cues,[{start:0,end:2,text:'A voice'}]);
 assert.deepEqual(shots,before);
 assert.equal(normalizeComposition(shots,shots.map(q=>({id:q.id}))),null);
});
test('timeline validation rejects stale tracks, duplicate shots, bad trims and uncovered backgrounds',()=>{
 for(const invalid of [{hidden:['bg']},{audio:{unknown:.5}},{audio:{line:1.5}},{start:4,end:1},{start:-1},{hidden:['outside']}]){
  assert.throws(()=>normalizeComposition(shots,[{id:'wide',...invalid},{id:'close'}]));
 }
 assert.throws(()=>normalizeComposition(shots,[{id:'wide'},{id:'wide'}]),/every shot once/);
});
