import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageEngine } from '../app/client/job-engine.ts';

test('image jobs are shown as ComfyUI with the model they are using now',()=>{
  assert.deepEqual(imageEngine({name:'Sequence visuals · 3 images',state:'running',stage:'Image 3 of 3 · Mara · frame 3 · Animagine XL · step 22 of 28'}),{engine:'ComfyUI',model:'Animagine XL'});
  assert.equal(imageEngine({name:'Local image · Stable Diffusion XL',state:'running',stage:'Checking ComfyUI'}).model,'Stable Diffusion XL');
  assert.equal(imageEngine({name:'Local images · 2 assets',state:'running',stage:'Waiting'}).model,'Loading the image model');
  assert.equal(imageEngine({name:'Sequence visuals · 3 images',state:'completed',stage:'Saved'}).model,'','a finished job is not loading anything');
  assert.equal(imageEngine({name:'Native export',state:'running',stage:'Rendering'}),null);
  assert.equal(imageEngine(undefined),null);
});
