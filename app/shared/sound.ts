export const effects=['None','Fog','Embers','Rain','Runes','Snow'] as const;
export const slots=['voice','bed','effect'] as const;
export type Slot=typeof slots[number];
export type Phone=[number,number,string];
export type Caption={start:number;end:number;text:string};
export type SoundSpec={effect:typeof effects[number];color:string;strength:number;speed:number;scale:number;
  x:number;y:number;start:number;duration:number;captions:boolean;speaker:boolean;voiceGain:number;bedGain:number;effectGain:number;
  voiceOffset:number;ducking:boolean};
export type SoundTrack={id:string;slot:Slot;asset_id:string;duration:number|null;phones:Phone[];captions:Caption[];text:string|null};
export type SceneSound={spec:SoundSpec;tracks:SoundTrack[];version:number};
export const defaultSound:SoundSpec={effect:'None',color:'#ceaeff',strength:.55,speed:1,scale:1,
  x:.5,y:.5,start:0,duration:60,captions:true,speaker:false,voiceGain:.62,bedGain:.27,effectGain:.11,voiceOffset:0,ducking:true};
export function duckByVoice(src:SoundSpec,voice:SoundTrack|undefined,t:number){
  if(src.ducking&&voice?.duration!=null&&t>=src.voiceOffset&&t<src.voiceOffset+voice.duration)return .36;
  return 1;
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
