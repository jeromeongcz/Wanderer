import { useEffect,useState } from 'react';
import { Download, Film } from 'lucide-react';
import { request } from './api.ts';
import { Progress,type Work } from './progress.tsx';
import { defaultExport } from '../shared/export.ts';
import type { ExportOptions,ExportRecord } from '../shared/export.ts';
import type { Project, Scene } from '../shared/model.ts';

function ExportVideo({item}:{item:ExportRecord}){
  const [state,setState]=useState('loading');
  return <>
    <video key={item.id} className="export-preview" src={'/api/exports/'+item.id+'/mp4'} preload="metadata" controls playsInline
      onLoadedMetadata={()=>setState('ready')} onError={()=>setState('error')}/>
    {state==='loading'&&<Progress label="Loading rendered video"/>}
    {state==='error'&&<p className="error" role="alert">This browser could not play the rendered video.</p>}
  </>;
}
export function ExportPanel({project,scenes,exports,globalBusy,refresh,timelineVersion=0,previewOnly=false,sequenceProduction=false,onWorkChange}:{
  project:Project;scenes:Scene[];exports:ExportRecord[];globalBusy:boolean;refresh:()=>void;timelineVersion?:number;previewOnly?:boolean;sequenceProduction?:boolean;onWorkChange?:(work:Work)=>void;
}){
  const [options,setOptions]=useState(defaultExport);
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const history=exports.filter(e=>e.project_id===project.id);
  const active=history.find(e=>e.state==='running');
  const wait=history.filter(e=>e.state==='queued'||e.state==='paused');
  const [view,setView]=useState('');
  const done=history.filter(e=>e.state==='completed'&&e.result);
  const isHistorical=(e:ExportRecord)=>!!e.sequenceStale||(e.result?.timelineVersion??0)!==timelineVersion;
  const eligible=previewOnly?done.filter(e=>!e.options.sceneId):done;
  const selected=eligible.find(e=>e.id===view)??eligible.find(e=>!isHistorical(e))??eligible[0];
  const patch=<K extends keyof ExportOptions>(key:K,value:ExportOptions[K])=>setOptions(old=>({...old,[key]:value}));
  useEffect(()=>{if(!sequenceProduction)return;let live=true;request<{selectedFps?:24|30}>('/projects/'+project.id+'/sequences').then(x=>{if(live&&x.selectedFps)setOptions(old=>({...old,fps:x.selectedFps!}));}).catch(()=>{});return()=>{live=false;};},[sequenceProduction,project.id]);
  async function changeFps(value:24|30){
    const previous=options.fps;patch('fps',value);if(!sequenceProduction)return;
    setError('');setStatus('');setBusy('Revalidating action visibility');onWorkChange?.({label:'Revalidating action visibility'});
    try{await request('/projects/'+project.id+'/sequences/output-rate',{fps:value});window.dispatchEvent(new Event('wanderer-output-rate-change'));setStatus('Action timing and shot readiness revalidated at '+value+' fps.');}
    catch(e){patch('fps',previous);setError(e instanceof Error?e.message:'Could not update the output frame rate.');}
    finally{setBusy('');onWorkChange?.(null);refresh();}
  }
  async function exportNow(){
    setBusy('Preparing native export');setStatus('');setError('');
    try{
      const r=await request<{id:string;reused:boolean}>('/projects/'+project.id+'/export',options);
      setView(r.id);setStatus(r.reused?'Exact existing export reused.':'Native export added. See Jobs for live status.');
    }catch(e){setError(e instanceof Error?e.message:'Could not start export.');}
    finally{setBusy('');refresh();}
  }
  async function cancel(){
    if(!active)return;
    setBusy('Cancelling native export');setError('');
    try{await request('/jobs/'+active.id+'/cancel',{});}
    catch(e){setError(e instanceof Error?e.message:'Could not cancel export.');}
    finally{setBusy('');refresh();}
  }
  return <section className="panel artwork-panel export-panel" aria-label={previewOnly?'Rendered project preview':'Export video'}>
    <div className="line"><h2>{previewOnly?'Rendered project preview':'Final render'}</h2><span className="tag">Native HyperFrames · Local</span></div>
    <p className="muted">{previewOnly?'The last saved export is shown below. Re-export if you’ve made edits since it was rendered.':
      'Export your scenes in order. Uses saved pictures, clips, approved motion, and the saved sound mix. The render does not call an AI provider.'}</p>
    {active&&<div className="provider-card"><Progress label={active.stage} done={active.done} total={active.total}/>
      <button className="subtle" disabled={!!busy} onClick={()=>void cancel()}>Cancel native export</button></div>}
    {!!wait.length&&<p className="muted">{wait.length} project export(s) queued or paused. Open Jobs to prioritize, pause, resume or cancel.</p>}
    {busy&&<Progress label={busy}/>}
    {status&&<p role="status">{status}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {!previewOnly&&<>
      <fieldset className="creative-fields" disabled={!!busy||globalBusy}>
        <legend>Export settings</legend>
        <label>Scope<select aria-label="Export scope" value={options.sceneId??''} onChange={e=>patch('sceneId',e.target.value||null)}>
          <option value="">Whole project</option>{scenes.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
        <label>Resolution<select aria-label="Export resolution" value={options.resolution} onChange={e=>patch('resolution',e.target.value as ExportOptions['resolution'])}>
          <option>720p</option><option>1080p</option></select></label>
        <label>Frame rate<select aria-label="Export frame rate" value={options.fps} onChange={e=>void changeFps(Number(e.target.value) as 24|30)}>
          <option value={24}>24 fps</option><option value={30}>30 fps</option></select></label>
        <label>Quality<select value={options.quality} onChange={e=>patch('quality',e.target.value as ExportOptions['quality'])}>
          <option value="draft">Draft</option><option value="looks">Cinematic</option><option value="delivery">High quality</option></select></label>
        <label>Captions<select value={options.captions} onChange={e=>patch('captions',e.target.value as ExportOptions['captions'])}>
          <option value="embedded">Embed if available</option><option value="srt">Separate SRT</option><option value="off">Off</option></select></label>
        <label>Scene cuts<select value={options.transition} onChange={e=>patch('transition',e.target.value as ExportOptions['transition'])}>
          <option>Cut</option><option>Dip to black</option></select></label>
      </fieldset>
      <div className="inline"><button className="primary" disabled={!scenes.length||globalBusy||!!busy} onClick={()=>void exportNow()}><Film size={16}/> Render MP4</button>
        <small>One CPU render at a time. Additional exports wait in Jobs.</small></div>
    </>}
    {selected?.result?<section className="form">
      <h3>{selected.options.sceneId?'Rendered scene':'Rendered project'}</h3>
      {!previewOnly&&done.length>1&&<select aria-label="Saved export" value={selected.id} onChange={e=>setView(e.target.value)}>
        {done.map(e=><option key={e.id} value={e.id}>{new Date(e.updated).toLocaleString()} · {e.options.sceneId?'Scene':'Project'}{isHistorical(e)?' · Historical':''}</option>)}</select>}
      {selected.sequenceStale&&<p className="message">Historical render. Sequence approvals or inputs changed; render again for the current production.</p>}
      {(selected.result.timelineVersion??0)!==timelineVersion&&<p className="message">Timeline changed since this render. It is still playable, but export again for the current timeline.</p>}
      <ExportVideo key={selected.id} item={selected}/>
      <small>{selected.result.width}×{selected.result.height} · {selected.options.fps} fps · {selected.result.seconds.toFixed(2)}s · {selected.result.audio?'Audio':'Silent'} · {selected.result.bytes>=1048576?(selected.result.bytes/1048576).toFixed(1)+' MB':Math.ceil(selected.result.bytes/1024)+' KB'}</small>
      {selected.result.quality&&<details><summary>Output checks and render metrics</summary>
        <ul className="art-links"><li>{selected.result.quality.frameSamples} sampled frames · {selected.result.quality.nearBlackSamples} nearly black</li>
          <li>{selected.result.quality.peakDb===null?'Audio peak not measured':selected.result.quality.peakDb+' dBFS audio peak'} · {selected.result.quality.captionCount} caption cues</li>
          <li>{selected.result.quality.stagedDistinct} unique assets staged for {selected.result.quality.assetReferences} references · {selected.result.quality.wallSeconds}s to render and verify</li>
          {selected.result.quality.concerns.map(item=><li key={item}>{item}</li>)}</ul>
        <small>These are local technical checks, not a rating of motion, story or visual quality.</small>
      </details>}
      <div className="inline"><a href={'/api/exports/'+selected.id+'/mp4'} download="Wanderer-export.mp4"><Download size={15}/> Download MP4</a>
      {selected.result.srt&&<a href={'/api/exports/'+selected.id+'/srt'} download="Wanderer-captions.srt">Download SRT</a>}</div>
    </section>:<p className="muted">No verified project render yet.</p>}
    {!!history.length&&!previewOnly&&<details><summary>Export history</summary>
      <ul className="art-links">{history.slice(0,12).map(e=><li key={e.id}><strong>{e.stage}</strong> · {e.options.resolution} · {new Date(e.created).toLocaleString()}
        {e.detail&&<p className="muted">{e.detail}</p>}</li>)}</ul></details>}
  </section>;
}
