import {localLanguageRoute,synthesizeLanguage} from '../audio/multilingual.mjs';
import {installedMacVoices,runMacSpeech} from '../audio/macos-voice.mjs';
import {phoneticTiming} from '../audio/phonetic.mjs';
import {createHash} from 'node:crypto';
import {captionCues,synthAmbience,runSpeech} from '../audio/engine.mjs';
import {probe} from '../export/native.mjs';
import {CreativeError} from '../creative/providers.mjs';

const err=(status,message)=>new CreativeError(status,message);
const speechKinds=new Set(['narration','dialogue']);
export const localVoices=['cmu_us_slt','cmu_us_kal','cmu_us_awb','cmu_us_rms'];
export const narrationVoiceKey='@narrator';
export const voiceOptions=()=>[...localVoices.map(id=>({id,label:'Flite '+id.slice(7).toUpperCase()+' (must be installed)'})),...installedMacVoices()];
export const englishVoiceEngine=id=>id.startsWith('mac:')?'macOS system voice':'Flite';
export const audioKey=(seq,language,voice=localVoices[0])=>createHash('sha256').update(JSON.stringify(['seq-audio-v1',
  seq.kind,seq.subjectId,seq.description,seq.action,seq.end-seq.start,language,...(voice===localVoices[0]?[]:[voice])])).digest('hex');
export async function buildAudio(seq,language,{input=null,mime=null,analyse=false,transcript=null,voice=localVoices[0],route=localLanguageRoute(language),signal}={}){
  const seconds=seq.end-seq.start, line=seq.description, spoken=speechKinds.has(seq.kind);
  let data;
  if(input){
    const info=await probe(input,signal),stream=info.streams?.find(s=>s.codec_type==='audio');
    if(!stream)throw err(422,'The selected source does not contain audio.');
    const duration=Number(stream.duration??info.format.duration);
    if(!Number.isFinite(duration)||duration<=0)throw err(422,'The selected audio has no valid duration.');
    data={duration:Math.min(seconds,duration),phones:[],captions:spoken?captionCues(transcript??line,Math.min(seconds,duration),[]):[]};
    if(spoken&&duration>seconds+1/24)throw err(422,'The recording exceeds its planned speaking interval. Adjust its timing before approval.');
    if(analyse){
      if(seq.kind!=='dialogue')throw err(400,'Choose a character dialogue recording for phonetic analysis.');
      data.visemes=await phoneticTiming(input,mime,duration,signal);
    }
  }else if(spoken){
    data=language==='English'?(voice.startsWith('mac:')?await runMacSpeech(line,voice,signal):await runSpeech(line,signal,voice)):await synthesizeLanguage(line,language,route,signal);
    if(language!=='English'||data.engine==='macOS system voice')data.captions=captionCues(line,data.duration,[]);
    if(data.duration>seconds+1/24)throw err(422,'Speech for '+seq.name+' exceeds its planned timing. Shorten the line or extend the sequence.');
  }else if(seq.kind==='ambience'&&/wind|forest|air|ambient/i.test(line)){
    if(seconds>120)throw err(409,'Limit local ambience to 120 seconds per sequence.');
    data={bytes:synthAmbience(seconds),duration:seconds,phones:[],captions:[]};
  }else throw err(409,'Import a compatible WAV or MP3 for '+seq.name+'.');
  return {...data,duration:Math.min(seconds,data.duration)};
}

export function mixTracks(tracks){
  const speech=tracks.filter(t=>speechKinds.has(t.kind));
  const output=[];
  const peak=Math.max(1,...speech.map(a=>speech.filter(t=>t.start<=a.start&&t.start+t.duration>a.start).length));
  const beds=Math.max(1,tracks.length-speech.length);
  for(const t of tracks){
    const end=t.start+t.duration;
    if(speechKinds.has(t.kind)){
      output.push({...t,gain:.78/peak,offset:0});
      continue;
    }
    const cuts=[t.start,end,...speech.flatMap(v=>[v.start,v.start+v.duration]).filter(x=>x>t.start&&x<end)].sort((a,b)=>a-b);
    for(let i=1;i<cuts.length;i++){
      const a=cuts[i-1],b=cuts[i];
      if(b-a<.005)continue;
      const talking=speech.some(s=>(a+b)/2>=s.start&&(a+b)/2<s.start+s.duration);
      output.push({...t,start:a,duration:b-a,offset:a-t.start,gain:(t.kind==='sound'?.14:.13)*(talking?.40:1)/beds});
    }
  }
  return output;
}
const mouth=(phone)=>/^(pau|sil|m|b|p)$/.test(phone)?0:/^(ao|ow|uw|uh|w|oy|er)$/.test(phone)?2:1;
const viseme=label=>/[AX]/.test(label)?0:/[EF]/.test(label)?2:1;
export function bindMouth(shot,tracks){
  return {...shot,layers:shot.layers.map(l=>{
    const auto=Array.isArray(l.autoMouthFrames);
    if(!auto&&(l.kind!=='mouth'||l.frames.length!==3))return l;
    const lines=tracks.filter(x=>x.kind==='dialogue'&&x.subjectId===l.subjectId&&(x.visemes?.length||x.phones?.length));
    const mouthCues=lines.flatMap(x=>(x.visemes?.length?x.visemes:x.phones).map(([a,b,p])=>({start:x.start+a,end:Math.min(x.start+x.duration,x.start+b),frame:x.visemes?.length?viseme(p):mouth(p)})).filter(c=>c.end>c.start));
    return mouthCues.length?(auto?{...l,autoMouthCues:mouthCues}:{...l,mouthCues}):l;
  })};
}
