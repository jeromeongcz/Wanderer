import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import type {ReactNode} from 'react';
import {request} from './api.ts';
import {AiMark,ComputeConfirmDialog} from './ai-confirm.tsx';
import {ArtworkThumbnail} from './frame-viewer.tsx';
import {ReferenceInspectDialog} from './reference-inspect.tsx';
import {Progress} from './progress.tsx';
import {Popup} from './popup.tsx';
import type {Job} from '../shared/model.ts';

type Route={provider:string;model:string;reasoning:string};
type Check={asked:string;status:'met'|'partly'|'missed';seen:string};
type Review={verdict:'usable'|'redo';reasons:string[];prompt:string;negative:string;outdated:boolean;followedPrompt?:'yes'|'partly'|'no';summary?:string;checks?:Check[]};
export type ReviewItem={key:string;kind:'reference'|'frame';name:string;resultId:string|null;requirementId?:string;sceneId?:string;sceneTitle?:string;sceneNumber?:number;frame?:number;use?:Record<string,unknown>;asked?:{direction:string;prompt:string;negative:string};review:Review|null};
type Ask={scope:'all'|'scene'|'references'|'one';sceneId?:string;key?:string;count:number};

const waiting=(i:ReviewItem)=>!!i.resultId&&(!i.review||i.review.outdated);
function tally(items:ReviewItem[]){
  const of=(verdict:string)=>items.filter(i=>i.review&&!i.review.outdated&&i.review.verdict===verdict).length;
  const missing=items.filter(i=>!i.resultId).length;
  return `${of('usable')} usable, ${of('redo')} redo, ${items.filter(waiting).length} not reviewed${missing?`, ${missing} without a picture`:''}`;
}

const labelOf=(item:ReviewItem)=>(item.sceneNumber?`Scene ${item.sceneNumber} · `:'')+item.name+(item.kind==='frame'?` · frame ${(item.frame??0)+1}`:'');
const followedText={yes:['good','Followed the prompt'],partly:['neutral','Partly followed the prompt'],no:['bad','Did not follow the prompt']} as const;
const checkText={missed:['bad','Missing'],partly:['neutral','Partly'],met:['good','Done']} as const;
const order={missed:0,partly:1,met:2};

/** The saved review answers, in full, with the picture beside what was asked for. */
const targetOf=(item:{key:string;kind:string;requirementId?:string})=>item.kind==='reference'?item.requirementId!:item.key.slice('frame:'.length);

function ResultsDialog({title,items,blocked,pending,onRegenerate,onClose}:{title:string;items:ReviewItem[];blocked:boolean;pending:Map<string,string>;onRegenerate:(key:string)=>void;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  const sorted=[...items].sort((a,b)=>Number(a.review?.verdict==='usable')-Number(b.review?.verdict==='usable'));
  return <dialog ref={ref} className="artwork-results" aria-labelledby="artwork-results-title" onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="dialog-title"><h2 id="artwork-results-title">{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X/></button></div>
    <div className="artwork-results-body">{sorted.map(item=>{
      const review=item.review!,followed=review.followedPrompt&&followedText[review.followedPrompt];
      return <article key={item.key} aria-label={labelOf(item)}>
        <h3>{labelOf(item)}</h3>
        <p className="artwork-results-pills"><span className={'pill '+(review.verdict==='usable'?'good':'bad')}>{review.verdict==='usable'?'Usable':'Redo'}</span>
          {followed&&<span className={'pill '+followed[0]}>{followed[1]}</span>}{review.outdated&&<span className="pill neutral">Review outdated</span>}</p>
        <img src={'/api/assets/'+item.resultId} alt={labelOf(item)} loading="lazy"/>
        {review.summary?<p>{review.summary}</p>:<p className="muted">This review was made before detailed results. Use Review again for the point-by-point comparison.</p>}
        {!!review.checks?.length&&<><h4>Asked for and what the picture shows</h4><ul className="artwork-results-checks">{[...review.checks].sort((a,b)=>order[a.status]-order[b.status]).map((c,i)=>
          <li key={i}><span className={'pill '+checkText[c.status][0]}>{checkText[c.status][1]}</span><div><strong>{c.asked}</strong>{c.seen&&<span>{c.seen}</span>}</div></li>)}</ul></>}
        {!!review.reasons.length&&<><h4>Main problems</h4><ul>{review.reasons.map((r,i)=><li key={i}>{r}</li>)}</ul></>}
        {(item.asked?.direction||item.asked?.prompt)&&<details><summary>What was asked</summary>
          {item.asked.direction&&<p><b>Direction:</b> {item.asked.direction}</p>}
          {item.asked.prompt&&<p><b>Prompt used:</b> {item.asked.prompt}</p>}
          {item.asked.negative&&<p className="muted">Excluded: {item.asked.negative}</p>}</details>}
        {review.verdict==='redo'&&<details><summary>Suggested prompt</summary><p>{review.prompt}</p>{review.negative&&<p className="muted">Exclude: {review.negative}</p>}</details>}
        {review.verdict==='redo'&&<button type="button" className="regenerate-suggestion" disabled={blocked||pending.has(targetOf(item))} onClick={()=>onRegenerate(item.key)}>{pending.get(targetOf(item))??'Regenerate with suggestion'}</button>}
      </article>;
    })}</div>
  </dialog>;
}

/** The prompt check in its own window, with the title and close button always in view. */
function RegenerateDialog({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return createPortal(<dialog ref={ref} className="artwork-results regenerate-dialog" aria-label={'Regenerate '+title} onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="dialog-title"><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X/></button></div>
    <div className="artwork-results-body">{children}</div>
  </dialog>,document.body);
}

type Prompts=Record<string,{positive:string;negative?:string}>;
const fingerprintOf=(item:ReviewItem)=>item.key.slice('frame:'.length);
/** Every shot picture marked Redo, with its suggested prompt to check or change before remaking them all. */
function BatchRedoDialog({items,lines,blocked,onClose,onConfirm}:{items:ReviewItem[];lines:string[];blocked:boolean;onClose:()=>void;onConfirm:(prompts:Prompts)=>void}){
  const [prompts,setPrompts]=useState(()=>Object.fromEntries(items.map(i=>[fingerprintOf(i),{positive:i.review!.prompt,negative:i.review!.negative}])));
  const edit=(key:string,field:'positive'|'negative',value:string)=>setPrompts(old=>({...old,[key]:{...old[key]!,[field]:value}}));
  const complete=items.every(i=>prompts[fingerprintOf(i)]?.positive.trim());
  return <RegenerateDialog title={`Regenerate ${items.length} Redo ${items.length===1?'picture':'pictures'}`} onClose={onClose}>
    <ul className="ai-confirm-list">{lines.map(l=><li key={l}>{l}</li>)}</ul>
    {items.map(item=>{const key=fingerprintOf(item);return <fieldset className="form" key={key}><legend>{labelOf(item)}</legend>
      <label>Positive prompt<textarea rows={4} maxLength={4000} value={prompts[key]!.positive} onChange={e=>edit(key,'positive',e.target.value)}/></label>
      <label>Negative prompt<textarea rows={2} maxLength={4000} value={prompts[key]!.negative} onChange={e=>edit(key,'negative',e.target.value)}/></label></fieldset>;})}
    <button type="button" className="primary" disabled={blocked||!complete} onClick={()=>onConfirm(Object.fromEntries(items.map(i=>[fingerprintOf(i),prompts[fingerprintOf(i)]!] as const).map(([key,p])=>[key,{positive:p.positive,...(p.negative.trim()?{negative:p.negative}:{})}])))}>Confirm generation</button>
  </RegenerateDialog>;
}

const reviewConfirmLines=(count:number,route:Route)=>[`${count} ${count===1?'picture':'pictures'}, one request each, to ${route.provider} · ${route.model}.`,
  'Shot pictures are sent with up to three of their approved references.','This uses that service’s allowance. Pictures and approvals are not changed.'];

type Saved={route:Route|null;reviews:{key:string;resultId:string;review:Review}[]};
/** Saved shot reviews, shared by every picture card, refreshed while a review runs. */
export function useSavedReviews(projectId:string,jobs:Job[],enabled:boolean){
  const [data,setData]=useState<Saved|null>(null),[error,setError]=useState('');
  const job=jobs.filter(j=>j.project_id===projectId&&j.process==='review').sort((a,b)=>b.created-a.created)[0];
  useEffect(()=>{
    if(!enabled)return;
    let current=true;
    request<Saved>('/projects/'+projectId+'/artwork-review?saved=1')
      .then(value=>{if(current){setData(value);setError('');}}).catch(e=>{if(current)setError((e as Error).message);});
    return ()=>{current=false;};
  },[projectId,enabled,job?.id,job?.state,job?.done]);
  return {projectId,data,error,job,running:job?.state==='running'};
}

/** The AI review of one saved picture version, where the picture is. Nothing is sent without the confirmation. */
export function AiAssessment({saved,item,busy,generateBusy,pending,inspector,context}:{context?:ReactNode;saved:ReturnType<typeof useSavedReviews>;item:Omit<ReviewItem,'review'>&{resultId:string};busy:boolean;generateBusy:boolean;pending?:string;inspector:(suggestion:{positive:string;negative?:string},done:()=>void)=>ReactNode}){
  const [confirming,setConfirming]=useState(false),[viewing,setViewing]=useState(false),[regenerate,setRegenerate]=useState(false);
  const [error,setError]=useState(''),[starting,setStarting]=useState(false),[showAi,setShowAi]=useState(false);
  const route=saved.data?.route??null;
  const review=saved.data?.reviews.find(r=>r.key===item.key&&r.resultId===item.resultId)?.review??null;
  const followed=review?.followedPrompt&&followedText[review.followedPrompt];
  const blocked=busy||saved.running,regenerateBlocked=generateBusy||!!pending;
  async function send(){
    setConfirming(false);setStarting(true);setError('');
    try{await request('/projects/'+saved.projectId+'/artwork-review',{scope:'one',key:item.key,resultId:item.resultId,route,confirm:true});}
    catch(e){setError((e as Error).message);}finally{setStarting(false);}
  }
  return <section className="ai-assessment" aria-label={'AI review of '+labelOf({...item,review})}>
    <button type="button" className="popup-toggle" aria-haspopup="dialog" onClick={()=>setShowAi(true)}>AI review <span className={'pill '+(!review?'neutral':review.verdict==='usable'?'good':'bad')}>{!review?'Not reviewed':review.verdict==='usable'?'Usable':'Redo'}</span></button>
    {showAi&&<Popup title={'AI review · '+labelOf({...item,review})} onClose={()=>setShowAi(false)} className="ai-popup">
    <div className="ai-assessment-body">
    {context}
    {followed&&<p className="artwork-results-pills"><span className={'pill '+followed[0]}>{followed[1]}</span></p>}
    {review&&(review.summary?<p>{review.summary}</p>:!!review.reasons.length&&<ul>{review.reasons.map((r,i)=><li key={i}>{r}</li>)}</ul>)}
    {review?.verdict==='redo'&&<button type="button" className="regenerate-suggestion" disabled={regenerateBlocked} aria-haspopup="dialog" onClick={()=>{setShowAi(false);setRegenerate(true);}}>{pending??'Regenerate with suggestion'}</button>}
    <div className="inline">
      {review&&<button type="button" onClick={()=>{setShowAi(false);setViewing(true);}}>View result</button>}
      <button type="button" disabled={blocked||starting||!route} onClick={()=>setConfirming(true)}><AiMark/>{review?'Re-review':'Review with AI'}</button>
    </div>
    {saved.data&&!route&&<small className="muted">Choose a default AI or a Quality review override in AI settings first.</small>}
    {saved.running&&<small className="muted" role="status">{saved.job!.stage}</small>}
    {!saved.running&&saved.job&&saved.job.state!=='completed'&&saved.job.detail&&<small className="warn-text">{saved.job.detail}</small>}
    {(error||saved.error)&&<p role="alert" className="error">{error||saved.error}</p>}
    </div>
    </Popup>}
    {regenerate&&review?.verdict==='redo'&&<RegenerateDialog title={labelOf({...item,review})} onClose={()=>setRegenerate(false)}>
      {inspector({positive:review.prompt,...(review.negative?{negative:review.negative}:{})},()=>setRegenerate(false))}</RegenerateDialog>}
    {viewing&&review&&createPortal(<ResultsDialog title="Review result" items={[{...item,review}]} blocked={regenerateBlocked} pending={new Map(pending?[[targetOf(item),pending]]:[])} onClose={()=>setViewing(false)}
      onRegenerate={()=>{setViewing(false);setRegenerate(true);}}/>,document.body)}
    {confirming&&route&&createPortal(<ComputeConfirmDialog ai title="Send this picture for review?" confirm="Send for review" lines={reviewConfirmLines(1,route)} onCancel={()=>setConfirming(false)} onConfirm={()=>void send()}/>,document.body)}
  </section>;
}

/** AI advice on generated pictures. Approval and generation stay with the user. */
export function ArtworkReview({projectId,scene,jobs,busy,generateBusy,pending,version,batchLines,onBatchRedo,frameInspector,toolbarOnly=false,only,inline=false,labels=true}:{projectId:string;scene:string;jobs:Job[];busy:boolean;generateBusy:boolean;pending:Map<string,string>;version:unknown;batchLines:(count:number)=>string[];onBatchRedo:(prompts:Prompts)=>void;toolbarOnly?:boolean;only?:'frames'|'references';inline?:boolean;labels?:boolean;frameInspector:(item:ReviewItem,suggestion:{positive:string;negative?:string},done:()=>void)=>ReactNode}){
  const [data,setData]=useState<{route:Route|null;items:ReviewItem[]}|null>(null);
  const [error,setError]=useState(''),[asking,setAsking]=useState<Ask|null>(null),[starting,setStarting]=useState(false);
  // Scene Assets shows these buttons inline in its batch row, so the row labels and the checkbox are left out there.
  const bare=inline&&only==='frames';
  const showLabels=labels&&!bare;
  const [onlyRedo,setOnlyRedo]=useState(false),[regenerate,setRegenerate]=useState(''),[viewing,setViewing]=useState('');
  const [batch,setBatch]=useState<''|'artworks'|'references'>('');
  const job=jobs.filter(j=>j.project_id===projectId&&j.process==='review').sort((a,b)=>b.created-a.created)[0];
  const running=job?.state==='running';
  useEffect(()=>{
    let current=true;
    request<{route:Route|null;items:ReviewItem[]}>('/projects/'+projectId+'/artwork-review')
      .then(value=>{if(current){setData(value);setError('');}}).catch(e=>{if(current)setError((e as Error).message);});
    return ()=>{current=false;};
  },[projectId,running?null:version,job?.id,job?.state,job?.done]);

  async function send(ask:Ask){
    setAsking(null);setStarting(true);setError('');
    try{await request('/projects/'+projectId+'/artwork-review',{scope:ask.scope,sceneId:ask.sceneId,key:ask.key,route:data?.route,confirm:true});}
    catch(e){setError((e as Error).message);}finally{setStarting(false);}
  }
  if(!data)return error?<p role="alert" className="error">{error}</p>:<Progress label="Reading the generated pictures"/>;

  const references=scene?[]:data.items.filter(i=>i.kind==='reference');
  const frames=data.items.filter(i=>i.kind==='frame'&&(!scene||i.sceneId===scene));
  const shown=[...references,...frames];
  const groups:[string,string,ReviewItem[]][]=[...(references.length?[['references','References',references] as [string,string,ReviewItem[]]]:[]),
    ...[...new Set(frames.map(f=>f.sceneId!))].map(id=>{const own=frames.filter(f=>f.sceneId===id);return [id,`Scene ${own[0]!.sceneNumber}: ${own[0]!.sceneTitle}`,own] as [string,string,ReviewItem[]];})];
  const reviewed=shown.filter(i=>i.review);
  const redoing=(i:ReviewItem)=>!!i.review&&!i.review.outdated&&i.review.verdict==='redo';
  // Pictures already generating or waiting are left out of a batch.
  const redoArtwork=frames.filter(i=>redoing(i)&&!pending.has(targetOf(i))),redoReferences=references.filter(i=>redoing(i)&&!pending.has(targetOf(i)));
  const redoPrompts=Object.fromEntries(redoReferences.map(i=>[i.requirementId!,{positive:i.review!.prompt,...(i.review!.negative?{negative:i.review!.negative}:{})}]));
  const reviewedArtwork=reviewed.filter(i=>i.kind==='frame'),reviewedReferences=reviewed.filter(i=>i.kind==='reference');
  const viewed=viewing==='artworks'?reviewedArtwork:viewing==='references'?reviewedReferences:reviewed.filter(i=>i.key===viewing);
  // From the results popup: swap it for that picture's prompt check.
  const openRegenerate=(key:string)=>{setViewing('');setRegenerate(key);};
  const idle=!busy&&!running&&!starting&&!!data.route;
  const button=(label:string,ask:Ask,primary=false)=><button type="button" className={primary?'primary':''} disabled={!idle||!ask.count} onClick={()=>setAsking(ask)}><AiMark/>{label} ({ask.count})</button>;

  return <section className={inline?'artwork-review artwork-review-inline':!labels?'artwork-review artwork-review-row':toolbarOnly?'artwork-review artwork-review-bars':'artwork-review'} aria-label="AI review">
    {!toolbarOnly&&<div><h3>Review Artworks</h3>
      <p className="muted">AI says which pictures are usable and why. It never approves, discards or generates anything.</p>
      <p className="muted">{data.route?`Quality review uses ${data.route.provider} · ${data.route.model}.`:'Choose a default AI or a Quality review override in AI settings first.'}</p>
      <p><strong>{tally(shown)}</strong></p></div>}
    <div className="artwork-review-bar" role="group" aria-label="Review">
      {showLabels&&<span className="artwork-review-bar-label">Review</span>}
      {only!=='references'&&(scene?button('Review this scene',{scope:'scene',sceneId:scene,count:frames.filter(waiting).length},true)
        :button('Review all artworks',{scope:'all',count:shown.filter(waiting).length},true))}
      {only!=='frames'&&!scene&&button('Review references',{scope:'references',count:references.filter(waiting).length})}
      {!bare&&<label className="checkline"><input type="checkbox" checked={onlyRedo} onChange={e=>setOnlyRedo(e.target.checked)}/>Show only Redo</label>}
    </div>
    <div className="artwork-review-bar" role="group" aria-label="Results">
      {showLabels&&<span className="artwork-review-bar-label">Results</span>}
      {only!=='references'&&<button type="button" disabled={!reviewedArtwork.length} onClick={()=>setViewing('artworks')}>View artwork results ({reviewedArtwork.length})</button>}
      {only!=='frames'&&!scene&&<button type="button" disabled={!reviewedReferences.length} onClick={()=>setViewing('references')}>Review References ({reviewedReferences.length})</button>}
    </div>
    <div className="artwork-review-bar" role="group" aria-label="Regenerate Redo">
      {showLabels&&<span className="artwork-review-bar-label">Redo</span>}
      {only!=='references'&&<button type="button" className="regenerate-suggestion" disabled={generateBusy||!redoArtwork.length} aria-haspopup="dialog" onClick={()=>setBatch('artworks')}>Regenerate Redo artwork ({redoArtwork.length})</button>}
      {only!=='frames'&&!scene&&<button type="button" className="regenerate-suggestion" disabled={generateBusy||!redoReferences.length} aria-haspopup="dialog" onClick={()=>setBatch('references')}>Regenerate Redo references ({redoReferences.length})</button>}
    </div>
    {running&&<Progress label={job.stage} done={job.done??undefined} total={job.total??undefined}/>}
    {running&&<button type="button" onClick={()=>void request('/jobs/'+job.id+'/cancel',{}).catch(e=>setError((e as Error).message))}>Cancel review</button>}
    {!running&&job&&job.state!=='completed'&&job.detail&&<p className="warn-text" role="status">{job.detail}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {!toolbarOnly&&groups.map(([id,title,items])=>{
      const visible=items.filter(i=>!onlyRedo||i.review?.verdict==='redo');
      return <section key={id} aria-label={title}><h4>{title}</h4><small className="muted">{tally(items)}</small>
        {!visible.length&&<p className="muted">Nothing to redo here.</p>}
        <div className="artwork-review-grid">{visible.map(item=>{
          const review=item.review,label=item.name+(item.kind==='frame'?` · frame ${(item.frame??0)+1}`:'');
          const state=!item.resultId?['neutral','No picture yet']:!review?['neutral','Not reviewed']:review.outdated?['neutral','Review outdated']:review.verdict==='usable'?['good','Usable']:['bad','Redo'];
          return <article key={item.key} className={item.resultId?undefined:'is-empty'}>
            {item.resultId&&<ArtworkThumbnail frame={{key:item.resultId,src:'/api/assets/'+item.resultId,title:label,note:state[1]!,alpha:false}}/>}
            {!item.resultId&&<div className="artwork-review-empty">No picture yet</div>}
            <div className="artwork-review-name"><strong>{label}</strong>{item.resultId&&<span className={'pill '+state[0]}>{state[1]}</span>}</div>
            {!!review?.reasons.length&&<ul>{review.reasons.map((r,i)=><li key={i}>{r}</li>)}</ul>}
            {review?.verdict==='redo'&&<details><summary>Suggested prompt</summary><p>{review.prompt}</p>{review.negative&&<p className="muted">Exclude: {review.negative}</p>}</details>}
            <div className="artwork-review-actions">
            {review?.verdict==='redo'&&<button type="button" className="regenerate-suggestion" disabled={generateBusy||pending.has(targetOf(item))} aria-haspopup="dialog" onClick={()=>setRegenerate(item.key)}>{pending.get(targetOf(item))??'Regenerate with suggestion'}</button>}
              {item.resultId&&<button type="button" disabled={!idle} onClick={()=>setAsking({scope:'one',key:item.key,count:1})}><AiMark/>{review?'Review again':'Review'}</button>}
              {review&&<button type="button" onClick={()=>setViewing(item.key)}>View result</button>}
            </div>
            {regenerate===item.key&&review&&item.kind==='frame'&&<RegenerateDialog title={label} onClose={()=>setRegenerate('')}>
              {frameInspector(item,{positive:review.prompt,...(review.negative?{negative:review.negative}:{})},()=>setRegenerate(''))}</RegenerateDialog>}
            {regenerate===item.key&&review&&item.kind==='reference'&&<ReferenceInspectDialog projectId={projectId} requirementIds={[item.requirementId!]}
              corrections={{[item.requirementId!]:{positive:review.prompt,...(review.negative?{negative:review.negative}:{})}}} onCancel={()=>setRegenerate('')}
              onGenerate={inspectionId=>{setRegenerate('');void request('/projects/'+projectId+'/imagegen/batch',{inspectionId}).catch(e=>setError((e as Error).message));}}/>}
          </article>;
        })}</div></section>;
    })}
    {batch==='artworks'&&!!redoArtwork.length&&<BatchRedoDialog items={redoArtwork} lines={batchLines(redoArtwork.length)} blocked={generateBusy} onClose={()=>setBatch('')}
      onConfirm={prompts=>{setBatch('');onBatchRedo(prompts);}}/>}
    {batch==='references'&&!!redoReferences.length&&<ReferenceInspectDialog projectId={projectId} requirementIds={redoReferences.map(i=>i.requirementId!)} corrections={redoPrompts} onCancel={()=>setBatch('')}
      onGenerate={inspectionId=>{setBatch('');void request('/projects/'+projectId+'/imagegen/batch',{inspectionId,confirm:true}).catch(e=>setError((e as Error).message));}}/>}
    {viewing&&!!viewed.length&&<ResultsDialog title={viewing==='artworks'?'Review Artwork Result':viewing==='references'?'Review References Result':'Review result'} items={viewed} blocked={generateBusy} pending={pending} onRegenerate={openRegenerate} onClose={()=>setViewing('')}/>}
    {asking&&data.route&&<ComputeConfirmDialog ai title="Send pictures for review?" confirm="Send for review" onCancel={()=>setAsking(null)} onConfirm={()=>void send(asking)}
      lines={reviewConfirmLines(asking.count,data.route)}/>}
  </section>;
}
