import {workload,renderingStyles} from '../shared/image-generation-v2.ts';
import { useEffect, useState } from 'react';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import { request } from './api.ts';
import { ComputeConfirmDialog, localImageEstimate, localImageUsage, localImageWork } from './ai-confirm.tsx';
import { Progress } from './progress.tsx';
import type { ModelFile, SetupGuide, ImageGenSettings, ImageGenStatus, ImageModel } from '../shared/model.ts';

const samplers=['dpmpp_2m','euler_ancestral','euler'];
const schedulers=['karras','normal'];
const gb=(bytes?:number|null)=>bytes?`${(bytes/1073741824).toFixed(1)} GB`:'unknown';
const mins=(seconds:number)=>seconds>=90?`${Math.round(seconds/60)} min`:`${seconds} s`;

/** Settings → Image Generation: the user's own ComfyUI, the two supported models and their defaults. */
/** The server sends the full check; against an older server, the required checkpoints are still listed from what it reports. */
function systemItems(s:ImageGenStatus):ImageGenStatus['system']{
  if(s.system?.length)return s.system;
  const need=(id:ImageModel,label:string,file:string)=>({id,label,need:'required',ok:!!s.installed[id],detail:s.installed[id]??`Put ${file} in ComfyUI/models/checkpoints.`});
  return [need('sdxl','Stable Diffusion XL checkpoint','sd_xl_base_1.0.safetensors'),need('animagine','Animagine XL checkpoint','animagine-xl-3.1.safetensors'),
    {id:'restart',label:'Optional add-ons (IP-Adapter, background removal)',need:'optional',ok:false,detail:'Restart the Wanderer server to check these.'}];
}
const size=(bytes:number)=>bytes>=1e9?`${(bytes/1e9).toFixed(1)} GB`:`${Math.round(bytes/1e6)} MB`;
/** Install and Delete for one model file. Both ask first; nothing downloads or disappears without a confirmation. */
function ModelControls({id,label,model,required,source,recheck,refreshQuietly}:{id:string;label:string;model:ModelFile;required:boolean;source:string|null;recheck:()=>void;refreshQuietly:()=>Promise<void>}){
  const [asking,setAsking]=useState<'install'|'delete'|null>(null);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const d=model.download,running=d?.state==='downloading'||d?.state==='verifying';
  const act=async(action:'install'|'delete'|'cancel')=>{
    setError('');setMessage('');
    try{
      await request(`/imagegen/models/${id}/${action}`,action==='cancel'?{}:{confirm:true});
      if(action==='delete'){setMessage(`${model.file} was moved to the Trash.`);recheck();}
      else await refreshQuietly();
    }catch(e){setError(e instanceof Error?e.message:'That did not work.');}
  };
  return <div className="model-controls">
    {running&&<><Progress label={d.state==='verifying'?'Checking the downloaded file':`Downloading ${size(d.received)} of ${size(d.total)}`} done={d.state==='verifying'?null:d.received} total={d.total}/>
      {d.state==='downloading'&&<button type="button" className="subtle" onClick={()=>void act('cancel')}>Cancel download</button>}</>}
    {!running&&<div className="inline">
      {model.canInstall&&<button type="button" className="primary" onClick={()=>setAsking('install')}><Download size={14}/> Install ({size(model.bytes)})</button>}
      {model.canDelete&&<button type="button" className="subtle delete-model" aria-label={`Delete ${label}`} onClick={()=>setAsking('delete')}><Trash2 size={14}/> Delete</button>}</div>}
    {d?.state==='done'&&model.path&&<small role="status" className="good-text">Installed and checked.</small>}
    {(d?.state==='failed'||d?.state==='cancelled')&&!model.path&&<small className="warn-text" role="status">{d.error}</small>}
    {message&&<small role="status">{message}</small>}{error&&<small className="error" role="alert">{error}</small>}
    {asking==='install'&&<ComputeConfirmDialog title={`Install ${label}?`} confirm={`Download ${size(model.bytes)}`} onCancel={()=>setAsking(null)}
      onConfirm={()=>{setAsking(null);void act('install');}}
      lines={[`Downloads ${model.file} (${size(model.bytes)}) from ${source?new URL(source).host:'its publisher'}.`,`Saves it to ${model.folder}.`,
        'The file is kept only if it matches the publisher’s checksum.','By continuing you accept the model’s license. Check it on the source page.']}/>}
    {asking==='delete'&&<ComputeConfirmDialog title={`Delete ${label}?`} confirm="Move to Trash" onCancel={()=>setAsking(null)}
      onConfirm={()=>{setAsking(null);void act('delete');}}
      lines={[`Moves ${model.file} (${size(model.onDisk??model.bytes)}) to the Trash.`,`From ${model.path}.`,
        required?'This is a required model: images that use it cannot be generated until it is installed again.':'Features that use it stop working until it is installed again.',
        'Other apps that use this ComfyUI folder lose it too. Disk space is freed only when you empty the Trash.']}/>}
  </div>;
}
/** Step-by-step install help for one missing item. The user does the download; Wanderer never does. */
function SetupSteps({label,guide,busy,recheck}:{label:string;guide:SetupGuide;busy:boolean;recheck:()=>void}){
  const [copied,setCopied]=useState('');
  const copy=async(text:string)=>{
    try{await navigator.clipboard.writeText(text);setCopied('Copied.');}
    catch{setCopied('Could not copy. Select the text and copy it yourself.');}
  };
  return <details className="setup-steps"><summary>Set up</summary>
    <div className="form">
      <small>{guide.use}{guide.size?` Download size: ${guide.size}.`:''} Check the license on the source page first.</small>
      {guide.command?<><strong>Option 1: run this in Terminal</strong>
        <textarea readOnly rows={3} aria-label={`Install command for ${label}`} value={guide.command} onFocus={e=>e.currentTarget.select()}/>
        <div className="inline"><button type="button" className="primary" onClick={()=>void copy(guide.command!)}>Copy command</button>{copied&&<small role="status">{copied}</small>}</div></>
        :<small>Wanderer could not read ComfyUI’s folders, so no command is shown.</small>}
      <strong>{guide.command?'Option 2: do it by hand':'Do it by hand'}</strong>
      <small>{guide.file?<>Download <a href={guide.url??guide.page} target="_blank" rel="noreferrer">{guide.file}</a> and save it with that name in:</>:<>Get it from <a href={guide.page} target="_blank" rel="noreferrer">the project page</a> and put it in:</>}</small>
      <code className="setup-path">{guide.folder}</code>
      <small><a href={guide.page} target="_blank" rel="noreferrer">Source page and license</a></small>
      <div className="inline"><button type="button" disabled={busy} onClick={recheck}><RefreshCw size={14}/> Re-check</button><small className="muted">{guide.after}</small></div>
    </div></details>;
}
export function ImageGenSettingsPanel({settings,refresh}:{settings:ImageGenSettings;refresh:()=>void}){
  const [deleteFile,setDeleteFile]=useState<string|null>(null);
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
  // While a model is downloading, the check refreshes itself without disabling the page.
  const quiet=()=>request<ImageGenStatus>('/imagegen/status').then(setStatus).catch(()=>{});
  const downloading=!!status?.system?.some(s=>s.manage?.download&&['downloading','verifying'].includes(s.manage.download.state));
  useEffect(()=>{if(!downloading)return;const t=setInterval(()=>void quiet(),2000);return()=>clearInterval(t);},[downloading]);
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
    <p>Generate artwork on this computer with your own ComfyUI. It uses no AI tokens and no paid service. Only Stable Diffusion XL and Animagine XL are supported, and Wanderer downloads a model only when you ask it to.</p>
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
    <h3>Installed models</h3><small>Free checkpoint disk space: {status?.diskFreeBytes?size(status.diskFreeBytes):'Unavailable'}</small>
    {status?.registry&&<div className="form">{status.registry.map(row=><details key={row.filename}><summary>{row.label} · {row.compatible?'Compatible SDXL':'Unverified'}</summary>
      <small>{row.filename} · {row.reason}</small><small>{row.license}</small>
      <small>{row.bytes?size(row.bytes)+' on disk':'Disk size unavailable'}. No automatic downloads. Install compatible checkpoints in ComfyUI/models/checkpoints, then re-check.</small>
      <button type="button" disabled={!!busy||!!status.busy} onClick={()=>setDeleteFile(row.filename)}>Move checkpoint to Trash</button>
      {row.custom&&row.compatible&&<label>Custom checkpoint rendering styles<select multiple value={settings.customStyles?.[row.filename]??[]} disabled={!!busy} onChange={e=>void save({customStyles:{...settings.customStyles,[row.filename]:[...e.target.selectedOptions].map(o=>o.value)}})}>{renderingStyles.map(style=><option key={style}>{style}</option>)}</select></label>}
    </details>)}</div>}
    {deleteFile&&<ComputeConfirmDialog title="Move checkpoint to Trash?" lines={[deleteFile,'Other apps using this ComfyUI checkpoint will need it restored. No approved artwork is deleted.']} confirm="Move to Trash" onCancel={()=>setDeleteFile(null)} onConfirm={()=>{
      const filename=deleteFile;setDeleteFile(null);setBusy('Moving checkpoint to Trash');setError('');
      void request('/imagegen/checkpoints/delete',{filename,confirm:true}).then(()=>check('Checking checkpoints')).catch(e=>setError(e.message)).finally(()=>setBusy(''));
    }}/>}
    <WorkloadEstimator/>
    <ul className="model-list">{(['sdxl','animagine'] as ImageModel[]).map(id=><li key={id}>
      <span className={'pill '+(status?.installed[id]?'good':'neutral')}>{status?.installed[id]?'Installed':status?'Not found':'—'}</span>
      <div><strong>{status?.models[id]?.label??(id==='sdxl'?'Stable Diffusion XL':'Animagine XL')}</strong><small>{status?.installed[id]??'sd_xl_base_1.0.safetensors / animagine-xl-3.1.safetensors expected'}</small>
        <small className="muted">{status?.models[id]?.use}</small></div></li>)}</ul>
    <fieldset className="form" disabled={!!busy}>
      <legend>Defaults</legend>
      <label>Quality<select value={settings.quality} onChange={e=>void save({quality:e.target.value})}>
        <option value="draft">Draft (smaller, faster)</option><option value="standard">Cinematic (648×1152 portrait)</option><option value="high">High (larger, slower)</option></select></label>
      {(['background','character','object'] as const).map(kind=><label key={kind}>Model for {kind==='background'?'backgrounds':kind==='character'?'characters':'objects'}
        <select aria-label={'Model for '+(kind==='background'?'backgrounds':kind==='character'?'characters':'objects')} value={settings.explicitRoleDefaults?.includes(kind)?settings.roleDefaults[kind]:''} onChange={e=>void save({roleDefaults:{[kind]:e.target.value||null}})}>
          <option value="">Automatic by rendering style</option>
          {[...new Map<string,string>([['sdxl','Stable Diffusion XL'],['animagine','Animagine XL'],...(status?.registry?.filter(r=>r.compatible).map(r=>[r.filename,r.label+' · '+r.filename] as [string,string])??[])])].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>)}
      <small className="muted">Creative Plan artwork uses these preferences only when they match the rendering style. Project and frame choices take precedence.</small>
      <small className="muted">Images are generated one at a time. Maximum concurrent jobs: 1. A video render and an image never run together on this Mac.</small>
    </fieldset>
    <details className="soft-details"><summary>Sampling defaults (advanced)</summary>
      {(['sdxl','animagine'] as const).map(id=><SamplingEditor key={id+JSON.stringify(settings.models[id])} id={id} value={settings.models[id]} disabled={!!busy} onSave={v=>void save({models:{[id]:v}})}/>)}
      <small className="muted">These are starting points, not guaranteed best settings.</small>
    </details>
    {status&&Object.keys(status.averages).length>0&&<small className="muted">Measured so far: {Object.entries(status.averages).map(([k,v])=>`${k.replace(':',' · ')} ≈ ${mins(v)} per image`).join(' · ')}</small>}
    {message&&<p role="status">{message}</p>}{error&&<p className="error" role="alert">{error}</p>}
    </div>
    <aside className="imagegen-col system-check" aria-label="System check">
      <div className="line"><h3>System check</h3><button type="button" disabled={!!busy} onClick={()=>void check('Checking ComfyUI')}><RefreshCw size={15}/> Re-check</button></div>
      <p className="muted">What Wanderer found in your ComfyUI. Required items are needed to generate; optional items unlock more features. Wanderer downloads only when you press Install and confirm.</p>
      {!status?<p className="muted">Checking…</p>:!ok?<p className="message error">{status.connection.error} Start ComfyUI, then press Re-check.</p>:
      <ul className="model-list">{systemItems(status).map(s=><li key={s.id}>
        <span className={'pill '+(s.ok?'good':s.need==='required'?'bad':'neutral')}>{s.ok?'Ready':s.need==='required'?'Missing':'Not set up'}</span>
        <div><strong>{s.label}</strong><small className="muted">{s.need}</small><small>{s.detail}</small>
          {s.manage&&<small className="file-size">{s.manage.onDisk!==null?`${size(s.manage.onDisk)} on disk`:`${size(s.manage.bytes)} download`}</small>}
          {s.manage&&<ModelControls label={s.label} model={s.manage} id={s.id} required={s.need==='required'} source={s.setup?.page??null} recheck={()=>void check('Checking ComfyUI')} refreshQuietly={quiet}/>}
          {!s.ok&&s.setup&&<SetupSteps label={s.label} guide={s.setup} busy={!!busy} recheck={()=>void check('Checking ComfyUI')}/>}</div></li>)}</ul>}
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


function WorkloadEstimator(){
 const [images,setImages]=useState(12),[minutes,setMinutes]=useState(3),[quality,setQuality]=useState('Cinematic');
 const seconds=workload(images,minutes);
 return <details><summary>Local workload estimator</summary><div className="form">
  <label>Quality<select value={quality} onChange={e=>setQuality(e.target.value)}>{['Draft','Cinematic','Premium'].map(q=><option key={q}>{q}</option>)}</select></label>
  <label>Number of images: {images}<input type="range" min={1} max={120} value={images} onChange={e=>setImages(+e.target.value)}/></label>
  <label>Measured minutes per image: {minutes}<input type="range" min={.5} max={15} step={.5} value={minutes} onChange={e=>setMinutes(+e.target.value)}/></label>
  <output>Estimated {Math.floor(seconds/3600)}h {Math.round(seconds%3600/60)}m</output>
  <small>{quality} · One image at a time. Enter your measured time for this preset; the 3 min initial value is an assumption. Excludes references, retries and rendering.</small>
 </div></details>;
}
