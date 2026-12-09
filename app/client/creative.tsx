import {renderingStyleRegistry,renderingStyleByName,type RenderingStyle} from '../shared/rendering-styles.ts';
import {migrateVisualConfig,effectiveGenerationQuality} from '../shared/image-generation-v2.ts';
import { ReviewV2, useProductionReview } from './creative-review-v2.tsx';
import { TabBlockers } from './creative-blockers.tsx';
import {TimingRepairDialog,type TimingRepairPreview} from './timing-repair-dialog.tsx';
import { index, oneOf, useRemembered } from './remember.ts';
import { planStash } from './plan-stash.ts';
import { motionSummaryLabel,shotMotionSummary } from '../shared/motion-coverage.ts';
import { wantsSequences,plannedFrames } from '../shared/sequences.ts';
import type { BriefDetails } from '../shared/creative-v2.ts';
import { VisualIdentity } from './creative-identity-v2.tsx';
import { ScriptDetails, ShotEditor } from './creative-story-v2.tsx';
import { SpeechRebalance } from './speech-rebalance.tsx';
import { SpeechTimingWorkspace, TimingReviewSummary } from './speech-timing-workspace.tsx';
import { speechWarnings } from '../shared/speech-duration.ts';
import type { RefineTarget } from './creative-story-v2.tsx';
import { emptyVisual, newScene } from '../shared/creative-v2.ts';
import { EnhancedBrief } from './creative-brief-v2.tsx';
import { useEffect, useRef, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { SampleGrid, genreArt, styleArt } from './concept-samples.tsx';
import { AiConfirmDialog, AiMark } from './ai-confirm.tsx';
import type { AiAsk } from './ai-confirm.tsx';
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, Camera, Check, ClipboardCheck, Film, Languages, LockOpen, MapPin, Move, Palette, Quote, Route, Shuffle, Users, Volume2, Wrench, Clapperboard, Lightbulb, PenLine, Settings2, Sparkles, SwatchBook, Clock3, Wand2, OctagonAlert } from 'lucide-react';
import type { FormEvent } from 'react';
import { request } from './api.ts';
import { Progress, JobProgress, workProps, type Work } from './progress.tsx';
import { configDefault, factualKinds, genres, looks, languages, sceneCounts } from '../shared/creative.ts';
import type { Creative, CreativeConfig, Draft, Provider, Routes, Shot, Source } from '../shared/creative.ts';
import { formats, kinds } from '../shared/model.ts';
import type { ImageGenRequirement, ImageGenResult, Job, LibraryEntry, Project } from '../shared/model.ts';

type Tab='research'|'script'|'scenes'|'identity'|'timing'|'review';
const tabs:[Tab,string,typeof Lightbulb][]=[['research','Research & Ideas',Lightbulb],['script','Script Writing',PenLine],['identity','Visual Identity',Palette],['scenes','Scene & Shot Planning',Clapperboard],['timing','Speech & Timing',Clock3],['review','Review & Approval',ClipboardCheck]];
const empty:Creative={config:configDefault,draft:null,approved:null,version:0};
const newSource=():Source=>({id:'S'+crypto.randomUUID().slice(0,8),title:'',url:'',excerpt:'',verified:false});
const lengths:[number,string][]=[[15,'15 seconds'],[30,'30 seconds'],[45,'45 seconds'],[60,'1 minute'],[90,'1.5 minutes'],[120,'2 minutes'],[180,'3 minutes'],[240,'4 minutes'],[300,'5 minutes']];
const lengthLabel=(s:number)=>s%60===0?`${s/60} minute${s===60?'':'s'}`:`${s} seconds`;
const select=(values:readonly string[])=>values.map(x=><option key={x}>{x}</option>);
type ScenePlanConfirmation={confirmed:{sceneId:string;title:string}[];needsAttention:{sceneId:string;title:string;reason:string}[]};
function scenePlanConfirmationNote(result?:ScenePlanConfirmation){
  if(!result)return 'Saved.';
  const ok=result.confirmed.length;
  const head=ok?`Confirmed ${ok} saved scene plan${ok===1?'':'s'}.`:'No saved scene plan could be confirmed.';
  return result.needsAttention.length?`${head} Still needs attention: ${result.needsAttention.map(x=>`${x.title} — ${x.reason}`).join(' ')}`:head;
}
function starter(p:Project,c:CreativeConfig):Draft{
  return {schemaVersion:2,artDirection:emptyVisual(),title:p.title,logline:'',storyArc:'',characters:[],environments:[{name:'Setting',description:''}],
    scenes:[{title:'Opening',seconds:c.duration,beat:'',narration:'',dialogue:[],characters:[],environment:'Setting',
      shot:'',art:'',motion:'',transition:'Cut',audio:'',sourceIds:[],production:newScene(c.duration,wantsSequences(c.details?.fields))}]};
}

type RepairResult={notes?:string[];approvedStates?:{at:number;description:string}[];movements?:{subjectId:string;type:string;visible:string;start:number|null;end:number|null}[];existingStateAt?:number;sequenceId:string;index:number;title:string;method:string;effect:string;usable:boolean;approved?:boolean;dismissed?:boolean;reason:string|null;
  actions:{id:string;type:string;states:{at:number|null;description:string;prompt:string}[]}[]};
function RepairResults({results,approve}:{results:RepairResult[];approve?:(id:string)=>ReactNode}){
  return <ul className="ready-issues">{results.map(r=><li key={r.index} className="ready-issue">
    <div className="ready-issue-text"><strong>{r.title}</strong>
      <small>{r.approved?'Applied to draft':r.dismissed?'Dismissed · Nothing applied':r.usable?'Ready for approval':'Rejected · Nothing applied'}</small>
      {r.reason&&<small>{r.reason}</small>}{r.notes?.map((note,i)=><small key={i}>{note}</small>)}</div>
    {r.usable&&!r.approved&&approve?.(r.sequenceId)}
    <div className="ready-proposal-details">
      {r.approvedStates?.length?<details className="soft-details" open={!!r.notes?.length}><summary>Actual progression proposed for approval</summary><ol>{r.approvedStates.map(s=><li key={s.at}>{s.at}s · {s.description}</li>)}</ol></details>:null}
      <details className="soft-details" open={!r.usable}><summary>View returned result{r.method?' · '+r.method:''}</summary>
        {r.effect&&<p>{r.effect}</p>}
        {r.movements?.map((m,i)=><p key={i}><strong>Proposed movement:</strong> {m.visible} · {m.start??'?'}–{m.end??'?'}s · {m.type} · subject {m.subjectId}</p>)}
        {r.existingStateAt!==undefined&&<p>Original still composition retained at {r.existingStateAt}s instead of the opening time.</p>}
        {r.actions.length?<ul>{r.actions.map((a,i)=><li key={i}>{a.type||'Proposed action'}
          {!!a.states.length&&<ol>{a.states.map((state,j)=><li key={j}>{state.at!==null?`${state.at}s · `:''}{state.description}
            {state.prompt&&state.prompt!==state.description&&<details><summary>Image prompt</summary><p>{state.prompt}</p></details>}
          </li>)}</ol>}</li>)}</ul>:<p>No action details returned.</p>}
      </details>
    </div>
  </li>)}</ul>;
}
function ShotRepairDialog({title,label,close,children}:{title:string;label:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    dialog?.showModal();
    return ()=>dialog?.close();
  },[]);
  return <dialog ref={ref} className="shot-repair-dialog" aria-label={label}
    onCancel={event=>{event.preventDefault();close();}}>
    <header className="repair-header"><div><span className="repair-eyebrow"><Wrench size={14}/> {label}</span><h3>{title}</h3></div>
      <button autoFocus type="button" onClick={close}>Close repair</button></header>
    {children}
  </dialog>;
}

export function CreativePlanner({project,document,routes,limits,active,jobs=[],online,dirtyNotes,refresh,openAI,titleField,notes,setFormat,setKind,onContinue,onApproved,work,newVideo,library=[],requirements=[],images=[]}:{
  newVideo?:{config:[CreativeConfig,Dispatch<SetStateAction<CreativeConfig>>];generate:(config:CreativeConfig)=>void;save:()=>void};
  project:Project;document:Creative|undefined;routes:Routes;limits:Provider[];active:Job|undefined;jobs?:readonly Job[];
  online:boolean;dirtyNotes:boolean;refresh:()=>void;openAI:()=>void;titleField?:ReactNode;notes?:ReactNode;setFormat?:(format:Project['format'])=>void;setKind?:(kind:Project['kind'])=>void;onContinue?:()=>void;onApproved?:()=>void;work?:Work;library?:LibraryEntry[];requirements?:ImageGenRequirement[];images?:ImageGenResult[];
}){
  const persisted=document??empty;
  const [restored,setRestored]=useState(()=>newVideo?null:planStash.read<CreativeConfig,Draft>(project.id,persisted.version));
  const savedConfig=useState<CreativeConfig>(restored?.config??persisted.config);
  const [config,setConfig]=newVideo?.config??savedConfig;
  const [editor,setEditor]=useState<{draft:Draft|null;undo:Draft[];redo:Draft[]}>({draft:restored?restored.draft:persisted.draft,undo:[],redo:[]});
  const {draft}=editor;
  const setDraft=(next:Draft|null)=>setEditor(x=>({draft:next,undo:x.draft?[...x.undo.slice(-29),x.draft]:[],redo:[]}));
  function historyMove(direction:'undo'|'redo'){
    setEditor(x=>{const next=x[direction].at(-1);if(!next||!x.draft)return x;
      const opposite=direction==='undo'?'redo':'undo';
      return {...x,draft:next,[direction]:x[direction].slice(0,-1),[opposite]:[...x[opposite].slice(-29),x.draft]};
    });
  }
  const report=useProductionReview(draft,persisted.previousApproved,config,project,library,requirements,images,persisted.existingSceneAssets??{});
  const visual=migrateVisualConfig(config,(persisted.approved||draft?.artDirection?.approved?draft?.artDirection:persisted.previousApproved?.artDirection)?.fields);
  const blocked=report?.issues.some(x=>x.severity==='Blocking');
  const sceneBlocks=report?.issues.filter(x=>x.severity==='Blocking'&&x.area==='scenes')??[];
  const sceneBlockGroups=sceneBlocks.reduce<{sceneId?:string;shotId?:string;issues:typeof sceneBlocks}[]>((groups,item)=>{
    const group=groups.find(x=>x.sceneId===item.sceneId&&x.shotId===item.shotId);
    if(group)group.issues.push(item);else groups.push({sceneId:item.sceneId,shotId:item.shotId,issues:[item]});
    return groups;
  },[]);
  const [timingPreview,setTimingPreview]=useState<TimingRepairPreview|null>(null);
  const [backgroundProposal,setBackgroundProposal]=useState<{version:number;proposal:string;shotId?:string;changes:{shotId:string;title:string;description:string;seconds:number}[]}|null>(null);
  const sceneRepairOpener=useRef<HTMLElement|null>(null);
  const [sceneRepair,setSceneRepair]=useState<{kind:'background'|'motion'|'results';shotId:string}|null>(null);
  const [bulkRepair,setBulkRepair]=useState<'repair'|'approve'|null>(null);
  const [aiRepair,setAiRepair]=useState<{version:number;route:Routes['default'];candidates:{id:string;scene:string;title:string;sequences:{id:string;name:string;method:string}[]}[];
    attempt:{jobId:string;results?:RepairResult[];skipped?:{sequenceId:string;title:string;reason:string}[];recovered?:boolean;proposal:{sequenceId:string;title:string;from:string;to:string;before:string;after:string;newIntent?:{subjectId:string;visible:string;start:number;end:number;type:string};notes?:string[];actions:{title:string;type:string;states:{at:number;description:string}[]}[]}[]|null}|null}|null>(null);
  const [repairProjectId,setRepairProjectId]=useState<string|null>(null);
  const [appliedRepairVersion,setAppliedRepairVersion]=useState<number|null>(null);
  const repairJob=aiRepair?.attempt?jobs.find(job=>job.id===aiRepair.attempt?.jobId):undefined;
  const repairRouteLimited=!!aiRepair?.route&&limits.includes(aiRepair.route.provider);
  const [repairShots,setRepairShots]=useState<string[]>([]);
  const [batchRepairMode,setBatchRepairMode]=useState(false);
  useEffect(()=>{setBatchRepairMode(false);setRepairShots([]);},[project.id]);
  const [stillReview,setStillReview]=useState<{shotId:string;reason:string}|null>(null);
  const [localProduction,setLocalProduction]=useState<{label:string;state:'supported'|'unsupported'|'unverified';reason:string}[]|null>(null);
  const [seenVersion,setSeenVersion]=useState(restored?.version??persisted.version);
  // Restored edits keep the version they started from, so a plan saved since then is reported instead of overwritten.
  const [baseline,setBaseline]=useState(()=>restored?{...persisted,version:restored.version,config:restored.baseConfig,draft:restored.baseDraft}:persisted);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [selected,setSelected]=useRemembered(project.id+'.planScene',0,index);
  const [editJson,setEditJson]=useState<string|null>(restored?.editJson??null);
  const [change,setChange]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [tab,setTab]=useRemembered<Tab>(project.id+'.planTab','research',oneOf(...tabs.map(t=>t[0])));
  const [refineOpen,setRefineOpen]=useState(false);
  const [allRenderingStyles,setAllRenderingStyles]=useState(false);
  const featuredStyles:RenderingStyle[]=['Photorealistic','Semi-realistic','Graphic Novel','Anime','Stylized 3D','Illustrated'];
  const visibleRenderingStyles=[...new Set([...featuredStyles,...(visual.requiresStyleConfirmation?[]:[visual.renderingStyle])])];
  const [asking,setAsking]=useState<{ask:AiAsk;run:()=>void;opener?:HTMLElement|null}|null>(null);
  const stale=seenVersion<persisted.version;
  const disabled=!online||!!busy||!!active;
  const locked=!!persisted.approved;
  const configDirty=!newVideo&&JSON.stringify(config)!==JSON.stringify(baseline.config);
  const draftDirty=JSON.stringify(draft)!==JSON.stringify(baseline.draft)||editJson!==null;
  useEffect(()=>{
    if(newVideo)return;
    if(configDirty||draftDirty)planStash.write(project.id,{version:seenVersion,baseConfig:baseline.config,baseDraft:baseline.draft,config,draft,editJson});
    else planStash.drop(project.id);
  },[!!newVideo,project.id,configDirty,draftDirty,seenVersion,baseline,config,draft,editJson]);
  const fact=factualKinds.has(project.kind);
  const route=routes.overrides.plan??routes.default;
  const refinement=routes.overrides.scene??routes.default;
  const scenePlanningRoute=routes.overrides['scene-shots']??routes.default;
  const staging=persisted.staging;
  const scriptLocked=!!staging?.scriptApproved;
  const stagePending=!!staging&&!staging.complete;
  const plannedCount=staging?.scenes.filter(x=>x.planned).length??0;
  const researchRoute=routes.overrides.research??routes.default;
  useEffect(()=>{if(draft&&selected>=draft.scenes.length)setSelected(Math.max(0,draft.scenes.length-1));},[draft,selected]);
  const shot=draft?.scenes[selected];
  const showRoute=(r:typeof route)=>r?`${r.provider} · ${r.model} · ${r.reasoning==='default'?'provider default':r.reasoning}`:'No route configured';
  const currentProduction=draft?draft.scenes.reduce((tot,scene)=>{
    const shots=scene.production?.shots??[];
    return {scenes:tot.scenes+1,shots:tot.shots+shots.length,
      sequences:tot.sequences+shots.reduce((n,shot)=>n+(shot.sequences?.length??0),0),
      actions:tot.actions+shots.reduce((n,shot)=>n+(shot.sequences??[]).reduce((m,seq)=>m+(seq.actions?.length??0),0),0)};
  },{scenes:0,shots:0,sequences:0,actions:0}):null;
  // Every action that sends a request to an AI provider asks first, so the user always decides.
  const confirmAi=(r:typeof route,title:string,lines:string[],confirm:string,run:()=>void,warn?:string,opener?:HTMLElement|null)=>{
    if(!r)return;
    setAsking({ask:{title,route:showRoute(r),provider:r.provider,lines,confirm,warn},run,opener});
  };
  const [focusShot,setFocusShot]=useState<{id:string;n:number}>();
  // Brings the shot with a problem into view once its scene is on screen.
  const showShot=(shotId?:string)=>{
    if(shotId)setFocusShot(x=>({id:shotId,n:(x?.n??0)+1}));
    setTimeout(()=>window.document.querySelector(shotId?`[data-shot="${CSS.escape(shotId)}"]`:'.scene-blocks')?.scrollIntoView({behavior:'smooth',block:'center'}),150);
  };
  // A brief without advanced settings allows source suggestions, so creating them must not switch that off.
  const patchDetails=(part:Partial<BriefDetails>)=>setConfig(prev=>({...prev,details:{research:'automatic' as const,fields:{},...prev.details,...part}}));
  const patch=(key:string,value:unknown)=>setConfig(prev=>({...prev,[key]:value}));
  function sources(index:number,values:Partial<Source>){
    setConfig(prev=>({...prev,sources:prev.sources.map((s,i)=>i===index?{...s,...values}:s)}));
    setConfirmed(false);
  }
  function reset(data:Creative){
    // Also covers a save that finishes after the user has left the planner.
    planStash.drop(project.id);setRestored(null);
    setBaseline(data);setConfig(data.config);setEditor({draft:data.draft,undo:[],redo:[]});setSeenVersion(data.version);setEditJson(null);setConfirmed(false);
    setSelected(i=>Math.min(i,Math.max(0,(data.draft?.scenes.length??1)-1)));
  }
  useEffect(()=>{
    if(stale&&!configDirty&&!draftDirty)reset(persisted);
  },[persisted,stale,configDirty,draftDirty]);
  // The receipt belongs to a saved revision, not to the presence of blockers.
  // Terminal job updates can arrive without changing the creative draft/version.
  const repairJobSignal=jobs.filter(j=>j.project_id===project.id&&j.process==='shot').map(j=>[j.id,j.state,j.updated].join(':')).sort().join('|');
  const [requestedRepair,setRequestedRepair]=useState<{projectId:string;version:number;id:string}|null>(null);
  const waitingForRepair=!!requestedRepair&&requestedRepair.projectId===project.id&&requestedRepair.version===seenVersion&&!(repairProjectId===project.id&&aiRepair?.version===seenVersion&&aiRepair.attempt?.jobId===requestedRepair.id&&aiRepair.attempt.proposal!==null)&&!jobs.some(j=>j.id===requestedRepair.id&&['completed','failed','cancelled','interrupted','limit'].includes(j.state));
  const repairReadEpoch=useRef(0);
  useEffect(()=>{
    // Saved motion proposals load on Scene & Shot Planning too, so the approval shows when the AI job finishes.
    if((tab!=='review'&&!(tab==='scenes'&&(!sceneRepair||sceneRepair.kind!=='background')))||!online||locked||newVideo||stale||draftDirty||configDirty||!draft||active||busy||waitingForRepair||!wantsSequences(config.details?.fields))return;
    let cancelled=false;
    const epoch=++repairReadEpoch.current;
    void request<NonNullable<typeof aiRepair>>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'review',version:seenVersion})
      .then(next=>{if(!cancelled&&epoch===repairReadEpoch.current&&next.version===seenVersion){setRepairProjectId(project.id);setAiRepair(next);}}).catch(()=>{/* Manual refresh remains available after a failed local read. */});
    return ()=>{cancelled=true;};
  },[tab,sceneRepair?.kind,online,locked,!!newVideo,stale,draftDirty,configDirty,!!draft,active?.id,active?.state,busy,waitingForRepair,repairJobSignal,project.id,seenVersion]);
  function shotPatch(value:Partial<Shot>,at=selected){
    if(draft&&draft.scenes[at])setDraft({...draft,scenes:draft.scenes.map((s,i)=>i===at?{...s,...value}:s)});
  }
  const pendingScenePlans=staging?.scenes.filter(x=>!x.planned&&!!x.id).length??0;
  async function send(action:string,label:string,body:unknown,updates=true,onSaved?:()=>void){
    if(newVideo)return;
    setBusy(label);setError('');setFeedback('');
    try {
      const response=await request<Creative & {cached?:boolean; confirmation?:ScenePlanConfirmation}>(`/projects/${project.id}/creative/${action}`,body);
      if(updates)reset(response);
      if(action==='approve'&&(body as {continue?:boolean}).continue)onApproved?.();
      setFeedback(action==='confirm-scene-plans'?scenePlanConfirmationNote(response.confirmation):response.cached?'Reused a matching validated draft. No provider request.':
        action==='generate'?'Creative job started. See progress and Jobs.':action==='approve'?'Plan approved. Scenes are available in Visuals & Animation.':'Saved.');
      onSaved?.();
    }catch(e){setError(e instanceof Error?e.message:'Creative Studio action failed.');}
    finally{setBusy('');refresh();}
  }
  const resultsUnavailable=!online||stale||draftDirty||configDirty;
  const repairUnavailable=disabled||resultsUnavailable||waitingForRepair;
  const repairVisible=!locked&&!newVideo&&(!staging||staging.scenes.some(x=>x.planned))&&wantsSequences(config.details?.fields);
  const timingCount=repairVisible?(report?.blockerCounts.local??0):0;
  async function previewTimingRepair(scope:'blockers'|'motion'='blockers',sceneId?:string){
    if(repairUnavailable)return;
    setBusy('Checking local repairs');setError('');setFeedback('');
    try{const preview=await request<TimingRepairPreview>(`/projects/${project.id}/creative/timing-repair`,{version:seenVersion,scope});
      if(sceneId){const changes=preview.changes.filter(x=>x.sceneId===sceneId);const ids=new Set(report?.issues.filter(x=>x.sceneId===sceneId).flatMap(x=>[x.id,x.repairId]).filter(Boolean));const unresolved=preview.unresolved.filter(x=>ids.has(x.id));setTimingPreview({...preview,changes,unresolved,total:changes.length+unresolved.length,repairable:changes.length});}
      else setTimingPreview(preview);}
    catch(e){setError(e instanceof Error?e.message:'Could not check local repairs.');}
    finally{setBusy('');}
  }
  async function applyTimingRepair(ids:string[]){
    if(!timingPreview||repairUnavailable||timingPreview.version!==seenVersion)return;
    setBusy('Applying local repairs');setError('');setFeedback('');
    try{
      const result=await request<Creative&{timingRepair:{before:number;resolved:number;remaining:number;changed:number;aiRequests:number;aiTokens:number}}>(`/projects/${project.id}/creative/timing-repair`,{version:timingPreview.version,scope:timingPreview.scope,proposal:timingPreview.proposal,confirm:true,selected:ids});
      const scope=timingPreview.changes.filter(c=>ids.includes(c.id));
      const scenes=new Set(scope.map(c=>c.sceneId)).size,shots=new Set(scope.map(c=>c.shotId)).size;
      const summary=result.timingRepair;
      reset(result);setTimingPreview(null);setFeedback(`Resolved ${summary.resolved} of ${summary.before} ${timingPreview.scope==='motion'?'motion concerns':'blockers'}; ${summary.remaining} remain. ${summary.changed} fields updated across ${scenes} scene(s) and ${shots} shot(s). No artwork was deleted or generated. Compatible artwork is retained; review affected playback and composition after reapproving. ${summary.aiRequests} AI requests · ${summary.aiTokens} AI tokens. Review and approve the plan yourself.`);
    }catch(e){setTimingPreview(null);setError(e instanceof Error?e.message:'Local repair was not saved.');}
    finally{setBusy('');refresh();}
  }
  const viewRepair=repairVisible&&repairProjectId===project.id&&aiRepair?.version===seenVersion&&!draftDirty&&!configDirty?aiRepair:null;
  const pending=viewRepair?.attempt?.proposal??[];
  const motionConcerns=report?.issues.filter(i=>['Warning','Unverified'].includes(i.severity)&&i.text.startsWith('Animation readiness:'))??[];
  const safeMotionCount=motionConcerns.filter(i=>i.repairability==='local'&&i.repairId).length;
  const showMotionReview=repairVisible&&(motionConcerns.length>0||!!report?.issues.some(x=>x.repair==='motion')||waitingForRepair||!!viewRepair?.attempt);
  const jobId=viewRepair?.attempt?.jobId;
  const proposals=new Map(pending.map(c=>[c.sequenceId,{
    title:c.title,
    button:<button type="button" className="primary" disabled={repairUnavailable} onClick={()=>void applyAiRepair(jobId!,c.sequenceId)}>Approve</button>,
    details:<details className="soft-details"><summary>View proposed change · {c.from} → {c.to}</summary>
      {c.notes?.map((note,i)=><p key={i}>{note}</p>)}
      {c.newIntent&&<p><strong>New required movement:</strong> {c.newIntent.visible} · {c.newIntent.start}–{c.newIntent.end}s · {c.newIntent.type} · subject {c.newIntent.subjectId}</p>}
      {c.before!==c.after&&<p>{c.before} → {c.after}</p>}
      <ul>{c.actions.map((a,i)=><li key={i}>{a.title}{a.type?' · '+a.type:''}{a.states.length>0&&<ol>{a.states.map(s=><li key={s.at}>{s.at}s · {s.description}</li>)}</ol>}</li>)}</ul>
    </details>,
  }]));
  const skipped=new Map((viewRepair?.attempt?.skipped??[]).map(item=>[item.sequenceId,item.reason]));
  const shotChecks=new Map((batchRepairMode?viewRepair?.candidates??[]:[]).map(shot=>[shot.id,<label className="repair-row-check">
    <input type="checkbox" aria-label={`Select ${shot.title} for repair`} disabled={repairUnavailable||(repairShots.length>=9&&!repairShots.includes(shot.id))} checked={repairShots.includes(shot.id)}
      onChange={e=>setRepairShots(ids=>e.target.checked?[...ids,shot.id]:ids.filter(id=>id!==shot.id))}/> Select
  </label>]));
  const repairShot=sceneRepair?draft?.scenes.flatMap(s=>s.production?.shots??[]).find(q=>q.id===sceneRepair.shotId):undefined;
  const shotSequenceIds=new Set(repairShot?.sequences?.map(s=>s.id));
  const allResults=viewRepair?.attempt?.results??[];
  const shotResults=allResults.filter(c=>shotSequenceIds.has(c.sequenceId));
  const shotResultIds=new Set(shotResults.map(c=>c.sequenceId));
  const shotPending=pending.filter(c=>shotSequenceIds.has(c.sequenceId)&&!shotResultIds.has(c.sequenceId));
  const shotSkipped=(viewRepair?.attempt?.skipped??[]).filter(c=>shotSequenceIds.has(c.sequenceId));
  const scopedBackground=sceneRepair?.kind==='background'&&backgroundProposal?.shotId===repairShot?.id&&backgroundProposal?.version===seenVersion?backgroundProposal:null;
  // Shot warnings do not block approval, but they are fixed in the same place as blockers.
  const sceneWarnings=report?.issues.filter(x=>x.severity==='Warning'&&x.area==='scenes')??[];
  const hasLocalWarnings=sceneWarnings.some(x=>x.repairability==='local');
  const hasBackgroundBlocks=sceneBlocks.some(item=>item.repair==='background');
  const hasMotionBlocks=sceneBlocks.some(item=>item.repair==='motion')||sceneWarnings.some(item=>item.repair==='motion');
  const hasWarningRepairs=sceneWarnings.some(item=>item.repair);
  const bulkBackground=backgroundProposal?.version===seenVersion&&!backgroundProposal.shotId?backgroundProposal:null;
  // Usable proposals waiting for approval: the saved motion results plus any reviewed background changes.
  const approvableRepairs=pending.length+(bulkBackground?.changes.length??0);
  const testedRepairIds=new Set([...allResults.map(r=>r.sequenceId),...skipped.keys()]);
  const freshMotion=(viewRepair?.candidates??[]).filter(q=>q.sequences.every(seq=>!testedRepairIds.has(seq.id)));
  const motionBatch=freshMotion.slice(0,9);
  const rejectedShots=(viewRepair?.candidates??[]).filter(q=>q.sequences.some(s=>skipped.has(s.id)));
  // Rejected shots can be retried only by an explicit batch of up to 9, never automatically.
  const retryRejected=rejectedShots.slice(0,9);
  const selectedRepairShots=(viewRepair?.candidates??[]).filter(q=>repairShots.includes(q.id));
  const selectedRejected=selectedRepairShots.filter(q=>rejectedShots.some(r=>r.id===q.id));
  const manualMotion=motionConcerns.filter(i=>i.repairability!=='local'&&(!i.repair||(i.repair==='motion'&&!!viewRepair&&!viewRepair.candidates.some(q=>q.id===i.shotId))));
  const bulkTitle=bulkRepair==='repair'?'Repair all':'Approve all';
  const genDisabled=disabled||locked||configDirty||draftDirty||stale||dirtyNotes||config.mode==='Manual';
  const routeLimited=route&&limits.includes(route.provider);
  const suggestOff=!!newVideo||(config.details!==undefined&&config.details.research!=='automatic')||disabled||locked||stale||configDirty||dirtyNotes||!researchRoute||limits.includes(researchRoute.provider)||!project.premise.trim()||persisted.config.mode==='Manual'||config.sources.length>=8;
  function refineTarget(target:RefineTarget){
    const process=target.type==='text'?'script':target.type==='shot'||target.type==='action'?'shot':target.kind==='style'?'direction':'identity';
    const model=routes.overrides[process]??routes.default;
    if(genDisabled||!model||limits.includes(model.provider)){setError('Save the plan and choose an available AI route first.');return;}
    confirmAi(model,'Refine only this section with AI?',['Only the selected text, shot, or visual identity and its necessary context are sent.','The rest of the draft and all existing media are kept.'],'Refine section',
      ()=>void send('generate','Starting targeted refinement',{version:seenVersion,target},false));
  }
  const refineLimited=refinement&&limits.includes(refinement.provider);
  async function inspectBackgrounds(shotId?:string){
    setBusy('Checking visual coverage repairs');setError('');setBackgroundProposal(null);
    try{
      const next=await request<NonNullable<typeof backgroundProposal>>(
        `/projects/${project.id}/creative/production-repair`,{version:seenVersion,shotId});
      setBackgroundProposal({...next,shotId});
    }
    catch(e){setError(e instanceof Error?e.message:'Could not check visual coverage repairs.');}
    finally{setBusy('');}
  }
  async function inspectLocalProduction(){
    setBusy('Checking local image capabilities');setError('');
    try{const report=await request<{localProduction?:NonNullable<typeof localProduction>}>('/imagegen/status');setLocalProduction(report.localProduction??[]);}
    catch(e){setLocalProduction([{label:'Local image generation',state:'unverified',reason:e instanceof Error?e.message:'Detection could not run.'}]);}
    finally{setBusy('');}
  }
  async function inspectAiRepair(shotId?:string){
    setBusy('Checking repair scope');setError('');
    try{await scanRepair(seenVersion,shotId);}
    catch(e){setError(e instanceof Error?e.message:'Could not check the repair scope.');}
    finally{setBusy('');}
  }
  async function scanRepair(version:number,shotId?:string){
    const epoch=++repairReadEpoch.current;
    const next=await request<NonNullable<typeof aiRepair>>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'review',version});
    if(epoch!==repairReadEpoch.current||next.version!==version)return;
    setRepairProjectId(project.id);setAiRepair(next);
    setRepairShots(ids=>(shotId?[shotId]:ids).filter(id=>next.candidates.some(shot=>shot.id===id)));
  }
  async function reviewSceneAiRepair(sceneId:string){
    if(repairUnavailable||pending.length)return;
    const scene=draft?.scenes.find(s=>s.production?.id===sceneId);
    if(!scene)return;
    const ids=new Set(scene.production?.shots.map(q=>q.id)??[]);
    setBusy('Checking scene repair scope');setError('');
    try{
      const epoch=++repairReadEpoch.current;
      const next=await request<NonNullable<typeof aiRepair>>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'review',version:seenVersion});
      if(epoch!==repairReadEpoch.current||next.version!==seenVersion)return;
      setRepairProjectId(project.id);setAiRepair(next);
      setBatchRepairMode(true);
      setRepairShots(next.candidates.filter(q=>ids.has(q.id)).slice(0,9).map(q=>q.id));
      window.requestAnimationFrame(()=>{const panel=window.document.getElementById('scoped-motion-repair');panel?.focus({preventScroll:true});panel?.scrollIntoView({block:'start'});});
    }catch(e){setError(e instanceof Error?e.message:'Could not check scene repair scope.');}
    finally{setBusy('');}
  }
  // A Review & Approval AI action has one confirmation, not an intermediate
  // shot-scope dialog. The local scope read is free and the returned revision
  // and receipt are authoritative. Results stay in the scene review.
  const directRepairContext=useRef({projectId:project.id,version:seenVersion,tab,start:startAiRepair});
  directRepairContext.current={projectId:project.id,version:seenVersion,tab,start:startAiRepair};
  async function confirmReviewMotionRepair(shotId:string,opener:HTMLElement|null){
    if(repairUnavailable||asking)return;
    const shot=draft?.scenes.flatMap(s=>s.production?.shots??[]).find(q=>q.id===shotId);
    if(!shot)return;
    const current=()=>{const ctx=directRepairContext.current;return ctx.projectId===project.id&&ctx.version===seenVersion&&ctx.tab==='review';};
    setBusy('Checking repair scope');setError('');setFeedback('');
    try{
      const epoch=++repairReadEpoch.current;
      const next=await request<NonNullable<typeof aiRepair>>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'review',version:seenVersion});
      if(!current()||epoch!==repairReadEpoch.current||next.version!==seenVersion)return;
      setRepairProjectId(project.id);setAiRepair(next);
      // Individual requests never select shots in the batch workspace.
      if(!batchRepairMode)setRepairShots([]);
      const sequenceIds=new Set(shot.sequences?.map(s=>s.id));
      const saved=next.attempt?.proposal??[];
      if(saved.some(p=>sequenceIds.has(p.sequenceId))){
        sceneRepairOpener.current=opener;setSceneRepair({kind:'results',shotId});return;
      }
      if(saved.length){setError('Approve or dismiss pending proposals before requesting another AI repair.');return;}
      const candidate=next.candidates.find(q=>q.id===shotId);
      if(!candidate){setError('This shot is no longer eligible for an AI repair. Review its current movement and visual states.');return;}
      if(!next.route||config.mode==='Manual'||limits.includes(next.route.provider)){
        setError('Choose an available AI provider and enable AI mode before requesting a repair.');return;
      }
      const reasons=(next.attempt?.skipped??[]).filter(r=>candidate.sequences.some(s=>s.id===r.sequenceId)).map(r=>r.reason);
      const missing=report?.issues.some(i=>i.shotId===shotId&&i.id?.includes('missing-motion-intention'));
      setSceneRepair(null);
      confirmAi(next.route,reasons.length?'Retry rejected repair for this shot?':missing?'Generate missing movement with AI?':'Request a repair proposal for this shot?',[
        candidate.scene+' · '+candidate.title,
        missing?'Propose the missing movement intention and its linked full-frame visual states.':'Propose visual progression for the selected movement.',
        'Only this shot and its necessary context are sent. Your draft changes only after approval.',
        ...reasons
      ],reasons.length?'Retry with AI':'Request proposal',()=>{
        if(current())void directRepairContext.current.start(next.route,next.attempt?.jobId??null,[shotId],reasons.length>0);
      },reasons.length?'A new AI request uses tokens and includes the previous rejection reasons.':undefined,opener);
    }catch(e){if(current())setError(e instanceof Error?e.message:'Could not check the repair scope.');}
    finally{setBusy('');}
  }
  function openRepair(kind:'background'|'motion'|'results',shotId:string,opener?:HTMLElement){
    if(kind==='results'?resultsUnavailable:repairUnavailable)return;
    if(kind==='motion'&&tab==='review'){
      void confirmReviewMotionRepair(shotId,opener??(window.document.activeElement instanceof HTMLElement?window.document.activeElement:null));return;
    }
    const inline=tab==='scenes'||tab==='review';
    if(inline){
      sceneRepairOpener.current=opener??(window.document.activeElement instanceof HTMLElement?window.document.activeElement:null);
      setFeedback('');
      const hasSavedProposal=kind==='motion'&&pending.some(p=>draft?.scenes.some(s=>s.production?.shots.some(q=>q.id===shotId&&q.sequences?.some(seq=>seq.id===p.sequenceId))));
      setSceneRepair({kind:hasSavedProposal?'results':kind,shotId});
    }else window.requestAnimationFrame(()=>{
      const panel=window.document.getElementById(kind==='background'?'safe-background-repair':'scoped-motion-repair');
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView({block:'start'});
    });
    if(kind==='background')void inspectBackgrounds(inline?shotId:undefined);
    else void inspectAiRepair(kind==='results'?undefined:shotId);
  }
  function restoreRepairFocus(opener:HTMLElement|null){
    window.requestAnimationFrame(()=>{
      if(opener?.isConnected&&!opener.matches(':disabled'))opener.focus({preventScroll:true});
      else window.document.querySelector<HTMLElement>('.plan-tabs [aria-selected="true"]')?.focus({preventScroll:true});
    });
  }
  function closeSceneRepair(){
    const opener=sceneRepairOpener.current;
    sceneRepairOpener.current=null;
    setSceneRepair(null);
    restoreRepairFocus(opener);
  }
  async function openBulkRepair(mode:'repair'|'approve',opener:HTMLElement){
    if(repairUnavailable)return;
    sceneRepairOpener.current=opener;
    setBulkRepair(mode);setBusy('Checking repair scope');setError('');setFeedback('');setBackgroundProposal(null);
    try{
      const background=hasBackgroundBlocks?request<NonNullable<typeof backgroundProposal>>(
        `/projects/${project.id}/creative/production-repair`,{version:seenVersion}):Promise.resolve(null);
      const checks=await Promise.allSettled([background,hasMotionBlocks?scanRepair(seenVersion):Promise.resolve()] as const);
      if(checks[0].status==='fulfilled')setBackgroundProposal(checks[0].value);
      const failed=checks.find(r=>r.status==='rejected');
      if(failed?.status==='rejected')setError(failed.reason instanceof Error?failed.reason.message:'Some repairs could not be checked.');
    }finally{setBusy('');}
  }
  function closeBulkRepair(){
    setBulkRepair(null);
    const opener=sceneRepairOpener.current;
    sceneRepairOpener.current=null;
    restoreRepairFocus(opener);
  }
  function confirmRetryRejected(){
    const route=viewRepair?.route;
    if(!route||repairUnavailable||pending.length||!retryRejected.length)return;
    confirmAi(route,'Retry rejected shots?',[...retryRejected.map(q=>`${q.scene} · ${q.title}`),rejectedShots.length>retryRejected.length?'Only the first 9 rejected shots are included. Retry the rest in a later batch.':'Each shot is one bounded AI request. The retry can be rejected again; your draft is unchanged.'],'Retry rejected shots',()=>void startAiRepair(route,jobId??null,retryRejected.map(q=>q.id)),allResults.length?'The new batch replaces the displayed batch.':undefined);
  }
  function confirmBulkMotion(){
    const route=viewRepair?.route;
    if(!route||repairUnavailable||pending.length||!motionBatch.length)return;
    const opener=sceneRepairOpener.current;
    sceneRepairOpener.current=null;
    setBulkRepair(null);
    confirmAi(route,'Request repair proposals for these shots?',motionBatch.map(q=>`${q.scene} · ${q.title}`),
      'Request proposals',()=>void startAiRepair(route,jobId??null,motionBatch.map(q=>q.id)),
      allResults.length?'The new batch replaces the displayed batch. Your draft is unchanged.':undefined,opener);
  }
  async function approveBulkRepairs(){
    const background=bulkBackground?.changes.length?bulkBackground:null;
    const motionCount=pending.length;
    if(repairUnavailable||(!background&&!motionCount))return;
    const root=`/projects/${project.id}/creative/`;
    let nextVersion=seenVersion,motionSaved=false;
    setBusy('Applying reviewed repairs');setError('');setFeedback('');
    try{
      if(motionCount){
        const saved=await request<Creative>(root+'scoped-production-repair',{operation:'apply',version:seenVersion,confirm:true,jobId});
        reset(saved);nextVersion=saved.version;motionSaved=true;setAiRepair(null);setRepairShots([]);
      }
      if(background){
        const reviewed=motionSaved?await request<NonNullable<typeof backgroundProposal>>(root+'production-repair',{version:nextVersion}):background;
        if(JSON.stringify(reviewed.changes)!==JSON.stringify(background.changes)){
          setBackgroundProposal(reviewed);
          throw new Error('The safe background proposals changed. Review them before approving.');
        }
        const saved=await request<Creative>(root+'production-repair',{version:reviewed.version,proposal:reviewed.proposal});
        reset(saved);setBackgroundProposal(null);
      }
      setFeedback('All reviewed, usable repairs were saved. Other issues were left unchanged.');
      closeBulkRepair();
    }catch(e){
      if(motionSaved)setFeedback('Motion repairs were saved. Backgrounds have not changed.');
      setError(e instanceof Error?e.message:'Could not approve repairs.');
      if(motionSaved){
        setBackgroundProposal(null);
        try{setBackgroundProposal(await request<NonNullable<typeof backgroundProposal>>(root+'production-repair',{version:nextVersion}));}
        catch{/* The user can close and reopen the review. */}
      }
    }finally{setBusy('');refresh();}
  }
  function confirmShotRepair(shotId:string,title:string){
    const route=viewRepair?.route;
    if(!route||repairUnavailable||pending.length)return;
    const opener=sceneRepairOpener.current;
    sceneRepairOpener.current=null;
    setSceneRepair(null);
    const rejected=rejectedShots.find(q=>q.id===shotId);
    confirmAi(route,rejected?'Retry rejected repair for this shot?':'Request a repair proposal for this shot?',[title,...(rejected?rejected.sequences.flatMap(s=>skipped.has(s.id)?[skipped.get(s.id)!]:[]):[])],
      rejected?'Retry with AI':'Request proposal',()=>void startAiRepair(route,jobId??null,[shotId],!!rejected,opener),
      rejected?'The previous rejection reasons will be included. A new AI request may still fail.':undefined,opener);
  }
  function finishAiConfirm(confirmed:boolean){
    if(!asking)return;
    setAsking(null);
    if(asking.opener!==undefined)restoreRepairFocus(asking.opener);
    if(confirmed)asking.run();
  }
  async function applyAiRepair(jobId:string,sequenceId?:string){
    setBusy('Applying reviewed motion proposal');setError('');setFeedback('');
    try{
      const next=await request<Creative>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'apply',version:seenVersion,confirm:true,jobId,sequenceId});
      reset(next);setAiRepair(null);setRepairShots([]);setAppliedRepairVersion(next.version);
      setFeedback(sequenceId?'Change approved. Other proposed changes remain available.':'All proposed changes approved. Artwork and playback still need verification.');
      try{await scanRepair(next.version);}
      catch{setFeedback('Motion proposal applied. Use Review AI repair scope to refresh the remaining shots.');}
    }catch(e){setError(e instanceof Error?e.message:'Could not apply the motion proposal.');}
    finally{setBusy('');refresh();}
  }
  async function confirmIntentionalStill(){
    if(!stillReview||repairUnavailable||pending.length||!stillReview.reason.trim())return;
    setBusy('Recording intentional still');setError('');
    try{
      const next=await request<Creative>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'confirm-still',version:seenVersion,confirm:true,shotId:stillReview.shotId,reason:stillReview.reason});
      reset(next);setStillReview(null);setAiRepair(null);setRepairShots([]);setFeedback('Intentional still recorded. The shot remains static; no AI request was made.');
    }catch(e){setError(e instanceof Error?e.message:'Could not record intentional still.');}
    finally{setBusy('');refresh();}
  }
  async function dismissAiProposals(){
    if(repairUnavailable||!jobId||!pending.length)return;
    setBusy('Dismissing pending proposals');setError('');
    try{
      await request(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'dismiss',version:seenVersion,confirm:true,jobId});
      await scanRepair(seenVersion);
      setFeedback('Pending proposals dismissed. The draft is unchanged.');
    }catch(e){setError(e instanceof Error?e.message:'Could not dismiss proposals.');}
    finally{setBusy('');refresh();}
  }
  async function startAiRepair(route:Routes['default'],previousJobId:string|null,shotIds=repairShots,confirmRetry=false,shotOpener?:HTMLElement|null){
    if(repairUnavailable||pending.length)return;
    setBusy('Starting scoped repair');setError('');
    try{
      const started=await request<{id:string}>(`/projects/${project.id}/creative/scoped-production-repair`,{operation:'start',version:seenVersion,shotIds,route,previousJobId,confirm:true,confirmRetry});
      ++repairReadEpoch.current;
      if(started.id)setRequestedRepair({projectId:project.id,version:seenVersion,id:started.id});
      setAiRepair(null);setRepairShots([]);setBatchRepairMode(false);setFeedback('Repair requested. Saved proposals will appear automatically when the job finishes.');
      if(shotOpener!==undefined&&shotIds.length===1){sceneRepairOpener.current=shotOpener;setSceneRepair({kind:'results',shotId:shotIds[0]!});}
      else setSceneRepair(current=>current?.kind==='motion'?{...current,kind:'results'}:current);
    }catch(e){setError(e instanceof Error?e.message:'Could not start repair.');}
    finally{setBusy('');refresh();}
  }
  function doSaveDraft(){
    let result:Draft|string=draft as Draft;
    if(editJson!==null){try{result=JSON.parse(editJson);}catch{setError('Fix the draft JSON before saving.');return;}}
    void send('draft','Validating and saving draft',{version:seenVersion,draft:result});
  }
  // Runs a saved-state action. Pending brief or draft edits are saved first (no AI), so the action never runs on stale work.
  const saveThenRun=(label:string,action:string,extra:Record<string,unknown>,updates=true)=>{
    void (async()=>{
      setBusy('Saving pending edits');setError('');setFeedback('');
      let version=seenVersion;
      try{
        if(configDirty){const saved=await request<Creative>(`/projects/${project.id}/creative/config`,{version,config});reset(saved);version=saved.version;}
        if(draftDirty){
          let result:Draft|string=draft as Draft;
          if(editJson!==null){try{result=JSON.parse(editJson);}catch{throw new Error('Fix the draft JSON before running this action.');}}
          const saved=await request<Creative>(`/projects/${project.id}/creative/draft`,{version,draft:result});reset(saved);version=saved.version;
        }
        setBusy(label);
        const response=await request<Creative & {confirmation?:ScenePlanConfirmation}>(`/projects/${project.id}/creative/${action}`,{...extra,version});
        if(updates)reset(response);
        setFeedback(action==='confirm-scene-plans'?scenePlanConfirmationNote(response.confirmation):action==='generate'?'Creative job started. See progress and Jobs.':'Saved.');
      }catch(e){setError(e instanceof Error?e.message:'Creative Studio action failed.');}
      finally{setBusy('');refresh();}
    })();
  };
  const saveDraftOff=disabled||locked||stale||configDirty||!draftDirty;
  const needDraft=<p className="muted">No script yet. Generate a creative plan in Research & Ideas or start a manual draft there.</p>;
  const planningOff=disabled||locked||stale||dirtyNotes||!scriptLocked||!scenePlanningRoute||limits.includes(scenePlanningRoute.provider)||config.mode==='Manual';
  const planningReason=locked?'Unlock the approved plan to make changes.':!scriptLocked?'Approve the script first.':stale?'Reload the saved version first.':dirtyNotes?'Save pending changes first.':!scenePlanningRoute?'Choose an AI route in AI settings.':limits.includes(scenePlanningRoute.provider)?'The selected provider is paused after a usage limit.':config.mode==='Manual'?'Manual mode does not dispatch AI requests.':disabled?'Another operation is active or the server is unavailable.':'';
  const planSceneBatch=(all:boolean)=>{const ids=staging?.scenes.filter(x=>all||!x.planned).map(x=>x.id)??[];if(!ids.length)return;const label=all?'Generate All Scenes':'Generate Missing Scenes';confirmAi(scenePlanningRoute,all?'Generate all scenes & shots?':'Generate missing scenes & shots?',[`${ids.length} separate AI scene request${ids.length===1?'':'s'} will run sequentially.`,...(all&&plannedCount?['Already planned scenes will be regenerated; prior draft versions and media are retained, but changed artwork requirements may need review.']:[]),'Each completed scene is saved before the next request. If one fails, generation stops; use Generate Missing Scenes to resume missing work. No automatic retry.'],label,()=>saveThenRun(all?'Planning all scenes':'Planning missing scenes','generate',{stage:'scene-shots',sceneIds:ids,sceneBatch:all?'all':'missing',force:true},false));};
  const reuseScene=(id:string)=>saveThenRun('Checking compatible saved scene response','generate',{stage:'scene-shots',sceneId:id,reuseSaved:true},false);
  const planScene=(id:string)=>confirmAi(scenePlanningRoute,'Generate scenes & shots?',['Plans only the selected approved narrative scene.','Preserves the script and other saved scene plans.','Locally compiles full-frame sequences, state IDs and motion intentions. No separate technical action request.'],'Generate Scenes & Shots',()=>saveThenRun('Planning selected scene','generate',{stage:'scene-shots',sceneId:id,force:true},false));
  const total=draft?.scenes.reduce((n,s)=>n+s.seconds,0)??0;
  const missingSeconds=config.duration-total;
  const missingSceneCapacity=config.sceneCount?config.sceneCount-(draft?.scenes.length??0):24-(draft?.scenes.length??0);
  const canCompleteScript=!!staging&&missingSeconds>0&&missingSceneCapacity>0&&(!config.sceneCount||missingSceneCapacity<=missingSeconds);
  const completeScript=()=>confirmAi(route,'Generate missing script scenes?',[ `Only the remaining ${missingSeconds}s of narrative will be requested.`, 'Existing script scenes, their narration and dialogue, and registered story identities stay unchanged. Review the complete script before planning shots.'],'Generate missing script scenes',()=>void send('generate','Completing the script',{version:seenVersion,stage:'script-missing',force:true},false));
  const tabIndex=tabs.findIndex(x=>x[0]===tab);
  const nextTab=tabs[tabIndex+1];
  const prevTab=tabIndex>0?tabs[tabIndex-1]:undefined;
  const barWork=work??(busy?{label:busy}:null);
  return <section className="panel form creative-planner" aria-label="Creative plan">
    <header className="plan-head">
      <span className="plan-mark" aria-hidden="true"><Sparkles size={22}/></span>
      <div className="plan-title" title="Research, write, plan and approve your video in one place."><span className="eyebrow">CREATIVE STUDIO</span><h2>Story and creative plan</h2></div>
      <ol className="plan-progress" aria-label="Progress">{([['Story notes',!!project.premise.trim()],['Brief saved',persisted.version>0],
        ['Script drafted',!!persisted.draft],...(staging?[['Script approved',scriptLocked],['Scenes planned',staging.complete]]:[]),['Plan approved',persisted.approved!=null]] as [string,boolean][]).map(([label,done],i)=>
        <li key={label} className={done?'done':''}><span aria-hidden="true">{done?<Check size={13}/>:i+1}</span>{label}</li>)}</ol>
    </header>
    <div className="plan-tabs" role="tablist" aria-label="Creative Studio sections">{tabs.map(([id,label,Icon],i)=>
      <button key={id} role="tab" aria-selected={tab===id} aria-pressed={tab===id} disabled={(id==='review'&&(stagePending||!persisted.draft?.scenes.length))||(id==='timing'&&!persisted.draft?.scenes.length)} title={id==='review'&&stagePending?'Generate every scene in Scene & Shot Planning first':undefined} onClick={()=>setTab(id)}><span className="plan-tab-icon"><Icon size={16}/></span><span className="plan-tab-text"><small>{id==='script'&&staging?(scriptLocked?'Approved':persisted.draft?'Review script':'Not started'):id==='scenes'&&staging?`${plannedCount}/${staging.scenes.length} planned`:(id==='research'?persisted.version>0:id==='script'?!!persisted.draft?.logline:id==='scenes'?!!persisted.draft?.scenes.length:id==='identity'?!!persisted.draft?.artDirection?.approved:locked)?'Ready':'Step '+(i+1)}</small>{label}</span></button>)}</div>
    {active&&<JobProgress job={active}/>}
    {busy&&<Progress label={busy}/>}
    {feedback&&<p role="status">{feedback}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {restored&&!stale&&!locked&&(configDirty||draftDirty)&&<div className="message" role="status"><span>Your unsaved edits were restored. Save them, or discard them.</span>
      <button type="button" onClick={()=>reset(persisted)}>Discard edits</button></div>}
    {stale&&(configDirty||draftDirty)&&<div className="message"><span>The saved draft changed. Reload it before editing.</span>
      <button onClick={()=>reset(persisted)}>Load saved version</button></div>}
    <form id="brief-form" className="form" hidden={tab!=='research'} onSubmit={e=>{e.preventDefault();void send('config','Saving creative brief',{version:seenVersion,config});}}>
      <div className="brief-groups">
        <div className="brief-column">
          <fieldset className="brief-card project-card-group">
            <legend><Clapperboard size={15}/> Project</legend>
            <div className="concept-input-row">{titleField}{notes}</div>
          </fieldset>
        <fieldset className="brief-card concept-card" disabled={disabled||locked||stale}>
          <legend><SwatchBook size={15}/> Concept</legend>
          <label>Content type<select value={project.kind} disabled={!setKind} onChange={e=>setKind?.(e.target.value as Project['kind'])}>{select(kinds)}</select></label>
          <div className="concept-block"><div className="line"><strong>Genre</strong><small className="muted">Pick up to two. The first is the primary genre.</small></div>
            <SampleGrid label="Genre" items={genres} art={genreArt} max={2} selected={config.genre}
              onPick={name=>{
                const cur=config.genre;
                if(name==='AI decides'){patch('genre',['AI decides']);return;}
                const base=cur.filter(g=>g!=='AI decides');
                if(base.includes(name)){const rest=base.filter(g=>g!==name);patch('genre',rest.length?rest:['AI decides']);}
                else patch('genre',[...base,name].slice(-2));
              }}/></div>
          <div className="concept-block"><div className="line"><strong>Visual theme</strong><small className="muted">The visual atmosphere and mood.</small></div>
            <SampleGrid label="Visual theme" items={['AI decides','Cinematic fantasy','Dark folklore','Minimalist']} art={styleArt} selected={[migrateVisualConfig(config).visualTheme||'AI decides']} onPick={name=>patch('visualTheme',name==='AI decides'?'':name)}/></div>
          <label>Visual atmosphere<input value={migrateVisualConfig(config).visualTheme} maxLength={300} onChange={e=>patch('visualTheme',e.target.value)}/></label>
          <div className="concept-block rendering-style-selector">
            <strong>Rendering Style</strong><p>Choose how your video’s artwork should look.</p>
            {!allRenderingStyles?<SampleGrid label="Rendering Style" items={visibleRenderingStyles} art={name=>renderingStyleByName(name)!.thumbnail}
              selected={visual.requiresStyleConfirmation?[]:[visual.renderingStyle]} onPick={name=>patch('renderingStyle',name)}/>:
              ['Realistic and Cinematic','Illustration and Animation','Artistic and Specialized'].map(category=><div key={category}><h4>{category}</h4>
                <SampleGrid label={category+' rendering styles'} items={renderingStyleRegistry.filter(s=>s.category===category).map(s=>s.name)}
                  art={name=>renderingStyleByName(name)!.thumbnail} selected={visual.requiresStyleConfirmation?[]:[visual.renderingStyle]} onPick={name=>patch('renderingStyle',name)}/></div>)}
            <button type="button" aria-expanded={allRenderingStyles} onClick={()=>setAllRenderingStyles(v=>!v)}>{allRenderingStyles?'Show fewer styles':'View all 18 rendering styles'}</button>
            {!visual.requiresStyleConfirmation&&<p><strong>{visual.renderingStyle}</strong> · {renderingStyleByName(visual.renderingStyle)?.description}</p>}
            <small>Licensed visual examples. Recommended model family: {renderingStyleByName(visual.renderingStyle)?.recommendedModels.join(' or ')}. Actual results depend on the installed checkpoint and may differ from these examples. <a href="/rendering-styles/credits.html" target="_blank" rel="noreferrer">Thumbnail credits</a></small>
          </div>
          {visual.requiresStyleConfirmation&&<small className="muted">Your old theme specifies atmosphere, not rendering technique. Pick a style before generating new artwork. Existing artwork is kept.</small>}
        </fieldset>
        </div>
        <div className="brief-column">
          <div className="brief-settings">
        <fieldset className="brief-card" disabled={disabled||locked||stale}>
          <legend><Clock3 size={15}/> Format</legend>
          <label>Length<select value={config.duration} onChange={e=>patch('duration',Number(e.target.value))}>
            {!lengths.some(([s])=>s===config.duration)&&<option value={config.duration}>{lengthLabel(config.duration)} (custom)</option>}
            {lengths.map(([s,label])=><option key={s} value={s}>{label}</option>)}</select></label>
          <label>Number of scenes<select aria-label="Number of scenes" value={config.sceneCount??0} onChange={e=>patch('sceneCount',Number(e.target.value))}>
            <option value={0}>AI decides</option>{sceneCounts.map(n=><option key={n} value={n} disabled={n>config.duration}>{n} scene{n===1?'':'s'}</option>)}</select>
            {!!config.sceneCount&&config.duration>0&&<small className="muted">About {Math.round(config.duration/config.sceneCount*10)/10}s per scene</small>}</label>
          <label>Shots per scene<select aria-label="Shots per scene" value={config.shotsPerScene??0} onChange={e=>patch('shotsPerScene',Number(e.target.value))}>
            <option value={0}>AI decides (usually 2–3)</option>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} shot{n===1?'':'s'}</option>)}</select>
            <small className="muted">Used when the AI writes the plan. More shots mean more images to generate.</small></label>
          <label>Language<select value={config.language} onChange={e=>patch('language',e.target.value)}>{select(languages)}</select></label>
          <label>Production quality target<select value={config.quality} onChange={e=>patch('quality',e.target.value)}>{select(['Draft','Cinematic','Premium'])}</select>
            <small>Guides the creative plan. Artwork follows this level unless you choose a different image generation quality below.</small></label>
          <label>Aspect ratio<select aria-label="Aspect ratio" value={project.format} disabled={!online||!!busy||!setFormat} onChange={e=>setFormat?.(e.target.value as Project['format'])}>{select(formats)}</select></label>
        </fieldset>
        <fieldset className="brief-card" disabled={disabled||locked||stale}>
          <legend><Settings2 size={15}/> Workflow</legend>
          <label>Mode<select value={config.mode} onChange={e=>patch('mode',e.target.value)}>{select(['Automatic','Guided','Manual'])}</select></label>
          <details className="soft-details"><summary>Artwork quality and continuity</summary><label>Image generation quality<select value={migrateVisualConfig(config).generation.quality} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,quality:e.target.value as 'project'|'Draft'|'Cinematic'|'Premium'})}>
            <option value="project">Match production quality</option>{select(['Draft','Cinematic','Premium'])}</select>
            <small>Sets the ComfyUI image preset and animated-shot image-count cap. “Match production quality” uses the setting above.</small></label>
          <div className="chip-toggles">
            {(['characterConsistency','environmentConsistency','frameContinuity'] as const).map(key=><label className={'chip-toggle'+(migrateVisualConfig(config).generation[key]?' on':'')} key={key}><input type="checkbox" checked={migrateVisualConfig(config).generation[key]} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,[key]:e.target.checked})}/>{({characterConsistency:'Character consistency',environmentConsistency:'Environment consistency',frameContinuity:'Frame continuity'})[key]}</label>)}
          </div></details><div className="chip-toggles">
            <label className={'chip-toggle'+(config.dialogue?' on':'')}><input type="checkbox" checked={config.dialogue} onChange={e=>patch('dialogue',e.target.checked)}/> Dialogue</label>
            <label className={'chip-toggle'+(config.captions?' on':'')}><input type="checkbox" checked={config.captions} onChange={e=>patch('captions',e.target.checked)}/> Captions</label>
          </div>
          <div className="brief-readonly"><strong>Production model</strong><span>Full-frame shots</span>
            <small className="muted">Still shots use one complete image. Animated shots use ordered complete images when movement calls for them.</small></div>
          <label>Research mode<select value={config.details?.research??'automatic'} onChange={e=>patchDetails({research:e.target.value as BriefDetails['research']})}>
            <option value="automatic">AI suggests sources (you confirm)</option><option value="manual">Manual sources</option><option value="disabled">Disabled</option></select>
            {fact&&<small className="muted">Factual plans always need reviewed sources before approval.</small>}</label>
          <details><summary>Image generation preferences</summary><div className="form">
            <label>Checkpoint override<input placeholder="Automatic (installed compatible SDXL)" value={config.generation?.checkpoint??''} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,checkpoint:e.target.value||null})}/></label>
            <label><input type="checkbox" checked={!!config.generation?.referenceConditioning} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,referenceConditioning:e.target.checked?{weight:.35,startAt:.25,endAt:.85}:null})}/> Override automatic shot reference conditioning</label>
            {config.generation?.referenceConditioning&&(['weight','startAt','endAt'] as const).map(key=><label key={key}>{({weight:'Reference weight',startAt:'Sampling start (fraction)',endAt:'Sampling end (fraction)'})[key]}<input type="number" step={.05} min={key==='weight'?.05:0} max={1} value={config.generation!.referenceConditioning![key]} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,referenceConditioning:{...config.generation!.referenceConditioning!,[key]:Number(e.target.value)}})}/></label>)}
            <small>Off preserves the existing automatic policy. Overrides affect future complete-shot candidates; one-frame corrections can override them. No visual improvement is guaranteed.</small>
            <label><input type="checkbox" checked={migrateVisualConfig(config).generation.inspection} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,inspection:e.target.checked})}/>Quality inspection</label>
            <label>Visual production mode<select value={migrateVisualConfig(config).generation.productionMode??'fast'} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,productionMode:e.target.value as 'guided'|'fast'})}><option value="guided">Guided — require visual acceptance</option><option value="fast">Fast — allow unreviewed drafts</option></select></label><small>Guided requires accepted opening artwork and reviewed final shot artwork. Existing projects keep their saved policy.</small><label><input type="checkbox" disabled={migrateVisualConfig(config).generation.productionMode==='guided'} checked={migrateVisualConfig(config).generation.productionMode==='guided'||migrateVisualConfig(config).generation.approveOpeningFrameFirst} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,approveOpeningFrameFirst:e.target.checked})}/>Approve opening frame first</label><small>For animated complete shots, prepare and approve the opening image before generating remaining states. Off keeps normal batch generation.</small>
            {(['poseGuidance','referenceGeneration','seedMode'] as const).map(key=><label key={key}>{({poseGuidance:'Pose guidance',referenceGeneration:'Reference generation',seedMode:'Seed management'})[key]}<select value={migrateVisualConfig(config).generation[key]} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,[key]:e.target.value})}>{select(({poseGuidance:['auto','off'],referenceGeneration:['auto','manual'],seedMode:['auto','sequence','manual']})[key])}</select></label>)}
            <label>Reference influence on shots<select value={migrateVisualConfig(config).generation.referenceStrength??'standard'} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,referenceStrength:e.target.value as 'standard'|'stronger'})}><option value="standard">Standard</option><option value="stronger">Stronger</option></select><small>Stronger keeps faces and objects closer to their reference, but may copy its pose or background.</small></label>
            <label>Maximum retries<input type="number" min={0} max={2} value={migrateVisualConfig(config).generation.maxRetries} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,maxRetries:Number(e.target.value)})}/></label>
            <label>Manual seed<input type="number" min={0} max={4294967295} value={migrateVisualConfig(config).generation.seed} onChange={e=>patch('generation',{...migrateVisualConfig(config).generation,seed:Number(e.target.value)})}/></label>
          </div></details>
        </fieldset>
          </div>
        </div>
      </div>
      <EnhancedBrief value={config.details} factual={fact} disabled={disabled||locked||stale} onChange={v=>patch('details',v)}/>
    </form>
      <form className="form sources-box" hidden={tab!=='research'} onSubmit={e=>{e.preventDefault();void send('config','Saving sources',{version:seenVersion,config});}}>
        <div className="line"><div><h3>Research sources <small className="muted">{fact?'(required for factual videos)':'(optional)'}</small></h3>
          <p className="muted">The AI suggests sources from its own knowledge. It can’t browse, so open each link, check it, then tick “I checked this source”. Only checked sources are sent back to the AI.</p></div>
          <button type="button" className="primary ai-button" title="Uses AI tokens. You'll be asked to confirm first." disabled={suggestOff} onClick={()=>confirmAi(researchRoute,'Suggest sources with AI?',['Sends your topic, story idea and the sources you already have to the provider.','It can’t browse: suggestions come from its own knowledge and arrive unchecked, so you decide which to keep.'],'Suggest sources',()=>void send('generate','Suggesting sources',{version:seenVersion,sources:true},false))}><Sparkles size={15}/> Suggest sources with AI</button></div>
        <small className="muted">{researchRoute?`Uses ${showRoute(researchRoute)}${routes.overrides.research?'':' (default route)'}.`:'No AI route configured for research.'}{!project.premise.trim()?' Add your story idea in Research & Ideas first.':''}{configDirty?' Save your sources or brief first.':''}{dirtyNotes?' Save your story notes first.':''}</small>
        {config.sources.map((s,i)=><fieldset className={'form source-row'+(s.verified?' checked':'')} key={s.id} disabled={disabled||locked||stale}>
          <legend>Source {i+1} · {s.verified?'checked by you':'not checked yet'}</legend>
          <label>Source title<input required maxLength={120} value={s.title} onChange={e=>sources(i,{title:e.target.value,verified:false})}/></label>
          <label>HTTPS source URL<input required type="url" maxLength={500} value={s.url} onChange={e=>sources(i,{url:e.target.value,verified:false})}/></label>
          <label>Relevant excerpt<textarea required maxLength={900} rows={2} value={s.excerpt} onChange={e=>sources(i,{excerpt:e.target.value,verified:false})}/></label>
          <div className="inline"><a href={s.url} target="_blank" rel="noreferrer noopener">Open source</a>
            <label className="checkline"><input type="checkbox" checked={s.verified} onChange={e=>sources(i,{verified:e.target.checked})}/> I checked this source</label>
            <button type="button" onClick={()=>patch('sources',config.sources.filter((_,k)=>k!==i))}>Remove</button></div>
        </fieldset>)}
        {!config.sources.length&&<p className="muted">No sources yet.</p>}
        <div className="inline">
          {!locked&&<button type="button" disabled={disabled||stale||config.sources.length>=8} onClick={()=>patch('sources',[...config.sources,newSource()])}>Add a source myself</button>}
          {!newVideo&&!locked&&<button disabled={disabled||stale||!configDirty}>Save sources</button>}
        </div>
      </form>
    <div hidden={tab!=='script'} className="form"><TabBlockers issues={report?.issues??[]} area="script" tab="Script Writing"/>
      {staging&&<div className="message"><strong>{scriptLocked?'Script approved':'Script awaiting approval'}</strong><p>{scriptLocked?'Scene planning uses this approved narrative. Unlock the script before editing its narrative; saved scene plans and media are kept.':'Review the complete narrative, narration and dialogue, then approve the script before generating any production shots.'}</p>{fact&&!scriptLocked&&<label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirm the reviewed sources support the script.</label>}</div>}
      {staging&&missingSeconds>0&&<div className="form message"><strong>Incomplete narrative · {missingSeconds}s remaining</strong><p>{total}s of the requested {config.duration}s are saved. Complete the missing story scenes before approval.</p><button type="button" className="primary" disabled={!canCompleteScript||disabled||locked||stale||configDirty||draftDirty||dirtyNotes||!route||limits.includes(route.provider)||config.mode==='Manual'} onClick={completeScript}><AiMark/>Generate missing script scenes</button>{!canCompleteScript&&<small>Adjust the scene count or complete the missing duration manually first.</small>}</div>}
      {!draft?needDraft:<fieldset className="script-view" disabled={disabled||locked||stale||scriptLocked}>
        <div className="section-head"><span className="section-icon"><BookOpen size={18}/></span><div><h3>Script</h3><small>{draft.scenes.length} scene{draft.scenes.length===1?'':'s'} · {total}s · {config.language}</small></div></div>
        <div className="story-hero">
          <label className="hero-title"><span className="story-label">Plan title</span><input value={draft.title} maxLength={100} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
          <div className="story-pair">
            <label className="story-card"><span className="story-label"><Quote size={14}/> Hook (logline)</span><textarea value={draft.logline} maxLength={500} rows={3} onChange={e=>setDraft({...draft,logline:e.target.value})}/></label>
            <label className="story-card"><span className="story-label"><Route size={14}/> Story arc <small>conflict, progression, climax, ending</small></span><textarea value={draft.storyArc} maxLength={1300} rows={3} onChange={e=>setDraft({...draft,storyArc:e.target.value})}/></label>
          </div>
        </div>

      </fieldset>}
      {draft&&<ScriptDetails draft={draft} change={setDraft} disabled={disabled||locked||stale||scriptLocked} dialogueOn={config.dialogue} sequenceMode={wantsSequences(config.details?.fields)} refine={refineTarget}/>}

    </div>
    <div hidden={tab!=='scenes'} className="form">
      {staging&&draft&&<section className="panel form scene-plan-panel"><div className="line"><div><h3>Scenes &amp; Shots</h3><p className="muted">{showRoute(scenePlanningRoute)}</p></div><button type="button" onClick={openAI}>AI settings</button></div>{!scriptLocked?<p>Approve the current script in Script Writing first.</p>:<>
  <div className="plan-status" role="status"><span className="chip">{plannedCount} of {staging.scenes.length} planned</span>{pendingScenePlans>0&&<span className="chip attention-badge">{pendingScenePlans} need confirmation</span>}</div>
  <progress aria-label="Scenes planned" max={staging.scenes.length} value={plannedCount}/>
  {planningOff&&planningReason&&<p className="muted" role="status">{planningReason}</p>}
  <div className="plan-group">
    <h4>Check saved plans · no AI</h4>
    <div className="inline">
      <button type="button" className={pendingScenePlans>0?'primary':undefined} disabled={disabled||locked||stale||dirtyNotes||!pendingScenePlans} onClick={()=>saveThenRun('Confirming saved scene plans','confirm-scene-plans',{confirm:true})}>Confirm all valid saved scenes</button>
      <button type="button" disabled={planningOff||!staging.scenes[selected]} onClick={()=>{const item=staging.scenes[selected];if(item)reuseScene(item.id);}}>Reuse saved response for selected scene</button>
    </div>
  </div>
  <div className="plan-group">
    <h4>Generate with AI · one bounded request per scene</h4>
    <div className="inline">
      <button type="button" className={pendingScenePlans>0?undefined:'primary'} disabled={planningOff||!staging.scenes.some(x=>!x.planned)} onClick={()=>planSceneBatch(false)}><AiMark/>Generate missing scenes</button>
      <button type="button" disabled={planningOff||!staging.scenes.length} onClick={()=>planSceneBatch(true)}><AiMark/>Regenerate all scenes</button>
      <button type="button" disabled={planningOff||!staging.scenes[selected]} onClick={()=>{const next=staging.scenes[selected];if(next)planScene(next.id);}}><AiMark/>Generate selected scene</button>
    </div>
    <small className="muted">Pending brief and draft edits are saved first, so no separate Save step is needed. Successful scenes remain saved if a later scene fails.</small>
  </div>
  {staging.scenes[selected]&&!staging.scenes[selected].planned&&draft.scenes[selected]?.production?.shots.every(q=>q.sequences?.some(seq=>seq.fullFrame&&seq.kind==='background'))&&<details className="soft-details scene-attention" open><summary>Keep existing scene artwork requirements <span className="attention-badge">Needs attention</span></summary><p>Inspect the saved production and updated visual identity or brief before confirming. This validates the existing shot structure and speech without calling AI; it does not certify image quality.</p><button type="button" disabled={disabled||locked||stale||dirtyNotes} onClick={()=>{const item=staging.scenes[selected];if(item)saveThenRun('Confirming existing shot plan','confirm-scene-plan',{sceneId:item.id,confirm:true});}}>Confirm existing scene plan</button></details>}
</>}</section>}
        {sceneBlocks.length>0&&draft&&<div className="ready-block scene-blocks" role="alert"><h4><OctagonAlert size={15}/> {sceneBlocks.length} blocking {sceneBlocks.length===1?'issue':'issues'} in scene planning</h4>
          {repairVisible&&(hasBackgroundBlocks||hasMotionBlocks)&&<div className="inline ready-issue-actions" aria-label="Bulk repairs">
            <button type="button" disabled={repairUnavailable} onClick={e=>void openBulkRepair('repair',e.currentTarget)}><Wrench size={14}/> Repair all</button>
            <button type="button" disabled={repairUnavailable} onClick={e=>void openBulkRepair('approve',e.currentTarget)}>Approve all</button>
          </div>}
          <ul className="scene-block-list">{sceneBlockGroups.map((group,n)=>{
            const at=draft.scenes.findIndex(s=>s.production?.id===group.sceneId);
            const scene=draft.scenes[at];
            const shotIndex=scene?.production?.shots.findIndex(s=>s.id===group.shotId)??-1;
            const shot=scene?.production?.shots[shotIndex];
            const repairs=[...new Set(group.issues.flatMap(issue=>issue.repair?[issue.repair]:[]))];
            const shotId=group.shotId;
            return <li key={n} className="scene-block-row">
              <div className="scene-block-row-main">
                {at>=0&&<span className="scene-block-location">Scene {at+1}{shotIndex>=0?' · Shot '+(shotIndex+1):''}</span>}
                <strong>{shot?.title??scene?.title??'Scene planning'}</strong>
                <ul>{group.issues.map((issue,i)=><li key={i}>{issue.text}</li>)}</ul>
              </div>
              <div className="inline ready-issue-actions">
                {at>=0&&<button type="button" onClick={()=>{setSelected(at);setChange('');showShot(shotId);}}>{shotId?'Show shot':'Show scene'} <ArrowRight size={14}/></button>}
                {repairVisible&&shotId&&repairs.map(kind=><button type="button" key={kind} disabled={repairUnavailable} onClick={e=>openRepair(kind,shotId,e.currentTarget)}><Wrench size={14}/> {repairs.length===1?'Repair':kind==='motion'?'Repair motion':'Repair visual coverage'}</button>)}
                {repairVisible&&shotId&&repairs.includes('motion')&&<button type="button" disabled={resultsUnavailable} onClick={e=>openRepair('results',shotId,e.currentTarget)}>Repair results</button>}
              </div>
            </li>;
          })}</ul></div>}
      {draft&&sceneWarnings.length>0&&<div className="ready-block scene-warnings" role="status"><h4><AlertTriangle size={15}/> {sceneWarnings.length} shot {sceneWarnings.length===1?'warning':'warnings'} · not blocking approval</h4>
        <div className="inline ready-issue-actions" aria-label="Shot warning repairs">
          {repairVisible&&hasLocalWarnings&&<button type="button" disabled={repairUnavailable} onClick={()=>void previewTimingRepair('motion')}>Preview safe local fixes · No AI</button>}
          {repairVisible&&hasWarningRepairs&&<button type="button" disabled={repairUnavailable} onClick={e=>void openBulkRepair('repair',e.currentTarget)}><Wrench size={14}/> Review all shot repairs · AI</button>}
          {repairVisible&&retryRejected.length>0&&<button type="button" disabled={repairUnavailable||pending.length>0||!viewRepair?.route||repairRouteLimited||config.mode==='Manual'} onClick={confirmRetryRejected}><AiMark/>Retry {retryRejected.length} rejected {retryRejected.length===1?'shot':'shots'} · AI</button>}
          {repairVisible&&approvableRepairs>0&&<button type="button" className="primary" disabled={repairUnavailable} onClick={()=>void approveBulkRepairs()}>Approve {approvableRepairs} usable {approvableRepairs===1?'repair':'repairs'}</button>}
        </div>
        <ul className="scene-block-list">{sceneWarnings.map((issue,i)=>{
          const at=draft.scenes.findIndex(s=>s.production?.id===issue.sceneId);
          const scene=draft.scenes[at];
          const shotIndex=scene?.production?.shots.findIndex(s=>s.id===issue.shotId)??-1;
          const shot=scene?.production?.shots[shotIndex];
          return <li key={i} className="scene-block-row">
            <div className="scene-block-row-main">
              {at>=0&&<span className="scene-block-location">Scene {at+1}{shotIndex>=0?' · Shot '+(shotIndex+1):''}</span>}
              <strong>{shot?.title??scene?.title??'Scene planning'}</strong>
              <ul><li>{issue.text}</li></ul>
            </div>
            <div className="inline ready-issue-actions">
              {at>=0&&<button type="button" onClick={()=>{setSelected(at);setChange('');showShot(issue.shotId);}}>{issue.shotId?'Show shot':'Show scene'} <ArrowRight size={14}/></button>}
              {repairVisible&&issue.shotId&&issue.repair&&<button type="button" disabled={repairUnavailable} onClick={e=>openRepair(issue.repair!,issue.shotId!,e.currentTarget)}>{issue.repair==='motion'?'Generate motion repair with AI':'Generate background repair with AI'}</button>}
            </div>
          </li>;
        })}</ul></div>}
      {!draft?needDraft:staging&&!staging.scenes[selected]?.planned&&!draft.scenes[selected]?.production?.shots.some(q=>q.sequences?.some(seq=>seq.fullFrame&&seq.kind==='background'))?<div className="form"><h3>Script scene outline</h3><div className="scene-picker" role="group" aria-label="Script scenes">{staging.scenes.map((item,i)=><button type="button" key={item.id} aria-pressed={i===selected} onClick={()=>setSelected(i)}><strong>{item.title}</strong><small>{item.planned?'Planned':'Awaiting shot planning'}</small></button>)}</div><p>{draft.scenes[selected]?.beat}</p><small>Technical shot editing is available after this scene has been planned.</small></div>:<>
        {tab==='scenes'&&bulkRepair&&<ShotRepairDialog title={bulkRepair==='repair'?'Check repairs across all shots':'Review usable repairs'} label={bulkTitle} close={closeBulkRepair}>
          {error&&<p className="error" role="alert">{error}</p>}
          {feedback&&<p className="status-message" role="status">{feedback}</p>}
          {busy&&<p role="status">{busy}…</p>}
          {!!bulkBackground?.changes.length&&<>
          <strong>{bulkBackground.changes.length} safe visual coverage {bulkBackground.changes.length===1?'repair':'repairs'} · No AI</strong>
            <ul>{bulkBackground.changes.map(c=><li key={c.shotId}><b>{c.title}</b> · {c.seconds}s · {c.description}</li>)}</ul>
            {bulkRepair==='repair'&&<p>Use Approve all to apply these after review.</p>}
          </>}
          {bulkRepair==='repair'&&hasMotionBlocks&&viewRepair&&<>
            <strong>Motion repair · AI confirmation required</strong>
            {pending.length>0?<p>Review the saved proposals in Approve all before requesting another batch.</p>:motionBatch.length>0?<>
              <p>{motionBatch.length} {motionBatch.length===1?'shot in this batch':'shots in this batch'}.{freshMotion.length>9?' Only the first 9 can be requested at once. There is no automatic follow-up.':''}</p>
              <ul>{motionBatch.map(q=><li key={q.id}>{q.scene} · {q.title}</li>)}</ul>
              <button type="button" className="primary" disabled={repairUnavailable||!viewRepair.route||repairRouteLimited||config.mode==='Manual'} onClick={confirmBulkMotion}><AiMark/>Request repair proposals</button>
            </>:<p>No untried eligible shots for this batch. Review earlier results or use Repair on a specific shot if you want to retry it.</p>}
            {!!testedRepairIds.size&&<p>Shots with earlier results in the current batch are not automatically retried.</p>}
          </>}
          {bulkRepair==='approve'&&<>
            {!!allResults.length&&<RepairResults results={allResults}/>}
            {pending.filter(c=>!allResults.some(r=>r.sequenceId===c.sequenceId&&r.usable)).map(c=>
              <div key={c.sequenceId}><strong>{c.title} · Usable</strong>{proposals.get(c.sequenceId)?.details}</div>)}
            {pending.length>0||!!bulkBackground?.changes.length?<button type="button" className="primary" disabled={repairUnavailable}
              onClick={()=>void approveBulkRepairs()}>Approve all usable ({pending.length+(bulkBackground?.changes.length??0)})</button>:
              !busy&&<p>No usable repairs are awaiting approval.</p>}
          </>}
          {!hasMotionBlocks&&!bulkBackground?.changes.length&&!busy&&bulkRepair==='repair'&&<p>No safe automatic repairs were found. Other issues need manual review.</p>}
        </ShotRepairDialog>}
        <div className="planning-level-heading"><span className="planning-level-index">1</span><div><strong>Scenes</strong><small>Choose a scene to plan its shots</small></div><span className="planning-level-count">{draft.scenes.length} {draft.scenes.length===1?'scene':'scenes'}</span></div>
        <div className="scene-picker" role="tablist" aria-label="Scenes">{draft.scenes.map((s,i)=>
          <button type="button" key={s.production?.id??i} id={`scene-plan-tab-${i}`} role="tab" aria-selected={i===selected} aria-controls="scene-plan-panel" tabIndex={i===selected?0:-1}
            className={sceneBlocks.some(x=>x.sceneId===s.production?.id)?'has-block':undefined} onClick={()=>{setSelected(i);setChange('');}} onKeyDown={e=>{
              const next=e.key==='Home'?0:e.key==='End'?draft.scenes.length-1:e.key==='ArrowRight'?(i+1)%draft.scenes.length:e.key==='ArrowLeft'?(i-1+draft.scenes.length)%draft.scenes.length:-1;
              if(next<0)return;e.preventDefault();setSelected(next);setChange('');(e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[next] as HTMLElement)?.focus();
            }}>
            <span className="scene-tab-number">Scene {i+1}</span><span className="scene-picker-text"><b>{s.title}</b><small>{s.seconds}s · {staging&&!staging.scenes[i]?.planned?'':(s.production?.shots.length??0)+' shots · '}{staging&&!staging.scenes[i]?.planned?'Needs planning':motionSummaryLabel(s.production?.shots??[])}</small><small>{s.environment}</small></span>{(()=>{const n=sceneBlocks.filter(x=>x.sceneId===s.production?.id).length;return n?<span className="block-badge" title={`${n} blocking ${n===1?'issue':'issues'}`}><OctagonAlert size={12}/> {n}</span>:null;})()}</button>)}</div>
        <div id="scene-plan-panel" role="tabpanel" aria-labelledby={`scene-plan-tab-${selected}`} className="scene-tab-panel">
        <fieldset className="scene-detail" disabled={disabled||locked||stale}>
          {shot&&<>
            {scriptLocked&&<small className="muted">The script is approved. Unlock it in Script Writing before changing the scene title, location or narrative duration.</small>}
            <div className="scene-detail-head">
              <label className="hero-title"><span className="story-label">Scene {selected+1} title</span><input disabled={scriptLocked} value={shot.title} maxLength={100} onChange={e=>shotPatch({title:e.target.value})}/></label>
              <div><span className="story-label"><Clock3 size={13}/> Scene timing</span><strong>{shot.seconds}s from shots</strong></div>
              <label><span className="story-label"><MapPin size={13}/> Environment</span><select disabled={scriptLocked} value={shot.environment} onChange={e=>shotPatch({environment:e.target.value})}>{select(draft.environments.map(x=>x.name))}</select></label>
            </div>
            {staging?<div className="form"><p>{shot.beat}</p><small className="muted">Composition, motion and audio are edited per shot below.</small><label>Scene transition<input value={shot.transition} onChange={e=>shotPatch({transition:e.target.value})}/></label></div>:<div className="direction-grid">{([
              ['shot','Camera & shot',Camera],['art','Art direction & style',Palette],['motion','Animation & motion',Move],
              ['transition','Transition',Shuffle],['audio','Audio direction',Volume2],
            ] as const).map(([key,label,Icon])=><label className="direction-card" key={key}>
              <span className="story-label"><span className="dir-icon"><Icon size={14}/></span> {label}</span>
              <textarea rows={key==='transition'?1:3} value={shot[key]} onChange={e=>shotPatch({[key]:e.target.value})}/></label>)}</div>}
            {fact&&<div className="direction-card"><span className="story-label">Sources used in this scene</span>{config.sources.filter(s=>s.verified).map(s=><label className="checkline" key={s.id}>
              <input type="checkbox" checked={shot.sourceIds.includes(s.id)} onChange={e=>shotPatch({sourceIds:e.target.checked?[...shot.sourceIds,s.id]:shot.sourceIds.filter(x=>x!==s.id)})}/> {s.id} · {s.title}
            </label>)}</div>}
          </>}
          <details className="soft-details"><summary>Characters, environments, dialogue and scene list (advanced)</summary>
            <p className="muted">Advanced JSON import/edit of this same draft. Prefer the scene, shot and identity editors above for stable references and timing.</p>
            {editJson===null?<button type="button" onClick={()=>setEditJson(JSON.stringify(draft,null,2))}>Edit structured draft</button>:
              <label>Structured draft JSON<textarea className="plan-json" rows={12} value={editJson} onChange={e=>setEditJson(e.target.value)}/></label>}
          </details>
        </fieldset>
        {shot&&<ShotEditor quality={effectiveGenerationQuality(config.quality,visual.generation)} focus={focusShot} key={shot.production?.id??selected} blocks={sceneBlocks} repair={repairVisible?openRepair:undefined} repairResults={repairVisible?(id,opener)=>openRepair('results',id,opener):undefined} repairDisabled={repairUnavailable} resultsDisabled={resultsUnavailable} scene={shot} draft={draft} library={library} change={shotPatch} disabled={disabled||locked||stale} refine={refineTarget} dialogueOn={config.dialogue} sequenceMode={wantsSequences(config.details?.fields)}/>}
        {shot&&!locked&&!scriptLocked&&refineOpen&&<form className="form refine-form" onSubmit={(e:FormEvent)=>{e.preventDefault();confirmAi(refinement,'Refine this scene with AI?',[change.trim()?`The AI will follow your instruction for scene ${selected+1}: “${change.trim().slice(0,140)}${change.trim().length>140?'…':''}”`:`You gave no instruction, so the AI will decide what to improve in scene ${selected+1}: pacing, narration, continuity and direction.`,'Sends only this scene and a short summary of the scenes next to it, not the whole plan.','Its length, cast and environment names stay the same. Other scenes and your media are kept.'],'Refine this Scene',()=>void send('generate','Starting scene refinement',{version:seenVersion,scene:selected,change},false));}}>
          <strong>Refine this Scene <small className="muted">(scene {selected+1})</small></strong>
          <small className="muted">{showRoute(refinement)}. Other scenes and your existing media will be kept.</small>
          <label>What should change? <small className="muted">(optional)</small><textarea value={change} maxLength={500} rows={2} placeholder="Leave empty and the AI decides what to improve, or tell it, e.g. make the camera move slower and the mood darker." onChange={e=>setChange(e.target.value)}/></label>
          <button className="primary ai-button" title="Uses AI tokens. You'll be asked to confirm first." disabled={genDisabled||!persisted.draft||!refinement||!!refineLimited}><Sparkles size={15}/> {change.trim()?'Refine with my instruction':'Let AI improve this scene'}</button>
        </form>}
        </div>
      </>}
    </div>
    <div hidden={tab!=='identity'} className="form"><TabBlockers issues={report?.issues??[]} area="identity" tab="Visual Identity"/>{draft&&<p className="muted">Review reusable characters, locations, props and art direction before scene planning. Save any edits, then continue to Scene &amp; Shot Planning.</p>}{draft?<VisualIdentity draft={draft} change={setDraft} library={library} disabled={disabled||locked||stale} refine={refineTarget} history={persisted.history??[]} restore={(restoreVersion,key,id)=>{
      if(draftDirty||configDirty){setError('Save or undo your unsaved changes before restoring visual guidance.');return;}
      void send('restore','Restoring visual specification',{version:seenVersion,restoreVersion,scope:{key,id}});
    }}/>:needDraft}</div>
    <div hidden={tab!=='timing'} className="form">
      {persisted.draft?.scenes.length?<SpeechTimingWorkspace key={seenVersion} lastTiming={persisted.lastTiming} projectId={project.id} scenes={persisted.draft.scenes} plannedFlags={staging?staging.scenes.map(x=>x.planned):persisted.draft.scenes.map(x=>!!x.production?.id)} version={seenVersion} scriptApproved={!!staging?.scriptApproved} disabled={disabled||stale||configDirty||draftDirty||busy!==''} onOpenPlanning={()=>setTab('scenes')} onKeep={stagePending?undefined:()=>setTab('review')} onSaved={message=>{setFeedback(message);refresh();}}/>:<p className="muted">Generate scenes first; the timing workspace opens once a plan has scenes.</p>}
    </div>
    <div hidden={tab!=='review'} className="form">
      {persisted.draft?.scenes.length?<TimingReviewSummary lastTiming={persisted.lastTiming} scenes={persisted.draft.scenes} plannedFlags={staging?staging.scenes.map(x=>x.planned):persisted.draft.scenes.map(x=>!!x.production?.id)} onOpen={()=>setTab('timing')}/>:null}
      {!draft?needDraft:<>
        {(()=>{const shots=draft.scenes.flatMap((s,i)=>staging&&!staging.scenes[i]?.planned?[]:s.production?.shots??[]);const summary=shotMotionSummary(shots);const quality=effectiveGenerationQuality(config.quality,visual.generation);const images=shots.flatMap(q=>q.sequences??[]).reduce((n,s)=>n+(s.method==='frames'&&s.actions?.some(a=>a.productionMethod==='frames'&&a.visualStates?.length)?s.actions.reduce((sum,a)=>sum+(a.productionMethod==='frames'?a.visualStates?.length??0:0),0):plannedFrames(s,quality).count),0);return <section className="panel form" aria-label="Creative production summary"><h3>Creative production summary</h3><div className="stat-row"><span className="chip">{staging?plannedCount+' of '+staging.scenes.length:draft.scenes.length} {(staging?staging.scenes.length:draft.scenes.length)===1?'scene':'scenes'}{staging?' planned':''}</span><span className="chip">{shots.length} {shots.length===1?'shot':'shots'}</span><span className="chip">{shots.filter(q=>shotMotionSummary([q]).animated).length} animated compositions</span><span className="chip">{shots.filter(q=>shotMotionSummary([q]).still).length} still compositions</span><span className="chip">{summary.movements} movements</span><span className="chip">{images} planned images</span></div><p>{locked?'Creative plan approved':stagePending?'Complete script approval and all scene plans before approving.':blocked?'Resolve creative blockers before approval.':'Review the creative plan before approval.'}</p><small>Planned images and scheduled motion are not proof of generated artwork quality or playback. Verify those in Visuals &amp; Animation.</small></section>;})()}
        <section className="review-hero">
          <span className={'review-status'+(locked?' ok':'')}>{locked?<><Check size={14}/> Approved</>:<><ClipboardCheck size={14}/> Ready for your review</>}</span>
          <h3>{draft.title}</h3>
          {draft.logline&&<p className="hero-quote">{draft.logline}</p>}
          {draft.storyArc&&<p className="muted">{draft.storyArc}</p>}
          <div className="stat-row">
            <span className="chip"><Film size={13}/> {draft.scenes.length} scene{draft.scenes.length===1?'':'s'}</span>
            <span className="chip"><Clock3 size={13}/> {total}s</span>
            <span className="chip"><Users size={13}/> {draft.characters.length} character{draft.characters.length===1?'':'s'}</span>
            <span className="chip"><MapPin size={13}/> {draft.environments.length} environment{draft.environments.length===1?'':'s'}</span>
            <span className="chip"><Languages size={13}/> {config.language}</span>
          </div>
          {(draft.characters.length>0||draft.environments.length>0)&&<div className="tag-rows">
            {draft.characters.length>0&&<div><small className="muted">Cast</small>{draft.characters.map(c=><span className="mini-tag" key={c.name} title={c.description}>{c.name}</span>)}</div>}
            {draft.environments.length>0&&<div><small className="muted">Places</small>{draft.environments.map(c=><span className="mini-tag" key={c.name} title={c.description}>{c.name}</span>)}</div>}
          </div>}
        </section>
        {!locked&&!newVideo&&report?.issues.some(x=>x.text.includes('complete shot image or background sequence'))&&
          <section id="safe-background-repair" tabIndex={-1} className="panel form" aria-label="Visual coverage repairs">
            <button type="button" disabled={disabled||stale||draftDirty||configDirty} onClick={()=>void inspectBackgrounds()}>Preview safe visual coverage repairs</button>
            {backgroundProposal&&!backgroundProposal.shotId&&backgroundProposal.version===seenVersion&&!draftDirty&&!configDirty&&<>
              <p>{backgroundProposal.changes.length?'These shots have incomplete visual coverage. Add the described image using the shot’s current production format. Existing motion and artwork are not replaced.':'No unambiguous visual-coverage repair can be added automatically. Review the affected shots.'}</p>
              <ul>{backgroundProposal.changes.map(c=><li key={c.shotId}><strong>{c.title}</strong> · {c.seconds}s · {c.description}</li>)}</ul>
              {!!backgroundProposal.changes.length&&<button type="button" disabled={disabled||stale} onClick={()=>{
                const {version,proposal}=backgroundProposal;setBackgroundProposal(null);
                void send('production-repair','Backing up and applying reviewed backgrounds',{version,proposal});
              }}>Apply reviewed visual-coverage repairs</button>}
              <button type="button" onClick={()=>setBackgroundProposal(null)}>Close repair preview</button>
            </>}
          </section>}
        {report&&<section className="panel form" aria-label="Image generation readiness">
          <details className="soft-details"><summary>Optional local image capability check</summary><button type="button" disabled={disabled} onClick={()=>void inspectLocalProduction()}>Check local image capabilities</button>
          <small>This check does not generate images or block the approval of an otherwise valid Creative Plan.</small>
          {localProduction&&<ul>{localProduction.map(c=><li key={c.label}><strong>{c.label}</strong> · {c.state}: {c.reason}</li>)}</ul>}</details>
        </section>}
        {stillReview&&<ShotRepairDialog title="Confirm intentional still" label="Review still decision" close={()=>setStillReview(null)}>
          <p>Confirm that this shot deliberately shows a static result rather than the physical movement. This records a creative decision, not an animation repair. Existing artwork and timing remain unchanged.</p>
          <label>Creative reason<textarea rows={3} maxLength={500} value={stillReview.reason} onChange={e=>setStillReview({...stillReview,reason:e.target.value})} placeholder="For example: cut directly to the already-closed doors."/></label>
          {pending.length>0&&<p>Approve or dismiss the pending AI proposals first.</p>}
          <button type="button" className="primary" disabled={repairUnavailable||!!pending.length||!stillReview.reason.trim()} onClick={()=>void confirmIntentionalStill()}>Confirm still — no AI</button>
        </ShotRepairDialog>}
        {report&&<ReviewV2 draft={draft} report={report} repair={repairVisible?openRepair:undefined} viewRepair={repairVisible?shotId=>openRepair('results',shotId):undefined} repairDisabled={repairUnavailable} quality={effectiveGenerationQuality(config.quality,visual.generation)} plannedSceneIds={staging?new Set(staging.scenes.filter(x=>x.planned).map(x=>x.id)):undefined} editable={!locked}
          localRepair={repairVisible?(scope,sceneId)=>void previewTimingRepair(scope,sceneId):undefined}
          sceneRepair={repairVisible&&!pending.length?sceneId=>void reviewSceneAiRepair(sceneId):undefined}
          repairResults={new Map(allResults.map(r=>[r.sequenceId,r]))} confirmStill={repairVisible?id=>setStillReview({shotId:id,reason:''}):undefined}
          proposals={proposals} skipped={skipped} shotChecks={shotChecks}
          approveAll={<>{repairVisible&&!!blocked&&<button type="button" className="primary" disabled={repairUnavailable||!timingCount} onClick={()=>void previewTimingRepair()}><Wrench size={14}/> Fix All Blockers ({timingCount} safe)</button>}</>}
          repairToolbar={showMotionReview?<div id="scoped-motion-repair" tabIndex={-1} className="ready-repair-toolbar form" role="region" aria-label="Motion planning review">
            <h4>Motion planning review</h4><div className="stat-row"><span className="chip">{motionConcerns.length} open concerns</span><span className="chip">{pending.length} ready to approve</span><span className="chip">{rejectedShots.length} rejected shots</span><span className="chip">{safeMotionCount} safe local repairs</span></div>
             {pending.length>0?<p role="status">Review and approve pending changes before requesting another batch.</p>:rejectedShots.length>0?<p role="status">Some proposals were rejected. No changes were applied to those shots. Review the reasons before retrying.</p>:null}
            <div className="soft-details form"><strong>Safe local repairs · No AI tokens</strong><small>{safeMotionCount?safeMotionCount+' unambiguous link repairs available. Preview the changes before applying.':'No safe automatic fixes available. Use the individual scene controls for creative repairs.'}</small>{safeMotionCount>0&&<button type="button" disabled={repairUnavailable} onClick={()=>void previewTimingRepair('motion')}><Wrench size={14}/> Preview safe local repairs ({safeMotionCount})</button>}</div>
            <div className="soft-details form"><strong>Repair proposals</strong><small>Use the repair button on a scene warning for one shot. Reviewing and approving proposals is free; generating or retrying uses AI.</small>
            {(waitingForRepair||repairJob?.state==='running')&&<p role="status">Generating repair proposals. Results will load automatically.</p>}
            {!!allResults.length&&<details className="soft-details" open={!pending.length}><summary>Last AI results (read-only) · {allResults.filter(r=>r.approved).length} applied · {allResults.filter(r=>!r.usable&&!r.dismissed).length} rejected · {allResults.filter(r=>r.dismissed).length} dismissed · {pending.length} pending</summary>
              <RepairResults results={allResults} approve={id=>proposals.get(id)?.button}/></details>}
            {repairJob?.stage==='No repair suggested'&&<p role="status">The provider returned no suggestions. Nothing changed.</p>}
            {pending.length>0&&<button type="button" className="primary" disabled={repairUnavailable} onClick={()=>void applyAiRepair(jobId!)}>Approve all AI proposals ({pending.length})</button>}
            {pending.length>0&&<details className="soft-details"><summary>Don't use these proposals</summary><p>Dismiss all pending proposals without changing the draft or spending AI tokens. Previously applied changes stay saved.</p><button type="button" disabled={repairUnavailable} onClick={()=>void dismissAiProposals()}>Confirm dismissal of pending proposals ({pending.length})</button></details>}
            {!!pending.length&&<p role="status">{pending.length} repair proposal{pending.length===1?'':'s'} ready for approval. {viewRepair?.attempt?.recovered?'Recovered without an AI request. ':''}Review the changes on each row before approving.</p>}
            {appliedRepairVersion===seenVersion&&<p role="status">Approved changes saved. Artwork and playback still need verification.</p>}
            {viewRepair?.attempt&&!pending.length&&repairJob?.state==='limit'&&<p role="status">{repairJob.route?.provider??'The provider'} reached its usage limit. No proposal was saved.</p>}
            {viewRepair?.attempt&&!pending.length&&!allResults.length&&repairJob&&['failed','cancelled','interrupted'].includes(repairJob.state)&&<p role="status">No proposal was saved. {repairJob.detail??repairJob.stage}</p>}
            {rejectedShots.length>0&&<div className="soft-details form"><strong>Rejected proposals — review before retrying</strong><small>A retry is optional, uses AI tokens, and includes the previous rejection reasons. It does not guarantee success.</small><ul>{rejectedShots.map(q=><li key={q.id}><strong>{q.scene} · {q.title}</strong>{q.sequences.filter(s=>skipped.has(s.id)).map(s=><p key={s.id}>{skipped.get(s.id)}</p>)}</li>)}</ul><button type="button" disabled={repairUnavailable||pending.length>0} onClick={()=>{setBatchRepairMode(true);setRepairShots(rejectedShots.slice(0,9).map(q=>q.id));}}>Select rejected shots for batch retry ({Math.min(9,rejectedShots.length)})</button></div>}
               {!!manualMotion.length&&<div className="soft-details form"><strong>Manual review required ({manualMotion.length})</strong><small>Open the affected shot using the warning below. For missing movement intentions, add the subject, intended movement and timing, then link distinct complete-shot states. For an intentional still, document the intended static result instead of an action.</small></div>}
            <div className="inline ready-issue-actions">
              <button type="button" disabled={resultsUnavailable||!!busy} onClick={()=>void inspectAiRepair()}>{viewRepair?'Refresh saved results · No AI':'Check available repairs · No AI'}</button>
              {!!viewRepair?.candidates.length&&<button type="button" aria-pressed={batchRepairMode} disabled={repairUnavailable||pending.length>0} onClick={()=>{setBatchRepairMode(on=>!on);setRepairShots([]);}}>{batchRepairMode?'Exit batch repair':'Batch repair mode'}</button>}
              {batchRepairMode&&!!viewRepair?.candidates.length&&<>
                <button type="button" disabled={repairUnavailable||pending.length>0||!freshMotion.length} onClick={()=>setRepairShots(freshMotion.slice(0,9).map(s=>s.id))}>{freshMotion.length>9?'Select first 9 new shots':'Select all eligible'}</button>
                {repairShots.length>0&&<button type="button" disabled={repairUnavailable} onClick={()=>setRepairShots([])}>Clear ({repairShots.length})</button>}
                <button type="button" disabled={repairUnavailable||repairRouteLimited||pending.length>0||!selectedRepairShots.length||!viewRepair.route||config.mode==='Manual'}
                   onClick={()=>confirmAi(viewRepair.route,selectedRejected.length?'Retry rejected AI repairs?':'Request a repair proposal?',selectedRepairShots.flatMap(s=>[s.scene+' · '+s.title,...s.sequences.flatMap(seq=>skipped.has(seq.id)?[skipped.get(seq.id)!]:[])]),
                     selectedRejected.length?'Retry with AI':'Request proposal',()=>void startAiRepair(viewRepair.route,jobId??null,selectedRepairShots.map(s=>s.id),selectedRejected.length>0),selectedRejected.length?'This is a new AI request, not an approval. Previous rejection reasons are included.':undefined)}><AiMark/>{selectedRejected.length?'Retry selected shots with AI':'Request AI repair proposals ('+selectedRepairShots.length+')'}</button>
              </>}
            </div>
            {batchRepairMode&&<small role="status">{selectedRepairShots.length} of 9 shots selected. Use the checkboxes inside scenes to choose shots; only the explicit AI request uses tokens.</small>}
            {repairRouteLimited&&<small>The configured provider is paused after a usage limit. Check AI Settings.</small>}
            </div>
          </div>:undefined}
          go={(area,id,shotId)=>{setTab(area);if(id){const i=draft.scenes.findIndex(s=>s.production?.id===id);if(i>=0)setSelected(i);}showShot(shotId);}}/>}
        {fact&&!locked&&<section className="approve-banner">
          <label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I checked these factual claims against the cited sources.</label>
        </section>}
      </>}
    </div>
    {draft&&!locked&&tab!=='research'&&<section className="form">
      <div className="inline"><button type="button" disabled={disabled||stale||!editor.undo.length} onClick={()=>historyMove('undo')}>Undo draft edit</button>
        <button type="button" disabled={disabled||stale||!editor.redo.length} onClick={()=>historyMove('redo')}>Redo draft edit</button>
        <small role="status">{draftDirty?'Unsaved draft changes':'Draft saved locally'}</small></div>
      {!!persisted.history?.length&&<details className="soft-details"><summary>Saved plan versions</summary>
        <ol>{persisted.history.map(v=><li key={v.version}><span>Version {v.version} · {new Date(v.created).toLocaleString()}{v.approved?' · approved snapshot':''}</span> <button type="button" disabled={disabled||stale||draftDirty||configDirty||v.version===seenVersion}
          onClick={()=>void send('restore','Restoring saved draft',{version:seenVersion,restoreVersion:v.version})}>Restore version {v.version}</button></li>)}</ol></details>}
    </section>}
        {(tab==='scenes'||tab==='review')&&sceneRepair&&repairShot&&<ShotRepairDialog title={repairShot.title} label={sceneRepair.kind==='results'?'Repair results':'Shot repair'} close={closeSceneRepair}>
          {error&&<p className="error" role="alert">{error}</p>}
          {feedback&&<p className="status-message" role="status">{feedback}</p>}
          {(draftDirty||configDirty||stale)&&<p role="status">Save or reload your changes before continuing with this repair.</p>}
          {sceneRepair.kind==='background'?<>
            {scopedBackground?.changes.length?<><p>{scopedBackground.changes[0]?.description} · {scopedBackground.changes[0]?.seconds}s. No AI request.</p>
              <button type="button" className="primary" disabled={repairUnavailable} onClick={()=>{
                const {version,proposal,shotId}=scopedBackground;
                void send('production-repair','Applying the background repair',{version,proposal,shotId},true,closeSceneRepair);
              }}>Approve visual coverage repair</button></>:<p>{busy?'Checking the saved visual coverage…':'No visual coverage repair is needed for this shot.'}</p>}
          </>:sceneRepair.kind==='motion'?<>
            <p>Request a proposal for this shot. Your draft will not change until you approve a usable result.</p>
            {busy&&<p role="status">Checking repair scope…</p>}
            {!!shotSkipped.length&&<ul>{shotSkipped.map(x=><li key={x.sequenceId}>{x.title}: {x.reason}</li>)}</ul>}
            {pending.some(p=>shotSequenceIds.has(p.sequenceId))&&<button type="button" onClick={()=>setSceneRepair({kind:'results',shotId:repairShot.id})}>Review saved proposal — no AI</button>}
            {pending.length>0&&!pending.some(p=>shotSequenceIds.has(p.sequenceId))&&<p>Approve or dismiss the existing pending proposals before requesting another AI repair.</p>}
            {repairRouteLimited&&<p role="status">The configured provider is paused after a usage limit. Check AI Settings.</p>}
            {viewRepair?.candidates.some(s=>s.id===repairShot.id)?<button type="button" className="primary"
              disabled={repairUnavailable||pending.length>0||repairRouteLimited||!viewRepair.route||config.mode==='Manual'}
              onClick={()=>confirmShotRepair(repairShot.id,repairShot.title)}><AiMark/>{rejectedShots.some(q=>q.id===repairShot.id)?'Retry rejected proposal with AI':'Request AI repair proposal'}</button>:
              !busy&&viewRepair&&<p>No repair request is available for this shot.</p>}
          </>:<>
            {(waitingForRepair||repairJob?.state==='running')&&<p role="status">Repair is running. Results will appear here when ready.</p>}
            {shotResults.length>0&&<><p>{viewRepair?.attempt?.recovered?'Recovered from a saved response. No AI request.':'Only usable results can be approved. Your draft is unchanged until you approve.'}</p>
              <RepairResults results={shotResults} approve={id=>proposals.get(id)?.button}/></>}
            {shotPending.length>0?<><p>Review the proposed motion for this shot before approving.</p>
              {shotPending.map(c=><div className="ready-issue" key={c.sequenceId}><span className="ready-issue-text">{c.title}</span>{proposals.get(c.sequenceId)?.button}
                <div className="ready-proposal-details">{proposals.get(c.sequenceId)?.details}</div></div>)}</>:
              !shotResults.length&&<p>{busy?'Checking the saved repair…':shotSkipped.length?'No usable proposal was saved for this shot. The draft is unchanged.':repairJob?.stage==='No repair suggested'?'The provider returned no suggestions. Nothing changed.':'No proposal is waiting for this shot.'}</p>}
            {!!shotSkipped.filter(x=>!shotResultIds.has(x.sequenceId)).length&&<ul>{shotSkipped.filter(x=>!shotResultIds.has(x.sequenceId)).map(x=><li key={x.sequenceId}>{x.title}: {x.reason}</li>)}</ul>}
          </>}
        </ShotRepairDialog>}
    {timingPreview&&<TimingRepairDialog key={timingPreview.proposal} preview={timingPreview} busy={!!busy} stale={stale||draftDirty||configDirty||timingPreview.version!==seenVersion} onCancel={()=>setTimingPreview(null)} onApply={ids=>void applyTimingRepair(ids)}/>}
    {asking&&<AiConfirmDialog ask={asking.ask} onCancel={()=>finishAiConfirm(false)} onConfirm={()=>finishAiConfirm(true)}/>}
    <div className={'plan-bar'+workProps(barWork).className} style={workProps(barWork).style} role="region" aria-label="Creative plan actions"
      title="Generate the script first. After script approval, plan scenes separately. Each scene request is saved independently. AI usage depends on the selected provider.">
      <div className="plan-bar-heading"><span className="plan-action-icon" aria-hidden="true">{tab==='research'?<Wand2 size={18}/>:(()=>{const Icon=tabs[tabIndex]?.[2]??Wand2;return <Icon size={18}/>;})()}</span>
      <span className="plan-bar-titlebox"><small>Step {tabIndex+1}</small><strong className="plan-bar-title">{tab==='research'?'Creative Plan':tabs[tabIndex]?.[1]??'Creative Plan'}</strong></span></div>
      {barWork&&<span className="plan-bar-status work-status" role="status">{barWork.label}{barWork.value!==undefined&&<strong> {barWork.value}%</strong>}</span>}
      {tab==='research'&&locked&&<><span className="plan-bar-spacer"/><span className="plan-bar-status">Plan approved and locked</span></>}
      {tab==='research'&&!locked&&<><span className="plan-bar-spacer"/><span className="plan-bar-center">
        <span className={'plan-bar-route'+(route?'':' warn')} title="Provider · model · reasoning">{route?`${route.provider} · ${route.model} · ${route.reasoning==='default'?'default':route.reasoning}`:'No route configured'}</span>
        <ul className="plan-bar-ready" aria-label="Before you generate">{([
          [!configDirty,'Brief','Save your brief first'],
          [!dirtyNotes,'Notes','Save your story notes first'],
          [!routeLimited,'Provider','Provider paused after a usage limit. Review it in AI settings'],
        ] as [boolean,string,string][]).map(([ok,label,bad])=><li key={label} className={ok?'ok':'todo'} title={ok?label+' ready':bad}>{ok?<Check size={13}/>:<AlertTriangle size={13}/>}<span>{ok?label:bad.split(' ').slice(0,2).join(' ')}</span></li>)}</ul>
      </span></>}
      {tab!=='research'&&!(tab==='review'&&draft)&&<><span className="plan-bar-spacer"/><span className="plan-bar-status">{locked?'Plan approved':draft?`Plan draft · ${draft.scenes.length} scene${draft.scenes.length===1?'':'s'} · ${total}s`:'No plan yet. Generate one in Research & Ideas'}</span></>}
      {tab==='review'&&draft&&!locked&&<><span className="plan-bar-spacer"/><span className="plan-bar-note" title="Review the plan above, then approve it. Approving saves it and unlocks Visuals & Animation. Edits after approval need an explicit unlock. Refine a single scene from Scene & Shot Planning to avoid resending the whole plan.">
        <strong>Approve this plan</strong> Review the plan above, then approve it. Approving saves it and unlocks Visuals & Animation.</span></>}
      <span className="plan-bar-spacer"/>
      <div className="plan-bar-actions">
      {prevTab&&<button type="button" className="plan-bar-back" aria-label={`Back to ${prevTab[1]}`} title={`Back to ${prevTab[1]}`} onClick={()=>setTab(prevTab[0])}><ArrowLeft size={15}/> Back</button>}
      {tab==='script'&&draft&&!locked&&scriptLocked&&<button type="button" disabled={disabled||stale||configDirty||draftDirty||dirtyNotes} onClick={()=>void send('unlock-script','Unlocking script',{version:seenVersion,confirm:true})}>Unlock script for editing</button>}
      {tab==='script'&&draft&&!locked&&!scriptLocked&&<><button type="button" className="plan-bar-save" disabled={saveDraftOff} onClick={doSaveDraft}><Check size={15}/> Save Script Draft</button>{staging&&!scriptLocked&&<button type="button" className="primary" disabled={disabled||stale||configDirty||draftDirty||dirtyNotes||total!==config.duration||(!!config.sceneCount&&draft.scenes.length!==config.sceneCount)||(fact&&!confirmed)} onClick={()=>void send('approve-script','Approving script',{version:seenVersion,confirmSources:confirmed},true,()=>setTab('identity'))}>Approve Script</button>}</>}
      {tab==='scenes'&&draft&&!locked&&<>
        {!scriptLocked&&<button type="button" className="plan-bar-refine" title="Open the refine form. Nothing is sent to AI until you confirm." aria-expanded={refineOpen} onClick={()=>setRefineOpen(o=>!o)}>Refine this Scene</button>}
        <button type="button" className="plan-bar-save" disabled={saveDraftOff} onClick={doSaveDraft}><Check size={15}/> Save Scene Draft</button>
      </>}
      {tab==='identity'&&draft&&!locked&&<button type="button" className="plan-bar-save" disabled={saveDraftOff} onClick={doSaveDraft}>Save Visual Identity</button>}
      {tab==='script'&&draft&&!locked&&!!persisted.draft&&speechWarnings(persisted.draft.scenes).length>0&&<SpeechRebalance className="plan-bar-save" projectId={project.id} version={seenVersion} disabled={disabled||stale||configDirty||draftDirty||busy!==''} onSaved={message=>{setFeedback(message);refresh();}}/>}
      {tab==='review'&&draft&&(locked
        ?<button type="button" className="plan-bar-save" disabled={disabled||stale} onClick={()=>void send('unlock','Unlocking draft',{version:seenVersion})}>Unlock draft for editing</button>
        :<button type="button" className="primary approve-button plan-bar-approve" disabled={disabled||stale||configDirty||draftDirty||!persisted.draft||!!blocked||stagePending||(fact&&!confirmed)}
          onClick={()=>void send('approve','Approving plan',{version:seenVersion,confirmSources:confirmed})}><Check size={16}/> Approve plan</button>)}
      {tab==='review'&&draft&&!locked&&pendingScenePlans>0&&<button type="button" className="plan-bar-save" disabled={disabled||stale} title="Re-checks saved scene plans locally. Scenes that still fail are listed; nothing is regenerated or approved." onClick={()=>saveThenRun('Confirming saved scene plans','confirm-scene-plans',{confirm:true})}>Confirm all valid saved scenes · No AI</button>}
      {tab==='review'&&draft&&!locked&&<button type="button" className="primary plan-bar-forward" disabled={disabled||stale||configDirty||draftDirty||!persisted.draft||!!blocked||stagePending||(fact&&!confirmed)}
        onClick={()=>void send('approve','Approving plan',{version:seenVersion,confirmSources:confirmed,continue:true})}>Approve &amp; Continue to Visuals</button>}
      {tab==='research'&&<>
        <button type="button" className="plan-bar-icon" aria-label="AI settings" title="AI settings" onClick={openAI}><Settings2 size={16}/></button>
        {!locked&&(newVideo?<button type="button" className="plan-bar-save" disabled={disabled||!online} onClick={newVideo.save}><Check size={15}/> Save Brief</button>:<button type="submit" form="brief-form" className="plan-bar-save" disabled={disabled||stale||!configDirty}><Check size={15}/> Save Brief</button>)}
        {!newVideo&&!draft&&!locked&&<button type="button" className="plan-bar-manual" disabled={disabled||stale||configDirty} onClick={()=>setDraft(starter(project,config))}>Manual draft</button>}
        {locked?<button type="button" className="primary generate-button" disabled={disabled||stale}
          title="This plan is approved, so it is locked. Unlocking withdraws the approval and locks the later steps until you approve again. The approved version is kept under Saved plan versions. No AI request is sent."
          onClick={()=>void send('unlock','Unlocking draft',{version:seenVersion})}><LockOpen size={16}/> Unlock to Regenerate</button>
        :<button className="primary generate-button ai-button" title="Uses AI tokens. You'll be asked to confirm first." disabled={genDisabled||!route||!!routeLimited} onClick={()=>confirmAi(route,persisted.draft?'Regenerate the plan with AI?':'Generate the plan with AI?',[newVideo?'Creates your project and sends the brief, story notes, and checked sources.':'Sends your saved brief and story notes (and checked sources) in one request.',...(currentProduction?[`Current saved plan: ${currentProduction.scenes} scenes, ${currentProduction.shots} shots, ${currentProduction.sequences} sequences and ${currentProduction.actions} structured actions.`,`Existing artwork history: ${images?.length??0} generated image candidates currently listed.`,`Regeneration creates a new draft and preserves the saved plan version, project media and artwork history. Compatible artwork may be reused; changed shot requirements may need review or new images.`]:[]),'Returns the complete narrative and script only. Scenes & shots are generated separately after script approval.'],persisted.draft?'Regenerate Script':'Generate Script',()=>newVideo?newVideo.generate(config):void send('generate',persisted.draft?'Regenerating creative plan':'Starting creative job',{version:seenVersion,stage:'script',...(persisted.draft?{force:true}:{})},false),persisted.draft?'This replaces the script with a new draft. Changed scenes require planning again; prior versions and media are kept.':undefined)}><Sparkles size={16}/> {persisted.draft?'Regenerate Script':'Generate Creative Plan'}</button>}
      </>}
      {locked?(onContinue&&<button type="button" className="plan-bar-continue primary" disabled={!online||!!busy} onClick={onContinue}>Continue to Visuals &amp; Animation <ArrowRight size={16}/></button>)
        :nextTab&&<button type="button" className="plan-bar-continue primary" onClick={()=>setTab(nextTab[0])}>Next: {nextTab[1]} <ArrowRight size={16}/></button>}
      </div>
    </div>
  </section>;
}
