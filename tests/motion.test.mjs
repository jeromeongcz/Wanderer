import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp,rm } from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {pose,inspectMotion,motionDefault,defaultTrack} from '../app/shared/motion.ts';
import {validateMotion} from '../app/server/motion.mjs';

test('absolute-time subject motion, clear entrance and exit, and rare out-of-frame warnings',()=>{
  const mid=pose(defaultTrack,2,4), start=pose(defaultTrack,0,4), end=pose(defaultTrack,4,4);
  assert.ok(start.x>1);
  assert.ok(end.x<0);
  assert.ok(mid.x>.25&&mid.x<.75);
  assert.deepEqual(pose(defaultTrack,2,4),mid);
  assert.equal(pose({...defaultTrack,intro:'Fade'},0,4).opacity,0);
  assert.equal(pose({...defaultTrack,intro:'Fade'},2,4).opacity,1);
  const check=inspectMotion(motionDefault)[0];
  assert.equal(check.loop,false);
  assert.ok(check.visibleSamples>35);
  assert.ok(check.visibleSamples<61);
  assert.equal(inspectMotion({seconds:4,camera:'Locked',tracks:[{...defaultTrack,x:.05} ]})[0].midSafe,false);
});
test('validates edit bounds, unique IDs, known controls and assigned character layers',()=>{
  const allowed=new Set(['koi','a-character']);
  assert.deepEqual(validateMotion(motionDefault,allowed),motionDefault);
  assert.doesNotThrow(()=>validateMotion({...motionDefault,tracks:[{...defaultTrack,source:'a-character'}]},allowed));
  for(const spec of [{...motionDefault,seconds:301},{...motionDefault,camera:'unknown'},{...motionDefault,tracks:[defaultTrack,defaultTrack]},
    {...motionDefault,tracks:[{...defaultTrack,speed:0}]},{...motionDefault,tracks:[{...defaultTrack,source:'other-project-layer'}]}])
    assert.throws(()=>validateMotion(spec,allowed));
});

test('motion is scene-specific, versioned and marked stale after an artwork replacement without losing it',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-motion-'));
  const server=await start({dir,port:0});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const root=`http://127.0.0.1:${server.port}/api`;
  const post=async(path,b)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(b)});
    return [r.status,await r.json()];
  };
  const state=()=>fetch(root+'/state').then(r=>r.json());
  const [,p]=await post('/projects',{title:'Koi crossing',kind:'Folklore',format:'16:9'});
  const [,first]=await post('/projects/'+p.id+'/scenes',{title:'Opening'});
  const [,other]=await post('/projects/'+p.id+'/scenes',{title:'Next'});
  const route='/scenes/'+first.id;
  const [ok,saved]=await post(route+'/motion/approve',{version:0,spec:motionDefault});
  assert.equal(ok,200);assert.equal(saved.stale,false);assert.ok(saved.approved);
  assert.equal((await post(route+'/motion/save',{version:0,spec:motionDefault}))[0],409);
  const upload=await fetch(root+route+'/import',{method:'POST',
    headers:{'x-wanderer':'1','x-file-name':'new.png','content-type':'image/png'},
    body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7xQAAAAASUVORK5CYII=','base64')});
  assert.equal(upload.status,201);
  const m=(await state()).motion;
  assert.equal(m[other.id],undefined);
  assert.equal(m[first.id].stale,true);
  assert.deepEqual(m[first.id].spec,motionDefault);
  const [,again]=await post(route+'/motion/approve',{version:1,spec:motionDefault});
  assert.equal(again.stale,false);
});
