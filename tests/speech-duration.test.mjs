// Script speech warnings: estimates only, no AI, never blocking.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sceneSpeechSeconds,speechWarnings} from '../app/shared/speech-duration.ts';

const words=n=>Array.from({length:n},(_,i)=>'w'+i).join(' ');

test('combined narration and dialogue are estimated at 145 words per minute',()=>{
  // 20 words at 145 words/minute is 8.27s, rounded up to 9s; 2 + 20 words together is 9.8s, so 10s.
  assert.equal(sceneSpeechSeconds({narration:words(20),dialogue:[]}),9);
  assert.equal(sceneSpeechSeconds({narration:words(2),dialogue:[{line:words(20)}]}),10);
});

test('empty speech never produces a warning',()=>{
  assert.equal(sceneSpeechSeconds({narration:'   ',dialogue:[{line:''}]}),0);
  assert.deepEqual(speechWarnings([{title:'Silent',seconds:3,narration:'',dialogue:[]}]),[]);
});

test('an over-length scene reports its speech, allocated time and excess; a fitting scene does not',()=>{
  const scenes=[
    {title:'Fits',seconds:20,narration:words(40),dialogue:[]},
    {title:'Over',seconds:17,narration:'',dialogue:[{line:words(20)}]},
  ];
  // 40 words is 17s, exactly the 20s scene: no warning. 20 words is 9s against 17s: no warning either.
  assert.deepEqual(speechWarnings(scenes),[]);
  const tight=[{title:'Four Tomorrow',seconds:17,narration:words(60),dialogue:[]}];
  assert.deepEqual(speechWarnings(tight),[{index:0,title:'Four Tomorrow',seconds:17,speech:25,excess:8}]);
});

test('exact duration is not a warning',()=>{
  // 145 words is exactly one minute, so 60 seconds of speech fits a 60-second scene.
  assert.deepEqual(speechWarnings([{title:'Exact',seconds:60,narration:words(145),dialogue:[]}]),[]);
});
