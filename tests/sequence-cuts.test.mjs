import test from 'node:test';
import assert from 'node:assert/strict';
import {cutSequences,newSequence,trimSequence,plannedFrames} from '../app/shared/sequences.ts';
import {poseDurations} from '../app/shared/image-generation-v2.ts';
const source={...newSequence(7),kind:'character',method:'frames',poses:['0s - look down','2s - lift eyes','5s - turn toward window'],frameHint:3};
test('splitting a shot carries the active pose and rebases later pose times',()=>{
 const [clip]=cutSequences([source],3,7,true);
 assert.notEqual(clip.id,source.id);
 assert.deepEqual(clip.poses,['0s - lift eyes','2s - turn toward window']);
 assert.deepEqual(poseDurations(clip.poses,plannedFrames(clip,'Draft').count,clip.start,clip.end),[2,2]);
 assert.deepEqual(source.poses,['0s - look down','2s - lift eyes','5s - turn toward window']);
});
test('a clip cut entirely inside a held pose uses one image instead of invalid duplicate motion frames',()=>{
 const clip=trimSequence(source,.5,1.5);
 assert.equal(clip.start,.5);assert.equal(clip.end,1.5);
 assert.equal(clip.method,'static');assert.equal(clip.frameHint,1);
 assert.match(clip.positive,/look down/);
});
