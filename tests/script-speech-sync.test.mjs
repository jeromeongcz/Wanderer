import test from 'node:test';
import assert from 'node:assert/strict';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {synchronizeSpeech} from '../app/server/creative/speech-sync.mjs';
import {buildAudio} from '../app/server/sequence/audio.mjs';
import {synthAmbience} from '../app/server/audio/engine.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const bad=(status,message)=>Object.assign(new Error(message),{status});
const opener=d=>d.scenes[0].production.shots[0];
const voice=d=>opener(d).sequences.find(s=>s.kind==='narration');
test('a shot narration edit is refused; the approved script narration is never rewritten from a shot',()=>{
 const base=forestPlan(),shot=structuredClone(base);
 opener(shot).fields.Narration='A pale light flickers.';
 assert.throws(()=>synchronizeSpeech(base,shot,bad),/cannot change from a shot or timing edit|differs from the approved script/);
 assert.notEqual(base.scenes[0].narration,'A pale light flickers.');
});
test('a script narration edit still updates its timed cue and shot narration',()=>{
 const base=forestPlan(),script=structuredClone(base);
 const oldLine=base.scenes[0].narration;
 script.scenes[0].narration=oldLine.replace(/^[^.]+\./,'A pale light flickers.');
 const synced=synchronizeSpeech(base,script,bad);
 assert.equal(voice(synced).description,'A pale light flickers.');
 assert.equal(opener(synced).fields.Narration,'A pale light flickers.');
});
test('timing-only cue edits keep the approved wording',()=>{
 const base=forestPlan(),timed=structuredClone(base);
 voice(timed).start=0.5;
 const synced=synchronizeSpeech(base,timed,bad);
 assert.equal(synced.scenes[0].narration,base.scenes[0].narration);
 assert.equal(voice(synced).start,0.5);
});
test('imported speech uses the entered transcript instead of silently displaying different planned dialogue',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'wanderer-transcript-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'fixture.wav');await writeFile(file,synthAmbience(2));
 const seq={name:'Line',kind:'dialogue',description:'Planned line.',start:0,end:3};
 const audio=await buildAudio(seq,'English',{input:file,transcript:'Recorded line.'});
 assert.equal(audio.captions.map(x=>x.text).join(' '),'Recorded line.');
 assert.ok(audio.duration<=3);
});
