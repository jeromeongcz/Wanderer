// Unknown references name the rejected value and the allowed options; the planner is told to copy registered IDs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validatePlan,configDefault} from '../app/server/creative/schema.mjs';
import {validateSequences} from '../app/server/creative/sequences.mjs';
import {referenceError} from '../app/server/creative/providers.mjs';

test('a rejected reference shows the value and the allowed options',()=>{
  const e=referenceError('dialogue speaker','Dialogue 2',['char_mara','Mara Venn']);
  assert.equal(e.status,400);assert.equal(e.code,'validation');
  assert.equal(e.message,'Invalid dialogue speaker "Dialogue 2". Allowed: char_mara, Mara Venn.');
  assert.match(referenceError('x','y',[]).message,/No registered options exist/);
  assert.match(referenceError('x','y',Array.from({length:14},(_,i)=>'n'+i)).message,/…\.$/);
});

test('a manual plan rejects an unknown speaker and names the valid ones',()=>{
  const draft={title:'Radio',logline:'L',storyArc:'A',characters:[{name:'Mara Venn',description:'Keeper.',identity:{id:'char_mara'}}],environments:[{name:'Station',description:'Empty.'}],
    scenes:[{title:'Reply',seconds:5,beat:'B',narration:'',characters:['Mara Venn'],environment:'Station',dialogue:[{speaker:'Nobody',line:'Hi.'}],shot:'Wide',art:'Dim',motion:'Still',transition:'Cut',audio:'Radio',sourceIds:[]}]};
  assert.throws(()=>validatePlan(draft,{...configDefault,duration:5,dialogue:true},'Folklore'),/Invalid dialogue speaker "Nobody"\. Allowed: Mara Venn\./);
});

test('a sequence whose subject is a label names the registered subjects',()=>{
  const sequence={id:'dialogue-2',name:'Dialogue 2',kind:'dialogue',method:'audio',fullFrame:false,subjectId:'Dialogue 2',track:'dialogue',start:0,end:2,speed:1,loop:false,hold:false,description:'Line'};
  assert.throws(()=>validateSequences([sequence],{seconds:5,characters:['char_mara','char_lee'],objects:[],environment:'env_station',complete:false}),
    /Invalid sequence subject "Dialogue 2" in sequence "Dialogue 2"\. Allowed: char_mara, char_lee\./);
});
