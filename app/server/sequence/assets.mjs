import {compileImagePrompt,migrateVisualConfig,timedPose,poseDurations} from '../../shared/image-generation-v2.ts';
import { plannedFrames } from '../../shared/sequences.ts';
import {CreativeError} from '../creative/providers.mjs';
import {createHash} from 'node:crypto';
import {resolvedStyle} from '../../shared/creative-v2.ts';

const id=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const compact=(...parts)=>parts.filter(Boolean).join('. ');

export function planAssets(draft,{quality='Cinematic',budget=Infinity,measuredSeconds,format='16:9',approvedAssets=[],layered=false,rig=false,config=null,preservedFingerprints=new Set(),identityDependencies=new Map()}={}){
  const identities=new Map([...draft.characters,...draft.environments,...(draft.props??[])].map(x=>[(x.identity??x).id,x]));
  const assets=new Map(), sequences=[];
  const approved=new Map(approvedAssets.filter(x=>x.approved&&x.assetId&&x.fingerprint).map(x=>[x.fingerprint,x.assetId]));
  for(const scene of draft.scenes){
    const sceneId=scene.production?.id;
    for(const shot of scene.production?.shots??[]){
      const style=resolvedStyle(draft.artDirection?.fields??{},scene.production.style,shot.style);
      const visualStyle=Object.entries(style).filter(([k])=>k!=='Negative prompt').sort().map(([k,v])=>k+': '+v).join('; ');
      for(const s of shot.sequences??[]){
        const subject=identities.get(s.subjectId), spec=subject?.identity??subject;
        const use={sceneId,shotId:shot.id,sequenceId:s.id};
        const row={...use,method:s.method,assets:[],actionRequirements:[],reason:''};
        row.capabilityStatus=s.method==='unsupported'||s.method==='rig'?'unsupported':'available-but-unverified';
        sequences.push(row);
        if(s.method==='unsupported'||(s.method==='rig'&&!rig)||(s.method==='layered'&&!layered)){
          row.method='unsupported';row.reason='Requires an unavailable '+s.method+' capability';continue;
        }
        if(!['frames','static'].includes(s.method))continue;
        const states=[...new Set(s.poses)];
        const count=plannedFrames(s,quality).count;
        let durations;try{durations=poseDurations(states,count,s.start,s.end);}catch(e){throw new CreativeError(409,s.name+': '+e.message);}
        for(let i=0;i<count;i++){
          const pose=s.method==='frames'?states[Math.floor(i*states.length/count)]??'':'';
          const legacyPrompt=compact(subject?.name,subject?.description,Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; '),visualStyle,s.perspective,s.description,s.action,s.positive,pose,s.alpha?'Isolated complete subject with clean silhouette, for a transparent layer':'',s.continuity?'Continuity: '+s.continuity:'');
          const legacyNegative=compact(style['Negative prompt'],s.negative,'illegible text, inconsistent costume, distorted anatomy');
          const identityRefs=[...new Set(spec?.referenceIds??[])],styleRefs=[...new Set(draft.artDirection?.referenceIds??[])].filter(x=>!identityRefs.includes(x));
          const refs=[...identityRefs,...styleRefs];
          // Never let an arbitrary reuse label override changed content, framing/perspective or identity.
          const legacyFingerprint=id([s.reuseKey||s.id,s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,legacyPrompt,legacyNegative,refs,i,count]);
          const visual=migrateVisualConfig(config??{style:'Illustrated'},draft.artDirection?.fields), kind=['character','expression','face','mouth'].includes(s.kind)?'character':s.kind==='object'?'object':'background';
          const compiled=compileImagePrompt({subject:subject?.description||subject?.name||s.name,fields:{...spec?.fields,...style},environment:subject?.description||s.description,
            pose:timedPose(pose,i,count,s.start,s.end).pose,perspective:s.perspective,positive:compact(s.description,s.positive,spec?.fields?.['Positive prompt'],style['Positive prompt'],s.alpha?'isolated complete subject on plain background':''),
            negative:compact(spec?.fields?.['Negative prompt'],style['Negative prompt'],s.negative),theme:visual.visualTheme,style:visual.renderingStyle,kind,role:s.kind,tags:visual.renderingStyle==='Anime'});
          const prompt=config?compiled.positive:legacyPrompt,negative=config?compiled.negative:legacyNegative;
          // Preserve stored artwork fingerprints across compiler migration. Changed creative specifications still invalidate them.
          const currentFingerprint=id([s.reuseKey||s.id,s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,prompt,negative,refs,i,count]);
          const earlierKeys=[compiled.negative,compiled.previousNegative].map(n=>id([s.reuseKey||s.id,s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,compiled.previousPositive,n,refs,i,count]));
          const baseFingerprint=preservedFingerprints.has(currentFingerprint)?currentFingerprint:
            (earlierKeys.find(key=>preservedFingerprints.has(key))??(preservedFingerprints.has(legacyFingerprint)?legacyFingerprint:config?currentFingerprint:legacyFingerprint));
          const consistency=kind==='character'?visual.generation.characterConsistency:kind==='background'?visual.generation.environmentConsistency:true;
          const referenceRevision=consistency&&subject?.name?identityDependencies.get(kind+':'+subject.name.trim().toLowerCase()):null;
          const revised=referenceRevision?[baseFingerprint,...earlierKeys,legacyFingerprint].map(key=>({base:key,version:id([key,referenceRevision])})):null;
          const adopted=revised?.find(x=>preservedFingerprints.has(x.version))??revised?.[0];
          const fingerprint=adopted?.version??baseFingerprint;
          const existing=assets.get(fingerprint);
          if(existing)existing.uses.push({...use,frame:i});
          else assets.set(fingerprint,{fingerprint,baseFingerprint:adopted?.base??baseFingerprint,referenceOutdated:referenceRevision?.startsWith('stale:')??false,role:s.kind,alpha:s.alpha,prompt,negative,refs,identityRefs,styleRefs,subjectId:s.subjectId,subjectName:subject?.name??'',frame:i,change:compact(s.action,pose),sequenceId:s.id,duration:durations?.[i]??null,compiler:config?compiled.compiler:null,assetId:approved.get(fingerprint)??null,uses:[{...use,frame:i}]});
          row.assets.push(fingerprint);
        }
        for(const action of s.actions??[]){
          const method=action.productionMethod??s.method;
          const transparency=action.guidance?.transparency||(['character','object'].includes(action.category)&&method==='frames'?'transparent':'opaque');
          const capabilityStatus=method==='unsupported'||method==='rig'?'unsupported':'available-but-unverified';
          if(['procedural','audio','static'].includes(method)||method==='unsupported'){
            row.actionRequirements.push({actionId:action.id,method,artworks:0,transparency,capabilityStatus});
            continue;
          }
          const states=[...new Set([...(action.keyStates??[]),...(action.progression??[]).map(x=>x.state)].filter(Boolean))];
          const requiredStates=states.length?states:[action.initialState,action.finalState].filter(Boolean);
          const fingerprints=[],requirementIds=[];
          for(let stateIndex=0;stateIndex<requiredStates.length;stateIndex++){
            const state=requiredStates[stateIndex],isolated=Boolean(action.guidance?.generationBackground||transparency==='transparent');
            const identityGuidance=Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; ');
            const prompt=compact(subject?.name,subject?.description,identityGuidance,visualStyle,action.guidance?.framing,s.perspective,action.guidance?.perspective,action.guidance?.lighting,action.description,state,action.guidance?.positive,isolated?'isolated complete required subject on a solid '+(action.guidance?.generationBackground||'white')+' background':'');
            const negative=compact(style['Negative prompt'],s.negative,action.guidance?.negative,isolated?'scenery, gradients, unwanted objects, background shadows':'');
            const requirementId=id(['action-requirement-v1',action.id,stateIndex,state]);
            requirementIds.push(requirementId);
            const fingerprint=id(['action-v1',action.id,action.category,action.subjectId,action.channel,action.productionMethod,s.perspective,state,prompt,negative,transparency,action.guidance?.alignment,format]);
            const shared=assets.get(fingerprint);
            if(shared)shared.uses.push({...use,actionId:action.id,frame:stateIndex});
            else assets.set(fingerprint,{requirementId,fingerprint,baseFingerprint:fingerprint,role:action.category,alpha:isolated||['partial','native-alpha'].includes(transparency),prompt,negative,refs:[],identityRefs:[],styleRefs:[],subjectId:action.subjectId||s.subjectId,subjectName:subject?.name??'',frame:stateIndex,change:state,sequenceId:s.id,actionId:action.id,duration:null,transparency,generationBackground:action.guidance?.generationBackground||(transparency==='transparent'?'white':''),preparation:{backgroundRemoval:isolated&&transparency==='transparent',alphaRefinement:isolated||['partial','native-alpha'].includes(transparency),edgeCleanup:isolated&&transparency==='transparent',alignment:action.guidance?.alignment??''},assetId:approved.get(fingerprint)??null,uses:[{...use,actionId:action.id,frame:stateIndex}]});
            fingerprints.push(fingerprint);
          }
          row.actionRequirements.push({actionId:action.id,method,artworks:fingerprints.length,transparency,fingerprints,requirementIds,capabilityStatus});
        }
      }
    }
  }
  const unique=[...assets.values()];
  const missing=unique.filter(x=>!x.assetId).length;
  const secondsPerImage=Number.isFinite(measuredSeconds)&&measuredSeconds>0?measuredSeconds:180;
  return {sequences,assets:unique,summary:{missing,reusable:unique.length-missing,unsupported:sequences.filter(x=>x.method==='unsupported').length,
    estimatedSeconds:missing*secondsPerImage,estimatedBytes:missing*2*1024*1024,estimate:secondsPerImage===measuredSeconds?'measured generation average':'planning fallback',
    exceedsBudget:missing>budget}};
}

export function generationScope(plan,{sceneId,shotId,sequenceId,frame,missingOnly=true,failedFingerprints}={}){
  if(frame!==undefined&&(!sequenceId||!Number.isSafeInteger(frame)||frame<0))throw new Error('Select one sequence and a valid frame index.');
  return plan.assets.filter(x=>(!missingOnly||!x.assetId)&&(!failedFingerprints||failedFingerprints.has(x.fingerprint))&&x.uses.some(u=>
    (!sceneId||u.sceneId===sceneId)&&(!shotId||u.shotId===shotId)&&(!sequenceId||u.sequenceId===sequenceId)&&(frame===undefined||u.frame===frame)));
}
