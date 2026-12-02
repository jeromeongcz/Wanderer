import { useEffect, useState } from 'react';
import { Check, Dices, ImageIcon, Mountain, Package, RefreshCw, Trash2, User } from 'lucide-react';
import { request } from './api.ts';
import { ImageViewer } from './image-viewer.tsx';
import { Elapsed, Progress } from './progress.tsx';
import type { ImageGenResult, ImageGenSettings, ImageGenStatus, ImageModel, Job, LibraryEntry, Scene } from '../shared/model.ts';

const samplers=['dpmpp_2m','euler_ancestral','euler'];
const schedulers=['karras','normal'];
// Backgrounds follow the project's shape; characters are portrait and objects square because they become separate layers.
type Shape='auto'|'landscape'|'portrait'|'square';
const shapeOf=(format:string,kind:string,shape:Shape)=>shape!=='auto'?shape:kind==='character'?'portrait':kind==='object'?'square':format==='16:9'?'landscape':format==='9:16'?'portrait':'square';
const dims=(quality:string,s:'landscape'|'portrait'|'square'):[number,number]=>quality==='standard'?(s==='landscape'?[1152,648]:s==='portrait'?[648,1152]:[896,896]):quality==='high'?(s==='landscape'?[1344,768]:s==='portrait'?[768,1344]:[1024,1024]):(s==='landscape'?[1024,576]:s==='portrait'?[576,1024]:[768,768]);
const sizeText=(quality:string,format:string,kind:string,shape:Shape='auto')=>{const [w,h]=dims(quality,shapeOf(format,kind,shape));return `${w}×${h}`;};
const kindChoices=[['background','Background','A place or scene',Mountain],['character','Character','One figure, portrait',User],['object','Object','A prop, square',Package]] as const;
const productionModes=[['full-scene','Full Scene','background'],['character','Character','character'],['environment','Environment','background'],
  ['object','Object & Prop','object'],['foreground','Foreground Element','object'],['background','Background','background'],
  ['reference-sheet','Character Reference Sheet','character'],['pose','Character Pose','character'],['expression','Facial Expression','character'],
  ['clothing','Clothing Variation','character'],['animation-asset','Animation Asset','object']] as const;
const shapeChoices=[['auto','Automatic','Follows the type'],['landscape','Landscape','16:9'],['portrait','Portrait','9:16'],['square','Square','1:1']] as const;
const gb=(bytes?:number|null)=>bytes?`${(bytes/1073741824).toFixed(1)} GB`:'unknown';
const mins=(seconds:number)=>seconds>=90?`${Math.round(seconds/60)} min`:`${seconds} s`;
export const roles=['Background','Character','Object','Foreground layer','Reference sheet','Expression sheet','Action sheet','Other'];

/** Settings → Image Generation: the user's own ComfyUI, the two supported models and their defaults. */
/** The server sends the full check; against an older server, the required checkpoints are still listed from what it reports. */
function systemItems(s:ImageGenStatus){
  if(s.system?.length)return s.system;
  const need=(id:ImageModel,label:string,file:string)=>({id,label,need:'required',ok:!!s.installed[id],detail:s.installed[id]??`Put ${file} in ComfyUI/models/checkpoints.`});
  return [need('sdxl','Stable Diffusion XL checkpoint','sd_xl_base_1.0.safetensors'),need('animagine','Animagine XL checkpoint','animagine-xl-3.1.safetensors'),
    {id:'restart',label:'Optional add-ons (IP-Adapter, background removal)',need:'optional',ok:false,detail:'Restart the Wanderer server to check these.'}];
}
export function ImageGenSettingsPanel({settings,refresh}:{settings:ImageGenSettings;refresh:()=>void}){
  const [status,setStatus]=useState<ImageGenStatus|null>(null);
  const [url,setUrl]=useState(settings.url);
  const [busy,setBusy]=useState('');
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const check=async(label='Testing connection')=>{
    setBusy(label);setError('');
    try{setStatus(await request<ImageGenStatus>('/imagegen/status'));}
    catch(e){setError(e instanceof Error?e.message:'Could not check ComfyUI.');}
    finally{setBusy('');}
  };
  useEffect(()=>{void check('Checking ComfyUI');},[settings.url]);
  const save=async(body:unknown,label='Saving')=>{
    setBusy(label);setError('');setMessage('');
    try{await request('/imagegen/settings',body);setMessage('Saved.');refresh();}
    catch(e){setError(e instanceof Error?e.message:'Could not save.');}
    finally{setBusy('');}
  };
  const ok=status?.connection.ok;
  return <section className="panel settings imagegen-settings">
    <h2>Image Generation</h2>
    <div className="imagegen-columns"><div className="imagegen-col">
    <p>Generate artwork on this computer with your own ComfyUI. It uses no AI tokens and no paid service. Only Stable Diffusion XL and Animagine XL are supported, and Wanderer never downloads models for you.</p>
    <div className="imagegen-status">
      <span className={'pill '+(ok?'good':status?'bad':'neutral')}>{busy&&!status?'Checking…':ok?'Connected':status?'Not connected':'Not checked'}</span>
      <small>{ok?`ComfyUI ${status?.connection.version}${status?.connection.device?` · ${status.connection.device}`:''} · memory free ${gb(status?.connection.ramFree)} of ${gb(status?.connection.ramTotal)}`:status?.connection.error??'Press Test Connection.'}</small>
    </div>
    <form className="form" onSubmit={e=>{e.preventDefault();void save({url});}}>
      <label>ComfyUI server address<input value={url} onChange={e=>setUrl(e.target.value)} placeholder="http://127.0.0.1:8188"/></label>
      <small className="muted">Only addresses on this computer (127.0.0.1 or localhost) are accepted.</small>
      <div className="inline"><button disabled={!!busy||url===settings.url}>Save address</button>
        <button type="button" disabled={!!busy} onClick={()=>void check()}><RefreshCw size={15}/> Test Connection</button>
        <button type="button" disabled={!!busy} onClick={()=>void check('Refreshing models')}>Refresh Models</button></div>
    </form>
    <h3>Installed models</h3>
    <ul className="model-list">{(['sdxl','animagine'] as ImageModel[]).map(id=><li key={id}>
      <span className={'pill '+(status?.installed[id]?'good':'neutral')}>{status?.installed[id]?'Installed':status?'Not found':'—'}</span>
      <div><strong>{status?.models[id].label??(id==='sdxl'?'Stable Diffusion XL':'Animagine XL')}</strong><small>{status?.installed[id]??'sd_xl_base_1.0.safetensors / animagine-xl-3.1.safetensors expected'}</small>
        <small className="muted">{status?.models[id].use}</small></div></li>)}</ul>
    <fieldset className="form" disabled={!!busy}>
      <legend>Defaults</legend>
      <label>Quality<select value={settings.quality} onChange={e=>void save({quality:e.target.value})}>
        <option value="draft">Draft (smaller, faster)</option><option value="high">High (larger, slower)</option></select></label>
      {(['background','character','object'] as const).map(kind=><label key={kind}>Model for {kind==='background'?'backgrounds':kind==='character'?'characters':'objects'}
        <select value={settings.roleDefaults[kind]} onChange={e=>void save({roleDefaults:{[kind]:e.target.value}})}>
          <option value="sdxl">Stable Diffusion XL</option><option value="animagine">Animagine XL</option></select></label>)}
      <small className="muted">Images are generated one at a time. Maximum concurrent jobs: 1. A video render and an image never run together on this Mac.</small>
    </fieldset>
    <details className="soft-details"><summary>Sampling defaults (advanced)</summary>
      {(['sdxl','animagine'] as ImageModel[]).map(id=><SamplingEditor key={id+JSON.stringify(settings.models[id])} id={id} value={settings.models[id]} disabled={!!busy} onSave={v=>void save({models:{[id]:v}})}/>)}
      <small className="muted">These are starting points, not guaranteed best settings.</small>
    </details>
    {status&&Object.keys(status.averages).length>0&&<small className="muted">Measured so far: {Object.entries(status.averages).map(([k,v])=>`${k.replace(':',' · ')} ≈ ${mins(v)} per image`).join(' · ')}</small>}
    {message&&<p role="status">{message}</p>}{error&&<p className="error" role="alert">{error}</p>}
    </div>
    <aside className="imagegen-col system-check" aria-label="System check">
      <div className="line"><h3>System check</h3><button type="button" disabled={!!busy} onClick={()=>void check('Checking ComfyUI')}><RefreshCw size={15}/> Re-check</button></div>
      <p className="muted">What Wanderer found in your ComfyUI. Required items are needed to generate; optional items unlock more features. Wanderer never downloads anything.</p>
      {!status?<p className="muted">Checking…</p>:!ok?<p className="message error">{status.connection.error} Start ComfyUI, then press Re-check.</p>:
      <ul className="model-list">{systemItems(status).map(s=><li key={s.id}>
        <span className={'pill '+(s.ok?'good':s.need==='required'?'bad':'neutral')}>{s.ok?'Ready':s.need==='required'?'Missing':'Not set up'}</span>
        <div><strong>{s.label}</strong><small className="muted">{s.need}</small><small>{s.detail}</small></div></li>)}</ul>}
    </aside>    </div>
  </section>;
}
function SamplingEditor({id,value,disabled,onSave}:{id:ImageModel;value:ImageGenSettings['models'][ImageModel];disabled:boolean;onSave:(v:ImageGenSettings['models'][ImageModel])=>void}){
  const [v,setV]=useState(value);
  return <fieldset className="form sampling-editor" disabled={disabled}><legend>{id==='sdxl'?'Stable Diffusion XL':'Animagine XL'}</legend>
    <div className="sampling-grid">
      <label>Steps<input type="number" min={1} max={60} value={v.steps} onChange={e=>setV({...v,steps:Number(e.target.value)})}/></label>
      <label>CFG scale<input type="number" min={1} max={20} step={0.5} value={v.cfg} onChange={e=>setV({...v,cfg:Number(e.target.value)})}/></label>
      <label>Sampler<select value={v.sampler} onChange={e=>setV({...v,sampler:e.target.value})}>{samplers.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Scheduler<select value={v.scheduler} onChange={e=>setV({...v,scheduler:e.target.value})}>{schedulers.map(s=><option key={s}>{s}</option>)}</select></label>
    </div>
    <div className="inline"><button type="button" disabled={JSON.stringify(v)===JSON.stringify(value)} onClick={()=>onSave(v)}>Save {id==='sdxl'?'SDXL':'Animagine'} defaults</button></div>
  </fieldset>;
}

/** Scene tab in Generate Visuals: prompt, generate on the local ComfyUI, then choose what to keep. */
export function LocalImagePanel({scene,format,settings,results,jobs,library,refresh,setFeedback,setError,shot='scene'}:{scene:Scene;format:string;settings:ImageGenSettings;
  results:ImageGenResult[];jobs:Job[];library:LibraryEntry[];refresh:()=>void;setFeedback:(s:string)=>void;setError:(s:string)=>void;shot?:string}){
  const [kind,setKind]=useState<'background'|'character'|'object'>('background');
  const [model,setModel]=useState<ImageModel>(settings.roleDefaults.background);
  const [positive,setPositive]=useState('');
  const [negative,setNegative]=useState('');
  const [quality,setQuality]=useState<ImageGenSettings['quality']>(settings.quality);
  const [mode,setMode]=useState<string>('full-scene');
  const [ref,setRef]=useState(''),[weight,setWeight]=useState(.65);
  const [size,setSize]=useState<{width:number;height:number}|null>(null);
  const [shape,setShape]=useState<Shape>('auto');
  const [edited,setEdited]=useState(false);
  const [transparent,setTransparent]=useState(true);
  const [big,setBig]=useState<ImageGenResult|null>(null);
  const [seed,setSeed]=useState('');
  const [count,setCount]=useState(1);
  const [sampling,setSampling]=useState(settings.models[settings.roleDefaults.background]);
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState<ImageGenStatus|null>(null);
  const [saving,setSaving]=useState<{id:string;role:string;title:string}|null>(null);
  const canReference=status?.system.some(x=>x.id==='reference-workflow'&&x.ok)??false;
  const active=jobs.find(j=>j.scene_id===scene.id&&j.state==='running'&&j.name.startsWith('Local image'));
  const mine=results.filter(r=>r.scene_id===scene.id);
  const average=status?.averages[`${model}:${quality}`];
  useEffect(()=>{request<ImageGenStatus>('/imagegen/status').then(setStatus).catch(()=>setStatus(null));},[]);
  const pick=(nextKind:typeof kind,nextModel:ImageModel)=>{setKind(nextKind);setModel(nextModel);setSampling(settings.models[nextModel]);};
  const run=async(label:string,fn:()=>Promise<void>)=>{
    setBusy(label);setError('');setFeedback('');
    try{await fn();}catch(e){setError(e instanceof Error?e.message:'Image generation failed.');}
    finally{setBusy('');refresh();}
  };
  const prepare=()=>run('Preparing prompt',async()=>{
    const p=await request<{positive:string;negative:string}>(`/scenes/${scene.id}/imagegen/prompt`,{kind,model,quality,shotId:shot,mode});
    setPositive(p.positive);setNegative(p.negative);setEdited(false);setFeedback('Prompt rebuilt from your plan.');
  });
  // The prompt fills itself from the plan, and follows the scene, type and model until you edit it by hand.
  useEffect(()=>{
    if(edited)return;
    let live=true;
    request<{positive:string;negative:string}>(`/scenes/${scene.id}/imagegen/prompt`,{kind,model,shotId:shot,mode}).then(p=>{if(live){setPositive(p.positive);setNegative(p.negative);}}).catch(()=>{});
    return()=>{live=false;};
  },[scene.id,kind,model,edited,shot,mode]);
  const generate=(over:Partial<{seed:number|null;positive:string;negative:string;model:ImageModel;kind:string;quality:string;sampling:unknown;shape:string;mode:string;referenceId:string|null;referenceStrength:number;resolution:{width:number;height:number}|undefined}>={})=>run('Starting local generation',async()=>{
    const body={kind,model,positive,negative,quality,shape,transparent,count,sampling,mode,referenceId:ref||null,referenceStrength:weight,resolution:size??undefined,seed:seed.trim()===''?null:Number(seed),...over};
    await request(`/scenes/${scene.id}/imagegen/generate`,body);
    setFeedback('Generating locally. Progress is shown below and in Jobs.');
  });
  const regenerate=(r:ImageGenResult)=>generate({seed:null,positive:r.meta.positive,negative:r.meta.negative,model:r.meta.model,kind:r.meta.kind,quality:r.meta.quality,shape:r.meta.width>r.meta.height?'landscape':r.meta.width<r.meta.height?'portrait':'square',
    sampling:{steps:r.meta.steps,cfg:r.meta.cfg,sampler:r.meta.sampler,scheduler:r.meta.scheduler},mode:r.meta.mode??undefined,referenceId:r.meta.referenceId??null,referenceStrength:r.meta.referenceStrength??.65,resolution:{width:r.meta.width,height:r.meta.height}});
  const libraryOf=(r:ImageGenResult)=>library.find(l=>l.asset_id===r.id);
  const saveToLibrary=()=>saving&&run('Saving to library',async()=>{
    const r=mine.find(x=>x.id===saving.id);
    await request(`/assets/${saving.id}/library`,{title:saving.title.trim()||`${r?.meta.label} ${scene.title}`,role:saving.role,license:r?.meta.rights??'Generated locally. Check the model license.',tags:['generated',r?.meta.model??'local'],parent:null});
    setSaving(null);setFeedback('Saved as a library draft. Approve it here or in Assets.');
  });
  return <div className="form local-image">
    <div className="line"><div><strong>Generate with ComfyUI</strong><p className="muted">Runs on your computer. No tokens, no cost. Nothing replaces your scene picture until you choose it.</p></div>
      <span className={'pill '+(status?.connection.ok?'good':status?'bad':'neutral')}>{status?.connection.ok?'ComfyUI connected':status?'ComfyUI not reachable':'Checking…'}</span></div>
    {status&&!status.connection.ok&&<p className="message error">{status.connection.error} Set the address in Settings → Image Generation.</p>}
    {active&&<div className="provider-card imagegen-active">
      <div className="line"><strong>{active.name}</strong><small>Elapsed <Elapsed job={active}/></small></div>
      <Progress label={active.stage} done={active.done} total={active.total}/>
      <div className="inline"><button className="subtle" onClick={()=>void run('Cancelling',async()=>{await request(`/jobs/${active.id}/cancel`,{});})}>Cancel</button></div></div>}
    <fieldset className="form" disabled={!!busy||!!active}>
      <label>Generation mode<select value={mode} onChange={e=>{const next=productionModes.find(m=>m[0]===e.target.value);if(next){setMode(next[0]);pick(next[2],settings.roleDefaults[next[2]]);}}}>
        {productionModes.map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label>
      {['pose','expression','clothing','reference-sheet','animation-asset'].includes(mode)&&<small>Prompt-guided mode. It doesn’t lock poses, faces or rig geometry; review the result.</small>}
      <div className="scenepic">
        <div className="pic-options">
          <div className="field-block"><span className="field-label">Type</span>
            <div className="segments" role="group" aria-label="What are you making?">{kindChoices.map(([key,name,,Icon])=>
              <button type="button" key={key} aria-pressed={kind===key} onClick={()=>{pick(key,settings.roleDefaults[key]);setMode(key);}}><Icon size={14}/> {name}</button>)}</div></div>
          <div className="field-block"><span className="field-label">Shape</span>
            <div className="segments" role="group" aria-label="Picture shape">{shapeChoices.map(([key,name,hint])=>
              <button type="button" key={key} title={key==='auto'?`Follows the type and the project (${format})`:hint} aria-pressed={shape===key} onClick={()=>setShape(key)}>{name}{key!=='auto'&&<small> {hint}</small>}</button>)}</div></div>
          <div className="field-block"><span className="field-label">Quality</span>
            <div className="segments" role="group" aria-label="Quality">{(['draft','standard','high'] as const).map(q=>
              <button type="button" key={q} aria-pressed={quality===q} onClick={()=>setQuality(q)}>{q==='draft'?'Draft':q==='standard'?'Standard':'High'} <small>{sizeText(q,format,kind,shape)}</small></button>)}</div></div>
        </div>
        <div className="pic-row">
          <label>Model<select value={model} onChange={e=>pick(kind,e.target.value as ImageModel)}>
            <option value="sdxl">Stable Diffusion XL: backgrounds, objects</option><option value="animagine">Animagine XL: anime characters</option></select></label>
          <label>Images<select value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
          <label>Seed<span className="seed-row"><input type="number" min={0} value={seed} onChange={e=>setSeed(e.target.value)} placeholder="random"/>
            <button type="button" aria-label="Random seed" title="Random seed" onClick={()=>setSeed(String(Math.floor(Math.random()*4_000_000_000)))}><Dices size={15}/></button></span></label>
        </div>
        <details className="soft-details"><summary>Custom size and local reference</summary>
          <label className="checkline"><input type="checkbox" checked={!!size} onChange={e=>{const [width,height]=dims(quality,shapeOf(format,kind,shape));setSize(e.target.checked?{width,height}:null);}}/> Custom resolution</label>
          {size&&<div className="inline"><label>Width<input type="number" min={256} max={1536} step={8} value={size.width} onChange={e=>setSize({...size,width:Number(e.target.value)})}/></label>
            <label>Height<input type="number" min={256} max={1536} step={8} value={size.height} onChange={e=>setSize({...size,height:Number(e.target.value)})}/></label></div>}
          <label>Reference image<select value={ref} disabled={!canReference} onChange={e=>setRef(e.target.value)}><option value="">No reference</option>
            {library.filter(l=>l.approved!=null&&l.mime.startsWith('image/')).map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
          {!canReference&&<small>{status?.system.find(x=>x.id==='reference-workflow')?.detail??'Start ComfyUI and check optional reference nodes in Settings.'}</small>}
          {ref&&<label>Reference conditioning strength<input type="number" min={.05} max={1.25} step={.05} value={weight} onChange={e=>setWeight(Number(e.target.value))}/></label>}
        </details>
        {kind!=='background'&&<label className="checkline"><input type="checkbox" checked={transparent} onChange={e=>setTransparent(e.target.checked)}/> Make it transparent (a copy without the background is made automatically; the original is kept)</label>}
        <p className="muted pic-summary"><ImageIcon size={14}/> Output <strong>{size?size.width+'×'+size.height:sizeText(quality,format,kind,shape)}</strong> · {shapeOf(format,kind,shape)} · {quality}</p>
      </div>
      <div className="inline"><button type="button" onClick={()=>void prepare()}>Rebuild from plan</button><small className="muted">{edited?'You edited the prompt, so it will not change on its own.':'Filled automatically from your scene. No AI request.'}</small></div>
      <label>Positive prompt<textarea rows={4} maxLength={4000} value={positive} onChange={e=>{setPositive(e.target.value);setEdited(true);}} placeholder={model==='animagine'?'masterpiece, best quality, 1person, solo, …':'A cinematic moonlit ridge, mist in the valley, …'}/></label>
      <label>Negative prompt<textarea rows={2} maxLength={4000} value={negative} onChange={e=>{setNegative(e.target.value);setEdited(true);}}/></label>
      <details className="soft-details"><summary>Sampling settings (advanced)</summary>
        <div className="sampling-grid">
          <label>Steps<input type="number" min={1} max={60} value={sampling.steps} onChange={e=>setSampling({...sampling,steps:Number(e.target.value)})}/></label>
          <label>CFG scale<input type="number" min={1} max={20} step={0.5} value={sampling.cfg} onChange={e=>setSampling({...sampling,cfg:Number(e.target.value)})}/></label>
          <label>Sampler<select value={sampling.sampler} onChange={e=>setSampling({...sampling,sampler:e.target.value})}>{samplers.map(s=><option key={s}>{s}</option>)}</select></label>
          <label>Scheduler<select value={sampling.scheduler} onChange={e=>setSampling({...sampling,scheduler:e.target.value})}>{schedulers.map(s=><option key={s}>{s}</option>)}</select></label>
        </div></details>
      <div className="inline"><button type="button" className="primary" disabled={!positive.trim()||!status?.connection.ok} onClick={()=>void generate()}><ImageIcon size={15}/> Generate locally</button>
        <small className="muted">{average?`About ${mins(average)} per image on this Mac (measured).`:'Expect several minutes per image on this Mac. The first image sets the estimate.'}</small></div>
      {status?.busy&&<small className="muted">A {status.busy.kind==='export'?'video render':'local image'} is running, so a new image will wait for it.</small>}
    </fieldset>
    {mine.length>0&&<div className="imagegen-results" aria-label="Generated images">
      <h3>Generated images <small className="muted">(drafts: nothing is used until you choose)</small></h3>
      <div className="cards">{mine.map(r=>{const lib=libraryOf(r);return <article className="library-card imagegen-card" key={r.id}>
        <button type="button" className={'library-thumb enlarge'+(r.meta.alpha?' checker':'')} onClick={()=>setBig(r)} aria-label={`Enlarge ${r.meta.label} seed ${r.meta.seed}`} title="Click to view full size">
          <img src={'/api/assets/'+r.id} alt="" loading="lazy"/></button>
        <strong>{r.meta.label}</strong><small>{r.meta.width}×{r.meta.height} · seed {r.meta.seed} · {mins(r.meta.seconds)}</small>
        {r.meta.flags.map(f=><small key={f} className="warn-text">{f}</small>)}
        {r.meta.alpha&&<small className="muted">Transparent background</small>}
        {!r.meta.alpha&&r.meta.kind!=='background'&&<button disabled={!!busy} title="Makes a transparent copy. The original is kept." onClick={()=>void run('Removing background',async()=>{await request(`/imagegen/results/${r.id}/remove-background`,{});setFeedback('Made a transparent copy below. The original is kept.');})}>Remove background</button>}
        {r.state==='used'&&<span className="tag completed"><Check size={13}/> Scene picture</span>}
        {r.state==='used'&&<button disabled={!!busy} onClick={()=>void run('Removing from scene',async()=>{await request(`/imagegen/results/${r.id}/unuse`,{});setFeedback('No longer the scene picture. The image is kept below.');})}>Stop using</button>}
        <div className="inline">
          {r.state!=='used'&&<button disabled={!!busy} onClick={()=>void run('Using image',async()=>{await request(`/imagegen/results/${r.id}/use`,{});setFeedback('Now the scene picture. The previous picture is kept in Assets.');})}>Use in scene</button>}
          <button disabled={!!busy||!!active} onClick={()=>void regenerate(r)}><RefreshCw size={14}/> Regenerate</button>
        </div>
        <div className="inline">
          {lib?(lib.approved?<span className="tag completed"><Check size={13}/> In library · approved</span>:
            <button className="primary" disabled={!!busy} onClick={()=>void run('Approving asset',async()=>{await request(`/library/${lib.id}/approve`,{});setFeedback('Approved. It is now available to reuse in scenes.');})}>Approve asset</button>)
            :<button disabled={!!busy} onClick={()=>setSaving({id:r.id,role:r.meta.kind==='character'?'Character':r.meta.kind==='object'?'Object':'Background',title:`${scene.title} ${r.meta.kind}`})}>Save to library</button>}
          {r.state!=='used'&&<button className="subtle" disabled={!!busy} onClick={()=>void run('Discarding',async()=>{await request(`/imagegen/results/${r.id}/discard`,{});})}><Trash2 size={14}/> Discard</button>}
        </div>
        {saving?.id===r.id&&<div className="form save-box">
          <label>Library title<input value={saving.title} maxLength={100} onChange={e=>setSaving({...saving,title:e.target.value})}/></label>
          <label>Asset role<select value={saving.role} onChange={e=>setSaving({...saving,role:e.target.value})}>{roles.map(x=><option key={x}>{x}</option>)}</select></label>
          <small className="muted">{r.meta.rights}</small>
          <div className="inline"><button className="primary" onClick={()=>void saveToLibrary()}>Save</button><button onClick={()=>setSaving(null)}>Cancel</button></div></div>}
      </article>;})}</div></div>}
    {big&&<ImageViewer image={big} onClose={()=>setBig(null)}/>}
  </div>;
}
