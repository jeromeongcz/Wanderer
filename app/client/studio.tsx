import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Bell, Check, ChevronRight, CircleAlert, Clapperboard, Film, Folder, House,
  Image, Layers, Menu, Palette, Plus, Settings as Gear, Sparkles, Upload, X } from 'lucide-react';
import { accepted, request, upload } from './api.ts';
import { Elapsed, JobProgress, Progress } from './progress.tsx';
import { Settings, useSettings } from './settings.tsx';
import { formats, kinds, steps } from '../shared/model.ts';
import type { Asset, Job, Project, Scene, State } from '../shared/model.ts';

const initial:State={projects:[],scenes:[],assets:[],jobs:[],notices:[],unread:0};
const nav=[['Home',House],['Create Video',Sparkles],['Projects',Folder],['Assets',Image],['Series',Layers],['Settings',Gear]] as const;
type Page=typeof nav[number][0]|'Workspace';
type DialogType='jobs'|'notices'|'scene'|'rename'|null;
const mediaPath=(asset:Asset)=>'/api/assets/'+asset.id;
const date=(ms:number)=>new Date(ms).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
const projectFromHash=()=>location.hash.startsWith('#project=')?location.hash.slice(9):'';
const errorMessage=(e:unknown)=>e instanceof Error?e.message:'Something went wrong.';

function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current; el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();close();}}>
    <div className="dialog-title"><h2 id="dialog-title">{title}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></div>
    {children}
  </dialog>;
}

function ProjectForm({submit,busy}:{submit:(v:unknown)=>void;busy:boolean}) {
  const go=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    submit({title:f.get('title'),format:f.get('format'),kind:f.get('kind')});
  };
  return <form className="panel form" onSubmit={go}>
    <h2>Start a new video</h2>
    <p>Give your project a name, then build the story one scene at a time.</p>
    <label>Project title<input name="title" maxLength={100} placeholder="The Witch’s Awakening" required autoFocus/></label>
    <label>Content type<select name="kind">{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
    <label>Aspect ratio<select name="format">{formats.map(f=><option key={f}>{f}</option>)}</select></label>
    <button className="primary" disabled={busy}><Plus size={17}/> Create project</button>
    {busy&&<Progress label="Saving project"/>}
  </form>;
}

function Preview({asset,format}:{asset:Asset|undefined;format:string}){
  const [status,setStatus]=useState(asset?'loading':'idle');
  const presentation=asset?.mime.startsWith('video/')?
    <video controls preload="metadata" playsInline src={mediaPath(asset)} onLoadedMetadata={()=>setStatus('ready')} onError={()=>setStatus('error')}/>:
    asset?<img src={mediaPath(asset)} alt={asset.name} onLoad={()=>setStatus('ready')} onError={()=>setStatus('error')}/>:null;
  return <div className="preview" data-format={format}>
    {presentation??<div className="preview-empty"><div className="orb"><Film size={28}/></div><h3>Your scene goes here</h3><p>Add a scene and import a local preview to start.</p></div>}
    {status==='loading'&&<div className="preview-status"><Progress label="Loading preview"/></div>}
    {status==='error'&&<div className="preview-status" role="alert">This preview cannot be played or displayed in this browser.</div>}
  </div>;
}

function JobRow({job,scene,open,full,cancel,retry}:{job:Job;scene:Scene|undefined;open?:()=>void;full?:boolean;cancel:()=>void;retry:()=>void}) {
  return <li className="job-row">
    <div className="job-icon"><Upload size={16}/></div>
    <div className="job-content">
      <strong className="truncate" title={job.name}>{job.name}</strong>
      <small>{scene?.title??'Scene'} · Local · <Elapsed job={job}/></small>
      {job.state==='running'?<JobProgress job={job}/>:<span className={'tag '+job.state}>{job.stage}</span>}
      {full&&<details><summary>Details</summary><p>{job.detail??(job.state==='completed'?'The local preview was saved.':'No additional diagnostics.')}</p><small>{date(job.updated)}</small></details>}
      {full&&open&&<button className="text-button" onClick={open}>Open scene <ChevronRight size={14}/></button>}
    </div>
    {job.state==='running'?<button className="subtle" onClick={cancel}>Cancel</button>:
      full&&['failed','interrupted','cancelled'].includes(job.state)?<button className="subtle" onClick={retry}>Retry</button>:null}
  </li>;
}

export function Studio() {
  const [state,setState]=useState(initial);
  const [connected,setConnected]=useState(false);
  const [fetching,setFetching]=useState(true);
  const [page,setPage]=useState<Page>(()=>projectFromHash()?'Workspace':'Home');
  const [selected,setSelected]=useState(projectFromHash);
  const [selectedScene,setSelectedScene]=useState('');
  const [notes,setNotes]=useState<{project:string;value:string}|null>(null);
  const [dialog,setDialog]=useState<DialogType>(null);
  const [focusedJob,setFocusedJob]=useState('');
  const [setting,setSetting]=useState<'appearance'|'ai'>('appearance');
  const [pending,setPending]=useState('');
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [transfer,setTransfer]=useState<{scene:string; done:number;total:number}|null>(null);
  const pendingRef=useRef(false);
  const file=useRef<HTMLInputElement>(null);
  const target=useRef<{scene:string;retry?:string}|null>(null);
  const refresh=useRef(()=>{});
  const {look,setLook,ai,setAi}=useSettings();

  useEffect(()=>{
    let alive=true, working=false, again=false;
    const load=async()=>{
      if(working){again=true;return;}
      working=true;
      do{
        again=false;try{
          const data=await request<State>('/state');
          if(alive){setState(data);setConnected(true);}
        }catch{if(alive)setConnected(false);}
        finally{if(alive)setFetching(false);}
      }while(alive&&again);
      working=false;
    };
    refresh.current=()=>void load();
    const events=new EventSource('/api/events');
    events.addEventListener('change',load);
    events.onerror=()=>{if(alive)setConnected(false);};
    void load();
    return()=>{alive=false;events.close();refresh.current=()=>{};};
  },[]);
  useEffect(()=>{
    const changed=()=>{const id=projectFromHash();setSelected(id);setSelectedScene('');setPage(id?'Workspace':'Home');};
    addEventListener('hashchange',changed);
    return()=>removeEventListener('hashchange',changed);
  },[]);

  const project=state.projects.find(p=>p.id===selected);
  const draft=notes?.project===project?.id?notes?.value??'':project?.premise??'';
  const dirty=!!project&&draft!==project.premise;
  const scenes=state.scenes.filter(s=>s.project_id===project?.id);
  const scene=scenes.find(s=>s.id===selectedScene)??scenes[0];
  const asset=state.assets.find(a=>a.id===scene?.asset_id);
  const byScene=(s:Scene)=>state.assets.find(a=>a.id===s.asset_id);
  const running=state.jobs.filter(j=>j.state==='running');
  const projectJobs=state.jobs.filter(j=>scenes.some(s=>s.id===j.scene_id));
  const busyScene=running.find(j=>j.scene_id===scene?.id);
  const shownJobs=focusedJob?[...state.jobs].sort((a,b)=>Number(b.id===focusedJob)-Number(a.id===focusedJob)):state.jobs;
  const ready=scenes.filter(s=>!!s.asset_id).length;
  const online=connected&&!fetching;
  const goto=(p:Page)=>{
    history.replaceState(null,'',location.pathname+location.search);
    setPage(p);setDialog(null);setError('');setFeedback('');
  };
  function open(p:Project,s?:Scene) {
    history.replaceState(null,'','#project='+p.id);
    setSelected(p.id);setSelectedScene(s?.id??'');setPage('Workspace');setDialog(null);setError('');setFeedback('');
  }
  function openScene(s:Scene|undefined) {
    const p=state.projects.find(p=>p.id===s?.project_id);
    if(p)open(p,s);
  }
  async function action<T>(label:string,fn:()=>Promise<T>,after?:(value:T)=>void,success?:string) {
    if(pendingRef.current)return;
    pendingRef.current=true;setPending(label);setError('');setFeedback('');
    try {const result=await fn();after?.(result);if(success)setFeedback(success);}
    catch(e){setError(errorMessage(e));}
    finally{pendingRef.current=false;setPending('');refresh.current();}
  }
  const create=(value:unknown)=>void action('Saving project',()=>request<{id:string}>('/projects',value),({id})=>{
    history.replaceState(null,'','#project='+id);setSelected(id);setSelectedScene('');setPage('Workspace');
  },'Project created.');
  const update=(data:unknown,label='Saving project',onSaved?:()=>void)=> {
    if(project)void action(label,()=>request('/projects/'+project.id,data),()=>onSaved?.(),label==='Saving project'?'Project saved.':undefined);
  };
  const jump=(n:number)=>{if(project?.step!==n)update({step:n,...(dirty?{premise:draft}:{})},'Opening '+steps[n]);};
  function choose(s:Scene|undefined,retry?:string) {
    if(!s||!online||transfer||running.some(j=>j.scene_id===s.id)) return;
    target.current={scene:s.id,retry};
    if(file.current){file.current.value='';file.current.click();}
  }
  async function fileChanged(selectedFile:File|undefined) {
    const x=target.current;target.current=null;
    if(!x||!selectedFile)return;
    setError('');setFeedback('');setTransfer({scene:x.scene,done:0,total:selectedFile.size});
    try {await upload(x.scene,selectedFile,x.retry,(done,total)=>setTransfer({scene:x.scene,done,total}));setFeedback('Preview imported.');}
    catch(e){setError(errorMessage(e));}
    finally{setTransfer(null);refresh.current();}
  }
  function jobRows(jobs:Job[], full=false) {
    return <ul className="jobs">{jobs.map(j=>{
      const s=state.scenes.find(s=>s.id===j.scene_id);
      return <JobRow key={j.id} job={j} scene={s} full={full} open={s?()=>openScene(s):undefined}
        cancel={()=>void action('Cancelling import',()=>request('/jobs/'+j.id+'/cancel',{}))}
        retry={()=>choose(s,j.id)}/>;
    })}</ul>;
  }

  return <div className={'shell'+(look.sidebar?' narrow':'')}>
    <header className="header">
      <button className="icon menu" onClick={()=>setLook({...look,sidebar:!look.sidebar})} aria-label="Toggle sidebar"><Menu size={18}/></button>
      <button className="brand" onClick={()=>goto('Home')}><Sparkles className="star" size={28}/><span><b>Wanderer</b><small>AI Cinematic Studio</small></span></button>
      <div className="header-actions">
        {pending?<span className="header-busy"><Progress label={pending}/></span>:running.length===1&&running[0]&&<span className="header-busy"><JobProgress job={running[0]}/></span>}
        <button className="ai-chip" onClick={()=>{if(running.length){setFocusedJob('');setDialog('jobs');}else{goto('Settings');setSetting('ai');}}}
          title={running.length?'View local jobs':'Open AI provider display settings'}>
          <span className={'status-dot'+(running.length?' active':'')}/>
          <span className="ai-content"><strong>{running.length?'Local':ai.provider}</strong><small title={running.length?'Local import':`Idle · ${ai.model||'Model not set'} · ${ai.reasoning||'Reasoning not set'}`}>{running.length?`Importing preview · ${running.length} active`:`Idle · ${ai.model||'Model not set'} · ${ai.reasoning||'Reasoning not set'}`}</small></span>
        </button>
        <button className="icon" aria-label="Appearance" title="Appearance" onClick={()=>{goto('Settings');setSetting('appearance');}}><Palette size={18}/></button>
        <button className="icon notification" aria-label={`Notifications (${state.unread} unread)`} onClick={()=>setDialog('notices')}><Bell size={18}/>{state.unread>0&&<span>{Math.min(state.unread,99)}</span>}</button>
        <button className="header-jobs" aria-label={`Jobs (${running.length} active)`} onClick={()=>{setFocusedJob('');setDialog('jobs');}}><Layers size={17}/> <span>Jobs</span> <b>{running.length}</b></button>
      </div>
    </header>
    <aside className="sidebar" aria-label="Main navigation">
      <nav aria-label="Main navigation">{nav.map(([label,Icon])=><button key={label} aria-label={label} title={label} aria-current={page===label?'page':undefined}
        className={page===label||(label==='Create Video'&&page==='Workspace')?'selected':''}
        onClick={()=>{goto(label);if(label==='Settings')setSetting('appearance');}}><Icon size={19}/><span>{label}</span></button>)}</nav>
      <div className="sidebar-art" aria-hidden="true"><div/><div/><div/></div>
      <small className="local"><span/> Local workspace</small>
    </aside>
    <main>
      {!online&&<div className="message" role="status"><Progress label={fetching?'Connecting to local workspace…':'Local server unavailable. Reconnecting…'}/></div>}
      {error&&<div className="message error" role="alert"><CircleAlert size={18}/>{error}<button className="icon" aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
      {feedback&&<p className="status-message" role="status"><Check size={15}/>{feedback}</p>}
      <input type="file" hidden ref={file} accept={accepted} aria-label="Choose preview file" onChange={e=>void fileChanged(e.target.files?.[0])}/>
      {page==='Home'&&<section>
        <div className="hero"><div className="eyebrow"><Sparkles size={16}/> YOUR LOCAL VIDEO STUDIO</div>
          <h1>From first idea<br/> to final frame.</h1><p>Plan your story, add scene previews and keep your production together in one workspace.</p>
          <div className="inline"><button className="primary" onClick={()=>goto('Create Video')}><Plus size={19}/> Create Video</button>
          {state.projects[0]&&<button onClick={()=>open(state.projects[0]!)}>Continue latest project <ArrowRight size={17}/></button>}</div></div>
        <h2 className="section-title">Recent projects</h2>
        {state.projects.length? <div className="cards">{state.projects.slice(0,6).map(p=><button className="panel project-card" key={p.id} onClick={()=>open(p)}><Clapperboard size={21}/><strong>{p.title}</strong><small>{p.kind} · {p.format}</small></button>)}</div>:<p className="muted">No projects yet. Start with a story or bring your own video.</p>}
      </section>}
      {page==='Create Video'&&<ProjectForm submit={create} busy={!!pending||!online}/>}
      {page==='Projects'&&<section><div className="line"><h1>Projects</h1><button className="primary" onClick={()=>goto('Create Video')}><Plus size={17}/> Create Video</button></div>
        <div className="cards">{state.projects.map(p=><button className="panel project-card" key={p.id} onClick={()=>open(p)}><Clapperboard size={21}/><strong>{p.title}</strong><small>{p.kind} · {p.format}</small><small>Saved {date(p.updated)}</small></button>)}</div>
        {!state.projects.length&&<p className="muted">Your saved projects will appear here.</p>}</section>}
      {page==='Assets'&&<section><h1>Assets</h1><p className="muted">Local preview files you’ve imported into scenes.</p>
        <div className="cards">{state.assets.map(a=><button className="panel project-card" key={a.id} onClick={()=>openScene(state.scenes.find(s=>s.id===a.scene_id))}><Image size={21}/><strong>{a.name}</strong><small>{Math.ceil(a.bytes/1024)} KB</small></button>)}</div>
        {!state.assets.length&&<p className="muted">Import a preview under Visuals &amp; Animation to add your first asset.</p>}</section>}
      {page==='Series'&&<section className="panel form"><h1>Series</h1><p>The dedicated Series Studio is a later phase. You can already start a project with the Original series content type.</p><button onClick={()=>goto('Create Video')}>Create a project</button></section>}
      {page==='Settings'&&<section><h1>Settings</h1><div className="segments settings-tabs"><button aria-pressed={setting==='appearance'} onClick={()=>setSetting('appearance')}>Appearance</button><button aria-pressed={setting==='ai'} onClick={()=>setSetting('ai')}>AI providers</button></div>
        <Settings look={look} change={setLook} ai={ai} changeAI={setAi} section={setting}/></section>}

      {page==='Workspace'&&!project&&online&&!pending&&<section className="panel form"><h1>Opening project</h1><p>If this project was not saved on this device, choose another one from Projects.</p><button onClick={()=>goto('Projects')}>All projects</button></section>}
      {page==='Workspace'&&project&&<section className="work">
        <div className="project-title">
          <button className="icon" title="All projects" aria-label="All projects" onClick={()=>goto('Projects')}><ArrowLeft size={18}/></button>
          <div className="project-info"><button className="title-button" title="Rename project" onClick={()=>setDialog('rename')}><h1>{project.title}</h1></button><small>{project.kind} · {project.format}</small></div>
          <span className={'saved'+(dirty?' unsaved':'')}>{!dirty&&<Check size={14}/>} {pending?'Saving…':dirty?'Unsaved notes':'Saved locally'}</span>
        </div>
        <nav className="stepper" aria-label="Production steps">{steps.map((name,i)=><button key={name} aria-current={i===project.step?'step':undefined} disabled={!!pending||!online} onClick={()=>jump(i)}><b>{i!==project.step&&(i===0||(i===1&&project.premise.trim()))?<Check size={14}/>:i+1}</b><span>{name}</span></button>)}</nav>
        {project.step===0&&<section className="panel form"><span className="eyebrow">STEP 01</span><h2>Project setup</h2><p>{project.kind} · {project.format}</p><button className="primary" disabled={!!pending} onClick={()=>jump(1)}>Open Creative Studio <ArrowRight size={17}/></button></section>}
        {project.step===1&&<form key={project.id} className="panel form" onSubmit={e=>{e.preventDefault();update({premise:draft});}}>
          <span className="eyebrow">STEP 02</span><h2>Creative Studio</h2><p>Save the story idea or production notes. AI planning is not connected yet.</p>
          <label>Story and production notes<textarea name="premise" maxLength={8000} rows={7} value={draft} onChange={e=>setNotes({project:project.id,value:e.target.value})} placeholder="A young witch hears her name whispered by an ancient tree…"/></label>
          <div className="inline"><button className="primary" disabled={!online||!!pending}>Save notes</button><button type="button" disabled={!online||!!pending} onClick={()=>jump(2)}>Continue to Visuals <ArrowRight size={17}/></button></div>
          {pending==='Saving project'&&<Progress label={pending}/>}
        </form>}
        {project.step>=2&&<>
          <div className="production">
            <section className="viewer" aria-label="Scene preview">
              <Preview key={asset?.id??'blank'} asset={asset} format={project.format}/>
              <footer><Film size={16}/><strong>{scene?.title??'Scene preview'}</strong><span>{asset?.mime.startsWith('video/')?'Video preview':asset?'Still preview':'No preview yet'}</span></footer>
            </section>
            <div className="production-side">
              <section className="panel production-progress">
                <h2>Production Progress</h2>
                <p className="muted">Local preview readiness</p>
                {scenes.length?<Progress label={`${ready} of ${scenes.length} scenes have a preview`} done={ready} total={scenes.length}/>:<p>Create a scene to get started.</p>}
                {busyScene&&<div className="selected-progress"><small>{scene?.title} · Selected scene</small><JobProgress job={busyScene}/></div>}
              </section>
              <section className="panel queue">
                <div className="line"><h2>Job Queue <small>({projectJobs.filter(j=>j.state==='running').length} active)</small></h2><button className="text-button" onClick={()=>{setFocusedJob('');setDialog('jobs');}}>View all <ChevronRight size={15}/></button></div>
                {projectJobs.length?jobRows(projectJobs.slice(0,3)):<p className="muted">No jobs yet. Imported previews will appear here.</p>}
              </section>
            </div>
          </div>
          <div className="line scene-heading"><h2>Scenes <small>({scenes.length})</small></h2><span className="muted">Select a scene to preview it</span></div>
          <div className="scenes" aria-label="Scene strip">{scenes.map((s,i)=>{
            const a=byScene(s), job=running.find(j=>j.scene_id===s.id);
            return <button className="scene-card" key={s.id} aria-pressed={s.id===scene?.id} onClick={()=>setSelectedScene(s.id)}>
              <div className="scene-thumb">{a&&a.mime.startsWith('image/')?<img src={mediaPath(a)} alt=""/>:<Film size={24}/>}<span>{String(i+1).padStart(2,'0')}</span></div>
              <strong className="truncate">{s.title}</strong><small>{job?'Importing':a?'Preview saved':'No preview'}</small>
              {job&&<Progress label={`Import progress for ${s.title}`} done={job.stage==='Receiving file'?job.done:null} total={job.total} hiddenText/>}
            </button>;
          })}
          <button className="add-scene" onClick={()=>setDialog('scene')} disabled={!online||!!pending}><Plus size={23}/> Add Scene</button></div>
          <div className="bottom-actions">
            <div className="import-action"><button disabled={!scene||!!busyScene||!!transfer||!online} onClick={()=>choose(scene)}><Upload size={17}/> Import Preview</button>
              {transfer?.scene===scene?.id&&transfer&&<Progress label={transfer.done===transfer.total?'Saving imported asset':'Uploading selected preview'} done={transfer.done===transfer.total?null:transfer.done} total={transfer.total}/>}
            </div>
            {project.step<4?<button className="primary" disabled={!!pending||!online} onClick={()=>jump(project.step+1)}>{project.step===2?'Continue to Preview':'Continue to Export'} <ArrowRight size={17}/></button>:
              <span className="muted">Native production export is a later phase.</span>}
          </div>
        </>}
      </section>}

      {dialog==='jobs'&&<Dialog title="Job Queue" close={()=>setDialog(null)}>
        <p className="muted">Local import history. An interrupted or failed import can be retried with the original file.</p>
        {pending&&<Progress label={pending}/>}
        {shownJobs.length?jobRows(shownJobs,true):<p>No jobs yet.</p>}
        {error&&<p className="error" role="alert">{error}</p>}
      </Dialog>}
      {dialog==='notices'&&<Dialog title="Notifications" close={()=>setDialog(null)}>
        <button className="subtle" disabled={!state.unread||!!pending} onClick={()=>void action('Marking notifications read',()=>request('/notices/read',{}))}>Mark all read</button>
        {pending&&<Progress label={pending}/>}
        {!state.notices.length&&<p className="muted">You’re all caught up.</p>}
        <ul className="notices">{state.notices.map(n=><li key={n.id} className={n.seen?'':'unread'}>
          <details><summary><strong>{n.title}</strong> <small>{date(n.created)}</small></summary><p>{n.detail}</p></details>
          <button className="text-button" onClick={()=>void action('Opening notification',()=>request('/notices/read',{id:n.id}),()=>{setFocusedJob(n.job_id);setDialog('jobs');})}>View job <ChevronRight size={15}/></button>
        </li>)}</ul>
      </Dialog>}
      {(dialog==='scene'||dialog==='rename')&&project&&<Dialog title={dialog==='scene'?'Add Scene':'Rename project'} close={()=>setDialog(null)}>
        <form className="form dialog-form" onSubmit={e=>{
          e.preventDefault();const title=new FormData(e.currentTarget).get('title');
          if(dialog==='rename'){update({title},'Saving project',()=>setDialog(null));return;}
          void action('Saving scene',()=>request<{id:string}>('/projects/'+project.id+'/scenes',{title}),({id})=>{setSelectedScene(id);setDialog(null);},'Scene added.');
        }}><label>{dialog==='scene'?'Scene title':'Project title'}<input name="title" maxLength={100} required autoFocus defaultValue={dialog==='scene'?'Scene '+(scenes.length+1):project.title}/></label>
        <button className="primary" disabled={!!pending} type="submit">Save</button>{pending&&<Progress label={pending}/>}
        {error&&<p className="error" role="alert">{error}</p>}</form>
      </Dialog>}
    </main>
  </div>;
}
