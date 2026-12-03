import {execFile,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {CreativeError} from '../creative/providers.mjs';

const exec=promisify(execFile),err=(message)=>new CreativeError(503,message);
const supported=new Set(['Samantha','Daniel','Karen','Moira','Tessa','Alex','Tom','Victoria']);
let refreshAt=0,cached=[];
export function installedMacVoices(){
  if(process.platform!=='darwin')return [];
  if(Date.now()<refreshAt)return cached;
  const out=spawnSync('/usr/bin/say',['-v','?'],{encoding:'utf8',timeout:1500,maxBuffer:256_000});
  const list=new Map();
  if(out.status===0)for(const line of out.stdout.split('\n')){
    const match=line.match(/^(.+?)\s+(en_[A-Z]{2})\s+#/);
    if(!match||!supported.has(match[1].split(' (')[0]))continue;
    const name=match[1],id='mac:'+name;
    list.set(id,{id,label:'macOS · '+name});
  }
  cached=[...list.values()];refreshAt=Date.now()+60_000;return cached;
}

export async function runMacSpeech(line,voice,signal){
  const chosen=installedMacVoices().find(x=>x.id===voice);
  if(!chosen)throw err('That macOS voice is not installed. Choose an available voice or import a recording.');
  if(typeof line!=='string'||!line.trim()||line.length>600)throw new CreativeError(400,'Enter a line from 1 to 600 characters.');
  const work=await mkdtemp(join(tmpdir(),'wanderer-mac-voice-'));
  try{
    const text=join(work,'line.txt'), source=join(work,'speech.aiff'), wav=join(work,'speech.wav');
    await writeFile(text,line,{mode:0o600});
    const opts={timeout:20_000,signal,maxBuffer:256_000};
    try{
      await exec('/usr/bin/say',['-v',voice.slice(4),'-f',text,'-o',source],opts);
      await exec('/usr/bin/afconvert',['-f','WAVE','-d','LEI16@24000','-c','1',source,wav],opts);
    }catch(e){if(signal?.aborted)throw e;throw err('The selected macOS voice did not synthesize audio. No different voice was used.');}
    const bytes=await readFile(wav);
    if(bytes.length>5_000_000||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')
      throw err('The selected macOS voice returned an invalid WAV.');
    let duration=0;
    for(let offset=12;offset+8<=bytes.length;){
      const length=bytes.readUInt32LE(offset+4);
      if(length>bytes.length-offset-8)break;
      if(bytes.toString('ascii',offset,offset+4)==='data'){duration=length/48_000;break;}
      offset+=8+length+(length%2);
    }
    if(!duration||duration>60)throw err('The selected macOS voice returned no usable audio or exceeded one minute.');
    return {bytes,duration,phones:[],visemes:[],engine:'macOS system voice'};
  }finally{await rm(work,{recursive:true,force:true});}
}
