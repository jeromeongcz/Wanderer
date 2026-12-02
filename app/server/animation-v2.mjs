import {dialogueLength,hasMouthTiming} from '../shared/sound.ts';
import {createHash} from 'node:crypto';
import {CreativeError} from './creative/providers.mjs';
import {boundaries,defaultTimeline,easings,effectsV2,inspectAnimation,maxMouthBindings,mouthBindings,neutral} from '../shared/animation-v2.ts';
const fail=(status,message)=>{throw new CreativeError(status,message);};
const invalid=field=>fail(400,'Invalid '+field+'.');
const chosen=(x,allowed,field)=>allowed.includes(x)?x:invalid(field);
const number=(v,min,max,field)=>Number.isFinite(v)&&v>=min&&v<=max?v:invalid(field);
const boolean=(v,field)=>typeof v==='boolean'?v:invalid(field);
const text=(v,field)=>typeof v==='string'&&v.trim()&&v.length<=80?v.trim():invalid(field);
const id=(x,field)=>typeof x==='string'&&/^[\w-]{1,80}$/.test(x)?x:invalid(field);
const array=(x,cap,field)=>Array.isArray(x)&&x.length<=cap?x:invalid(field);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const dedup=(rows,field)=>{
  if(new Set(rows.map(x=>x.id)).size!==rows.length)invalid('duplicate '+field);
  return rows;
};
export function validateAnimationV2(raw,seconds,composition,previous=null){
  if(!raw||raw.seconds!==seconds)invalid('animation duration; use the planned shot duration');
  const allowed=['camera',...composition.layers.map(l=>l.id)];
  const tracks=dedup(array(raw.tracks,32,'tracks').map(r=>{
    if(!r)invalid('track');
    const key=id(r.id,'track ID'),target=chosen(r.target,allowed,'target layer');
    const clips=dedup(array(r.clips,30,'clips').map(c=>{
      if(!c)invalid('clip');
      const start=number(c.start,0,seconds-.001,'clip start'),end=number(c.end,start+.001,seconds,'clip end');
      const length=end-start,entrance=number(c.entrance,0,length,'entrance duration'),exit=number(c.exit,0,length,'exit duration');
      if(entrance+exit>length+1e-8)invalid('overlapping entrance and exit');
      const keys=dedup(array(c.keys,71,'keyframes').map(k=>{
        if(!k?.transform)invalid('keyframe');
        const v=k.transform;
        return {id:id(k.id,'keyframe ID'),time:number(k.time,0,length+1e-8,'keyframe time'),easing:chosen(k.easing,easings,'easing'),
          transform:{...neutral,x:number(v.x,-2,2,'X'),y:number(v.y,-2,2,'Y'),scale:number(v.scale,.05,5,'scale'),
            rotation:number(v.rotation,-1440,1440,'rotation'),opacity:number(v.opacity,0,1,'opacity'),
            anchorX:number(v.anchorX,-1,1,'anchor X'),anchorY:number(v.anchorY,-1,1,'anchor Y'),visible:boolean(v.visible,'visibility')}};
      }),'keyframe ID').sort((a,b)=>a.time-b.time);
      if(!keys.length||keys.some((x,i)=>i>0&&x.time-keys[i-1].time<.001))invalid('unique keyframe timing');
      return {id:id(c.id,'clip ID'),start,end,intro:chosen(c.intro,boundaries,'entrance'),outro:chosen(c.outro,boundaries,'exit'),entrance,exit,
        loop:boolean(c.loop,'clip loop'),speed:number(c.speed,.125,8,'clip speed'),intensity:number(c.intensity,0,2,'motion intensity'),keys};
    }),'clip ID').sort((a,b)=>a.start-b.start);
    if(clips.some((c,i)=>i>0&&c.start<clips[i-1].end-1e-8))invalid('overlapping clips on one track');
    const next={id:key,target,name:text(r.name,'track name'),hidden:boolean(r.hidden,'track visibility'),locked:boolean(r.locked,'track lock'),clips};
    const old=previous?.tracks.find(x=>x.id===key);
    if(old?.locked&&hash({...old,locked:false})!==hash({...next,locked:false}))fail(409,'Unlock and save the track before editing it.');
    return next;
  }),'track ID');
  if(new Set(tracks.map(x=>x.target)).size!==tracks.length)invalid('multiple tracks for one layer');
  if(previous?.tracks.some(x=>x.locked&&!tracks.some(t=>t.id===x.id)))fail(409,'Unlock and save the track before removing it.');
  const effects=dedup(array(raw.effects,12,'effects').map(row=>{
    if(!row)invalid('effect');
    const start=number(row.start,0,seconds-.001,'effect start'),end=number(row.end,start+.001,seconds,'effect end');
    if(!Number.isSafeInteger(row.seed)||row.seed<0||row.seed>0xffffffff)invalid('effect seed');
    if(typeof row.color!=='string'||!/^#[A-Fa-f0-9]{6}$/.test(row.color))invalid('effect color');
    const keys=row.keys===undefined?undefined:array(row.keys,32,'effect keyframes').map(k=>{
      if(!k)invalid('effect keyframe');
      return {time:number(k.time,0,end-start+1e-8,'effect keyframe time'),intensity:number(k.intensity,0,1,'effect keyframe intensity'),
        opacity:number(k.opacity,0,1,'effect keyframe opacity'),easing:chosen(k.easing,easings,'effect easing')};
    }).sort((a,b)=>a.time-b.time);
    if(keys?.some((k,i)=>i&&k.time-keys[i-1].time<.001))invalid('unique effect keyframe timing');
    return {id:id(row.id,'effect ID'),effect:chosen(row.effect,effectsV2,'effect'),start,end,seed:row.seed,intensity:number(row.intensity,0,1,'effect intensity'),
      speed:number(row.speed,.1,5,'effect speed'),angle:number(row.angle,-180,180,'effect angle'),opacity:number(row.opacity,0,1,'effect opacity'),color:row.color,
      plane:chosen(row.plane,['back','front'],'effect plane'),...(keys?.length?{keys}:{})};
  }),'effect ID');
  if(tracks.flatMap(x=>x.clips).flatMap(x=>x.keys).length>1000)invalid('keyframe budget (maximum 1,000 per shot)');
  let character;
  if(raw.character!==undefined){
    const layers=new Map(composition.layers.map(l=>[l.id,l]));
    const canAttach=l=>l&&l.visible&&!['Background','Environment'].includes(l.kind);
    const c=raw.character;
    if(!c||typeof c!=='object'||Array.isArray(c))invalid('character setup');
    const attachments=array(c.attachments,31,'layer attachments').map(a=>{
      const child=layers.get(a?.child),parent=layers.get(a?.parent);
      if(!canAttach(child)||!canAttach(parent)||child.id===parent.id)invalid('attachment; choose two visible subject layers');
      if(child.identityId&&parent.identityId&&child.identityId!==parent.identityId&&child.kind!=='Object')invalid('attachment crosses character identities');
      return {child:child.id,parent:parent.id};
    });
    const parents=new Map(attachments.map(a=>[a.child,a.parent]));
    if(parents.size!==attachments.length)invalid('multiple attachment parents');
    for(const child of parents.keys()){
      const path=new Set();let layer=child;
      while(layer){if(path.has(layer))invalid('cyclic layer attachment');path.add(layer);layer=parents.get(layer);}
    }
    const poses=array(c.poses,24,'pose tracks').map(p=>{
      const target=layers.get(p?.target);
      if(!canAttach(target))invalid('pose target');
      const cues=array(p.cues,96,'pose cues').map(cue=>{
        const source=layers.get(cue?.source);
        if(!source||source.kind!==target.kind||target.identityId!==source.identityId||source.id!==target.id&&source.visible)
          invalid('pose source; use the original or a hidden layer of the same kind and identity');
        return {time:number(cue.time,0,seconds-.001,'pose cue time'),source:source.id};
      }).sort((a,b)=>a.time-b.time);
      if(!cues.length||cues.some((cue,i)=>i&&cue.time-cues[i-1].time<.001))invalid('unique pose cue timing');
      return {target:target.id,cues};
    });
    if(new Set(poses.map(p=>p.target)).size!==poses.length)invalid('duplicate pose track');
    if(poses.reduce((n,p)=>n+p.cues.length,0)>256)invalid('pose cue budget');
    function mouth(raw){
      const target=layers.get(raw?.target);
      if(!canAttach(target)||target.kind!=='Character')invalid('lip-sync target; choose a visible character mouth layer');
      const checkSource=sourceId=>{
        const source=layers.get(sourceId);
        if(!source||source.visible||source.kind!==target.kind||source.identityId!==target.identityId)invalid('lip-sync source; choose a hidden mouth image of the same kind and identity');
        return source.id;
      };
      const open=checkSource(raw.open),round=raw.round===undefined?undefined:checkSource(raw.round);
      if(round===open)invalid('distinct open and rounded mouth images');
      if(poses.some(p=>p.target===target.id))invalid('remove manual pose cues from the lip-sync mouth layer first');
      const speaker=raw.speaker===undefined?undefined:text(raw.speaker,'dialogue speaker');
      return {target:target.id,open,...(round?{round}:{}),...(speaker?{speaker}:{})};
    }
    if(c.lipSync!==undefined&&c.mouths!==undefined)invalid('conflicting lip-sync formats');
    const lipSync=c.lipSync===undefined?undefined:mouth(c.lipSync);
    const mouths=c.mouths===undefined?[]:array(c.mouths,maxMouthBindings,'mouth bindings').map(mouth);
    if(new Set(mouths.map(m=>m.target)).size!==mouths.length)invalid('duplicate mouth target');
    const used=new Set();
    const limbs=c.limbs===undefined?[]:array(c.limbs,6,'IK limbs').map(r=>{
      const upper=layers.get(r?.upper),lower=layers.get(r?.lower),tip=layers.get(r?.tip);
      const members=[upper,lower,tip];
      if(members.some(l=>!l?.visible||l.kind!=='Character')||new Set(members).size!==3||
        parents.get(lower.id)!==upper.id||parents.get(tip.id)!==lower.id)
        invalid('IK chain; attach lower to upper and tip to lower using three visible Character layers');
      if([lower,tip].some(l=>l.identityId!==upper.identityId))invalid('IK layers from different character identities');
      if(members.some(l=>used.has(l.id)||tracks.some(t=>t.target===l.id&&(t.clips.length||t.hidden))))invalid('IK joint overlap or keyframed joint');
      if(Math.hypot(lower.x-upper.x,lower.y-upper.y)<.001||Math.hypot(tip.x-lower.x,tip.y-lower.y)<.001)
        invalid('IK joint distance; set separate pivot positions in Scene Builder');
      for(const l of members)used.add(l.id);
      const keys=array(r.keys,64,'IK target keys').map(k=>({time:number(k?.time,0,seconds,'IK target time'),
        x:number(k?.x,-1,2,'IK target X'),y:number(k?.y,-1,2,'IK target Y')})).sort((a,b)=>a.time-b.time);
      if(!keys.length||keys.some((k,i)=>i&&k.time-keys[i-1].time<.001))invalid('unique IK target times');
      return {upper:upper.id,lower:lower.id,tip:tip.id,bend:chosen(r.bend,[-1,1],'IK bend direction'),keys};
    });
    for(const limb of limbs){
      let parent=parents.get(limb.upper);
      while(parent){if(used.has(parent))invalid('nested IK chains');parent=parents.get(parent);}
    }
    if(attachments.length||poses.length||lipSync||mouths.length||limbs.length)
      character={attachments,poses,...(lipSync?{lipSync}:{}),...(mouths.length?{mouths}:{}),...(limbs.length?{limbs}:{})};
  }
  return {seconds,fps:chosen(raw.fps,[24,30],'frame rate'),tracks,effects,...(character?{character}:{})};
}
export function createAnimationV2({store,creative,visualProduction,sound,publish}){
  const {get,all,run,tx}=store;
  store.exec(`
  CREATE TABLE IF NOT EXISTS animation_head_v2(
    scene_id TEXT NOT NULL REFERENCES scenes(id),shot_id TEXT NOT NULL,version INTEGER NOT NULL,
    approved_version INTEGER,signature TEXT,PRIMARY KEY(scene_id,shot_id));
  CREATE TABLE IF NOT EXISTS animation_versions_v2(
    scene_id TEXT NOT NULL REFERENCES scenes(id),shot_id TEXT NOT NULL,version INTEGER NOT NULL,doc TEXT NOT NULL,
    created INTEGER NOT NULL,PRIMARY KEY(scene_id,shot_id,version));
  `);
  const head=(scene,shot)=>get('SELECT * FROM animation_head_v2 WHERE scene_id=? AND shot_id=?',scene,shot);
  const revision=(scene,shot,v)=>get('SELECT * FROM animation_versions_v2 WHERE scene_id=? AND shot_id=? AND version=?',scene,shot,v);
  const has=(scene)=>!!get('SELECT 1 FROM animation_head_v2 WHERE scene_id=? LIMIT 1',scene);
  function context(scene,shot){
    const s=get('SELECT * FROM scenes WHERE id=?',scene),mapping=get('SELECT position FROM creative_links WHERE scene_id=?',scene);
    if(!s)fail(404,'Scene not found.');
    const doc=creative.read(s.project_id),plan=doc.approved&&mapping?doc.draft?.scenes[mapping.position]:null;
    const q=plan?.production?.shots.find(q=>q.id===shot);
    if(shot!=='scene'&&!q)fail(404,'Shot not found in an approved creative plan.');
    const art=visualProduction.read(scene,shot),sceneAudio=sound.read(scene);
    const sceneOffset=q?plan.production.shots.slice(0,plan.production.shots.indexOf(q)).reduce((n,x)=>n+x.seconds,0):0;
    const sig=hash([art.version,art.doc,art.stale,sceneAudio.version,sceneAudio.tracks,sceneOffset]);
    return {s,art,q,plan,sig,sceneAudio,sceneOffset,seconds:q?.seconds??plan?.seconds??4};
  }
  function approvedSignature(context,doc){
    const speakers=new Set(mouthBindings(doc.character).map(m=>m.speaker).filter(Boolean));
    const timing=context.sceneAudio.dialogue?.filter(c=>c.gain>0&&speakers.has(c.speaker)&&
      (context.sceneAudio.dialogueActivity?.[c.asset_id]||context.sceneAudio.dialogueMouthCues?.[c.asset_id]?.length)&&c.start<context.sceneOffset+context.seconds&&
      c.start+dialogueLength(c)>context.sceneOffset).map(c=>context.sceneAudio.dialogueMouthCues?.[c.asset_id]?.length?[c.asset_id,'phonetic']:c.asset_id);
    // Existing signatures stay intact unless this shot actually uses newly analyzed dialogue.
    return timing?.length?hash([context.sig,timing]):context.sig;
  }
  function read(scene,shot='scene'){
    const c=context(scene,shot),{art,sceneAudio,seconds,sceneOffset,q}=c,h=head(scene,shot);
    const doc=h?JSON.parse(revision(scene,shot,h.version).doc):defaultTimeline(seconds);
    const approved=!!art.version&&art.approvedVersion===art.version&&!art.stale;
    const audio={offset:sceneAudio.spec.voiceOffset,voiceGain:sceneAudio.spec.voiceGain,bedGain:sceneAudio.spec.bedGain,
      effectGain:sceneAudio.spec.effectGain,ducking:sceneAudio.spec.ducking?.36:1,mute:false};
    for(const t of sceneAudio.tracks)audio[t.slot]=t.asset_id;
    const presets={Idle:'Still',Breathing:'Breathe',Walking:'Walk (flat)',Running:'Run (flat)',Gestures:'Reach'};
    const suggestions=(q?.motions??[]).flatMap(m=>{
      const preset=presets[m.action],layer=art.doc.layers.find(l=>l.identityId===m.subjectId);
      if(!preset||!layer||!['Flat-image transformation','Layered animation','Procedural animation'].includes(m.capability))return [];
      const start=Math.max(0,m.start-m.entranceSeconds),end=Math.min(seconds,m.end+m.exitSeconds);
      if(end-start<.1)return [];
      return [{target:layer.id,name:layer.title,preset,start,end,entrance:m.entranceSeconds,exit:m.exitSeconds,
        intensity:Math.max(0,Math.min(2,m.intensity/100)),speed:m.speed,loop:m.loop}];
    });
    return {suggestions,doc,version:h?.version??0,composition:art.doc,visualVersion:art.version,artApproved:approved,approvedVersion:h?.approved_version??null,sceneOffset,stale:!!h?.approved_version&&(
      h.approved_version!==h.version||!approved||h.signature!==approvedSignature(c,doc)||doc.seconds!==seconds),audio,sound:sceneAudio,
      history:all('SELECT version,created FROM animation_versions_v2 WHERE scene_id=? AND shot_id=? ORDER BY version DESC LIMIT 30',scene,shot).map(v=>({...v,approved:v.version===h?.approved_version}))};
  }
  function save(scene,shot,body){
    const before=read(scene,shot),c=context(scene,shot);
    if(body.version!==before.version||body.visualVersion!==before.visualVersion)fail(409,'Animation or artwork changed. Reload before saving.');
    if(!before.visualVersion)fail(409,'Save layered artwork before editing V2 motion.');
    if(body.op==='approve'){
      if(!before.artApproved||!before.version)fail(409,'Approve current artwork and save the timeline first.');
      validateAnimationV2(before.doc,c.seconds,before.composition);
      if(c.sceneAudio.dialogue?.some(clip=>clip.start+dialogueLength(clip)>(c.plan?.seconds??c.seconds)+.01))
        fail(409,'A dialogue clip extends past the end of this scene. Shorten it or move it earlier in Voice & Audio.');
      const unlinked=mouthBindings(before.doc.character).find(m=>!hasMouthTiming(c.sceneAudio,m.speaker));
      if(unlinked)fail(409,'Lip sync needs speech timing for '+(unlinked.speaker??'local narration')+'. Generate speech, analyze the imported recording, or unlink that mouth.');
      if(!inspectAnimation(before.composition,before.doc).some(x=>x.visible>0))fail(409,'All artwork is hidden or outside the frame.');
      if(body.confirm!==true)fail(400,'Confirm the visual and timing review before approving.');
      run('UPDATE animation_head_v2 SET approved_version=?,signature=? WHERE scene_id=? AND shot_id=?',before.version,approvedSignature(c,before.doc),scene,shot);
      publish();return read(scene,shot);
    }
    if(!['save','restore'].includes(body.op))invalid('animation action');
    const past=body.op==='restore'?revision(scene,shot,body.restoreVersion??-1):null;
    if(body.op==='restore'&&!past)fail(404,'Animation version not found.');
    const doc=validateAnimationV2(past?JSON.parse(past.doc):body.doc,c.seconds,before.composition,before.doc);
    const version=before.version+1;
    tx(()=>{
      run('INSERT INTO animation_versions_v2 VALUES (?,?,?,?,?)',scene,shot,version,JSON.stringify(doc),Date.now());
      run(`INSERT INTO animation_head_v2 VALUES (?,?,?,NULL,NULL) ON CONFLICT(scene_id,shot_id) DO UPDATE SET version=excluded.version`,scene,shot,version);
    });
    publish();return read(scene,shot);
  }
  function intervals(scene,requireApproval=true){
    if(!has(scene))return null;
    const allHeads=all('SELECT shot_id FROM animation_head_v2 WHERE scene_id=?',scene);
    const {plan}=context(scene,'scene');
    const shots=plan?.production?.shots??[];
    const selected=shots.some(q=>allHeads.some(r=>r.shot_id===q.id))?shots.map(q=>q.id):['scene'];
    return selected.map(shot=>{
      const saved=read(scene,shot);
      if(!saved.version||(requireApproval&&(saved.stale||saved.approvedVersion!==saved.version)))
        fail(409,'Review and approve the current V2 animation for every shot before exporting.');
      return {doc:saved.doc,composition:saved.composition};
    });
  }
  function ready(scene){try{return !!intervals(scene);}catch(e){if(e instanceof CreativeError)return false;throw e;}}
  return {read,save,has,intervals,ready};
}
