import {wantsSequences} from '../shared/sequences.ts';
import {SequenceProduction} from './sequence-production.tsx';
import { AiConfirmDialog } from './ai-confirm.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Bell, Check, ChevronRight, CircleAlert, Clapperboard, Film, Folder, House,
  Cpu, Image, Layers, Menu, Palette, Plus, Settings as Gear, Sparkles, Upload, X, Trash2 } from 'lucide-react';
import { accepted, request, upload } from './api.ts';
import { Elapsed, JobProgress, Progress, workOf, type Work } from './progress.tsx';
import { SeriesStudio } from './series.tsx';
import { TimelineEditor } from './timeline.tsx';
import { ExportPanel } from './export.tsx';
import { SoundEditor } from './sound.tsx';
import { MotionEditor } from './motion.tsx';
import { Artwork, ArtworkLibrary } from './artwork.tsx';
import { AiSettings } from './ai-settings.tsx';
import { ImageGenSettingsPanel } from './imagegen.tsx';
import { CompositionReview } from './compose.tsx';
import { StepBar } from './step-bar.tsx';
import { oneOf, useRemembered } from './remember.ts';
import { JobToasts } from './job-toast.tsx';
import { imageEngine } from './job-engine.ts';
import { PublishKitPanel } from './publish.tsx';
import { CharacterAnimation, SceneApproval, vtabs } from './visuals.tsx';
import type { VTab } from './visuals.tsx';
import { configDefault } from '../shared/creative.ts';
import type { CreativeConfig } from '../shared/creative.ts';
import { CreativePlanner } from './creative.tsx';
import { Settings, useSettings } from './settings.tsx';
import { formats, gateMessages, kinds, steps } from '../shared/model.ts';
import type { Asset, Job, Project, Scene, State } from '../shared/model.ts';

const initial:State={projects:[],scenes:[],assets:[],jobs:[],notices:[],unread:0,aiRoutes:{default:null,overrides:{}},aiLimits:[],creative:{},library:[],artLayers:[],motion:{},sound:{},exports:[],timelines:{},publish:{},gates:{},imagegen:{settings:{url:'http://127.0.0.1:8188',quality:'draft',roleDefaults:{background:'sdxl',character:'animagine',object:'sdxl'},models:{sdxl:{steps:25,cfg:6,sampler:'dpmpp_2m',scheduler:'karras'},animagine:{steps:28,cfg:5,sampler:'euler_ancestral',scheduler:'normal'}}},results:[],requirements:[]},series:[]};
const nav=[['Home',House],['Create Video',Sparkles],['Projects',Folder],['Assets',Image],['Series',Layers],['Settings',Gear]] as const;
type Page=typeof nav[number][0]|'Workspace';
type DialogType='jobs'|'notices'|'scene'|'rename'|null;
const unsavedId='new-video';
const newVideo:Project={id:unsavedId,title:'',title_custom:0,kind:kinds[0],format:formats[0],premise:'',step:0,updated:0};
const mediaPath=(asset:Asset)=>'/api/assets/'+asset.id;
const date=(ms:number)=>new Date(ms).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
const pageNames:readonly string[]=nav.map(n=>n[0]);
const savedView=():{page?:string;setting?:string;scene?:{project:string;id:string}}=>{
  try{const v=JSON.parse(localStorage.getItem('wanderer.view')||'null');return v&&typeof v==='object'?v:{};}catch{return {};}
};
const projectFromHash=()=>location.hash.startsWith('#project=')?location.hash.slice(9):'';
const isCreateVideoRoute=()=>location.hash==='#create-video';
const loadNewVideo=():Project=>{try{const saved=JSON.parse(localStorage.getItem('wanderer.newVideo')||'null');return saved&&typeof saved==='object'?{...newVideo,...saved}:newVideo;}catch{return newVideo;}};
const newVideoConfigDefault:CreativeConfig={...configDefault,details:{research:'automatic',fields:{'Production plan format':'Sequences','Preferred asset reuse level':'Reuse compatible approved artwork first'}}};
const loadNewVideoConfig=():CreativeConfig=>{try{const saved=JSON.parse(localStorage.getItem('wanderer.newVideo.config')||'null');const config=saved&&typeof saved==='object'?{...newVideoConfigDefault,...saved}:newVideoConfigDefault;return {...config,details:{...config.details,fields:{...config.details?.fields,'Production plan format':'Sequences'}}};}catch{return newVideoConfigDefault;}}
const errorMessage=(e:unknown)=>e instanceof Error?e.message:'Something went wrong.';

function Dropdown({title,close,children,kind}:{title:string;close:()=>void;children:ReactNode;kind?:'jobs'|'notices'}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const away=(e:MouseEvent)=>{const el=e.target as Element|null;if(!ref.current?.contains(el)&&!el?.closest('[data-drop-trigger]'))close();};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};
    document.addEventListener('mousedown',away);document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('mousedown',away);document.removeEventListener('keydown',key);};
  },[close]);
  return <div ref={ref} className={'dropdown'+(kind?' compact-activity-drop drop-'+kind:'')} role="dialog" aria-label={title}>
    <div className="dialog-title"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></div>
    {children}
  </div>;
}

function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current; el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();close();}}>
    <div className="dialog-title"><h2 id="dialog-title">{title}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></div>
    {children}
  </dialog>;
}

function ProjectTitle({project,busy,save,followPlan}:{project:Project;busy:boolean;save:(title:string)=>void;followPlan:()=>void}) {
  const following=project.title_custom===0;
  const [title,setTitle]=useState(following?'':project.title);
  const changed=title.trim()!==(following?'':project.title);
  const saveTitle=()=>{
    if(busy||!changed)return;
    if(title.trim())save(title.trim());
    else followPlan();
  };
  return <div className="project-title-field">
    <label><span>Project title <small>(optional)</small></span>
      <input maxLength={100} value={title} placeholder={following&&project.title!=='Untitled video'?project.title:'Named from your creative plan'}
        onChange={e=>setTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();saveTitle();}}}/>
    </label>
    <div className="inline">
      <button type="button" disabled={busy||!changed} onClick={saveTitle}>Save title</button>
      {!following&&<button type="button" className="text-button" disabled={busy} onClick={followPlan}>Use plan title</button>}
    </div>
  </div>;
}

function Preview({asset,format,trim=0,length}:{asset:Asset|undefined;format:string;trim?:number;length?:number|null}){
  const [status,setStatus]=useState(asset?'loading':'idle');
  const presentation=asset?.mime.startsWith('video/')?
    <video controls preload="metadata" playsInline src={mediaPath(asset)} onLoadedMetadata={e=>{if(trim>0&&trim<e.currentTarget.duration)e.currentTarget.currentTime=trim;setStatus('ready');}}
      onPlay={e=>{const video=e.currentTarget;if(length!=null&&(video.currentTime>=trim+length-.04||video.currentTime<trim))video.currentTime=trim;}}
      onTimeUpdate={e=>{const video=e.currentTarget;if(length!=null&&video.currentTime>=trim+length)video.pause();}}
      onError={()=>setStatus('error')}/>:
    asset?<img src={mediaPath(asset)} alt={asset.name} onLoad={()=>setStatus('ready')} onError={()=>setStatus('error')}/>:null;
  return <div className="preview" data-format={format}>
    {presentation??<div className="preview-empty"><div className="orb"><Film size={28}/></div><h3>Your scene goes here</h3><p>Add a scene and import a local preview to start.</p></div>}
    {status==='loading'&&<div className="preview-status"><Progress label="Loading preview"/></div>}
    {status==='error'&&<div className="preview-status" role="alert">This preview cannot be played or displayed in this browser.</div>}
  </div>;
}

// What the provider itself said ran. It arrives only with a successful result, and some providers never report the reasoning level.
function reportedModel(job:Job){
  const model=job.resultMeta?.actualModel,reasoning=job.resultMeta?.actualReasoning,provider=job.route?.provider??'The provider';
  if(job.state==='running')return 'Model used: reported when the run finishes.';
  if(!model)return job.state==='completed'?`Model used: ${provider} did not report it.`:'Model used: not reported, because the run did not finish.';
  return `Model used: ${model} · reasoning level: ${reasoning??`not reported by ${provider}`}.`;
}
function JobRow({job,scene,project,open,full,cancel,retry,manage}:{job:Job;scene:Scene|undefined;project:Project|undefined;open?:()=>void;full?:boolean;cancel:()=>void;retry:()=>void;manage:(action:string)=>void}) {
  const proposalReady=job.state==='completed'&&['Repair proposal ready','Repair results saved','No repair suggested'].includes(job.stage);
  const jobTitle=proposalReady?'AI motion repair':job.name;
  return <li className="job-row">
    <div className="job-icon">{job.route?<Sparkles size={16}/>:<Upload size={16}/>}</div>
    <div className="job-content">
      <strong className="truncate" title={jobTitle}>{jobTitle}</strong>
      <small className="job-meta">{project?.title??scene?.title??'Scene'} · {job.route?.provider??(imageEngine(job)?['ComfyUI',imageEngine(job)!.model].filter(Boolean).join(' · '):'Local')} · <Elapsed job={job}/></small>
      {!full&&job.route&&<small>Requested: {job.route.model} · {job.route.reasoning}</small>}
      {job.state==='running'?<JobProgress job={job}/>:<span className={'tag '+job.state}>{job.stage}</span>}
      {full&&<div className="job-extra">
        <details><summary>Details</summary>
          {job.route&&<small>Requested: {job.route.model} · {job.route.reasoning}</small>}
          <p>{proposalReady?(job.detail??'This job saved a proposal, not a draft change. Review it in Creative Studio before applying.'):job.detail??(job.state==='completed'?(job.route?'The creative draft was saved.':job.name.startsWith('Native')?'The verified MP4 was saved.':'The local asset was saved.'):'No additional diagnostics.')}</p>{job.route&&<p>{reportedModel(job)}</p>}
          {job.resultMeta?.usage&&<p>Tokens: input {job.resultMeta.usage.input??'unknown'} · output {job.resultMeta.usage.output??'unknown'} · reasoning {job.resultMeta.usage.reasoning??'unknown'}</p>}
          <small>{date(job.updated)}</small>
        </details>
        {open&&<button className="text-button" onClick={open}>{job.route?'Open project':'Open scene'} <ChevronRight size={14}/></button>}
      </div>}
      {full&&job.nativeExport&&['queued','paused'].includes(job.state)&&<div className="inline">
        <button className="subtle" onClick={()=>manage(job.state==='queued'?'pause':'resume')}>{job.state==='queued'?'Pause before render':'Resume export'}</button>
        <button className="subtle" onClick={()=>manage('priority')}>Cycle priority ({job.priority??0})</button></div>}
      {full&&job.sequenceRetry&&(['failed','interrupted','cancelled'].includes(job.state)||job.state==='completed'&&!!job.detail)&&<button className="subtle" onClick={()=>manage('sequence-retry')}>Retry saved sequence operation</button>}
      {full&&job.imageRetry&&<button className="subtle" onClick={()=>manage('image-retry')}>Retry unfinished images</button>}
      {full&&job.creativeRetry&&<button className="subtle" onClick={()=>manage('creative-retry')}>Retry creative request</button>}
      {full&&job.nativeExport&&!!job.saved_plan&&['failed','interrupted','cancelled'].includes(job.state)&&
        <button className="subtle" onClick={()=>manage('retry')}>Retry saved export</button>}
    </div>
    {(['queued','paused','running'].includes(job.state))?<button className="subtle" onClick={cancel}>Cancel</button>:
      full&&job.importRetry&&['failed','cancelled','interrupted'].includes(job.state)?<button className="subtle" onClick={retry}>Choose original file to retry</button>:null}
  </li>;
}

export function Studio() {
  const [state,setState]=useState(initial);
  const [newProject,setNewProject]=useState(loadNewVideo);
  const draftConfig=useState(loadNewVideoConfig);
  const [connected,setConnected]=useState(false);
  const [fetching,setFetching]=useState(true);
  const [page,setPage]=useState<Page>(()=>{const v=savedView().page;const id=projectFromHash();return id&&id!==unsavedId?'Workspace':id===unsavedId||isCreateVideoRoute()?'Workspace':v&&pageNames.includes(v)?v as Page:'Home';});
  const [selected,setSelected]=useState(()=>{const id=projectFromHash();return id===unsavedId||isCreateVideoRoute()?unsavedId:id;});
  const [selectedScene,setSelectedScene]=useState(()=>{const s=savedView().scene;return s&&s.project===projectFromHash()?s.id:'';});
  const [notes,setNotes]=useState<{project:string;value:string}|null>(null);
  const [creativeRetry,setCreativeRetry]=useState<Job|null>(null);
  const [dialog,setDialog]=useState<DialogType>(null);
  const [deleteTarget,setDeleteTarget]=useState<{type:'project'|'asset';id:string;name:string}|null>(null);
  const [focusedJob,setFocusedJob]=useState('');
  const [jobFilter,setJobFilter]=useState('all');
  const [vtab,setVtab]=useRemembered<VTab>('visualsTab','visuals',oneOf(...vtabs.map(t=>t[0])));
  const [setting,setSetting]=useState<'appearance'|'ai'|'images'>(()=>{const v=savedView().setting;return v==='ai'||v==='images'?v:'appearance';});
  const [statsSlot,setStatsSlot]=useState<HTMLDivElement|null>(null);
  const [sequenceWork,setSequenceWork]=useState<Work>(null);
  const [pending,setPending]=useState('');
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [transfer,setTransfer]=useState<{scene:string; done:number;total:number}|null>(null);
  const pendingRef=useRef(false);
  const file=useRef<HTMLInputElement>(null);
  const target=useRef<{scene:string;retry?:string}|null>(null);
  const refresh=useRef(()=>{});
  const {look,setLook}=useSettings();
  const ai=state.aiRoutes.default;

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
    const changed=()=>{const id=projectFromHash();const creating=id===unsavedId||isCreateVideoRoute();setSelected(creating?unsavedId:id);setSelectedScene('');setPage(id&&id!==unsavedId&&!creating?'Workspace':creating?'Workspace':'Home');};
    addEventListener('hashchange',changed);
    return()=>removeEventListener('hashchange',changed);
  },[]);

  useEffect(()=>{
    try{if(selected===unsavedId){localStorage.setItem('wanderer.newVideo',JSON.stringify(newProject));localStorage.setItem('wanderer.newVideo.config',JSON.stringify(draftConfig[0]));}}catch{ /* storage unavailable */ }
  },[selected,newProject,draftConfig[0]]);

  useEffect(()=>{
    try{localStorage.setItem('wanderer.view',JSON.stringify({page:page==='Workspace'?(selected===unsavedId?'Create Video':savedView().page):page,setting,scene:selected&&selectedScene?{project:selected,id:selectedScene}:undefined}));}catch{ /* storage unavailable */ }
  },[page,setting,selected,selectedScene]);

  const isNew=selected===unsavedId;
  const savedProject=isNew?newProject:state.projects.find(p=>p.id===selected);
  const gate=(savedProject&&state.gates[savedProject.id])||{plan:false,visuals:false,compose:false,max:0};
  const stageOutdated=!!savedProject&&savedProject.step>gate.max;
  const project=stageOutdated&&savedProject?{...savedProject,step:gate.max}:savedProject;
  const draft=isNew?newProject.premise:notes?.project===project?.id?notes?.value??'':project?.premise??'';
  const dirty=!!project&&!isNew&&draft!==project.premise;
  const scenes=state.scenes.filter(s=>s.project_id===project?.id);
  const scene=scenes.find(s=>s.id===selectedScene)??scenes[0];
  const asset=state.assets.find(a=>a.id===scene?.asset_id);
  const byScene=(s:Scene)=>state.assets.find(a=>a.id===s.asset_id);
  const running=state.jobs.filter(j=>j.state==='running');
  const work=workOf(pending,running);
  const projectJobs=state.jobs.filter(j=>j.project_id===project?.id||scenes.some(s=>s.id===j.scene_id));
  const activeAI=running.find(j=>j.route);
  const activeRoute=activeAI?.route;
  // With no AI request running, the chip describes the local work instead of the saved AI model, which isn't being used.
  const localJob=activeRoute?undefined:running.find(j=>imageEngine(j))??running[0];
  const comfy=imageEngine(localJob);
  const localName=comfy?.engine??'Local';
  const localDetail=comfy?.model??(localJob?.name.startsWith('Native')?'Video export':localJob?.name??'');
  const activeLabel=localJob?`${localName} · ${localDetail} · ${running.length} active`:activeRoute&&activeAI?
    `${activeRoute.model} · ${activeRoute.reasoning} · ${activeAI.name} · ${activeAI.stage}`:
    `Idle · ${ai?.model??'Model not set'} · ${ai?.reasoning??'Reasoning not set'}`;
  const busyScene=running.find(j=>j.scene_id===scene?.id);
  const currentJobs=jobFilter==='all'?state.jobs:state.jobs.filter(j=>j.state===jobFilter);
  const pendingNative=state.exports.filter(e=>e.state==='queued'||e.state==='paused').length;
  const shownJobs=focusedJob?[...currentJobs].sort((a,b)=>Number(b.id===focusedJob)-Number(a.id===focusedJob)):currentJobs;
  const ready=scenes.filter(s=>!!s.asset_id).length;
  // Actual completion comes from the server's gate rules: approved plan; every scene has media and approved motion; approved composition; a finished full render.
  const stepDone=project?[gate.plan,gate.visuals,gate.compose,
    state.exports.some(e=>e.project_id===project.id&&e.state==='completed'&&!e.options.sceneId&&!e.sequenceStale)]:[false,false,false,false];
  // A step opens only when every earlier step is approved; going back is always allowed.
  const canOpen=(i:number)=>!!project&&i<=gate.max;
  const sequenceWorkspace=wantsSequences(state.creative[project?.id??'']?.config.details?.fields);
  const legacyArchived=!!project&&!isNew&&!sequenceWorkspace;
  const readyScenes=scenes.filter(s=>{const m=state.motion[s.id];return !!byScene(s)&&!!m&&m.approved!=null&&!m.stale;}).length;
  const composeApprove=(on:boolean)=>{if(project)void action(on?'Approving composition':'Withdrawing approval',()=>request('/projects/'+project.id+'/compose/'+(on?'approve':'revoke'),{version:state.timelines[project.id]?.version??0}));};
  const online=connected&&!fetching;
  const closeDrop=useCallback(()=>setDialog(d=>d==='jobs'||d==='notices'?null:d),[]);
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
  const create=(kind?:Project['kind'])=>{
    if(pendingRef.current)return;
    if(kind)setNewProject(p=>({...p,kind}));
    history.replaceState(null,'',location.pathname+location.search+'#create-video');setPage('Workspace');setSelected(unsavedId);setSelectedScene('');setDialog(null);setError('');setFeedback('');
  };
  const saveNewPlan=()=>{
    if(!online||pendingRef.current)return;
    void action('Saving project',async()=>{
      const {id}=await request<{id:string}>('/projects',{
        title:newProject.title,format:newProject.format,kind:newProject.kind,premise:draft,config:draftConfig[0]
      });
      history.replaceState(null,'','#project='+id);
      setSelected(id);setSelectedScene('');setPage('Workspace');setDialog(null);
      setNewProject(newVideo);draftConfig[1](newVideoConfigDefault);
      localStorage.removeItem('wanderer.newVideo');localStorage.removeItem('wanderer.newVideo.config');
    },undefined,'Project saved.');
  };
  const generateNewProject=(config:CreativeConfig)=>{
    if(!online||pendingRef.current)return;
    void action('Starting creative job',async()=>{
      const {id,version}=await request<{id:string;version:number}>('/projects',{
        title:newProject.title,format:newProject.format,kind:newProject.kind,premise:draft,config
      });
      try {
        await request('/projects/'+id+'/creative/generate',{version});
      } finally {
        history.replaceState(null,'','#project='+id);
        setSelected(id);setSelectedScene('');setPage('Workspace');setDialog(null);
        setNewProject(newVideo);draftConfig[1](newVideoConfigDefault);localStorage.removeItem('wanderer.newVideo');localStorage.removeItem('wanderer.newVideo.config');
      }
    },undefined,'Creative job started. See progress and Jobs.');
  };
  const update=(data:unknown,label='Saving project',onSaved?:()=>void)=> {
    if(project&&!isNew)void action(label,()=>request('/projects/'+project.id,data),()=>onSaved?.(),label==='Saving project'?'Project saved.':undefined);
  };
  const jump=(n:number)=>{if(project&&!canOpen(n)){setError(gateMessages[Math.min(n,3)-1]??'');return;}if(savedProject?.step!==n)update({step:n,...(dirty?{premise:draft}:{})},'Opening '+steps[n]);};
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
      const s=state.scenes.find(s=>s.id===j.scene_id), p=state.projects.find(p=>p.id===j.project_id);
      return <JobRow key={j.id} job={j} scene={s} project={p} full={full} open={p?()=>open(p):s?()=>openScene(s):undefined}
        cancel={()=>void action('Cancelling job',()=>request('/jobs/'+j.id+'/cancel',{}))}
        retry={()=>choose(s,j.id)}
        manage={op=>{if(op==='creative-retry'){setDialog(null);setCreativeRetry(j);}else if(op==='image-retry'){void action('Retrying unfinished images',()=>request('/jobs/'+j.id+'/image-retry',{}));}else if(op==='sequence-retry'){void action('Retrying saved sequence operation',()=>request('/jobs/'+j.id+'/sequence-retry',{}));}else void action('Updating export queue',()=>request('/jobs/'+j.id+'/native',{action:op}));}}/>;
    })}</ul>;
  }

  const previewViewer=project?<>
            <section className="viewer" aria-label="Scene preview">
              <Preview key={(asset?.id??'blank')+':'+(project.step===2?scene?.trim_in:'')} asset={asset} format={project.format}
                trim={project.step===2?scene?.trim_in:0} length={project.step===2?scene?.duration:null}/>
              <footer><Film size={16}/><strong>{scene?.title??'Scene preview'}</strong><span>{asset?.mime.startsWith('video/')?'Video preview':asset?'Still preview':'No preview yet'}</span></footer>
            </section>
  </>:null;
  const sceneStrip=project?<>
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
          {transfer?.scene===scene?.id&&transfer&&<div className="import-progress"><Progress label={transfer.done===transfer.total?'Saving imported asset':'Uploading selected preview'} done={transfer.done===transfer.total?null:transfer.done} total={transfer.total}/></div>}
  </>:null;
  const progressPanel=project?<>
              <section className="panel production-progress">
                <h2>Production Progress</h2>
                <p className="muted">Local preview readiness</p>
                {scenes.length?<Progress label={`${ready} of ${scenes.length} scenes have a preview`} done={ready} total={scenes.length}/>:<p>Create a scene to get started.</p>}
                {busyScene&&<div className="selected-progress"><small>{scene?.title} · Selected scene</small><JobProgress job={busyScene}/></div>}
              </section>
  </>:null;
  const queuePanel=project?<>
              <section className="panel queue">
                <div className="line"><h2>Job Queue <small>({projectJobs.filter(j=>j.state==='running').length} active)</small></h2><button className="text-button" onClick={()=>{setFocusedJob('');setDialog('jobs');}}>View all <ChevronRight size={15}/></button></div>
                {projectJobs.length?jobRows(projectJobs.slice(0,3)):<p className="muted">No jobs yet. Imported previews will appear here.</p>}
              </section>
  </>:null;
  return <div className={'shell'+(look.sidebar?' narrow':'')}>
    <JobToasts jobs={state.jobs} projects={state.projects} onOpen={p=>{open(p);void action('Opening plan',()=>request('/projects/'+p.id,{step:0}));}}/>
    {creativeRetry?.route&&<AiConfirmDialog ask={{title:'Retry this creative request?',route:[creativeRetry.route.provider,creativeRetry.route.model,creativeRetry.route.reasoning].join(' · '),provider:creativeRetry.route.provider,
      lines:['Retries only the saved operation. If the plan or route changed, nothing is sent.','The previous attempt may have used tokens. Check provider usage before retrying.'],confirm:'Retry saved request'}}
      onCancel={()=>setCreativeRetry(null)} onConfirm={()=>{const id=creativeRetry.id;setCreativeRetry(null);void action('Retrying creative request',()=>request('/jobs/'+id+'/creative-retry',{confirm:true}));}}/>}

    <header className="header">
      <button className="icon menu" onClick={()=>setLook({...look,sidebar:!look.sidebar})} aria-label="Toggle sidebar"><Menu size={18}/></button>
      <button className="brand" onClick={()=>goto('Home')}><Sparkles className="star" size={28}/><span><b>Wanderer</b><small>AI Cinematic Studio</small></span></button>
      <div className="header-actions">
        <div className="header-local-jobs">
          <span className={'local-pill local'+(online?'':' off')} title={online?'Local workspace connected':'Local workspace disconnected'}>
            <i className="status-dot active" aria-hidden="true"/> {online?'Local':'Offline'}
            <span className="visually-hidden"> workspace {online?'connected':'disconnected'}</span>
          </span>
          <button className="header-jobs" data-drop-trigger aria-expanded={dialog==='jobs'} aria-label={`Jobs (${running.length} active)`} onClick={()=>{setFocusedJob('');setDialog(dialog==='jobs'?null:'jobs');}}><Layers size={17}/> <span>Jobs</span> <b>{running.length}</b></button>
        </div>
        <button className={'ai-chip'+(running.length?' busy':'')} data-drop-trigger onClick={()=>{if(running.length){setFocusedJob('');setDialog(dialog==='jobs'?null:'jobs');}else{goto('Settings');setSetting('ai');}}}
          title={activeLabel} aria-label={`AI provider: ${activeLabel}`}>
          <span className="ai-mark" aria-hidden="true"><Cpu size={18}/><i className={'ai-pulse'+(running.length?' on':ai?' ready':'')}/></span>
          <span className="ai-content">
            <span className="ai-top"><strong>{activeRoute?.provider??(localJob?localName:ai?.provider??'Not configured')}{running.length>1?` · ${running.length} jobs`:''}</strong>
              <em className={'ai-state'+(running.length?' on':'')}>{running.length?(activeAI?<>Running · <Elapsed job={activeAI}/></>:'Working'):ai?'Idle':'Not set'}</em></span>
            <span className="ai-meta">{localJob?<span title={comfy?'Image model':'Local task'}>{localDetail}</span>:activeRoute||ai?<>
              <span title="Model">{(activeRoute??ai)?.model}</span><span title="Reasoning">{(activeRoute??ai)?.reasoning==='default'?'default reasoning':(activeRoute??ai)?.reasoning}</span></>
              :<span>{running.length?activeLabel:'Choose a provider in Settings'}</span>}</span>
          </span>
        </button>
        <button className="icon" aria-label="Appearance" title="Appearance" onClick={()=>{goto('Settings');setSetting('appearance');}}><Palette size={18}/></button>
        <button className="icon notification" data-drop-trigger aria-expanded={dialog==='notices'} aria-label={`Notifications (${state.unread} unread)`} onClick={()=>setDialog(dialog==='notices'?null:'notices')}><Bell size={18}/>{state.unread>0&&<span>{Math.min(state.unread,99)}</span>}</button>
      </div>
    </header>
    <aside className="sidebar" aria-label="Main navigation">
      <nav aria-label="Main navigation">{nav.map(([label,Icon])=><button key={label} aria-label={label} title={label} aria-current={page===label||(label==='Create Video'&&page==='Workspace')?'page':undefined}
        className={page===label||(label==='Create Video'&&page==='Workspace')?'selected':''}
        disabled={label==='Create Video'&&!!pending}
        onClick={()=>{if(label==='Create Video')create();else{goto(label);if(label==='Settings')setSetting('appearance');}}}><Icon size={19}/><span>{label}</span></button>)}</nav>
      <div className="sidebar-art" aria-hidden="true"><div/><div/><div/></div>
    </aside>
    <main>
      {!online&&<div className="message" role="status"><Progress label={fetching?'Connecting to local workspace…':'Local server unavailable. Reconnecting…'}/></div>}
      {error&&<div className="message error" role="alert"><CircleAlert size={18}/>{error}<button className="icon" aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
      {pending==='Starting creative job'&&<Progress label={pending}/>}
      {feedback&&<p className="status-message" role="status"><Check size={15}/>{feedback}</p>}
      <input type="file" hidden ref={file} accept={accepted} aria-label="Choose preview file" onChange={e=>void fileChanged(e.target.files?.[0])}/>
      {page==='Home'&&<section>
        <div className="hero"><div className="eyebrow"><Sparkles size={16}/> YOUR LOCAL VIDEO STUDIO</div>
          <h1>From first idea<br/> to final frame.</h1><p>Plan your story, add scene previews and keep your production together in one workspace.</p>
          <div className="inline"><button className="primary" disabled={!!pending} onClick={()=>create()}><Plus size={19}/> Create Video</button>
          {state.projects[0]&&<button onClick={()=>open(state.projects[0]!)}>Continue latest project <ArrowRight size={17}/></button>}</div></div>
        <h2 className="section-title">Recent projects</h2>
        {state.projects.length? <div className="cards">{state.projects.slice(0,6).map(p=><button className="panel project-card" key={p.id} onClick={()=>open(p)}><Clapperboard size={21}/><strong>{p.title}</strong><small>{p.kind} · {p.format}</small></button>)}</div>:<p className="muted">No projects yet. Start with a story or bring your own video.</p>}
      </section>}
      {page==='Projects'&&<section className="projects-page"><div className="line"><div><span className="eyebrow">YOUR LIBRARY</span><h1>Projects</h1></div><button className="primary" disabled={!!pending} onClick={()=>create()}><Plus size={17}/> Create Video</button></div>
        {state.projects.length?<div className="project-gallery">{state.projects.map(p=>{
          const projectScenes=state.scenes.filter(scene=>scene.project_id===p.id);
          const completed=projectScenes.filter(scene=>!!scene.asset_id).length;
          const current=p.step<=0?'Creative Studio':p.step===1?'Visuals & Animation':p.step===2?'Compose & Refine':'Export & Publish';
          return <article className="project-tile" key={p.id}>
            <span className="project-tile-art"><Clapperboard size={25}/><span>{p.format}</span></span>
            <span className="project-tile-body"><span className="project-tile-status">{current}</span><strong>{p.title}</strong><span className="project-tile-meta">{p.kind}</span>
              <span className="project-tile-footer"><small>{projectScenes.length?`${completed} of ${projectScenes.length} scenes with visuals`:'No scenes yet'}</small><small>Updated {date(p.updated)}</small></span>
            </span><button className="project-tile-open" aria-label={'Open '+p.title} onClick={()=>open(p)}><ArrowRight size={18}/></button>
            <button className="project-tile-delete" aria-label={'Delete '+p.title} title="Delete project" onClick={()=>setDeleteTarget({type:'project',id:p.id,name:p.title})}><Trash2 size={16}/></button>
          </article>;
        })}</div>:<div className="projects-empty"><span><Clapperboard size={24}/></span><h2>No projects yet</h2><p>Create a video project to start planning your story.</p><button className="primary" disabled={!!pending} onClick={()=>create()}><Plus size={17}/> Create Video</button></div>}</section>}
      {page==='Assets'&&<section><h1>Assets</h1><ArtworkLibrary entries={state.library} refresh={()=>refresh.current()} onDelete={entry=>setDeleteTarget({type:'asset',id:entry.asset_id,name:entry.title})}/><p className="muted">Local preview files you’ve imported into scenes.</p>
        <div className="cards">{state.assets.map(a=><article className="panel project-card asset-card" key={a.id}><button className="asset-open" disabled={!a.scene_id} onClick={()=>openScene(state.scenes.find(s=>s.id===a.scene_id))}><Image size={21}/><strong>{a.name}</strong><small>{Math.ceil(a.bytes/1024)} KB{!a.scene_id?' · Kept from deleted project':''}</small></button><button className="icon asset-delete" aria-label={'Delete '+a.name} onClick={()=>setDeleteTarget({type:'asset',id:a.id,name:a.name})}><Trash2 size={16}/></button></article>)}</div>
        {!state.assets.length&&<p className="muted">Import a preview under Visuals &amp; Animation to add your first asset.</p>}</section>}
      {page==='Series'&&<SeriesStudio shows={state.series} projects={state.projects} library={state.library}
        refresh={()=>refresh.current()} openProject={open} createProject={()=>create('Original series')} canCreateProject={!pending}/>}
      {page==='Settings'&&<section><h1>Settings</h1><div className="segments settings-tabs"><button aria-pressed={setting==='appearance'} onClick={()=>setSetting('appearance')}>Appearance</button><button aria-pressed={setting==='ai'} onClick={()=>setSetting('ai')}>AI providers</button><button aria-pressed={setting==='images'} onClick={()=>setSetting('images')}>Image Generation</button></div>
        {setting==='appearance'?<Settings look={look} change={setLook}/>:setting==='images'?<ImageGenSettingsPanel settings={state.imagegen.settings} refresh={()=>refresh.current()}/>:<AiSettings routes={state.aiRoutes} limited={state.aiLimits} refresh={()=>refresh.current()}/>}</section>}

      {page==='Workspace'&&!project&&online&&!pending&&<section className="panel form"><h1>Opening project</h1><p>If this project was not saved on this device, choose another one from Projects.</p><button onClick={()=>goto('Projects')}>All projects</button></section>}
      {page==='Workspace'&&project&&<section className="work">
        <div className="project-title">
          <button className="icon" title="All projects" aria-label="All projects" onClick={()=>goto('Projects')}><ArrowLeft size={18}/></button>
          <div className="project-info">{isNew?<h1>New video</h1>:<button className="title-button" title="Rename project" onClick={()=>setDialog('rename')}><h1>{project.title}</h1></button>}<small>{project.kind} · {project.format}</small></div>
          <span className={'saved'+(dirty?' unsaved':'')}>{!dirty&&!isNew&&<Check size={14}/>} {pending?'Saving…':isNew?'Unsaved video':dirty?'Unsaved notes':'Saved locally'}</span>
        </div>
        <nav className="stepper" aria-label="Production steps">{steps.map((name,i)=><button key={name} aria-current={i===project.step?'step':undefined} data-done={stepDone[i]||undefined}
          disabled={!!pending||!online||!canOpen(i)} title={canOpen(i)?undefined:gateMessages[i-1]} onClick={()=>jump(i)}><b>{stepDone[i]?<Check size={14}/>:i+1}</b><span>{name}</span>{stepDone[i]&&<span className="visually-hidden"> completed</span>}</button>)}</nav>
        {legacyArchived&&<section className="panel form" role="status" aria-label="Archived legacy project">
          <h2>Archived production format</h2>
          <p>This project uses Wanderer’s retired scene and layer workflow. It is not editable in the full-frame studio.</p>
          <p>The source application is preserved on the <code>backup/legacy-production</code> branch. Existing exported videos remain available from Projects.</p>
          <button type="button" onClick={()=>goto('Projects')}>Back to Projects</button>
        </section>}
        {(gate.issue||stageOutdated)&&<p role="status" className="muted">{gate.issue??gateMessages[gate.max]} Saved assets and earlier renders are kept.</p>}
        {project.step===0&&!legacyArchived&&<div className="creative-studio">
          <div className="studio-col">
          <CreativePlanner key={project.id} project={project} document={state.creative[project.id]} routes={state.aiRoutes}
            limits={state.aiLimits} active={activeAI?.project_id===project.id?activeAI:undefined} jobs={state.jobs}
            newVideo={isNew?{config:draftConfig,generate:generateNewProject,save:saveNewPlan}:undefined}
            online={online&&(!isNew||!pending)} dirtyNotes={dirty} refresh={()=>refresh.current()} openAI={()=>{goto('Settings');setSetting('ai');}}
            work={work} library={state.library} requirements={state.imagegen.requirements.filter(x=>x.project_id===project.id)} images={state.imagegen.results} onApproved={()=>{refresh.current();}} setKind={kind=>isNew?setNewProject(p=>({...p,kind})):update({kind},'Saving content type')} setFormat={format=>isNew?setNewProject(p=>({...p,format})):update({format},'Saving aspect ratio')} onContinue={()=>{if(!pending)jump(1);}}
            titleField={isNew?<div className="project-title-field"><label><span>Project title <small>(optional)</small></span>
              <input maxLength={100} value={project.title} placeholder="Named from your creative plan" disabled={!!pending}
                onChange={e=>setNewProject(p=>({...p,title:e.target.value}))}/></label></div>:<ProjectTitle key={JSON.stringify([project.title,project.title_custom])} project={project} busy={!online||!!pending}
              save={title=>update({title},'Saving title')} followPlan={()=>update({followPlan:true},'Saving title')}/>}
            notes={<div className="project-title-field story-notes">
              {state.series.some(s=>s.episodes.some(e=>e.project_id===project.id))&&<small>Series-linked: an explicit AI draft request includes selected Bible details and approved earlier episodes, never media files.</small>}
              <label>Describe the idea. Your notes feed the plan.<textarea aria-label="Story idea" name="premise" maxLength={8000} rows={1} value={draft} disabled={isNew&&!!pending} onChange={e=>{const value=e.target.value;if(isNew)setNewProject(p=>({...p,premise:value}));else setNotes({project:project.id,value});}} placeholder="A young witch hears her name whispered by an ancient tree…"/></label>
              {!isNew&&<div className="inline"><button type="button" className="primary" disabled={!online||!!pending||!dirty} onClick={()=>update({premise:draft})}>Save notes</button>{!dirty&&!!project.premise&&<small>Saved</small>}</div>}
              {pending==='Saving project'&&<Progress label={pending}/>}
            </div>}/>
          </div>
        </div>}
        {project.step>=1&&!legacyArchived&&<>
          {project.step===1&&sequenceWorkspace&&<div className="production seq-layout">
            <SequenceProduction key={project.id} project={project} scenes={scenes} assets={state.assets} jobs={state.jobs} refresh={()=>refresh.current()} online={online} openImageSettings={()=>{goto('Settings');setSetting('images');}} statsSlot={statsSlot} onWorkChange={setSequenceWork} peek={<div className="seq-peek">{previewViewer}{sceneStrip}</div>}/>
            <div className="production-side"><div ref={setStatsSlot}/>
              {progressPanel}
              {queuePanel}
            </div>
          </div>}
          {project.step<3&&!(project.step===1&&sequenceWorkspace)&&<>
          <div className="production">
            {previewViewer}
            <div className="production-side">
              {progressPanel}
              {queuePanel}
            </div>
          </div>
          {sceneStrip}
          </>}
          {project.step===1&&!sequenceWorkspace&&<div className="visual-tabs">
            <div className="plan-tabs visual-tabbar" role="tablist" aria-label="Visuals and animation workspaces">{vtabs.map(([id,label,Icon,caption])=>
              <button key={id} role="tab" aria-selected={vtab===id} aria-pressed={vtab===id} onClick={()=>setVtab(id)}><span className="plan-tab-icon"><Icon size={16}/></span><span className="plan-tab-text"><small>{caption}</small>{label}</span></button>)}</div>
            {!scene&&vtab!=='approve'&&<p className="muted">Select or add a scene above to work on it.</p>}
            {scene&&<>
              <div hidden={vtab!=='visuals'}><Artwork key={scene.id+':'+(asset?.id??'empty')} scene={scene} asset={asset}
                library={state.library} layers={state.artLayers} job={busyScene} refresh={()=>refresh.current()}
                format={project.format} imagegen={state.imagegen} jobs={state.jobs} scenes={scenes}/></div>
              <div hidden={vtab!=='motion'}><MotionEditor key={scene.id} project={project} scene={scene} asset={asset} library={state.library} links={state.artLayers}
                saved={state.motion[scene.id]} sound={state.sound[scene.id]} refresh={()=>refresh.current()}/></div>
              <div hidden={vtab!=='character'}><CharacterAnimation openTab={setVtab}/></div>
              <div hidden={vtab!=='effects'&&vtab!=='audio'}><SoundEditor key={scene.id} scene={scene} saved={state.sound[scene.id]} seconds={state.motion[scene.id]?.spec.seconds??4}
                job={busyScene} refresh={()=>refresh.current()} part={vtab==='audio'?'audio':'effects'}/></div>
            </>}
            <div hidden={vtab!=='approve'}><SceneApproval scenes={scenes} asset={byScene} motion={state.motion} sound={state.sound} current={scene?.id}
              select={setSelectedScene} openTab={setVtab}/></div>
          </div>}
          {project.step===2&&sequenceWorkspace&&<SequenceProduction key={project.id+':compose'} reviewOnly onWorkChange={setSequenceWork} project={project} scenes={scenes} assets={state.assets} jobs={state.jobs} refresh={()=>refresh.current()} online={online}/>}
          {project.step===2&&!sequenceWorkspace&&<CompositionReview scenes={scenes} timeline={state.timelines[project.id]} motion={state.motion} sound={state.sound}
            assets={state.assets} planSeconds={state.creative[project.id]?.config.duration} exports={state.exports.filter(e=>e.project_id===project.id)}
            current={scene?.id} select={setSelectedScene} gate={gate}/>}
          {project.step===2&&!sequenceWorkspace&&<TimelineEditor key={project.id} project={project} scenes={scenes} scene={scene} assets={state.assets}
            data={state.timelines[project.id]} select={setSelectedScene} refresh={()=>refresh.current()} editVisual={()=>jump(1)} openCreative={()=>jump(0)}/>}
          {project.step>=2&&<ExportPanel key={project.id+':'+project.step} project={project} scenes={scenes} exports={state.exports}
            globalBusy={!online} refresh={()=>refresh.current()} timelineVersion={state.timelines[project.id]?.version} previewOnly={project.step===2} sequenceProduction={sequenceWorkspace} onWorkChange={setSequenceWork}/>}
          {project.step===3&&<PublishKitPanel key={project.id} project={project} scenes={scenes} assets={state.assets} saved={state.publish[project.id]}
            plan={state.creative[project.id]} exports={state.exports} refresh={()=>refresh.current()}/>}
          {project.step===1&&<StepBar icon={Film} step={2} title="Visuals & Animation" work={sequenceWork??work}
            status={sequenceWorkspace?(gate.visuals?'Sequence shots approved':'Review sequence artwork and shots'):scenes.length?`${readyScenes} of ${scenes.length} scene${scenes.length===1?'':'s'} ready`:'No scenes yet'}
            back={{label:'Creative Studio',onClick:()=>jump(0)}}
            actions={!sequenceWorkspace&&<button type="button" className="plan-bar-save" disabled={!scene||!!busyScene||!!transfer||!online} title={scene?'Import a picture or clip for the selected scene':'Select a scene first'} onClick={()=>choose(scene)}><Upload size={15}/> Import Preview</button>}
            next={{label:'Continue to Compose and Refine',onClick:()=>jump(2),disabled:!!pending||!online||!canOpen(2),title:canOpen(2)?undefined:gateMessages[1]}}/>}
          {project.step===2&&<StepBar icon={Layers} step={3} title="Compose & Refine" work={sequenceWork??work}
            status={gate.compose?'Composition approved':`${scenes.length} scene${scenes.length===1?'':'s'} · not approved yet`}
            back={{label:'Visuals & Animation',onClick:()=>jump(1)}}
            next={{label:'Continue to Export & Publish',onClick:()=>jump(3),disabled:!!pending||!online||!canOpen(3),title:canOpen(3)?undefined:gateMessages[2]}}>
            {gate.compose
              ?<button type="button" className="plan-bar-save" disabled={!!pending||!online} onClick={()=>composeApprove(false)}>Withdraw approval</button>
              :<button type="button" className="primary plan-bar-approve" disabled={!!pending||!online||!gate.visuals} title={gate.visuals?undefined:gateMessages[1]} onClick={()=>composeApprove(true)}><Check size={16}/> Approve composition</button>}
          </StepBar>}
        </>}
      </section>}

      {dialog==='jobs'&&<Dropdown title="Job Queue" close={closeDrop} kind="jobs">
        <div className="activity-drop-toolbar">
          <small>{running.length} active{pendingNative?' · '+pendingNative+' queued or paused':''}</small>
          <label>Filter <select aria-label="Filter job state" value={jobFilter} onChange={e=>setJobFilter(e.target.value)}>
            {['all','running','queued','paused','completed','failed','interrupted','cancelled','limit'].map(s=><option key={s} value={s}>{s.charAt(0).toUpperCase()+s.slice(1)}</option>)}
          </select></label>
        </div>
        {pending&&<Progress label={pending}/>}
        {shownJobs.length?jobRows(shownJobs,true):<p className="activity-drop-empty">{jobFilter==='all'?'No jobs yet.':'No jobs match this filter.'}</p>}
        {error&&<p className="error" role="alert">{error}</p>}
      </Dropdown>}
      {dialog==='notices'&&<Dropdown title="Notifications" close={closeDrop} kind="notices">
        <div className="activity-drop-toolbar">
          <small>{state.unread} unread</small>
          <button className="text-button" disabled={!state.unread||!!pending} onClick={()=>void action('Marking notifications read',()=>request('/notices/read',{}))}>Mark all read</button>
        </div>
        {pending&&<Progress label={pending}/>}
        {!state.notices.length&&<p className="activity-drop-empty">You’re all caught up.</p>}
        <ul className="notices">{state.notices.map(n=><li key={n.id} className={n.seen?'':'unread'}>
          <details><summary><strong>{n.title}</strong><small>{date(n.created)}</small></summary><p>{n.detail}</p></details>
          <button className="text-button" onClick={()=>void action('Opening notification',()=>request('/notices/read',{id:n.id}),()=>{setFocusedJob(n.job_id);setJobFilter('all');setDialog('jobs');})}>View job <ChevronRight size={14}/></button>
        </li>)}</ul>
      </Dropdown>}
      {deleteTarget&&<Dialog title={deleteTarget.type==='project'?'Delete project?':'Delete asset?'} close={()=>setDeleteTarget(null)}>
        <div className="form dialog-form"><p>{deleteTarget.type==='project'?<>Delete <strong>{deleteTarget.name}</strong> and its project data? Its assets will remain in the Assets library. Projects linked to a Series or with active jobs cannot be deleted.</>:<>Delete <strong>{deleteTarget.name}</strong> and its stored file? Scene references to this asset will be cleared.</>}</p>
          <div className="inline"><button type="button" onClick={()=>setDeleteTarget(null)}>Cancel</button><button type="button" className="danger" disabled={!!pending} onClick={()=>void action(deleteTarget.type==='project'?'Deleting project':'Deleting asset',()=>request('/'+(deleteTarget.type==='project'?'projects/':'assets/')+deleteTarget.id,undefined,'DELETE'),()=>{if(deleteTarget.type==='project'&&selected===deleteTarget.id)goto('Projects');setDeleteTarget(null);},deleteTarget.type==='project'?'Project deleted.':'Asset deleted.')}> <Trash2 size={16}/> Delete</button></div>
          {error&&<p className="error" role="alert">{error}</p>}
        </div>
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
