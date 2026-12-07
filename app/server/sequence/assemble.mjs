import {fullFrameCompositionIssue,hasBackgroundCoverage,sequenceCameraCapability} from '../../shared/production-capabilities.ts';
import {effectKind} from '../../shared/sequence-readiness.ts';
import {poseDurations} from '../../shared/image-generation-v2.ts';
import {assembleShots} from './playback.mjs';
import {CreativeError} from '../creative/providers.mjs';
import {actionOccurrences} from '../creative/actions.mjs';
import {evaluateMotionCoverage} from '../../shared/motion-coverage.ts';
import {actionStateLabels,scheduleActionOccurrence} from '../../shared/action-playback.ts';
const fail=text=>{throw new CreativeError(409,text);};
const entity=s=>['character','expression','face','mouth','object'].includes(s.kind);
const effect=(s,intensity)=>{
  const kind=effectKind(s);
  if(!kind)fail('No local procedural implementation for '+s.name+'. Supply a static or frame sequence instead.');
  return {kind,start:s.start,end:s.end,intensity:.7*intensity};
};
const mainMove=(t,m)=>t.toLowerCase().includes(m);
export function compileShots(draft,plan,frames,{sceneId,shotId,allowAudio=false,adjustments=new Map(),attachments=new Map(),fps=30}={}){
  const source=structuredClone(draft);
  // Retain preceding scenes for continuity of loop phase. Validate only the chosen shots as blockers for scene-by-scene work.
  const selected=new Set(source.scenes.flatMap(s=>(s.production?.shots??[]).filter(q=>(!sceneId||s.production.id===sceneId)&&(!shotId||q.id===shotId)).map(q=>q.id)));
  if(!selected.size)fail('Select a valid shot or scene.');
  const perSeq=new Map(plan.sequences.map(r=>[r.sequenceId,r])), prepared={},config=new Map();
  for(const scene of source.scenes){
    for(const shot of scene.production.shots){
      const layers=(shot.sequences??[]).map(s=>{
        const a=adjustments.get(s.id);
        return a?.start===undefined?s:{...s,start:a.start,end:a.end};
      }),ready=selected.has(shot.id);
      if(ready&&!hasBackgroundCoverage(shot.seconds,layers))
        fail('Add a complete shot image or background sequence covering the entire shot: '+shot.title+'.');
      const compositionIssue=fullFrameCompositionIssue(layers);
      if(ready&&compositionIssue)fail(compositionIssue);
      const missingMotion=ready?(shot.motionIntents??[]).find(intent=>intent.importance==='required'&&evaluateMotionCoverage(intent,layers,fps,false).coverage!=='covered'):null;
      if(ready&&missingMotion)fail('Required movement is not covered by scheduled visual states or actions: '+missingMotion.visible+'.');
      const cast=layers.filter(entity).filter(s=>s.kind==='character'||s.kind==='object');
      const ids=[...new Set(cast.filter(s=>s.kind==='character').map(s=>s.subjectId))];
      const camera=layers.find(s=>s.kind==='camera'&&s.method==='procedural');
      if(ready&&!camera&&sequenceCameraCapability(shot.camera).state==='unsupported')
        fail('No local camera implementation is available for '+shot.camera+'. Preserve the direction and choose an executable camera treatment before animation.');
      const camText=[camera?.action,shot.camera].filter(Boolean).join(' '), amount=adjustments.get(camera?.id)?.intensity??1;
      const close=/close.up|upper.body/i.test(shot.fields.Framing??'');
      if(ready&&layers.filter(s=>s.kind==='camera').length>1)fail('Use one camera sequence per supported shot: '+shot.title+'.');
      const panMove=/\b(?:pan|track|tracking|parallax|drift)\b/i.test(camText),tiltMove=/\btilt\b/i.test(camText);
      const panDirection=/\bleft\b/i.test(camera?.action??'')?-1:/\bright\b/i.test(camera?.action??'')?1:1;
      const tiltDirection=/\bup\b/i.test(camera?.action??'')?-1:/\bdown\b/i.test(camera?.action??'')?1:1;
      const pullBack=/\b(?:pull(?:[- ]?(?:back|out))?|zoom\s*out|dolly\s*out|withdraw|back\s*away)\b/i.test(camText);
      const pushIn=/\b(?:push(?:[- ]?in)?|zoom\s*in|dolly\s*in|approach)\b/i.test(camText);
      const cinematic=/\bcinematic\b/i.test(camText);
      let zoom=0;
      if(pullBack)zoom=-.08*amount;
      else if(pushIn||/\b(?:zoom|dolly)\b/i.test(camText))zoom=.12*amount;
      else if(cinematic)zoom=.065*amount;
      const cam={pan:panMove?(panDirection===-1?-.09:.09)*amount:0,tilt:tiltMove?(tiltDirection===-1?-.065:.065)*amount:0,
        zoom,
        shake:mainMove(camText,'shake')?.005*amount:0,focus:/\bfocus\b/i.test(camText)?.8*amount:0,start:camera?.start??0,end:camera?.end??shot.seconds};
      const effects=[];
      const actionEvents=[],actionWarnings=[];
      shot.sequences=layers.flatMap(s=>{
        const r=perSeq.get(s.id), adjustment=adjustments.get(s.id), intensity=adjustment?.intensity??1;
        if(s.method==='audio'){
          if(ready&&!allowAudio)fail('Prepare the timed audio before approval.');
          return [s];
        }
        if(s.method==='procedural'){
          if(s.kind==='camera')return [s];
          if(ready)effects.push(effect(s,intensity));
          return [s];
        }
        const sequenceArtwork=r?.assets.length?r.assets:r?.actionRequirements?.flatMap(action=>action.fingerprints??[]).slice(0,1)??[];
        if(r?.method==='unsupported'||!sequenceArtwork.length){
          if(ready)fail(r?.reason||'Unsupported sequence: '+s.name);
          return [];
        }
        const ordered=sequenceArtwork.map(key=>frames.get(key));
        if(ordered.some(x=>!x)){
          if(ready)fail('Approve missing artwork for '+s.name+'.');
          return [];
        }
        if(ready&&ordered.length>1&&new Set(ordered.map(x=>x.digest)).size<2)fail('All movement frames are identical for '+s.name+'.');
        const at=ids.indexOf(s.subjectId), index=at<0?Math.floor(Math.max(0,ids.length-1)/2):at;
        const isCharacter=s.kind==='character';
        const fit=s.fullFrame||s.kind==='background'||s.kind==='midground'||s.kind==='foreground'?'cover':isCharacter?(close?'close-up':'subject'):'overlay';
        const walk=/walk|run/i.test(s.action)&&s.method==='frames';
        const right=!/leftward|toward the left|move left|walk left|run left/i.test(s.action);
        const baseDuration=s.method==='static'?(s.end-s.start)*(s.fullFrame?1:s.speed):
          s.loop?1/8:(s.end-s.start)*(s.fullFrame?1:s.speed)/ordered.length;
        const attach=attachments.get(s.id);
        const durations=poseDurations(s.fullFrame?s.poses:[...new Set(s.poses)],ordered.length,s.start,s.end);
        const e={...(attach?{attach,z:35}:{}),frames:ordered.map((f,i)=>({src:f.assetId,crop:f.geometry,digest:f.digest,duration:durations?durations[i]*(s.fullFrame?1:s.speed):baseDuration})),
          index,count:Math.max(1,ids.length),fit,zoom:isCharacter?(close?1.36:.69):.31,
          scroll:fit==='cover'&&/scroll|parallax|track/i.test(s.action)?(s.kind==='foreground'?.15:s.kind==='midground'?.085:.038)*(/right/i.test(s.action)?-1:1):0,
          travel:walk?(right?1:-1)*.12*intensity:0};
        const actionStateFrames=[],actionTransitions=[];
        for(const action of s.actions??[]){
          const requirement=r?.actionRequirements?.find(x=>x.actionId===action.id);
          if(requirement?.capabilityStatus==='unsupported'&&ready)fail(requirement.reason||'This action requires an unsupported movement capability.');
          if(!['character','object'].includes(action.category)||(action.productionMethod??s.method)!=='frames')continue;
          if(!requirement?.fingerprints?.length)continue;
          const labels=actionStateLabels(action),stateAssets=requirement.fingerprints.map(key=>frames.get(key));
          if(ready&&stateAssets.length>1&&stateAssets.every(Boolean)&&new Set(stateAssets.map(x=>x.digest)).size<2)
            fail('All visual states are identical for '+action.name+'. Prepare distinct action artwork.');
          if(stateAssets.length!==labels.length||stateAssets.some(x=>!x)){
            if(ready)fail('Approve every action state for '+action.name+' before approving this shot.');
            continue;
          }
          for(const occurrence of actionOccurrences(s)){
            if(occurrence.actionId!==action.id)continue;
            if(occurrence.type==='event'){
              actionEvents.push({actionId:action.id,eventKind:occurrence.eventKind,atMs:occurrence.atMs,cycle:occurrence.cycle,name:action.name});
              continue;
            }
            const scheduled=scheduleActionOccurrence(action,occurrence,fps);
            actionWarnings.push(...scheduled.warnings.map(x=>({actionId:x.actionId,state:x.state,fps:x.fps,detail:x.detail})));
            for(const state of scheduled.states){
              const f=stateAssets[state.assetIndex];
              if(!f)continue;
              const anchor=action.visualStates?.[state.assetIndex]?.anchor;
              const preparedFrame={src:f.assetId,crop:f.geometry,digest:f.digest,duration:Math.max(1/fps,(state.endFrame-state.startFrame)/fps),...(anchor?{anchor}:{})};
              // The base character frame index supplies a stable manual/landmark anchor for attached props.
              const anchorIndex=Math.min(ordered.length-1,Math.max(0,Math.floor((state.startFrame-scheduled.startFrame)/Math.max(1,scheduled.endFrame-scheduled.startFrame)*ordered.length)));
              actionStateFrames.push({startFrame:state.startFrame,endFrame:state.endFrame,frame:preparedFrame,anchorIndex,state:state.state,actionId:action.id});
            }
            for(const t of scheduled.transitions){
              const from=stateAssets[t.fromIndex],to=stateAssets[t.toIndex];
              if(!from||!to)continue;
              const sameCrop=(a,b)=>['x','y','width','height','w','h'].every(k=>Math.abs((a?.[k]??0)-(b?.[k]??0))<1e-6);
              // Missing alignment or changing crop bounds are ambiguous; use a cut to avoid ghosting.
              const fa=action.visualStates?.[t.fromIndex]?.anchor,ta=action.visualStates?.[t.toIndex]?.anchor;
              const compatible=from.alpha===to.alpha&&!!action.guidance?.alignment&&sameCrop(from.geometry,to.geometry)&&
                fa?.x===ta?.x&&fa?.y===ta?.y&&fa?.contactX===ta?.contactX&&fa?.contactY===ta?.contactY;
              if(compatible)actionTransitions.push({startFrame:t.startFrame,frames:t.frames,from:{src:from.assetId,crop:from.geometry,digest:from.digest,duration:t.frames/fps,...(fa?{anchor:fa}:{})},to:{src:to.assetId,crop:to.geometry,digest:to.digest,duration:t.frames/fps,...(ta?{anchor:ta}:{})},easing:t.easing,fromAnchorIndex:0,toAnchorIndex:0,actionId:action.id});
            }
          }
        }
        for(const combined of plan.combinedRequirements??[]){
          if(combined.shotId!==shot.id||combined.sequenceId!==s.id)continue;
          const frame=frames.get(combined.fingerprint);
          if(!frame){if(ready)fail('Approve the combined pose artwork for overlapping actions before approving this shot.');continue;}
          for(const span of combined.spans??[]){
            const anchorIndex=Math.min(ordered.length-1,Math.max(0,Math.floor((span.startFrame+span.endFrame)/2/Math.max(1,shot.seconds*fps)*ordered.length)));
            actionStateFrames.push({startFrame:span.startFrame,endFrame:span.endFrame,frame:{src:frame.assetId,crop:frame.geometry,digest:frame.digest,duration:(span.endFrame-span.startFrame)/fps},anchorIndex,state:combined.states.map(x=>x.channel+': '+x.state).join(' + '),priority:1});
          }
        }
        if(actionStateFrames.length)e.actionSchedule={fps,states:actionStateFrames,transitions:actionTransitions};
        prepared[s.id]=e;
        return [{...s,speed:s.fullFrame?1:s.method==='static'?s.speed:s.speed*(adjustment?.speed??1),hold:s.fullFrame||s.method==='static'||s.hold}];
      });
      config.set(shot.id,{cam,effects,actionEvents,actionWarnings,sceneId:scene.production.id,title:shot.title,transition:shot.fields.Transition||scene.transition});
    }
  }
  const timeline=assembleShots(source,prepared,{fps});
  return timeline.filter(q=>selected.has(q.id)).map(q=>{
    const spec=config.get(q.id);
    const actionEvents=spec.actionEvents??[];
    return {...q,title:spec.title,sceneId:spec.sceneId,transition:spec.transition,camera:spec.cam,effects:spec.effects,
      actionEvents:actionEvents.sort((a,b)=>a.atMs-b.atMs),actionWarnings:spec.actionWarnings??[]};
  });
}
