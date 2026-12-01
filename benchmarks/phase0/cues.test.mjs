import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { captions, dialogueStart, viseme } from './src/cues.mjs';

const fixture = (name) => readFileSync(new URL(`./assets/${name}`, import.meta.url));
const speech = JSON.parse(fixture('speech.json'));

test('Flite phoneme fixture matches the WAV sample clock inclusively in sequence', () => {
  const wave = fixture('voice.wav');
  assert.equal(wave.toString('ascii',0,4), 'RIFF');
  assert.equal(wave.toString('ascii',8,12), 'WAVE');
  const sampleRate = wave.readUInt32LE(24);
  const channels = wave.readUInt16LE(22);
  const bytesPerSample = wave.readUInt16LE(34) / 8;
  assert.equal(wave.toString('ascii',36,40), 'data');
  assert.equal(wave.readUInt32LE(40) / (sampleRate * channels * bytesPerSample), speech.seconds);
  let last = 0;
  for (const [a,b,p] of speech.phones) {
    assert.equal(a,last);
    assert.ok(b > a && typeof p === 'string');
    last = b;
  }
  assert.ok(Math.abs(last-speech.seconds) < .01);
});

test('viseme sampling closes on silence and consonant closures and supports rounded/open vowels', () => {
  const phones = [[0, .1, 'pau'], [.1, .2, 'm'], [.2, .3, 'aa'], [.3, .4, 'ow']];
  assert.deepEqual(viseme(phones, 0), {open:0,width:1});
  assert.deepEqual(viseme(phones, .15), {open:0,width:1});
  assert.deepEqual(viseme(phones, .25), {open:.9,width:.97});
  assert.deepEqual(viseme(phones, .35), {open:.48,width:.57});
  assert.deepEqual(viseme(phones, 10), {open:0,width:1});
  assert.deepEqual(viseme(phones, -.1), {open:0,width:1});
});

test('seek order does not change mouth shapes and boundaries remain continuous', () => {
  const expected = Array.from({length:Math.ceil(speech.seconds*30)}, (_, i) => viseme(speech.phones, i/30));
  for (let i=expected.length-1;i>=0;i--) {
    assert.deepEqual(viseme(speech.phones, i/30), expected[i]);
  }
  for (const [a] of speech.phones.slice(1)) {
    assert.ok(Math.abs(viseme(speech.phones, a-.000001).open-viseme(speech.phones, a+.000001).open) < .05);
  }
});

test('caption phrases are ordered, within speech, and reproduce the script', () => {
  let end = 0;
  for (const [a,b,text] of captions) {
    assert.ok(a >= end && b > a && b < speech.seconds);
    assert.ok(text.length < 44);
    end = b;
  }
  assert.ok(dialogueStart + speech.seconds < 10);
  assert.equal(captions.map(c => c[2]).join(' '), speech.text);
});
