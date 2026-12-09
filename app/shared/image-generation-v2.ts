import {visualStateTimingProblem} from './visual-state-timing.ts';
/** Local, deterministic generation policy. No inference, network or asset mutation. */
import {renderingStyles,renderingStyleByName,renderingStyleRegistryVersion} from './rendering-styles.ts';
import type {RenderingStyle} from './rendering-styles.ts';
export {renderingStyles};
export type {RenderingStyle};
export type ReferenceConditioning={weight:number;startAt:number;endAt:number};
export type GenerationPreferences={checkpoint:string|null;referenceConditioning?:ReferenceConditioning|null;characterConsistency:boolean;environmentConsistency:boolean;frameContinuity:boolean;approveOpeningFrameFirst:boolean;productionMode?:'guided'|'fast';poseGuidance:'auto'|'off';referenceGeneration:'auto'|'manual';quality:'project'|'Draft'|'Cinematic'|'Premium';inspection:boolean;maxRetries:number;seedMode:'auto'|'sequence'|'manual';seed:number;referenceStrength?:'standard'|'stronger'};
export const generationDefaults:GenerationPreferences={checkpoint:null,referenceConditioning:null,characterConsistency:true,environmentConsistency:true,frameContinuity:true,approveOpeningFrameFirst:false,productionMode:'fast',poseGuidance:'auto',referenceGeneration:'auto',quality:'project',inspection:true,maxRetries:1,seedMode:'auto',seed:1};
type VisualConfig={style?:string;visualTheme?:string;renderingStyle?:string;generation?:Partial<GenerationPreferences>};
export function migrateVisualConfig(c:VisualConfig,approvedArtDirection?:Record<string,string>){
  const legacy=c.style??'AI decides';
  const recognized=(value:string|undefined)=>renderingStyles.includes(value as RenderingStyle)?value as RenderingStyle:undefined;
  const explicit=recognized(c.renderingStyle)??recognized(legacy)??(legacy==='Realistic'?'Photorealistic':undefined);
  // Only explicitly named techniques in approved, positive art-direction fields are reliable.
  const guidance=['Art style','Illustration technique','Rendering style'].map(k=>approvedArtDirection?.[k]??'').join(' ');
  const matches:RenderingStyle[]=(Object.entries({
    Photorealistic:/\b(?:photorealis(?:m|tic)|live[- ]action|photographic)\b/i,Anime:/\banime\b/i,
    'Stylized 3D':/\bstylized 3d\b/i,Painterly:/\bpainterly\b/i,
    Illustrated:/\b(?:illustrated|illustration)\b/i,Documentary:/\bdocumentary photography\b/i,
  }) as [RenderingStyle,RegExp][]).filter(([,re])=>re.test(guidance)).map(([style])=>style);
  const inferred=!/\b(?:no|not|avoid|without)\b/i.test(guidance)&&matches.length===1?matches[0]:undefined;
  const requiresStyleConfirmation=!explicit&&!inferred&&legacy!=='AI decides';
  return {visualTheme:c.visualTheme??(recognized(legacy)||legacy==='Realistic'||legacy==='AI decides'?'':legacy),
    renderingStyle:explicit??inferred??'Illustrated',requiresStyleConfirmation,generation:{...generationDefaults,...c.generation}};
}
export const qualityPresets={Draft:{quality:'draft',steps:20,cfg:5,retries:0,referenceWeight:.55},Cinematic:{quality:'standard',steps:28,cfg:6,retries:1,referenceWeight:.65},Premium:{quality:'high',steps:35,cfg:6,retries:2,referenceWeight:.75}} as const;
export function effectiveGenerationQuality(projectQuality:string,prefs:Pick<GenerationPreferences,'quality'>){
  const quality=prefs.quality==='project'?projectQuality:prefs.quality;
  return Object.hasOwn(qualityPresets,quality)?quality as keyof typeof qualityPresets:'Cinematic';
}
export function generationPreset(projectQuality:string,prefs:GenerationPreferences){return qualityPresets[effectiveGenerationQuality(projectQuality,prefs)];}
export function stableSeed(key:string,manual?:number){if(manual!==undefined)return manual;let h=2166136261;for(const c of key){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
const banned=/\b(?:captions?|subtitles?|publishing|publish|export|fps|timestamps?|duration|animate|animation|keyframes?|narration|dialogue|soundtrack|transitions?|render video)\b/i;
const styleWords=/\b(?:anime|photorealistic|photorealism|documentary|painterly|illustrated|illustration|stylized 3d)\b/gi;
const fragments=(value:unknown)=>String(value??'').split(/[,;\n.]+/).map(s=>s.replace(/\b\d+(?:\.\d+)?\s*(?:s|seconds?)\b/gi,'').replace(/\b\d+:\d+(?::\d+)?\b/g,'').trim()).filter(s=>s&&!banned.test(s));
const compact=(parts:unknown[],budget:number)=>{const out:string[]=[];let size=0;for(const p of parts.flatMap(fragments)){const key=p.toLowerCase();if(out.some(s=>s.toLowerCase()===key||(key.length>4&&s.toLowerCase().includes(key))))continue;const words=p.split(/\s+/).length;if(size>=budget)break;const clipped=p.split(/\s+/).slice(0,budget-size).join(' ');out.push(clipped);size+=Math.min(words,budget-size);}return out.join(', ');};
export function compileImagePrompt({subject='',fields={},identityCues=[],environment='',pose='',perspective='',positive='',negative='',theme='',style='Illustrated',kind='character',role='',format='single',tags=false,budget=72,fullFrame=false}:{subject?:string;fields?:Record<string,string>;identityCues?:string[];environment?:string;pose?:string;perspective?:string;positive?:string;negative?:string;theme?:string;style?:string;kind?:string;role?:string;format?:'single'|'sheet';tags?:boolean;budget?:number;fullFrame?:boolean}){
  const clean=(s:string)=>s.replace(styleWords,'').trim();
  const relevant=Object.entries(fields).filter(([k])=>!banned.test(k)&&!/(narrative|personality|body language|expressions?|poses?|variations?|requirements?|prompt|Art style|Illustration technique|design rules)/i.test(k)).map(([,v])=>v);
  const base=fullFrame?['complete full-frame cinematic composition',subject,pose,...relevant]:kind==='background'?['environment only','no people',environment,...relevant]:[kind==='character'?'single person':'single object',subject,pose,...relevant];
  const cap=Math.max(24,Math.min(120,budget));
  const technique=renderingStyleByName(style);
  const prefix=[tags?'masterpiece, best quality':'',style,technique?.positive??'',format==='single'?'single cinematic image':''];
  const previousPositive=compact([...prefix,...base.map(clean),clean(perspective),clean(theme),clean(positive),'consistent lighting, detailed texture, no text'],cap);
  const guide:Record<string,string>={
    'character-reference':'full body head to toe in frame, centered single person, plain background',
    character:'one clearly readable subject, consistent physical identity',
    expression:'same face and clothing, expression detail',
    face:'one face close-up, stable facial features',
    mouth:'aligned mouth detail, matching face and lighting',
    background:fullFrame?'complete full-frame shot artwork with all specified subjects':'environment establishing layer, no people',
    midground:'midground environment layer, readable depth',
    foreground:'foreground element, clear near-camera silhouette',
    object:'one complete object with readable silhouette and scale',
    environment:'one environment state with stable architecture',
    lighting:'lighting overlay, no people',
  };
  const limit=(v:string,n:number)=>compact([clean(v)],n);
  const identity=kind==='background'?environment:subject;
  const explicitEthnicity=fields['Ethnicity and race']?.trim();
  const identityGuidance=[...(explicitEthnicity?[`Character ethnicity and race: ${explicitEthnicity}. Follow this specified identity and keep it consistent.`]:[]),...identityCues];
  // Reserve space for pose and framing. One long identity paragraph cannot displace them.
  const pos=fullFrame?compact([
    ...prefix,...identityGuidance.map(v=>limit(v,24)),'complete full-frame composition, show all specified subjects together',
    limit(pose,11),limit(perspective,8),limit(positive,Math.max(cap,160)),...relevant.map(v=>limit(v,7)),limit(theme,8),
    'consistent lighting, detailed texture, no text',
  ],Math.max(cap,160)):Object.hasOwn(guide,role)?compact([
    ...prefix,...identityGuidance.map(v=>limit(v,24)),limit(pose,11),limit(perspective,8),guide[role],limit(identity,19),
    ...relevant.map(v=>limit(v,7)),limit(positive,13),limit(theme,8),'consistent lighting, detailed texture, no text',
  ],cap):previousPositive;

  const common='lowres, watermark, text, deformed anatomy'+(style==='Watercolor'||style==='Pixel Art'?'':', blurry');
  const single=format==='single'?'comic panels, storyboard grid, character sheet, expression sheet, collage, duplicate subjects, split screen, multiple views':'';
  const photo=['Photorealistic','Documentary'].includes(style)?'anime, manga, cartoon rendering':'';
  const neg=compact([photo,technique?.negative,single,common,negative],100);
  // The old key remains a lookup alias for already generated V2 artwork. Prompts sent to
  // the backend always use the current negative conditioning, not the alias text.
  const previousNegative=compact([clean(negative),common,single],100);
  return {positive:pos,negative:neg,previousPositive,previousNegative,compiler:{version:role?5:4,styleRegistryVersion:renderingStyleRegistryVersion,styleGuidance:technique?.positive??style,negativeStyleGuidance:technique?.negative??'',wordBudget:budget,conditioning:'Word budget is conservative; exact checkpoint tokenizer usage is unavailable.'}};
}
export function selectShotReference(candidates:{id:string;name:string;kind:string;enabled:boolean;available:boolean;current?:boolean}[],framing='',focus=''){
  const text=framing.toLowerCase();
  const scored=candidates.map(c=>{
    const named=!!c.name&&text.includes(c.name.toLowerCase());
    const focus=c.kind==='character'?/portrait|face|expression|reaction|full.body|medium shot/i.test(text):
      c.kind==='object'?/close.?up|insert|detail|macro/i.test(text):/establishing|environment|landscape|empty|wide/i.test(text);
    return {...c,score:(named?100:0)+(focus?40:0)+(c.kind==='character'?10:c.kind==='object'?5:0)};
  });
  const target=focus.trim().toLowerCase(),matches=(c:typeof scored[number])=>!!target&&(target===c.name.toLowerCase()||target===c.kind||target==='environment'&&c.kind==='background');
  // Shot relevance decides between identities. Within one identity, the current approved version beats older compatible ones; the id only breaks what remains.
  const eligible=scored.filter(c=>c.enabled&&c.available).sort((a,b)=>Number(matches(b))-Number(matches(a))||b.score-a.score||Number(!!b.current)-Number(!!a.current)||a.id.localeCompare(b.id));
  const selected=eligible[0];
  return {selectedId:selected?.id??null,limitation:'The current workflow conditions one identity image; other visible identities remain textual guidance.',
    references:scored.map(c=>({id:c.id,name:c.name,kind:c.kind,selected:c.id===selected?.id,
      reason:!c.enabled?'Identity consistency disabled':!c.available?'No compatible approved image available':c.id===selected?.id?'Best available match for the shot framing and visible subjects':'Lower shot relevance; one identity image supported'}))};
}
/** Select a primary identity before checking image availability. Guided
 * production then waits for that intended identity instead of silently
 * substituting an unrelated but already-approved reference. */
export function preferredShotIdentity<T extends {id:string;name:string;kind:string}>(identities:T[],prefs:Pick<GenerationPreferences,'characterConsistency'|'environmentConsistency'>,framing='',focus=''):T|undefined{
  const candidates=identities.map(i=>({...i,enabled:i.kind==='character'?prefs.characterConsistency:i.kind==='background'?prefs.environmentConsistency:true,available:true}));
  const choice=selectShotReference(candidates,framing,focus).selectedId;
  return identities.find(i=>i.id===choice);
}
/** A single whole-image adapter cannot isolate physical identity from composition.
 * Restrict automatic influence, not creative intent. Explicit user choices remain
 * available, and these conservative defaults require live artistic acceptance. */
export function shotReferenceConditioning({kind,weight,explicit=false,hasStyle=false,framing='',override=null,strength='standard'}:{kind:string;weight:number;explicit?:boolean;hasStyle?:boolean;framing?:string;override?:ReferenceConditioning|null;strength?:'standard'|'stronger'}){
  const purpose=kind==='background'?'environment':kind==='character'?'character-identity':kind==='object'?'object-identity':'identity';
  const closeFocus=kind==='character'&&/\b(?:portrait|face close.up|facial close.up|headshot)\b/i.test(framing);
  const styleOnly=kind==='background'&&!explicit&&!hasStyle;
  if(override)return {purpose,weight:override.weight,styleOnly,startAt:override.startAt,endAt:override.endAt,reason:'Project reference conditioning override; artistic consistency is unverified.'};
  const stronger=strength==='stronger'&&!explicit&&!styleOnly,boost=stronger?.15:0;
  const effective=explicit?weight:Math.min(weight,boost+(kind==='character'?closeFocus?.45:.30:.35));
  return {purpose,weight:effective,styleOnly,startAt:explicit?0:styleOnly?0:stronger?.1:.25,endAt:explicit||styleOnly?1:stronger?.9:.85,
    reason:explicit?'Explicit reference selection; whole-image influence remains.':styleOnly?'Location appearance guidance, not a geometry constraint.':stronger?'Stronger reference influence chosen for this project. It may copy the reference pose or background.':'Reduced, delayed whole-image identity conditioning to give the authored composition more influence. Identity isolation is not guaranteed.'};
}
export function chooseGenerationMethod({previous=false,reference=false,pose=false,change='',continuity=true,mask=false}:{previous?:boolean;reference?:boolean;pose?:boolean;change?:string;continuity?:boolean;mask?:boolean}){
  if(mask)return {method:'inpainting',denoise:.45};
  if(pose)return {method:'pose-guided',denoise:1};
  // A low denoise level is appropriate for a glance or expression, but can
  // keep doors closed or a newspaper hidden despite the next frame's prompt.
  if(previous&&continuity&&/\b(?:doors? (?:open|opens|opening|part|parts|close|closes|closing)|(?:open|opening|unfold|unfolding) (?:the |a )?(?:newspaper|letter|book)|reveal|reveals|revealing|transform|transforms)\b/i.test(change))
    return {method:'image-to-image',denoise:.65};
  if(previous&&continuity&&!/wide|close.?up|perspective|walk|run|turn around|new shot/i.test(change))return {method:/expression|eyes|smile|frown/i.test(change)?'expression-guided':'image-to-image',denoise:.32};
  return {method:reference?'reference-to-image':'text-to-image',denoise:1};
}
/** For a complete shot, the previous frame's pixels are inherited only when the change is explicitly subtle or structural (with continuity on), or when the user selected a source image. Unknown or unspecified changes generate an independent composition at denoise 1; approved identity and style references still guide it. Denoise presets are uncalibrated; change them only with comparative evidence. */
export function chooseFullFrameMethod({previous=false,reference=false,pose=false,mask=false,continuity=true,change='unknown',sourceExplicit=false}:{previous?:boolean;reference?:boolean;pose?:boolean;mask?:boolean;continuity?:boolean;change?:string;sourceExplicit?:boolean}){
 if(mask)return {method:'inpainting',denoise:.45,reason:'Explicit regional correction mask'};
 if(pose)return {method:'pose-guided',denoise:1,reason:'Explicit supported pose guidance'};
 if(previous&&change!=='new-composition'&&(sourceExplicit||continuity&&(change==='subtle'||change==='structural'))){
   const denoise=change==='subtle'?.4:change==='structural'?.75:.68;
   return {method:'image-to-image',denoise,reason:sourceExplicit?'User-selected source image: retain its composition while permitting '+(change==='unknown'?'unspecified':change)+' change.':'Authored '+change+' change: retain the preceding frame composition while permitting change.'};
 }
 if(previous&&change==='unknown')return {method:reference?'reference-to-image':'text-to-image',denoise:1,reason:'No subtle or structural change was classified, so the preceding frame is not inherited. The independent composition keeps approved identity and style references.'};
 return {method:reference?'reference-to-image':'text-to-image',denoise:1,reason:change==='new-composition'?'New composition requested: do not inherit preceding pixels.':'Independent complete-shot composition.'};
}
export function timedPose(value:string,index:number,count:number,start:number,end:number){
  const m=/^\s*(\d+(?:\.\d+)?)\s*s?\s*[-:—]\s*(.+)$/.exec(value);
  return {pose:m?.[2]??value,time:m?Math.max(start,Math.min(end,Number(m[1]))):start+(end-start)*index/Math.max(1,count)};
}
/** Time for the images still missing. Measured averages are kept per model and quality, because a Draft frame and a High frame take very different times. Fewer than three recorded images in a group is not enough to trust its average, so the planning fallback applies. */
export function estimateGeneration(samples:{model?:string|null;quality?:string|null;seconds?:number|null}[],missing:number,fallbackSeconds=180){
 const groups=new Map<string,number[]>();
 for(const s of samples){
  if(!s.model||!s.quality||!Number.isFinite(s.seconds)||(s.seconds as number)<=1)continue;
  const key=s.model+':'+s.quality;groups.set(key,[...(groups.get(key)??[]),s.seconds as number]);
 }
 const best=[...groups].filter(([,v])=>v.length>=3).sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]))[0];
 if(!best)return {perImageSeconds:fallbackSeconds,seconds:Math.round(missing*fallbackSeconds),measured:false,sampleCount:0,basis:'planning fallback (fewer than 3 recorded images per model and quality)'};
 const [key,values]=best,mean=values.reduce((a,b)=>a+b,0)/values.length;
 return {perImageSeconds:mean,seconds:Math.round(missing*mean),measured:true,sampleCount:values.length,basis:key.replace(':',' · ')+' mean of '+values.length+' recorded images'};
}
export function workload(images:number,minutes:number){if(!Number.isInteger(images)||images<1||images>120||!Number.isFinite(minutes)||minutes<.5||minutes>15)throw new Error('Choose 1–120 images and 0.5–15 measured minutes per image.');return Math.round(images*minutes*60);}

/** Explicit shot-relative pose times remain independent of video FPS. Reject invalid / unsorted keyframes. */
export function poseDurations(poses:string[],count:number,start:number,end:number):number[]|null{
 if(!poses.some(p=>/^\s*\d+(?:\.\d+)?\s*s?\s*[-:—]/.test(p)))return null;
 if(poses.length!==count)throw new Error('Timed poses require one image per pose. Match Suggested images and quality to the timed pose count.');
 const times=poses.map(p=>{const m=/^\s*(\d+(?:\.\d+)?)\s*s?\s*[-:—]/.exec(p);if(!m)throw new Error('Give every pose a shot-relative time.');return Number(m[1]);});
 const problem=visualStateTimingProblem(times,start,end);if(problem)throw new Error(problem);
 return times.map((t,i)=>(times[i+1]??end)-t);
}
