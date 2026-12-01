import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dialogueStart } from './cues.mjs';

const run = promisify(execFile);
const source = new URL('../assets/voice.wav', import.meta.url);

// This checks the actual encoded placement, not only the composition's declared start.
export async function verifySpeechPlacement(video) {
  const ref = await readFile(source);
  const freq = ref.readUInt32LE(24);
  if (ref.readUInt16LE(22) !== 1 || ref.readUInt16LE(34) !== 16 ||
      ref.toString('ascii', 36, 40) !== 'data') {
    throw new Error('Expected the checked-in mono 16-bit speech fixture');
  }
  const { stdout } = await run(process.env.HYPERFRAMES_FFMPEG_PATH || 'ffmpeg',
    ['-v','error','-i',video,'-vn','-ac','1','-ar',String(freq),'-f','s16le','-'],
    { encoding: 'buffer', maxBuffer: 2e6 });
  const template = [];
  for (let i=44; i+1<ref.length; i+=34) template.push(ref.readInt16LE(i));
  const power = template.reduce((sum, x) => sum+x*x, 0);
  const base = Math.round(dialogueStart * freq);
  const radius = Math.round(2*freq/30);
  let correlation = 0, best = null;
  for (let lag=-radius; lag<=radius; lag++) {
    const offset = (base+lag)*2;
    if (offset<0 || offset+(template.length-1)*34+1>=stdout.length) continue;
    let dot = 0, comparePower = 0;
    for (let i=0; i<template.length; i++) {
      const sample = stdout.readInt16LE(offset+34*i);
      dot += sample*template[i];
      comparePower += sample*sample;
    }
    const similarity = dot/Math.sqrt(power*comparePower);
    if (similarity>correlation) { correlation = similarity; best = lag; }
  }
  const displacement = best === null ? Infinity : Math.abs(best/freq);
  if (correlation < .93 || displacement >= 1/30) throw new Error('Rendered dialogue offset differs from the planned clock');
  return { speechAlignmentMs: Number((best/freq*1000).toFixed(3)), speechCorrelation: Number(correlation.toFixed(6)) };
}
