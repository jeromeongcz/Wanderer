import {compileImagePrompt,migrateVisualConfig,timedPose,poseDurations,preferredShotIdentity} from '../../shared/image-generation-v2.ts';
import {compileFullFrameVisual} from './visual-spec.mjs';
import { plannedFrames,visualStateDescription,stateProgression,stateDirectionAt,visualStateId,ambiguousStateDirections } from '../../shared/sequences.ts';
import {CreativeError} from '../creative/providers.mjs';
import {createHash} from 'node:crypto';
import {resolvedStyle} from '../../shared/creative-v2.ts';
import {actionOccurrences} from '../creative/actions.mjs';
import {scheduleActionOccurrence,actionStateAtFrame} from '../../shared/action-playback.ts';

const id=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const compact=(...parts)=>parts.filter(Boolean).join('. ');
const poseScope=(sceneId,shotId,sequenceId)=>JSON.stringify([sceneId,shotId,sequenceId]);
const explicitPose=/^\s*\d+(?:\.\d+)?\s*s?\s*[-:—]\s*.+$/;
const eligiblePoses=sequence=>sequence?.fullFrame===true&&sequence.method==='frames'&&Array.isArray(sequence.poses)&&sequence.poses.length>=2&&sequence.poses.length<=24&&sequence.poses.every(p=>typeof p==='string'&&explicitPose.test(p))&&new Set(sequence.poses.map(p=>visualStateDescription(p).toLowerCase())).size===sequence.poses.length;

/** Historical timestamp variants are evidence only: never import an old recipe or
 * alter a stored binding. The caller supplies retained approved project snapshots. */
export function historicalPoseVariants(snapshots){
  const variants=new Map();
  for(const draft of snapshots.slice(0,30)){
    const seen=new Map();
    for(const scene of draft?.scenes??[])for(const shot of scene.production?.shots??[])for(const sequence of shot.sequences??[]){
      if(!scene.production.id||!shot.id||!sequence.id)continue;
      const scope=poseScope(scene.production.id,shot.id,sequence.id);
      seen.set(scope,seen.has(scope)?null:eligiblePoses(sequence)?sequence.poses:null);
    }
    for(const [scope,poses] of seen){
      if(!poses)continue;
      const prior=variants.get(scope)??[];
      if(!prior.some(p=>JSON.stringify(p)===JSON.stringify(poses)))prior.push(poses.slice());
      variants.set(scope,prior);
    }
  }
  return variants;
}

/** Retained snapshots can prove an unchanged occurrence's old position/count.
 * Never infer an identity from a rewritten description or another sequence. */
export function historicalStatePositions(snapshots){
  const positions=new Map();
  for(const draft of snapshots.slice(0,30))for(const scene of draft?.scenes??[])for(const shot of scene.production?.shots??[])for(const sequence of shot.sequences??[]){
    if(!sequence.fullFrame||!['static','frames'].includes(sequence.method)||!scene.production.id||!shot.id||!sequence.id)continue;
    const states=sequence.method==='static'?['']:sequence.poses??[];
    if(states.length>24)continue;
    const ids=states.map((_,i)=>visualStateId(sequence,i));
    if(new Set(ids).size!==ids.length)continue;
    for(let i=0;i<states.length;i++){
      const state=visualStateDescription(states[i]),key=JSON.stringify([scene.production.id,shot.id,sequence.id,ids[i],sequence.method,state]);
      const values=positions.get(key)??[];
      if(!values.some(p=>p.index===i&&p.count===states.length))values.push({index:i,count:states.length});
      positions.set(key,values);
    }
  }
  return positions;
}

export function planAssets(draft,{quality='Cinematic',budget=Infinity,measuredSeconds,format='16:9',fps=30,approvedAssets=[],layered=false,rig=false,config=null,preservedFingerprints=new Set(),identityDependencies=new Map(),libraryRevisions=null,attachments=new Map(),historicalPoses=new Map(),historicalPositions=new Map(),resolveReference=null,savedReferenceEvidence=[]}={}){
  const identities=new Map([...draft.characters,...draft.environments,...(draft.props??[])].map(x=>[(x.identity??x).id,x]));
  const assets=new Map(), sequences=[],combinedRequirements=[];
  const approved=new Map(approvedAssets.filter(x=>x.approved&&x.assetId&&x.fingerprint).map(x=>[x.fingerprint,x.assetId]));
  for(const scene of draft.scenes){
    const sceneId=scene.production?.id;
    for(const shot of scene.production?.shots??[]){
      const style=resolvedStyle(draft.artDirection?.fields??{},scene.production.style,shot.style);
      const visualStyle=Object.entries(style).filter(([k])=>k!=='Negative prompt').sort().map(([k,v])=>k+': '+v).join('; ');
      for(const s of shot.sequences??[]){
        const subject=identities.get(s.subjectId), spec=subject?.identity??subject;
        const fullFrameSubjects=s.fullFrame?[
          ...(shot.characterIds??[]).map(id=>identities.get(id)),
          ...(shot.objectIds??[]).map(id=>identities.get(id)),
          draft.environments?.find(x=>x.name===scene.environment),
        ].filter(Boolean):[];
        const characterIdentityCues=s.fullFrame?(shot.characterIds??[]).flatMap(id=>{
          const character=identities.get(id),fields=(character?.identity??character)?.fields??{},ethnicity=fields['Ethnicity and race']?.trim();
          return ethnicity?[`Character ${character.name}: ethnicity/race ${ethnicity}; preserve throughout.`]:[];
        }):[];
        const fullFrameContext=s.fullFrame?compact(
          'Complete full-frame composition for shot '+shot.title,
          shot.description,shot.shot,shot.composition,shot.camera?'Camera direction: '+shot.camera:'',
          Object.entries(shot.fields??{}).sort().map(([k,v])=>k+': '+v).join('; '),
          s.description,s.action,s.positive,
          characterIdentityCues.join('. '),
          fullFrameSubjects.map(x=>[x.name,x.description,Object.entries((x.identity??x).fields??{}).sort().map(([k,v])=>k+': '+v).join('; ')].filter(Boolean).join(': ')).join('. '),
          s.continuity?'Shot continuity: '+s.continuity:'',
          draft.continuity?'Project continuity: '+draft.continuity:'',
          scene.title,scene.objective,scene.emotion,scene.description,
          'Include all specified characters, environment and important objects in one complete image. Preserve identity, composition, camera, perspective, lighting, atmosphere and unaffected story details across states. Change only the visual state described for this frame.'
        ):'';
        const use={sceneId,shotId:shot.id,sequenceId:s.id};
        const row={...use,method:s.method,fullFrame:s.fullFrame===true,assets:[],actionRequirements:[],reason:''};
        row.capabilityStatus=s.method==='unsupported'||s.method==='rig'?'unsupported':'available-but-unverified';
        sequences.push(row);
        if(s.method==='unsupported'||(s.method==='rig'&&!rig)||(s.method==='layered'&&!layered)){
          row.method='unsupported';row.reason='Requires an unavailable '+s.method+' capability';
        }
        if(s.fullFrame||(['frames','static'].includes(s.method)&&!(s.method==='frames'&&s.actions?.some(action=>action.productionMethod==='frames'&&action.visualStates?.length)))){
        const states=s.fullFrame?s.poses:[...new Set(s.poses)];
        if(s.fullFrame&&s.method==='frames')row.progression=stateProgression(s);
        const count=plannedFrames(s,quality).count;
        if(s.fullFrame&&s.method==='frames'&&new Set(states.map(p=>visualStateDescription(p).toLowerCase())).size<2)throw new CreativeError(409,s.name+': add at least two distinct complete visual states.');
        if(s.fullFrame&&ambiguousStateDirections(s))throw new CreativeError(409,s.name+': repeated visual-state directions require explicit occurrence IDs.');
        let durations;try{durations=poseDurations(states,count,s.start,s.end);}catch(e){throw new CreativeError(409,s.name+': '+e.message);}
        for(let i=0;i<count;i++){
          const pose=s.method==='frames'?states[Math.floor(i*states.length/count)]??'':'';
          const legacyPromptFor=state=>compact(fullFrameContext,subject?.name,subject?.description,Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; '),visualStyle,s.perspective,s.description,s.action,s.positive,state,s.alpha?'Isolated complete subject with clean silhouette, for a transparent layer':'',s.continuity?'Continuity: '+s.continuity:'');
          const legacyPrompt=legacyPromptFor(pose);
          const legacyNegative=compact(style['Negative prompt'],s.negative,'illegible text, inconsistent costume, distorted anatomy');
          const stateDirection=s.fullFrame?stateDirectionAt(s,i):null;
          const explicitVisibility=Array.isArray(stateDirection?.visibleSubjectIds);
          const visibleSubjects=explicitVisibility?fullFrameSubjects.filter(x=>stateDirection.visibleSubjectIds.includes((x.identity??x).id)):fullFrameSubjects;
          const identityRefs=[...new Set(s.fullFrame?
            [...visibleSubjects.flatMap(x=>(x.identity??x).referenceIds??[]),...(!explicitVisibility?spec?.referenceIds??[]:[])]:
            [...(spec?.referenceIds??[])])],styleRefs=[...new Set(draft.artDirection?.referenceIds??[])].filter(x=>!identityRefs.includes(x));
          const refs=[...identityRefs,...styleRefs];
          const visualContext=s.fullFrame?{explicitVisibility,stateChange:i===0?'new-composition':stateDirection?.change??'unknown',preserve:stateDirection?.preserve??'',framing:stateDirection?.framing||compact(shot.shot,shot.composition,shot.fields?.Framing,s.perspective),focus:stateDirection?.focus||shot.fields?.['Visual focus']||'',
            state:timedPose(pose,i,count,s.start,s.end).pose,previousState:i>0?timedPose(states[Math.floor((i-1)*states.length/count)]??'',i-1,count,s.start,s.end).pose:null,stateIndex:i,stateCount:count,
            identities:visibleSubjects.map(x=>({id:(x.identity??x).id,name:x.name,kind:shot.characterIds?.includes((x.identity??x).id)?'character':shot.objectIds?.includes((x.identity??x).id)?'object':'background',referenceIds:(x.identity??x).referenceIds??[]}))}:null;

          // Never let an arbitrary reuse label override changed content, framing/perspective or identity.
          const legacyKey=state=>id([s.reuseKey||s.id,s.kind,...(s.fullFrame?['full-frame']:[]),s.subjectId,s.perspective,s.alpha,s.method,format,legacyPromptFor(state),legacyNegative,refs,i,count]);
          const legacyFingerprint=legacyKey(pose);
          // Only timestamp spelling may differ. Recompute the complete old key
          // using today's other visual inputs and exact ordered descriptions.
          const historicalKeys=config&&eligiblePoses(s)&&states.length===count?(historicalPoses.get(poseScope(sceneId,shot.id,s.id))??[])
            .filter(old=>old.length===states.length&&old.every((value,index)=>visualStateDescription(value)===visualStateDescription(states[index])))
            .map(old=>legacyKey(old[i])):[];
          const visual=migrateVisualConfig(config??{style:'Illustrated'},draft.artDirection?.fields), kind=['character','expression','face','mouth'].includes(s.kind)?'character':s.kind==='object'?'object':'background';
          const compiled=compileImagePrompt({subject:fullFrameContext||subject?.description||subject?.name||s.name,fields:{...spec?.fields,...style},identityCues:characterIdentityCues,environment:subject?.description||s.description,fullFrame:s.fullFrame===true,
            pose:timedPose(pose,i,count,s.start,s.end).pose,perspective:s.perspective,positive:compact(fullFrameContext,s.description,s.positive,spec?.fields?.['Positive prompt'],style['Positive prompt'],s.alpha?'isolated complete subject on plain background':''),
            negative:compact(spec?.fields?.['Negative prompt'],style['Negative prompt'],s.negative),theme:visual.visualTheme,style:visual.renderingStyle,kind,role:s.kind,tags:visual.renderingStyle==='Anime'});
          const fullCompiled=config&&s.fullFrame?compileFullFrameVisual({shot,sequence:s,scene,style,visual,state:visualContext.state,stateDirection,draft,subjects:visibleSubjects.map((subject,index)=>({subject,kind:visualContext.identities[index].kind}))}):null;
          if(fullCompiled){const effective=fullCompiled.compiler.resolvedSpecification;visualContext.framing=effective.framing;visualContext.focus=effective.focus;visualContext.primaryConditioningId=effective.primaryConditioningId;if(effective.subjectStates?.length)visualContext.subjectStates=effective.subjectStates;}
          const prompt=config?(fullCompiled??compiled).positive:legacyPrompt,negative=config?(fullCompiled??compiled).negative:legacyNegative;
          // Preserve stored artwork fingerprints across compiler migration. Changed creative specifications still invalidate them.
          const positionalKey=(index,total)=>id([s.reuseKey||s.id,s.kind,...(s.fullFrame?['full-frame']:[]),s.subjectId,s.perspective,s.alpha,s.method,format,prompt,negative,refs,index,total]);
          const positionalFingerprint=positionalKey(i,count);
          const occurrenceKey=s.fullFrame&&s.visualStateIds?.length===count?id(['visual-occurrence-v1',s.id,visualStateId(s,i),s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,prompt,negative,refs]):null;
          const currentFingerprint=occurrenceKey??positionalFingerprint;
          const historicalOccurrenceKeys=occurrenceKey?(historicalPositions.get(JSON.stringify([sceneId,shot.id,s.id,visualStateId(s,i),s.method,visualStateDescription(pose)]))??[]).map(p=>positionalKey(p.index,p.count)):[];
          const earlierKeys=[...(fullCompiled?[id([s.reuseKey||s.id,s.kind,'full-frame',s.subjectId,s.perspective,s.alpha,s.method,format,compiled.positive,compiled.negative,refs,i,count])]:[]),...([compiled.negative,compiled.previousNegative].map(n=>id([s.reuseKey||s.id,s.kind,...(s.fullFrame?['full-frame']:[]),s.subjectId,s.perspective,s.alpha,s.method,format,compiled.previousPositive,n,refs,i,count])))];
          const newOverrides=!!(s.method==='static'&&stateDirection)||['subjectStates','primaryConditioningId','shotDescription','composition','foreground','midground','background','lighting','atmosphere','perspective','cameraDirection','continuity'].some(k=>stateDirection?.[k]!==undefined);
          const oldCompiler=fullCompiled&&!newOverrides?compileFullFrameVisual({shot,sequence:s,scene,style,visual,state:visualContext.state,stateDirection,draft,subjects:visibleSubjects.map((subject,index)=>({subject,kind:visualContext.identities[index].kind})),legacyBudget:true}):null;
          const oldCompilerKey=oldCompiler?id([s.reuseKey||s.id,s.kind,'full-frame',s.subjectId,s.perspective,s.alpha,s.method,format,oldCompiler.positive,oldCompiler.negative,refs,i,count]):null;
          // Preserve exact V9 artwork lineage across this prompt-only compiler update.
          const priorCompiler=fullCompiled?compileFullFrameVisual({shot,sequence:s,scene,style,visual,state:visualContext.state,stateDirection,draft,subjects:visibleSubjects.map((subject,index)=>({subject,kind:visualContext.identities[index].kind})),previousBudget:true}):null;
          const priorPositional=priorCompiler?id([s.reuseKey||s.id,s.kind,'full-frame',s.subjectId,s.perspective,s.alpha,s.method,format,priorCompiler.positive,priorCompiler.negative,refs,i,count]):null;
          const priorOccurrence=priorCompiler&&occurrenceKey?id(['visual-occurrence-v1',s.id,visualStateId(s,i),s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,priorCompiler.positive,priorCompiler.negative,refs]):null;
          const compatibleOccurrenceKeys=occurrenceKey?[positionalFingerprint,...historicalOccurrenceKeys]:[];
          const aliases=[...new Set([...compatibleOccurrenceKeys,...[priorOccurrence,priorPositional].filter(Boolean),...(newOverrides?[]:[...(oldCompilerKey?[oldCompilerKey]:[]),...(stateDirection&&(stateDirection.preserve||explicitVisibility||stateDirection.visibleText!==undefined||['focus','placement','framing','expression','changes'].some(k=>stateDirection[k]))?[]:[...earlierKeys,legacyFingerprint,...historicalKeys])])])];
          const baseFingerprint=preservedFingerprints.has(currentFingerprint)?currentFingerprint:
            (aliases.find(key=>preservedFingerprints.has(key))??(config?currentFingerprint:legacyFingerprint));
          const consistency=kind==='character'?visual.generation.characterConsistency:kind==='background'?visual.generation.environmentConsistency:true;
          const primaryKey=kind+':'+(subject?.name??'').trim().toLowerCase();
          const enabled=k=>k==='character'?visual.generation.characterConsistency:k==='background'?visual.generation.environmentConsistency:true;
          const guided=s.fullFrame&&visual.generation.productionMode==='guided';
          const explicitPrimary=s.fullFrame&&visualContext.primaryConditioningId?visualContext.identities.find(x=>x.id===visualContext.primaryConditioningId):null;
          const conditioningIdentity=s.fullFrame?(explicitPrimary??(guided?preferredShotIdentity(visualContext.identities,visual.generation,visualContext.framing,visualContext.focus):null)):null;
          const conditioningIdentities=s.fullFrame?((guided||explicitPrimary)?(conditioningIdentity?[conditioningIdentity]:[]):visualContext.identities.filter(x=>enabled(x.kind))):[];
          const identityKeys=s.fullFrame?[...new Set(conditioningIdentities.map(x=>x.kind+':'+x.name.trim().toLowerCase()))].sort():consistency&&subject?.name?[primaryKey]:[];
          const selectedReference=s.fullFrame&&(guided||explicitPrimary)&&resolveReference?resolveReference(visualContext,conditioningIdentity?.id,visual,guided):null;
          // When the shared resolver has a usable concrete image, unused alternatives
          // cannot make the selected recipe stale. Retain conservative legacy
          // dependency behavior when no compatible image can be resolved.
          const revisions=identityKeys.flatMap(key=>identityDependencies.has(key)&&(!selectedReference||identityDependencies.get(key)==='reference:'+selectedReference.id)?[[key,identityDependencies.get(key)]]:[]);
          const explicitIds=s.fullFrame?conditioningIdentities.flatMap(x=>x.referenceIds):consistency?identityRefs:[];
          const libraryKeys=[...new Set([...(selectedReference?[selectedReference.id]:explicitIds),...styleRefs])].sort();
          const libraries=libraryRevisions?libraryKeys.map(key=>[key,selectedReference?.id===key?'approved:'+selectedReference.asset:libraryRevisions.get(key)??'stale:missing']):[];
          const referenceDependencies={identities:revisions,libraries};
          // Preserve the historical single-primary-identity key exactly. A multi-identity
          // recipe without recorded complete dependency evidence cannot be assumed current.
          const referenceRevision=revisions.length===1&&revisions[0][0]===primaryKey&&!libraries.length?revisions[0][1]:revisions.length||libraries.length?'dependencies-v2:'+id(referenceDependencies):null;
          const referenceOutdated=[...revisions,...libraries].some(([,value])=>value.startsWith('stale:'));
          const revised=referenceRevision?[baseFingerprint,...aliases].map(key=>({base:key,version:id([key,referenceRevision])})):null;
          const adopted=revised?.find(x=>preservedFingerprints.has(x.version))??revised?.[0];
          const exactPrior=selectedReference&&savedReferenceEvidence.find(e=>[currentFingerprint,baseFingerprint,...aliases].includes(e.base)&&e.libraryId===selectedReference.id&&e.asset===selectedReference.asset&&JSON.stringify(e.style??null)===JSON.stringify(styleRefs.length===1?{libraryId:styleRefs[0],asset:(libraryRevisions?.get(styleRefs[0])??'').replace(/^approved:/,'')}:null)&&preservedFingerprints.has(e.key));
          const fingerprint=exactPrior?.key??adopted?.version??baseFingerprint;
          const existing=assets.get(fingerprint);
          if(existing)existing.uses.push({...use,frame:i});
          else assets.set(fingerprint,{visualContext,...(s.fullFrame?{visualStateId:visualStateId(s,i),guidedReview:guided,conditioningIdentity:conditioningIdentity??null}:{}),fingerprint,baseFingerprint:exactPrior?.base??adopted?.base??baseFingerprint,referenceOutdated,referenceDependencies,identityRevision:referenceRevision,styleRevision:libraryRevisions?id(libraries.filter(([key])=>styleRefs.includes(key))):null,role:s.fullFrame?'full-frame':s.kind,fullFrame:s.fullFrame===true,alpha:s.alpha,prompt,negative,refs,identityRefs,styleRefs,subjectId:s.subjectId,subjectName:subject?.name??'',frame:i,change:compact(s.action,pose),sequenceId:s.id,duration:durations?.[i]??null,compiler:config?(fullCompiled??compiled).compiler:null,assetId:approved.get(fingerprint)??null,uses:[{...use,frame:i}]});
          row.assets.push(fingerprint);
        }
        }
        for(const action of s.fullFrame?[]:(s.actions??[])){
          const declaredMethod=action.productionMethod??s.method;
          const hasMovement=action.category==='character'&&[
            action.initialState,action.finalState,action.direction,
            ...(action.progression??[]).map(x=>x.state),...(action.keyStates??[]),
          ].filter(Boolean).some((x,i,a)=>i>0&&x!==a[i-1]);
          const unsupportedMovement=hasMovement&&declaredMethod==='static';
          const method=unsupportedMovement?'unsupported':declaredMethod;
          const transparency=action.guidance?.transparency||(['character','object'].includes(action.category)&&method==='frames'?'transparent':'opaque');
          const capabilityStatus=unsupportedMovement||method==='unsupported'||method==='rig'||method==='layered'&&!layered?'unsupported':'available-but-unverified';
          if(['procedural','audio','static'].includes(method)||capabilityStatus==='unsupported'){
            row.actionRequirements.push({actionId:action.id,method,artworks:0,transparency,capabilityStatus,
              ...(unsupportedMovement?{reason:'Articulated movement cannot be represented by static translation; choose a supported frame, rig or layered method.'}:capabilityStatus==='unsupported'?{reason:'The declared action production method is not available in this environment.'}:{})});
            continue;
          }
          const states=[...new Set([action.initialState,...(action.progression??[]).map(x=>x.state),...(action.keyStates??[]),action.finalState].filter(Boolean))];
          const requiredStates=action.visualStates?.length?action.visualStates:states.map(description=>({description,prompt:''}));
          const fingerprints=[],requirementIds=[];
          for(let stateIndex=0;stateIndex<requiredStates.length;stateIndex++){
            const visualState=requiredStates[stateIndex],state=visualState.description,isolated=Boolean(action.guidance?.generationBackground||transparency==='transparent');
            const identityGuidance=Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; ');
            const environment=draft.environments?.find(x=>x.name===scene.environment);
            const projectGuidance=compact(draft.title,draft.topic,draft.premise,draft.visualDirection);
            const sceneGuidance=compact(scene.title,scene.description,environment?.description);
            const shotGuidance=compact(shot.title,shot.description,shot.shot,shot.camera,shot.composition);
            const actionGuidance=compact(action.objective,action.description,action.direction,
              Object.entries(action.details??{}).sort().map(([k,v])=>k+': '+v).join('; '));
            const prompt=compact(projectGuidance,identityGuidance,subject?.name,subject?.description,sceneGuidance,shotGuidance,
              visualStyle,s.perspective,s.description,actionGuidance,state,visualState.prompt,
              action.guidance?.framing,action.guidance?.perspective,action.guidance?.lighting,action.guidance?.positive,
              isolated?'isolated complete required subject on a solid '+(action.guidance?.generationBackground||'white')+' background':'',
              action.guidance?.alignment?'Alignment: '+action.guidance.alignment:'').slice(0,3900);
            const negative=compact(style['Negative prompt'],s.negative,action.guidance?.negative,isolated?'scenery, gradients, unwanted objects, background shadows':'').slice(0,3900);
            const identityRefs=[...new Set(spec?.referenceIds??[])],styleRefs=[...new Set(draft.artDirection?.referenceIds??[])].filter(x=>!identityRefs.includes(x));
            const referenceRevision=subject?.name?identityDependencies.get((action.category==='character'?'character':action.category==='object'?'object':'background')+':'+subject.name.trim().toLowerCase()):null;
            // Asset reuse follows the effective production specification. IDs, names, state indexes and frame numbers
            // identify owners and uses; none of them make otherwise compatible artwork different.
            const productionSpec={category:action.category,subjectId:action.subjectId||s.subjectId,channel:action.channel,method,
              state,prompt,negative,transparency,generationBackground:action.guidance?.generationBackground??'',alignment:action.guidance?.alignment??'',
              framing:action.guidance?.framing??'',perspective:action.guidance?.perspective??'',lighting:action.guidance?.lighting??'',
              identityRefs,styleRefs,referenceRevision,format};
            const fingerprint=id(['action-production-v2',productionSpec]);
            const baseFingerprint=id(['action-lineage-v1',action.id,stateIndex]);
            const requirementId=id(['action-requirement-v2',fingerprint]);
            requirementIds.push(requirementId);
            const shared=assets.get(fingerprint);
            if(shared)shared.uses.push({...use,actionId:action.id,requirementId,actionFrame:stateIndex,frame:stateIndex});
            else assets.set(fingerprint,{requirementId,fingerprint,baseFingerprint,identityRevision:referenceRevision,styleRevision:id(styleRefs.slice().sort()),referenceOutdated:!!referenceRevision?.startsWith('stale:'),role:action.category,alpha:isolated||['partial','native-alpha'].includes(transparency),prompt,negative,refs:[...identityRefs,...styleRefs],identityRefs,styleRefs,subjectId:action.subjectId||s.subjectId,subjectName:subject?.name??'',frame:stateIndex,actionFrame:stateIndex,change:state,sequenceId:s.id,actionId:action.id,duration:null,transparency,generationBackground:action.guidance?.generationBackground||(transparency==='transparent'?'white':''),preparation:{backgroundRemoval:isolated&&transparency==='transparent',alphaRefinement:isolated||['partial','native-alpha'].includes(transparency),edgeCleanup:isolated&&transparency==='transparent',alignment:action.guidance?.alignment??''},assetId:approved.get(fingerprint)??null,uses:[{...use,actionId:action.id,requirementId,actionFrame:stateIndex,frame:stateIndex}]});
            fingerprints.push(fingerprint);
          }
          row.actionRequirements.push({actionId:action.id,method,artworks:fingerprints.length,transparency,fingerprints,requirementIds,capabilityStatus});
        }
      }
      const combinedRows=[];
      for(const seq of shot.sequences??[])for(const action of seq.actions??[]){
        if(action.category!=='character'||(action.productionMethod??seq.method)!=='frames')continue;
        const row=sequences.find(x=>x.sequenceId===seq.id),req=row?.actionRequirements.find(x=>x.actionId===action.id);
        if(!req?.fingerprints?.length)continue;
        for(const occurrence of actionOccurrences(seq))if(occurrence.actionId===action.id&&occurrence.type==='interval')
          combinedRows.push({seq,action,req,schedule:scheduleActionOccurrence(action,occurrence,fps)});
      }
      const subjects=new Map();for(const item of combinedRows){const group=subjects.get(item.action.subjectId)??[];group.push(item);subjects.set(item.action.subjectId,group);}
      for(const [subjectId,items] of subjects){
        const found=new Map();
        for(let frame=0;frame<Math.ceil(shot.seconds*fps);frame++){
          const live=items.flatMap(item=>{const state=actionStateAtFrame(item.schedule,frame);return state?[{...item,state}]:[];});
          if(live.length<2||new Set(live.map(x=>x.action.channel)).size!==live.length)continue;
          live.sort((a,b)=>a.action.channel.localeCompare(b.action.channel)||a.action.id.localeCompare(b.action.id));
          const states=live.map(x=>({channel:x.action.channel,state:x.state.state})),key=JSON.stringify([subjectId,states]);
          let requirement=found.get(key);
          if(!requirement){
            const subject=identities.get(subjectId),spec=subject?.identity??subject,identityRefs=[...new Set(spec?.referenceIds??[])],styleRefs=[...new Set(draft.artDirection?.referenceIds??[])].filter(x=>!identityRefs.includes(x));
            const guidance=live.map(x=>compact(x.action.objective,x.action.description,x.action.direction,x.state.state,Object.entries(x.action.details??{}).sort().map(([k,v])=>k+': '+v).join('; '))).join('. ');
            const baseMotion=live.map(x=>compact(x.seq.action,x.seq.description,x.seq.poses?.[Math.floor(frame/Math.max(1,shot.seconds*fps)*(x.seq.poses?.length??1))]));
            const attachmentNotes=live.flatMap(x=>shot.sequences.filter(child=>attachments.get(child.id)?.parent===x.seq.id).map(child=>{
              const attachment=attachments.get(child.id);return compact('Preserve attached '+(attachment.track??'object')+' layer on '+x.action.subjectId,child.name,child.description,child.action);
            }));
            const prompt=compact(draft.title,draft.topic,draft.premise,draft.visualDirection,subject?.name,subject?.description,Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; '),scene.title,scene.description,shot.title,shot.description,shot.camera,visualStyle,guidance,'Preserve active underlying movement: '+baseMotion.join('; '),...attachmentNotes).slice(0,3900);
            const negative=compact(style['Negative prompt'],'duplicate limbs, incompatible pose, detached held objects').slice(0,3900);
            const identityRevision=identityDependencies.get('character:'+(subject?.name??'').trim().toLowerCase())??null;
            const fingerprint=id(['combined-pose-production-v1',{subjectId,states,prompt,negative,identityRefs,styleRefs,identityRevision,format}]);
            const requirementId=id(['combined-pose-requirement-v1',fingerprint]);
            const uses=live.flatMap(x=>x.req.fingerprints.map((_,i)=>({sceneId,shotId:shot.id,sequenceId:x.seq.id,actionId:x.action.id,requirementId,actionFrame:i,frame:i})));
            const shared=assets.get(fingerprint);
            if(shared)shared.uses.push(...uses);
            else assets.set(fingerprint,{fingerprint,baseFingerprint:id(['combined-pose-lineage-v1',fingerprint]),requirementId,identityRevision,styleRevision:id(styleRefs.slice().sort()),role:'character',alpha:true,prompt,negative,refs:[...identityRefs,...styleRefs],identityRefs,styleRefs,subjectId,subjectName:subject?.name??'',frame:0,actionFrame:0,change:states.map(x=>x.channel+': '+x.state).join('; '),sequenceId:live[0].seq.id,actionId:live[0].action.id,combinedActionIds:live.map(x=>x.action.id),combinedStates:states,transparency:'transparent',generationBackground:'white',preparation:{backgroundRemoval:true,alphaRefinement:true,edgeCleanup:true,alignment:'preserve subject and attached objects'},assetId:approved.get(fingerprint)??null,uses});
            requirement={fingerprint,requirementId,actions:live.map(x=>x.action.id),states,spans:[]};found.set(key,requirement);
          }
          const span=requirement.spans.at(-1);if(span&&span.endFrame===frame)span.endFrame++;else requirement.spans.push({startFrame:frame,endFrame:frame+1});
        }
        for(const requirement of found.values()){
          const firstOwner=items.find(x=>x.action.id===requirement.actions[0]);
          const item={...requirement,subjectId,sceneId,shotId:shot.id,sequenceId:firstOwner?.seq.id};combinedRequirements.push(item);
          for(const action of requirement.actions){const owner=items.find(x=>x.action.id===action);const row=sequences.find(x=>x.sequenceId===owner?.seq.id);if(row)row.combinedRequirements=[...(row.combinedRequirements??[]),item];}
        }
      }
    }
  }
  const unique=[...assets.values()];
  const missing=unique.filter(x=>!x.assetId).length;
  const secondsPerImage=Number.isFinite(measuredSeconds)&&measuredSeconds>0?measuredSeconds:180;
  return {sequences,assets:unique,combinedRequirements,summary:{missing,reusable:unique.length-missing,unsupported:sequences.filter(x=>x.method==='unsupported').length,
    estimatedSeconds:missing*secondsPerImage,estimatedBytes:missing*2*1024*1024,estimate:secondsPerImage===measuredSeconds?'measured generation average':'planning fallback',
    exceedsBudget:missing>budget}};
}

export function generationScope(plan,{sceneId,shotId,subjectId,sequenceId,actionId,requirementId,actionFrame,frame,missingOnly=true,failedFingerprints}={}){
  if(frame!==undefined&&(!sequenceId||!Number.isSafeInteger(frame)||frame<0))throw new Error('Select one sequence and a valid frame index.');
  if(actionFrame!==undefined&&(!sequenceId||!actionId||!Number.isSafeInteger(actionFrame)||actionFrame<0))throw new Error('Select one action and a valid action frame index.');
  return plan.assets.filter(x=>(!missingOnly||!x.assetId)&&(!failedFingerprints||failedFingerprints.has(x.fingerprint))&&x.uses.some(u=>
    (!sceneId||u.sceneId===sceneId)&&(!shotId||u.shotId===shotId)&&(!sequenceId||u.sequenceId===sequenceId)&&
    (!subjectId||x.subjectId===subjectId)&&
    (!actionId||u.actionId===actionId)&&(!requirementId||u.requirementId===requirementId)&&
    (actionFrame===undefined||u.actionFrame===actionFrame)&&(frame===undefined||u.frame===frame)));
}
