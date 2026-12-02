import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateShot } from '../app/server/creative/production.mjs';
import { repairLengths, uniqueIds } from '../app/server/creative/repair.mjs';
import { newSequence } from '../app/shared/sequences.ts';

const raw={id:'s1',title:'Walk',seconds:4,characterIds:['mara'],motions:[{subjectId:'mara',capability:'Procedural animation',action:'Walking',
  entranceSeconds:2,start:1,end:3,exitSeconds:9,intensity:140,speed:0,loop:false,fields:{}}]};
const seq=(id,extra)=>({...newSequence(4),id,name:id,method:'frames',description:'d',poses:['a','b'],kind:'character',subjectId:'mara',track:'body',...extra});
const options={ai:true,environment:'hut',complete:true};

test('AI motion timing is fitted into the shot instead of throwing the plan away; typed values stay strict',()=>{
  const m=validateShot(raw,['mara'],[],{ai:true}).motions[0];
  assert.deepEqual([m.entranceSeconds,m.start,m.end,m.exitSeconds,m.intensity,m.speed],[1,1,3,1,100,0.1]);
  assert.throws(()=>validateShot(raw,['mara'],[]),/Invalid/);
});
test('AI sequences with unknown subjects, wrong methods or missing poses are repaired',()=>{
  const shot={...raw,motions:[],characterIds:['mara'],objectIds:[],sequences:[
    seq('Lamp flicker',{kind:'object',subjectId:'lamp_x',track:'a'}),
    seq('whip',{kind:'object',subjectId:'prop_whip',track:'b'}),
    seq('other',{subjectId:'nobody',track:'c'}),
    seq('sound',{kind:'sound',subjectId:'x',track:'d'}),
    seq('still',{poses:[],track:'e'})]};
  const out=validateShot(shot,['mara'],['prop_whip','prop_lamp'],options);
  const by=Object.fromEntries(out.sequences.map(s=>[s.name,s]));
  assert.deepEqual([by['Lamp flicker'].kind,by['Lamp flicker'].subjectId],['foreground','hut'],'unknown object becomes a layer of the place');
  assert.ok(out.objectIds.includes('prop_whip'),'a real prop joins the shot');
  assert.equal(by.other.subjectId,'mara','the only character in the shot is meant');
  assert.equal(by.sound.method,'audio');assert.equal(by.still.method,'static');
  assert.match(by['Lamp flicker'].id,/^[\w-]+$/);
  assert.throws(()=>validateShot(shot,['mara'],['prop_whip'],{environment:'hut'}),/Invalid|Unknown/,'the same mistakes are refused when typed by hand');
});
test('AI sequences get valid times, collisions move to separate tracks, and an empty list gets a background',()=>{
  const out=validateShot({...raw,motions:[],sequences:[seq('one',{start:0,end:9}),seq('two',{start:1,end:3})]},['mara'],[],options).sequences;
  assert.deepEqual(out.map(s=>[s.start,s.end]),[[0,4],[1,3]]);assert.notEqual(out[0].track,out[1].track);
  assert.equal(validateShot({...raw,motions:[],sequences:[]},['mara'],[],options).sequences[0].kind,'background');
});
test('shot lengths are made to add up and duplicate IDs are separated',()=>{
  assert.deepEqual(repairLengths([{seconds:3},{seconds:6}],7).map(s=>s.seconds),[3,4]);
  assert.deepEqual(repairLengths([{seconds:6},{seconds:2}],5).map(s=>s.seconds),[4,1]);
  assert.deepEqual(repairLengths([{seconds:5}],30).map(s=>s.seconds),[5],'a plan that is far off is still refused');
  const scenes=[{production:{shots:[{id:'a',sequences:[{id:'q'}]},{id:'a',sequences:[{id:'q'}]}]}}];uniqueIds(scenes);
  assert.deepEqual(scenes[0].production.shots.map(s=>[s.id,s.sequences[0].id]),[['a','q'],['a-2','q-2']]);
});
