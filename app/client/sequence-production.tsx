import {SequenceComposition} from './sequence-composition.tsx';
import {RecordedGeneration} from './visual-review.tsx';
import {Popup} from './popup.tsx';
import type {VisualReview} from '../shared/visual-review.ts';
import {candidateApproved,currentCandidate,artworkStatusText} from '../shared/artwork-lifecycle.ts';
import type {ArtworkLifecycle} from '../shared/artwork-lifecycle.ts';
import {ImagePromptInspector,ReferenceWorkspace} from './imagegen-inspector.tsx';
import {ArtworkReview,AiAssessment,useSavedReviews} from './artwork-review.tsx';
import {ReferenceInspectDialog} from './reference-inspect.tsx';
import {TextOverlayDialog} from './text-overlay.tsx';
import {requiredText} from '../shared/text-layer.ts';
import type {TextBox,TextLayer} from '../shared/text-layer.ts';
import {createPortal} from 'react-dom';
import {oneOf,useRemembered} from './remember.ts';
import {FrameViewer,ArtworkThumbnail} from './frame-viewer.tsx';
import {ComputeConfirmDialog,localImageEstimate,localImageUsage,localImageWork} from './ai-confirm.tsx';
import {referenceBatch,referenceCounts as batchCounts,referencesOutsideScope} from '../shared/reference-batch.ts';
import type {ReferenceScope,ReferenceBatchMode} from '../shared/reference-batch.ts';
import type {FrameShot} from './frame-viewer.tsx';
import {ChevronDown,CircleCheck,CircleAlert,Clapperboard,Film,Image as ImageIcon,Images,Maximize2,Wand2,RefreshCw,BookOpen,Clock3} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {request,uploadSound,uploadSequenceFrame} from './api.ts';
import {Progress,type Work} from './progress.tsx';
import {drawSequence,sequenceFramesAt} from '../shared/sequence-frame.ts';
import type {SequenceShot} from '../shared/sequence-frame.ts';
import type {Asset,Job,Project,Scene,ImageGenRequirement,ImageGenResult,ImageGenStatus} from '../shared/model.ts';
import type {Sequence} from '../shared/sequences.ts';

type Use={sceneId:string;shotId:string;sequenceId:string;frame:number;actionId?:string;actionFrame?:number;requirementId?:string};
type Candidate={id:string;visualReviewBasis?:string;visualReview?:VisualReview|null;requiredVisualCriteria?:string[];outdated?:boolean;sourceOutdated?:boolean;alpha:boolean;model:string;meta?:ImageGenResult['meta']&{checkpoint?:string;method?:string;cutoutSource?:string;matteMethod?:string;reference?:{asset:string}|null;textLayer?:TextLayer};prepared:{asset_id:string;digest:string;geometry:{w:number;h:number;x:number;y:number;width:number;height:number}}|null};
type Frame={compiler?:{visibleText?:string|null}|null;lifecycle:ArtworkLifecycle;visualContext?:{state:string;previousState:string|null;stateIndex:number;stateCount:number;stateChange:string;preserve:string}|null;fingerprint:string;baseFingerprint:string;referenceOutdated:boolean;role:string;alpha:boolean;prompt:string;negative:string;actionId?:string|null;actionFrame?:number|null;requirementId?:string|null;uses:Use[];candidateCount:number;candidates:Candidate[];binding:{asset_id:string;original_id:string;approved:number|null}|null};
type Shot={id:string;sceneId:string;localSceneId:string|null;sceneTitle:string;title:string;seconds:number;sequences:Sequence[]};
type Decision={id:string;sceneId:string;approved:boolean;ready:boolean;reason?:string;fingerprint?:string};
type ReferenceNeed={key:string;id:string|null;name:string;kind:string;stage:'review'|'missing'|'outdated'|'failed'|'approved';frames:string[]};
type Sheet={preflight?:{policy:'guided'|'fast';capabilities:'unverified';resourceUsage?:{imageSamples:number;imageSeconds:number;acceptedGeneratedStates?:number;candidatesForAccepted?:number;generatedCandidatesPerAcceptedState?:number|null;aiByProcess:Record<string,{jobs:number;input:number;output:number;reasoning:number;inputSamples:number;outputSamples:number;reasoningSamples:number}>};summary?:{planned:number;currentSlots:number;missing:number;readyMissing:number;deferred:number;referenceBlockers:number;budgetRemaining:number|null;measuredSamples:number};findings:{fingerprint:string;severity:'blocking'|'warning';code:string;detail:string}[]};openingFrameApproval?:{enabled:boolean;waiting:{fingerprint:string;openingFingerprint:string;shotId:string;sequenceId:string}[];readyMissing:number};selectedFps?:24|30;preparationResults?:{jobId:string;items:{fingerprint:string;candidateId:string;state:string;detail:string|null}[]}|null;failedPreparation?:{jobId:string;items:{fingerprint:string;candidateId:string;detail:string|null}[]}|null;sequences:{sequenceId:string;actionRequirements:{actionId:string;method:string;artworks:number;capabilityStatus:string;reason?:string}[]}[];voiceOptions?:{id:string;label:string}[];recoveredShots?:string[];referenceReadiness?:ReferenceNeed[];referenceNeeds?:ReferenceNeed[];missingReferences?:ReferenceNeed[];references:ImageGenRequirement[];referenceCandidates:ImageGenResult[];shots:Shot[];assets:Frame[];summary:{unsupported:number;missing:number;estimatedSeconds:number;estimate:string;measured?:boolean;exceedsBudget:boolean};budget:number|null;
  adjustments:Record<string,{speed:number;intensity:number;start?:number;end?:number}>;audio:{id:string;title:string;shotId:string;hasAudio:boolean;kind:string;voice:string;language:string;engine:string|null;assetId:string|null;versions:{id:string|null;assetId:string;duration:number;created:number;compatible:boolean;source:string}[]}[];approvals:{visuals:boolean;compose:boolean;shots:Decision[]}};
type Preview={seconds:number;fps?:24|30;actionWarnings?:{actionId:string;state:string;fps:number;detail:string}[];reviewVersions?:Record<string,string>|null;shots:(SequenceShot&{playStart:number;playEnd:number;title:string;cues:{start:number;end:number;text:string}[];audio:{src:string;start:number;duration:number;offset:number;gain:number}[]})[]};
type Scope={sceneId?:string;shotId?:string;sequenceId?:string;actionId?:string;actionFrame?:number;frame?:number};
const media=(id:string)=>'/api/assets/'+encodeURIComponent(id);
const modelLabel=(id:string)=>id==='sdxl'?'Stable Diffusion XL':id==='animagine'?'Animagine XL':id==='local-import'?'Imported artwork':id;
const frameVersions=(row:Frame,earlier:Candidate[]=[])=>[...new Map([...row.candidates,...earlier].map(c=>[c.id,c])).values()]
  .sort((a,b)=>Number(b.id===row.binding?.original_id)-Number(a.id===row.binding?.original_id));
const isApprovedVersion=(row:Frame,c:Candidate)=>row.lifecycle.approved&&candidateApproved(row.binding,c);
const reviewLabel=(c:Candidate)=>c.visualReview?.status==='accepted'?'Visually accepted':c.visualReview?.status==='needs-correction'?(c.visualReview.override?'Issue acknowledged':'Visual correction needed'):'Visual review pending';
const versionStatus=(row:Frame,c:Candidate)=>c.outdated?'Earlier reference':c.sourceOutdated||row.referenceOutdated?'Outdated':c.visualReview?.status==='needs-correction'?'Needs correction':isApprovedVersion(row,c)?c.visualReviewBasis&&!c.visualReview?'Approved · visual review pending':'Approved':c.prepared?'Ready to review':'Needs preparation';

function CompareArtworkVersions({row,candidates}:{row:Frame;candidates:Candidate[]}){
  const [left,setLeft]=useState(''),[right,setRight]=useState('');
  const a=candidates.find(c=>c.id===left)??candidates[0];
  const b=candidates.find(c=>c.id===right)??candidates.find(c=>c.id!==a?.id);
  if(!a||!b)return null;
  const values=(c:Candidate)=>({Checkpoint:c.meta?.checkpoint??c.model,Seed:c.meta?.seed,Method:c.meta?.method,Denoise:c.meta?.denoise,Reference:c.meta?.reference?.asset,Source:c.meta?.source?.asset,Steps:c.meta?.steps,CFG:c.meta?.cfg,Sampler:c.meta?.sampler,Scheduler:c.meta?.scheduler,'Positive prompt':c.meta?.positive,'Negative prompt':c.meta?.negative});
  const first=values(a),second=values(b);
  const changed=(Object.keys(first) as (keyof typeof first)[]).filter(k=>first[k]!==second[k]);
  return <details className="soft-details"><summary>Compare saved artwork versions</summary>
    <div className="artwork-compare">{([a,b] as const).map((c,i)=><div key={i} className="form"><label>{i===0?'First version':'Second version'}<select value={c.id} onChange={e=>(i===0?setLeft:setRight)(e.target.value)}>{candidates.map((v,j)=><option key={v.id} value={v.id}>Version {j+1} · {versionStatus(row,v)}</option>)}</select></label><ArtworkThumbnail frame={{key:c.id,src:media(c.prepared?.asset_id??c.id),title:'Comparison version '+(i+1),note:reviewLabel(c),alpha:row.alpha}}/></div>)}</div>
    {a.id===b.id?<p>Select different versions to compare.</p>:!a.meta||!b.meta?<p>Complete recorded recipe metadata is unavailable for one or both versions.</p>:changed.length?<div className="form">{changed.map(key=><details key={key}><summary>{key} changed</summary><p className="muted">First: {String(first[key]??'Not recorded')}</p><p>Second: {String(second[key]??'Not recorded')}</p></details>)}</div>:<p>No differences in these recorded settings. Visual results still require review.</p>}
  </details>;
}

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
      return new Set(shot?.layers.flatMap(l=>sequenceFramesAt(l,t-shot.playStart+(shot.sourceOffset??0),shot.fps??data.fps??30).map(x=>x.frame.src))??[]);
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

export function SequenceProduction({project,scenes,assets,jobs,savedImagesKey,refresh,online,openImageSettings,reviewOnly=false,statsSlot,onWorkChange}:{project:Project;scenes:Scene[];assets:Asset[];jobs:Job[];savedImagesKey:string;refresh:()=>void;online:boolean;openImageSettings?:()=>void;reviewOnly?:boolean;statsSlot?:HTMLElement|null;onWorkChange?:(work:Work)=>void}){
  const base='/projects/'+project.id+'/sequences';
  const [timelineDirty,setTimelineDirty]=useState(false);
  const operation=useRef(false);
  const [referenceFocus,setReferenceFocus]=useState<string[]>([]);
  const [sheet,setSheet]=useState<Sheet|null>(null),[error,setError]=useState(''),[status,setStatus]=useState(''),[work,setWork]=useState('');
  const [view,setView]=useState('Visuals'),[tab,setTab]=useState('Scene Assets');
  const [localCheck,setLocalCheck]=useState<{loading:boolean;status?:ImageGenStatus&{localProduction?:{label:string;state:string;reason:string}[]};error?:string}>({loading:false});
  const checkLocal=async()=>{setLocalCheck({loading:true});try{setLocalCheck({loading:false,status:await request<ImageGenStatus&{localProduction?:{label:string;state:string;reason:string}[]}>('/imagegen/status')});}catch(e){setLocalCheck({loading:false,error:e instanceof Error?e.message:'Could not check local generation capabilities.'});}};
  const [assetModel,setAssetModel]=useState('');
  const [assetStatus,setAssetStatus]=useState<'all'|'draft'|'approved'|'prepare'|'review'|'correction'|'outdated'|'redo'>('all');
  const [actionId,setActionId]=useState('');
  const [actionFrame,setActionFrame]=useState<''|number>('');
  const [selectedCandidates,setSelectedCandidates]=useState<Record<string,string>>({});
  const [contactSheet,setContactSheet]=useState(false),[showOriginal,setShowOriginal]=useState(false);
  const isSceneAssets=!reviewOnly&&(view==='Visuals'?tab!=='References':tab==='Scene Assets');
  const [history,setHistory]=useState<Record<string,{items:Candidate[];next:number|null}>>({});
  const [viewing,setViewing]=useState('');
  const [artworkAction,setArtworkAction]=useState(''),[referenceAction,setReferenceAction]=useState('');
  const [preparingJob,setPreparingJob]=useState<{id:string;label:string}|null>(null);
  const [asking,setAsking]=useState<{title:string;lines:string[];confirm:string;run:()=>void}|null>(null);
  const [inspecting,setInspecting]=useState<{requirementIds:string[];params:Record<string,unknown>}|null>(null);
  const [refKind,setRefKind]=useState<ReferenceScope>('required');
  const [refBatch,setRefBatch]=useState<ReturnType<typeof referenceBatch>|null>(null);
  const [referenceInspect,setReferenceInspect]=useState<string[]|null>(null);
  const [lettering,setLettering]=useState<{fingerprint:string;source:string;boxes?:TextBox[];wording:string;title:string}|null>(null);
  // Frames given their own model keep it for single and batch generation.
  const [frameModels,setFrameModels]=useRemembered<Record<string,'sdxl'|'animagine'>>(project.id+'.frameModels',{},
    v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v as object).every(x=>x==='sdxl'||x==='animagine'));
  const setFrameModel=(key:string,value:string)=>setFrameModels(old=>{const next={...old};if(value==='sdxl'||value==='animagine')next[key]=value;else delete next[key];return next;});
  // '' lets each frame use the Settings default for its kind: places and objects one model, characters another.
  const [model,setModel]=useRemembered<''|'sdxl'|'animagine'>('sequenceModel','',oneOf('','sdxl','animagine'));
  const [scene,setScene]=useState(''),[shot,setShot]=useState(''),[sequence,setSequence]=useState('');
  const savedReviews=useSavedReviews(project.id,jobs,view==='Visuals'&&!reviewOnly);
  const [preview,setPreview]=useState<Preview|null>(null),[upload,setUpload]=useState<{done:number;total:number}|null>(null);
  const sceneIds=new Set(scenes.map(s=>s.id));
  // Image jobs and sequence preparation or analysis, by stored kind rather than label.
  const relevant=jobs.filter(j=>(j.project_id===project.id||!!j.scene_id&&sceneIds.has(j.scene_id))&&(j.imagegen||j.sequence_operation==='prepare'||j.sequence_operation==='landmarks'));
  const active=relevant.find(j=>j.state==='running');
  const current=relevant[0];
  const preparing=preparingJob?jobs.find(j=>j.id===preparingJob.id):undefined;
  useEffect(()=>{
    if(preparing&&preparing.state!=='queued'&&preparing.state!=='running')setPreparingJob(null);
  },[preparing]);
  const activePreparation=active?.sequence_operation==='prepare'?active:undefined;
  const activeArtworkJob=preparing?.state==='running'?preparing:activePreparation;
  const waitingForPreparation=!!preparingJob&&(!preparing||preparing.state==='queued');
  const artworkLabel=artworkAction||referenceAction||(activeArtworkJob?'Preparing artwork for approval':waitingForPreparation?preparingJob.label:'');
  const artworkDone=activeArtworkJob?.done,artworkTotal=activeArtworkJob?.total;
  const artworkValue=!artworkAction&&!referenceAction&&typeof artworkDone==='number'&&typeof artworkTotal==='number'&&artworkTotal>1
    ?Math.max(0,Math.min(100,Math.round(artworkDone/artworkTotal*100))):undefined;
  useEffect(()=>{onWorkChange?.(artworkLabel?{label:artworkLabel,value:artworkValue}:null);},[artworkLabel,artworkValue,onWorkChange]);
  useEffect(()=>()=>onWorkChange?.(null),[onWorkChange]);
  const jobsKey=[...relevant.slice(0,4),...relevant.slice(4).filter(j=>j.state==='running'||j.state==='queued')].map(j=>[j.id,j.state]).join('|');
  // Reload for newly saved drafts, not on every sampling step of a running job.
  useEffect(()=>{
    let live=true;
    request<Sheet>(base).then(x=>{if(live)setSheet(x);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[base,jobsKey,savedImagesKey]);
  const reload=async()=>{setSheet(await request<Sheet>(base));setHistory({});};
  const fps=sheet?.selectedFps??30;
  useEffect(()=>{const changed=()=>{void reload().then(()=>setPreview(null)).catch(e=>setError(e.message));};window.addEventListener('wanderer-output-rate-change',changed);return()=>window.removeEventListener('wanderer-output-rate-change',changed);},[base]);
  // Earlier versions open in a popup: fetch the next page, the user chooses which to load.
  const [picker,setPicker]=useState<{row:Frame;title:string;items:Candidate[];next:number|null;picked:Set<string>}|null>(null);
  async function openVersionPicker(row:Frame,title:string){
    setWork('Loading artwork versions');setError('');
    try{
      const prior=history[row.fingerprint];
      const query=new URLSearchParams();
      if(prior?.next)query.set('before',String(prior.next));
      for(const candidate of [...row.candidates,...(prior?.items??[])])query.append('skip',candidate.id);
      const page=await request<{items:Candidate[];next:number|null}>(base+'/history/'+row.fingerprint+'?'+query);
      setPicker({row,title,items:page.items,next:page.next,picked:new Set(page.items.map(c=>c.id))});
    }catch(e){setError((e as Error).message);}finally{setWork('');}
  }
  function addPickedVersions(){
    if(!picker)return;
    const {row,items,next,picked}=picker;
    const chosen=items.filter(c=>picked.has(c.id));
    setPicker(null);
    if(!chosen.length)return;
    const prior=history[row.fingerprint];
    // Choosing only some keeps the rest reachable: the cursor does not move past them.
    const all=chosen.length===items.length;
    setHistory(v=>({...v,[row.fingerprint]:{items:[...(prior?.items??[]),...chosen],next:all?next:(prior?.next??0)}}));
    if(!chosen.some(c=>statusMatches(row,c)&&(!assetModel||assetModel===c.model))){
      if(assetModel&&!chosen.some(c=>c.model===assetModel))setAssetModel('');
      setAssetStatus('all');
      setStatus('Earlier versions loaded. Filters were widened to show them.');
    }else setStatus(`Loaded ${chosen.length} earlier artwork ${chosen.length===1?'version':'versions'}.`);
  }
  const busy=!!work||!!referenceAction||!!active||!online;
  // AI review is its own line: running image jobs do not block it, and reviews do not block images.
  const reviewBusy=!!work||!!referenceAction||!online;
  // Another image request can join the line while images are generating.
  const queueBusy=!!work||!!referenceAction||!online||!!active&&!active.imagegen;
  // A picture already generating or waiting cannot be asked for again until it is done.
  const pendingImages=new Map<string,string>();
  for(const j of relevant)if(j.state==='running'||j.state==='queued')for(const key of j.targets??[])
    if(j.state==='running'||!pendingImages.has(key))pendingImages.set(key,j.state==='running'?'Generating…':'Waiting in queue');
  const scope:Scope={...(scene?{sceneId:scene}:{}),...(shot?{shotId:shot}:{}),...(sequence?{sequenceId:sequence}:{}),...(actionId?{actionId}:{}),...(actionFrame!==''?{actionFrame}:{})};
  const scopedShots=sheet?.shots.filter(s=>(!scene||s.sceneId===scene)&&(!shot||s.id===shot))??[];
  const rows=sheet?.assets.filter(frame=>frame.uses.some(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence)&&(!actionId||u.actionId===actionId)&&(actionFrame===''||u.actionFrame===actionFrame)))??[];
  const displayAudio=sheet?.audio.filter(a=>scopedShots.some(q=>q.id===a.shotId)&&(!sequence||sequence===a.id))??[];
  const selectedMotion=scopedShots.flatMap(q=>q.sequences).find(s=>s.id===sequence&&['frames','procedural'].includes(s.method));
  const chosenShot=scopedShots.find(q=>q.sequences.some(s=>s.id===sequence));
  const selectedAction=chosenShot?.sequences.find(s=>s.id===sequence)?.actions?.find(a=>a.id===actionId);
  const selectedActionStatus=sheet?.sequences.find(s=>s.sequenceId===sequence)?.actionRequirements.find(a=>a.actionId===actionId);
  const missing=rows.filter(x=>x.lifecycle.needsGeneration).length;
  const waitingKeys=new Set((sheet?.openingFrameApproval?.waiting??[]).filter(x=>(!scene||x.shotId&&scopedShots.some(s=>s.id===x.shotId))&&(!shot||shot===x.shotId)&&(!sequence||sequence===x.sequenceId)).map(x=>x.fingerprint));
  const deferred=rows.filter(x=>x.lifecycle.needsGeneration&&waitingKeys.has(x.fingerprint)).length;
  const readyMissing=missing-deferred;
  const satisfied=new Set(rows.filter(x=>!x.lifecycle.needsGeneration).flatMap(x=>x.uses.filter(use=>(!scene||use.sceneId===scene)&&(!shot||use.shotId===shot)&&(!sequence||use.sequenceId===sequence)&&(!actionId||use.actionId===actionId)&&(actionFrame===''||use.actionFrame===actionFrame)).map(use=>[use.sceneId,use.shotId,use.sequenceId,use.actionId??'',use.actionFrame??use.frame].join(':')))).size;
  const reused=new Set(rows.filter(x=>x.lifecycle.approved&&(x.uses.length>1||x.candidates.some(candidate=>candidate.id===x.binding?.original_id&&candidate.model==='local-import'))).map(x=>x.binding!.asset_id)).size;
  const prepared=rows.filter(x=>x.lifecycle.canApprove).length;
  const unprepared=rows.filter(x=>x.lifecycle.canPrepare&&!x.lifecycle.canApprove).length;
  const approved=rows.filter(x=>x.lifecycle.approved).length;
  const currentVisuals=rows.flatMap(row=>{const candidate=row.candidates.find(c=>isApprovedVersion(row,c))??row.candidates.find(currentCandidate);return candidate?.visualReviewBasis&&!row.referenceOutdated?[candidate]:[];});
  const acceptedVisuals=currentVisuals.filter(c=>c.visualReview?.status==='accepted').length,correctionVisuals=currentVisuals.filter(c=>c.visualReview?.status==='needs-correction'&&!c.visualReview.override).length,unreviewedVisuals=currentVisuals.filter(c=>!c.visualReview).length;
  const outdated=rows.filter(x=>x.lifecycle.outdated&&!x.lifecycle.approved).length;
  const scopeKind=sequence?'sequence':shot?'shot':scene?'scene':'project';
  const scopeTitle=actionId?(selectedAction?.name??'Selected action')+' · '+(scopedShots.flatMap(q=>q.sequences).find(x=>x.id===sequence)?.name??''):
    sequence?(scopedShots.flatMap(q=>q.sequences).find(x=>x.id===sequence)?.name??'Selected sequence'):
    shot?(scopedShots[0]?.title??'Selected shot'):scene?(scopedShots[0]?.sceneTitle??'Selected scene'):'All scenes';
  const assetEntries=isSceneAssets?rows.flatMap(row=>{
    const use=row.uses.find(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence)&&(!actionId||u.actionId===actionId)&&(actionFrame===''||u.actionFrame===actionFrame))!;
    const parent=scopedShots.find(q=>q.id===use.shotId);
    const parentSequence=parent?.sequences.find(s=>s.id===use.sequenceId),plannedAction=parentSequence?.actions?.find(a=>a.id===use.actionId);
    const stateDescription=plannedAction?.visualStates?.[use.actionFrame??0]?.description;
    const name=plannedAction?parentSequence!.name+' · '+plannedAction.name+' · state '+((use.actionFrame??0)+1)+(stateDescription?' · '+stateDescription:''):parentSequence?.name??row.role;
    return frameVersions(row,history[row.fingerprint]?.items).map(candidate=>({
      row,use,parent,name,candidate,key:'gallery:'+row.fingerprint+':'+candidate.id,approved:isApprovedVersion(row,candidate),
    }));
  }):[];
  const assetModels=[...new Set(['sdxl','animagine',...assetEntries.map(e=>e.candidate.model).filter(Boolean),...(assetModel?[assetModel]:[])])];
  const redoVersions=new Set((savedReviews.data?.reviews??[]).filter(r=>r.review?.verdict==='redo'&&!r.review.outdated).map(r=>r.key+'|'+r.resultId));
  const statusMatches=(row:Frame,c:Candidate)=>assetStatus==='all'||(assetStatus==='redo'?redoVersions.has('frame:'+row.fingerprint+'|'+c.id):assetStatus==='approved'?isApprovedVersion(row,c):assetStatus==='outdated'?(!currentCandidate(c)||row.referenceOutdated):assetStatus==='prepare'?currentCandidate(c)&&!row.referenceOutdated&&!c.prepared:assetStatus==='review'?currentCandidate(c)&&!row.referenceOutdated&&!isApprovedVersion(row,c)&&(!!c.prepared||!!c.visualReviewBasis&&!c.visualReview):assetStatus==='correction'?currentCandidate(c)&&!row.referenceOutdated&&c.visualReview?.status==='needs-correction'&&!c.visualReview.override:!isApprovedVersion(row,c)&&!c.outdated);
  const shownAssets=assetEntries.filter(e=>(!assetModel||assetModel===e.candidate.model)&&statusMatches(e.row,e.candidate));
  const selectedAssets=[...new Map(shownAssets.filter(e=>selectedCandidates[e.row.fingerprint]===e.candidate.id).map(e=>[e.row.fingerprint,e])).values()];
  const selectedNeedPreparation=selectedAssets.filter(e=>!e.candidate.prepared&&currentCandidate(e.candidate)&&!e.row.referenceOutdated);
  const canLoadVersions=(row:Frame)=>history[row.fingerprint]?.next!==null&&
    (row.fingerprint!==row.baseFingerprint||row.candidateCount>frameVersions(row,history[row.fingerprint]?.items).length);
  const firstVisibleVersion=new Map<string,string>();
  for(const entry of shownAssets)if(!firstVisibleVersion.has(entry.row.fingerprint))firstVisibleVersion.set(entry.row.fingerprint,entry.key);
  const hiddenVersionRows=isSceneAssets?rows.filter(row=>canLoadVersions(row)&&!firstVisibleVersion.has(row.fingerprint)):[];
  function selectCandidate(row:Frame,candidate:Candidate,selected:boolean){
    setSelectedCandidates(current=>{const next={...current};if(selected)next[row.fingerprint]=candidate.id;else delete next[row.fingerprint];return next;});
  }
  function prepareSelected(){
    const selections=selectedNeedPreparation.map(e=>({fingerprint:e.row.fingerprint,candidateId:e.candidate.id}));
    if(!selections.length)return;
    void act('Preparing selected artwork','/prepare',{selections});
    setSelectedCandidates({});
  }
  function retryPreparation(fingerprints?:string[]){
    const failed=sheet?.failedPreparation;if(!failed?.items.length)return;
    void act('Retrying failed preparation','/jobs/'+failed.jobId+'/sequence-retry',fingerprints?{fingerprints}:{});
  }
  function previewSelectedMovement(){
    const q=chosenShot;if(!q)return;
    setView('Animation');setTab('Scene Preview');
    void act('Assembling movement preview','/preview',{shotId:q.id,all:false},true);
  }
  function inspectShotComposition(){
    const q=chosenShot??scopedShots[0];if(!q)return;
    setView('Animation');setTab('Scene Preview');
    void act('Inspecting shot composition','/preview',{shotId:q.id,composition:true,all:false},true);
  }
  const scopeFrames=new Set(rows.map(r=>r.fingerprint));
  const refNeeds=(sheet?.referenceNeeds??[]).filter(r=>r.frames.some(key=>scopeFrames.has(key)));
  const missingReferences=(sheet?.missingReferences??[]).filter(r=>r.frames.some(key=>scopeFrames.has(key)));
  const referenceReadiness=(sheet?.referenceReadiness??[]).filter(r=>r.frames.some(key=>scopeFrames.has(key)));
  const referenceCounts=Object.fromEntries((['missing','outdated','review','failed','approved'] as const).map(stage=>[stage,referenceReadiness.filter(r=>r.stage===stage).length]));
  // Scoped reference batches: Generate all missing covers every kind; the selector narrows the single action and More actions.
  // With nothing selected, the batch covers every project reference, the same list the cards show. Otherwise it covers what the selected shots require.
  // Shared identities are approved on their owner's card, so they are not batch items.
  const projectReferenceRows=(sheet?.references??[]).filter(r=>!r.identity_source).map(r=>({key:r.id,kind:r.kind,name:r.name,stage:r.referenceStatus??'missing'}));
  const sceneReferenceRows=referenceReadiness.flatMap(r=>r.id?[{key:r.id,kind:r.kind,name:r.name,stage:r.stage}]:[]);
  const batchRows=scopeKind==='project'?projectReferenceRows:sceneReferenceRows;
  const allCounts=batchCounts(batchRows,'required'),scopedCounts=batchCounts(batchRows,refKind);
  const referenceKindLabel={required:'required',background:'environment',character:'character',object:'object'} as const;
  const referenceScopeName={required:'Required',background:'Environments',object:'Objects',character:'Characters'} as const;
  const outsideBatch=scopeKind==='project'?[]:referencesOutsideScope(sheet?.references??[],sceneReferenceRows,refKind);
  const refLabel={'review':'Needs approval','missing':'Needs an image','outdated':'Needs an updated image',failed:'Failed: retry or replace',approved:'Approved'};
  // Choosing a batch only records its exact keys. Nothing runs until the user starts it.
  function askBatch(mode:ReferenceBatchMode,scope:ReferenceScope=refKind){
    if(busy)return;
    const batch=referenceBatch(batchRows,scope,mode);
    if(!batch.count){setError('');setStatus('No missing references in this selection. Existing drafts and approved references were kept.');return;}
    setRefBatch(batch);
  }
  // Confirmed batch: the same prompt inspection and generation path the reference cards use, so any project reference can run.
  function startBatch(batch:NonNullable<typeof refBatch>){
    setRefBatch(null);
    setReferenceInspect(batch.keys);
  }
  function showDraftCards(){
    setReferenceFocus((sheet?.references??[]).filter(r=>r.referenceStatus==='review').map(r=>r.id));
    setTab('References');
  }
  const overBudget=sheet?.budget!=null&&readyMissing>0&&sheet.assets.length-sheet.summary.missing+readyMissing>sheet.budget;
  const scopeHelp=!online?'Reconnect to Wanderer to generate artwork.':active?(active.imagegen?'Images are generating. New requests wait their turn in the queue.':'A local production job is running.'):overBudget?'This selection exceeds the saved image budget. Select a smaller scope or update the budget in Creative Studio.':
    !rows.length?'No images are required for this selection. Motion and audio sequences do not generate still artwork.':
    missing?missing+' missing '+(missing===1?'image':'images')+'. Already generated or approved artwork is kept.':
    unprepared||prepared?'No missing images. Prepare or review your existing artwork.':'All artwork in this selection is approved.';
  function resetScopeFeedback(){setPreview(null);setError('');setStatus('');setReferenceFocus([]);}

  // The estimate follows the Scene, Shot and Sequence filters: the server's time per image times what is still missing here.
  const perImage=sheet?.summary.missing?sheet.summary.estimatedSeconds/sheet.summary.missing:180;
  const measuredTime=sheet?.summary.measured===true;
  const artEstimate=(count:number)=>localImageEstimate(count,measuredTime?count*perImage:null);
  const hereMinutes=Math.ceil(missing*perImage/60);
  const where=sequence?'this sequence':shot?'this shot':scene?'this scene':'the whole project';
  const timeText=missing?`About ${hereMinutes} min for ${where}`:rows.length?`Nothing left to generate in ${where}`:`No frames in ${where}`;
  const canGenerate=!queueBusy&&!!readyMissing&&!overBudget&&!refNeeds.length;
  const pictures:FrameShot[]=rows.flatMap(row=>{
    const shown=row.candidates.find(c=>isApprovedVersion(row,c))??row.candidates.find(currentCandidate)??row.candidates[0];
    const use=row.uses.find(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence));
    if(!shown||!use)return [];
    const name=scopedShots.find(q=>q.id===use.shotId)?.sequences.find(s=>s.id===use.sequenceId)?.name??row.role;
    return [{key:row.fingerprint,src:media(shown.prepared?.asset_id??shown.id),originalSrc:media(shown.id),preparedSrc:shown.prepared?media(shown.prepared.asset_id):undefined,title:`${name} · frame ${use.frame+1}`,note:versionStatus(row,shown),alpha:row.alpha}];
  });
  async function act(name:string,path:string,params:unknown,previewMode=false){
    if(operation.current)return;
    operation.current=true;setError('');setStatus('');setWork(name);
    const reportArtwork=path==='/prepare'||path==='/approve-frames'||path==='/approve-shots'||path.endsWith('/sequence-retry');
    if(reportArtwork)setArtworkAction(name);
    if(previewMode)setPreview(null);
    try{
      if(previewMode)setPreview(await request<Preview>(base+path,params));
      else{
        const result=await request<{message?:string;referenceIds?:string[];id?:string;needsInspection?:boolean;requirementIds?:string[]}>(path.startsWith('/imagegen/')||path.startsWith('/jobs/')||path.startsWith('/projects/')?path:base+path,params);
        if((path==='/prepare'||path.endsWith('/sequence-retry'))&&result.id)setPreparingJob({id:result.id,label:name});
        setPreview(null);
        if(result.needsInspection&&result.requirementIds){setInspecting({requirementIds:result.requirementIds,params:params as Record<string,unknown>});return;}
        if(path==='/production-assets'){
          setReferenceFocus(result.referenceIds??[]);
          if(result.referenceIds?.length)setTab('References');
          else if(!(params as {referencesOnly?:boolean}).referencesOnly)setTab('Scene Assets');
        }
        refresh();await reload();
        setStatus(result.message??(result.id&&path==='/production-assets'?'Artwork generation queued for this selection. Track it in Jobs.':name+' submitted. See Jobs for any background work.'));
      }
    }catch(e){
      setError(e instanceof Error?e.message:'The sequence action did not finish.');
      if(path==='/approve-shots'){setPreview(null);await reload().catch(()=>{});}
    }
    finally{operation.current=false;setWork('');if(reportArtwork)setArtworkAction('');}
  }
  async function cancelProductionJob(id:string){
    try{await request('/jobs/'+id+'/cancel',{});refresh();}catch(e){setError((e as Error).message);}
  }
  function generate(params:Scope&Record<string,unknown>,n:number,replace=false,after?:()=>void){
    const start=()=>{
      // Only the choices for frames in this project's plan are sent.
      const known=new Set(sheet?.assets.map(a=>a.fingerprint));
      const models=Object.fromEntries(Object.entries(frameModels).filter(([key])=>known.has(key)));
      void act('Generating sequence visuals','',{...params,...(model?{model}:{}),models,replace,confirm:replace||n>3||!!params.inspectionReceipt});
    };
    const own=rows.filter(a=>frameModels[a.fingerprint]).length;
    const one=replace&&n===1;
    setAsking({title:one?'Generate a new version of this frame?':`${replace?'Regenerate':'Generate'} ${n} ${n===1?'image':'images'}?`,confirm:'Confirm generation',run:()=>{start();after?.();},
      lines:[`${n} ${n===1?'image':'images'} for ${where}. Existing drafts and approved artwork are kept.`,artEstimate(n),
        `Image model: ${typeof params.checkpoint==='string'?params.checkpoint:model?modelLabel(model):'automatic by picture type'}${own?'; frame overrides are applied where set':''}.`,
        localImageUsage,localImageWork]});
  }
  function show(which:string){
    const destination:Record<string,[string,string]>={References:['Visuals','References'],Artwork:['Visuals','Scene Assets'],Animation:['Animation','Generate Motion'],'Scene Preview':['Animation','Scene Preview']};
    const [nextView,nextTab]=destination[which]??['Visuals','Scene Assets'];
    setView(nextView);setTab(nextTab);setViewing('');setPreview(null);
  }
  const workspace=view==='Visuals'?(tab==='References'?'References':'Artwork'):(tab==='Scene Preview'||tab==='Review & Approval'?'Scene Preview':'Animation');
  const actions=view==='Visuals'?[]:['Generate Motion','Review & Approval','Scene Assets'];
  const scopeReady=sheet?.approvals.shots.filter(q=>scopedShots.some(s=>s.id===q.id))??[];
  const approvedFrames=approved,withImage=rows.filter(a=>a.lifecycle.hasArtwork).length;


  const readyShots=scopeReady.filter(q=>q.approved).length;
  const stats=sheet&&!reviewOnly?<div className={'seq-stats'+(statsSlot?' panel compact':'')} aria-label="Progress in this selection">
      {([[Images,'planned frames',rows.length,''],[Wand2,'still to generate',missing,missing?'warn':'good'],[CircleCheck,'frames approved',`${approvedFrames} of ${rows.length}`,rows.length&&approvedFrames===rows.length?'good':''],[Clapperboard,'shots approved',`${readyShots} of ${scopeReady.length}`,scopeReady.length&&readyShots===scopeReady.length?'good':'']] as const).map(([Icon,label,value,tone])=>
        <div key={label} className={'seq-stat '+tone}><Icon size={18}/><strong>{value}</strong><small>{label}</small></div>)}
      <div className="seq-meter" role="progressbar" aria-label="Frames with an image" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={withImage}><span style={{width:rows.length?`${100*withImage/rows.length}%`:'0%'}}/></div></div>:null;
  // The prompt check for one shot picture, filled with a review's suggestion. Nothing generates until Generate is pressed there.
  const suggestionInspector=(use:object,suggestion:{positive:string;negative?:string},done:()=>void)=>sheet&&<ImagePromptInspector base={base} scope={use as Parameters<typeof generate>[0]} initial={suggestion} references={sheet.references} busy={queueBusy}
    assets={assets.filter(a=>!!a.scene_id&&sceneIds.has(a.scene_id)&&['image/png','image/jpeg','image/webp'].includes(a.mime))}
    onGenerate={options=>generate({...use,...options} as Parameters<typeof generate>[0],1,true,done)}/>;
  return <section className="panel form seq sequence-production-panel" aria-label={reviewOnly?'Automatic composition':'Automatic sequence production'}>
    <header className="seq-head"><span className="shots-head-icon" aria-hidden="true">{reviewOnly?<Clapperboard size={20}/>:<Film size={20}/>}</span>
      <div><h2>{reviewOnly?'Automatic composition':'Sequence Production'}</h2><p className="muted">{reviewOnly?'All approved shots are placed in Creative Studio order with their planned motion and sound.':'Make the frames your shots need, then animate them. Everything runs on this computer.'}</p></div>
      <label>Output frame rate<select aria-label="Output frame rate" value={fps} disabled={!!work} onChange={e=>void act('Revalidating action visibility','/output-rate',{fps:Number(e.target.value)})}><option value={24}>24 fps</option><option value={30}>30 fps</option></select></label>
    </header>
    {statsSlot?createPortal(stats,statsSlot):stats}
    {!reviewOnly&&<>
      <div className="seq-tabs">
        <div className="seq-views" aria-label="Production workspaces">{([['References','Manage identities and approved guides',BookOpen],['Artwork','Generate and approve complete images',Images],['Animation','Schedule movement and sound',Clapperboard],['Scene Preview','Review the assembled scene',Film]] as const).map(([name,hint,Icon])=>
          <button type="button" key={name} aria-label={name} aria-pressed={workspace===name} disabled={!!work} onClick={()=>show(name)}><span className="asset-group-icon"><Icon size={17}/></span><span><strong>{name}</strong><small>{hint}</small></span></button>)}</div>
      {sheet&&workspace!=='References'&&(view==='Visuals'?null:<details className="sequence-more-tools"><summary>Advanced animation tools</summary><nav className="sequence-sections" aria-label="Workspace sections">{actions.map(name=><button type="button" key={name} aria-pressed={tab===name} disabled={!!work} onClick={()=>{setTab(name);setViewing('');setPreview(null);}}>{name}</button>)}</nav></details>)}
      </div>
    </>}
    {!sheet&&!error&&<Progress label="Reading approved sequence plan"/>}
    {sheet&&<>
      {reviewOnly&&sheet.approvals.visuals&&<SequenceComposition base={base} fps={fps} disabled={busy} onDirty={setTimelineDirty} onSaved={()=>{setPreview(null);void reload().catch(e=>setError(e.message));refresh();}}/>}
      <div className={reviewOnly?'direction-grid':'seq-filters sequence-scope-filters'} aria-label="Production selection">
        <label>Scene<select aria-label="Scene" disabled={!!work} value={scene} onChange={e=>{setScene(e.target.value);setShot('');setSequence('');setActionId('');setActionFrame('');setSelectedCandidates({});resetScopeFeedback();}}>
          <option value="">All scenes</option>{[...new Map(sheet.shots.map(q=>[q.sceneId,q.sceneTitle]))].map(([id,title])=><option key={id} value={id}>{title}</option>)}
        </select></label>
        <label>Shot<select aria-label="Shot" disabled={!!work} value={shot} onChange={e=>{setShot(e.target.value);setSequence('');setActionId('');setActionFrame('');setSelectedCandidates({});resetScopeFeedback();}}><option value="">All shots</option>
          {sheet.shots.filter(q=>!scene||q.sceneId===scene).map(q=><option key={q.id} value={q.id}>{q.title} ({q.seconds}s)</option>)}</select></label>
        {!reviewOnly&&<label>Sequence<select aria-label="Sequence" disabled={!!work} value={sequence} onChange={e=>{setSequence(e.target.value);setActionId('');setActionFrame('');setSelectedCandidates({});resetScopeFeedback();}}><option value="">All sequences</option>
          {scopedShots.flatMap(q=>q.sequences).map(s=><option key={s.id} value={s.id}>{s.name} · {s.kind}</option>)}</select></label>}
        {!reviewOnly&&!!sequence&&<label>Action<select aria-label="Action" disabled={!!work} value={actionId} onChange={e=>{setActionId(e.target.value);setActionFrame('');setSelectedCandidates({});setViewing('');setContactSheet(false);}}>
          <option value="">All actions</option>{(scopedShots.flatMap(q=>q.sequences).find(s=>s.id===sequence)?.actions??[]).map(a=><option key={a.id} value={a.id}>{a.name} · {a.channel}</option>)}</select></label>}
        {!reviewOnly&&!!actionId&&<label>Action frame<select aria-label="Action frame" disabled={!!work} value={actionFrame} onChange={e=>{setActionFrame(e.target.value===''?'':Number(e.target.value));setSelectedCandidates({});}}>
          <option value="">All states</option>{[...new Set(rows.flatMap(row=>row.uses.filter(u=>u.actionId===actionId).map(u=>u.actionFrame)).filter((x):x is number=>typeof x==='number'))].sort((a,b)=>a-b).map(i=><option key={i} value={i}>State {i+1}</option>)}</select></label>}
        {!reviewOnly&&(isSceneAssets?<label>Image model<select aria-label="Image model" value={assetModel} disabled={!!work} onChange={e=>{setAssetModel(e.target.value);setViewing('');}}>
          <option value="">All image models</option>{assetModels.map(id=><option key={id} value={id}>{modelLabel(id)}</option>)}</select></label>:
          <label>Image model<select aria-label="Image model" value={model} disabled={!!work} onChange={e=>setModel(e.target.value as typeof model)}>
            <option value="">Automatic (by picture type)</option><option value="sdxl">Stable Diffusion XL</option><option value="animagine">Animagine XL</option></select></label>)}
      </div>
      {!reviewOnly&&view==='Visuals'&&<section className="sequence-scope-card reference-selection-card" aria-label="Generate artwork for selection">
        <header className="selection-head">
          <div><p className="reference-selection-scope">{scopeKind.toUpperCase()} SELECTION</p><h3>{scopeTitle}</h3></div>
          {missing>0&&<small className="selection-time"><Clock3 size={14} aria-hidden="true"/>{timeText} ({sheet.summary.estimate})</small>}
        </header>
        <div className="selection-layout">
        <aside className="selection-overview" aria-label="Overview">
        <div className="reference-selection-counts" role="group" aria-label="Artwork and reference progress">
            {[[missing,missing===1?'missing artwork image':'missing artwork images'],[referenceCounts.missing,referenceCounts.missing===1?'missing reference':'missing references'],[referenceCounts.outdated,'outdated references'],[referenceCounts.review,'needs approval'],[referenceCounts.failed,'failed references'],[referenceCounts.approved,'approved references']].map(([count,label],i)=>(count||i<2||i===5)?<div key={label} className={count&&i>1&&i<5||count&&i===1?'attention':''}><span><strong>{count} </strong>{label}</span></div>:null)}
        </div>
        </aside>
        <div className="selection-column selection-references" aria-label="References">
          {!!refNeeds.length&&<details className="reference-attention-list" open={refNeeds.length<=3}><summary className="reference-attention" role="status"><CircleAlert size={16}/><strong>{refNeeds.length} {refNeeds.length===1?'reference requires':'references require'} attention</strong></summary>
          <ul className="sequence-reference-blockers" aria-label="Required references">
            {refNeeds.map(r=><li key={r.key}><button type="button" disabled={busy} className="reference-review-link" onClick={()=>{
              if(r.id){setReferenceFocus([r.id]);setTab('References');setError('');setStatus('');}
              else void act('Finding required references','/production-assets',{...scope,reviewFirst:true});
            }}><span className="reference-review-identity"><strong>{r.name}</strong><small>{r.kind==='background'?'Environment':r.kind==='character'?'Character':'Object'}</small></span>
              <span className={'reference-state reference-state-'+r.stage}>{r.stage==='review'?'Needs approval':r.stage==='outdated'?'Outdated':r.stage==='failed'?'Failed':'Missing'}</span></button></li>)}
          </ul></details>}
          {!!refNeeds.length&&<button type="button" disabled={busy} onClick={()=>void act('Finding required references','/production-assets',{...scope,reviewFirst:true})}>Review required references</button>}
          {!!refNeeds.length&&overBudget&&<small>{scopeHelp}</small>}
        <div className="selection-step reference-selection-actions" role="group" aria-label="Reference tools">
          <h4>References</h4>
          <p className="muted">Batch covers {scopeTitle}.</p>
          <p className="reference-counts">All references: {allCounts.missing} missing · {allCounts.drafts} to review · {allCounts.outdated} outdated · {allCounts.approved} approved</p>
          <button type="button" className="reference-generate-all" disabled={queueBusy||!allCounts.missing} onClick={()=>askBatch('missing','required')}>{allCounts.missing?`Generate all ${allCounts.missing} missing references`:'Generate all missing references (none missing)'}</button>
          {!allCounts.missing&&<p role="status">No missing references.{allCounts.drafts>0?` Approve the ${allCounts.drafts} ${allCounts.drafts===1?'draft':'drafts'} next.`:''}</p>}
          {!allCounts.missing&&!!allCounts.drafts&&<button type="button" onClick={showDraftCards}>Review drafts ({allCounts.drafts})</button>}
          <div className="reference-scope" role="group" aria-label="Reference scope">
            {(['required','background','object','character'] as const).map(kind=>{const c=batchCounts(referenceReadiness,kind);return <button key={kind} type="button" className="reference-scope-option" aria-pressed={refKind===kind} disabled={queueBusy} onClick={()=>{setRefKind(kind);setRefBatch(null);}}><strong>{referenceScopeName[kind]}</strong><small>{c.missing} missing · {c.drafts} to review · {c.all} total</small></button>;})}
          </div>
          <button type="button" className="primary" disabled={queueBusy||!scopedCounts.missing} onClick={()=>askBatch('missing')}>{scopedCounts.missing?`Generate ${scopedCounts.missing} missing ${referenceKindLabel[refKind]} ${scopedCounts.missing===1?'reference':'references'}`:`Nothing missing in ${referenceScopeName[refKind]}`}</button>
          {!!outsideBatch.length&&<p className="muted">{outsideBatch.length} {outsideBatch.length===1?'reference shown is':'references shown are'} outside this batch: {outsideBatch.map(r=>r.name).join(', ')}.</p>}
          {refBatch&&<section className="form reference-batch-confirm" role="region" aria-label="Confirm reference batch">
            <h4>{refBatch.mode==='regenerate'?'Regenerate':refBatch.mode==='outdated'?'Update outdated':'Generate missing'} {referenceKindLabel[refBatch.scope]} references?</h4>
            <ul>{refBatch.names.map(name=><li key={name}>{name}</li>)}</ul>
            <p>{refBatch.count} {refBatch.count===1?'image':'images'}. {localImageEstimate(refBatch.count,measuredTime?refBatch.count*perImage:null)} No LLM tokens: this uses your local image generator only.</p>
            <div className="inline">
              <button type="button" className="primary" disabled={queueBusy} onClick={()=>startBatch(refBatch)}>Start {refBatch.count} {refBatch.count===1?'reference image':'reference images'}</button>
              <button type="button" onClick={()=>setRefBatch(null)}>Cancel</button>
            </div>
          </section>}
          <details className="reference-more-actions">
            <summary>More actions</summary>
            <button type="button" disabled={queueBusy||!scopedCounts.all} onClick={()=>askBatch('regenerate')}>Regenerate all {referenceKindLabel[refKind]} references ({scopedCounts.all})</button>
            <button type="button" disabled={queueBusy||!scopedCounts.outdated} onClick={()=>askBatch('outdated')}>Update outdated references ({scopedCounts.outdated})</button>
          </details>
        </div>
        </div>
        <div className="selection-column selection-artwork-column" aria-label="Artwork">
          {scopedShots.some(q=>sheet.recoveredShots?.includes(q.id))&&<small>Older shot directions didn’t include image layers. Wanderer derived still artwork from the approved plan. The original plan is unchanged.</small>}
        <div className="selection-step selection-artwork" role="group" aria-label="Artwork actions">
          <h4>Artwork</h4>
          <p id="sequence-generation-help">{refNeeds.length?'Artwork waits for '+refNeeds.length+' required '+(refNeeds.length===1?'reference.':'references.')+' Approve each identity once, then reuse it across shots.':scopeHelp}</p>
          {sheet.openingFrameApproval?.enabled&&<small role="status">Opening-frame approval enabled. {deferred?`${deferred} states wait for an approved opening image.`:'No missing states are waiting.'} {sheet.preflight?.policy==='guided'?'Prepare, visually accept and approve opening artwork to continue.':'Prepare and approve opening artwork to continue.'}</small>}
          <div className="selection-buttons">
          <button type="button" className={canGenerate||!(unprepared||prepared)?'primary':''} aria-label="Generate missing artwork" aria-describedby="sequence-generation-help" disabled={!canGenerate} onClick={()=>{
            const models=Object.fromEntries(rows.flatMap(a=>frameModels[a.fingerprint]?[[a.fingerprint,frameModels[a.fingerprint]]]:[]));
            const run=()=>void act('Checking references and starting artwork','/production-assets',{...scope,...(model?{model}:{}),...(Object.keys(models).length?{models}:{}),confirm:true});
            setAsking({title:'Generate missing artwork for '+scopeTitle+'?',confirm:'Confirm generation',run,
              lines:[`${readyMissing} missing artwork ${readyMissing===1?'image':'images'} can generate now. Existing drafts and approved artwork are kept.`,...(deferred?[`${deferred} dependent states wait for opening-frame approval.`]:[]),
                `${reused} reused assets; ${satisfied} states already have artwork.`,
                artEstimate(readyMissing),`Image model: ${model?modelLabel(model):'automatic by picture type'}; frame overrides are applied where set.`,
                localImageUsage,localImageWork]});
          }}>Generate Missing Artwork ({readyMissing}){refNeeds.length>0&&<small>Required references must be resolved first.</small>}</button>
          {!!(unprepared||prepared)&&<button type="button" className={canGenerate?'':'primary'} onClick={()=>{setAssetModel('');setAssetStatus(unprepared?'prepare':'review');setViewing('');setTab('Scene Assets');}}>{unprepared?'Prepare existing artwork':'Review existing artwork'}</button>}
          </div>
        </div>
          {sheet.preflight&&<details><summary>Visual production preflight · {sheet.preflight.policy==='guided'?'Guided':'Fast'}</summary>{sheet.preflight.summary&&<p className="muted">Project-wide: {sheet.preflight.summary.readyMissing} missing states eligible at opening gate · {sheet.preflight.summary.deferred} deferred · {sheet.preflight.summary.referenceBlockers} reference blockers · {sheet.preflight.summary.budgetRemaining===null?'No saved image budget':sheet.preflight.summary.budgetRemaining+' new slots left'} · estimate based on {sheet.preflight.summary.measuredSamples>=3?sheet.preflight.summary.measuredSamples+' measured image samples':'planning fallback'}.</p>}{sheet.preflight.resourceUsage&&<details><summary>Recorded resource usage</summary><p>{sheet.preflight.resourceUsage.imageSamples} measured original images · {Math.round(sheet.preflight.resourceUsage.imageSeconds/60)} minutes of recorded generation time (excludes unrecorded work).</p>{sheet.preflight.resourceUsage.generatedCandidatesPerAcceptedState!==undefined&&<p>Generated candidates per currently accepted generated state: {sheet.preflight.resourceUsage.generatedCandidatesPerAcceptedState===null?'Not measured yet':sheet.preflight.resourceUsage.generatedCandidatesPerAcceptedState.toFixed(2)}. Excludes failed submissions without saved images, imported artwork and historical requirements.</p>}{Object.entries(sheet.preflight.resourceUsage.aiByProcess).map(([process,u])=><p key={process}>{process}: {u.jobs} jobs with recorded result metadata · input {u.inputSamples?u.input.toLocaleString()+' tokens ('+u.inputSamples+' reported)':'unknown'} · output {u.outputSamples?u.output.toLocaleString()+' tokens ('+u.outputSamples+' reported)':'unknown'} · reasoning {u.reasoningSamples?u.reasoning.toLocaleString()+' tokens ('+u.reasoningSamples+' reported)':'unknown'}</p>)}<small>Provider usage is reported where available, not a billing or quota estimate.</small></details>}<p>Local model and node capabilities are checked again for each actual generation recipe. No images or AI requests are created by this check.</p><button type="button" disabled={!online||localCheck.loading} onClick={()=>void checkLocal()}>{localCheck.loading?'Checking local capabilities…':'Check local capabilities'}</button>{localCheck.error&&<p role="status">{localCheck.error}</p>}{localCheck.status&&<div role="status"><p>{localCheck.status.connection.ok?'ComfyUI reachable':'ComfyUI unavailable: '+(localCheck.status.connection.error??'connection failed')}</p>{localCheck.status.localProduction?.map(item=><p key={item.label}><strong>{item.label}:</strong> {item.state}. {item.reason}</p>)}</div>}{sheet.preflight.findings.filter(f=>rows.some(r=>r.fingerprint===f.fingerprint)).length?<ul>{sheet.preflight.findings.filter(f=>rows.some(r=>r.fingerprint===f.fingerprint)).map(f=><li key={f.fingerprint+':'+f.code}><strong>{f.severity==='blocking'?'Needs attention':'Warning'}:</strong> {f.detail} <button type="button" onClick={()=>{const frame=document.getElementById('production-frame-'+f.fingerprint);if(frame){const shelf=frame.closest('details');if(shelf)shelf.open=true;frame.scrollIntoView({block:'nearest',behavior:'smooth'});frame.focus({preventScroll:true});}}}>Inspect artwork requirements</button></li>)}</ul>:<p>No prompt or visual-review findings in this selection.</p>}{!!rows.length&&<><small>{unprepared} images to prepare · {prepared} to review · {approved} artwork approved{outdated?` · ${outdated} outdated`:''}</small>{currentVisuals.length>0&&<small aria-label="Visual assessment summary">{acceptedVisuals} visually accepted · {unreviewedVisuals} awaiting visual assessment · {correctionVisuals} need visual correction</small>}</>}</details>}
        </div>
        </div>
      </section>}
      {work&&(!artworkAction||!onWorkChange)&&<Progress label={work} done={upload?.done} total={upload?.total}/>}
      {active&&<div className="sequence-job-row">
        {activePreparation&&onWorkChange?<small className="muted">Progress is shown in the bottom bar.</small>:<Progress label={active.stage} done={active.done} total={active.total}/>}
        <button type="button" disabled={!!work} onClick={()=>void cancelProductionJob(active.id)}>Cancel job</button>
      </div>}
      {status&&<p role="status">{status}</p>}
      {error&&<p role="alert" className="error">{error}</p>}
      {view==='Visuals'&&openImageSettings&&((error&&/comfy|checkpoint|model|adapter|controlnet|clip vision/i.test(error))||current?.state==='failed'&&!!current.detail)&&
        <div className="inline">{current?.state==='failed'&&current.detail&&<p className="muted">{current.detail}</p>}<button type="button" onClick={openImageSettings}>Open Image Generation settings</button></div>}
      {isSceneAssets&&<section className="scene-assets-gallery" aria-label="Scene Assets gallery">
        <header className="scene-assets-head">
          <span className="frame-shelf-icon"><Images size={20} aria-hidden="true"/></span>
          <div><h3>Scene Assets</h3><p className="muted">{scopeTitle} · {shownAssets.length} {shownAssets.length===1?'image':'images'}</p></div>
        </header>
        {active?.imagegen&&<small className="muted">Finished images appear here as drafts while the rest of the batch runs.</small>}
        <div className="scene-assets-toolbar">
          <div className="segments" role="group" aria-label="Asset status">
            {(['all','approved','draft','prepare','review','correction','outdated','redo'] as const).map(state=><button type="button" key={state} aria-pressed={assetStatus===state} onClick={()=>{setAssetStatus(state);setViewing('');}}>
              {({all:'All',approved:'Approved',draft:'Drafts',prepare:'Needs preparation',review:'Needs review',correction:'Needs correction',outdated:'Outdated',redo:'Redo'})[state]}
            </button>)}
          </div>
          <small className="muted">Image model and status filters apply to saved versions. Batch scope actions use the Scene, Shot and Sequence selection above.</small>
          <div className="inline scene-assets-batch" aria-label="Batch artwork actions">
            <ArtworkReview projectId={project.id} scene={scene} jobs={jobs} busy={reviewBusy} generateBusy={queueBusy} pending={pendingImages} version={sheet} only="frames" toolbarOnly inline
          batchLines={n=>[`${n} new ${n===1?'version':'versions'}, one per picture marked Redo. Existing drafts and approved artwork are kept.`,artEstimate(n),
            `Image model: ${model?modelLabel(model):'automatic by picture type'}.`,localImageUsage,localImageWork]}
          onBatchRedo={corrections=>{
            const known=new Set(sheet.assets.map(a=>a.fingerprint));
            void act('Generating sequence visuals','',{corrections,replace:true,confirm:true,...(model?{model}:{}),models:Object.fromEntries(Object.entries(frameModels).filter(([key])=>known.has(key)))});
          }}
          frameInspector={(item,suggestion,done)=>suggestionInspector(item.use!,suggestion,done)}/>
            <button type="button" disabled={busy||!rows.some(a=>a.lifecycle.canPrepare)} onClick={()=>void act('Preparing frames','/prepare',scope)}>Prepare generated frames</button>
            <button type="button" disabled={busy||!withImage} onClick={()=>generate(scope,withImage,true)}><RefreshCw size={15}/> Regenerate {withImage} existing {withImage===1?'frame':'frames'} in selection</button>
            <button type="button" disabled={!selectedNeedPreparation.length||busy} onClick={()=>prepareSelected()}>Prepare selected ({selectedNeedPreparation.length})</button>
            <button type="button" disabled={!shownAssets.length} aria-pressed={contactSheet} onClick={()=>setContactSheet(v=>!v)}>{contactSheet?'Hide contact sheet':'Contact sheet'}</button>
            <button type="button" disabled={!shownAssets.some(e=>e.candidate.prepared)} aria-pressed={showOriginal} onClick={()=>setShowOriginal(v=>!v)}>{showOriginal?'Show prepared':'Compare original / prepared'}</button>
            {!!sheet.failedPreparation?.items.length&&<button type="button" disabled={busy} onClick={()=>retryPreparation()}>
              Retry failed preparation ({sheet.failedPreparation.items.length})
            </button>}
            {selectedAction&&chosenShot&&<button type="button" disabled={busy} onClick={previewSelectedMovement}>Preview action in shot</button>}
            {(chosenShot||scopedShots.length===1)&&<button type="button" disabled={busy} onClick={inspectShotComposition}>Inspect shot composition</button>}
          </div>
        </div>
        {contactSheet&&<div className="scene-contact-sheet" role="region" aria-label="Artwork contact sheet">
          {shownAssets.map(({row,candidate:c,name,key},i)=><figure key={row.fingerprint+':'+c.id}>
            <button type="button" className="artwork-thumbnail" aria-label={`View ${name} contact sheet image ${i+1} full size`} onClick={()=>setViewing(key)}><img loading="lazy" decoding="async" src={media(showOriginal?c.id:c.prepared?.asset_id??c.id)} alt=""/><span className="frame-zoom"><Maximize2 size={14} aria-hidden="true"/></span></button>
            <figcaption>{i+1}. {name}{c.prepared?' · Prepared':''}</figcaption>
          </figure>)}
        </div>}
        {selectedAction&&<div className="soft-details" role="region" aria-label="Selected action production">
          <strong>{selectedAction.name}</strong> · {selectedAction.productionMethod}
          <p className="muted">Planned {selectedAction.visualStates?.length??selectedActionStatus?.artworks??0} · Generated {new Set(sheet.assets.flatMap(row=>row.candidates.length?row.uses.filter(use=>use.actionId===selectedAction.id).map(use=>use.actionFrame):[])).size} · Approved {new Set(sheet.assets.flatMap(row=>row.lifecycle.approved?row.uses.filter(use=>use.actionId===selectedAction.id).map(use=>use.actionFrame):[])).size}</p>
          {selectedAction.visualStates?.map((state,index)=>{
            const artwork=sheet.assets.find(row=>row.uses.some(use=>use.actionId===selectedAction.id&&use.actionFrame===index));
            const status=artwork?artworkStatusText(artwork.lifecycle):'Planned';
            const candidate=artwork?.candidates.find(c=>isApprovedVersion(artwork,c))??artwork?.candidates.find(currentCandidate)??artwork?.candidates[0];
            return <div key={state.id} className="soft-details">
              <strong>State {index+1} · {state.at}s</strong><p>{state.description}</p>
              {candidate&&<ArtworkThumbnail frame={{key:candidate.id,src:media(candidate.prepared?.asset_id??candidate.id),originalSrc:media(candidate.id),preparedSrc:candidate.prepared?media(candidate.prepared.asset_id):undefined,title:selectedAction.name+' state '+(index+1),note:status,alpha:candidate.alpha}}/>}
              <small>{status}</small>{state.prompt&&<p className="muted">Image prompt · {state.prompt}</p>}
            </div>;
          })}
          {selectedActionStatus?.reason&&<p className="warn-text" role="status">{selectedActionStatus.reason}</p>}
        </div>}
        {sheet.preparationResults&&<p className="muted" role="status">
          Latest preparation batch: {sheet.preparationResults.items.filter(x=>x.state==='completed').length}/{sheet.preparationResults.items.length} prepared, {sheet.preparationResults.items.filter(x=>x.state==='failed').length} failed.
          {sheet.preparationResults.items.find(x=>x.state==='failed')?.detail?' '+sheet.preparationResults.items.find(x=>x.state==='failed')?.detail:''}
        </p>}
        {!!sheet.failedPreparation?.items.length&&<p className="muted" role="status">
          {sheet.failedPreparation.items.length} preparation item(s) failed. {sheet.failedPreparation.items[0]?.detail??'See job details.'}
        </p>}
        {!shownAssets.length&&<p className="frame-shelf-empty"><ImageIcon size={21} aria-hidden="true"/> {assetEntries.length?'No images match these filters.':'No saved artwork in this selection yet.'}</p>}
        <div className="sequence-gallery frame-grid scene-assets-grid">{shownAssets.map(({row,candidate:c,key,use,parent,name,approved:isApproved})=><article key={key} className={'frame-card'+(isApproved?' is-approved':'')} aria-label={`${name} frame ${use.frame+1} · ${isApproved?'Approved':c.outdated?'Earlier reference':c.sourceOutdated||row.referenceOutdated?'Outdated':'Draft'}`}>
          <div className={'frame-thumb'+(c.alpha?' checker':'')}>
            <button type="button" className="frame-open" aria-label={`View ${name} frame ${use.frame+1} full size`} onClick={()=>setViewing(key)}>
              <img loading="lazy" src={media(showOriginal?c.id:c.prepared?.asset_id??c.id)} alt=""/><span className="frame-zoom"><Maximize2 size={14} aria-hidden="true"/></span>
            </button>
            <span className="frame-n">Frame {use.frame+1}</span>
          </div>
          <label className="scene-asset-select"><input type="checkbox" checked={selectedCandidates[row.fingerprint]===c.id} disabled={busy||!currentCandidate(c)||row.referenceOutdated} onChange={e=>selectCandidate(row,c,e.target.checked)}/> Select version for batch correction</label>
          <div className="frame-info"><strong>{name}</strong><small className="muted">{parent?.title}{row.uses.length>1?' · Shared artwork':''}</small>
            <div className="frame-tags">
              <span className={'vi-pill '+(isApproved?'approved':c.outdated?'':'locked')}>{isApproved?'Approved':c.outdated?'Earlier reference':c.sourceOutdated||row.referenceOutdated?'Outdated':'Draft'}</span>
              <small>{modelLabel(c.model)}{!isApproved&&!c.outdated?' · '+versionStatus(row,c):''}</small>{c.visualReviewBasis&&<small>{reviewLabel(c)}</small>}
            </div>
          </div>
          <div className="scene-asset-actions">
            {row.visualContext?.state&&(c.outdated||view!=='Visuals')&&<details className="state-toggle">
              <summary><strong>State {use.frame+1}</strong> · <span className="state-preview">{row.visualContext.state}</span></summary>
              <p>{row.visualContext.state}</p>
            </details>}
            {!c.outdated&&view==='Visuals'&&<AiAssessment saved={savedReviews} busy={reviewBusy} generateBusy={queueBusy} context={row.visualContext?.state&&<p className="asset-state"><strong>State {use.frame+1}</strong> · {row.visualContext.state}</p>} pending={pendingImages.get(row.fingerprint)} item={{key:'frame:'+row.fingerprint,kind:'frame',name:sheet?.shots.find(q=>q.id===use.shotId)?.title??name,resultId:c.id,frame:use.frame,asked:{direction:row.prompt??'',prompt:c.meta?.positive??'',negative:c.meta?.negative??''}}} inspector={(suggestion,done)=>suggestionInspector(use,suggestion,done)}/>}
                        <RecordedGeneration meta={c.meta}/>
            {!isApproved&&currentCandidate(c)&&!row.referenceOutdated&&(c.prepared?<button type="button" className="primary" disabled={busy} onClick={()=>{
              const run=()=>void act('Approving scene asset','/approve-frames',{fingerprint:row.fingerprint,candidateId:c.id});
              if(!row.binding&&row.uses.length===1)run();
              else setAsking({title:'Approve this artwork version?',confirm:'Approve artwork',run,lines:[
                row.binding?'This version replaces the artwork currently in use. The previous version stays saved.':'This version becomes the approved artwork.',
                ...(row.uses.length>1?['This artwork is shared. Approval applies to all linked uses.']:[]),
                'Affected shot approvals and previews may need to be reviewed again.',
              ]});
            }}>Approve</button>:<button type="button" disabled={queueBusy||pendingImages.has(row.fingerprint)} onClick={()=>void act('Preparing scene asset','/prepare',{fingerprint:row.fingerprint,candidateId:c.id})}>Prepare for approval</button>)}
            {!!sheet.failedPreparation?.items.some(x=>x.fingerprint===row.fingerprint&&x.candidateId===c.id)&&<button type="button" disabled={busy} onClick={()=>retryPreparation([row.fingerprint])}>Retry this item</button>}
            {firstVisibleVersion.get(row.fingerprint)===key&&canLoadVersions(row)&&
              <button type="button" disabled={queueBusy} onClick={()=>void openVersionPicker(row,'Load earlier versions')}>Load earlier versions</button>}
            <button type="button" disabled={queueBusy||pendingImages.has(row.fingerprint)} onClick={()=>generate(use,1,true)}><RefreshCw size={14} aria-hidden="true"/> {pendingImages.get(row.fingerprint)??'Regenerate'}</button>
          </div>
        </article>)}</div>
        {picker&&<Popup title={picker.title} onClose={()=>setPicker(null)} className="version-popup">
          {picker.items.length?<>
            <p className="muted">Choose the earlier versions to load. Versions you leave out stay available for next time.</p>
            <div className="version-picker" role="group" aria-label="Earlier versions">
              {picker.items.map(c=><label key={c.id} className={'version-pick'+(picker.picked.has(c.id)?' is-picked':'')}>
                <input type="checkbox" checked={picker.picked.has(c.id)} onChange={e=>setPicker(p=>p&&{...p,picked:new Set(e.target.checked?[...p.picked,c.id]:[...p.picked].filter(x=>x!==c.id))})}/>
                <img src={media(c.id)} alt="" loading="lazy"/>
                <small>{modelLabel(c.model)}{c.meta?.seed!==undefined?' · seed '+c.meta.seed:''}</small>
              </label>)}
            </div>
            <div className="inline">
              <button type="button" onClick={()=>setPicker(p=>p&&{...p,picked:new Set(p.items.map(c=>c.id))})}>Select all</button>
              <button type="button" className="primary" disabled={!picker.picked.size} onClick={()=>addPickedVersions()}>Load selected ({picker.picked.size})</button>
            </div>
          </>:<p className="muted">No earlier versions are left for this frame.</p>}
        </Popup>}
        {!!hiddenVersionRows.length&&<div className="inline" role="group" aria-label="Earlier versions outside the current filters">
          {hiddenVersionRows.map(row=>{
            const use=row.uses.find(u=>(!scene||scene===u.sceneId)&&(!shot||shot===u.shotId)&&(!sequence||sequence===u.sequenceId));
            const name=scopedShots.find(q=>q.id===use?.shotId)?.sequences.find(q=>q.id===use?.sequenceId)?.name??row.role;
            return <button key={row.fingerprint} type="button" disabled={queueBusy} onClick={()=>void openVersionPicker(row,'Load earlier versions · '+name+' · frame '+((use?.frame??0)+1))}>Load earlier versions · {name} · frame {(use?.frame??0)+1}</button>;
          })}
        </div>}
      </section>}
      {!reviewOnly&&view==='Visuals'&&<>
        {view==='Visuals'&&isSceneAssets&&<>
          <p className="muted">These are image assets, not rendered video frames. Estimated project generation: {Math.ceil(sheet.summary.estimatedSeconds/60)} min ({sheet.summary.estimate}).{sheet.budget!==null?' Project image budget: '+sheet.budget+'.':''}</p>
          <details><summary>Inspect shot readiness</summary>
            {scopeReady.map(q=><p key={q.id}>{scopedShots.find(s=>s.id===q.id)?.title} · {q.ready?'Ready':q.reason}</p>)}
          </details>
        </>}
        {tab==='References'&&<>
          <div className="reference-workflow-banner">
            <div><strong>{refNeeds.length?'References needed for '+scopeTitle:'References ready for '+scopeTitle}</strong>
              <p>{refNeeds.length?'Create or choose the required references below, then approve them. This won’t start artwork generation.':'Use the Generate button above when you’re ready to make artwork.'}</p></div>
            {!!referenceFocus.length&&<button type="button" onClick={()=>setReferenceFocus([])}>Show all references</button>}
            {!referenceFocus.length&&refNeeds.some(r=>r.id)&&<button type="button" onClick={()=>setReferenceFocus(refNeeds.flatMap(r=>r.id?[r.id]:[]))}>Show only required</button>}
            <ArtworkReview projectId={project.id} scene="" jobs={jobs} busy={reviewBusy} generateBusy={queueBusy} pending={pendingImages} version={sheet} only="references" toolbarOnly labels={false}
              batchLines={()=>[]} onBatchRedo={()=>{}} frameInspector={()=>null}/>
          </div>
          <ReferenceWorkspace projectId={project.id} rows={sheet.references} focusIds={referenceFocus} results={sheet.referenceCandidates} busy={busy} generateBusy={queueBusy} reviewBusy={reviewBusy} saved={savedReviews} pending={pendingImages} onWorkChange={onWorkChange?setReferenceAction:undefined} onChange={async()=>{setStatus('');await reload();refresh();}}/>
        </>}
        {rows.some(a=>frameModels[a.fingerprint])&&<p className="seq-own">{rows.filter(a=>frameModels[a.fingerprint]).length} frame(s) in this selection have their own model.
          <button type="button" disabled={busy} onClick={()=>setFrameModels(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!rows.some(a=>a.fingerprint===key))) as typeof old)}>Reset frame model choices</button></p>}
        </>}
      {!reviewOnly&&((view==='Visuals'&&!isSceneAssets)||isSceneAssets)&&<>
        {sequence&&<details><summary>Frame consistency check</summary>
          {(()=>{
            const compared=rows.map(row=>row.candidates.find(c=>c.id===row.binding?.original_id&&c.prepared)?.prepared??row.candidates.find(c=>c.prepared)?.prepared).filter(x=>x!==null&&x!==undefined);
            const sizes=compared.map(p=>p.geometry.height/p.geometry.h);
            const repeats=compared.length-new Set(compared.map(p=>p.digest)).size;
            return <><p>{compared.length} of {rows.length} frames available for technical comparison. {repeats>0?repeats+' duplicate prepared frame(s).':'No duplicate prepared frames found.'}
              {sizes.length>1&&Math.max(...sizes)-Math.min(...sizes)>.22?' Large change in subject height across prepared frames; inspect before approving.':''}</p>
              <div className="sequence-gallery">{compared.map((p,i)=><ArtworkThumbnail key={p.asset_id+':'+i} frame={{key:p.asset_id+':'+i,src:media(p.asset_id),title:'Prepared comparison '+(i+1),note:'Prepared artwork',alpha:false}}/>)}</div>
              <small>Technical checks cannot judge artistic or character consistency.</small></>;
          })()}
        </details>}
        <details className="seq-frames" open={!isSceneAssets&&!!sequence}>
          <summary className="frame-shelf-heading">
            <span className="frame-shelf-icon"><Images size={20} aria-hidden="true"/></span>
            <span className="frame-shelf-title"><strong>{isSceneAssets?'Advanced frame tools':'Frame details and versions'}</strong><small>{isSceneAssets?'Compare versions, inspect prompts, import artwork or refine individual frames.':'Inspect planned frames, generation prompts and saved versions.'}</small></span>
            <span className="chip">{rows.length} {rows.length===1?'frame':'frames'}</span><ChevronDown className="frame-chevron" size={18} aria-hidden="true"/>
          </summary>
          <div className="frame-shelf-content">
            {rows.length?<div className="frame-shelf-status" role="group" aria-label="Frame gallery status">
              <span>{approved} approved</span><span>{prepared} to review</span><span>{unprepared} to prepare</span><span>{missing} to generate</span>{outdated>0&&<span>{outdated} outdated</span>}
            </div>:<p className="frame-shelf-empty"><ImageIcon size={20} aria-hidden="true"/> No artwork frames in this selection. Choose a different scene, shot, or sequence.</p>}
          <div className="sequence-gallery frame-grid">{rows.map(row=>{
            const use=row.uses.find(u=>(!scene||u.sceneId===scene)&&(!shot||u.shotId===shot)&&(!sequence||u.sequenceId===sequence))!;
            const name=scopedShots.find(q=>q.id===use.shotId)?.sequences.find(s=>s.id===use.sequenceId)?.name??row.role;
            const older=history[row.fingerprint];
            const candidates=frameVersions(row,older?.items);
            const shown=row.candidates.find(c=>isApprovedVersion(row,c))??row.candidates.find(currentCandidate)??row.candidates[0],state=row.lifecycle.approved?'approved':row.candidates.length?'candidate':'missing';
            const preceding=row.visualContext&&use.frame>0?sheet.assets.find(f=>f.uses.some(u=>u.sequenceId===use.sequenceId&&u.shotId===use.shotId&&u.frame===use.frame-1)):undefined;
            const precedingCandidate=preceding?.candidates.find(c=>isApprovedVersion(preceding,c))??preceding?.candidates.find(currentCandidate);
            return <article key={row.fingerprint} id={'production-frame-'+row.fingerprint} tabIndex={-1} className={'frame-card is-'+state}>
              <div className={'frame-thumb'+(row.alpha?' checker':'')}>
                {shown?<button type="button" className="frame-open" aria-label={`View ${name} frame ${use.frame+1} full size`} onClick={()=>setViewing(row.fingerprint)}>
                  <img loading="lazy" src={media(shown.prepared?.asset_id??shown.id)} alt=""/><span className="frame-zoom"><Maximize2 size={14} aria-hidden="true"/></span>
                </button>:<span className="frame-placeholder"><ImageIcon size={28} aria-hidden="true"/><small>No artwork yet</small></span>}
                <span className="frame-n">Frame {use.frame+1}</span>
              </div>
              <div className="frame-info">
                <strong>{name}</strong>
                {row.visualContext?.state&&<p className="muted">{row.visualContext.stateIndex===0?'Opening':row.visualContext.stateIndex===row.visualContext.stateCount-1?'Final':'Intermediate'} · {row.visualContext.state}</p>}
                {row.visualContext?.preserve&&<small>Preserve: {row.visualContext.preserve}</small>}
                <div className="frame-tags">
                  <span className={'vi-pill '+(state==='approved'?'approved':state==='candidate'?'locked':'')}>{artworkStatusText(row.lifecycle)}</span>
                  {shown&&<small>{modelLabel(shown.model)}</small>}{shown?.visualReviewBasis&&<small>{reviewLabel(shown)}</small>}
                </div>
              </div>
              <div className="frame-actions">
                <button type="button" className={!shown?'primary':undefined} disabled={queueBusy||waitingKeys.has(row.fingerprint)||pendingImages.has(row.fingerprint)} onClick={()=>generate({...use,frame:use.frame},1,!!row.candidates.length)}><Wand2 size={15}/> {pendingImages.get(row.fingerprint)??'Generate '+(row.candidates.length?'new candidate':'this frame')}</button>
              </div>
              <details className="soft-details frame-drawer">
                <summary><span>Versions &amp; tools</span><span className="chip">{Math.max(row.candidateCount,candidates.length)} saved</span></summary>
                {row.referenceOutdated&&<p className="warn-text">Approve a current identity reference. Older artwork remains in history.</p>}
                {candidates.length?<div className="frame-version-grid" role="group" aria-label="Saved frame versions">
                  {candidates.map((c,i)=><div key={c.id} className={'frame-version-card'+(isApprovedVersion(row,c)?' is-current':'')}>
                    <button type="button" className={'frame-version'+(row.alpha?' checker':'')} aria-label={`View saved image ${i+1} of ${name} frame ${use.frame+1}`} onClick={()=>setViewing(row.fingerprint+':'+c.id)}>
                      <img loading="lazy" src={media(c.prepared?.asset_id??c.id)} alt=""/><span className="frame-zoom"><Maximize2 size={13} aria-hidden="true"/></span>
                    </button>
                    <div className="frame-version-copy">
                      <strong>{versionStatus(row,c)}</strong>
                      {c.meta&&<><small>{c.meta.checkpoint??modelLabel(c.model)}{c.meta.method?' · '+c.meta.method:''}</small>{Number.isInteger(c.meta.seed)&&<small>Seed {c.meta.seed}</small>}{c.meta.reference?.asset&&<small>Reference: {c.meta.reference.asset}</small>}{c.meta.flags?.map((f,i)=><small className="warn-text" key={i}>{f}</small>)}</>}
                      {c.meta?.textLayer?<small>Text added: {c.meta.textLayer.boxes.map(b=>'“'+b.text+'”').join(', ')}</small>:requiredText(row.compiler?.visibleText)&&<small className="warn-text">Must show “{requiredText(row.compiler?.visibleText)}”. Check the lettering before approval.</small>}
                      {!row.alpha&&!c.outdated&&!c.sourceOutdated&&!row.referenceOutdated&&<button type="button" disabled={busy||!!upload} onClick={()=>setLettering({fingerprint:row.fingerprint,source:c.meta?.textLayer?.source??c.id,boxes:c.meta?.textLayer?.boxes,wording:requiredText(row.compiler?.visibleText),title:`${name} frame ${use.frame+1}`})}>{c.meta?.textLayer?'Edit text':'Add text'}</button>}
                      {!c.outdated&&view==='Visuals'&&<AiAssessment saved={savedReviews} busy={reviewBusy} generateBusy={queueBusy} pending={pendingImages.get(row.fingerprint)} item={{key:'frame:'+row.fingerprint,kind:'frame',name:sheet?.shots.find(q=>q.id===use.shotId)?.title??name,resultId:c.id,frame:use.frame,asked:{direction:row.prompt??'',prompt:c.meta?.positive??'',negative:c.meta?.negative??''}}} inspector={(suggestion,done)=>suggestionInspector(use,suggestion,done)}/>}
                                            <RecordedGeneration meta={c.meta}/>
                      {c.outdated||c.sourceOutdated||row.referenceOutdated?<small className="warn-text">Outdated dependency. Kept for comparison; generate a current candidate.</small>:c.prepared?
                        isApprovedVersion(row,c)?<small>Currently used in the shot.</small>:<button type="button" disabled={busy} onClick={()=>void act('Approving frame version','/approve-frames',{fingerprint:row.fingerprint,candidateId:c.id})}>Use this version</button>:
                        <button type="button" disabled={busy} onClick={()=>void act('Preparing selected frame','/prepare',{fingerprint:row.fingerprint,candidateId:c.id})}>Prepare this candidate</button>}
                    </div>
                  </div>)}
                </div>:<p className="muted">No versions loaded. New artwork will appear here.</p>}
                {canLoadVersions(row)&&<button type="button" disabled={queueBusy} onClick={()=>void openVersionPicker(row,'Load earlier artwork versions')}>Load earlier artwork versions</button>}
                {candidates.length>1&&<CompareArtworkVersions row={row} candidates={candidates}/>}
                {row.visualContext&&preceding&&<details className="soft-details"><summary>Compare physical progression with preceding state</summary><div className="artwork-compare"><div className="form"><strong>Preceding state</strong><p>{preceding.visualContext?.state??'Earlier composition'}</p>{precedingCandidate?<ArtworkThumbnail frame={{key:precedingCandidate.id,src:media(precedingCandidate.prepared?.asset_id??precedingCandidate.id),title:'Preceding visual state',note:versionStatus(preceding,precedingCandidate),alpha:preceding.alpha}}/>:<small>No current preceding artwork.</small>}</div><div className="form"><strong>Current state</strong><p>{row.visualContext.state}</p>{shown?<ArtworkThumbnail frame={{key:shown.id,src:media(shown.prepared?.asset_id??shown.id),title:'Current visual state',note:versionStatus(row,shown),alpha:row.alpha}}/>:<small>No current artwork.</small>}</div></div><p className="muted">Inspect whether the required physical change is visible while unaffected details remain consistent. This comparison does not automatically accept either version.</p></details>}
                <details className="frame-advanced">
                  <summary>Prompt, import &amp; model</summary>
                  <div className="frame-prompt"><strong>Positive prompt</strong><p>{row.prompt}</p><strong>Negative prompt</strong><p>{row.negative||'None'}</p></div>
                  <ImagePromptInspector base={base} scope={{...use,...(model?{model}:{}),...(frameModels[row.fingerprint]?{models:{[row.fingerprint]:frameModels[row.fingerprint]}}:{})}} assets={assets.filter(a=>!!a.scene_id&&sceneIds.has(a.scene_id)&&['image/png','image/jpeg','image/webp'].includes(a.mime))} references={sheet.references} busy={queueBusy||pendingImages.has(row.fingerprint)} onGenerate={options=>generate({...use,...options},1,!!row.candidates.length)}/>
              <label>Import prepared PNG<input type="file" accept="image/png,.png" disabled={busy||!!upload} onChange={async e=>{
                const file=e.target.files?.[0];if(!file)return;
                setWork('Importing prepared frame');setError('');
                try{await uploadSequenceFrame(project.id,row.fingerprint,file,(done,total)=>setUpload({done,total}));await reload();refresh();setStatus('Frame imported as a candidate. Prepare and approve it before use.');}
                catch(e){setError((e as Error).message);}
                finally{setUpload(null);setWork('');}
              }}/></label>
              {row.role==='character'&&<details><summary>Generate with a pose guide</summary>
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
              <label className="frame-pick">Model for this frame<select aria-label={`Model for ${name} frame ${use.frame+1}`} value={frameModels[row.fingerprint]??''} onChange={e=>setFrameModel(row.fingerprint,e.target.value)}>
                <option value="">Same as above</option><option value="sdxl">Stable Diffusion XL</option><option value="animagine">Animagine XL</option></select></label>
              {Number.isInteger(row.candidates[0]?.meta?.seed)&&<button type="button" disabled={busy} onClick={()=>generate({...use,frame:use.frame,seed:row.candidates[0]?.meta?.seed},1,true)}>Reuse previous seed</button>}
                </details>
              </details>
            </article>;
          })}</div></div>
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

        <p className="muted">Frame timing follows your shot plan. Frame interpolation is not available.</p>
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
            {['dialogue','narration'].includes(a.kind)&&a.language==='English'&&<label>{a.kind==='narration'?'Project narration voice':'Voice for this character'}<select disabled={busy} value={a.voice} onChange={e=>void act('Saving local voice','/voice',{sequenceId:a.id,voice:e.target.value})}>
              {!sheet.voiceOptions?.some(v=>v.id===a.voice)&&<option value={a.voice}>Saved voice (not currently available)</option>}
              {sheet.voiceOptions?.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}
            </select></label>}
            {['dialogue','narration'].includes(a.kind)&&<div className="inline">
              <small>{a.engine? a.language+' · '+a.engine+' local speech': 'No local '+a.language+' voice configured. Import a recording.'}</small>
              {a.engine==='macOS system voice'&&<small>Local speech without phoneme timing. Captions use the measured audio duration.</small>}
              {a.engine&&a.hasAudio&&<button type="button" disabled={busy} onClick={()=>{
                setAsking({title:'Replace this cue with new local speech?',confirm:'Replace speech',lines:['The speech is made on this computer. No AI tokens are used.','The original recording is kept.'],
                  run:()=>void act('Regenerating local speech','/audio',{sequenceId:a.id,replaceSpeech:true})});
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
        <button className="primary" type="button" disabled={busy} onClick={()=>{setTab('Scene Preview');void act('Assembling preview','/preview',{all:!(scene||shot),sceneId:scene||undefined,shotId:shot||undefined,fps},true);}}>Generate motion preview</button>
      </>}
      {(reviewOnly||view==='Animation'&&(tab==='Scene Preview'||tab==='Review & Approval'))&&<>
        <button className="primary" type="button" disabled={busy||timelineDirty} onClick={()=>void act('Assembling preview','/preview',{composition:reviewOnly,all:!(scene||shot),sceneId:scene||undefined,shotId:shot||undefined,fps},true)}>Preview {shot?'selected shot':scene?'selected scene':'all scenes'}</button>
        {preview?.actionWarnings?.length&&<div role="alert" className="message">Some authored action states cannot be displayed at {preview.fps} fps. Adjust their timing or choose a supported frame rate before shot approval.</div>}
        {preview&&<details><summary>Read-only production timeline</summary><ol>{preview.shots.map(q=><li key={q.id}>
          <strong>{q.title}</strong> · {q.playStart.toFixed(2)}s–{q.playEnd.toFixed(2)}s
          {!!q.actionEvents?.length&&<ul aria-label="Action events">{q.actionEvents.map((event,i)=><li key={event.actionId+':'+event.atMs+':'+i}>{event.name} · {event.eventKind} · {(q.playStart+event.atMs/1000).toFixed(3)}s</li>)}</ul>}
          <ul>{[...q.layers.map(l=>({id:l.id,label:l.kind,start:l.start,end:l.end})),...q.audio.map((a,i)=>({id:'audio'+i,label:'audio',start:a.start,end:a.start+a.duration}))].map(t=><li key={t.id}>
            {t.label} · {(q.playStart+t.start).toFixed(2)}s–{(q.playStart+t.end).toFixed(2)}s
          </li>)}</ul></li>)}</ol></details>}
        {preview&&<SequencePlayer key={preview.shots.map(q=>q.id).join('-')} data={preview} format={project.format}/>}
        {(!reviewOnly&&tab==='Review & Approval')&&<button type="button" disabled={busy||!scopeReady.some(q=>q.ready&&!q.approved)||!!(scene||shot)&&scopeReady.some(q=>!q.ready)} onClick={()=>void act('Approving shot versions','/approve-shots',{
          sceneId:scene||undefined,shotId:shot||undefined,fps,expectedVersions:preview?.reviewVersions??
            Object.fromEntries(scopeReady.flatMap(s=>s.ready&&s.fingerprint?[[s.id,s.fingerprint]]:[])),
        })}>{shot?'Approve selected shot':scene?'Approve selected scene':'Approve all ready shots'}</button>}
        <ol className="seq-shots">{scopeReady.map(q=><li key={q.id}><strong>{scopedShots.find(s=>s.id===q.id)?.title}</strong> · <span className={'vi-pill '+(q.approved?'approved':q.ready?'locked':'')}>{q.approved?'Approved':q.ready?'Ready to review':q.reason}</span></li>)}</ol>
      </>}
    </>}
    {!sheet&&error&&<div className="form"><p role="alert" className="error">{error}</p><button type="button" disabled={!!work||!online} onClick={async()=>{setWork('Refreshing production plan');try{await reload();setError('');}catch(e){setError((e as Error).message);}finally{setWork('');}}}>Reload production plan</button>{work&&<Progress label={work}/>}</div>}
    {viewing&&(()=>{
      if(viewing.startsWith('gallery:')){
        const frames=shownAssets.map(({candidate:c,key,name,use,row})=>({key,src:media(showOriginal?c.id:c.prepared?.asset_id??c.id),originalSrc:media(c.id),preparedSrc:c.prepared?media(c.prepared.asset_id):undefined,title:`${name} · frame ${use.frame+1}`,note:versionStatus(row,c),alpha:c.alpha}));
        return <FrameViewer frames={frames} at={viewing} change={setViewing}/>;
      }
      const [fingerprint,version]=viewing.split(':');
      const row=rows.find(r=>r.fingerprint===fingerprint),picture=pictures.find(p=>p.key===fingerprint);
      const versions=version&&row?frameVersions(row,history[row.fingerprint]?.items).map((c,i)=>({
        key:fingerprint+':'+c.id,src:media(c.prepared?.asset_id??c.id),originalSrc:media(c.id),preparedSrc:c.prepared?media(c.prepared.asset_id):undefined,title:(picture?.title??'Frame')+' · saved image '+(i+1),note:versionStatus(row,c),alpha:row.alpha,
      })):pictures;
      return <FrameViewer frames={versions} at={viewing} change={setViewing}/>;
    })()}
    {lettering&&<TextOverlayDialog projectId={project.id} {...lettering} onCancel={()=>setLettering(null)}
      onSaved={()=>{setLettering(null);setStatus('Picture with text saved as a new version. Prepare and approve it before use.');void reload().then(refresh).catch(e=>setError(e.message));}}/>}
    {referenceInspect&&<ReferenceInspectDialog projectId={project.id} requirementIds={referenceInspect} onCancel={()=>setReferenceInspect(null)} onGenerate={inspectionId=>{setReferenceInspect(null);void act('Generating references','/projects/'+project.id+'/imagegen/batch',{inspectionId,confirm:true});}}/>}
    {inspecting&&<ReferenceInspectDialog projectId={project.id} requirementIds={inspecting.requirementIds} onCancel={()=>setInspecting(null)}
      onGenerate={inspectionId=>{const {params}=inspecting;setInspecting(null);void act('Generating references','/production-assets',{...params,inspectionId,confirm:true});}}/>}
    {asking&&<ComputeConfirmDialog title={asking.title} lines={asking.lines} confirm={asking.confirm} onCancel={()=>setAsking(null)} onConfirm={()=>{const run=asking.run;setAsking(null);run();}}/>}
  </section>;
}
