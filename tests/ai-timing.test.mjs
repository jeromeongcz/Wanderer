import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateShot } from '../app/server/creative/production.mjs';
import { repairLengths, repairPlanReferences, uniqueIds } from '../app/server/creative/repair.mjs';
import { newSequence } from '../app/shared/sequences.ts';
import {repairShot} from '../app/server/creative/repair.mjs';

test('AI drops unused prop or environment copies from the character roster but keeps ambiguous references',()=>{
  const raw={characters:[{name:'Mateo',identity:{id:'char_mateo'}},{name:'Office tower',identity:{id:'env_tower'}},{name:'Phone',identity:{id:'prop_phone'}}],
    environments:[{name:'Office tower',identity:{id:'env_tower'}}],props:[{name:'Phone',id:'prop_phone'}],
    scenes:[{characters:['Mateo'],dialogue:[],production:{shots:[{characterIds:['char_mateo'],objectIds:['prop_phone'],sequences:[]}]}}]};
  const before=structuredClone(raw),fixed=repairPlanReferences(raw);
  assert.deepEqual(fixed.characters.map(x=>x.name),['Mateo']);
  assert.deepEqual(raw,before);
  const ambiguous=structuredClone(raw);ambiguous.scenes[0].production.shots[0].characterIds.push('env_tower');
  assert.deepEqual(repairPlanReferences(ambiguous).characters.map(x=>x.name),['Mateo','Office tower']);
});

test('AI action subjects resolve within their category and bring registered props into the shot',()=>{
  const raw={id:'shot',seconds:3,characterIds:['char_mara'],objectIds:[],dialogue:[],motions:[],assets:[],sequences:[{id:'seq',name:'Lantern',kind:'object',subjectId:'lantern',start:0,end:3,speed:1,method:'static',poses:[],actions:[{category:'object',subjectId:'lantern',name:'Core pulse'}]}]};
  const before=structuredClone(raw);
  const saved=repairShot(raw,{cast:['char_mara'],props:['prop_lantern'],subjectAliases:{object:{lantern:'prop_lantern'}}});
  assert.deepEqual(saved.objectIds,['prop_lantern']);
  assert.equal(saved.sequences[0].subjectId,'prop_lantern');
  assert.equal(saved.sequences[0].actions[0].subjectId,'prop_lantern');
  assert.deepEqual(raw,before);
  const wrong=structuredClone(raw);wrong.sequences[0].actions[0].subjectId='char_mara';
  assert.equal(repairShot(wrong,{cast:['char_mara'],props:['prop_lantern'],subjectAliases:{object:{lantern:'prop_lantern'}}}).sequences[0].actions[0].subjectId,'char_mara');
});

test('AI shot repair preserves the complete full-frame designation',()=>{
  const sequence={...newSequence(3),id:'full-frame',kind:'background',subjectId:'room',fullFrame:true,description:'Mara in the bedroom'};
  const saved=validateShot({id:'shot',title:'Bedroom',seconds:3,characterIds:[],objectIds:[],dialogue:[],motions:[],assets:[],sequences:[sequence]},[],[],
    {ai:true,environment:'room'});
  assert.equal(saved.sequences[0].fullFrame,true);
});

test('AI motion intents repair known subject aliases and fit to the final shot duration',()=>{
  const motionIntent={id:'Mara turns toward the window',subjectId:'Mara',type:'turn',visible:'Mara turns toward the window',
    start:0,end:7,evidence:'Shot direction',importance:'required',actionIds:[]};
  const input={...raw,seconds:3,characterIds:[],objectIds:[],motions:[],sequences:[],motionIntents:[motionIntent]};
  const saved=validateShot(input,['char_mara'],[],{ai:true,subjectAliases:{character:{mara:'char_mara'}}});
  assert.deepEqual(saved.characterIds,['char_mara']);
  assert.equal(saved.motionIntents[0].subjectId,'char_mara');
  assert.equal(saved.motionIntents[0].end,3);
  assert.match(saved.motionIntents[0].id,/^motion-/);
  assert.equal(saved.motionIntents[0].visible,motionIntent.visible);
  assert.deepEqual(input.motionIntents,[motionIntent]);
  const manual={...input,motionIntents:[{...motionIntent,id:'mara-turn'}]};
  assert.throws(()=>validateShot(manual,['char_mara'],[],{ai:false,subjectAliases:{character:{mara:'char_mara'}}}),/Invalid motion intent subject/);
});

const raw={id:'s1',title:'Walk',seconds:4,characterIds:['mara'],motions:[{subjectId:'mara',capability:'Procedural animation',action:'Walking',
  entranceSeconds:2,start:1,end:3,exitSeconds:9,intensity:140,speed:0,loop:false,fields:{}}]};
const seq=(id,extra)=>({...newSequence(4),id,name:id,method:'frames',description:'d',poses:['a','b'],kind:'character',subjectId:'mara',track:'body',...extra});
const options={ai:true,environment:'hut',complete:true};

test('AI motion timing is fitted into the shot instead of throwing the plan away; typed values stay strict',()=>{
  const m=validateShot(raw,['mara'],[],{ai:true}).motions[0];
  assert.deepEqual([m.entranceSeconds,m.start,m.end,m.exitSeconds,m.intensity,m.speed],[1,1,3,1,100,0.1]);
  assert.throws(()=>validateShot(raw,['mara'],[]),/Invalid/);
});
test('AI resolves unknown subjects and audio methods without downgrading missing motion poses',()=>{
  const shot={...raw,motions:[],characterIds:['mara'],objectIds:[],sequences:[
    seq('Lamp flicker',{kind:'object',subjectId:'lamp_x',track:'a'}),
    seq('whip',{kind:'object',subjectId:'prop_whip',track:'b'}),
    seq('other',{subjectId:'nobody',track:'c'}),
    seq('sound',{kind:'sound',subjectId:'x',track:'d'})]};
  const out=validateShot(shot,['mara'],['prop_whip','prop_lamp'],options);
  const by=Object.fromEntries(out.sequences.map(s=>[s.name,s]));
  assert.deepEqual([by['Lamp flicker'].kind,by['Lamp flicker'].subjectId],['foreground','hut'],'unknown object becomes a layer of the place');
  assert.ok(out.objectIds.includes('prop_whip'),'a real prop joins the shot');
  assert.equal(by.other.subjectId,'mara','the only character in the shot is meant');
  assert.equal(by.sound.method,'audio');
  assert.throws(()=>validateShot({...shot,sequences:[...shot.sequences,seq('missing-poses',{poses:[],track:'e'})]},['mara'],['prop_whip'],options),/at least two distinct states/);
  assert.throws(()=>validateShot({...shot,sequences:[...shot.sequences,seq('duplicate-poses',{poses:['same','same'],track:'e'})]},['mara'],['prop_whip'],options),/at least two distinct states/);
  assert.match(by['Lamp flicker'].id,/^[\w-]+$/);
  assert.throws(()=>validateShot(shot,['mara'],['prop_whip'],{environment:'hut'}),/Invalid|Unknown/,'the same mistakes are refused when typed by hand');
});
test('AI sequences keep authored visual tracks; an empty shot gets a complete still',()=>{
  const out=validateShot({...raw,motions:[],sequences:[seq('one',{start:0,end:9}),seq('two',{start:1,end:3})]},['mara'],[],options).sequences;
  assert.deepEqual(out.map(s=>[s.start,s.end]),[[0,4],[1,3]]);assert.notEqual(out[0].track,out[1].track);
  const recovered=validateShot({...raw,motions:[],sequences:[]},['mara'],[],options).sequences;
  assert.equal(recovered.length,1);
  assert.deepEqual([recovered[0].kind,recovered[0].fullFrame,recovered[0].start,recovered[0].end],['background',true,0,4]);
  const background=validateShot({...raw,motions:[],fields:{Background:'Wide view of the hut'},sequences:[]},['mara'],[],options).sequences[0];
  assert.deepEqual([background.kind,background.start,background.end],['background',0,4]);
});
test('shot lengths are made to add up and duplicate IDs are separated',()=>{
  assert.deepEqual(repairLengths([{seconds:3},{seconds:6}],7).map(s=>s.seconds),[3,4]);
  assert.deepEqual(repairLengths([{seconds:6},{seconds:2}],5).map(s=>s.seconds),[4,1]);
  assert.deepEqual(repairLengths([{seconds:5}],30).map(s=>s.seconds),[5],'a plan that is far off is still refused');
  const scenes=[{production:{shots:[{id:'a',sequences:[{id:'q'}]},{id:'a',sequences:[{id:'q'}]}]}}];uniqueIds(scenes);
  assert.deepEqual(scenes[0].production.shots.map(s=>[s.id,s.sequences[0].id]),[['a','q'],['a-2','q-2']]);
});
