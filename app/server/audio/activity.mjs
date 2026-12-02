// Fixed-rate, bounded analysis for imported dialogue. This is an envelope, not phoneme recognition.
import {execFile} from 'node:child_process';
import {dialogueActivityRate} from '../../shared/sound.ts';
import {CreativeError} from '../creative/providers.mjs';

const sampleRate=8000, windowSize=sampleRate/dialogueActivityRate;
const maxSeconds=600;
export function activityFromPcm(pcm){
  const samples=Math.floor(pcm.length/2);
  const values=[];
  let peak=0;
  for(let i=0;i<samples;i+=windowSize){
    let energy=0;
    const end=Math.min(i+windowSize,samples);
    for(let j=i;j<end;j++){
      const value=pcm.readInt16LE(j*2)/32768;
      energy+=value*value;
    }
    const rms=Math.sqrt(energy/(end-i));values.push(rms);peak=Math.max(peak,rms);
  }
  const threshold=Math.max(.007,Math.min(.04,peak*.11));
  let result='';
  for(let i=0;i<values.length;i+=4){
    let nibble=0;
    for(let bit=0;bit<4;bit++)if(values[i+bit]>=threshold)nibble|=1<<bit;
    result+=nibble.toString(16);
  }
  return result;
}
export async function analyzeDialogue(path,mime,signal){
  const format=mime==='audio/wav'?'wav':mime==='audio/mpeg'?'mp3':null;
  if(!format)throw new CreativeError(400,'Use a WAV or MP3 dialogue recording.');
  const pcm=await new Promise((resolve,reject)=>{
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PATH|HOME|LANG|LC_[A-Z]+|TMPDIR|SystemRoot)$/.test(key)));
    execFile(process.env.HYPERFRAMES_FFMPEG_PATH||'ffmpeg',
      ['-nostdin','-v','error','-protocol_whitelist','file,pipe','-threads','1','-f',format,'-i',path,
       '-map','0:a:0','-t',String(maxSeconds),'-ac','1','-ar',String(sampleRate),'-f','s16le','pipe:1'],
      {env,signal,encoding:'buffer',timeout:30_000,maxBuffer:sampleRate*2*maxSeconds+1024},(error,stdout)=>{
        if(error||!stdout.length)reject(new CreativeError(422,'Could not analyze the recording. Check that local FFmpeg can decode this WAV or MP3.'));
        else resolve(stdout);
      });
  });
  signal.throwIfAborted();
  return activityFromPcm(pcm);
}
