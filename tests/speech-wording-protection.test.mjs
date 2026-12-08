// Approved script wording: shot, cue and timing edits never rewrite it; script edits still reach the shot.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {synchronizeSpeech} from '../app/server/creative/speech-sync.mjs';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const plan=()=>({title:'T',characters:[{name:'Mara',identity:{id:'char_mara'}}],environments:[],
  scenes:[{title:'S',seconds:4,narration:'',dialogue:[{speaker:'Mara',line:'Hello there.'}],production:{id:'p1',shots:[{id:'q1',title:'Shot',seconds:4,characterIds:['char_mara'],fields:{Narration:''},
    dialogue:[{speakerId:'char_mara',line:'Hello there.'}],sequences:[{id:'c1',kind:'dialogue',method:'audio',subjectId:'char_mara',start:0,end:4,description:'Hello there.'}]}]}}]});

test('a shot dialogue edit is refused and the approved script line is kept',()=>{
  const prev=plan(),next=plan();
  next.scenes[0].production.shots[0].dialogue[0].line='Hi.';
  next.scenes[0].production.shots[0].sequences[0].description='Hi.';
  assert.throws(()=>synchronizeSpeech(prev,next,fail),/cannot change from a shot or timing edit|differs from the approved script/);
  assert.equal(prev.scenes[0].dialogue[0].line,'Hello there.');
});

test('a cue text edit alone is refused and the script is not rewritten from it',()=>{
  const prev=plan(),next=plan();
  next.scenes[0].production.shots[0].sequences[0].description='Hi.';
  assert.throws(()=>synchronizeSpeech(prev,next,fail),/differs from the approved script|cannot change/);
});

test('a shot narration field edit is refused while the script is unchanged',()=>{
  const prev=plan(),next=plan();
  next.scenes[0].production.shots[0].fields.Narration='A new line.';
  assert.throws(()=>synchronizeSpeech(prev,next,fail),/differs from the approved script|cannot change/);
});

test('a timing-only change keeps the approved wording and is accepted',()=>{
  const prev=plan(),next=plan();
  next.scenes[0].production.shots[0].sequences[0].start=1;
  next.scenes[0].production.shots[0].sequences[0].end=3;
  const out=synchronizeSpeech(prev,next,fail);
  assert.equal(out.scenes[0].dialogue[0].line,'Hello there.');
  assert.equal(out.scenes[0].production.shots[0].dialogue[0].line,'Hello there.');
  assert.equal(out.scenes[0].production.shots[0].sequences[0].start,1);
});

test('an approved script edit still reaches the shot and its cue',()=>{
  const prev=plan(),next=plan();
  next.scenes[0].dialogue[0].line='Hi.';
  const out=synchronizeSpeech(prev,next,fail);
  assert.equal(out.scenes[0].production.shots[0].dialogue[0].line,'Hi.');
  assert.equal(out.scenes[0].production.shots[0].sequences[0].description,'Hi.');
  assert.equal(out.scenes[0].dialogue[0].line,'Hi.');
});
