import {execFile} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CreativeError} from '../creative/providers.mjs';

export const maxPhoneticSeconds=120;
export function readMouthCues(value,duration){
  const invalid=()=>new CreativeError(422,'Local phonetic analysis returned invalid mouth timing. No new timing was saved.');
  const rows=value?.mouthCues;
  if(!Array.isArray(rows)||!rows.length||rows.length>6000)throw invalid();
  let last=0;
  return rows.map(c=>{
    if(!c||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<last-1e-6||c.end<=c.start||
      c.end>duration+.15||typeof c.value!=='string'||!(/^[ABCDEFX]$/).test(c.value))throw invalid();
    last=c.end;
    return [c.start,c.end,c.value];
  });
}
const env=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PATH|HOME|LANG|LC_[A-Z]+|TMPDIR|SystemRoot)$/.test(key)));
const command=(bin,args,signal,timeout)=>new Promise((resolve,reject)=>{
  execFile(bin,args,{env:env(),signal,timeout,maxBuffer:1024*1024},(error,out)=>error?reject(error):resolve(out));
});
export async function phoneticTiming(path,mime,duration,signal){
  const format=mime==='audio/wav'?'wav':mime==='audio/mpeg'?'mp3':null;
  if(!format||duration>maxPhoneticSeconds)throw new CreativeError(400,'Phonetic analysis supports WAV and MP3 recordings up to 120 seconds.');
  const dir=await mkdtemp(join(tmpdir(),'wander-phonetic-'));
  try{
    const wav=join(dir,'dialogue.wav');
    try{
      await command(process.env.HYPERFRAMES_FFMPEG_PATH||'ffmpeg',
        ['-nostdin','-v','error','-protocol_whitelist','file,pipe','-threads','1','-f',format,'-i',path,
         '-map','0:a:0','-t',String(maxPhoneticSeconds),'-ac','1','-ar','16000','-c:a','pcm_s16le',wav],signal,30_000);
    }catch{throw new CreativeError(422,'Local FFmpeg could not decode this recording for phonetic analysis.');}
    let result;
    try{
      const bin=process.env.WANDERER_RHUBARB_PATH||'rhubarb';
      result=await command(bin,['--recognizer','phonetic','--exportFormat','json','--extendedShapes','X','--threads','1','--quiet',wav],signal,90_000);
    }catch(e){
      throw new CreativeError(503,e.code==='ENOENT'?'Install Rhubarb Lip Sync locally and put rhubarb on PATH, or set WANDERER_RHUBARB_PATH. No volume-based timing was substituted.':
        'Rhubarb could not finish local analysis. Check its installation and try a short, clean, single-speaker clip.');
    }
    signal.throwIfAborted();
    let parsed;
    try{parsed=JSON.parse(result);}catch{throw new CreativeError(422,'Rhubarb returned unreadable mouth timing.');}
    return readMouthCues(parsed,duration);
  }finally{await rm(dir,{recursive:true,force:true});}
}
