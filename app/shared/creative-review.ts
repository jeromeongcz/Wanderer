import {missingAppearance,invalidArtworkStates} from './artwork-planning.ts';
import {safeBackground} from './scene-plan-repair.ts';
import {poseRepairId} from './pose-timing-repair.ts';
import {proposeLocalRepairs} from './local-plan-repair.ts';
import {canProposeSequenceRepair,sequenceCameraCapability} from './production-capabilities.ts';
import {sequenceReadiness} from './sequence-readiness.ts';
import {evaluateMotionAtExportRates,missingMotionDirection,shotMotionSummary,safeMotionLink,motionLinkRepairId,missingMotionSequence,hasConfirmedStill} from './motion-coverage.ts';
import {wantsSequences} from './sequences.ts';
import {effectiveGenerationQuality} from './image-generation-v2.ts';
import type { CreativeConfig,Draft } from './creative.ts';
import { factualKinds } from './creative.ts';
import type { ImageGenRequirement,ImageGenResult,LibraryEntry } from './model.ts';
import { resolvedStyle,speakingSeconds } from './creative-v2.ts';
import { sceneTiming } from './speech-timing.ts';

export type Area='research'|'script'|'scenes'|'identity'|'review';
export type Repairability='local'|'review'|'creative'|'dependency';
export type Issue={id?:string;repairability?:Repairability;repairId?:string;severity:'Blocking'|'Warning'|'Info'|'Unsupported'|'Unverified';area:Area;text:string;sceneId?:string;shotId?:string;sequenceId?:string;repair?:'background'|'motion';poseTiming?:true};
export type RequirementStatus='Existing'|'Reusable'|'Required'|'Variation'|'Outdated'|'Unverified';
type Usage={sceneId:string;shotId:string};
export type Requirement={id:string;category:string;title:string;uses:Usage[];compatible:string[];status:RequirementStatus;fingerprint:string};
type Inputs={draft:Draft;previous?:Draft|null;config:CreativeConfig;kind:string;concept:string;library:LibraryEntry[];requirements?:ImageGenRequirement[];images?:ImageGenResult[];existingSceneAssets?:Record<string,boolean>};
const norm=(s:string)=>s.trim().toLowerCase();
const signature=(v:Record<string,string>)=>JSON.stringify(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)));
export const eligible=(l:LibraryEntry)=>l.approved!=null&&l.mime.startsWith('image/');
// A reuse link is a library entry's ID. Older AI plans sometimes wrote a shot or action name there ("shot_02a"):
// that never pointed at an image, so it is not a lost asset and blocks nothing.
const libraryId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const brokenLink=(id:string,library:LibraryEntry[])=>{
  const entry=library.find(l=>l.id===id);
  return entry?!eligible(entry):libraryId.test(id);
};
const supportedAssets=new Set(['foreground','background','other']);
const cut=(s:string)=>s.slice(0,125);
const speechText=(s:string)=>s.trim().replace(/\s+/g,' ');
function listRequirements({draft,config,library,requirements=[],existingSceneAssets={}}:Inputs){
  const available=new Map(library.filter(eligible).map(x=>[x.id,x]));
  const byName=new Map(requirements.filter(r=>r.library_id&&available.has(r.library_id)).map(r=>[r.key,r.library_id!]));
  const known=new Map<string,Requirement>();
  const add=(id:string,category:string,title:string,use:Usage,fingerprint:string,base:RequirementStatus,refs:string[]=[])=>{
    const key=JSON.stringify([id,fingerprint]);
    const prev=known.get(key);
    if(prev){if(!prev.uses.some(x=>x.shotId===use.shotId))prev.uses.push(use);return;}
    known.set(key,{id,category,title,uses:[use],fingerprint,status:base,compatible:[...new Set(refs.filter(x=>available.has(x)))]});
  };
  for(const scene of draft.scenes){
    const p=scene.production;if(!p)continue;
    for(const q of p.shots){
      const use={sceneId:p.id,shotId:q.id};
      const style=signature(resolvedStyle(draft.artDirection?.fields??{},p.style,q.style));
      const all=[
        ...draft.environments.filter(x=>x.name===scene.environment).map(x=>({kind:'background',name:x.name,description:x.description,meta:x.identity})),
        ...draft.characters.filter(x=>x.identity&&q.characterIds.includes(x.identity.id)).map(x=>({kind:'character',name:x.name,description:x.description,meta:x.identity})),
        ...(draft.props??[]).filter(x=>q.objectIds.includes(x.id)).map(x=>({kind:'object',name:x.name,description:x.description,meta:x})),
      ];
      for(const x of all){
        if(!x.meta)continue;
        const adopted=byName.get(x.kind+':'+norm(x.name));
        const compatible=x.meta.referenceIds.filter(id=>{
          const role=available.get(id)?.role;
          return x.kind==='character'?role==='Character':x.kind==='object'?role==='Object':role==='Background';
        });
        // Reference imagery is only potential reuse. An explicitly adopted asset is stronger evidence.
        add(x.meta.id,x.kind,x.name,use,JSON.stringify([x.name,x.description,signature(x.meta.fields),style]),
          adopted||compatible.length||(x.kind==='background'&&existingSceneAssets[p.id])?'Existing':'Required',adopted?[adopted,...compatible]:compatible);
        for(const [key,category] of [['Required poses','pose'],['Required expressions','expression'],['Clothing variations','clothing'],['Required variations','other'],['Time of day variations','background'],['Weather variations','background']] as const){
          for(const value of (x.meta.fields[key]??'').split(/[;,\n]/).map(v=>v.trim()).filter(Boolean).slice(0,12)){
            add(x.meta.id+':'+category+':'+norm(value),category,cut(x.name+' · '+value),use,JSON.stringify([x.description,signature(x.meta.fields),style]),'Variation');
          }
        }
      }
      for(const a of q.assets)add('shot:'+q.id+':'+a.kind+':'+norm(a.name),a.kind,a.name,use,style,supportedAssets.has(a.kind)?'Required':'Unverified');
      for(const id of q.reuseIds.filter(x=>available.has(x)||brokenLink(x,library))){
        const present=available.get(id);
        add('reuse:'+id,'library',present?.title??'Unavailable library asset',use,'',present?'Existing':'Outdated',[id]);
      }
    }
  }
  return [...known.values()];
}
export function inspectProduction(input:Inputs){
  const {draft,config,kind,concept,library,images=[]}=input;
  const issues:Issue[]=[];
  const add=(severity:Issue['severity'],area:Area,text:string,sceneId?:string,shotId?:string,repair?:Issue['repair'],sequenceId?:string)=>issues.push({severity,area,text,...(sceneId?{sceneId}:{}),...(shotId?{shotId}:{}),...(repair?{repair}:{}),...(sequenceId?{sequenceId}:{})});
  const block=(code:string,repairability:Repairability,area:Area,text:string,sceneId?:string,shotId?:string,subject?:string)=>{
    issues.push({id:JSON.stringify([code,area,sceneId,shotId,subject]),repairability,severity:'Blocking',area,text,sceneId,shotId});
  };
  const fact=factualKinds.has(kind);
  if(!concept.trim())add('Info','research','Add a concept in Research & Ideas so the next collaborator understands the brief.');
  if(!draft.logline.trim()||!draft.storyArc.trim())block('story-incomplete','creative','script','Write a hook and story arc.');
  const seconds=draft.scenes.reduce((n,s)=>n+s.seconds,0);
  if(seconds!==config.duration)block('scene-total','review','scenes','Scene timing totals '+seconds+'s; the brief targets '+config.duration+'s.');
  if(!Object.keys(draft.artDirection?.fields??{}).length)add('Warning','identity','Project art direction is empty. Set a baseline to make the shots visually consistent.');
  const faceless=draft.characters.filter(c=>!['Physical appearance','Hair','Clothing'].some(k=>c.identity?.fields?.[k]?.trim())).map(c=>c.name);
  if(faceless.length)add('Info','identity','No appearance details for '+faceless.join(', ')+'. Age, hair and clothing keep their pictures consistent.');
  if(!draft.continuity?.trim())add('Info','identity','No explicit continuity rules are saved. Add rules if identities or story details must carry across shots.');
  const available=new Set(library.filter(eligible).map(x=>x.id));
  const ids=new Set<string>();
  for(const item of [...draft.characters,...draft.environments,...(draft.props??[])]){
    const meta='id' in item?item:item.identity;
    if(!meta||ids.has(meta.id))block('identity-id','review','identity','Resolve missing or duplicate identity IDs.',undefined,undefined,JSON.stringify([meta?.id,item.name]));
    if(meta)ids.add(meta.id);
    if(!item.description.trim())block('identity-description','creative','identity','Describe '+item.name+' before approving.',undefined,undefined,JSON.stringify([meta?.id,item.name]));
    if(meta?.referenceIds.some(x=>!available.has(x)))add('Unverified','identity','A selected reference for '+item.name+' is unavailable; resolve it before artwork generation.');
  }
  if(draft.stagedPlanning){
    for(const character of draft.characters){
      const missing=missingAppearance(character.identity?.fields);
      if(missing.length)block('character-appearance','creative','identity',character.name+': complete character appearance — '+missing.join(', ')+'.',undefined,undefined,character.identity?.id??character.name);
    }
    for(const issue of invalidArtworkStates(draft))block('visual-state-description','creative','scenes',issue.message,issue.sceneId,issue.shotId,issue.sequenceId+':'+issue.index);
  }
  if(draft.artDirection?.referenceIds.some(x=>!available.has(x)))add('Unverified','identity','A selected style reference is unavailable; resolve it before artwork generation.');
  const refSources=new Set(config.sources.filter(x=>x.verified).map(x=>x.id));
  let shots=0;
  for(const scene of draft.scenes){
    const id=scene.production?.id,tag=scene.title+': ';
    const picks=scene.production?.shots??[];
    shots+=picks.length;
    if(!scene.beat||!scene.shot||!scene.art||!scene.motion||!scene.transition||!scene.audio)block('directions-incomplete','creative','scenes',tag+'finish the production directions and story beat.',id);
    if(!scene.narration&&!scene.dialogue.length){if(fact)block('factual-script','creative','script',tag+'add factual narration or dialogue.',id);else add('Info','script',tag+'no spoken script; leave blank if the shot is intentionally silent.',id);}
    const speech=sceneTiming(scene).speech;
    if(speech>scene.seconds)add('Warning','script',tag+'estimated speech lasts '+speech+'s for '+scene.seconds+'s of picture.',id);
    if(fact&&(!scene.sourceIds.length||scene.sourceIds.some(x=>!refSources.has(x))))block('reviewed-source','dependency','scenes',tag+'cite a reviewed source.',id);
    if(!picks.length||picks.reduce((n,q)=>n+q.seconds,0)!==scene.seconds)block('shot-total','review','scenes',tag+'shot lengths must equal scene duration.',id);
    const spoken=picks.flatMap(q=>[...(q.sequences??[])].sort((a,b)=>a.start-b.start))
      .filter(s=>s.method==='audio'&&(s.kind==='narration'||s.kind==='dialogue'));
    const timedNarration=spoken.filter(s=>s.kind==='narration').map(s=>speechText(s.description)).join(' ');
    if(timedNarration&&scene.narration.trim()&&timedNarration!==speechText(scene.narration))
      add('Warning','scenes',tag+'the timed narration differs from the scene script. Sequence audio and captions use the timed narration. Review the cues before production.',id);
    for(const q of picks){
      const cues=[...(q.sequences??[])].filter(s=>s.method==='audio').sort((a,b)=>a.start-b.start);
      const narration=cues.filter(s=>s.kind==='narration').map(s=>speechText(s.description)).join(' ');
      const dialogue=cues.filter(s=>s.kind==='dialogue').map(s=>[s.subjectId,speechText(s.description)]);
      if(narration&&q.fields.Narration?.trim()&&narration!==speechText(q.fields.Narration))
        add('Warning','scenes',tag+q.title+' · timed narration differs from the shot script.',id,q.id);
      if(dialogue.length&&q.dialogue.length&&JSON.stringify(dialogue)!==JSON.stringify(q.dialogue.map(d=>[d.speakerId,speechText(d.line)])))
        add('Warning','scenes',tag+q.title+' · timed dialogue text or speakers differ from the shot script.',id,q.id);
      if(wantsSequences(config.details?.fields))for(const issue of sequenceReadiness(q,effectiveGenerationQuality(config.quality,{quality:config.generation?.quality??'project'}))){
        const sequence=q.sequences?.find(s=>s.id===issue.sequenceId);
        const environments=issue.missingBackground?draft.environments.filter(e=>e.name===scene.environment&&e.identity?.id):[];
        const environmentId=(environments.length===1?environments[0]?.identity?.id:undefined)??'';
        const background=issue.missingBackground&&wantsSequences(config.details?.fields)?
          safeBackground(q,environmentId,new Set(),{fullFrame:true}):environmentId?safeBackground(q,environmentId):null;
        const repair=background?'background':sequence&&canProposeSequenceRepair(sequence)?'motion':undefined;
        if(issue.poseTiming)issues.push({id:poseRepairId(id!,q.id,issue.sequenceId!),repairability:'review',severity:'Blocking',area:'scenes',text:tag+q.title+' · '+issue.text,sceneId:id,shotId:q.id,sequenceId:issue.sequenceId,poseTiming:true});
        else add(issue.blocking?'Blocking':'Unverified','scenes','Production readiness: '+tag+q.title+' · '+issue.text,id,q.id,repair,issue.sequenceId);
      }
      if(wantsSequences(config.details?.fields)){
        for(const required of q.motionIntents??[]){
          const unresolved=evaluateMotionAtExportRates(required,q.sequences??[]);
          if(unresolved.coverage==='unresolved'){
            const safe=safeMotionLink(required,q.sequences??[]);
            const finding=motionLinkRepairId(id??'',q.id,required.id);
            issues.push({id:finding,repairability:safe?'local':'creative',...(safe?{repairId:finding}:{}),severity:required.importance==='required'?'Warning':'Unverified',area:'scenes',text:'Animation readiness: '+tag+q.title+' · '+required.visible+' — '+unresolved.reason,sceneId:id,shotId:q.id,...(safe?{sequenceId:safe}:required.sequenceIds?.length===1?{sequenceId:required.sequenceIds[0],repair:'motion' as const}:{})});
          }
        }
        if(hasConfirmedStill(q))add('Info','scenes','Intentional still: '+tag+q.title+' — '+q.intentionalStill!.reason,id,q.id);
        if(missingMotionDirection([q])){
          const summary=shotMotionSummary([q]);
          const target=missingMotionSequence(q);
          issues.push({...(target?{repair:'motion' as const,sequenceId:target.id}:{}),id:JSON.stringify(['missing-motion-intention',id,q.id]),repairability:'creative',severity:'Warning',area:'scenes',text:'Animation readiness: '+tag+q.title+' describes physical movement without a linked motion intention.'+(summary.animated?' Review whether the authored visual changes depict the intended movement.':' No distinct full-frame progression is planned; verify that a still shot is intentional.'),sceneId:id,shotId:q.id});
        }
      }
      if(q.reuseIds.some(x=>brokenLink(x,library)))add('Unverified','scenes','Artwork readiness: '+tag+q.title+' links to an unavailable or unapproved library image.',id,q.id);
      if(!config.dialogue&&q.dialogue.length)block('dialogue-disabled','review','script',tag+'remove shot dialogue or enable dialogue in the brief.',id,q.id);
      if(speakingSeconds([q.fields.Narration??'',...q.dialogue.map(x=>x.line)].join(' '))>q.seconds)add('Warning','scenes',tag+q.title+' has more estimated speech than screen time.',id);
      if(wantsSequences(config.details?.fields)){
        const camera=sequenceCameraCapability(q.camera);
        if(camera.state==='unsupported')add('Unverified','scenes','Animation readiness: '+tag+q.title+' requests '+q.camera+'; renderer support must be resolved before production.',id,q.id);
        if(camera.approximation)add('Info','scenes',tag+q.title+' · '+q.camera+' is '+camera.approximation+'.',id,q.id);
      }else if(q.camera!=='Static')add('Unverified','scenes','Animation readiness: '+tag+q.title+' requests '+q.camera+'; execution must be checked before production.',id,q.id);
      for(const [index,m] of q.motions.entries()){
        if(m.entranceSeconds>m.start||m.end<m.start||m.exitSeconds+m.end>q.seconds)block('motion-interval','review','scenes',tag+q.title+' has motion outside its time range.',id,q.id,JSON.stringify([m.subjectId,index]));
      }
      if(q.fields['Environmental motion'])add('Info','scenes',tag+q.title+' environmental direction will be resolved during artwork and animation production.',id);
    }
  }
  const assets=listRequirements(input);
  const previous=input.previous?listRequirements({...input,draft:input.previous}):[];
  const old=new Map<string,Requirement[]>();
  for(const a of previous)old.set(a.id,[...(old.get(a.id)??[]),a]);
  for(const a of assets){
    const earlier=old.get(a.id);
    const changed=earlier?.some(x=>x.uses.some(u=>a.uses.some(v=>v.shotId===u.shotId)))&&!earlier?.some(x=>x.fingerprint===a.fingerprint);
    if(changed&&(a.status==='Existing'||a.status==='Reusable'||earlier?.some(x=>x.compatible.length)))a.status='Outdated';
    else if(a.status==='Existing'&&a.uses.length>1)a.status='Reusable';
    if(a.status==='Unverified')add('Unverified','scenes',a.title+' needs a compatible prepared asset or a verified image workflow. Check generation readiness in Visuals & Animation.',a.uses[0]?.sceneId,a.uses[0]?.shotId);
  }
  const newImages=assets.filter(x=>['Required','Variation','Outdated'].includes(x.status)).length;
  const reusable=assets.filter(x=>x.status==='Reusable').length;
  const existing=assets.filter(x=>x.status==='Existing').length;
  const countSaved=assets.reduce((n,x)=>n+(x.status==='Existing'||x.status==='Reusable'?x.uses.length:Math.max(0,x.uses.length-1)),0);
  const observations=images.filter(i=>i.meta.quality==='draft'&&i.meta.seconds>0&&Number.isFinite(i.meta.seconds)).slice(0,12);
  const typical=observations.length?Math.round(observations.reduce((n,i)=>n+i.meta.seconds,0)/observations.length):180;
  const time=newImages*typical,settings=config.details?.fields??{};
  for(const [key,value,unit] of [
    ['Asset generation budget',newImages,'new images'],['Maximum unique assets',assets.length,'unique assets'],
    ['Local generation time preference',Math.ceil(time/60),'estimated minutes'],['Character count preference',draft.characters.length,'characters'],
  ] as const){
    if(settings[key]&&Number(settings[key])<value)add('Warning','research',key+' exceeded: '+value+' '+unit+' planned.');
  }
  // One candidate per root cause; ordinary review never changes the draft.
  const local=wantsSequences(config.details?.fields)?proposeLocalRepairs(draft):null;
  const candidates=local?.changes??[];
  for(const finding of local?.manual??[])issues.push({...finding,repairability:'review',severity:'Blocking',area:'scenes'});
  const fixes=new Set(candidates.map(c=>c.id));
  for(const issue of issues)if(issue.poseTiming&&issue.id&&fixes.has(issue.id)){issue.repairability='local';issue.repairId=issue.id;}
  for(const change of candidates)if(change.edits.some(edit=>'field' in edit))issues.push({id:change.id,repairId:change.id,repairability:'local',severity:'Blocking',area:'scenes',sceneId:change.sceneId,shotId:change.shotId,sequenceId:change.sequenceId,text:change.scene+': '+change.shot+' · '+change.sequence+' · '+change.edits.map(edit=>('field' in edit?edit.field:'Pose')+' is invalid').join('; ')+'. '+change.reason});
  const blockerCounts={local:0,review:0,creative:0,dependency:0};
  for(const issue of issues)if(issue.severity==='Blocking')blockerCounts[issue.repairability??'review']++;
  return {issues,blockerCounts,assets,seconds,shots,newImages,existing,reusable,time,timeSaved:countSaved*typical,measured:observations.length,
    storageBytes:assets.flatMap(a=>a.compatible).filter((v,i,a)=>a.indexOf(v)===i).reduce((n,id)=>n+(library.find(x=>x.id===id)?.bytes??0),0),
    complexity:settings['Production complexity']||(assets.length>15||shots>14?'High':assets.length>6||shots>6?'Moderate':'Low'),
    poses:assets.filter(a=>a.category==='pose').length,expressions:assets.filter(a=>a.category==='expression').length};
}
