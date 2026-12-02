import {useEffect,useRef,useState} from 'react';
import {request} from './api.ts';
import {useDialoguePlayback} from './dialogue-playback.ts';
import {RigEditor} from './rig-editor.tsx';
import {LayeredWalk} from './layered-walk.tsx';
import {Progress} from './progress.tsx';
import {animationAssetIds,applyPreset,boundaries,cameraPreset,cameraPresets,clamp,defaultClip,defaultKey,drawAnimationV2,easings,effectLookAt,effectsV2,inspectAnimation,maxMouthBindings,mouthBindings,neutral,presetsV2,transformsAt} from '../shared/animation-v2.ts';
import type {AnimationRecord,AnimationSpec,CharacterSetup,Clip,Effect,Keyframe,LipSync,Track,Transform} from '../shared/animation-v2.ts';
import {frameSize} from '../shared/visual-production.ts';
import {audioSourceTime,dialogueCaptions,duckByVoice,timedDialogueSpeakers,hasMouthTiming,sceneCaptions,voiceBusGain} from '../shared/sound.ts';
import type {SceneSound,Slot} from '../shared/sound.ts';
import {drawEffects} from '../shared/draw-effects.ts';
const src=(id:string)=>'/api/assets/'+encodeURIComponent(id);
const fmt=(n:number)=>Math.round(n*100)/100;
const exception=(e:unknown)=>e instanceof Error?e.message:'Animation action failed.';
const propNames=['x','y','scale','rotation','opacity','anchorX','anchorY'] as const;
const propLabels=['Offset X','Offset Y','Scale','Rotation','Opacity','Anchor offset X','Anchor offset Y'];
const freshEffect=(effect:Effect['effect'],seconds:number):Effect=>({id:crypto.randomUUID(),effect,start:0,end:seconds,seed:161,intensity:.45,speed:1,angle:25,opacity:.68,color:'#b5cffa',plane:'front'});
const blankAudio:AnimationRecord['audio']={offset:0,voiceGain:.62,bedGain:.27,effectGain:.11,ducking:1,mute:false};
type View='motion'|'character'|'effects'|'motion-preview'|'approve';
export function AnimationV2Editor({sceneId,shot,format,view,visible,audioVersion,artMarker,refresh,open,previewVideo,renderPreview,renderBusy,invalidatePreview}:{
  sceneId:string;shot:string;format:string;view:View;visible:boolean;audioVersion:string;artMarker:string;
  refresh:()=>void;open:(tab:View)=>void;previewVideo?:string;renderPreview?:()=>void;renderBusy?:boolean;invalidatePreview?:()=>void;
}){
  const path='/scenes/'+sceneId+'/animation-v2',query='?shot='+encodeURIComponent(shot);
  const [record,setRecord]=useState<(AnimationRecord&{sound?:SceneSound})|null>(null),[doc,setDoc]=useState<AnimationSpec|null>(null);
  const syncDialogue=useDialoguePlayback(record?.sound,visible);
  const [past,setPast]=useState<AnimationSpec[]>([]),[future,setFuture]=useState<AnimationSpec[]>([]);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[pending,setPending]=useState(''),[selected,setSelected]=useState('');
  const [clipId,setClipId]=useState(''),[keyId,setKeyId]=useState(''),[time,setTime]=useState(0),[playing,setPlaying]=useState(false),[loop,setLoop]=useState(false);
  const [decoded,setDecoded]=useState(0),[loading,setLoading]=useState(false),[zoom,setZoom]=useState(1),[snap,setSnap]=useState(true),[showOriginal,setShowOriginal]=useState(false);
  const [solo,setSolo]=useState(false),[audioOn,setAudioOn]=useState(false),[confirm,setConfirm]=useState(false),[remove,setRemove]=useState(false);
  const [subject,setSubject]=useState('');
  const [cameraChoice,setCameraChoice]=useState<typeof cameraPresets[number]>('Push in');
  const [cameraConfirm,setCameraConfirm]=useState(false);
  const [preset,setPreset]=useState<typeof presetsV2[number]>('Slide');
  const canvas=useRef<HTMLCanvasElement>(null),clock=useRef(0),images=useRef(new Map<string,HTMLImageElement>());
  const voice=useRef<HTMLAudioElement>(null),bed=useRef<HTMLAudioElement>(null),fx=useRef<HTMLAudioElement>(null);
  const pointer=useRef<{id:string;x:number;y:number;at:number;base:Transform}|null>(null);
  const movingClip=useRef<{track:string;clip:string}|null>(null);
  const dirty=!!record&&JSON.stringify(doc)!==JSON.stringify(record.doc), result=record?.audio??blankAudio;
  const track=doc?.tracks.find(t=>t.id===selected),clip=track?.clips.find(c=>c.id===clipId)??track?.clips[0];
  const key=clip?.keys.find(x=>x.id===keyId)??clip?.keys[0];
  const fps=doc?.fps??30,seconds=doc?.seconds??1, lastFrame=Math.max(0,Math.round(seconds*fps)-1);
  const frame=Math.max(0,Math.min(lastFrame,Math.floor(time*fps+.000001)));
  const fullSize=frameSize(format),w=Math.round(fullSize[0]*.75),h=Math.round(fullSize[1]*.75);
  const moveClock=(q:number)=>{const n=clamp(q,0,lastFrame/fps);clock.current=n;setTime(n);};
  const sync=async(initial=false)=>{
    setPending(initial?'Loading layered animation':'Checking artwork and audio versions');setError('');
    try{
      const r=await request<AnimationRecord&{sound?:SceneSound}>(path+query);
      if(record&&(record.version!==r.version||record.visualVersion!==r.visualVersion||record.sceneOffset!==r.sceneOffset||
        record.sound?.version!==r.sound?.version||JSON.stringify(record.sound?.dialogueMouthCues)!==JSON.stringify(r.sound?.dialogueMouthCues)||
        JSON.stringify(record.sound?.dialogueActivity)!==JSON.stringify(r.sound?.dialogueActivity)||r.stale))invalidatePreview?.();
      setRecord(r);setDoc(current=>initial||JSON.stringify(current)===JSON.stringify(record?.doc)?r.doc:current);
    }
    catch(e){setError(exception(e));}
    finally{setPending('');}
  };
  useEffect(()=>{if(visible&&!record)void sync(true);},[visible,sceneId,shot]);
  useEffect(()=>{if(visible&&record)void sync();},[visible,audioVersion,artMarker]);
  useEffect(()=>{if(!visible){setPlaying(false);pointer.current=null;}},[visible]);
  const mouths=mouthBindings(doc?.character);
  const assetKey=record?animationAssetIds(record.composition,doc).join(','):'';
  useEffect(()=>{
    if(!visible||!assetKey)return;
    let live=true;const ids=assetKey.split(',');
    for(const id of images.current.keys())if(!ids.includes(id))images.current.delete(id);
    const tasks=ids.filter(id=>!images.current.has(id));
    if(!tasks.length)return;
    setLoading(true);
    Promise.all(tasks.map(id=>new Promise<void>((ok,fail)=>{
      const im=new Image();im.onload=()=>{if(live)images.current.set(id,im);ok();};im.onerror=()=>fail(Error('A required layer image is unavailable.'));im.src=src(id);
    }))).catch(e=>{if(live)setError(exception(e));}).finally(()=>{if(live){setLoading(false);setDecoded(x=>x+1);}});
    return()=>{live=false;};
  },[visible,assetKey]);
  useEffect(()=>{
    if(!visible||!playing)return;
    let base=performance.now(),at=clock.current,raf=0;
    const step=(now:number)=>{
      let q=at+(now-base)/1000;
      if(q>=seconds){
        if(!loop){moveClock(lastFrame/fps);setPlaying(false);return;}
        q%=seconds;at=q;base=now;
      }
      clock.current=q;setTime(q);raf=requestAnimationFrame(step);
    };
    raf=requestAnimationFrame(step);return()=>cancelAnimationFrame(raf);
  },[playing,loop,fps,seconds,visible]);
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d'),palette=record?.composition;
    if(!ctx||!doc||!palette||!visible)return;
    drawAnimationV2(ctx,palette,showOriginal?{...doc,tracks:[],effects:[],character:undefined}:doc,images.current,w,h,frame/fps,solo?track?.target:undefined,{sound:record.sound,time:frame/fps+record.sceneOffset});
    drawEffects(ctx,w,h,record.sound,frame/fps+record.sceneOffset);
  },[record,doc,decoded,frame,fps,w,h,visible,showOriginal,solo,track?.target]);
  useEffect(()=>{
    const sceneTime=time+(record?.sceneOffset??0),sound=record?.sound;
    const voiceSource=sound?.tracks.find(t=>t.slot==='voice');
    const duration=voice.current?.duration;
    const known=voiceSource&&voiceSource.duration===null&&Number.isFinite(duration)?{...voiceSource,duration:duration!}:voiceSource;
    const apply=(player:HTMLAudioElement|null,slot:Slot,gain:number)=>{
      if(!player)return;
      const q=sound?audioSourceTime(sound.spec,slot,sceneTime,Number.isFinite(player.duration)?player.duration:undefined):null;
      if(!visible||!playing||!audioOn||q===null){player.pause();return;}
      if(player.readyState>=1&&Math.abs(player.currentTime-q)>.15)player.currentTime=q;
      player.volume=clamp(gain);if(player.paused)void player.play().catch(()=>{});
    };
    syncDialogue(sceneTime,playing&&audioOn);
    apply(voice.current,'voice',sound?voiceBusGain(sound):result.voiceGain);
    apply(bed.current,'bed',result.bedGain*(sound?duckByVoice(sound.spec,known,sceneTime):1));
    apply(fx.current,'effect',result.effectGain);
  },[result,time,playing,audioOn,visible,record?.sceneOffset,record?.sound]);
  function edit(value:AnimationSpec){
    if(!doc)return;invalidatePreview?.();setPast(v=>[...v.slice(-29),doc]);setFuture([]);setDoc(value);setMessage('');setConfirm(false);setCameraConfirm(false);
  }
  const editTrack=(p:Partial<Track>)=>doc&&track&&edit({...doc,tracks:doc.tracks.map(r=>r.id===track.id?{...r,...p}:r)});
  const editClip=(p:Partial<Clip>)=>track&&clip&&editTrack({clips:track.clips.map(c=>c.id===clip.id?{...c,...p}:c)});
  const editKey=(p:Partial<Keyframe>)=>clip&&key&&editClip({keys:clip.keys.map(k=>k.id===key.id?{...k,...p}:k).sort((a,b)=>a.time-b.time)});
  const capTime=(q:number)=>snap?Math.round(q*fps)/fps:Math.round(q*1000)/1000;
  function seekKey(p?:Partial<Transform>){
    if(!clip||!track||track.locked)return;
    const t=clamp(capTime(clock.current-clip.start),0,clip.end-clip.start);
    const here=clip.keys.find(k=>Math.abs(t-k.time)<.001),tween={...transformsAt(clip,clock.current),...p};
    const next=here?{...here,transform:tween}:defaultKey(t,tween);
    editClip({keys:[...clip.keys.filter(k=>k.id!==next.id),next].sort((a,b)=>a.time-b.time)});setKeyId(next.id);
  }
  async function save(op:'save'|'approve'|'restore',extras:Record<string,unknown>={}){
    if(!record||!doc||pending)return;
    setPending(op==='approve'?'Checking and approving shot':'Saving animation version');setError('');
    try{
      const r=await request<AnimationRecord&{sound?:SceneSound}>(path,{op,shot,doc,version:record.version,visualVersion:record.visualVersion,...extras});
      if(op!=='approve'||record.sound?.version!==r.sound?.version||record.sceneOffset!==r.sceneOffset)invalidatePreview?.();
      setRecord(r);setDoc(r.doc);setConfirm(false);setMessage(op==='approve'?'Animation approved.':'Animation saved.');refresh();
    }catch(e){setError(exception(e));}finally{setPending('');}
  }
  const startTrack=(target:string,name:string)=>{
    if(!doc)return;
    const t={id:crypto.randomUUID(),target,name,hidden:false,locked:false,clips:[defaultClip(seconds)]};
    edit({...doc,tracks:[...doc.tracks,t]});setSelected(t.id);setClipId(t.clips[0]!.id);setKeyId('');
  };
  function split(){
    if(!clip||!track)return;
    if(clip.loop||clip.speed!==1||clip.intensity!==1){setError('Set Speed and Intensity to 1 and disable looping before splitting this clip.');return;}
    const at=capTime(time),offset=at-clip.start;
    if(offset<1/fps||clip.end-at<1/fps)return;
    const maxA=offset,maxB=clip.end-at, midpoint=transformsAt(clip,at);
    const a={...clip,end:at,entrance:Math.min(clip.entrance,maxA),exit:0,keys:[...clip.keys.filter(k=>k.time<offset),defaultKey(offset,midpoint)]};
    const b={...clip,id:crypto.randomUUID(),start:at,entrance:0,exit:Math.min(clip.exit,maxB),keys:[defaultKey(0,midpoint),
      ...clip.keys.filter(k=>k.time>offset).map(k=>({...k,id:crypto.randomUUID(),time:k.time-offset}))]};
    editTrack({clips:[...track.clips.filter(c=>c.id!==clip.id),a,b].sort((a,b)=>a.start-b.start)});
  }
  const inspection=record&&doc&&(view==='approve'||view==='motion-preview')?inspectAnimation(record.composition,doc,w/h):[];
  if(!record||!doc)return <section className="panel form" aria-label="Layered motion editor">{error?<p role="alert">{error}</p>:<Progress label={pending||'Loading animation'}/>}
    {error&&<button onClick={()=>void sync(true)}>Retry loading</button>}</section>;
  const options=[...record.composition.layers.map(l=>({id:l.id,name:l.title})),{id:'camera',name:'2D Camera'}];
  const cameraTrack=doc.tracks.find(t=>t.target==='camera');
  const cameraClip=cameraTrack?.clips.find(c=>c.id===clipId)??cameraTrack?.clips[0];
  function applyCamera(){
    if(!doc||cameraTrack?.locked)return;
    const current=cameraClip??defaultClip(doc.seconds);
    const next={...current,keys:cameraPreset(cameraChoice,current.end-current.start)};
    const target=cameraTrack
      ?{...cameraTrack,clips:cameraClip?cameraTrack.clips.map(c=>c.id===cameraClip.id?next:c):[next]}
      :{id:crypto.randomUUID(),target:'camera',name:'2D Camera',hidden:false,locked:false,clips:[next]};
    edit({...doc,tracks:[...doc.tracks.filter(t=>t.id!==target.id),target]});
    setSelected(target.id);setClipId(current.id);setKeyId('');
  }
  const setup:CharacterSetup=doc.character??{attachments:[],poses:[]};
  const actorLayers=record.composition.layers.filter(l=>l.visible&&!['Background','Environment'].includes(l.kind));
  const actor=actorLayers.find(x=>x.id===(subject||track?.target))??actorLayers[0];
  const parent=setup.attachments.find(a=>a.child===actor?.id)?.parent??'';
  const cues=setup.poses.find(p=>p.target===actor?.id)?.cues??[];
  const mouthSources=actor?.kind==='Character'?record.composition.layers.filter(l=>!l.visible&&l.kind===actor.kind&&l.identityId===actor.identityId):[];
  const recordedVoice=record.sound?.tracks.find(t=>t.slot==='voice');
  const speakers=timedDialogueSpeakers(record.sound);
  const lip=mouths.find(m=>m.target===actor?.id);
  const missingTiming=mouths.filter(m=>!hasMouthTiming(record.sound,m.speaker));
  const changeMouth=(next?:LipSync)=>{
    const result=mouths.filter(m=>m.target!==actor?.id);
    if(next)result.push(next);
    edit({...doc,character:{...setup,lipSync:undefined,mouths:result}});
  };
  const captionCount=record.sound?[...sceneCaptions(record.sound.spec,recordedVoice),...dialogueCaptions(record.sound)].filter(c=>
    c.end>record.sceneOffset&&c.start<record.sceneOffset+seconds).length:0;
  const candidates=actorLayers.filter(l=>{
    if(!actor||l.id===actor.id||l.identityId&&actor.identityId&&l.identityId!==actor.identityId&&actor.kind!=='Object')return false;
    let node:string|undefined=l.id;
    while(node){if(node===actor.id)return false;node=setup.attachments.find(a=>a.child===node)?.parent;}
    return true;
  });
  const editCues=(next:typeof cues)=>{
    if(actor)edit({...doc,character:{...setup,poses:[...setup.poses.filter(p=>p.target!==actor.id),...(next.length?[{target:actor.id,cues:next}]:[])]}});
  };
  return <section className="panel form av2" aria-label={view==='approve'?'Animation review':'Layered motion editor'} onKeyDown={e=>{
    if(!['INPUT','SELECT','TEXTAREA','BUTTON'].includes((e.target as HTMLElement).tagName)&&e.key===' '){e.preventDefault();setPlaying(x=>!x);}
  }}>
    <div className="line"><h2>{view==='character'?'Layered character and object motion':view==='effects'?'Camera & Effects':view==='motion-preview'?'Layered Scene Preview':view==='approve'?'Review & Approval':'Layered Motion Editor'}</h2>
      <small>{record.version?'Version '+record.version:'New timeline'} · {dirty?'Unsaved draft':record.stale?'Needs reapproval':record.approvedVersion?'Approved':'Draft'}</small></div>
    {!record.artApproved&&<p className="muted">You can plan motion now. Approval requires current artwork approval for this shot.</p>}
    {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{(pending||loading)&&<Progress label={pending||'Loading layer artwork'}/>}
    {view==='character'&&<p>Animate separate body parts with layer attachments, or switch among prepared pose and expression images. Flat Walk and Run are stylized whole-image presets. Use Two-joint rig for target-based posing of a prepared arm or leg. It does not generate artwork or deform meshes.</p>}
    <div className="v2-canvas-wrap"><canvas ref={canvas} width={w} height={h} aria-label="Animation V2 canvas" className={view==='motion'||view==='character'?'edit':''}
      onPointerDown={e=>{
        if(!track||track.target==='camera'||track.locked||!clip||playing||!['motion','character'].includes(view))return;
        if(clock.current<clip.start||clock.current>clip.end)return;
        e.currentTarget.setPointerCapture(e.pointerId);pointer.current={id:track.id,x:e.clientX,y:e.clientY,at:clock.current,base:transformsAt(clip,clock.current)};
      }} onPointerUp={e=>{
        const p=pointer.current;pointer.current=null;
        if(!p||p.id!==track?.id)return;
        const rect=e.currentTarget.getBoundingClientRect();
        seekKey({x:clamp(p.base.x+(e.clientX-p.x)/rect.width,-2,2),y:clamp(p.base.y+(e.clientY-p.y)/rect.height,-2,2)});
      }} onPointerCancel={()=>{pointer.current=null;}}/></div>
    <div className="inline">
      <button onClick={()=>{if(frame>=lastFrame&&!playing)moveClock(0);setPlaying(!playing);}}>{playing?'Pause':'Play'}</button>
      <button onClick={()=>{setPlaying(false);moveClock(0);}}>Stop</button>
      <button onClick={()=>{setPlaying(false);moveClock((frame-1)/fps);}}>Previous frame</button><button onClick={()=>{setPlaying(false);moveClock((frame+1)/fps);}}>Next frame</button>
      <button onClick={()=>moveClock(0)}>Jump to start</button><button onClick={()=>moveClock(lastFrame/fps)}>Jump to end</button>
      <button onClick={()=>void canvas.current?.requestFullscreen?.().catch(()=>{})}>Full screen</button>
      <label className="checkline"><input type="checkbox" checked={loop} onChange={e=>setLoop(e.target.checked)}/> Loop playback</label>
      <label className="checkline"><input type="checkbox" checked={audioOn} onChange={e=>setAudioOn(e.target.checked)}/> Preview scene audio</label>
      <label className="checkline"><input type="checkbox" checked={showOriginal} onChange={e=>setShowOriginal(e.target.checked)}/> Before motion</label>
    </div>
    <label>Playhead ({frame+1}/{lastFrame+1} frames)<input type="range" min={0} max={lastFrame} step={1} value={frame} onChange={e=>{setPlaying(false);moveClock(Number(e.target.value)/fps);}}/></label>
    <div hidden>{result.voice&&<audio ref={voice} src={src(result.voice)} preload={audioOn?'metadata':'none'}/>}
      {result.bed&&<audio ref={bed} src={src(result.bed)} preload={audioOn?'metadata':'none'}/>}
      {result.effect&&<audio ref={fx} src={src(result.effect)} preload={audioOn?'metadata':'none'}/>}</div>
    {view==='character'&&<RigEditor doc={doc} art={record.composition} time={frame/fps} apply={edit}/>}
    {view==='character'&&<LayeredWalk doc={doc} art={record.composition} apply={edit}/>}
    {view==='character'&&<fieldset className="form"><legend>Layer attachments and pose changes</legend>
      {!actor?<p>Add a visible character, prop, or other subject layer in Scene Builder first.</p>:<>
        <label>Character or object layer<select aria-label="Character or object layer" value={actor.id} onChange={e=>setSubject(e.target.value)}>{actorLayers.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        <label>Attach to parent layer<select aria-label="Attach to parent layer" value={parent} onChange={e=>edit({...doc,character:{...setup,attachments:[...setup.attachments.filter(a=>a.child!==actor.id),...(e.target.value?[{child:actor.id,parent:e.target.value}]:[])]}})}>
          <option value="">Independent layer</option>{candidates.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        <p className="muted">Set the parent’s pivot in Scene Builder. Its motion carries attached layers along, and each part can still have independent keyframes.</p>
        <label>Set pose at frame {frame+1}<select value="" disabled={lip?.target===actor.id} onChange={e=>{
          if(!e.target.value)return;const t=frame/fps;
          editCues([...cues.filter(c=>Math.abs(c.time-t)>=.001),{time:t,source:e.target.value}].sort((a,b)=>a.time-b.time));
        }}><option value="" disabled>Choose a prepared pose image</option><option value={actor.id}>Original artwork</option>
          {record.composition.layers.filter(l=>!l.visible&&l.kind===actor.kind&&l.identityId===actor.identityId).map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        <p className="muted">Add pose, blink, or expression artwork as hidden layers of the same kind and identity. The cue swaps the image, not the subject’s timing or transform.</p>
        {cues.map(c=><div className="inline" key={c.time}><button onClick={()=>moveClock(c.time)}>{fmt(c.time)}s · {record.composition.layers.find(l=>l.id===c.source)?.title??'Missing pose artwork'}</button>
          <button onClick={()=>editCues(cues.filter(x=>x.time!==c.time))} aria-label={'Remove pose change at '+fmt(c.time)+' seconds'}>Remove pose cue</button></div>)}
        {actor.kind==='Character'&&<details className="soft-details"><summary>Prepared mouth lip sync</summary>
          <p className="muted">Select each visible closed-mouth layer, choose a hidden image, and assign its speech source. {mouths.length} of {maxMouthBindings} mouths linked. For imported files, choose Analyze speech sounds or the separate volume-based Analyze mouth movement in Voice & Audio.</p>
          {!hasMouthTiming(record.sound)&&!speakers.length&&<p>No speech timing is available for this scene.</p>}
          <label>Open-mouth image<select aria-label="Open-mouth image" value={lip?.open??''} disabled={!!cues.length||(!lip&&mouths.length>=maxMouthBindings)}
            onChange={e=>changeMouth(e.target.value?{target:actor.id,open:e.target.value,...(lip?.speaker?{speaker:lip.speaker}:{}),...(lip?.round&&lip.round!==e.target.value?{round:lip.round}:{})}:undefined)}>
            <option value="">Off</option>{mouthSources.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
          {lip&&<label>Lip-sync source<select aria-label="Lip-sync source" value={lip.speaker??''} onChange={e=>changeMouth({...lip,speaker:e.target.value||undefined})}>
            <option value="">Local narration</option>
            {lip.speaker&&!speakers.includes(lip.speaker)&&<option value={lip.speaker}>{lip.speaker} · timing unavailable</option>}
            {speakers.map(name=><option key={name} value={name}>{name}</option>)}
          </select></label>}
          {lip&&<label>Rounded-mouth image<select value={lip.round??''} onChange={e=>changeMouth({...lip,round:e.target.value||undefined})}>
            <option value="">Use open-mouth image</option>{mouthSources.filter(l=>l.id!==lip.open).map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>}
        </details>}
      </>}
    </fieldset>}
    {view!=='approve'&&view!=='motion-preview'&&<>
      <div className="inline">
        <label>Add track<select value="" onChange={e=>{const x=options.find(x=>x.id===e.target.value);if(x)startTrack(x.id,x.name);}}><option value="" disabled>Choose layer or camera</option>
          {options.filter(x=>!doc.tracks.some(t=>t.target===x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        {!!record.suggestions.length&&<button onClick={()=>{
          const seen=new Set(doc.tracks.map(x=>x.target));
          const next=record.suggestions.filter(s=>{if(seen.has(s.target))return false;seen.add(s.target);return true;}).map(s=>{
            const base=defaultClip(s.end-s.start);
            const clip={...base,start:s.start,end:s.end,intro:s.entrance>0?'Fade' as const:'Hold' as const,outro:s.exit>0?'Fade' as const:'Hold' as const,
              entrance:s.entrance,exit:s.exit,speed:s.speed,intensity:s.intensity,loop:s.loop,keys:applyPreset(s.preset,s.end-s.start)};
            return {id:crypto.randomUUID(),target:s.target,name:s.name,hidden:false,locked:false,clips:[clip]};
          });
          if(next.length){edit({...doc,tracks:[...doc.tracks,...next]});setMessage('Applied compatible planned motion to new tracks. Existing tracks were kept.');}
          else setMessage('Matching layers already have tracks.');
        }}>Apply planned motion locally</button>}
        <label>Frame rate<select value={doc.fps} onChange={e=>edit({...doc,fps:Number(e.target.value) as 24|30})}><option>24</option><option>30</option></select></label>
        <button onClick={()=>setZoom(x=>Math.max(1,x-1))}>Zoom out</button><button onClick={()=>setZoom(x=>Math.min(6,x+1))}>Zoom in</button><button onClick={()=>setZoom(1)}>Fit timeline</button>
        <label className="checkline"><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Snap to frame</label>
        <label className="checkline"><input type="checkbox" checked={solo} disabled={!track} onChange={e=>setSolo(e.target.checked)}/> Solo selected layer</label>
      </div>
      <div className="av2-track-scroll" aria-label="Animation tracks"><div style={{width:(zoom*100)+'%',minWidth:280}}>
        {doc.tracks.map(t=><div className="av2-track" key={t.id}>
          <button onClick={()=>{setSelected(t.id);setClipId(t.clips[0]?.id??'');setKeyId('');}} aria-pressed={selected===t.id}>{t.name}{t.hidden?' · hidden':''}</button>
          <div className="av2-track-bar" onDragOver={e=>{if(movingClip.current?.track===t.id&&!t.locked)e.preventDefault();}}
            onDrop={e=>{
              const target=movingClip.current;movingClip.current=null;if(!target||target.track!==t.id||t.locked)return;e.preventDefault();
              const c=t.clips.find(x=>x.id===target.clip);if(!c)return;
              const box=e.currentTarget.getBoundingClientRect(),start=clamp(capTime((e.clientX-box.left)/box.width*seconds),0,seconds-(c.end-c.start));
              edit({...doc,tracks:doc.tracks.map(x=>x.id===t.id?{...x,clips:x.clips.map(z=>z.id===c.id?{...z,start,end:start+c.end-c.start}:z)}:x)});
            }}>
            <span className="av2-playhead" style={{left:(time/seconds*100)+'%'}}/>
            {t.clips.map((c,i)=><button className="av2-clip" key={c.id} style={{left:(c.start/seconds*100)+'%',width:((c.end-c.start)/seconds*100)+'%'}}
              draggable={!t.locked} onDragStart={e=>{movingClip.current={track:t.id,clip:c.id};e.dataTransfer.setData('text/plain',c.id);}} onDragEnd={()=>{movingClip.current=null;}}
              onClick={()=>{setSelected(t.id);setClipId(c.id);setKeyId('');moveClock(c.start);}} aria-pressed={clip?.id===c.id}>
                {i+1} · {fmt(c.start)}–{fmt(c.end)}s {c.keys.length>1?' · '+c.keys.length+' keys':''}</button>)}
          </div>
        </div>)}
      </div></div>
      {track&&<fieldset className="form"><legend>{track.name} track</legend>
        <div className="inline"><button onClick={()=>editTrack({locked:!track.locked})}>{track.locked?'Unlock track':'Lock track'}</button>
          <button disabled={track.locked} onClick={()=>editTrack({hidden:!track.hidden})}>{track.hidden?'Show track':'Hide track'}</button>
          <button disabled={track.locked} onClick={()=>setRemove(true)}>Remove track</button>
          {remove&&<><button onClick={()=>{edit({...doc,tracks:doc.tracks.filter(x=>x.id!==track.id)});setRemove(false);}}>Confirm remove track</button><button onClick={()=>setRemove(false)}>Keep track</button></>}
          <button disabled={track.locked||time>=seconds-1/fps} onClick={()=>{
            const base=defaultClip(seconds);const next={...base,start:capTime(time),end:Math.min(seconds,capTime(time)+1)};
            editTrack({clips:[...track.clips,next]});setClipId(next.id);setKeyId('');
          }}>Add clip at playhead</button></div>
        {clip&&<fieldset disabled={track.locked} className="form"><legend>Clip properties</legend>
          <div className="v2-values">
            {([['start','Start time'],['end','End time'],['entrance','Entrance duration'],['exit','Exit duration'],['intensity','Intensity'],['speed','Speed']] as const).map(([k,label])=>
              <label key={k}>{label}<input type="number" step={k==='intensity'||k==='speed'?.05:.01} value={fmt(clip[k])} onChange={e=>{if(e.target.value)editClip({[k]:Number(e.target.value)});}}/></label>)}
            {(['intro','outro'] as const).map(k=><label key={k}>{k==='intro'?'Entrance':'Exit'}<select value={clip[k]} onChange={e=>editClip({[k]:e.target.value})}>{boundaries.map(b=><option key={b}>{b}</option>)}</select></label>)}
            <label className="checkline"><input type="checkbox" checked={clip.loop} onChange={e=>editClip({loop:e.target.checked})}/> Loop keyframes</label>
          </div>
          <div className="inline"><label>Motion preset<select value={preset} onChange={e=>setPreset(e.target.value as typeof preset)}>{presetsV2.map(p=><option key={p}>{p}</option>)}</select></label>
            <button onClick={()=>{const keys=applyPreset(preset,clip.end-clip.start);editClip({keys});setKeyId(keys[0]!.id);}}>Apply preset</button>
            <button onClick={()=>seekKey()}>Add or update keyframe</button><button onClick={split}>Split clip at playhead</button>
            <button onClick={()=>{const duration=clip.end-clip.start;if(clip.end+duration>seconds){setError('No room after this clip. Trim or move it, then retry.');return;}
              const copy={...structuredClone(clip),id:crypto.randomUUID(),start:clip.end,end:clip.end+duration};editTrack({clips:[...track.clips,copy]});setClipId(copy.id);setKeyId('');}}>Duplicate clip</button>
            <button onClick={()=>editTrack({clips:track.clips.filter(c=>c.id!==clip.id)})}>Remove clip</button></div>
          <p className="muted">For a motion path, scrub to a frame, select a subject, and drag on the canvas to add or update its position keyframe. Lock or hide tracks independently.</p>
          <div className="inline">{clip.keys.map(k=><button key={k.id} aria-pressed={key?.id===k.id} onClick={()=>{setKeyId(k.id);moveClock(clip.start+k.time);}}>{fmt(k.time)}s key</button>)}</div>
          {key&&<><div className="v2-values"><label>Keyframe time<input type="number" min={0} step={.01} value={fmt(key.time)} onChange={e=>{if(e.target.value)editKey({time:Number(e.target.value)});}}/></label>
            <label>Easing<select value={key.easing} onChange={e=>editKey({easing:e.target.value as Keyframe['easing']})}>{easings.map(x=><option key={x}>{x}</option>)}</select></label>
            {propNames.map((k,i)=><label key={k}>{propLabels[i]}<input type="number" step={k==='rotation'?1:.01} value={fmt(key.transform[k])}
              onChange={e=>{if(e.target.value)editKey({transform:{...key.transform,[k]:Number(e.target.value)}});}}/></label>)}
            <label className="checkline"><input type="checkbox" checked={key.transform.visible} onChange={e=>editKey({transform:{...key.transform,visible:e.target.checked}})}/> Visible at keyframe</label></div>
            <button disabled={clip.keys.length<2} onClick={()=>editClip({keys:clip.keys.filter(k=>k.id!==key.id)})}>Delete keyframe</button></>}
        </fieldset>}
      </fieldset>}
      {view==='effects'&&<fieldset className="form"><legend>Keyframed 2D camera and deterministic effects</legend>
        <p>Use the 2D Camera track for pan, tilt-like framing, zoom, rotation and layer-depth parallax. No 3D movement or optical focus is simulated.</p>
        <div className="inline"><label>Camera preset<select value={cameraChoice} onChange={e=>{setCameraChoice(e.target.value as typeof cameraChoice);setCameraConfirm(false);}}>
          {cameraPresets.map(p=><option key={p}>{p}</option>)}</select></label>
          <button disabled={cameraTrack?.locked} onClick={()=>cameraClip?setCameraConfirm(true):applyCamera()}>Apply camera preset</button>
          {cameraConfirm&&<><small>Replace the camera clip’s keyframes? Undo remains available.</small><button onClick={applyCamera}>Replace camera keyframes</button><button onClick={()=>setCameraConfirm(false)}>Keep current keys</button></>}</div>
        <label>Add effect track<select value="" onChange={e=>edit({...doc,effects:[...doc.effects,freshEffect(e.target.value as Effect['effect'],seconds)]})}><option disabled value="">Choose effect</option>{effectsV2.map(x=><option key={x}>{x}</option>)}</select></label>
        {doc.effects.map(effect=>{
          const set=(p:Partial<Effect>)=>edit({...doc,effects:doc.effects.map(x=>x.id===effect.id?{...x,...p}:x)});
          return <details key={effect.id} className="soft-details"><summary>{effect.effect} · {fmt(effect.start)}–{fmt(effect.end)}s</summary><div className="v2-values">
            {(['start','end','seed','intensity','speed','angle','opacity'] as const).map(k=><label key={k}>{k}<input type="number" step={k==='seed'?1:.01} value={effect[k]} onChange={e=>{if(e.target.value)set({[k]:Number(e.target.value)});}}/></label>)}
            <label>Color<input type="color" value={effect.color} onChange={e=>set({color:e.target.value})}/></label>
            <label>Plane<select value={effect.plane} onChange={e=>set({plane:e.target.value as Effect['plane']})}><option value="back">Behind other layers</option><option value="front">Foreground</option></select></label></div>
            <p className="muted">Animate effect strength and opacity using keyframes relative to the effect’s start. Camera shake uses strength only.</p>
            <button disabled={time<effect.start||time>=effect.end||(effect.keys?.length??0)>=32} onClick={()=>{
              const t=clamp(capTime(time-effect.start),0,effect.end-effect.start);
              const look=effectLookAt(effect,effect.start+t);
              set({keys:[...(effect.keys??[]).filter(k=>Math.abs(k.time-t)>=.001),{time:t,...look,easing:'Ease In Out' as const}].sort((a,b)=>a.time-b.time)});
            }}>Add effect keyframe at playhead</button>
            {effect.keys?.map((k,i)=>{
              const patch=(change:Partial<typeof k>)=>set({keys:effect.keys?.map((x,j)=>i===j?{...x,...change}:x).sort((a,b)=>a.time-b.time)});
              return <div className="v2-values" key={i}>
                <label>Effect time (seconds)<input type="number" min={0} max={effect.end-effect.start} value={fmt(k.time)} step=".01" onChange={e=>{if(e.target.value)patch({time:Number(e.target.value)});}}/></label>
                <label>Effect keyframe strength<input type="number" min={0} max={1} step=".01" value={fmt(k.intensity)} onChange={e=>{if(e.target.value)patch({intensity:Number(e.target.value)});}}/></label>
                {effect.effect!=='Shake'&&<label>Effect keyframe opacity<input type="number" min={0} max={1} step=".01" value={fmt(k.opacity)} onChange={e=>{if(e.target.value)patch({opacity:Number(e.target.value)});}}/></label>}
                <label>Effect easing<select value={k.easing} onChange={e=>patch({easing:e.target.value as typeof k.easing})}>{easings.map(x=><option key={x}>{x}</option>)}</select></label>
                <button onClick={()=>set({keys:effect.keys?.filter((_,j)=>i!==j)})}>Remove effect keyframe {i+1}</button>
              </div>;
            })}
            <button onClick={()=>edit({...doc,effects:doc.effects.filter(x=>x.id!==effect.id)})}>Remove effect track</button></details>;
        })}
      </fieldset>}
    </>}
    {(view==='approve'||view==='motion-preview')&&<section className="panel form" aria-label="Motion visibility inspection">
      <h3>Motion inspection</h3><p className="muted">Samples calculated transforms and framing. Static shots are valid. These numbers do not measure rendered optical flow or artistic quality.</p>
      <p className="muted">{captionCount} caption{captionCount===1?'':'s'} overlap this {shot==='scene'?'scene':'shot'}. {recordedVoice?(recordedVoice.duration==null?'The length of this imported recording is not verified here.':'Voice starts at '+fmt(result.offset)+'s on the scene clock.'):'No voice track is attached.'}</p>
      <ul>{inspection.map(x=><li key={x.id}>{x.name}: {fmt(x.position*100)}% travel · {fmt(x.rotation)}° rotation · {fmt(x.scale)} scale change · {fmt(x.opacity*100)}% opacity change · {x.visible}/{x.total} in-frame samples · {fmt(x.active)}s active{x.poseChanges>0?' · '+x.poseChanges+' pose cues':''}</li>)}</ul>
      {view==='motion-preview'&&renderPreview&&<><button disabled={!!renderBusy||dirty||record.stale||record.approvedVersion!==record.version||!record.version} onClick={renderPreview}>Draft render approved scene</button>
        {renderBusy&&<Progress label="Rendering scene in Jobs"/>}{previewVideo&&!dirty&&!record.stale&&<video controls playsInline preload="metadata" src={previewVideo}/>}</>}
      {view==='approve'&&missingTiming.length>0&&<p className="error">Missing speech timing: {[...new Set(missingTiming.map(m=>m.speaker??'Local narration'))].join(', ')}. Generate the source in Voice &amp; Audio or unlink its mouth.</p>}
      {view==='approve'&&<><label className="checkline"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> I reviewed the current animation and timing</label>
        <div className="inline"><button onClick={()=>open('motion')}>Return to Motion Editor</button>
          <button className="primary" disabled={!confirm||dirty||!record.artApproved||!record.version||!!pending||missingTiming.length>0} onClick={()=>void save('approve',{confirm:true})}>{shot==='scene'?'Approve scene animation':'Approve shot animation'}</button></div></>}
    </section>}
    <div className="inline"><button disabled={!past.length} onClick={()=>{setFuture([doc,...future]);setDoc(past.at(-1)!);setPast(past.slice(0,-1));}}>Undo</button>
      <button disabled={!future.length} onClick={()=>{setPast([...past,doc]);setDoc(future[0]!);setFuture(future.slice(1));}}>Redo</button>
      <button disabled={(!dirty&&!!record.version)||!!pending} className="primary" onClick={()=>void save('save')}>Save animation version</button>
      <button disabled={!!pending||dirty} onClick={()=>void sync(true)}>Reload saved timeline</button></div>
    {!!record.history.length&&<details className="soft-details"><summary>Animation version history</summary>
      {record.history.map(v=><div className="inline" key={v.version}><span>Version {v.version}{v.approved?' · approved':''}</span>
        <button disabled={v.version===record.version||dirty||!!pending} onClick={()=>void save('restore',{restoreVersion:v.version})}>Restore as new version</button></div>)}</details>}
  </section>;
}
