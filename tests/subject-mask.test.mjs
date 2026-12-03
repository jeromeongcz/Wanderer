import assert from 'node:assert/strict';
import test from 'node:test';
import {decodePng,encodePng} from '../app/server/imagegen/matte.mjs';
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
