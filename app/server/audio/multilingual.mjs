import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {CreativeError} from '../creative/providers.mjs';
import {probe} from '../export/native.mjs';
import {phoneticTiming} from './phonetic.mjs';

const script=fileURLToPath(new URL('./espeak-timed.py',import.meta.url));
const fail=(status,message)=>new CreativeError(status,message);
const supported=new Set(['Filipino','Cebuano','Taglish']);
export function localLanguageRoute(language,env=process.env){
  if(!supported.has(language))return null;
  const key='WANDERER_SPEECH_'+language.toUpperCase();
  const s=env[key];
  if(!s)return null;
  if(s.startsWith('espeak:')&&/^[a-z][a-z0-9-]{0,27}(?:\+[a-z0-9-]{1,12})?$/.test(s.slice(7)))
    return {engine:'eSpeak NG',voice:s.slice(7)};
  if(s.startsWith('piper:')&&isAbsolute(s.slice(6))&&s.endsWith('.onnx')&&!s.includes('\0'))
    return {engine:'Piper',model:s.slice(6),analysis:env.WANDERER_PIPER_PHONETICS==='1'};
  return null;
}
export function ipaVisemes(events,seconds){
  if(!Array.isArray(events)||events.length>6000||!Number.isFinite(seconds)||seconds<=0||seconds>60)throw fail(422,'The synthesizer returned invalid timing.');
  const positions=new Map();
  for(const [at,value] of events){
    if(!Number.isFinite(at)||at<0||at>seconds+.035||typeof value!=='string'||value.length>12)throw fail(422,'Unexpected phoneme timing.');
    if(at<seconds)positions.set(at,value.normalize('NFD').replace(/[\p{M}ˈˌːˑ]/gu,''));
  }
  const sorted=[...positions].sort(([a],[b])=>a-b);
  return sorted.flatMap(([start,p],i)=>{
    const end=sorted[i+1]?.[0]??seconds;
    const shape=!p||/^[ _|mbpʔ]+$/u.test(p)?'X':/[ouwɔʊøœɒɵʉʷ]/u.test(p)?'F':'D';
    return end>start?[[start,end,shape]]:[];
  });
}
function execute(bin,args,signal,text){
  return new Promise((resolve,reject)=>{
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|HOME|LANG|LC_[A-Z]+|TMPDIR|SystemRoot|WANDERER_ESPEAK_LIBRARY)$/.test(k)));
    const child=spawn(bin,args,{env,signal:AbortSignal.any([signal??new AbortController().signal,AbortSignal.timeout(90_000)]),stdio:['pipe','ignore','ignore']});
    child.stdin.on('error',()=>{});child.stdin.end(text??'');
    child.on('error',()=>reject(fail(503,'The configured speech engine could not run. Check its local installation.')));
    child.on('close',code=>code===0?resolve():reject(fail(503,'The local engine could not synthesize this language. Check the configured voice and its data files.')));
  });
}
export async function synthesizeLanguage(text,language,route,signal){
  if(!route)throw fail(409,'No local '+language+' voice is configured. Configure one on this computer or assign an imported recording.');
  if(typeof text!=='string'||!text.trim()||text.length>600)throw fail(400,'Enter a line from 1 to 600 characters.');
  const directory=await mkdtemp(join(tmpdir(),'wanderer-local-voice-'));
  try{
    const wav=join(directory,'voice.wav');
    let duration,visemes=[];
    if(route.engine==='eSpeak NG'){
      await execute(process.env.WANDERER_SPEECH_PYTHON||'python3',[script,directory,route.voice],signal,text);
      const result=JSON.parse(await readFile(join(directory,'phones.json'),'utf8'));
      duration=result.seconds;visemes=ipaVisemes(result.events,duration);
      if(!visemes.length)throw fail(422,'The synthesizer did not return usable phoneme events.');
    }else{
      const lineFile=join(directory,'line.txt');
      for(const item of [route.model,route.model+'.json']){
        let exists=false;try{exists=(await stat(item)).isFile();}catch{/* missing */}
        if(!exists)throw fail(409,'The configured local Piper model or its .onnx.json sidecar is missing.');
      }
      await writeFile(lineFile,text,{mode:0o600});
      await execute(process.env.WANDERER_SPEECH_PYTHON||'python3',['-m','piper','-m',route.model,'-f',wav,'--input-file',lineFile],signal);
      const p=await probe(wav,signal);
      if(!p.streams?.some(s=>s.codec_type==='audio'))throw fail(422,'The local synthesis result did not contain audio.');
      duration=Number(p.format?.duration);
      if(!Number.isFinite(duration)||duration<=0||duration>60)throw fail(422,'The local synthesis result exceeded the speech duration limit.');
      if(route.analysis)visemes=await phoneticTiming(wav,'audio/wav',duration,signal);
    }
    if((await stat(wav)).size>8_000_000)throw fail(422,'Local speech output exceeded the media limit.');
    return {bytes:await readFile(wav),duration,phones:[],visemes};
  }finally{await rm(directory,{recursive:true,force:true});}
}
