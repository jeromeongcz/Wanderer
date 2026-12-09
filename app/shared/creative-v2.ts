import { newSequence } from './sequences.ts';
import type { Sequence } from './sequences.ts';
/** Compact, versioned production metadata. Legacy scene fields remain the execution contract. */
export const briefGroups = {
  Story: ['Target audience','Storytelling style','Narrative perspective','Story structure','Emotional tone','Creative freedom','Ending type','Additional creative instructions'],
  Script: ['Narration style','Narration perspective','Story pacing','Preferred scene duration','Script complexity','Narration speed'],
  Visual: ['Illustration technique','Visual complexity','Color palette','Lighting direction','Cinematic style','Camera preferences','Character design preferences','Environment design preferences'],
  Animation: ['Animation style','Motion intensity','Motion complexity','Character motion preference','Camera motion preference','Environmental motion preference','Sequence smoothness','Motion continuity','Facial animation','Secondary movement'],
  Audio: ['Voice direction','Narration tone','Music mood','Ambient sound preferences','Sound effect preferences'],
  Production: ['Production complexity','Asset generation budget','Preferred asset reuse level','Maximum unique assets','Character count preference','Local generation time preference','Character consistency preference'],
} as const;
export type BriefDetails={research:'automatic'|'manual'|'disabled'; fields:Record<string,string>};
export const briefDefaults=(factual:boolean):BriefDetails=>({research:factual?'manual':'disabled',fields:{'Story structure':factual?'Question, evidence, takeaway':'Setup, escalation, resolution','Preferred asset reuse level':'Reuse compatible approved artwork first'}});
export const briefPreset=(kind:'story'|'factual'|'series'):BriefDetails=>({...briefDefaults(kind==='factual'),fields:{...briefDefaults(kind==='factual').fields,
  'Story pacing':kind==='factual'?'Clear and measured':'Build tension steadily',
  'Ending type':kind==='series'?'Cliffhanger':kind==='factual'?'Evidence-based takeaway':'Meaningful resolution',
}});
export const scriptFields=['Setup','Development','Rising tension','Climax','Resolution','Meaningful ending'] as const;
export const artFields=['Art style','Illustration technique','Color palette','Lighting style','Shading technique','Texture preferences','Contrast','Composition preferences','Camera aesthetic','Character design rules','Environment design rules','Visual complexity','Positive prompt','Negative prompt','Visual restrictions'] as const;
export const identityFields={
  character:['Narrative role','Ethnicity and race','Age','Physical appearance','Anatomy and proportions','Facial characteristics','Hair','Clothing','Accessories','Personality','Body language','Default expressions','Required expressions','Required poses','Clothing variations','Animation requirements','Positive prompt','Negative prompt','Appearance restrictions'],
  environment:['Location description','Architecture','Landscape','Atmosphere','Lighting','Color palette','Environmental details','Time of day variations','Weather variations'],
  object:['Materials','Colors','Relative scale','Required variations','Animation requirements'],
} as const;
export const shotFields=['Objective','Foreground','Midground','Background','Subject placement','Poses','Expressions','Clothing variations','Framing','Camera angle','Lighting','Atmosphere','Environmental motion','Narration','Ambient audio','Sound effects','Transition','Image generation instructions','Continuity','Visual focus','Visible subjects','Visible text'] as const;
export const cameraMoves=['Static','Pan','Tilt','Zoom','Dolly','Tracking','Shake','Focus','Parallax','Cinematic'] as const;
export const subjectActions=['Idle','Breathing','Walking','Running','Jumping','Sitting','Gestures','Talking','Blinking','Facial expressions','Hair movement','Clothing movement','Object interaction'] as const;
export const capabilities=['Flat-image transformation','Layered animation','Procedural animation','Pose sequence','Segmented character','Skeletal rig','Facial animation','Unsupported or future capability'] as const;
export const assetKinds=['foreground','background','pose','expression','clothing','mask','depth map','segment','rig','other'] as const;
export const referenceUses=['IP-Adapter','CLIP Vision','ControlNet','Pose conditioning','Reference conditioning','Inpainting','Background removal','Depth estimation','Rig-ready artwork'] as const;
export const motionFields=['Entrance','Entrance direction','Action details','Exit','Exit direction','Start position','End position','Rotation direction','Scale changes','Expression changes','Pose changes','Motion path','Required animation assets'] as const;
export type IdentityKind=keyof typeof identityFields;
export type DirectionFields=Record<string,string>;
export type VisualSpec={fields:DirectionFields;referenceIds:string[];approved:boolean;locked:boolean;revision:number};
export type Identity=VisualSpec&{id:string;referenceUses:string[]};
export type Prop=Identity&{name:string;description:string};
export type SubjectMotion={subjectId:string;capability:string;action:string;entranceSeconds:number;start:number;end:number;exitSeconds:number;intensity:number;speed:number;loop:boolean;fields:DirectionFields};
export type ShotSpec={intentionalStill?:{reason:string;basis:string};id:string;title:string;seconds:number;fields:DirectionFields;characterIds:string[];objectIds:string[];camera:typeof cameraMoves[number];dialogue:{speakerId:string;line:string}[];motions:SubjectMotion[];assets:{kind:typeof assetKinds[number];name:string}[];reuseIds:string[];style:DirectionFields;sequences?:Sequence[];motionIntents?:import('./motion-intent.ts').MotionIntent[];actionCompatibility?:import('./actions.ts').ActionCompatibility[]};
export type PlanScene={id:string;objective:string;emotion:string;style:DirectionFields;shots:ShotSpec[]};
export type PlanHistory={version:number;created:number;approved:boolean};
export const newId=()=>crypto.randomUUID();
export const emptyVisual=():VisualSpec=>({fields:{},referenceIds:[],approved:false,locked:false,revision:1});
export const newIdentity=():Identity=>({...emptyVisual(),id:newId(),referenceUses:[]});
export const newShot=(seconds:number,title='New shot',fullFrame=false):ShotSpec=>({id:newId(),seconds,title,fields:{},characterIds:[],objectIds:[],camera:'Static',dialogue:[],motions:[],assets:[],reuseIds:[],style:{},
  ...(fullFrame?{sequences:[{...newSequence(seconds),fullFrame:true,description:'Complete full-frame illustration for '+title+'.'}]}:{})});
export const newScene=(seconds:number,fullFrame=false):PlanScene=>({id:newId(),objective:'',emotion:'',style:{},shots:[newShot(seconds,'Establishing shot',fullFrame)]});
export function timedShots(shots:ShotSpec[]){
  let end=0;return shots.map(shot=>{const start=end;end+=shot.seconds;return {shot,start,end};});
}
export const resolvedStyle=(project:DirectionFields,scene:DirectionFields,shot:DirectionFields)=>({...project,...scene,...shot});
export const wordCount=(s:string)=>s.trim().split(/\s+/u).filter(Boolean).length;
export const speakingSeconds=(s:string)=>Math.ceil(wordCount(s)*60/145);
