import {useEffect,useState} from 'react';
import {request,uploadLibraryImage} from './api.ts';
import {Progress} from './progress.tsx';
import {AssetsNeededPanel} from './assets-needed.tsx';
import type {VisualAnalysis,VisualRequirement} from '../shared/visual-production.ts';
import type {BatchPlan,ImageGenRequirement,ImageGenResult,ImageGenSettings,Job,LibraryEntry,Project,Scene} from '../shared/model.ts';

const msg=(e:unknown)=>e instanceof Error?e.message:'Visual production action failed.';
const src=(a:LibraryEntry)=>'/api/assets/'+a.asset_id;
const filters=['All Assets','Characters','Environments','Objects & Props','Foreground Elements','Reference Images','Pose Variations','Expression Variations','Clothing Variations','Animation Assets','Missing','Reusable','Outdated','Approved'];
const known=['background','character','object','foreground','pose','expression','clothing','other'];
const hasFilter=(r:VisualRequirement,f:string)=>f==='All Assets'||f==='Characters'&&r.category==='character'||f==='Environments'&&r.category==='background'||
  f==='Objects & Props'&&r.category==='object'||f==='Foreground Elements'&&r.category==='foreground'||f==='Reference Images'&&r.category==='reference'||
  f==='Pose Variations'&&r.category==='pose'||f==='Expression Variations'&&r.category==='expression'||f==='Clothing Variations'&&r.category==='clothing'||
  f==='Animation Assets'&&['mask','depth map','segment','rig','pose','expression'].includes(r.category)||
  f==='Missing'&&!r.assignedId&&['Required','Variation'].includes(r.status)||f==='Approved'&&(!!r.assignedId||r.status==='Existing')||r.status===f;

type ImageState={settings:ImageGenSettings;results:ImageGenResult[];requirements:ImageGenRequirement[]};
export function useVisualAnalysis(projectId:string,enabled:boolean,dependency:string){
  const [analysis,setAnalysis]=useState<VisualAnalysis|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [epoch,reload]=useState(0);
  useEffect(()=>{
    if(!enabled)return;
    let live=true;setBusy(true);setError('');
    request<VisualAnalysis>('/projects/'+projectId+'/visual-production').then(x=>{if(live)setAnalysis(x);})
      .catch(e=>{if(live)setError(msg(e));}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[projectId,enabled,dependency,epoch]);
  return {analysis,setAnalysis,busy,error,reload:()=>reload(n=>n+1)};
}
export function ProductionAssets({project,scene,shot,scenes,library,imagegen,jobs,analysis,setAnalysis,refresh}:{
  project:Project;scene:Scene;shot:string;scenes:Scene[];library:LibraryEntry[];imagegen:ImageState;jobs:Job[];analysis:VisualAnalysis|null;
  setAnalysis:(a:VisualAnalysis)=>void;refresh:()=>void;
}){
  const [filter,setFilter]=useState('All Assets'),[scope,setScope]=useState('shot'),[picked,setPicked]=useState<string[]>([]);
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [assign,setAssign]=useState<Record<string,string>>({}),[confirm,setConfirm]=useState<{input:Record<string,unknown>;plan:BatchPlan}|null>(null);
  const path='/projects/'+project.id+'/visual-production';
  const rows=(analysis?.rows??[]).filter(r=>hasFilter(r,filter)&&(scope==='all'||!r.uses.length||r.uses.some(x=>x.sceneId===scene.id&&(shot==='scene'||x.shotId===shot))));
  const supported=(r:VisualRequirement)=>known.includes(r.category)&&!r.assignedId&&!['Existing','Unsupported'].includes(r.status);
  const run=async(label:string,task:()=>Promise<void>)=>{
    setBusy(label);setError('');setMessage('');
    try{await task();}catch(e){setError(msg(e));}
    finally{setBusy('');refresh();}
  };
  const queue=(keys:string[])=>void run('Preparing local generation',async()=>{
    const next=await request<{ids:string[];analysis:VisualAnalysis}>(path,{op:'sync',keys});setAnalysis(next.analysis);
    if(!next.ids.length){setMessage('Nothing new to generate. Compatible files were kept.');return;}
    if(next.ids.length>40)throw Error('Select up to 40 requirements at once.');
    const input={scope:'selected',requirementIds:next.ids,count:1};
    const plan=await request<BatchPlan>(`/projects/${project.id}/imagegen/plan`,input);
    setConfirm({input,plan});
  });
  const candidates=library.filter(l=>l.approved!=null&&l.mime.startsWith('image/')&&!analysis?.library[l.id]?.archived&&(!analysis?.library[l.id]?.projectId||analysis.library[l.id]?.projectId===project.id));
  return <section className="panel form" aria-label="Assets Needed">
    <div className="line"><h2>Assets Needed</h2><span>{analysis?.status.completed??0} of {analysis?.status.total??0} source assets ready</span></div>
    <p className="muted">Calculated from the approved Creative Studio plan. Existing compatible assets are kept. Matching is based on references and metadata, not an AI likeness check.</p>
    <div className="inline"><label>Asset filter<select value={filter} onChange={e=>setFilter(e.target.value)}>{filters.map(f=><option key={f}>{f}</option>)}</select></label>
      <label>Scope<select value={scope} onChange={e=>setScope(e.target.value)}><option value="shot">Selected scene or shot</option><option value="all">All project assets</option></select></label>
      <button disabled={!!busy||!analysis?.approved} onClick={()=>void run('Analyzing approved plan',async()=>{setAnalysis(await request<VisualAnalysis>(path));setMessage('Requirements recalculated locally.');})}>Analyze Requirements</button>
      <button disabled={!!busy||!analysis?.approved} onClick={()=>void run('Matching library references',async()=>{setAnalysis(await request<VisualAnalysis>(path));setMessage('Review suggested matches, then confirm assignments.');})}>Match Existing Assets</button>
      <button disabled={!!busy||!analysis?.approved} onClick={()=>void run('Refreshing requirements',async()=>{setAnalysis(await request<VisualAnalysis>(path));setMessage('Requirements updated.');})}>Refresh Requirements</button>
      <button disabled={!!busy||!rows.some(r=>supported(r)&&picked.includes(r.key))} onClick={()=>queue(rows.filter(r=>supported(r)&&picked.includes(r.key)).map(r=>r.key))}>Generate Selected</button>
      <button disabled={!!busy||!(analysis?.rows.some(supported))} onClick={()=>queue(analysis?.rows.filter(supported).map(r=>r.key)??[])}>Generate All Missing</button>
    </div>
    {busy&&<Progress label={busy}/>}
    {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {confirm&&<div className="message" role="group" aria-label="Confirm image generation"><p>{confirm.plan.images} images on this computer · {confirm.plan.estimateSeconds?Math.ceil(confirm.plan.estimateSeconds/60)+' min estimated': 'No measured estimate yet'} · no LLM calls.</p>
      <button disabled={!!busy} onClick={()=>{const current=confirm;setConfirm(null);void run('Starting ComfyUI batch',async()=>{await request(`/projects/${project.id}/imagegen/batch`,{...current.input,confirm:true});setMessage('Generation started. Check Jobs for progress.');});}}>Confirm local batch</button>
      <button onClick={()=>setConfirm(null)}>Not now</button></div>}
    <ul className="v2-assets">{rows.map(r=><li className="panel v2-asset" key={r.key}>
      <div className="line"><strong>{r.title}</strong><span className="tag">{r.status}</span></div>
      <small>{r.category} · {r.uses.length} shot{r.uses.length===1?'':'s'} · {r.assignedId?'asset approved':r.status==='Existing'?'existing':'needs review'}</small>
      <p>{r.reason}{r.estimatedSeconds&&!r.assignedId&&r.status!=='Existing'?' Approx. 3 min per Draft on M1 (fallback).':''}</p>
      {r.failure&&<p className="error">{r.failure}</p>}
      <details className="soft-details"><summary>View Dependencies</summary>
        <ul>{r.uses.map(u=><li key={u.sceneId+u.shotId}>{scenes.find(s=>s.id===u.sceneId)?.title??'Scene'} · shot {u.shotId}</li>)}</ul>
        {r.identityId&&<small>Identity: {r.identityId}</small>}
      </details>
      {supported(r)&&<label className="checkline"><input type="checkbox" checked={picked.includes(r.key)} onChange={e=>setPicked(v=>e.target.checked?[...v,r.key]:v.filter(x=>x!==r.key))}/> Select {r.title}</label>}
      {r.category!=='reference'&&<div className="inline"><label>Library image for {r.title}<select value={assign[r.key]??''} onChange={e=>setAssign(a=>({...a,[r.key]:e.target.value}))}>
        <option value="">Choose approved asset</option>{candidates.map(l=><option key={l.id} value={l.id}>{l.title}{r.compatible.includes(l.id)?' · suggested match':''}</option>)}</select></label>
        <button disabled={!!busy||!assign[r.key]} onClick={()=>void run('Assigning library asset',async()=>{setAnalysis(await request(path,{op:'assign',key:r.key,libraryId:assign[r.key]}));setMessage('Asset assigned to this production requirement.');})}>Assign Existing Asset</button>
        {r.failure&&supported(r)&&<button disabled={!!busy} onClick={()=>queue([r.key])}>Retry failed requirement</button>}</div>}
    </li>)}</ul>
    {!rows.length&&<p className="muted">No requirements in this view.</p>}
    <details className="soft-details"><summary>Generation candidates and manual asset list</summary>
      <AssetsNeededPanel projectId={project.id} scenes={scenes} scene={scene} settings={imagegen.settings} requirements={imagegen.requirements}
        results={imagegen.results} jobs={jobs} library={library} refresh={refresh} setFeedback={setMessage} setError={setError}/>
    </details>
  </section>;
}
export function LibraryV2({project,scene,library,resultRows,analysis,refresh,pickRefine,pickBuild}:{
  project:Project;scene:Scene;library:LibraryEntry[];resultRows:ImageGenResult[];analysis:VisualAnalysis|null;refresh:()=>void;
  pickRefine:(id:string)=>void;pickBuild:(id:string)=>void;
}){
  const [filter,setFilter]=useState(''),[query,setQuery]=useState(''),[scope,setScope]=useState('all'),[selected,setSelected]=useState('');
  const [draft,setDraft]=useState({title:'',license:'',identityId:'',project:false}),[busy,setBusy]=useState(''),[err,setErr]=useState(''),[confirm,setConfirm]=useState(false),[compare,setCompare]=useState('');
  const [importing,setImporting]=useState(false),[rights,setRights]=useState(''),[importRole,setImportRole]=useState('Background'),[received,setReceived]=useState<{done:number;total:number}|null>(null);
  const active=library.find(x=>x.id===selected),m=active&&analysis?.library[active.id];
  const versions=active?library.filter(x=>x.id===active.parent_id||x.parent_id===active.id):[];
  const c=library.find(x=>x.id===compare);
  const meta=active&&resultRows.find(x=>x.id===active.asset_id)?.meta;
  const shown=library.filter(x=>x.mime.startsWith('image/')&&(!filter||x.role===filter)&&
    (scope==='archived'?!!analysis?.library[x.id]?.archived:!analysis?.library[x.id]?.archived)&&
    (!analysis?.library[x.id]?.projectId||analysis.library[x.id]?.projectId===project.id)&&
    (scope!=='project'||analysis?.library[x.id]?.projectId===project.id)&&(scope!=='global'||!analysis?.library[x.id]?.projectId)&&
    (x.title+' '+x.tags.join(' ')).toLowerCase().includes(query.trim().toLowerCase()));
  function choose(x:LibraryEntry){const v=analysis?.library[x.id];setSelected(x.id);setDraft({title:x.title,license:x.license,identityId:v?.identityId??'',project:!!v?.projectId});setCompare('');setConfirm(false);}
  async function run(label:string,task:()=>Promise<unknown>){setBusy(label);setErr('');try{await task();refresh();}catch(e){setErr(msg(e));}finally{setBusy('');}}
  const save=(op:string)=>active&&void run('Saving asset metadata',()=>request('/library/'+active.id+'/visual-metadata',{op,version:m?.version??0,
    title:draft.title,license:draft.license,identityId:draft.identityId||null,projectId:draft.project?project.id:null}));
  return <section className="panel form" aria-label="Visual asset library"><div className="line"><h2>Asset Library</h2><button onClick={()=>setImporting(v=>!v)}>Import Asset</button></div>
    {importing&&<fieldset className="form" disabled={!!busy}><legend>Import a new project library draft</legend>
      <label>Import role<select value={importRole} onChange={e=>setImportRole(e.target.value)}>{['Background','Character','Object','Foreground layer','Reference sheet','Action sheet','Expression sheet','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Import rights note<input value={rights} maxLength={200} onChange={e=>setRights(e.target.value)}/></label>
      <label>Choose image file<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!rights.trim()} onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(!file)return;
        void run('Importing project library image',()=>uploadLibraryImage(scene.id,file,importRole,rights.trim(),(done,total)=>setReceived({done,total}))
          .then(()=>setImporting(false)).finally(()=>setReceived(null)));
      }}/></label></fieldset>}
    <div className="inline"><label>Search asset library<input value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>Library category<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All visual roles</option>{['Background','Character','Object','Foreground layer','Reference sheet','Action sheet','Expression sheet','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Library scope<select value={scope} onChange={e=>setScope(e.target.value)}><option value="all">Project and global assets</option><option value="project">Project Assets</option><option value="global">Global Assets</option><option value="archived">Archived</option></select></label></div>
    {busy&&<Progress label={busy} done={received?.done} total={received?.total}/>}
    {err&&<p className="error" role="alert">{err}</p>}
    <div className="cards">{shown.slice(0,60).map(x=><button className="v2-asset panel" key={x.id} aria-pressed={x.id===selected} onClick={()=>choose(x)}>
      <img src={src(x)} alt="" loading="lazy"/><strong>{x.title}</strong><small>{x.role} · {x.approved?'approved':'draft'}</small></button>)}</div>
    {shown.length>60&&<small>Showing the first 60 matches. Search to narrow the library.</small>}
    {active&&<div className="panel form"><h3>{active.title}</h3>
      <small>Stable ID {active.id} · {active.role} · {new Date(active.created).toLocaleString()} · {m?.locked?'locked':'unlocked'}</small>
      {meta&&<details className="soft-details"><summary>Generation metadata</summary>
        <p>{meta.label} · {meta.width}×{meta.height} · {meta.alpha?'has alpha':'opaque'} · seed {meta.seed} · {meta.steps} steps · CFG {meta.cfg} · {meta.sampler}/{meta.scheduler}</p>
        <p>Positive prompt: {meta.positive}</p><p>Negative prompt: {meta.negative}</p></details>}
      <fieldset disabled={!!busy||!!m?.locked} className="form"><legend>Edit Metadata</legend>
        <label>Asset name<input value={draft.title} maxLength={100} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>Rights note<input value={draft.license} maxLength={200} onChange={e=>setDraft({...draft,license:e.target.value})}/></label>
        <label>Associated identity<select value={draft.identityId} onChange={e=>setDraft({...draft,identityId:e.target.value})}><option value="">None</option>
          {analysis?.identities.map(i=><option value={i.id} key={i.id}>{i.name}</option>)}</select></label>
        <label className="checkline"><input type="checkbox" checked={draft.project} onChange={e=>setDraft({...draft,project:e.target.checked})}/> Project-only asset</label>
        <button type="button" onClick={()=>save('save')}>Save Metadata</button></fieldset>
      <div className="inline"><button disabled={!!busy} onClick={()=>save(m?.locked?'unlock':'lock')}>{m?.locked?'Unlock':'Lock'}</button>
        {!active.approved&&<button disabled={!!busy||!!m?.archived} onClick={()=>void run('Approving image',()=>request('/library/'+active.id+'/approve',{}))}>Approve</button>}
        <button disabled={!!m?.archived} onClick={()=>pickRefine(active.id)}>Refine as New Version</button>
        <button disabled={!active.approved||!!m?.archived} onClick={()=>pickBuild(active.id)}>Assign to Scene or Shot</button>
        {m?.archived?<button disabled={!!busy||!!m?.locked} onClick={()=>save('restore')}>Restore archived asset</button>:
          <button disabled={!!busy||!!m?.locked} onClick={()=>setConfirm(true)}>Archive</button>}
        {!!active.approved&&!m?.archived&&<button disabled={!!busy} onClick={()=>void run('Assigning to legacy scene',()=>request('/scenes/'+scene.id+'/artwork/attach',{id:active.id}))}>Use in legacy scene</button>}</div>
      {confirm&&<div className="message">Archive this library entry without deleting its media? <button onClick={()=>{setConfirm(false);save('archive');}}>Confirm archive</button><button onClick={()=>setConfirm(false)}>Keep</button></div>}
      {!!versions.length&&<label>Compare versions<select value={compare} onChange={e=>setCompare(e.target.value)}><option value="">Choose prior or derived version</option>{versions.map(v=><option key={v.id} value={v.id}>{v.title}</option>)}</select></label>}
      {c&&<div className="v2-comparison"><img src={src(active)} alt={'Current '+active.title}/><img src={src(c)} alt={'Compare '+c.title}/></div>}
    </div>}
  </section>;
}

type Refine={brightness:number;contrast:number;saturation:number;size:number|null;crop:{x:number;y:number;width:number;height:number}|null;matte:boolean};
const initialRefine:Refine={brightness:1,contrast:1,saturation:1,size:null,crop:null,matte:false};
export function RefineV2({scene,library,preferred,jobs,refresh}:{scene:Scene;library:LibraryEntry[];preferred:string;jobs:Job[];refresh:()=>void}){
  const [id,setId]=useState(''),[doc,setDoc]=useState(initialRefine),[before,setBefore]=useState<Refine[]>([]),[after,setAfter]=useState<Refine[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[title,setTitle]=useState(''),[jobId,setJobId]=useState('');
  useEffect(()=>{if(preferred)setId(preferred);},[preferred]);
  const item=library.find(x=>x.id===id),versions=item?library.filter(l=>l.parent_id===item.id):[];
  const current=jobs.find(x=>x.id===jobId);
  const edit=(patch:Partial<Refine>)=>{setBefore(v=>[...v.slice(-29),doc]);setAfter([]);setDoc({...doc,...patch});};
  return <section className="panel form" aria-label="Refine Artwork"><h2>Refine Artwork</h2>
    <p className="muted">Local image operations create a new library draft. Nothing replaces the original or the selected scene picture.</p>
    <label>Source artwork<select value={id} onChange={e=>{setId(e.target.value);setDoc(initialRefine);setBefore([]);setAfter([]);}}><option value="">Choose image</option>{library.filter(x=>x.mime.startsWith('image/')).map(l=><option value={l.id} key={l.id}>{l.title}</option>)}</select></label>
    {error&&<p className="error" role="alert">{error}</p>}
    {current?.detail&&<p role="status">{current.detail}</p>}{(busy||current?.state==='running')&&<Progress label={current?.stage??'Starting refinement'}/>}
    {item&&<>
      <div className="v2-comparison"><div><small>Original</small><img src={src(item)} alt="Original artwork"/></div><div><small>Visual adjustment preview</small><img src={src(item)} alt="Adjusted artwork preview" style={{filter:`brightness(${doc.brightness}) contrast(${doc.contrast}) saturate(${doc.saturation})`}}/></div></div>
      <div className="v2-values">{(['brightness','contrast','saturation'] as const).map(k=><label key={k}>{k}<input type="range" min={k==='saturation'?0:.1} max={k==='brightness'?2:3} step=".05" value={doc[k]} onChange={e=>edit({[k]:Number(e.target.value)})}/><small>{doc[k]}</small></label>)}</div>
      <label>Output long edge (optional, 128–2048 px)<input type="number" min={128} max={2048} value={doc.size??''} onChange={e=>edit({size:e.target.value?Number(e.target.value):null})}/></label>
      <label className="checkline"><input type="checkbox" checked={!!doc.crop} onChange={e=>edit({crop:e.target.checked?{x:.1,y:.1,width:.8,height:.8}:null})}/> Crop artwork</label>
      {doc.crop&&<div className="v2-values">{(['x','y','width','height'] as const).map(k=><label key={k}>Crop {k}<input type="number" min={0} max={1} step=".01" value={doc.crop?.[k]} onChange={e=>{if(doc.crop&&e.target.value)edit({crop:{...doc.crop,[k]:Number(e.target.value)}});}}/></label>)}</div>}
      <label className="checkline"><input type="checkbox" checked={doc.matte} onChange={e=>edit({matte:e.target.checked})}/> Remove plain background and soften edge</label>
      <label>New version title<input maxLength={100} value={title} placeholder={item.title+' edit'} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="inline"><button disabled={!before.length} onClick={()=>{setAfter([doc,...after]);setDoc(before.at(-1)!);setBefore(before.slice(0,-1));}}>Undo</button>
        <button disabled={!after.length} onClick={()=>{setBefore([...before,doc]);setDoc(after[0]!);setAfter(after.slice(1));}}>Redo</button>
        <button onClick={()=>edit(initialRefine)}>Reset</button>
        <button className="primary" disabled={busy||current?.state==='running'} onClick={async()=>{setBusy(true);setError('');try{
          const r=await request<{id:string}>('/scenes/'+scene.id+'/artwork/refine',{...doc,libraryId:id,...(title.trim()?{title}:{})});setJobId(r.id);refresh();
        }catch(e){setError(msg(e));}finally{setBusy(false);}}}>Save as New Version</button></div>
      {!!versions.length&&<details className="soft-details"><summary>Compare saved versions</summary><div className="cards">{versions.map(x=><article key={x.id}><p>{x.title}</p><img style={{maxWidth:'100%'}} loading="lazy" src={src(x)} alt={x.title}/></article>)}</div></details>}
    </>}
    <small>Crop and matte results appear after processing. Complex masks, semantic extraction, inpainting, outpainting, neural upscale and depth-map inference are not enabled by these local controls.</small>
  </section>;
}
