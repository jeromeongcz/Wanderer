import {assembleShots} from './playback.mjs';
import {CreativeError} from '../creative/providers.mjs';
const fail=text=>{throw new CreativeError(409,text);};
const entity=s=>['character','expression','face','mouth','object'].includes(s.kind);
const effect=s=>{
  const text=(s.action+' '+s.description).toLowerCase();
  const kind=/\bfog\b|\bmist\b|\bsmoke\b/.test(text)?'fog':/\brain\b/.test(text)?'rain':/\bsnow\b/.test(text)?'snow':/\bember\b|\bembers\b|\bparticles\b/.test(text)?'embers':/\bwind\b|\bfoliage\b/.test(text)?'wind':null;
  if(!kind)fail('No local procedural implementation for '+s.name+'. Supply a static or frame sequence instead.');
  return {kind,start:s.start,end:s.end,intensity:.7};
};
const mainMove=(t,m)=>t.toLowerCase().includes(m);
export function compileShots(draft,plan,frames,{sceneId,shotId,allowAudio=false}={}){
  const source=structuredClone(draft);
  // Retain preceding scenes for continuity of loop phase. Validate only the chosen shots as blockers for scene-by-scene work.
  const selected=new Set(source.scenes.flatMap(s=>(s.production?.shots??[]).filter(q=>(!sceneId||s.production.id===sceneId)&&(!shotId||q.id===shotId)).map(q=>q.id)));
  if(!selected.size)fail('Select a valid shot or scene.');
  const perSeq=new Map(plan.sequences.map(r=>[r.sequenceId,r])), prepared={},config=new Map();
  for(const scene of source.scenes){
    for(const shot of scene.production.shots){
      const layers=shot.sequences??[],ready=selected.has(shot.id);
      if(ready&&!layers.some(l=>l.kind==='background'&&l.start===0&&l.end===shot.seconds&&!['unsupported','procedural','audio'].includes(l.method)))
        fail('Supply a background sequence covering the entire shot: '+shot.title+'.');
      const cast=layers.filter(entity).filter(s=>s.kind==='character'||s.kind==='object');
      const ids=[...new Set(cast.filter(s=>s.kind==='character').map(s=>s.subjectId))];
      const camera=layers.find(s=>s.kind==='camera'&&s.method==='procedural');
      const camText=camera?.action??shot.camera;
      const close=/close.up|upper.body/i.test(shot.fields.Framing??'');
      if(ready&&layers.filter(s=>s.kind==='camera').length>1)fail('Use one camera sequence per supported shot: '+shot.title+'.');
      const cam={pan:/track|pan|dolly/i.test(camText)?(/left/i.test(camText)?-.19:.19):0,tilt:/tilt/i.test(camText)?.11:0,
        zoom:/pull.out/i.test(camText)?-.08:/zoom|push.in|dolly/i.test(camText)?.20:0,shake:mainMove(camText,'shake')?.012:0,start:camera?.start??0,end:camera?.end??shot.seconds};
      if(ready&&/parallax|focus/i.test(camText)&&!/track|pan/i.test(camText))fail('The selected automatic camera effect is not supported: '+camText+'.');
      const effects=[];
      shot.sequences=layers.flatMap(s=>{
        const r=perSeq.get(s.id);
        if(s.method==='audio'){
          if(ready&&!allowAudio)fail('Prepare the timed audio before approval.');
          return [s];
        }
        if(s.method==='procedural'){
          if(s.kind==='camera')return [s];
          if(ready)effects.push(effect(s));
          return [s];
        }
        if(r?.method==='unsupported'||!r?.assets.length){
          if(ready)fail(r?.reason||'Unsupported sequence: '+s.name);
          return [];
        }
        const ordered=r.assets.map(key=>frames.get(key));
        if(ordered.some(x=>!x)){
          if(ready)fail('Approve missing artwork for '+s.name+'.');
          return [];
        }
        if(ready&&ordered.length>1&&new Set(ordered.map(x=>x.digest)).size<2)fail('All movement frames are identical for '+s.name+'.');
        const at=ids.indexOf(s.subjectId), index=at<0?Math.floor(Math.max(0,ids.length-1)/2):at;
        const isCharacter=s.kind==='character';
        const fit=s.kind==='background'||s.kind==='midground'||s.kind==='foreground'?'cover':isCharacter?'subject':'overlay';
        const walk=/walk|run/i.test(s.action)&&s.method==='frames';
        const right=!/left/i.test(s.action);
        const baseDuration=s.method==='static'?(s.end-s.start)*s.speed:
          s.loop?1/8:(s.end-s.start)*s.speed/ordered.length;
        const e={frames:ordered.map(f=>({src:f.assetId,crop:f.geometry,digest:f.digest,duration:baseDuration})),
          index,count:Math.max(1,ids.length),fit,zoom:isCharacter?(close?1.36:.69):.31,
          scroll:fit==='cover'&&/scroll|parallax|track/i.test(s.action)?(s.kind==='foreground'?.15:s.kind==='midground'?.085:.038)*(/right/i.test(s.action)?-1:1):0,
          travel:walk?(right?1:-1)*.12:0};
        prepared[s.id]=e;
        return [{...s,hold:s.method==='static'||s.hold}];
      });
      config.set(shot.id,{cam,effects,sceneId:scene.production.id,title:shot.title,transition:shot.fields.Transition||scene.transition});
    }
  }
  const timeline=assembleShots(source,prepared);
  return timeline.filter(q=>selected.has(q.id)).map(q=>{
    const spec=config.get(q.id);
    return {...q,title:spec.title,sceneId:spec.sceneId,transition:spec.transition,camera:spec.cam,effects:spec.effects};
  });
}
