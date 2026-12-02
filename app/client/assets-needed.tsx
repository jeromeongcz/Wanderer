import { useEffect, useMemo, useState } from 'react';
import { Check, ImageIcon, Mountain, Package, Plus, RefreshCw, User, X } from 'lucide-react';
import { request } from './api.ts';
import { ComputeConfirmDialog } from './ai-confirm.tsx';
import { ImageViewer } from './image-viewer.tsx';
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
  const [scope,setScope]=useState<'scene'|'all'>('scene');
  const [count,setCount]=useState(1);
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState<ImageGenStatus|null>(null);
  const [confirm,setConfirm]=useState<{plan:BatchPlan;body:Record<string,unknown>}|null>(null);
  const [picked,setPicked]=useState<string[]>([]);
  const [adding,setAdding]=useState<{kind:string;name:string;description:string}|null>(null);
  const [big,setBig]=useState<ImageGenResult|null>(null);
  const active=jobs.find(j=>j.state==='running'&&j.name.startsWith('Local image')&&scenes.some(s=>s.id===j.scene_id));
  useEffect(()=>{request<ImageGenStatus>('/imagegen/status').then(setStatus).catch(()=>setStatus(null));},[results.length]);
  const visible=scope==='scene'?mine.filter(r=>r.scenes.includes(scene.id)):mine;
  const pickedHere=picked.filter(id=>mine.some(r=>r.id===id));
  const toggle=(id:string)=>setPicked(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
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
  const generate=(body:Record<string,unknown>)=>run('Planning',async()=>{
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
    {(['background','character','object'] as const).map(kind=>{
      const rows=visible.filter(r=>r.kind===kind);
      if(!rows.length)return null;
      const KindIcon=kindIcons[kind];
      return <section key={kind} className="asset-group"><h3 className="asset-group-title"><span className="asset-group-icon"><KindIcon size={16}/></span>{kindNames[kind]}<span className="chip">{rows.length}</span></h3>
        {rows.map(r=><AssetCard key={r.id} picked={picked.includes(r.id)} toggle={()=>toggle(r.id)} r={r} scenes={scenes} settings={settings} images={imagesOf(r)} library={library} busy={!!busy||!!active} count={count} run={run} generate={generate} setFeedback={setFeedback} setBig={setBig}/>)}</section>;
    })}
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

function AssetCard({picked,toggle,r,scenes,settings,images,library,busy,count,run,generate,setFeedback,setBig}:{picked:boolean;toggle:()=>void;r:ImageGenRequirement;scenes:Scene[];settings:ImageGenSettings;images:ImageGenResult[];library:LibraryEntry[];
  busy:boolean;count:number;run:(label:string,fn:()=>Promise<void>)=>Promise<void>;generate:(b:Record<string,unknown>)=>Promise<void>;setFeedback:(s:string)=>void;setBig:(r:ImageGenResult|null)=>void}){
  const [open,setOpen]=useState(false);
  const [desc,setDesc]=useState(r.description);
  const [prompt,setPrompt]=useState(r.prompt??'');
  const [negative,setNegative]=useState(r.negative??'');
  const chosen=images.find(x=>x.id===r.chosen_asset_id);
  const shown=chosen??images[0];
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
  const status=r.chosen_asset_id?<span className="tag completed"><Check size={13}/> Approved</span>:images.length?<span className="tag">{images.length} to review</span>:<span className={'tag'+(r.required?' limit':'')}>{r.required?'Missing':'Optional · none yet'}</span>;
  return <article className="asset-card">
    <button className="asset-thumb" disabled={!shown} onClick={()=>shown&&setBig(shown)} aria-label={shown?`Enlarge ${r.name}`:`${r.name} has no image yet`}>
      {shown?<img src={'/api/assets/'+shown.id} alt="" loading="lazy"/>:<span className="asset-empty"><ImageIcon size={28}/><small>No image yet</small></span>}
      {r.chosen_asset_id&&<span className="asset-badge"><Check size={12}/> Approved</span>}</button>
    <div className="asset-main">
      <div className="line"><label className="checkline asset-pick"><input type="checkbox" checked={picked} onChange={toggle} aria-label={`Select ${r.name}`}/> <strong>{r.name}</strong></label>{status}</div>
      <small className="muted">{r.description||'No description'}</small>
      <small className="muted">Used in: {r.scenes.length?r.scenes.map(id=>scenes.find(s=>s.id===id)?.title??'scene').join(', '):'no scene yet'}</small>
      {r.last_error&&<small className="warn-text">Last attempt failed: {r.last_error}</small>}
      <div className="inline asset-controls">
        <label className="inline">Model<select value={r.model??''} disabled={busy} onChange={e=>void update({model:e.target.value||null})}>
          <option value="">Default ({modelName(model)})</option><option value="sdxl">Stable Diffusion XL</option><option value="animagine">Animagine XL</option></select></label>
        <label className="checkline"><input type="checkbox" checked={!r.required} disabled={busy} onChange={e=>void update({required:!e.target.checked})}/> Optional</label>
        <button disabled={busy} onClick={()=>void generate({scope:'selected',requirementIds:[r.id],count})}><RefreshCw size={14}/> {images.length?'Generate more':'Generate'}</button>
        <button disabled={busy} onClick={()=>open?setOpen(false):void edit()}>{open?'Close editor':'Edit prompt'}</button>
        {!r.chosen_asset_id&&<button className="subtle" disabled={busy} onClick={()=>void run('Removing',async()=>{await request(`/asset-list/${r.id}/delete`,{});})}><X size={14}/> Remove</button>}
      </div>
      {open&&<div className="form save-box">
        <label>Description<textarea rows={2} maxLength={600} value={desc} onChange={e=>setDesc(e.target.value)}/></label>
        <label>Positive prompt <small className="muted">(leave as is to build it from the description)</small><textarea rows={3} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
        <label>Negative prompt<textarea rows={2} maxLength={4000} value={negative} onChange={e=>setNegative(e.target.value)}/></label>
        <div className="inline"><button className="primary" disabled={busy} onClick={()=>void update({description:desc,prompt:prompt.trim()||null,negative:negative.trim()||null}).then(()=>setOpen(false))}>Save</button>
          <button disabled={busy} onClick={()=>void update({prompt:null,negative:null}).then(()=>setOpen(false))}>Use the built prompt</button></div></div>}
      {images.length>0&&<div className="candidate-strip" aria-label={`Images for ${r.name}`}>{images.map(x=><figure key={x.id} className={'candidate'+(x.id===r.chosen_asset_id?' chosen':'')}>
        <button className={'candidate-img'+(x.meta.alpha?' checker':'')} onClick={()=>setBig(x)} aria-label={`Enlarge seed ${x.meta.seed}`}><img src={'/api/assets/'+x.id} alt="" loading="lazy"/></button>
        <figcaption><small>seed {x.meta.seed} · {mins(x.meta.seconds)}</small>
          {x.id===r.chosen_asset_id?<span className="tag completed"><Check size={12}/> Chosen{lib?.approved?' · in library':''}</span>
            :<button className="primary" disabled={busy} onClick={()=>void run('Approving',async()=>{
              const r2=await request<{linkedScenes:number}>(`/asset-list/${r.id}/approve`,{resultId:x.id});
              setFeedback(r.kind==='character'?`Approved and linked to ${r2.linkedScenes} scene${r2.linkedScenes===1?'':'s'}. It is ready in the Motion Editor.`:'Approved and saved to the library.');})}>Approve</button>}
          {r.kind!=='background'&&!x.meta.alpha&&<button disabled={busy} title="Makes a transparent copy. The original is kept." onClick={()=>void run('Removing background',async()=>{await request(`/imagegen/results/${x.id}/remove-background`,{});setFeedback('Made a transparent copy.');})}>Remove background</button>}
          {x.meta.alpha&&<small className="muted">Transparent</small>}
          {x.state==='used'&&<button disabled={busy} onClick={()=>void run('Removing from scene',async()=>{await request(`/imagegen/results/${x.id}/unuse`,{});setFeedback('No longer the scene picture.');})}>Stop using</button>}
          {r.kind==='background'&&x.state!=='used'&&<button disabled={busy} onClick={()=>void run('Using image',async()=>{await request(`/imagegen/results/${x.id}/use`,{});setFeedback('Now the scene picture.');})}>Use in scene</button>}
          {x.id!==r.chosen_asset_id&&x.state!=='used'&&<button className="subtle" disabled={busy} onClick={()=>void run('Discarding',async()=>{await request(`/imagegen/results/${x.id}/discard`,{});})}>Discard</button>}
        </figcaption></figure>)}</div>}
    </div>
  </article>;
}
