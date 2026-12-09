import {renderingStyleByName,renderingStyleRegistryVersion} from '../../shared/rendering-styles.ts';

const text=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim():'';
const words=v=>v.split(/\s+/).filter(Boolean).length;
const pairs=(fields,keys)=>keys.flatMap(key=>text(fields?.[key])?[{label:key,value:text(fields[key])}]:[]);
const identityKeys={
 character:['Ethnicity and race','Age','Physical appearance','Anatomy and proportions','Facial characteristics','Hair','Clothing','Accessories','Appearance restrictions'],
 background:['Location description','Architecture','Landscape','Atmosphere','Lighting','Color palette','Environmental details'],
 object:['Materials','Colors','Relative scale'],
};
/** Explicit current-state and stable shot fields are not filtered by keywords.
 * Legacy mixed-purpose instructions remain optional, not authoritative. */
export function resolveFullFrameVisual({shot,sequence,scene,subjects,style,visual,state,stateDirection,draft,legacyBudget=false}){
 const fields=shot.fields??{},animated=sequence.method==='frames',fragments=[],overrides=[];
 const overridesEnabled=!legacyBudget;
 const hasOverride=key=>overridesEnabled&&stateDirection?.[key]!==undefined;
 const override=(key,original)=>{if(!hasOverride(key))return original;overrides.push(key);return stateDirection[key];};
 const add=(label,value,required=false)=>{
   const v=text(value);if(v)fragments.push({label,value:v,required});
 };
 add('Composition','complete full-frame cinematic composition; single finished shot, not a reference sheet',true);
 add('Current visual state',state||(!animated?sequence.action:''),true);
 add('Shot description',override('shotDescription',shot.description),true);
 add('Shot composition',override('composition',shot.composition),true);
 add('Shot framing',hasOverride('composition')||overridesEnabled&&stateDirection?.framing?'':shot.shot,true);
 const effectiveFields={...fields,...(hasOverride('composition')?{Framing:'','Camera angle':'','Visual focus':''}:{}),...(stateDirection?.focus?{'Visual focus':stateDirection.focus}:{}),...(stateDirection?.placement?{'Subject placement':stateDirection.placement}:{}),...(stateDirection?.framing?{Framing:stateDirection.framing,'Camera angle':''}:{}),...(Array.isArray(stateDirection?.visibleSubjectIds)?{'Visible subjects':subjects.length?subjects.map(x=>x.subject.name).join(', '):'No registered subjects visible'}:{})};
 for(const key of ['foreground','midground','background']){const label=key[0].toUpperCase()+key.slice(1);effectiveFields[label]=override(key,effectiveFields[label]);}
 for(const p of pairs(effectiveFields,['Visual focus','Framing','Camera angle','Subject placement','Foreground','Midground','Background','Visible subjects']))add(p.label,p.value,true);
 add('Perspective',override('perspective',overridesEnabled&&(stateDirection?.framing||hasOverride('composition'))?'':sequence.perspective),true);
 if(!legacyBudget&&(animated&&(hasOverride('composition')||stateDirection?.changes)||hasOverride('shotDescription'))){
   overrides.push('mixed complete artwork direction');
   add('State precedence','Depict the current visual state. Keep only unaffected shot details; current changes override earlier states.',true);
 }else add('Complete artwork direction',sequence.description,true);
 add('Visible text',stateDirection?.visibleText??fields['Visible text'],true);
 add('Current expression',stateDirection?.expression,true);
 add('Elements changing now',stateDirection?.changes,true);
 add('Preserve in this state',stateDirection?.preserve,true);
 // Camera movement describes an authored shot, not the preceding reference pose.
 add('Camera direction',override('cameraDirection',overridesEnabled&&(stateDirection?.framing||hasOverride('composition'))?'':shot.camera));
 for(const key of ['lighting','atmosphere']){const label=key[0].toUpperCase()+key.slice(1);add(label,override(key,fields[label]),!legacyBudget);}
 for(const {kind,subject} of subjects){
   const identity=subject.identity??subject;
   const subjectState=legacyBudget?null:stateDirection?.subjectStates?.find(s=>s.identityId===identity.id);
   const identityFields={...identity.fields};
   // Explicit mutable appearance replaces mixed legacy descriptions, not just
   // the clothing field; structured unaffected identity facts still survive.
   if(subjectState?.appearance!==undefined)for(const key of ['Physical appearance','Anatomy and proportions','Facial characteristics','Hair','Appearance restrictions'])delete identityFields[key];
   if(subjectState?.clothing!==undefined){delete identityFields.Clothing;delete identityFields.Accessories;}
   const value=[text(subject.name),subjectState?.appearance!==undefined||subjectState?.clothing!==undefined?'':text(subject.description),...pairs(identityFields,(identityKeys[kind]??[]).filter(key=>kind!=='background'||!hasOverride(key==='Lighting'?'lighting':key==='Atmosphere'?'atmosphere':'__none__'))).map(p=>p.label+': '+p.value),...['appearance','clothing','pose','placement','expression'].flatMap(key=>subjectState?.[key]?[key+': '+subjectState[key]]:[])].filter(Boolean).join('; ');
   add(kind==='background'?'Location appearance':kind==='character'?'Character identity if visible':'Object identity if visible',value,!legacyBudget);
 }
 add('Continuity',!legacyBudget&&stateDirection?.subjectStates?.some(s=>s.clothing!==undefined||s.appearance!==undefined)?'Preserve unaffected identity, camera perspective and location; honor the explicitly authored appearance changes.':'Preserve identity, established clothing, camera perspective, location and unaffected details; depict only the current visible state.');
 if(hasOverride('continuity'))add('State continuity',override('continuity',sequence.continuity),true);
 else{add('Shot continuity',fields.Continuity);add('State continuity',sequence.continuity);add('Project continuity',draft.continuity);}
 const technique=renderingStyleByName(visual.renderingStyle);
 add('Rendering style',visual.renderingStyle+'; '+(technique?.positive??''),!legacyBudget);
 for(const p of pairs(style,['Color palette','Lighting style','Shading technique','Texture preferences','Contrast','Composition preferences','Camera aesthetic','Character design rules','Environment design rules','Visual restrictions']))add(p.label,p.value);
 add('Visual theme',visual.visualTheme);
 // Legacy free text can contain future events or operational notes. Do not
 // inherit whole-action/pose lists into every animated state. A still has no
 // future frame; its existing explicit instructions remain useful.
 if(!animated&&!hasOverride('shotDescription')){
   for(const p of pairs(fields,['Poses','Expressions','Clothing variations','Image generation instructions']))add(p.label,p.value);
   add('Artwork instructions',sequence.positive);
 }else if(animated&&!state){
   // The existing validator handles malformed empty state lists; report rather
   // than invent a visual state.
   add('Artwork instructions',sequence.positive);
 }
 add('Style guidance',style['Positive prompt']);
 const visibleText=text(stateDirection?.visibleText??fields['Visible text']);
 const negativeParts=[technique?.negative,'comic panels, storyboard grid, character sheet, expression sheet, collage, duplicate subjects, split screen, multiple views',
  'lowres, watermark, deformed anatomy',visibleText?'':'unwanted text',style['Negative prompt'],sequence.negative].map(text).filter(Boolean);
 // Authored negatives may still contradict exact text; surface the conflict,
 // do not silently remove a user's explicit restriction.
 const textConflict=!!visibleText&&/\b(?:no text|illegible text|text|letters|numbers|typography)\b/i.test([style['Negative prompt'],sequence.negative].filter(Boolean).join(' '));
 const framing=fragments.filter(f=>['Shot composition','Shot framing','Framing','Camera angle','Perspective'].includes(f.label)).map(f=>f.value).join('. ');
 const focus=text(effectiveFields['Visual focus']);
 const visibleIds=new Set(subjects.map(({subject})=>(subject.identity??subject).id));
 const conflicts=[];
 if(!legacyBudget){
   if(stateDirection?.primaryConditioningId&&!visibleIds.has(stateDirection.primaryConditioningId))conflicts.push({code:'invisible-primary',severity:'blocking',detail:'Primary conditioning identity is not visible in this state.'});
   for(const item of stateDirection?.subjectStates??[])if(!visibleIds.has(item.identityId))conflicts.push({code:'invisible-subject-state',severity:'blocking',detail:'A subject-state override targets an invisible identity.'});
   if(textConflict)conflicts.push({code:'visible-text-negative',severity:'warning',detail:'Authored negative guidance may conflict with required visible text.'});
   if(!text(state)&&animated)conflicts.push({code:'missing-state',severity:'blocking',detail:'Animated visual occurrence has no visible state description.'});
 }
 const reviewWarnings=!legacyBudget&&overrides.length?['Structured overrides have precedence. Review retained identity descriptions, style guidance and other free text for contradictory instructions; semantic compatibility is not automatically verified.']:[];
 return {fragments,overrides,negativeParts,visibleText,textConflict,technique,renderingStyle:visual.renderingStyle,framing,focus,primaryConditioningId:stateDirection?.primaryConditioningId??null,reviewWarnings,conflicts,visibleIdentities:subjects.map(({kind,subject})=>({id:(subject.identity??subject).id,name:subject.name,kind})),subjectStates:legacyBudget?[]:stateDirection?.subjectStates??[],
   mixedLegacyInstructionsOmitted:animated&&!!(sequence.action||sequence.positive||fields.Poses||fields.Expressions||fields['Image generation instructions'])};
}
/** Keep V4 fingerprints compatible: the resolver is inspectable independently,
 * and the existing budget produces the same conditioning for unchanged specs. */
export function compileFullFrameVisual(input){
 const {legacyBudget=false,previousBudget=false}=input;
 const compact=!legacyBudget&&!previousBudget;
 const specification=resolveFullFrameVisual(input);
 const {fragments:original,overrides,negativeParts,visibleText,textConflict,technique,renderingStyle,mixedLegacyInstructionsOmitted}=specification;
 let fragments=original;
 if(compact){
   const names=specification.visibleIdentities.filter(x=>x.kind!=='background').map(x=>x.name).join(', ')||specification.visibleIdentities.map(x=>x.name).join(', ');
   const state=text(input.state)||(input.sequence.method==='static'?text(input.stateDirection?.shotDescription??input.sequence.description):'');
   const head=[...(names?[{label:'Visible subjects',value:names,required:true}]:[]),...(state?[{label:'Current visual state',value:state,required:true}]:[])];
   const framingLabels=new Set(['Shot framing','Framing','Camera angle','Perspective','Visual focus','Shot composition','Subject placement']);
   const styleLabels=new Set(['Rendering style','Color palette','Lighting style','Shading technique','Texture preferences','Contrast','Composition preferences','Camera aesthetic','Character design rules','Environment design rules','Visual restrictions','Visual theme','Style guidance']);
   const rest=original.filter(f=>!(state&&['Current visual state','Complete artwork direction'].includes(f.label)&&f.value===state)&&!(names&&f.label==='Visible subjects'&&f.value===names));
   fragments=[...head,...rest.filter(f=>framingLabels.has(f.label)),...rest.filter(f=>!framingLabels.has(f.label)&&!styleLabels.has(f.label)),...rest.filter(f=>styleLabels.has(f.label))];
 }
 const cap=3800,wordCap=300,selected=[],omissions=[],seen=new Set();let n=0,w=0;
 const keyOf=f=>legacyBudget?f.value.toLowerCase():f.label+'\0'+f.value.toLowerCase();
 const unique=fragments.filter((f,i)=>fragments.findIndex(x=>keyOf(x)===keyOf(f))===i).map(f=>legacyBudget?f:{...f,required:fragments.some(x=>keyOf(x)===keyOf(f)&&x.required)});
 const format=f=>compact&&f.label==='Composition'?'Single finished full-frame cinematic shot, not a reference sheet':compact&&f.label==='Continuity'?(f.value.startsWith('Preserve unaffected')?'Preserve unaffected identity, camera perspective and location; honor authored appearance changes.':'Preserve identity, established clothing, camera perspective, location and unaffected details; current state only.'):f.label+': '+f.value;
 const estimated=unique.map(format).join(', ');
 // Preserve existing order when everything fits. Under pressure reserve room
 // for every essential category before optional prose; never cut fragments.
 const pressure=!legacyBudget&&(estimated.length>cap||words(estimated)>wordCap);
 const order=pressure?[...unique.filter(f=>f.required),...unique.filter(f=>!f.required)]:legacyBudget?fragments:unique;
 const kept=new Set();
 for(const f of order){
   const key=keyOf(f);
   if(seen.has(key))continue;seen.add(key);
   const value=format(f),chars=value.length+(selected.length?2:0),count=words(value);
   if(n+chars>cap||w+count>wordCap){omissions.push({field:f.label,required:f.required,reason:'Complete fragment exceeds remaining prompt budget'});continue;}
   selected.push(value);kept.add(keyOf(f));n+=chars;w+=count;
 }
 const negative=[];let size=0;
 for(const value of [...new Set(negativeParts)]){
   const cost=value.length+(negative.length?2:0);
   if(size+cost>cap){omissions.push({field:'Negative guidance',required:false,reason:'Complete negative fragment exceeds remaining prompt budget'});continue;}
   negative.push(value);size+=cost;
 }
 return {positive:(pressure?unique.filter(f=>kept.has(keyOf(f))).map(format):selected).join(', '),negative:negative.join(', '),compiler:{
   version:legacyBudget?6:previousBudget?9:10,overrides,styleRegistryVersion:renderingStyleRegistryVersion,styleGuidance:technique?.positive??renderingStyle,negativeStyleGuidance:technique?.negative??'',
   wordBudget:wordCap,conditioning:'Complete visual fragments; actual checkpoint tokenizer usage is unknown.',omissions,
   requiredOmissions:omissions.filter(o=>o.required).map(o=>o.field),
   visibleText:visibleText||null,textConflict,textLimitation:visibleText?'Exact text is requested but its legibility is not verified by the image model. Inspect the result; no perspective-tracked overlay is implemented.':null,
   mixedLegacyInstructionsOmitted,reviewWarnings:specification.reviewWarnings,conflicts:specification.conflicts,resolvedSpecification:{fragments,overrides,visibleText:visibleText||null,framing:specification.framing,focus:specification.focus,primaryConditioningId:specification.primaryConditioningId,visibleIdentities:specification.visibleIdentities,subjectStates:specification.subjectStates}
 }};
}

/** Format after routing the actual checkpoint. Do not guess tokenizer counts,
 * rewrite authored facts, or modify an explicit user correction. */
/** Counts are exact characters/whitespace-delimited words, not encoder tokens. */
export function promptBudgetEvidence(positive,negative,{checkpoint=null,explicit=false}={}){
 return {checkpoint,tokenizer:'unverified',positiveCharacters:positive.length,negativeCharacters:negative.length,positiveWords:words(positive),negativeWords:words(negative),automaticCharacterBudget:3800,automaticWordBudget:300,explicit,overConservativeBudget:positive.length>3800||words(positive)>300};
}
// What the picture shows, in reading order. Image models weigh the opening words most.
const leading=['Current visual state','Complete artwork direction','Shot description','Shot composition','State precedence','Visible subjects','Framing','Shot framing','Camera angle','Visual focus','Subject placement','Visible text','Current expression','Elements changing now','Character identity if visible','Object identity if visible','Location appearance'];
/** Reorders the dispatched prompt only; saved artwork is still matched on the compiled order.
 * Returns the prompt unchanged unless every part of it is accounted for. */
export function leadWithSubject(positive,fragments=[]){
 const parts=[...new Map(fragments.map(f=>[f.label+': '+f.value,f.label]))].filter(([part])=>positive.includes(part));
 let rest=positive;
 for(const [part] of [...parts].sort((a,b)=>b[0].length-a[0].length))rest=rest.replace(part,'');
 if(!parts.length||rest.replace(/(?:, )/g,''))return positive;
 const rank=label=>{const i=leading.indexOf(label);return i<0?leading.length:i;};
 return parts.map(([part,label])=>({part,at:positive.indexOf(part),rank:rank(label)})).sort((a,b)=>a.rank-b.rank||a.at-b.at).map(x=>x.part).join(', ');
}
export function formatCheckpointPrompt(positive,{model,renderingStyle,explicit=false,prioritizeSubject=false,fragments}={}){
 const tags='masterpiece, best quality';
 if(explicit)return {positive,strategy:'Explicit user prompt; no checkpoint formatting applied'};
 const led=leadWithSubject(positive,fragments),order=led!==positive?'subject first':'compiler order kept';
 positive=led;
 if(model==='animagine'&&renderingStyle==='Anime'){
   const tagged=positive.startsWith(tags)||positive.endsWith(tags)?positive:prioritizeSubject?positive+', '+tags:tags+', '+positive;
   return tagged.length<=3800&&words(tagged)<=300?{positive:tagged,strategy:`Animagine XL quality tags and complete visual fragments (${order})`}:{positive,strategy:`Animagine XL: optional tags omitted to preserve the prompt budget (${order})`};
 }
 return {positive,strategy:(model==='sdxl'?'SDXL descriptive visual fragments':'Descriptive fragments; custom checkpoint tokenizer and conventions are unverified')+` (${order})`};
}
