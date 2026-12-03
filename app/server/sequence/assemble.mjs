import {poseDurations} from '../../shared/image-generation-v2.ts';
import {assembleShots} from './playback.mjs';
import {CreativeError} from '../creative/providers.mjs';
const fail=text=>{throw new CreativeError(409,text);};
const entity=s=>['character','expression','face','mouth','object'].includes(s.kind);
const effect=(s,intensity)=>{
  const text=(s.action+' '+s.description).toLowerCase();
  const kind=/\bfog\b|\bmist\b|\bsmoke\b/.test(text)?'fog':/\brain\b/.test(text)?'rain':/\bsnow\b/.test(text)?'snow':
    /\bember\b|\bembers\b|\bparticles\b/.test(text)?'embers':/\bwater\b|\bripples\b/.test(text)?'water':/\bfire\b|\bflame\b/.test(text)?'fire':
    /\bshadow\b|\bshadows\b/.test(text)?'shadow':s.kind==='lighting'||/\blighting\b/.test(text)?'light':/\bwind\b|\bfoliage\b/.test(text)?'wind':null;
  if(!kind)fail('No local procedural implementation for '+s.name+'. Supply a static or frame sequence instead.');
  return {kind,start:s.start,end:s.end,intensity:.7*intensity};
};
const mainMove=(t,m)=>t.toLowerCase().includes(m);
export function compileShots(draft,plan,frames,{sceneId,shotId,allowAudio=false,adjustments=new Map(),attachments=new Map()}={}){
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
      if(ready&&!layers.some(l=>l.kind==='background'&&l.start===0&&l.end===shot.seconds&&!['unsupported','procedural','audio'].includes(l.method)))
        fail('Supply a background sequence covering the entire shot: '+shot.title+'.');
      const cast=layers.filter(entity).filter(s=>s.kind==='character'||s.kind==='object');
      const ids=[...new Set(cast.filter(s=>s.kind==='character').map(s=>s.subjectId))];
      const camera=layers.find(s=>s.kind==='camera'&&s.method==='procedural');
      const camText=camera?.action??shot.camera, amount=adjustments.get(camera?.id)?.intensity??1;
      const close=/close.up|upper.body/i.test(shot.fields.Framing??'');
      if(ready&&layers.filter(s=>s.kind==='camera').length>1)fail('Use one camera sequence per supported shot: '+shot.title+'.');
      const cam={pan:/track|pan|dolly|parallax/i.test(camText)?(/left/i.test(camText)?-.19:.19)*amount:0,tilt:/tilt/i.test(camText)?.11*amount:0,
        zoom:/pull.out/i.test(camText)?-.08*amount:/zoom|push.in|dolly/i.test(camText)?.20*amount:0,shake:mainMove(camText,'shake')?.012*amount:0,focus:/focus/i.test(camText)?2.4*amount:0,start:camera?.start??0,end:camera?.end??shot.seconds};
      const effects=[];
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
        const fit=s.kind==='background'||s.kind==='midground'||s.kind==='foreground'?'cover':isCharacter?(close?'close-up':'subject'):'overlay';
        const walk=/walk|run/i.test(s.action)&&s.method==='frames';
        const right=!/leftward|toward the left|move left|walk left|run left/i.test(s.action);
        const baseDuration=s.method==='static'?(s.end-s.start)*s.speed:
          s.loop?1/8:(s.end-s.start)*s.speed/ordered.length;
        const attach=attachments.get(s.id);
        const durations=poseDurations([...new Set(s.poses)],ordered.length,s.start,s.end);
        const e={...(attach?{attach,z:35}:{}),frames:ordered.map((f,i)=>({src:f.assetId,crop:f.geometry,digest:f.digest,duration:durations?durations[i]*s.speed:baseDuration})),
          index,count:Math.max(1,ids.length),fit,zoom:isCharacter?(close?1.36:.69):.31,
          scroll:fit==='cover'&&/scroll|parallax|track/i.test(s.action)?(s.kind==='foreground'?.15:s.kind==='midground'?.085:.038)*(/right/i.test(s.action)?-1:1):0,
          travel:walk?(right?1:-1)*.12*intensity:0};
        prepared[s.id]=e;
        return [{...s,speed:s.method==='static'?s.speed:s.speed*(adjustment?.speed??1),hold:s.method==='static'||s.hold}];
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
