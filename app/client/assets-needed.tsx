import { useEffect, useMemo, useState } from 'react';
import { Check, Eraser, ImageIcon, Mountain, Package, Plus, RefreshCw, Trash2, User, X } from 'lucide-react';
import { request } from './api.ts';
import { ComputeConfirmDialog } from './ai-confirm.tsx';
import { ImageViewer } from './image-viewer.tsx';
import { oneOf, useRemembered } from './remember.ts';
import { Elapsed, Progress } from './progress.tsx';
import type { BatchPlan, ImageGenRequirement, ImageGenResult, ImageGenSettings, ImageGenStatus, ImageModel, Job, LibraryEntry, Scene } from '../shared/model.ts';

const kindNames={background:'Backgrounds',character:'Characters',object:'Objects'} as const;
const kindIcons={background:Mountain,character:User,object:Package} as const;
const mins=(s:number)=>s>=90?`${Math.round(s/60)} min`:`${s} s`;
const modelName=(m:ImageModel)=>m==='sdxl'?'Stable Diffusion XL':'Animagine XL';

/** The project's asset list: what each scene needs, generated locally, compared, and approved one asset at a time. */
export function AssetsNeededPanel({projectId,scenes,scene,settings,requirements,results,jobs,library,refresh,setFeedback,setError}:{projectId:string;scenes:Scene[];scene:Scene;
  settings:ImageGenSettings;requirements:ImageGenRequirement[];results:ImageGenResult[];jobs:Job[];library:LibraryEntry[];refresh:()=>void;setFeedback:(s:string)=>void;setError:(s:string)=>void}){
  const mine=useMemo(()=>requirements.filter(r=>r.project_id===projectId),[requirements,projectId]);
  const [scope,setScope]=useRemembered<'scene'|'all'>('assetScope','scene',oneOf('scene','all'));
  const [count,setCount]=useState(1);
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState<ImageGenStatus|null>(null);
  const [confirm,setConfirm]=useState<{plan:BatchPlan;body:Record<string,unknown>}|null>(null);
  const [transparent,setTransparent]=useState(true);
  const [picked,setPicked]=useState<string[]>([]);
  const [adding,setAdding]=useState<{kind:string;name:string;description:string}|null>(null);
  const [big,setBig]=useState<ImageGenResult|null>(null);
  const active=jobs.find(j=>j.state==='running'&&j.name.startsWith('Local image')&&scenes.some(s=>s.id===j.scene_id));
  useEffect(()=>{request<ImageGenStatus>('/imagegen/status').then(setStatus).catch(()=>setStatus(null));},[results.length]);
  const visible=scope==='scene'?mine.filter(r=>r.scenes.includes(scene.id)):mine;
  const pickedHere=picked.filter(id=>mine.some(r=>r.id===id));
  const toggle=(id:string)=>setPicked(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const pool=results.filter(x=>x.project_id===projectId&&!x.requirement_id);
  const imagesOf=(r:ImageGenRequirement)=>results.filter(x=>x.requirement_id===r.id);
  const has=(r:ImageGenRequirement)=>!!r.chosen_asset_id||imagesOf(r).length>0;
  const counts={required:visible.filter(r=>r.required).length,optional:visible.filter(r=>!r.required).length,withImages:visible.filter(has).length,
    approved:visible.filter(r=>r.chosen_asset_id).length,missing:visible.filter(r=>!has(r)&&r.required).length};
  const run=async(label:string,fn:()=>Promise<void>)=>{
    setBusy(label);setError('');setFeedback('');
    try{await fn();}catch(e){setError(e instanceof Error?e.message:'Something went wrong.');}
    finally{setBusy('');refresh();}
  };
  // Plan first so the user sees the image count and time; more than three images needs an explicit confirmation.
  const generate=(raw:Record<string,unknown>)=>run('Planning',async()=>{
    const body={...raw,transparent};
    const plan=await request<BatchPlan>(`/projects/${projectId}/imagegen/plan`,body);
    if(plan.images>3){setConfirm({plan,body});return;}
    await request(`/projects/${projectId}/imagegen/batch`,{...body,confirm:true});
    setFeedback(`Generating ${plan.images} image${plan.images===1?'':'s'} locally. Progress is shown here and in Jobs.`);
  });
  const sceneBody={scope:'scene',sceneId:scene.id,count};
  return <div className="form assets-needed">
    <div className="asset-toolbar">
      <div className="segments" role="group" aria-label="Show">
        <button aria-pressed={scope==='scene'} onClick={()=>setScope('scene')}>This scene</button><button aria-pressed={scope==='all'} onClick={()=>setScope('all')}>All scenes</button></div>
      <div className="inline asset-actions">
        <button disabled={!!busy} onClick={()=>void run('Syncing',async()=>{
          const r=await request<{added:number;updated:number;removed:number}>(`/projects/${projectId}/asset-list/sync`,{});
          setFeedback(r.added||r.updated||r.removed?`Asset list updated: ${r.added} added, ${r.updated} updated, ${r.removed} removed.`:'The asset list already matches your plan.');})}><RefreshCw size={15}/> Sync from plan</button>
        <button disabled={!!busy} onClick={()=>setAdding({kind:'object',name:'',description:''})}><Plus size={15}/> Add asset</button>
        <select aria-label="Candidates per asset" title="Candidates per asset" value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3].map(n=><option key={n} value={n}>{n} candidate{n>1?'s':''}</option>)}</select>
        <button className="primary" disabled={!!busy||!!active||!status?.connection.ok||!counts.missing} onClick={()=>void generate(scope==='scene'?sceneBody:{scope:'missing',count})}>
          <ImageIcon size={15}/> Generate missing{counts.missing?` (${counts.missing})`:''}</button>
        <button className="primary" disabled={!!busy||!!active||!status?.connection.ok||!pickedHere.length} onClick={()=>void generate({scope:'selected',requirementIds:pickedHere,count}).then(()=>setPicked([]))}>
          <ImageIcon size={15}/> Generate selected{pickedHere.length?` (${pickedHere.length})`:''}</button></div>
    </div>
    <label className="checkline asset-transparent" title="Characters and objects are drawn on a plain backdrop, then a transparent copy is made for the Motion Editor. The original is kept."><input type="checkbox" checked={transparent} onChange={e=>setTransparent(e.target.checked)}/> Make characters and objects transparent</label>
    {visible.length>0&&<label className="checkline asset-pickall"><input type="checkbox" checked={visible.length>0&&visible.every(r=>picked.includes(r.id))} onChange={e=>setPicked(e.target.checked?[...new Set([...picked,...visible.map(r=>r.id)])]:picked.filter(id=>!visible.some(r=>r.id===id)))}/> Select all shown{pickedHere.length?` · ${pickedHere.length} selected`:''}</label>}
    {visible.length>0&&<p className="muted asset-summary"><strong>{visible.length}</strong> assets · {counts.required} required · {counts.withImages} with images · {counts.approved} approved · <span className={counts.missing?'warn-text':''}>{counts.missing} missing</span></p>}
    {active&&<div className="provider-card imagegen-active"><div className="line"><strong>{active.name}</strong><small>Elapsed <Elapsed job={active}/></small></div>
      <Progress label={active.stage} done={active.done} total={active.total}/>
      <div className="inline"><button className="subtle" onClick={()=>void run('Cancelling',async()=>{await request(`/jobs/${active.id}/cancel`,{});})}>Cancel</button></div></div>}
    {status&&!status.connection.ok&&<p className="message error">{status.connection.error} Set the address in Settings → Image Generation.</p>}
    {!visible.length&&<div className="asset-empty-state"><ImageIcon size={30}/><strong>{mine.length?'Nothing needed for this scene':'No assets yet'}</strong>
      <p className="muted">{mine.length?'Switch to All scenes to see the whole project.':'Press “Sync from plan” to list the backgrounds and characters your plan needs, or add assets by hand.'}</p></div>}
    {adding&&<form className="form save-box" onSubmit={e=>{e.preventDefault();void run('Adding',async()=>{await request(`/projects/${projectId}/asset-list`,{...adding,scenes:[scene.id]});setAdding(null);});}}>
      <div className="creative-fields"><label>Type<select value={adding.kind} onChange={e=>setAdding({...adding,kind:e.target.value})}><option value="object">Object / prop</option><option value="character">Character</option><option value="background">Background</option></select></label>
        <label>Name<input required maxLength={80} value={adding.name} onChange={e=>setAdding({...adding,name:e.target.value})}/></label></div>
      <label>Description<textarea rows={2} maxLength={600} value={adding.description} onChange={e=>setAdding({...adding,description:e.target.value})}/></label>
      <div className="inline"><button className="primary">Add to list</button><button type="button" onClick={()=>setAdding(null)}>Cancel</button></div></form>}
    {visible.length>0&&<div className="asset-columns">{(['character','background','object'] as const).map(kind=>{
      const rows=visible.filter(r=>r.kind===kind);
      const KindIcon=kindIcons[kind];
      return <section key={kind} className="asset-group asset-col"><h3 className="asset-group-title"><span className="asset-group-icon"><KindIcon size={16}/></span>{kindNames[kind]}<span className="chip">{rows.length}</span></h3>
        {rows.length?rows.map(r=><AssetCard key={r.id} picked={picked.includes(r.id)} toggle={()=>toggle(r.id)} r={r} scenes={scenes} settings={settings} images={imagesOf(r)} pool={pool} library={library} busy={!!busy||!!active} count={count} run={run} generate={generate} setFeedback={setFeedback} setBig={setBig}/>)
          :<div className="asset-col-empty"><KindIcon size={22}/><small>No {kindNames[kind].toLowerCase()} in the list.</small></div>}</section>;
    })}</div>}
    {confirm&&<ComputeConfirmDialog title={`Generate ${confirm.plan.images} images?`}
      lines={[`${confirm.plan.assets.length} assets, ${confirm.plan.images} images, one at a time on this Mac.`,
        confirm.plan.estimateSeconds?`About ${mins(confirm.plan.estimateSeconds)} in total (from images already measured here).`:'The time is unknown until the first image finishes. Expect several minutes per image.',
        Object.entries(confirm.plan.byModel).map(([m,n])=>`${modelName(m as ImageModel)}: ${n}`).join(' · ')+(confirm.plan.swaps?'. Images are grouped by model so each one loads once.':'.'),
        'Video exports wait until this finishes. No AI tokens are used. You can cancel at any time, and finished images are kept.']}
      confirm={`Generate ${confirm.plan.images} images`} onCancel={()=>setConfirm(null)}
      onConfirm={()=>{const c=confirm;setConfirm(null);void run('Starting',async()=>{await request(`/projects/${projectId}/imagegen/batch`,{...c.body,confirm:true});setFeedback(`Generating ${c.plan.images} images locally.`);});}}/>}
    {big&&<ImageViewer image={big} onClose={()=>setBig(null)}/>}
  </div>;
}

function AssetCard({picked,toggle,r,scenes,settings,images,pool,library,busy,count,run,generate,setFeedback,setBig}:{picked:boolean;toggle:()=>void;r:ImageGenRequirement;scenes:Scene[];settings:ImageGenSettings;images:ImageGenResult[];pool:ImageGenResult[];library:LibraryEntry[];
  busy:boolean;count:number;run:(label:string,fn:()=>Promise<void>)=>Promise<void>;generate:(b:Record<string,unknown>)=>Promise<void>;setFeedback:(s:string)=>void;setBig:(r:ImageGenResult|null)=>void}){
  const [open,setOpen]=useState(false);
  const [desc,setDesc]=useState(r.description);
  const [prompt,setPrompt]=useState(r.prompt??'');
  const [negative,setNegative]=useState(r.negative??'');
  const [focusId,setFocusId]=useState('');
  const [pooling,setPooling]=useState(false);
  const focus=images.find(x=>x.id===focusId)??images.find(x=>x.id===r.chosen_asset_id)??images.find(x=>x.meta.alpha)??images[0];
  const isChosen=!!focus&&focus.id===r.chosen_asset_id;
  const lib=r.library_id?library.find(l=>l.id===r.library_id):undefined;
  const model=r.model??settings.roleDefaults[r.kind];
  const update=(body:Record<string,unknown>)=>run('Saving',async()=>{await request(`/asset-list/${r.id}/update`,body);});
  const edit=()=>run('Preparing prompt',async()=>{
    // Show the prompt Wanderer would use, so editing starts from something sensible.
    const plan=await request<BatchPlan>(`/projects/${r.project_id}/imagegen/plan`,{scope:'selected',requirementIds:[r.id]});
    if(!r.prompt)setPrompt(plan.items[0]?.positive??'');
    if(!r.negative)setNegative(plan.items[0]?.negative??'');
    setOpen(true);
  });
  const act=(label:string,path:string,done:string,body:Record<string,unknown>={})=>run(label,async()=>{await request(path,body);setFeedback(done);});
  const status=r.chosen_asset_id?<span className="tag completed"><Check size={13}/> Approved</span>:images.length?<span className="tag">{images.length} to review</span>:<span className={'tag'+(r.required?' limit':'')}>{r.required?'Missing':'Optional'}</span>;
  const KindIcon=kindIcons[r.kind];
  return <article className={'asset-card2 ac-'+r.kind}>
    <header className="ac-head">
      <label className="checkline asset-pick"><input type="checkbox" checked={picked} onChange={toggle} aria-label={`Select ${r.name}`}/>
        <span className="asset-group-icon"><KindIcon size={14}/></span><strong>{r.name}</strong></label>
      <span className="ac-head-right">
        <button type="button" className={'ac-req'+(r.required?'':' optional')} disabled={busy} aria-pressed={!r.required} onClick={()=>void update({required:!r.required})}
          title={r.required?'Required: Generate missing includes it. Click to make it optional.':'Optional: Generate missing skips it. Click to make it required.'}>{r.required?'Required':'Optional'}</button>
        {status}
        {!r.chosen_asset_id&&<button className="icon subtle" disabled={busy} aria-label={`Remove ${r.name} from the list`} title="Remove from the list" onClick={()=>void run('Removing',async()=>{await request(`/asset-list/${r.id}/delete`,{});})}><Trash2 size={15}/></button>}
      </span>
    </header>
    <div className="ac-body">
      <div className="ac-stage">
        <button className={'ac-preview'+(focus?.meta.alpha?' checker':'')} disabled={!focus} onClick={()=>focus&&setBig(focus)} aria-label={focus?`Enlarge ${r.name}`:`${r.name} has no image yet`}>
          {focus?<img src={'/api/assets/'+focus.id} alt="" loading="lazy"/>:<span className="asset-empty"><ImageIcon size={30}/><small>No image yet</small></span>}
          {isChosen&&<span className="asset-badge"><Check size={12}/> Approved{lib?.approved?' · in library':''}</span>}
        </button>
        {focus&&<div className="ac-actions" aria-label={`Actions for the shown image of ${r.name}`}>
          {!isChosen&&<button className="primary" disabled={busy} onClick={()=>void act('Approving',`/asset-list/${r.id}/approve`,r.kind==='background'?'Approved and saved to the library.':'Approved and linked to its scenes. It is ready in the Motion Editor.',{resultId:focus.id})}><Check size={14}/> Approve this one</button>}
          {r.kind!=='background'&&!focus.meta.alpha&&<button disabled={busy} title="Makes a transparent copy. The original is kept." onClick={()=>void act('Removing background',`/imagegen/results/${focus.id}/remove-background`,'Made a transparent copy. Approve it to use it in scenes.')}><Eraser size={14}/> Remove background</button>}
          {focus.meta.alpha&&<span className="chip">Transparent</span>}
          {r.kind==='background'&&focus.state!=='used'&&<button disabled={busy} onClick={()=>void act('Using image',`/imagegen/results/${focus.id}/use`,'Now the scene picture.')}>Use in scene</button>}
          {focus.state==='used'&&<button disabled={busy} onClick={()=>void act('Removing from scene',`/imagegen/results/${focus.id}/unuse`,'No longer the scene picture.')}>Stop using</button>}
          {!isChosen&&focus.state!=='used'&&<button className="subtle" disabled={busy} onClick={()=>void act('Discarding',`/imagegen/results/${focus.id}/discard`,'Discarded.')}><Trash2 size={14}/> Discard</button>}
        </div>}
      </div>
      <div className="ac-side">
        <section className="ac-section"><h4>About</h4>
          <p className="ac-desc">{r.description||'No description yet.'}</p>
          <div className="ac-used"><small className="muted">Used in</small>{r.scenes.length?r.scenes.map(id=><span className="chip" key={id}>{scenes.find(s=>s.id===id)?.title??'scene'}</span>):<small className="muted">no scene yet</small>}</div>
          {r.last_error&&<small className="warn-text">Last attempt failed: {r.last_error}</small>}</section>
        <section className="ac-section"><h4>Images <span className="chip">{images.length}</span></h4>
          <div className="ac-thumbs" aria-label={`Images for ${r.name}`}>
            {images.map(x=><button key={x.id} className={'ac-thumb'+(x.meta.alpha?' checker':'')+(x.id===focus?.id?' on':'')+(x.id===r.chosen_asset_id?' chosen':'')} onClick={()=>setFocusId(x.id)}
              aria-pressed={x.id===focus?.id} aria-label={`Show seed ${x.meta.seed}${x.id===r.chosen_asset_id?' (approved)':''}`} title={`seed ${x.meta.seed} · ${mins(x.meta.seconds)}`}>
              <img src={'/api/assets/'+x.id} alt="" loading="lazy"/>{x.id===r.chosen_asset_id&&<span className="ac-tick"><Check size={11}/></span>}{x.meta.alpha&&<span className="ac-alpha">PNG</span>}</button>)}
            <button type="button" className={'ac-thumb ac-add'+(pooling?' on':'')} aria-expanded={pooling} onClick={()=>setPooling(v=>!v)} title="Add an image you already generated">
              <Plus size={18}/><small>Add existing{pool.length?` (${pool.length})`:''}</small></button>
          </div>
          {pooling&&<div className="ac-pool" aria-label="Generated images you can add">
            {pool.length?<>{pool.map(x=><button key={x.id} className={'ac-thumb'+(x.meta.alpha?' checker':'')} disabled={busy} title={`${x.meta.label} · seed ${x.meta.seed}. Click to add to ${r.name}`} aria-label={`Add ${x.meta.label} seed ${x.meta.seed} to ${r.name}`}
              onClick={()=>void act('Adding image',`/asset-list/${r.id}/adopt`,`Added to ${r.name}.`,{resultId:x.id}).then(()=>setPooling(false))}><img src={'/api/assets/'+x.id} alt="" loading="lazy"/></button>)}
              <small className="muted ac-pool-note">Click an image to add it to {r.name}.</small></>
              :<small className="muted">No other generated images in this project yet. Images made in the Scene picture tab show up here.</small>}</div>}
        </section>
        <section className="ac-section ac-generate"><h4>Generate</h4>
          <div className="ac-genbar">
            <label className="ac-model"><span className="visually-hidden">Model</span><select aria-label="Model" value={r.model??''} disabled={busy} onChange={e=>void update({model:e.target.value||null})}>
              <option value="">Default · {modelName(model)}</option><option value="sdxl">Stable Diffusion XL</option><option value="animagine">Animagine XL</option></select></label>
            <button disabled={busy} onClick={()=>open?setOpen(false):void edit()}>{open?'Close prompt':'Edit prompt'}</button>
            <button className="primary ac-go" disabled={busy} onClick={()=>void generate({scope:'selected',requirementIds:[r.id],count})}><RefreshCw size={14}/> {images.length?'Generate more':'Generate'}</button>
          </div>
        </section>
        {open&&<div className="form save-box">
          <label>Description<textarea rows={2} maxLength={600} value={desc} onChange={e=>setDesc(e.target.value)}/></label>
          <label>Positive prompt <small className="muted">(leave as is to build it from the description)</small><textarea rows={3} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
          <label>Negative prompt<textarea rows={2} maxLength={4000} value={negative} onChange={e=>setNegative(e.target.value)}/></label>
          <div className="inline"><button className="primary" disabled={busy} onClick={()=>void update({description:desc,prompt:prompt.trim()||null,negative:negative.trim()||null}).then(()=>setOpen(false))}>Save</button>
            <button disabled={busy} onClick={()=>void update({prompt:null,negative:null}).then(()=>setOpen(false))}>Use the built prompt</button></div></div>}
      </div>
    </div>
  </article>;
}
