import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validatePlan,configDefault} from '../app/server/creative/schema.mjs';

const draft=()=>({title:'The radio',logline:'A voice answers.',storyArc:'A call receives an unexpected reply.',
  characters:[{name:'Mara Venn',description:'Station keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'An empty station.'}],
  scenes:[{title:'Reply',seconds:5,beat:'A voice answers.',narration:'',characters:['Mara Venn'],environment:'Station',
    dialogue:[{speaker:'Mara Venn',line:'Identify yourself.'},{speaker:'Unknown Voice',line:'Below you.'}],
    shot:'Wide',art:'Dim station',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]}]});
const config={...configDefault,duration:5,dialogue:true};

test('AI dialogue registers omitted named speakers and preserves every line without mutating the response',()=>{
  const raw=draft(),before=structuredClone(raw);
  const saved=validatePlan(raw,config,'Folklore',false,{ai:true});
  assert.deepEqual(saved.scenes[0].characters,['Mara Venn','Unknown Voice']);
  assert.deepEqual(saved.scenes[0].dialogue,raw.scenes[0].dialogue);
  assert.equal(saved.characters[1].name,'Unknown Voice');
  assert.deepEqual(raw,before);
});
test('AI speaker identity IDs resolve to registered names',()=>{
  const raw=draft();raw.scenes[0].dialogue=[{speaker:'char_mara',line:'Hello.'}];
  assert.equal(validatePlan(raw,config,'Folklore',false,{ai:true}).scenes[0].dialogue[0].speaker,'Mara Venn');
});
test('manual edits still reject unknown speakers and dialogue-off remains enforced',()=>{
  assert.throws(()=>validatePlan(draft(),config,'Folklore'),/Invalid dialogue speaker/);
  assert.throws(()=>validatePlan(draft(),{...config,dialogue:false},'Folklore',false,{ai:true}),/Dialogue is off/);
});
