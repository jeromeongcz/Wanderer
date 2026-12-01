import { useState } from 'react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { processes } from '../shared/creative.ts';
import type { ModelOption, Provider, Route, Routes } from '../shared/creative.ts';

const providers:Provider[]=['Codex','Claude Code','OpenRouter Free'];
export function AiSettings({routes,limited,refresh}:{routes:Routes;limited:Provider[];refresh:()=>void}){
  const [target,setTarget]=useState('default');
  const saved=target==='default'?routes.default:routes.overrides[target];
  const [provider,setProvider]=useState<Provider>(saved?.provider??'Codex');
  const [model,setModel]=useState(saved?.model??'');
  const [effort,setEffort]=useState(saved?.reasoning??'default');
  const [catalogs,setCatalogs]=useState<Partial<Record<Provider,ModelOption[]>>>({});
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const models=catalogs[provider];
  const supported=models?.find(m=>m.id===model);
  function selectProcess(k:string){
    const r=k==='default'?routes.default:routes.overrides[k];
    setTarget(k);setProvider(r?.provider??routes.default?.provider??'Codex');setModel(r?.model??'');setEffort(r?.reasoning??'default');
    setError('');setStatus('');
  }
  async function act(label:string,fn:()=>Promise<void>){
    setBusy(label);setStatus('');setError('');
    try{await fn();}catch(e){setError(e instanceof Error?e.message:'Provider action failed.');}
    finally{setBusy('');}
  }
  function discover(test=false){
    void act(test?'Checking provider connection':'Discovering models',async()=>{
      const data=await request<{models:ModelOption[]}>('/ai/catalog',{provider,test});
      setCatalogs(old=>({...old,[provider]:data.models}));
      if(!data.models.some(m=>m.id===model&&m.reasoning.includes(effort))){setModel('');setEffort('default');}
      setStatus(`${data.models.length} compatible models reported. No inference requested.`);
    });
  }
  function save(route:Route|null){
    void act('Saving AI route',async()=>{
      const next={default:routes.default,overrides:{...routes.overrides}};
      if(target==='default')next.default=route;
      else if(route)next.overrides[target]=route;
      else delete next.overrides[target];
      await request('/ai/routes',next);refresh();setStatus(route?'Route saved.':'Route cleared.');
    });
  }
  return <section className="panel settings ai-settings">
    <h2>AI providers</h2>
    <p>Set one default, or override the provider, exact model, and reasoning for a specific process. Changing settings never changes an active job. No automatic fallback.</p>
    <label className="setting-row">Configuration<select value={target} disabled={!!busy} onChange={e=>selectProcess(e.target.value)}>
      <option value="default">Global default</option>{processes.map(([id,name])=><option value={id} key={id}>{name}</option>)}
    </select></label>
    {target!=='default'&&<small>{saved?'This process has an explicit override.':'Inherits the global default.'} Later workflow processes can be configured now but do not run in Phase 2.</small>}
    {saved&&<small>Saved: {saved.provider} · {saved.model} · {saved.reasoning}</small>}
    <fieldset className="form ai-fields" disabled={!!busy}>
      <label>Provider<select aria-label="Provider" value={provider} onChange={e=>{setProvider(e.target.value as Provider);setModel('');setEffort('default');setStatus('');setError('');}}>
        {providers.map(p=><option key={p}>{p}</option>)}
      </select></label>
      <div className="inline"><button onClick={()=>discover()}>Refresh models</button><button onClick={()=>discover(true)}>Test connection</button></div>
      <label>Model<select aria-label="Model" value={supported?model:''} onChange={e=>{setModel(e.target.value);setEffort('default');}} disabled={!models?.length}>
        <option value="">{models?'Choose a model':'Refresh models first'}</option>
        {models?.map(m=><option value={m.id} key={m.id}>{m.label} · {m.id}</option>)}
      </select></label>
      <label>Reasoning<select aria-label="Reasoning" value={effort} disabled={!supported} onChange={e=>setEffort(e.target.value)}>
        {(supported?.reasoning??['default']).map(level=><option value={level} key={level}>{level==='default'?'Provider default':level}</option>)}
      </select></label>
      <div className="inline"><button className="primary" disabled={!supported||!supported.reasoning.includes(effort)} onClick={()=>save({provider,model,reasoning:effort})}>Save route</button>
        {saved&&<button onClick={()=>save(null)}>{target==='default'?'Clear default':'Use global default'}</button>}</div>
    </fieldset>
    {provider==='OpenRouter Free'&&<small>Only individually verified free routes are eligible. Set OPENROUTER_API_KEY on the server, not in the browser.</small>}
    {limited.map(p=><div className="message" key={p}><div><strong>{p} is paused.</strong><p>Confirm you’ve checked your allowance before allowing another manual attempt.</p>
      <button disabled={!!busy} onClick={()=>void act('Clearing provider pause',async()=>{await request('/ai/clear-limit',{provider:p});refresh();setStatus('Pause cleared. No job was started.');})}>I checked the allowance</button></div></div>)}
    {busy&&<Progress label={busy}/>}
    {status&&<p role="status">{status}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
  </section>;
}
