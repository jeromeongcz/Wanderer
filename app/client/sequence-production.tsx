import {createPortal} from 'react-dom';
import type {ReactNode} from 'react';
import {useRemembered} from './remember.ts';
import {AlertTriangle,ArrowRight,CircleCheck,Clapperboard,Clock3,Eye,EyeOff,Film,Image as ImageIcon,Images,Wand2} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {request,uploadSound,uploadSequenceFrame} from './api.ts';
import {Progress} from './progress.tsx';
import {drawSequence} from '../shared/sequence-frame.ts';
import type {Attachment,SequenceShot} from '../shared/sequence-frame.ts';
import type {Asset,Job,Project,Scene} from '../shared/model.ts';
import type {Sequence} from '../shared/sequences.ts';

type Use={sceneId:string;shotId:string;sequenceId:string;frame:number};
type Candidate={id:string;alpha:boolean;model:string;prepared:{asset_id:string;digest:string;geometry:{w:number;h:number;x:number;y:number;width:number;height:number}}|null};
type Frame={fingerprint:string;role:string;alpha:boolean;prompt:string;negative:string;uses:Use[];candidates:Candidate[];binding:{asset_id:string;original_id:string}|null};
type Shot={id:string;sceneId:string;localSceneId:string|null;sceneTitle:string;title:string;seconds:number;sequences:Sequence[]};
type Decision={id:string;sceneId:string;approved:boolean;ready:boolean;reason?:string};
type Sheet={shots:Shot[];assets:Frame[];summary:{unsupported:number;missing:number;estimatedSeconds:number;estimate:string;exceedsBudget:boolean};budget:number|null;
  landmarks:Record<string,{stale:boolean;autoMouth:boolean;frames?:number;faces?:number;hands?:number;poses?:number;comparisons?:number;observations?:{frame:number|null;message:string}[]}>;attachments:Record<string,Attachment>;adjustments:Record<string,{speed:number;intensity:number;start?:number;end?:number}>;audio:{id:string;title:string;shotId:string;hasAudio:boolean;kind:string;voice:string;language:string;engine:string|null}[];approvals:{visuals:boolean;compose:boolean;shots:Decision[]}};
type Preview={seconds:number;shots:(SequenceShot&{playStart:number;playEnd:number;title:string;cues:{start:number;end:number;text:string}[];audio:{src:string;start:number;duration:number;offset:number;gain:number}[]})[]};
type Scope={sceneId?:string;shotId?:string;sequenceId?:string;frame?:number};
const media=(id:string)=>'/api/assets/'+encodeURIComponent(id);

function SequencePlayer({data,format}:{data:Preview;format:string}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const time=useRef(0), pool=useRef(new Map<string,HTMLImageElement>()), audio=useRef(new Map<string,HTMLAudioElement>());
  const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading'),[playing,setPlaying]=useState(false);
  const [at,setAt]=useState(0),[caption,setCaption]=useState('');
  const [w,h]=format==='9:16'?[360,640]:format==='1:1'?[540,540]:[768,432];
  useEffect(()=>{
    time.current=0;setAt(0);setPlaying(false);setStatus('loading');setCaption('');audio.current.clear();pool.current.clear();
    let gone=false;
    const refs=[...new Set(data.shots.flatMap(q=>q.layers.flatMap(l=>l.frames.map(f=>f.src))))];
    const load=async()=>{
      for(let i=0;i<refs.length;i+=6)await Promise.all(refs.slice(i,i+6).map(async id=>{
        const image=new Image();image.src=media(id);await image.decode();if(!gone)pool.current.set(id,image);
      }));
      if(!gone)setStatus('ready');
    };
    void load().catch(()=>{if(!gone)setStatus('failed');});
    return ()=>{gone=true;for(const a of audio.current.values())a.pause();};
  },[data]);
  useEffect(()=>{
    if(status!=='ready')return;
    const ctx=canvas.current?.getContext('2d');if(!ctx)return;
    let raf=0,last=0,lastText=0;
    const render=(now:number)=>{
      if(playing&&last)time.current=Math.min(data.seconds,time.current+(now-last)/1000);
      last=now;
      const t=Math.min(time.current,data.seconds-1e-6);
      const shot=data.shots.find(q=>t>=q.playStart&&t<q.playEnd)??data.shots[0];
      if(!shot)return;
      const local=t-shot.playStart;
      drawSequence(ctx,w,h,shot,pool.current,local);
      const used=new Set<string>();
      for(const [i,track] of shot.audio.entries()){
        if(!playing||time.current>=data.seconds||local<track.start||local>=track.start+track.duration)continue;
        const key=shot.id+':'+i;used.add(key);
        let node=audio.current.get(key);
        if(!node){node=new Audio(media(track.src));audio.current.set(key,node);}
        node.volume=track.gain;const offset=track.offset+local-track.start;
        if(Math.abs(node.currentTime-offset)>.18&&node.readyState>=1)node.currentTime=offset;
        if(node.paused)void node.play().catch(()=>{});
      }
      for(const [key,a] of audio.current)if(!used.has(key))a.pause();
      if(!lastText||now-lastText>70||time.current>=data.seconds){
        setAt(time.current);setCaption(shot.cues.filter(c=>local>=c.start&&local<c.end).map(c=>c.text).join(' · '));lastText=now;
      }
      if(playing&&time.current<data.seconds)raf=requestAnimationFrame(render);
      else if(playing)setPlaying(false);
    };
    raf=requestAnimationFrame(render);
    return ()=>{cancelAnimationFrame(raf);for(const a of audio.current.values())a.pause();};
  },[data,h,w,playing,status,playing?null:at]);
  return <section className="form" aria-label="Sequence preview">
    <canvas ref={canvas} width={w} height={h} className="sequence-preview" aria-label="Animated sequence"/>
    {status==='loading'&&<Progress label="Loading and decoding sequence frames"/>}
    {status==='failed'&&<p role="alert" className="error">Could not load every required preview frame. Check the saved assets.</p>}
    <p className="muted sequence-caption">{caption||' '}</p>
    <div className="inline"><button type="button" disabled={status!=='ready'} onClick={()=>{
      if(!playing&&time.current>=data.seconds){time.current=0;setAt(0);}setPlaying(!playing);
    }}>{playing?'Pause preview':'Play preview'}</button>
      <label>Position <input type="range" aria-label="Preview position" min={0} max={data.seconds} step={.01} value={at} onChange={e=>{time.current=+e.target.value;setAt(time.current);}}/></label>
      <small>{at.toFixed(2)} / {data.seconds.toFixed(2)}s</small></div>
  </section>;
}

export function SequenceProduction({project,scenes,assets,jobs,refresh,online,reviewOnly=false,statsSlot,peek}:{peek?:ReactNode;project:Project;scenes:Scene[];assets:Asset[];jobs:Job[];refresh:()=>void;online:boolean;reviewOnly?:boolean;statsSlot?:HTMLElement|null}){
  const base='/projects/'+project.id+'/sequences';
  const [sheet,setSheet]=useState<Sheet|null>(null),[error,setError]=useState(''),[status,setStatus]=useState(''),[work,setWork]=useState('');
  const [view,setView]=useState('Visuals'),[tab,setTab]=useState('Asset Requirements');
  const [showPeek,setShowPeek]=useRemembered<boolean>('sequencePeek',false,value=>typeof value==='boolean');
  const [scene,setScene]=useState(''),[shot,setShot]=useState(''),[sequence,setSequence]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null),[upload,setUpload]=useState<{done:number;total:number}|null>(null);
  const sceneIds=new Set(scenes.map(s=>s.id));
  const relevant=jobs.filter(j=>j.scene_id&&sceneIds.has(j.scene_id)&&/Sequence visuals|Prepare sequence|Analyze sequence/.test(j.name));
  const active=relevant.find(j=>j.state==='running');
  const current=relevant[0];
  const jobsKey=relevant.slice(0,4).map(j=>[j.id,j.state]).join('|');
  useEffect(()=>{
    let live=true;
    request<Sheet>(base).then(x=>{if(live)setSheet(x);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[base,jobsKey]);
  const reload=async()=>setSheet(await request<Sheet>(base));
  const busy=!!work||!!active||!online;
  const scope:Scope={...(scene?{sceneId:scene}:{}),...(shot?{shotId:shot}:{}),...(sequence?{sequenceId:sequence}:{})};
  const scopedShots=sheet?.shots.filter(s=>(!scene||s.sceneId===scene)&&(!shot||s.id===shot))??[];
  const rows=sheet?.assets.filter(frame=>frame.uses.some(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence)))??[];
  const displayAudio=sheet?.audio.filter(a=>scopedShots.some(q=>q.id===a.shotId)&&(!sequence||sequence===a.id))??[];
  const selectedMotion=scopedShots.flatMap(q=>q.sequences).find(s=>s.id===sequence&&['frames','procedural'].includes(s.method));
  const chosenShot=scopedShots.find(q=>q.sequences.some(s=>s.id===sequence));
  const character=chosenShot?.sequences.find(s=>s.id===sequence&&s.kind==='character');
  const report=sheet?.landmarks[sequence];
  const selectedLayer=chosenShot?.sequences.find(s=>s.id===sequence&&['mouth','face','expression','object'].includes(s.kind)&&['frames','static'].includes(s.method));
  const compatibleParents=chosenShot?.sequences.filter(s=>selectedLayer&&s.kind==='character'&&['frames','static'].includes(s.method)&&
    (selectedLayer.kind==='object'||s.subjectId===selectedLayer.subjectId)&&s.start<=selectedLayer.start&&s.end>=selectedLayer.end)??[];
  const attachment=sheet?.attachments[sequence];
  const missing=rows.filter(x=>!x.binding&&!x.candidates.length).length;
  // The estimate follows the Scene, Shot and Sequence filters: the server's time per image times what is still missing here.
  const perImage=sheet?.summary.missing?sheet.summary.estimatedSeconds/sheet.summary.missing:180;
  const hereMinutes=Math.ceil(missing*perImage/60);
  const where=sequence?'this sequence':shot?'this shot':scene?'this scene':'the whole project';
  const timeText=missing?`About ${hereMinutes} min for ${where}`:rows.length?`Nothing left to generate in ${where}`:`No frames in ${where}`;
  async function act(name:string,path:string,params:unknown,previewMode=false){
    setError('');setStatus('');setWork(name);
    try{
      if(previewMode)setPreview(await request<Preview>(base+path,params));
      else{await request(base+path,params);setPreview(null);await reload();refresh();setStatus(name+' submitted. See Jobs for any background work.');}
    }catch(e){setError(e instanceof Error?e.message:'The sequence action did not finish.');}
    finally{setWork('');}
  }
  function generate(params:Scope&{poseAssetId?:string;poseDetect?:boolean;poseStrength?:number},n:number,replace=false){
    if((replace||n>3)&&!window.confirm(replace?'Generate a new candidate for this frame? The approved version will be kept.':'Generate '+n+' local images? ComfyUI runs one at a time.'))return;
    void act('Generating sequence visuals','',{...params,replace,confirm:replace||n>3});
  }
  function show(which:string){
    setView(which);setTab(which==='Visuals'?'Asset Requirements':'Generate Motion');setPreview(null);
  }
  const actions=view==='Visuals'?['Asset Requirements','Generate Visuals','Prepare Assets','Review Artwork']:['Generate Motion','Scene Preview','Review & Approval'];
  const scopeReady=sheet?.approvals.shots.filter(q=>scopedShots.some(s=>s.id===q.id))??[];
  const approvedFrames=rows.filter(a=>a.binding).length,withImage=rows.filter(a=>a.binding||a.candidates.length).length;
  const readyShots=scopeReady.filter(q=>q.approved).length;
  const stats=sheet&&!reviewOnly?<div className={'seq-stats'+(statsSlot?' panel compact':'')} aria-label="Progress in this selection">
      {([[Images,'planned frames',rows.length,''],[Wand2,'still to generate',missing,missing?'warn':'good'],[CircleCheck,'frames approved',`${approvedFrames} of ${rows.length}`,rows.length&&approvedFrames===rows.length?'good':''],[Clapperboard,'shots approved',`${readyShots} of ${scopeReady.length}`,scopeReady.length&&readyShots===scopeReady.length?'good':'']] as const).map(([Icon,label,value,tone])=>
        <div key={label} className={'seq-stat '+tone}><Icon size={18}/><strong>{value}</strong><small>{label}</small></div>)}
      <div className="seq-meter" role="progressbar" aria-label="Frames with an image" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={withImage}><span style={{width:rows.length?`${100*withImage/rows.length}%`:'0%'}}/></div></div>:null;
  return <section className="panel form seq" aria-label={reviewOnly?'Automatic composition':'Automatic sequence production'}>
    <header className="seq-head"><span className="shots-head-icon" aria-hidden="true">{reviewOnly?<Clapperboard size={20}/>:<Film size={20}/>}</span>
      <div><h2>{reviewOnly?'Automatic composition':'Sequence production'}</h2><p className="muted">{reviewOnly?'All approved shots are placed in Creative Studio order with their planned motion and sound.':'Make the frames your shots need, then animate them. Everything runs on this computer.'}</p></div>
      {!!peek&&<button type="button" className="seq-peek-toggle" aria-expanded={showPeek} onClick={()=>setShowPeek(v=>!v)}>{showPeek?<EyeOff size={15}/>:<Eye size={15}/>} {showPeek?'Hide preview & scenes':'Show preview & scenes'}</button>}</header>
    {!!peek&&showPeek&&peek}
    {statsSlot?createPortal(stats,statsSlot):stats}
    {!reviewOnly&&<>
      <div className="seq-views" aria-label="Production workspaces">{([['Visuals','Make and approve the frames',Images],['Animation','Move them and add sound',Clapperboard]] as const).map(([name,hint,Icon])=>
        <button type="button" key={name} aria-label={name} aria-pressed={view===name} onClick={()=>show(name)}><span className="asset-group-icon"><Icon size={17}/></span><span><strong>{name}</strong><small>{hint}</small></span></button>)}</div>
      <ol className="seq-steps" aria-label="Workspace sections">{actions.map((name,i)=><li key={name}><button type="button" aria-label={name} aria-pressed={tab===name} onClick={()=>{setTab(name);setPreview(null);}}><span>{i+1}</span>{name}</button></li>)}</ol>
    </>}
    {!sheet&&!error&&<Progress label="Reading approved sequence plan"/>}
    {sheet&&<>
      <div className="seq-filters">
        <label>Scene<select aria-label="Scene" value={scene} onChange={e=>{setScene(e.target.value);setShot('');setSequence('');setPreview(null);}}>
          <option value="">All scenes</option>{[...new Map(sheet.shots.map(q=>[q.sceneId,q.sceneTitle]))].map(([id,title])=><option key={id} value={id}>{title}</option>)}
        </select></label>
        <label>Shot<select aria-label="Shot" value={shot} onChange={e=>{setShot(e.target.value);setSequence('');setPreview(null);}}><option value="">All shots</option>
          {sheet.shots.filter(q=>!scene||q.sceneId===scene).map(q=><option key={q.id} value={q.id}>{q.title} ({q.seconds}s)</option>)}</select></label>
        {!reviewOnly&&<label>Sequence<select aria-label="Sequence" value={sequence} onChange={e=>setSequence(e.target.value)}><option value="">All sequences</option>
          {scopedShots.flatMap(q=>q.sequences).map(s=><option key={s.id} value={s.id}>{s.name} · {s.kind}</option>)}</select></label>}
      </div>
      {!reviewOnly&&view==='Visuals'&&<>
        {(!!sheet.summary.unsupported||sheet.budget!==null)&&<p className="seq-note">{sheet.summary.unsupported?<><AlertTriangle size={15}/> {sheet.summary.unsupported} unsupported sequence(s) in the project. </>:null}{sheet.budget===null?'':('Project image budget: '+sheet.budget+'.')}</p>}
        {tab==='Asset Requirements'&&<div className="seq-action">
          <div><strong role="status"><Clock3 size={16}/> {timeText}</strong><small>{missing} of {rows.length} frames still to generate{scene||shot||sequence?` · whole project: about ${Math.ceil(sheet.summary.estimatedSeconds/60)} min`:''}. These are image assets, not rendered video frames ({sheet.summary.estimate}).</small></div>
          <button type="button" className="primary" onClick={()=>setTab('Generate Visuals')}>Continue to Generate Visuals <ArrowRight size={15}/></button>
          <details className="soft-details"><summary>Inspect plan and capabilities</summary><ul className="seq-shots">
            {scopeReady.map(q=><li key={q.id}><strong>{scopedShots.find(s=>s.id===q.id)?.title}</strong><span className={'vi-pill '+(q.ready?'approved':'locked')}>{q.ready?'Ready':q.reason}</span></li>)}</ul>
          </details>
        </div>}
        {tab==='Generate Visuals'&&<div className="seq-action"><div><strong>{missing?`${missing} frame${missing===1?'':'s'} still to generate here`:'Every frame here has an image'}</strong><small>{missing?`${timeText}. `:''}ComfyUI makes one at a time. Narrow the Scene, Shot or Sequence above to do fewer.</small></div>
          <button type="button" className="primary" disabled={busy||!missing} onClick={()=>generate(scope,missing)}><Wand2 size={15}/> Generate missing frames</button></div>}
        {tab==='Prepare Assets'&&<div className="seq-action"><div><strong>Prepare the new images</strong><small>Sizes and aligns each frame so it can be animated.</small></div>
          <button type="button" className="primary" disabled={busy||!rows.some(a=>a.candidates.length&&!a.candidates[0]?.prepared)} onClick={()=>void act('Preparing frames','/prepare',scope)}>Prepare generated frames</button></div>}
        {tab==='Review Artwork'&&character&&<div className="form">
          <button type="button" disabled={busy} onClick={()=>void act('Analyzing character continuity','/landmarks',{sequenceId:sequence})}>Analyze approved frames locally</button>
          {report?.stale&&<p>Approved frames changed. Run the analysis again.</p>}
          {report&&!report.stale&&<>
            <p>Landmarks in {report.frames} frames: {report.faces} faces, {report.hands} with hand landmarks, and {report.poses} with pose landmarks. Compared with {report.comparisons} face samples from other analyzed shots.</p>
            {!!report.observations?.length&&<ul>{report.observations.map((o,i)=><li key={i}>{o.frame===null?'Across shots':`Frame ${o.frame}`}: {o.message}</li>)}</ul>}
            <small>These are continuity hints, not proof of identity consistency.</small>
          </>}
        </div>}
        {tab==='Review Artwork'&&sequence&&<details><summary>Frame consistency check</summary>
          {(()=>{
            const compared=rows.map(row=>row.candidates.find(c=>c.id===row.binding?.original_id&&c.prepared)?.prepared??row.candidates.find(c=>c.prepared)?.prepared).filter(x=>x!==null&&x!==undefined);
            const sizes=compared.map(p=>p.geometry.height/p.geometry.h);
            const repeats=compared.length-new Set(compared.map(p=>p.digest)).size;
            return <><p>{compared.length} of {rows.length} frames available for technical comparison. {repeats>0?repeats+' duplicate prepared frame(s).':'No duplicate prepared frames found.'}
              {sizes.length>1&&Math.max(...sizes)-Math.min(...sizes)>.22?' Large change in subject height across prepared frames; inspect before approving.':''}</p>
              <div className="sequence-gallery">{compared.map((p,i)=><img key={p.asset_id+':'+i} loading="lazy" src={media(p.asset_id)} alt={'Prepared comparison '+(i+1)}/>)}</div>
              <small>Technical checks cannot judge artistic or character consistency.</small></>;
          })()}
        </details>}
        {tab==='Review Artwork'&&<button type="button" className="primary" disabled={busy||!rows.some(a=>!a.binding&&a.candidates.some(c=>c.prepared))} onClick={()=>void act('Approving prepared artwork','/approve-frames',scope)}>Approve prepared frames in scope</button>}
        <details className="seq-frames" open={tab!=='Asset Requirements'}><summary><Images size={16}/> <span>Frame details and versions</span><span className="chip">{rows.length}</span></summary>
          <div className="sequence-gallery">{rows.map(row=>{
            const use=row.uses.find(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence))!;
            const name=scopedShots.find(q=>q.id===use.shotId)?.sequences.find(s=>s.id===use.sequenceId)?.name??row.role;
            const shown=row.candidates.find(c=>c.id===row.binding?.original_id)??row.candidates[0],state=row.binding?'approved':row.candidates.length?'candidate':'missing';
            return <article key={row.fingerprint} className={'frame-card is-'+state}>
              <div className={'frame-thumb'+(row.alpha?' checker':'')}>{shown?<img loading="lazy" src={media(shown.prepared?.asset_id??shown.id)} alt=""/>:<span className="asset-empty"><ImageIcon size={24}/><small>Not generated</small></span>}<span className="frame-n">Frame {use.frame+1}</span></div>
              <div className="frame-info"><strong title={name}>{name}</strong><span className={'vi-pill '+(state==='approved'?'approved':state==='candidate'?'locked':'')}>{state==='approved'?'Approved':state==='candidate'?'Candidate':'Missing'}</span></div>
              <details className="soft-details"><summary>Prompt, versions and import</summary>
              <p>{row.prompt}</p><small>{row.negative}</small>
              {row.candidates.map(c=><div key={c.id} className="form">
                <img loading="lazy" src={media(c.prepared?.asset_id??c.id)} alt={name+' frame '+(use.frame+1)}/>
                {c.prepared?<button type="button" disabled={busy||row.binding?.original_id===c.id} onClick={()=>void act('Approving frame version','/approve-frames',{fingerprint:row.fingerprint,candidateId:c.id})}>Use this version</button>:
                  <div className="inline"><button type="button" disabled={busy} onClick={()=>void act('Preparing selected frame','/prepare',{fingerprint:row.fingerprint,candidateId:c.id})}>Prepare this candidate</button>
                    {row.alpha&&<button type="button" disabled={busy} onClick={()=>void act('Segmenting selected frame','/prepare',{fingerprint:row.fingerprint,candidateId:c.id,segment:true})}>Remove complex background (local model)</button>}</div>}
              </div>)}
              <label>Import prepared PNG<input type="file" accept="image/png,.png" disabled={busy||!!upload} onChange={async e=>{
                const file=e.target.files?.[0];if(!file)return;
                setWork('Importing prepared frame');setError('');
                try{await uploadSequenceFrame(project.id,row.fingerprint,file,(done,total)=>setUpload({done,total}));await reload();refresh();setStatus('Frame imported as a candidate. Prepare and approve it before use.');}
                catch(e){setError((e as Error).message);}
                finally{setUpload(null);setWork('');}
              }}/></label>
              {tab==='Generate Visuals'&&row.role==='character'&&<details><summary>Generate with a pose guide</summary>
                <form className="form" onSubmit={e=>{
                  e.preventDefault();const data=new FormData(e.currentTarget);
                  generate({...use,poseAssetId:String(data.get('pose')),poseDetect:data.get('detect')==='on',poseStrength:Number(data.get('strength'))},1,!!row.candidates.length);
                }}>
                  <label>Pose guide from project<select name="pose" required defaultValue="" disabled={busy}><option value="">Choose an imported image</option>
                    {assets.filter(a=>a.scene_id&&sceneIds.has(a.scene_id)&&['image/png','image/jpeg','image/webp'].includes(a.mime)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
                  </select></label>
                  <label><input type="checkbox" name="detect" disabled={busy}/> Extract a pose from a photo; leave off for an existing pose map</label>
                  <label>Pose strength<input name="strength" type="number" min={.1} max={1} step={.05} defaultValue={.7}/></label>
                  {row.uses.length>1&&<p>This requirement is shared. Approving a replacement updates all linked shots.</p>}
                  <button disabled={busy}>Generate pose-guided candidate</button>
                </form>
              </details>}
              </details>
              <button type="button" disabled={busy} onClick={()=>generate({...use,frame:use.frame},1,!!row.candidates.length)}><Wand2 size={14}/> Generate {row.candidates.length?'new candidate':'this frame'}</button>
            </article>;
          })}</div>
        </details>
      </>}
      {!reviewOnly&&view==='Animation'&&tab==='Generate Motion'&&<>
        <p>Motion is assembled from approved frames and the saved timing. Prepare local speech and other timed audio before previewing.</p>
        {selectedMotion&&<form className="form" key={selectedMotion.id+':'+JSON.stringify(sheet.adjustments[selectedMotion.id]??{})} onSubmit={e=>{
          e.preventDefault();const form=new FormData(e.currentTarget);
          void act('Saving motion adjustment','/adjust-motion',{sequenceId:selectedMotion.id,speed:Number(form.get('speed')??1),intensity:Number(form.get('intensity')),...(form.has('start')?{start:Number(form.get('start')),end:Number(form.get('end'))}:{})});
        }}><p>{selectedMotion.name} · local corrections keep approved artwork.</p>
          {selectedMotion.method==='frames'&&<label>Playback speed <input name="speed" aria-label="Motion speed" type="number" min={.5} max={2} step={.05} defaultValue={sheet.adjustments[selectedMotion.id]?.speed??1}/></label>}
          {selectedMotion.kind!=='background'&&<div className="direction-grid">
            <label>Clip start (s)<input name="start" type="number" min={0} max={chosenShot?.seconds} step="any" required defaultValue={sheet.adjustments[selectedMotion.id]?.start??selectedMotion.start}/></label>
            <label>Clip end (s)<input name="end" type="number" min={0} max={chosenShot?.seconds} step="any" required defaultValue={sheet.adjustments[selectedMotion.id]?.end??selectedMotion.end}/></label>
          </div>}
          <label>Motion intensity <input name="intensity" type="number" min={0} max={2} step={.05} defaultValue={sheet.adjustments[selectedMotion.id]?.intensity??1}/></label>
          <div className="inline"><button type="submit" disabled={busy}>Save motion adjustment</button>
            <button type="button" disabled={busy} onClick={()=>void act('Resetting motion adjustment','/adjust-motion',{sequenceId:selectedMotion.id,speed:1,intensity:1})}>Reset</button></div>
        </form>}

        {character&&<details><summary>Automatic face and hand tracking</summary>
          <p>Uses optional installed local landmark models. Analyze approved character frames before tracking overlays.</p>
          <div className="inline">
            <button type="button" disabled={busy} onClick={()=>void act('Analyzing character landmarks','/landmarks',{sequenceId:sequence})}>Analyze character landmarks</button>
            {chosenShot?.sequences.some(s=>s.kind==='dialogue'&&s.subjectId===character.subjectId)&&
              <button type="button" disabled={busy} onClick={()=>void act('Generating aligned mouth artwork','/landmarks',{sequenceId:sequence,enableMouth:true})}>Generate tracked mouth artwork</button>}
            {report?.autoMouth&&<button type="button" disabled={busy} onClick={()=>void act('Disabling generated mouth artwork','/disable-mouth',{sequenceId:sequence})}>Disable generated mouth artwork</button>}
          </div>
          {report?.stale?<p>Tracking is stale. Analyze the current approved frames again.</p>:report&&
            <p>{report.faces} face detections, {report.hands} frames with tracked hands. {report.autoMouth?'Generated mouth artwork is enabled; prepare phoneme-timed dialogue and review it in preview.':''}</p>}
        </details>}
        {selectedLayer&&compatibleParents.length>0&&<details><summary>Attach this layer to a character</summary>
          <form className="form" key={sequence+':'+JSON.stringify(attachment??null)} onSubmit={e=>{
            e.preventDefault();const f=new FormData(e.currentTarget);
            const poses=String(f.get('poses')??'').trim().split('\n').filter(Boolean).map(line=>{
              if(line.trim()==='-')return null;
              const v=line.split(',').map(x=>x.trim());
              return {x:v.length===2&&v[0]?Number(v[0]):NaN,y:v.length===2&&v[1]?Number(v[1]):NaN};
            });
            void act('Saving layer attachment','/attach-layer',{sequenceId:sequence,parent:f.get('parent'),x:Number(f.get('x')),y:Number(f.get('y')),scale:Number(f.get('scale')),track:f.get('track'),poses});
          }}>
            <label>Parent character<select name="parent" defaultValue={attachment?.parent??compatibleParents[0]?.id}>{compatibleParents.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>Anchor source<select name="track" defaultValue={attachment?.track??''}><option value="">Manual anchors</option>
              {selectedLayer.kind==='object'?<><option value="left-hand">Tracked left hand</option><option value="right-hand">Tracked right hand</option></>:
                <option value={selectedLayer.kind==='mouth'?'mouth':'face'}>{selectedLayer.kind==='mouth'?'Tracked mouth':'Tracked face'}</option>}
            </select></label>
            <label>Anchor left to right<input name="x" type="range" min={0} max={1} step={.01} defaultValue={attachment?.x??.5}/></label>
            <label>Anchor top to bottom<input name="y" type="range" min={0} max={1} step={.01} defaultValue={attachment?.y??.24}/></label>
            <label>Size relative to character<input name="scale" type="range" min={.01} max={1} step={.01} defaultValue={attachment?.scale??.12}/></label>
            <label>Optional anchor per character frame (x,y from 0 to 1; use a dash to inherit)<textarea name="poses" rows={3} defaultValue={attachment?.poses.map(p=>p?p.x+','+p.y:'-').join('\n')??''}/></label>
            <button disabled={busy}>Save attachment</button>
            {attachment&&<button type="button" disabled={busy} onClick={()=>void act('Removing layer attachment','/attach-layer',{sequenceId:sequence,parent:''})}>Detach</button>}
          </form>
        </details>}
        <button type="button" disabled={busy||!displayAudio.some(a=>!a.hasAudio)} onClick={()=>void act('Preparing timed audio','/audio',scope)}>Prepare timed audio</button>
        {!!displayAudio.length&&<details><summary>Audio sources</summary>{displayAudio.map(a=>{
          const planShot=sheet.shots.find(q=>q.id===a.shotId);
          const localScene=scenes.find(s=>s.id===planShot?.localSceneId);
          return <div className="form" key={a.id}><strong>{a.title} · {a.hasAudio?'Ready':'Not prepared'}</strong>
            {a.kind==='dialogue'&&a.language==='English'&&<label>Local voice for this character<select disabled={busy} value={a.voice} onChange={e=>void act('Saving character voice','/voice',{sequenceId:a.id,voice:e.target.value})}>
              {['slt','kal','awb','rms'].map(name=><option key={name} value={'cmu_us_'+name}>Flite {name.toUpperCase()} (English, must be installed)</option>)}
            </select></label>}
            {['dialogue','narration'].includes(a.kind)&&<div className="inline">
              <small>{a.engine? a.language+' · '+a.engine+' local speech': 'No local '+a.language+' voice configured. Import a recording.'}</small>
              {a.engine&&a.hasAudio&&<button type="button" disabled={busy} onClick={()=>{
                if(window.confirm('Replace this cue with locally synthesized speech? The original recording is kept.'))
                  void act('Regenerating local speech','/audio',{sequenceId:a.id,replaceSpeech:true});
              }}>Regenerate this cue</button>}
            </div>}
            <form className="form" onSubmit={e=>{
              e.preventDefault();const data=new FormData(e.currentTarget);
              void act('Assigning recording','/audio',{sequenceId:a.id,sourceId:data.get('recording'),analyse:data.get('analysis')==='on'});
            }}>
              <label>Existing recording<select required name="recording" defaultValue="" disabled={busy}>
                <option value="">Choose WAV or MP3</option>{assets.filter(x=>['audio/wav','audio/mpeg'].includes(x.mime)&&x.scene_id&&sceneIds.has(x.scene_id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              {a.kind==='dialogue'&&<label><input type="checkbox" name="analysis" disabled={busy}/> Analyze mouth timing with local Rhubarb (approximate; review the result)</label>}
              <button disabled={busy}>Assign recording</button>
            </form>
            {localScene&&<label>Import recording<input type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" disabled={busy||!!upload} onChange={async e=>{
              const file=e.target.files?.[0];if(!file)return;
              setWork('Importing audio');setError('');
              try{await uploadSound(localScene.id,'voice',file,(done,total)=>setUpload({done,total}));refresh();setStatus('Recording imported. Assign it in the audio source list.');}
              catch(e){setError(e instanceof Error?e.message:'Could not import audio.');}
              finally{setUpload(null);setWork('');}
            }}/></label>}
          </div>;
        })}</details>}
        <button className="primary" type="button" disabled={busy} onClick={()=>{setTab('Scene Preview');void act('Assembling preview','/preview',{all:!(scene||shot),sceneId:scene||undefined,shotId:shot||undefined},true);}}>Generate motion preview</button>
      </>}
      {(reviewOnly||view==='Animation'&&(tab==='Scene Preview'||tab==='Review & Approval'))&&<>
        <button className="primary" type="button" disabled={busy} onClick={()=>void act('Assembling preview','/preview',{all:!(scene||shot),sceneId:scene||undefined,shotId:shot||undefined},true)}>Preview {shot?'selected shot':scene?'selected scene':'all scenes'}</button>
        {preview&&<details><summary>Read-only production timeline</summary><ol>{preview.shots.map(q=><li key={q.id}>
          <strong>{q.title}</strong> · {q.playStart.toFixed(2)}s–{q.playEnd.toFixed(2)}s
          <ul>{[...q.layers.map(l=>({id:l.id,label:l.kind,start:l.start,end:l.end})),...q.audio.map((a,i)=>({id:'audio'+i,label:'audio',start:a.start,end:a.start+a.duration}))].map(t=><li key={t.id}>
            {t.label} · {(q.playStart+t.start).toFixed(2)}s–{(q.playStart+t.end).toFixed(2)}s
          </li>)}</ul></li>)}</ol></details>}
        {preview&&<SequencePlayer key={preview.shots.map(q=>q.id).join('-')} data={preview} format={project.format}/>}
        {(!reviewOnly&&tab==='Review & Approval')&&<button type="button" disabled={busy||!scopeReady.some(q=>q.ready&&!q.approved)} onClick={()=>void act('Approving shot versions','/approve-shots',{sceneId:scene||undefined,shotId:shot||undefined})}>{scene||shot?'Approve selected shots':'Approve all ready shots'}</button>}
        <ol className="seq-shots">{scopeReady.map(q=><li key={q.id}><strong>{scopedShots.find(s=>s.id===q.id)?.title}</strong><span className={'vi-pill '+(q.approved?'approved':q.ready?'locked':'')}>{q.approved?'Approved':q.ready?'Ready to review':q.reason}</span></li>)}</ol>
      </>}
    </>}
    {work&&<Progress label={work} done={upload?.done} total={upload?.total}/>}
    {current?.detail&&<p className="muted">{current.detail}</p>}
    {status&&<p role="status">{status}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
  </section>;
}
