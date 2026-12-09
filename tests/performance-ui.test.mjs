import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateGeneration} from '../app/shared/image-generation-v2.ts';
import {coalesce} from '../app/shared/coalesce.ts';

const run=(model,quality,seconds)=>({model,quality,seconds});

test('a Draft average never leaks into a High estimate: each model and quality is measured on its own',()=>{
  const samples=[...[1,2,3].map(()=>run('sdxl','draft',10)),...[1,2,3].map(()=>run('sdxl','high',100))];
  const high=estimateGeneration(samples.filter(s=>s.quality==='high'),4);
  assert.equal(high.seconds,400);
  assert.equal(high.measured,true);
  assert.match(high.basis,/sdxl · high mean of 3 recorded images/);
  const draft=estimateGeneration(samples,4);
  assert.equal(draft.basis.startsWith('sdxl · draft'),true,'the group with the most recorded images is named');
});

test('fewer than three recorded images in every group falls back to planning time and says so',()=>{
  const est=estimateGeneration([run('sdxl','high',50),run('sdxl','high',60)],3);
  assert.equal(est.measured,false);
  assert.equal(est.seconds,540,'3 images at the 180 second fallback');
  assert.match(est.basis,/planning fallback/);
});

test('unusable samples are ignored: no quality, no model, or a time of one second or less',()=>{
  const est=estimateGeneration([run(null,'high',50),run('sdxl',null,50),run('sdxl','high',1),run('sdxl','high',NaN),run('sdxl','high',20),run('sdxl','high',20),run('sdxl','high',20)],2);
  assert.equal(est.sampleCount,3);
  assert.equal(est.perImageSeconds,20);
  assert.equal(est.seconds,40);
});

test('a burst runs at once and then once more after the window, never once per event',async()=>{
  let calls=0;
  const burst=coalesce(()=>calls++,40);
  for(let i=0;i<20;i++)burst.call();
  assert.equal(calls,1,'an isolated first change is applied immediately');
  await new Promise(r=>setTimeout(r,120));
  assert.equal(calls,2,'the rest of the burst collapses into one trailing reload');
});

test('a cancelled trailing reload never runs',async()=>{
  let calls=0;
  const burst=coalesce(()=>calls++,40);
  burst.call();burst.call();
  burst.cancel();
  await new Promise(r=>setTimeout(r,120));
  assert.equal(calls,1,'only the immediate run happened');
});

test('a steady stream of events still reloads during the stream, never starved',async()=>{
  let calls=0;
  const burst=coalesce(()=>calls++,40);
  const stop=Date.now()+220;
  while(Date.now()<stop){burst.call();await new Promise(r=>setTimeout(r,8));}
  await new Promise(r=>setTimeout(r,60));
  assert.ok(calls>=3,'reloads keep happening while events arrive, got '+calls);
});
