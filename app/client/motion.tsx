import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Play, Pause, Plus, Redo2, Undo2 } from 'lucide-react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { actions, bound, cameras, defaultTrack, entrances, inspectMotion, motionDefault } from '../shared/motion.ts';
import {useDialoguePlayback} from './dialogue-playback.ts';
import { audioSourceTime,duckByVoice,voiceBusGain } from '../shared/sound.ts';
import type { SceneSound, Slot } from '../shared/sound.ts';
import { drawMotion } from '../shared/draw-motion.ts';
import type { MotionRecord, MotionSpec, MotionTrack } from '../shared/motion.ts';
import type { FrameAssets } from '../shared/draw-motion.ts';
import type { ArtLayer, Asset, LibraryEntry, Project, Scene } from '../shared/model.ts';

const loadImage=(id:string)=>new Promise<HTMLImageElement>((resolve,reject)=>{
  const i=new Image();
  i.onload=()=>resolve(i);i.onerror=()=>reject(new Error('A motion layer could not be decoded.'));
  i.src='/api/assets/'+id;
});
const clampPosition=(n:number)=>Math.round(bound(n,.05,.95)*1000)/1000;

export function MotionEditor({project,scene,asset,library,links,saved,sound,refresh}:{
  project:Project;scene:Scene;asset?:Asset;library:LibraryEntry[];links:ArtLayer[];saved?:MotionRecord;sound?:SceneSound;refresh:()=>void;
}){
  const [record,setRecord]=useState<MotionRecord>(saved??{version:0,spec:motionDefault,approved:null,stale:false});
  const [spec,setSpecNow]=useState(record.spec);
  // Undo/redo: every edit pushes the previous spec; nothing is saved to the server until Save.
  const past=useRef<MotionSpec[]>([]);
  const future=useRef<MotionSpec[]>([]);
  const [,bump]=useState(0);
  const lastEdit=useRef(0);
  const setSpec=(next:MotionSpec|((old:MotionSpec)=>MotionSpec))=>setSpecNow(old=>{
    const value=typeof next==='function'?next(old):next;
    if(JSON.stringify(value)===JSON.stringify(old))return old;
    const now=Date.now();
    if(now-lastEdit.current>500)past.current=[...past.current.slice(-49),old]; // edits in quick succession (drag, slider) form one undo step
    lastEdit.current=now;future.current=[];bump(n=>n+1);return value;
  });
  const jumpTo=(value:MotionSpec,from:'past'|'future')=>{
    play(false);
    setSpecNow(old=>{
      if(from==='past')future.current=[...future.current,old];else past.current=[...past.current,old];
      return value;
    });
    setTrack(id=>value.tracks.some(t=>t.id===id)?id:value.tracks[0]?.id??'');bump(n=>n+1);
  };
  const undo=()=>{const v=past.current.pop();if(v)jumpTo(v,'past');};
  const redo=()=>{const v=future.current.pop();if(v)jumpTo(v,'future');};
  const [trackId,setTrack]=useState(record.spec.tracks[0]?.id??'');
  const [playing,play]=useState(false);
  const [time,setTime]=useState(record.spec.seconds*.4);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [sceneError,setSceneError]=useState('');
  const [assets,setAssets]=useState<FrameAssets>();
  const canvas=useRef<HTMLCanvasElement>(null);
  const clock=useRef(time);
  const syncDialogue=useDialoguePlayback(sound);
  const audio=useRef(new Map<Slot,HTMLAudioElement>());
  const warned=useRef(false);
  const dragging=useRef<{pointer:number;dx:number;dy:number}|null>(null);
  const byId=library.filter(x=>links.some(l=>l.scene_id===scene.id&&l.item_id===x.id)&&x.approved&&x.mime.startsWith('image/'));
  const cast=byId.filter(x=>x.role==='Character'||x.role==='Object');
  const addable=library.filter(x=>!!x.approved&&x.mime.startsWith('image/')&&(x.role==='Character'||x.role==='Object')&&!cast.some(c=>c.id===x.id));
  const [pick,setPick]=useState('');
  const foreground=byId.filter(x=>x.role==='Foreground layer');
  const fingerprint=JSON.stringify([asset?.id,cast.map(x=>x.id),foreground.map(x=>x.id)]);
  const dims=project.format==='9:16'?[420,746]:project.format==='1:1'?[600,600]:[800,450];
  const selected=spec.tracks.find(t=>t.id===trackId);
  const basedOn=(saved&&saved.version>=record.version)?saved:record;
  const changed=JSON.stringify(spec)!==JSON.stringify(basedOn.spec);
  const conflict=!!saved&&saved.version>record.version;

  useEffect(()=>{
    let live=true;setAssets(undefined);setSceneError('');
    const load=async()=>{
      try{
        const background=asset?.mime.startsWith('image/')?await loadImage(asset.id):undefined;
        const subjects=new Map(await Promise.all(cast.map(async l=>[l.id,await loadImage(l.asset_id)] as const)));
        const top=await Promise.all(foreground.map(l=>loadImage(l.asset_id)));
        if(live)setAssets({background,subjects,foreground:top});
      }catch(e){if(live)setSceneError(e instanceof Error?e.message:'A preview layer failed.');}
    };
    void load();return()=>{live=false;};
  },[fingerprint]); // image bytes are immutable and keyed by their stored IDs

  useEffect(()=>{
    const set=new Map<Slot,HTMLAudioElement>();
    for(const row of sound?.tracks??[]){
      const a=new Audio('/api/assets/'+row.asset_id);a.preload='metadata';set.set(row.slot,a);
    }
    audio.current=set;warned.current=false;
    return()=>{for(const a of set.values()){a.pause();a.removeAttribute('src');a.load();}audio.current.clear();};
  },[sound?.tracks.map(t=>t.asset_id).join(',')]);

  function sync(t:number,go:boolean){
    syncDialogue(t,go);
    if(!sound)return;
    const voice=sound.tracks.find(x=>x.slot==='voice');
    const voiceElement=audio.current.get('voice');
    const known=voice&&voice.duration===null&&voiceElement&&Number.isFinite(voiceElement.duration)?{...voice,duration:voiceElement.duration}:voice;
    for(const [slot,player] of audio.current){
      if(!go){player.pause();continue;}
      const seek=audioSourceTime(sound.spec,slot,t,Number.isFinite(player.duration)?player.duration:undefined);
      if(seek===null){player.pause();continue;}
      const v=slot==='voice'?voiceBusGain(sound):slot==='bed'?sound.spec.bedGain*duckByVoice(sound.spec,known,t):sound.spec.effectGain;
      player.volume=bound(v);
      if(player.readyState>=1&&Math.abs(player.currentTime-seek)>.13)player.currentTime=seek;
      if(player.paused)void player.play().catch(()=>{
        if(!warned.current){warned.current=true;setSceneError('The browser could not play a scene track. Audition it from Effects & Sound.');}
      });
    }
  }
  function at(t:number){clock.current=t;setTime(t);}
  function frame(t:number){
    const c=canvas.current?.getContext('2d');
    if(c&&assets)drawMotion(c,c.canvas.width,c.canvas.height,spec,{...assets,sound},t);
  }
  useEffect(()=>{
    let handle=0,last=0;
    frame(clock.current);sync(clock.current,playing);
    if(playing) {
      const tick=(ms:number)=>{
        if(last) {
          const next=clock.current+(ms-last)/1000;
          if(next>=spec.seconds){at(spec.seconds);frame(spec.seconds);play(false);return;}
          at(next);frame(next);sync(next,true);
        }
        last=ms;handle=requestAnimationFrame(tick);
      };
      handle=requestAnimationFrame(tick);
    }
    return()=>cancelAnimationFrame(handle);
  },[assets,spec,playing,sound?.version,sound?.tracks.map(t=>t.asset_id).join(',')]);
  function updateTrack(id:string,patch:Partial<MotionTrack>){setSpec(old=>({...old,tracks:old.tracks.map(t=>t.id===id?{...t,...patch}:t)}));}
  async function save(approve:boolean){
    setBusy(approve?'Approving motion':'Saving motion');setError('');
    try {
      const r=await request<MotionRecord>('/scenes/'+scene.id+'/motion/'+(approve?'approve':'save'),{version:basedOn.version,spec});
      setRecord(r);setSpecNow(r.spec);past.current=[];future.current=[];refresh();
    }catch(e){setError(e instanceof Error?e.message:'Could not save motion.');}
    finally{setBusy('');}
  }
  /** Links an approved library character or object to this scene, then gives it a motion track. */
  async function addToScene(){
    const entry=addable.find(x=>x.id===pick);
    if(!entry)return;
    setBusy('Adding to scene');setError('');
    try{
      await request('/scenes/'+scene.id+'/artwork/attach',{id:entry.id});
      if(spec.tracks.length<6){
        const id=crypto.randomUUID();
        setSpec(old=>({...old,tracks:[...old.tracks,{...defaultTrack,id,source:entry.id,x:clampPosition(.3+(old.tracks.length%4)*.14),y:.6,size:entry.role==='Object'?.2:.4,
          action:entry.role==='Object'?'Still':'Breathe',intro:'Fade',outro:'Fade'}]}));setTrack(id);
      }
      setPick('');refresh();
    }catch(e){setError(e instanceof Error?e.message:'Could not add it to the scene.');}
    finally{setBusy('');}
  }
  /** Makes a linked character or object the subject: it replaces the sample koi track, or is added as a new track. */
  function animate(itemId:string){
    const item=cast.find(x=>x.id===itemId);if(!item)return;
    const fit={source:itemId,size:item.role==='Object'?.2:.4,action:(item.role==='Object'?'Still':'Breathe') as MotionTrack['action'],intro:'Fade' as const,outro:'Fade' as const,y:.6};
    const koi=spec.tracks.find(x=>x.source==='koi');
    if(koi){updateTrack(koi.id,fit);setTrack(koi.id);return;}
    if(spec.tracks.length>=6){setError('A scene can have up to 6 tracks. Remove one first.');return;}
    const id=crypto.randomUUID();
    setSpec(old=>({...old,tracks:[...old.tracks,{...defaultTrack,...fit,id,x:.5}]}));setTrack(id);
  }
  async function removeFromScene(itemId:string){
    setBusy('Removing from scene');setError('');
    try{
      await request('/scenes/'+scene.id+'/artwork/detach',{id:itemId});
      setSpec(old=>{const tracks=old.tracks.filter(t=>t.source!==itemId);return {...old,tracks};});
      refresh();
    }catch(e){setError(e instanceof Error?e.message:'Could not remove it.');}
    finally{setBusy('');}
  }
  const reviews=inspectMotion(spec);
  return <section className="panel motion-panel" aria-label="Shape the motion">
    <div className="line"><div><h2>Motion Editor</h2><p className="muted">Animate linked character art or use the articulated koi rig. Drag a subject in the preview or use sliders; edits are deterministic and can be undone.</p></div>
      {basedOn.stale?<span className="tag limit">Scene assets changed · review again</span>:basedOn.approved&&!changed?<span className="tag completed"><Check size={14}/> Approved</span>:<span className="tag">Motion draft</span>}</div>
    {asset?.mime.startsWith('video/')&&<p className="muted">Imported video stays in the main preview. Motion over video is not yet available in this editor.</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {busy&&<Progress label={busy}/>}
    {!assets&&!sceneError&&<Progress label="Loading motion layers"/>}
    {sceneError&&<p role="alert" className="error">{sceneError}</p>}
    {conflict&&<div className="message">Another edit was saved. <button onClick={()=>{if(saved){setRecord(saved);setSpecNow(saved.spec);past.current=[];future.current=[];setTrack(saved.spec.tracks[0]?.id??'');at(saved.spec.seconds*.4);}}}>Load saved motion</button></div>}
    <div className="motion-subjects" aria-label="Characters and objects in this scene">
      <div className="line"><strong>Characters &amp; objects in this scene</strong>
        <small className="muted">Approved library art. Approve images in Generate Visuals → Plan assets first.</small></div>
      {cast.length>0&&spec.tracks.some(x=>x.source==='koi')&&!cast.some(c=>spec.tracks.some(x=>x.source===c.id))&&
        <p className="message">The sample koi is still the subject. Choose <strong>Replace koi</strong> on {cast[0]?.title} below to animate your own art instead.</p>}
      {cast.length>0&&<ul className="subject-chips">{cast.map(c=><li key={c.id} className="chip subject-chip">
        <img src={'/api/assets/'+c.asset_id} alt="" loading="lazy"/>{c.title}<small className="muted">{c.role}</small>
        {!spec.tracks.some(x=>x.source===c.id)&&<button className="subtle" type="button" disabled={!!busy||conflict} onClick={()=>animate(c.id)}>{spec.tracks.some(x=>x.source==='koi')?'Replace koi':'Animate'}</button>}
        <button className="subtle" type="button" aria-label={`Remove ${c.title} from this scene`} title="Remove from this scene" disabled={!!busy||conflict} onClick={()=>void removeFromScene(c.id)}>×</button></li>)}</ul>}
      <div className="inline">
        <select aria-label="Add a character or object" value={pick} disabled={!!busy||conflict||!addable.length} onChange={e=>setPick(e.target.value)}>
          <option value="">{addable.length?'Choose a character or object…':'No more approved characters or objects'}</option>
          {addable.map(x=><option key={x.id} value={x.id}>{x.title} · {x.role}</option>)}</select>
        <button type="button" className="primary" disabled={!pick||!!busy||conflict} onClick={()=>void addToScene()}><Plus size={15}/> Add to scene</button></div>
    </div>
    <div className="motion-grid">
      <div className="motion-viewer">
        <canvas ref={canvas} width={dims[0]} height={dims[1]} aria-label="Motion canvas"
          onPointerDown={e=>{
            if(!selected)return;
            play(false);const r=e.currentTarget.getBoundingClientRect();
            const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
            dragging.current={pointer:e.pointerId,dx:x-selected.x,dy:y-selected.y};
            e.currentTarget.setPointerCapture(e.pointerId);
          }} onPointerMove={e=>{
            if(!selected||dragging.current?.pointer!==e.pointerId)return;
            const r=e.currentTarget.getBoundingClientRect();
            updateTrack(selected.id,{x:clampPosition((e.clientX-r.left)/r.width-dragging.current.dx),
              y:clampPosition((e.clientY-r.top)/r.height-dragging.current.dy)});
          }} onPointerUp={()=>{dragging.current=null;}} onPointerCancel={()=>{dragging.current=null;}}/>
        <div className="inline motion-transport">
          <button aria-label={playing?'Pause motion':'Play motion'} onClick={()=>{
            if(playing){play(false);return;}
            if(clock.current>=spec.seconds-.03)at(0);sync(clock.current,true);play(true);
          }}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
          <input aria-label="Motion timeline" type="range" min={0} max={spec.seconds} step={1/30} value={time}
            onChange={e=>{play(false);const t=Number(e.target.value);at(t);frame(t);}}/>
          <small>{time.toFixed(2)} / {spec.seconds}s</small>
        </div>
      </div>
      <fieldset className="form motion-settings" disabled={!!busy||conflict}>
        <legend>Shot controls</legend>
        <div className="inline"><button type="button" aria-label="Undo" disabled={!past.current.length} onClick={undo}><Undo2 size={15}/> Undo</button>
          <button type="button" aria-label="Redo" disabled={!future.current.length} onClick={redo}><Redo2 size={15}/> Redo</button></div>
        <label>Duration (seconds)<input type="number" min={1} max={60} value={spec.seconds}
          onChange={e=>{const seconds=bound(Math.round(Number(e.target.value)),1,60);setSpec({...spec,seconds});if(time>seconds)at(seconds);}}/></label>
        <label>Camera<select value={spec.camera} onChange={e=>setSpec({...spec,camera:e.target.value as MotionSpec['camera']})}>{cameras.map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Subject track<select value={trackId} onChange={e=>setTrack(e.target.value)}>
          {!spec.tracks.length&&<option value="">No tracks</option>}
          {spec.tracks.map((t,i)=><option value={t.id} key={t.id}>{i+1} · {t.source==='koi'?'Articulated koi':cast.find(x=>x.id===t.source)?.title??'Missing layer'}</option>)}</select></label>
        <button disabled={spec.tracks.length>=6} onClick={()=>{
          const id=crypto.randomUUID();
          setSpec({...spec,tracks:[...spec.tracks,{...defaultTrack,id,source:cast[0]?.id??'koi',intro:'Fade',outro:'Fade'}]});setTrack(id);
        }}><Plus size={15}/> Add track</button>
        {selected&&<>
          <label>Subject source<select value={selected.source} onChange={e=>updateTrack(selected.id,{source:e.target.value})}>
            <option value="koi">Articulated koi</option>{cast.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
          </select></label>
          <label>Action<select value={selected.action} onChange={e=>updateTrack(selected.id,{action:e.target.value as MotionTrack['action']})}>{actions.map(x=><option key={x}>{x}</option>)}</select></label>
          {([['x','Horizontal',.05,.95,.005],['y','Vertical',.05,.95,.005],['size','Size',.06,.9,.01],
            ['intensity','Intensity',0,2,.01],['speed','Speed',.25,3,.05]] as const).map(([key,label,min,max,step])=>
            <label key={key}>{label} <small>{selected[key].toFixed(2)}</small><input type="range" value={selected[key]} min={min} max={max}
              step={step} onChange={e=>updateTrack(selected.id,{[key]:Number(e.target.value)})}/></label>)}
          {(['intro','outro'] as const).map(key=><label key={key}>{key==='intro'?'Entrance':'Exit'}<select value={selected[key]} onChange={e=>updateTrack(selected.id,{[key]:e.target.value as MotionTrack[typeof key]})}>
            {entrances.map(x=><option key={x}>{x}</option>)}</select></label>)}
          <button disabled={spec.tracks.length>=6} onClick={()=>{const id=crypto.randomUUID();setSpec({...spec,tracks:[...spec.tracks,{...selected,id,x:clampPosition(selected.x+.08)}]});setTrack(id);}}><Copy size={15}/> Duplicate track</button>
          <button onClick={()=>{const tracks=spec.tracks.filter(t=>t.id!==selected.id);setSpec({...spec,tracks});setTrack(tracks[0]?.id??'');}}>Remove track</button>
        </>}
      </fieldset>
    </div>
    <details><summary>Motion checks</summary>
      <p>Samples subject centers over the clip. Edge entrances and exits may be intentional; no pixel-level clipping or anatomy check.</p>
      <ul className="art-links">{reviews.map((r,i)=><li key={r.track}>Track {i+1}: {r.visibleSamples}/{r.totalSamples} visible centers;
        {r.midSafe?' estimated safe mid-shot':' check mid-shot framing'}; {r.loop?' ends near the start':' not a seamless loop'}.</li>)}</ul>
    </details>
    <div className="inline"><button disabled={!!busy||conflict||!changed} onClick={()=>void save(false)}>Save motion draft</button>
      <button className="primary" disabled={!!busy||conflict||!assets} onClick={()=>void save(true)}>Approve motion <ArrowRight size={16}/></button></div>
  </section>;
}
