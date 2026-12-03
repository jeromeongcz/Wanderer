import {SequenceComposition} from './sequence-composition.tsx';
import {ImagePromptInspector,ReferenceWorkspace} from './imagegen-inspector.tsx';
import {useEffect,useRef,useState} from 'react';
import {request,uploadSound,uploadSequenceFrame} from './api.ts';
import {Progress} from './progress.tsx';
import {drawSequence,sequenceFrame} from '../shared/sequence-frame.ts';
import type {Attachment,SequenceShot} from '../shared/sequence-frame.ts';
import type {Asset,Job,Project,Scene,ImageGenRequirement,ImageGenResult} from '../shared/model.ts';
import type {Sequence} from '../shared/sequences.ts';

type Use={sceneId:string;shotId:string;sequenceId:string;frame:number};
type Candidate={id:string;outdated?:boolean;alpha:boolean;model:string;meta?:ImageGenResult['meta']&{checkpoint?:string;method?:string;reference?:{asset:string}|null};prepared:{asset_id:string;digest:string;geometry:{w:number;h:number;x:number;y:number;width:number;height:number}}|null};
type Frame={fingerprint:string;baseFingerprint:string;referenceOutdated:boolean;role:string;alpha:boolean;prompt:string;negative:string;uses:Use[];candidateCount:number;candidates:Candidate[];binding:{asset_id:string;original_id:string}|null};
type Shot={id:string;sceneId:string;localSceneId:string|null;sceneTitle:string;title:string;seconds:number;sequences:Sequence[]};
type Decision={id:string;sceneId:string;approved:boolean;ready:boolean;reason?:string;fingerprint?:string};
type Sheet={references:ImageGenRequirement[];referenceCandidates:ImageGenResult[];shots:Shot[];assets:Frame[];summary:{unsupported:number;missing:number;estimatedSeconds:number;estimate:string;exceedsBudget:boolean};budget:number|null;
  landmarks:Record<string,{stale:boolean;autoMouth:boolean;frames?:number;faces?:number;hands?:number;poses?:number;comparisons?:number;observations?:{frame:number|null;message:string}[]}>;attachments:Record<string,Attachment>;adjustments:Record<string,{speed:number;intensity:number;start?:number;end?:number}>;audio:{id:string;title:string;shotId:string;hasAudio:boolean;kind:string;voice:string;language:string;engine:string|null;assetId:string|null;versions:{id:string|null;assetId:string;duration:number;created:number;compatible:boolean;source:string}[]}[];approvals:{visuals:boolean;compose:boolean;shots:Decision[]}};
type Preview={seconds:number;reviewVersions?:Record<string,string>|null;shots:(SequenceShot&{playStart:number;playEnd:number;title:string;cues:{start:number;end:number;text:string}[];audio:{src:string;start:number;duration:number;offset:number;gain:number}[]})[]};
type Scope={sceneId?:string;shotId?:string;sequenceId?:string;frame?:number};
const media=(id:string)=>'/api/assets/'+encodeURIComponent(id);

function SequencePlayer({data,format}:{data:Preview;format:string}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const time=useRef(0), playing=useRef(false);
  const audio=useRef(new Map<string,HTMLAudioElement>());
  const [isPlaying,setPlaying]=useState(false),[buffering,setBuffering]=useState(true),[failure,setFailure]=useState('');
  const [at,setAt]=useState(0),[caption,setCaption]=useState(''),[retry,setRetry]=useState(0);
  const [w,h]=format==='9:16'?[360,640]:format==='1:1'?[540,540]:[768,432];
  useEffect(()=>{
    time.current=0;playing.current=false;setAt(0);setPlaying(false);setCaption('');
  },[data]);
  useEffect(()=>{
    const ctx=canvas.current?.getContext('2d');if(!ctx)return;
    const pool=new Map<string,HTMLImageElement>(),pending=new Map<string,HTMLImageElement>(),failed=new Set<string>();
    const activeAudio=audio.current,startingAudio=new Set<HTMLAudioElement>();
    let raf=0,last=0,lastText=0,drawn=-1,gone=false,waiting=true;
    setFailure('');setBuffering(true);
    const shotAt=(t:number)=>data.shots.find(q=>t>=q.playStart&&t<q.playEnd)??data.shots[0];
    const framesAt=(t:number)=>{
      const shot=shotAt(t);
      return new Set(shot?.layers.flatMap(l=>{const f=sequenceFrame(l,t-shot.playStart+(shot.sourceOffset??0));return f?[f.src]:[];})??[]);
    };
    const load=(id:string)=>{
      if(pool.has(id)||pending.has(id)||failed.has(id)||pending.size>=6)return;
      const image=new Image();pending.set(id,image);image.src=media(id);
      void image.decode().then(()=>{if(!gone)pool.set(id,image);},()=>{if(!gone)failed.add(id);}).finally(()=>pending.delete(id));
    };
    const pauseAudio=()=>{for(const node of activeAudio.values())node.pause();};
    const stop=(message:string)=>{playing.current=false;setPlaying(false);setFailure(message);pauseAudio();};
    const render=(now:number)=>{
      const advancing=playing.current&&last&&!waiting;
      const next=Math.min(data.seconds,time.current+(advancing?Math.min(0.1,(now-last)/1000):0));
      const t=Math.max(0,Math.min(next,data.seconds-1e-6));
      if(!playing.current&&!waiting&&t===drawn){pauseAudio();last=now;raf=requestAnimationFrame(render);return;}
      const required=framesAt(t),lookahead=framesAt(Math.min(t+.18,data.seconds-1e-6));
      const retained=new Set([...required,...lookahead,...framesAt(Math.max(0,t-.10))]);
      for(const id of [...required,...lookahead])load(id);
      // Keep currently visible and nearby frames plus a small LRU of decoded images.
      for(const id of retained){const image=pool.get(id);if(image){pool.delete(id);pool.set(id,image);}}
      for(const id of pool.keys()){if(pool.size<=32)break;if(!retained.has(id))pool.delete(id);}
      const missing=[...required].filter(id=>!pool.has(id));
      if(missing.some(id=>failed.has(id))){
        stop('A saved preview frame could not load. Retry preview or replace the missing artwork.');
        setBuffering(false);return;
      }
      if(waiting!==!!missing.length){waiting=!!missing.length;setBuffering(waiting);}
      if(waiting){pauseAudio();last=now;
        // Retain the exact next playback position while buffering instead of skipping it.
        time.current=next;raf=requestAnimationFrame(render);return;
      }
      last=now;time.current=next;
      const shot=shotAt(t);
      if(shot){
        const local=t-shot.playStart;
        drawSequence(ctx,w,h,shot,pool,local);drawn=t;
        const used=new Set<string>();
        for(const [i,track] of shot.audio.entries()){
          if(next>=data.seconds||local<track.start||local>=track.start+track.duration)continue;
          const key=shot.id+':'+i;used.add(key);
          let node=activeAudio.get(key);
          if(!node){node=new Audio(media(track.src));activeAudio.set(key,node);}
          node.volume=track.gain;const offset=track.offset+local-track.start;
          if(Math.abs(node.currentTime-offset)>.18&&node.readyState>=1)node.currentTime=offset;
          if(!playing.current){node.pause();continue;}
          if(node.paused&&!startingAudio.has(node)){
            const target=node;startingAudio.add(target);
            void target.play().catch(e=>{
              if(!gone&&playing.current&&e?.name!=='AbortError')stop('Preview audio could not play. Check browser audio permissions or retry playback.');
            }).finally(()=>startingAudio.delete(target));
          }
        }
        for(const [key,node] of activeAudio)if(!used.has(key)){node.pause();activeAudio.delete(key);node.removeAttribute('src');node.load();}
        if(!lastText||now-lastText>70||next>=data.seconds){
          setAt(next);setCaption(shot.cues.filter(c=>local>=c.start&&local<c.end).map(c=>c.text).join(' · '));lastText=now;
        }
      }
      if(playing.current&&next>=data.seconds){playing.current=false;setPlaying(false);}
      raf=requestAnimationFrame(render);
    };
    raf=requestAnimationFrame(render);
    return ()=>{gone=true;cancelAnimationFrame(raf);pauseAudio();activeAudio.clear();for(const image of pending.values())image.removeAttribute('src');};
  },[data,h,w,retry]);
  return <section className="form" aria-label="Sequence preview">
    <canvas ref={canvas} width={w} height={h} className="sequence-preview" aria-label="Animated sequence"/>
    {buffering&&<Progress label="Buffering preview frames"/>}
    {failure&&<div className="inline"><p role="alert" className="error">{failure}</p><button type="button" onClick={()=>setRetry(x=>x+1)}>Retry preview</button></div>}
    <p className="muted sequence-caption">{caption||' '}</p>
    <div className="inline"><button type="button" disabled={!!failure||buffering&&!isPlaying} onClick={()=>{
      if(!playing.current&&time.current>=data.seconds){time.current=0;setAt(0);}playing.current=!playing.current;setPlaying(playing.current);
    }}>{isPlaying?'Pause preview':'Play preview'}</button>
      <label>Position <input type="range" aria-label="Preview position" min={0} max={data.seconds} step={.01} value={at} onChange={e=>{time.current=+e.target.value;setAt(time.current);}}/></label>
      <small>{at.toFixed(2)} / {data.seconds.toFixed(2)}s</small></div>
  </section>;
}

export function SequenceProduction({project,scenes,assets,jobs,refresh,online,openImageSettings,openJobs,reviewOnly=false}:{project:Project;scenes:Scene[];assets:Asset[];jobs:Job[];refresh:()=>void;online:boolean;openImageSettings?:()=>void;openJobs?:()=>void;reviewOnly?:boolean}){
  const base='/projects/'+project.id+'/sequences';
  const [timelineDirty,setTimelineDirty]=useState(false);
  const operation=useRef(false);
  const [referenceFocus,setReferenceFocus]=useState<string[]>([]);
  const [sheet,setSheet]=useState<Sheet|null>(null),[error,setError]=useState(''),[status,setStatus]=useState(''),[work,setWork]=useState('');
  const [view,setView]=useState('Visuals'),[tab,setTab]=useState('Asset Requirements');
  const [history,setHistory]=useState<Record<string,{items:Candidate[];next:number|null}>>({});
  const [scene,setScene]=useState(''),[shot,setShot]=useState(''),[sequence,setSequence]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null),[upload,setUpload]=useState<{done:number;total:number}|null>(null);
  const sceneIds=new Set(scenes.map(s=>s.id));
  const relevant=jobs.filter(j=>(j.project_id===project.id||!!j.scene_id&&sceneIds.has(j.scene_id))&&/Sequence visuals|Prepare sequence|Analyze sequence|Local image/.test(j.name));
  const active=relevant.find(j=>j.state==='running');
  const current=relevant[0];
  const jobsKey=relevant.slice(0,4).map(j=>[j.id,j.state]).join('|');
  useEffect(()=>{
    let live=true;
    request<Sheet>(base).then(x=>{if(live)setSheet(x);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[base,jobsKey]);
  const reload=async()=>{setSheet(await request<Sheet>(base));setHistory({});};
  async function moreVersions(row:Frame){
    setWork('Loading artwork versions');setError('');
    try{
      const prior=history[row.fingerprint];
      const page=await request<{items:Candidate[];next:number|null}>(base+'/history/'+row.fingerprint+(prior?.next?'?before='+prior.next:''));
      setHistory(v=>({...v,[row.fingerprint]:{items:[...(prior?.items??[]),...page.items],next:page.next}}));
    }catch(e){setError((e as Error).message);}finally{setWork('');}
  }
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
  const prepared=rows.filter(x=>!x.binding&&x.candidates.some(c=>c.prepared)).length;
  const unprepared=rows.filter(x=>!x.binding&&x.candidates.length&&!x.candidates.some(c=>c.prepared)).length;
  const approved=rows.filter(x=>x.binding).length;
  const scopeKind=sequence?'sequence':shot?'shot':scene?'scene':'project';
  const scopeTitle=sequence?(scopedShots.flatMap(q=>q.sequences).find(x=>x.id===sequence)?.name??'Selected sequence'):
    shot?(scopedShots[0]?.title??'Selected shot'):scene?(scopedShots[0]?.sceneTitle??'Selected scene'):'All scenes';
  const overBudget=sheet?.budget!=null&&missing>0&&sheet.assets.length-sheet.summary.missing+missing>sheet.budget;
  const scopeHelp=!online?'Reconnect to Wanderer to generate artwork.':active?'A local production job is running.':overBudget?'This selection exceeds the saved image budget. Select a smaller scope or update the budget in Creative Studio.':
    !rows.length?'No images are required for this selection. Motion and audio sequences do not generate still artwork.':
    missing?missing+' missing '+(missing===1?'image':'images')+'. Already generated or approved artwork is kept.':
    unprepared||prepared?'No missing images. Prepare or review your existing artwork.':'All artwork in this selection is approved.';
  function resetScopeFeedback(){setPreview(null);setError('');setStatus('');setReferenceFocus([]);}

  async function act(name:string,path:string,params:unknown,previewMode=false){
    if(operation.current)return;
    operation.current=true;setError('');setStatus('');setWork(name);
    if(previewMode)setPreview(null);
    try{
      if(previewMode)setPreview(await request<Preview>(base+path,params));
      else{
        const result=await request<{message?:string;referenceIds?:string[];id?:string}>(base+path,params);
        setPreview(null);
        if(path==='/production-assets'){
          setReferenceFocus(result.referenceIds??[]);
          setTab(result.referenceIds?.length?'References':'Generate Artwork');
        }
        refresh();await reload();
        setStatus(result.message??(result.id&&path==='/production-assets'?'Artwork generation queued for this selection. Track it in Jobs.':name+' submitted. See Jobs for any background work.'));
      }
    }catch(e){
      setError(e instanceof Error?e.message:'The sequence action did not finish.');
      if(path==='/approve-shots'){setPreview(null);await reload().catch(()=>{});}
    }
    finally{operation.current=false;setWork('');}
  }
  function generate(params:Scope&Record<string,unknown>,n:number,replace=false){
    if((replace||n>3)&&!window.confirm(replace?'Generate a new candidate for this frame? The approved version will be kept.':'Generate '+n+' local images? ComfyUI runs one at a time.'))return;
    void act('Generating sequence visuals','',{...params,replace,confirm:replace||n>3});
  }
  function show(which:string){
    setView(which);setTab(which==='Visuals'?'Asset Requirements':'Generate Motion');setPreview(null);
  }
  const actions=view==='Visuals'?['Asset Requirements','References','Generate Artwork','Prepare Assets','Review Artwork']:['Generate Motion','Scene Preview','Review & Approval'];
  const scopeReady=sheet?.approvals.shots.filter(q=>scopedShots.some(s=>s.id===q.id))??[];
  return <section className="panel form sequence-production-panel" aria-label={reviewOnly?'Automatic composition':'Automatic sequence production'}>
    {reviewOnly?<><h2>Automatic composition</h2><p>Start with the automatic cut, or refine the timeline below.</p></>:<>
      <div className="sequence-workspace-heading">
        <div><h2>Sequence Production</h2><p className="muted">Choose what to produce, generate missing artwork, then preview and approve the motion.</p></div>
        <div className="inline" aria-label="Production workspaces">{['Visuals','Animation'].map(name=><button type="button" key={name} aria-pressed={view===name} disabled={!!work} onClick={()=>show(name)}>{name}</button>)}</div>
      </div>
    </>}
    {!sheet&&!error&&<Progress label="Reading approved sequence plan"/>}
    {sheet&&<>
      {reviewOnly&&sheet.approvals.visuals&&<SequenceComposition base={base} disabled={busy} onDirty={setTimelineDirty} onSaved={()=>{setPreview(null);void reload().catch(e=>setError(e.message));refresh();}}/>}
      <div className={reviewOnly?'direction-grid':'direction-grid sequence-scope-filters'} aria-label="Production selection">
        <label>Scene<select aria-label="Scene" disabled={!!work} value={scene} onChange={e=>{setScene(e.target.value);setShot('');setSequence('');resetScopeFeedback();}}>
          <option value="">All scenes</option>{[...new Map(sheet.shots.map(q=>[q.sceneId,q.sceneTitle]))].map(([id,title])=><option key={id} value={id}>{title}</option>)}
        </select></label>
        <label>Shot<select aria-label="Shot" disabled={!!work} value={shot} onChange={e=>{setShot(e.target.value);setSequence('');resetScopeFeedback();}}><option value="">All shots</option>
          {sheet.shots.filter(q=>!scene||q.sceneId===scene).map(q=><option key={q.id} value={q.id}>{q.title} ({q.seconds}s)</option>)}</select></label>
        {!reviewOnly&&<label>Sequence<select aria-label="Sequence" disabled={!!work} value={sequence} onChange={e=>{setSequence(e.target.value);resetScopeFeedback();}}><option value="">All sequences</option>
          {scopedShots.flatMap(q=>q.sequences).map(s=><option key={s.id} value={s.id}>{s.name} · {s.kind}</option>)}</select></label>}
      </div>
      {!reviewOnly&&view==='Visuals'&&<section className="sequence-scope-card" aria-label="Generate artwork for selection">
        <div className="sequence-scope-copy">
          <small>{scopeKind.toUpperCase()} SELECTION</small>
          <h3>{scopeTitle}</h3>
          <p id="sequence-generation-help">{scopeHelp}</p>
          {!!rows.length&&<div className="sequence-counts" aria-label="Artwork progress">
            <span><strong>{missing}</strong> missing</span><span><strong>{unprepared}</strong> to prepare</span>
            <span><strong>{prepared}</strong> to review</span><span><strong>{approved}</strong> approved</span>
          </div>}
        </div>
        <div className="sequence-scope-actions">
          <button type="button" className="primary" aria-describedby="sequence-generation-help" disabled={busy||!missing||overBudget} onClick={()=>{
            if(missing>3&&!window.confirm('Generate artwork for '+scopeTitle+'? Up to '+missing+' missing images. Required references may need approval first.'))return;
            void act('Checking references and starting artwork','/production-assets',{...scope,confirm:true});
          }}>Generate {scopeKind==='project'?'all scenes':scopeKind+' artwork'}</button>
          {!missing&&!!(unprepared||prepared)&&<button type="button" onClick={()=>setTab(unprepared?'Prepare Assets':'Review Artwork')}>{unprepared?'Prepare existing artwork':'Review existing artwork'}</button>}
          {openJobs&&<button type="button" onClick={openJobs}>View jobs</button>}
        </div>
      </section>}
      {work&&<Progress label={work} done={upload?.done} total={upload?.total}/>}
      {active&&<div className="sequence-job-row"><Progress label={active.stage} done={active.done} total={active.total}/><button type="button" disabled={!!work} onClick={async()=>{try{await request('/jobs/'+active.id+'/cancel',{});refresh();}catch(e){setError((e as Error).message);}}}>Cancel job</button></div>}
      {status&&<p role="status">{status}</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      {view==='Visuals'&&openImageSettings&&((error&&/comfy|checkpoint|model|adapter|controlnet|clip vision/i.test(error))||current?.state==='failed'&&!!current.detail)&&
        <div className="inline">{current?.state==='failed'&&current.detail&&<p className="muted">{current.detail}</p>}<button type="button" onClick={openImageSettings}>Open Image Generation settings</button></div>}
      {!reviewOnly&&<nav className="sequence-sections" aria-label="Workspace sections">{actions.map(name=><button type="button" key={name} aria-pressed={tab===name} disabled={!!work} onClick={()=>{setTab(name);setPreview(null);}}>{name}</button>)}</nav>}
      {!reviewOnly&&view==='Visuals'&&<>
        {tab==='Asset Requirements'&&<>
          <p className="muted">These are image assets, not rendered video frames. Estimated project generation: {Math.ceil(sheet.summary.estimatedSeconds/60)} min ({sheet.summary.estimate}).{sheet.budget!==null?' Project image budget: '+sheet.budget+'.':''}</p>
          <details><summary>Inspect shot readiness</summary>
            {scopeReady.map(q=><p key={q.id}>{scopedShots.find(s=>s.id===q.id)?.title} · {q.ready?'Ready':q.reason}</p>)}
          </details>
        </>}
        {tab==='References'&&<>
          {!!referenceFocus.length&&<div className="inline"><strong>References needed for {scopeTitle}</strong><button type="button" onClick={()=>setReferenceFocus([])}>Show all references</button></div>}
          <ReferenceWorkspace projectId={project.id} rows={sheet.references} focusIds={referenceFocus} results={sheet.referenceCandidates} busy={busy} onChange={async()=>{await reload();refresh();}}/>
        </>}
        {tab==='Prepare Assets'&&<button type="button" className="primary" disabled={busy||!rows.some(a=>a.candidates.length&&!a.candidates[0]?.prepared)} onClick={()=>void act('Preparing frames','/prepare',scope)}>Prepare generated frames</button>}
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
        {tab!=='Asset Requirements'&&<details open={!!sequence}><summary>Frame details and versions</summary>
          <div className="sequence-gallery">{rows.map(row=>{
            const use=row.uses.find(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence))!;
            const name=scopedShots.find(q=>q.id===use.shotId)?.sequences.find(s=>s.id===use.sequenceId)?.name??row.role;
            const older=history[row.fingerprint];
            const candidates=[...new Map([...(older?.items??[]),...row.candidates].map(c=>[c.id,c])).values()];
            return <details key={row.fingerprint}><summary>{name} · frame {use.frame+1} · {row.binding?'Approved':row.candidates.length?'Candidate':'Missing'}</summary>
              {row.referenceOutdated&&<p className="warn-text">This frame needs a current identity reference. Earlier approved artwork is kept in history.</p>}<p>{row.prompt}</p><small>{row.negative}</small>
              <ImagePromptInspector base={base} scope={use} assets={assets.filter(a=>!!a.scene_id&&sceneIds.has(a.scene_id)&&['image/png','image/jpeg','image/webp'].includes(a.mime))} references={sheet.references} busy={busy} onGenerate={options=>generate({...use,...options},1,!!row.candidates.length)}/>

              {candidates.map(c=><div key={c.id} className="form">
                {c.id===row.binding?.original_id&&<strong>Currently approved</strong>}
                <img loading="lazy" src={media(c.prepared?.asset_id??c.id)} alt={name+' frame '+(use.frame+1)}/>
                {c.meta&&<><small>{c.meta.checkpoint??c.model} · {c.meta.method??'import'} · seed {c.meta.seed} · reference {c.meta.reference?.asset??'none'}</small>{c.meta.flags?.map((f,i)=><small className="warn-text" key={i}>{f}</small>)}</>}

                {c.outdated?<small className="warn-text">Earlier reference version. Kept for comparison only.</small>:c.prepared?<button type="button" disabled={busy||row.binding?.original_id===c.id} onClick={()=>void act('Approving frame version','/approve-frames',{fingerprint:row.fingerprint,candidateId:c.id})}>Use this version</button>:
                  <div className="inline"><button type="button" disabled={busy} onClick={()=>void act('Preparing selected frame','/prepare',{fingerprint:row.fingerprint,candidateId:c.id})}>Prepare this candidate</button>
                    {row.alpha&&<button type="button" disabled={busy} onClick={()=>void act('Segmenting selected frame','/prepare',{fingerprint:row.fingerprint,candidateId:c.id,segment:true})}>Remove complex background (local model)</button>}</div>}
              </div>)}
              {(candidates.length<row.candidateCount||row.fingerprint!==row.baseFingerprint)&&(!older||older.next!==null)&&<button type="button" disabled={busy} onClick={()=>void moreVersions(row)}>Load earlier artwork versions</button>}
              <label>Import prepared PNG<input type="file" accept="image/png,.png" disabled={busy||!!upload} onChange={async e=>{
                const file=e.target.files?.[0];if(!file)return;
                setWork('Importing prepared frame');setError('');
                try{await uploadSequenceFrame(project.id,row.fingerprint,file,(done,total)=>setUpload({done,total}));await reload();refresh();setStatus('Frame imported as a candidate. Prepare and approve it before use.');}
                catch(e){setError((e as Error).message);}
                finally{setUpload(null);setWork('');}
              }}/></label>
              {tab==='Generate Artwork'&&row.role==='character'&&<details><summary>Generate with a pose guide</summary>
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
              <button type="button" disabled={busy} onClick={()=>generate({...use,frame:use.frame},1,!!row.candidates.length)}>Generate {row.candidates.length?'new candidate':'this frame'}</button>
              {Number.isInteger(row.candidates[0]?.meta?.seed)&&<button type="button" disabled={busy} onClick={()=>generate({...use,frame:use.frame,seed:row.candidates[0]?.meta?.seed},1,true)}>Reuse previous seed</button>}
            </details>;
          })}</div>
        </details>}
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
            {a.assetId&&<audio controls preload="none" src={media(a.assetId)} aria-label={a.title+' current recording'}/>}
            {!!a.versions.length&&<details><summary>Recording history ({a.versions.length})</summary>{a.versions.map((v,i)=><div key={v.id??v.assetId+i} className="form">
              <small>{v.source} · {v.duration.toFixed(2)}s · {v.compatible?'Matches current cue':'Earlier script, voice or timing'}</small>
              <audio controls preload="none" src={media(v.assetId)} aria-label={a.title+' earlier recording'}/>
              {v.compatible&&v.id&&<button type="button" disabled={busy} onClick={()=>void act('Restoring previous recording','/audio-restore',{sequenceId:a.id,versionId:v.id})}>Restore recording</button>}
            </div>)}</details>}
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
              const transcript=String(data.get('transcript')??'').trim();
              void act('Assigning recording','/audio',{sequenceId:a.id,sourceId:data.get('recording'),analyse:data.get('analysis')==='on',...(transcript?{transcript}:{})});
            }}>
              <label>Existing recording<select required name="recording" defaultValue="" disabled={busy}>
                <option value="">Choose WAV or MP3</option>{assets.filter(x=>['audio/wav','audio/mpeg'].includes(x.mime)&&x.scene_id&&sceneIds.has(x.scene_id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              {['narration','dialogue'].includes(a.kind)&&<label>Recording transcript for captions (optional)<textarea name="transcript" maxLength={500} rows={2} disabled={busy} placeholder="Leave blank to use the approved script."/></label>}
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
        <button className="primary" type="button" disabled={busy||timelineDirty} onClick={()=>void act('Assembling preview','/preview',{composition:reviewOnly,all:!(scene||shot),sceneId:scene||undefined,shotId:shot||undefined},true)}>Preview {shot?'selected shot':scene?'selected scene':'all scenes'}</button>
        {preview&&<details><summary>Read-only production timeline</summary><ol>{preview.shots.map(q=><li key={q.id}>
          <strong>{q.title}</strong> · {q.playStart.toFixed(2)}s–{q.playEnd.toFixed(2)}s
          <ul>{[...q.layers.map(l=>({id:l.id,label:l.kind,start:l.start,end:l.end})),...q.audio.map((a,i)=>({id:'audio'+i,label:'audio',start:a.start,end:a.start+a.duration}))].map(t=><li key={t.id}>
            {t.label} · {(q.playStart+t.start).toFixed(2)}s–{(q.playStart+t.end).toFixed(2)}s
          </li>)}</ul></li>)}</ol></details>}
        {preview&&<SequencePlayer key={preview.shots.map(q=>q.id).join('-')} data={preview} format={project.format}/>}
        {(!reviewOnly&&tab==='Review & Approval')&&<button type="button" disabled={busy||!scopeReady.some(q=>q.ready&&!q.approved)||!!(scene||shot)&&scopeReady.some(q=>!q.ready)} onClick={()=>void act('Approving shot versions','/approve-shots',{
          sceneId:scene||undefined,shotId:shot||undefined,expectedVersions:preview?.reviewVersions??
            Object.fromEntries(scopeReady.flatMap(s=>s.ready&&s.fingerprint?[[s.id,s.fingerprint]]:[])),
        })}>{shot?'Approve selected shot':scene?'Approve selected scene':'Approve all ready shots'}</button>}
        <ol className="art-links">{scopeReady.map(q=><li key={q.id}>{scopedShots.find(s=>s.id===q.id)?.title} · {q.approved?'Approved':q.ready?'Ready to review':q.reason}</li>)}</ol>
      </>}
    </>}
    {!sheet&&error&&<div className="form"><p role="alert" className="error">{error}</p><button type="button" disabled={!!work||!online} onClick={async()=>{setWork('Refreshing production plan');try{await reload();setError('');}catch(e){setError((e as Error).message);}finally{setWork('');}}}>Reload production plan</button>{work&&<Progress label={work}/>}</div>}
  </section>;
}
