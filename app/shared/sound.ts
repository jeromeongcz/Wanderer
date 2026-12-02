export const effects=['None','Fog','Embers','Rain','Runes','Snow'] as const;
export const slots=['voice','bed','effect'] as const;
export type Slot=typeof slots[number];
export type MouthCue=[number,number,'A'|'B'|'C'|'D'|'E'|'F'|'X'];
export type Phone=[number,number,string];
export type Caption={start:number;end:number;text:string};
export type AudioTiming={at:number;in:number;out:number|null;muted:boolean};
export const defaultAudioTiming:AudioTiming={at:0,in:0,out:null,muted:false};
export type SoundSpec={effect:typeof effects[number];color:string;strength:number;speed:number;scale:number;
  x:number;y:number;start:number;duration:number;captions:boolean;speaker:boolean;voiceGain:number;bedGain:number;effectGain:number;
  voiceOffset:number;ducking:boolean;timing?:Partial<Record<Slot,AudioTiming>>};
export type SoundTrack={id:string;slot:Slot;asset_id:string;duration:number|null;phones:Phone[];captions:Caption[];text:string|null};
export type DialogueSource={asset_id:string;name:string;duration:number;voice?:string|null;line?:string|null;activityReady?:boolean;phoneticReady?:boolean};
export type LocalVoice={id:string;label:string;language:string};
export type DialogueClip={id:string;asset_id:string;speaker:string;caption:string;start:number;sourceIn:number;sourceOut:number;gain:number};
export type SceneSound={spec:SoundSpec;tracks:SoundTrack[];version:number;dialogue?:DialogueClip[];dialogueSources?:DialogueSource[];dialoguePhonemes?:Record<string,Phone[]>;dialogueActivity?:Record<string,string>;dialogueMouthCues?:Record<string,MouthCue[]>};
export const dialogueActivityRate=25;
export const dialogueLength=(clip:DialogueClip)=>clip.sourceOut-clip.sourceIn;
export function dialogueSourceTime(clip:DialogueClip,time:number){
  const elapsed=time-clip.start;
  return elapsed>=0&&elapsed<dialogueLength(clip)&&clip.gain>0?clip.sourceIn+elapsed:null;
}
export function timedDialogueSpeakers(sound?:SceneSound){
  return [...new Set(sound?.dialogue?.filter(c=>c.gain>0&&(sound.dialoguePhonemes?.[c.asset_id]?.length||sound.dialogueActivity?.[c.asset_id]||sound.dialogueMouthCues?.[c.asset_id]?.length)).map(c=>c.speaker)??[])];
}
export function hasMouthTiming(sound?:SceneSound,speaker?:string){
  return speaker?timedDialogueSpeakers(sound).includes(speaker):!!sound?.tracks.find(t=>t.slot==='voice')?.phones.length;
}
export function speechMouthAt(sound:SceneSound|undefined,t:number,speaker?:string){
  if(!sound)return {open:0,width:1};
  if(speaker){
    const clip=sound.dialogue?.find(c=>c.speaker===speaker&&dialogueSourceTime(c,t)!==null);
    const time=clip?dialogueSourceTime(clip,t):null;
    const phones=clip&&sound.dialoguePhonemes?.[clip.asset_id];
    if(time!==null&&clip){
      if(phones?.length)return mouthAt(phones,time);
      const cues=sound.dialogueMouthCues?.[clip.asset_id];
      if(cues?.length){
        let lo=0,hi=cues.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(cues[mid]![1]<=time)lo=mid+1;else hi=mid;}
        const cue=cues[lo],shape=cue&&time>=cue[0]?cue[2]:'X';
        if(shape==='E'||shape==='F')return {open:.55,width:.65};
        if(shape==='D'||shape==='C'||shape==='B')return {open:shape==='D'?.8:shape==='C'?.55:.32,width:1};
        return {open:0,width:1};
      }
      const activity=sound.dialogueActivity?.[clip.asset_id];
      const frame=Math.floor(time*dialogueActivityRate+1e-8);
      if(activity&&(parseInt(activity[frame>>2]??'0',16)&(1<<(frame&3))))return {open:.65,width:1};
    }
    return {open:0,width:1};
  }
  const voice=sound.tracks.find(t=>t.slot==='voice'),time=audioSourceTime(sound.spec,'voice',t,voice?.duration);
  return time!==null&&voice?mouthAt(voice.phones,time):{open:0,width:1};
}
export function voiceBusGain(sound:Pick<SceneSound,'spec'|'tracks'|'dialogue'>){
  const hasNarration=sound.tracks.some(t=>t.slot==='voice')&&!sound.spec.timing?.voice?.muted;
  return sound.spec.voiceGain*(hasNarration&&sound.dialogue?.some(c=>c.gain>0) ? .5 : 1);
}
export function dialogueCaptions(sound:Pick<SceneSound,'spec'|'dialogue'>):Caption[]{
  if(!sound.spec.captions||sound.spec.voiceGain<=0)return [];
  return (sound.dialogue??[]).flatMap(c=>c.gain>0&&c.caption?[{start:c.start,end:c.start+dialogueLength(c),text:c.speaker+': '+c.caption}]:[]);
}
export function mixedCaptionAt(sound:SceneSound,t:number):string|undefined{
  const voice=sound.tracks.find(row=>row.slot==='voice');
  const narration=sceneCaptions(sound.spec,voice).find(x=>t>=x.start&&t<x.end)?.text;
  const dialogue=dialogueCaptions(sound).find(x=>t>=x.start&&t<x.end)?.text;
  return dialogue&&narration?dialogue+' · '+narration:dialogue??narration;
}
export const defaultSound:SoundSpec={effect:'None',color:'#ceaeff',strength:.55,speed:1,scale:1,
  x:.5,y:.5,start:0,duration:60,captions:true,speaker:false,voiceGain:.62,bedGain:.27,effectGain:.11,voiceOffset:0,ducking:true};
export function audioWindow(spec:SoundSpec,slot:Slot,duration?:number|null){
  const edit=spec.timing?.[slot]??defaultAudioTiming;
  const start=slot==='voice'?spec.voiceOffset:edit.at;
  const end=Math.min(edit.out??Infinity,duration??Infinity);
  return {start,in:edit.in,out:end,length:Math.max(0,end-edit.in),muted:edit.muted};
}
export function audioSourceTime(spec:SoundSpec,slot:Slot,sceneTime:number,duration?:number|null):number|null{
  const w=audioWindow(spec,slot,duration);
  const dt=sceneTime-w.start;
  return !w.muted&&dt>=0&&dt<w.length?w.in+dt:null;
}
export function sceneCaptions(spec:SoundSpec,voice:SoundTrack|undefined):Caption[]{
  if(!voice||!spec.captions)return [];
  const w=audioWindow(spec,'voice',voice.duration);
  if(w.muted)return [];
  return voice.captions.flatMap(c=>{
    const start=Math.max(c.start,w.in),end=Math.min(c.end,w.out);
    return end-start>.025?[{start:w.start+start-w.in,end:w.start+end-w.in,text:c.text}]:[];
  });
}
export function duckByVoice(src:SoundSpec,voice:SoundTrack|undefined,t:number){
  return src.ducking&&voice&&(voice.duration!=null||src.timing?.voice?.out!=null)&&audioSourceTime(src,'voice',t,voice.duration)!==null?.36:1;
}
function shape(phone:string){
  if(/^(pau|sil|h#|m|p|b)$/.test(phone))return [0,1] as const;
  if(/^(uw|uh|ow|oy|w|ao|r)$/.test(phone))return [.5,.61] as const;
  if(/^(aa|ae|ah|aw|ay|eh|er)$/.test(phone))return [.80,1] as const;
  return [.31,1.09] as const;
}
export function mouthAt(phones:Phone[],t:number){
  const i=phones.findIndex(([a,b])=>t>=a&&t<b);
  const row=phones[i];if(!row)return {open:0,width:1};
  const [a,b,p]=row,[open,width]=shape(p);
  const nearest=t-a<b-t?phones[i-1]:phones[i+1];
  if(!nearest)return {open,width};
  const [oo,ow]=shape(nearest[2]);
  const blend=.5*Math.max(0,1-Math.min(t-a,b-t)/Math.min(.035,(b-a)/2));
  return {open:open+(oo-open)*blend,width:width+(ow-width)*blend};
}
