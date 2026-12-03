import assert from 'node:assert/strict';
import test from 'node:test';
import {decodePng,encodePng} from '../app/server/imagegen/matte.mjs';
import {eraseCutout} from '../app/server/imagegen/erase-mask.mjs';
import {applySubjectMask} from '../app/server/imagegen/subject-mask.mjs';
function fixture(size,value){
 const rgba=Buffer.alloc(size*size*4);
 for(let i=0;i<size*size;i++)rgba.set(value(i),i*4);
 return encodePng({width:size,height:size,rgba});
}
test('subject masks keep original colors, remove backdrop, and cannot restore preexisting transparency',()=>{
 const input=fixture(8,i=>[80,62,45,i===24?128:255]);
 const mask=fixture(8,i=>i>=16&&i<48?[255,255,255,255]:[0,0,0,255]);
 const {png,removed}=applySubjectMask(input,mask);
 const {rgba}=decodePng(png);
 assert.equal(removed,.5);
 assert.deepEqual([...rgba.subarray(0,4)],[80,62,45,0]);
 assert.deepEqual([...rgba.subarray(4*24,4*25)],[80,62,45,128]);
 assert.deepEqual([...rgba.subarray(4*25,4*26)],[80,62,45,255]);
});
test('refuses wrong-size, empty and all-foreground masks',()=>{
 const original=fixture(8,()=>[100,120,130,255]);
 assert.throws(()=>applySubjectMask(original,fixture(4,()=>[128,0,0,255])),/dimensions/);
 for(const v of [0,255])assert.throws(()=>applySubjectMask(original,fixture(8,()=>[v,v,v,255])),/Could not separate/);
});

test('tighter cleanup removes faint mask confidence without touching solid pixels or original RGB',()=>{
 const original=fixture(8,()=>[80,62,45,255]);
 const mask=fixture(8,i=>{const v=i<16?0:i<32?48:i<48?160:255;return [v,v,v,255];});
 const plain=decodePng(applySubjectMask(original,mask).png).rgba;
 const tight=decodePng(applySubjectMask(original,mask,{tight:true}).png).rgba;
 assert.equal(plain[16*4+3],48);
 assert.deepEqual([...tight.subarray(16*4,17*4)],[80,62,45,0]);
 assert.ok(tight[32*4+3]<plain[32*4+3]);
 assert.deepEqual([...tight.subarray(48*4,49*4)],[80,62,45,255]);
});

test('manual erasing preserves RGB and rejects no-op or out-of-bounds edits',()=>{
 const image=fixture(64,i=>[80,62,45,i<64*8?0:255]);
 const out=decodePng(eraseCutout(image,[{radius:.04,points:[[.5,.5],[.6,.5]]}])).rgba;
 assert.deepEqual([...out.subarray(4*(32*64+32),4*(32*64+32)+4)],[80,62,45,0]);
 assert.equal(out[4*(40*64+18)+3],255);
 assert.throws(()=>eraseCutout(image,[{radius:.01,points:[[.1,.01]]}]),/already transparent/);
 assert.throws(()=>eraseCutout(image,[{radius:.03,points:[[2,.3]]}]),/Invalid/);
});

test('manual eraser restores alpha removed by an earlier stroke',()=>{
 const image=fixture(64,()=>[80,62,45,255]);
 const out=decodePng(eraseCutout(image,[{mode:'erase',radius:.04,points:[[.5,.5]]},{mode:'restore',radius:.04,points:[[.5,.5]]}])).rgba;
 assert.equal(out[4*(32*64+32)+3],255);
});
