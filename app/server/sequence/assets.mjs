import {createHash} from 'node:crypto';
import {resolvedStyle} from '../../shared/creative-v2.ts';

const id=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const qualityCaps={Draft:4,Cinematic:8,Premium:12};
const actionCount=(s)=>/walk|run/.test(s.action.toLowerCase())?8:/idle|breathe/.test(s.action.toLowerCase())?4:6;
const compact=(...parts)=>parts.filter(Boolean).join('. ');

export function planAssets(draft,{quality='Cinematic',budget=Infinity,measuredSeconds,format='16:9',approvedAssets=[],layered=false,rig=false}={}){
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
        const row={...use,method:s.method,assets:[],reason:''};
        sequences.push(row);
        if(s.method==='unsupported'||(s.method==='rig'&&!rig)||(s.method==='layered'&&!layered)){
          row.method='unsupported';row.reason='Requires an unavailable '+s.method+' capability';continue;
        }
        if(!['frames','static'].includes(s.method))continue;
        const states=[...new Set(s.poses)];
        const count=s.method==='frames'?Math.min(Math.max(2,states.length),qualityCaps[quality]??8,Math.max(2,s.frameHint||actionCount(s)),Math.max(2,Math.ceil((s.end-s.start)*s.speed*8))):1;
        for(let i=0;i<count;i++){
          const pose=s.method==='frames'?states[Math.floor(i*states.length/count)]??'':'';
          const prompt=compact(subject?.name,subject?.description,Object.entries(spec?.fields??{}).sort().map(([k,v])=>k+': '+v).join('; '),visualStyle,s.perspective,s.description,s.action,s.positive,pose,s.alpha?'Isolated complete subject with clean silhouette, for a transparent layer':'',s.continuity?'Continuity: '+s.continuity:'');
          const negative=compact(style['Negative prompt'],s.negative,'illegible text, inconsistent costume, distorted anatomy');
          const refs=[...new Set([...(spec?.referenceIds??[]),...(draft.artDirection?.referenceIds??[])])];
          // Never let an arbitrary reuse label override changed content, framing/perspective or identity.
          const fingerprint=id([s.reuseKey||s.id,s.kind,s.subjectId,s.perspective,s.alpha,s.method,format,prompt,negative,refs,i,count]);
          const existing=assets.get(fingerprint);
          if(existing)existing.uses.push({...use,frame:i});
          else assets.set(fingerprint,{fingerprint,role:s.kind,alpha:s.alpha,prompt,negative,refs,assetId:approved.get(fingerprint)??null,uses:[{...use,frame:i}]});
          row.assets.push(fingerprint);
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
