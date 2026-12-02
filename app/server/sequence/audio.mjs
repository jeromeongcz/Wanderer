import {createHash} from 'node:crypto';
import {captionCues,synthAmbience,runSpeech} from '../audio/engine.mjs';
import {probe} from '../export/native.mjs';
import {CreativeError} from '../creative/providers.mjs';

const err=(status,message)=>new CreativeError(status,message);
const speechKinds=new Set(['narration','dialogue']);
export const audioKey=(seq,language)=>createHash('sha256').update(JSON.stringify(['seq-audio-v1',seq.kind,seq.subjectId,seq.description,seq.action,seq.end-seq.start,language])).digest('hex');
export async function buildAudio(seq,language,{input=null,signal}={}){
  const seconds=seq.end-seq.start, line=seq.description, spoken=speechKinds.has(seq.kind);
  let data;
  if(input){
    const info=await probe(input,signal),stream=info.streams?.find(s=>s.codec_type==='audio');
    if(!stream)throw err(422,'The selected source does not contain audio.');
    const duration=Number(stream.duration??info.format.duration);
    if(!Number.isFinite(duration)||duration<=0)throw err(422,'The selected audio has no valid duration.');
    data={duration:Math.min(seconds,duration),phones:[],captions:spoken?captionCues(line,Math.min(seconds,duration),[]):[]};
    if(spoken&&duration>seconds+1/24)throw err(422,'The recording exceeds its planned speaking interval. Adjust its timing before approval.');
  }else if(spoken){
    if(language!=='English')throw err(409,'Local speech uses English Flite. Assign an imported recording for '+language+'.');
    data=await runSpeech(line,signal);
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
export function bindMouth(shot,tracks){
  return {...shot,layers:shot.layers.map(l=>{
    if(l.kind!=='mouth'||l.frames.length!==3)return l;
    const lines=tracks.filter(x=>x.kind==='dialogue'&&x.subjectId===l.subjectId&&x.phones.length);
    const mouthCues=lines.flatMap(x=>x.phones.map(([a,b,p])=>({start:x.start+a,end:x.start+b,frame:mouth(p)})));
    return mouthCues.length?{...l,mouthCues}:l;
  })};
}
