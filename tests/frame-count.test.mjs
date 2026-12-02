import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newSequence, plannedFrames } from '../app/shared/sequences.ts';

const walk=extra=>({...newSequence(3),method:'frames',action:'walk',frameHint:5,poses:['a','b','c','d','e'],...extra});
test('the image count shown for a sequence follows the pose lines, request, quality and length',()=>{
  assert.equal(plannedFrames(walk(),'Cinematic').count,5);
  const repeated=plannedFrames(walk({poses:['a','b','c','b','d']}),'Cinematic');
  assert.equal(repeated.count,4);assert.match(repeated.why,/4 different pose lines/);
  assert.match(plannedFrames(walk(),'Draft').why,/Draft quality/);
  const short=plannedFrames(walk({end:0.4}),'Cinematic');
  assert.equal(short.count,4);assert.match(short.why,/length/);
  assert.equal(plannedFrames(walk({poses:[]}),'Cinematic').count,2);
  assert.equal(plannedFrames(walk({method:'static'}),'Cinematic').count,1);
  assert.equal(plannedFrames(walk({method:'procedural'}),'Cinematic').count,0);
});
