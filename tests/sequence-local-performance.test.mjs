import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLandmarks,trackPoints,describeConsistency} from '../app/server/sequence/landmarks.mjs';
import {ipaVisemes,localLanguageRoute,synthesizeLanguage} from '../app/server/audio/multilingual.mjs';
import {bindMouth} from '../app/server/sequence/audio.mjs';
import {drawSequence} from '../app/shared/sequence-frame.ts';

const face={mouth:[.5,.44],nose:[.5,.32],eyes:[[.4,.25],[.6,.25]],jaw:[.5,.55],width:.10,opening:.015,angle:0,skin:[178,127,96],lip:[131,54,51]};
test('versioned crop landmarks use explicit missing values and warn on abrupt pose or view drift',()=>{
  const frames=validateLandmarks([
    {face,hands:{left:[.28,.4],right:[1.2,.5]},pose:{11:[.2,.2],12:[.3,.2],13:[.2,.3],14:[.3,.3]}},
    {face:{...face,mouth:[.79,.44]},hands:{},pose:{11:[.6,.3],12:[.7,.3],13:[.6,.4],14:[.7,.4]}},
  ],2);
  assert.deepEqual(trackPoints(frames,'left-hand'),[{x:.28,y:.4},null]);
  assert.deepEqual(trackPoints(frames,'right-hand'),[null,null]);
  const other=validateLandmarks([{face:{...face,skin:[30,24,20]}}],1);
  const report=describeConsistency(frames,[other]);
  assert.equal(report.comparisons,1);
  assert.deepEqual(report.observations.map(o=>o.frame),[2,2,null]);
  assert.throws(()=>validateLandmarks([],1),/each frame/);
});
test('local language routes do not fall back or fetch models and direct IPA yields ordered open, rounded and closed timing',async()=>{
  const env={WANDERER_SPEECH_FILIPINO:'espeak:fil',WANDERER_SPEECH_CEBUANO:'piper:/voices/ceb.onnx',WANDERER_PIPER_PHONETICS:'1',WANDERER_SPEECH_TAGLISH:'piper:https://voice.example.org/model.onnx'};
  assert.deepEqual(localLanguageRoute('Filipino',env),{engine:'eSpeak NG',voice:'fil'});
  assert.deepEqual(localLanguageRoute('Cebuano',env),{engine:'Piper',model:'/voices/ceb.onnx',analysis:true});
  assert.equal(localLanguageRoute('Taglish',env),null);
  await assert.rejects(synthesizeLanguage('Hello','Taglish',null),/No local Taglish voice/);
  assert.deepEqual(ipaVisemes([[0,'m'],[.12,'a'],[.25,'ʊː'],[.43,'_']],.5),[[0,.12,'X'],[.12,.25,'D'],[.25,.43,'F'],[.43,.5,'X']]);
});
test('generated mouth artwork follows speaker cues without switching the underlying character frame',()=>{
  const layer={id:'actor',kind:'character',subjectId:'actor',autoMouthFrames:[face],start:0,end:1,frames:[{src:'hero',duration:1,crop:{x:0,y:0,width:100,height:100}}],speed:1,phase:0,fit:'subject',index:0,count:1,zoom:.8,travel:0};
  const shot={start:0,camera:{start:0,end:1,pan:0,tilt:0,zoom:0,shake:0},effects:[],layers:[layer]};
  const bound=bindMouth(shot,[{kind:'dialogue',subjectId:'actor',start:0,duration:1,visemes:[[0,1,'F']]}]);
  assert.equal(bound.layers[0].mouthCues,undefined);
  assert.equal(bound.layers[0].autoMouthCues[0].frame,2);
  let artwork=0,patches=0;
  const ctx={fillRect(){},drawImage(){artwork++;},save(){},restore(){},translate(){},rotate(){},scale(){},createRadialGradient(){return {addColorStop(){}};},
    beginPath(){},ellipse(){patches++;},fill(){}};
  drawSequence(ctx,500,500,bound,new Map([['hero',{}]]),.5);
  assert.equal(artwork,1);assert.equal(patches,2);
  bound.layers[0].autoMouthExcluded=[[0,1]];
  drawSequence(ctx,500,500,bound,new Map([['hero',{}]]),.5);
  assert.equal(artwork,2);assert.equal(patches,2);
});
