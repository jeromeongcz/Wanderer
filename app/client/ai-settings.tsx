import { useEffect, useState } from 'react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { AiSteps } from './ai-steps.tsx';
import type { ModelOption, Provider, Route, Routes } from '../shared/creative.ts';

const providers:{id:Provider;kind:string;note:string}[]=[
  {id:'Codex',kind:'codex · ChatGPT sign-in',note:'Sign in from a terminal with codex login, then check status here.'},
  {id:'Claude Code',kind:'claude · Claude Code sign-in',note:'Sign in with Claude Code on this machine, then check status here.'},
  {id:'OpenRouter Free',kind:'openrouter · free models only',note:'Only individually verified free routes are eligible. The key is stored on this computer, never in the browser.'},
];
type Pick={model:string;effort:string};
type Health={ok:boolean;detail:string};
export const providerIds:Provider[]=['Codex','Claude Code','OpenRouter Free'];
export function AiSettings({routes,limited,refresh}:{routes:Routes;limited:Provider[];refresh:()=>void}){
  const saved=routes.default;
  const [catalogs,setCatalogs]=useState<Partial<Record<Provider,ModelOption[]>>>({});
  const [health,setHealth]=useState<Partial<Record<Provider,Health>>>({});
  const [picks,setPicks]=useState<Partial<Record<Provider,Pick>>>({});
  const [keyState,setKeyState]=useState<{configured:boolean;source:string|null}>({configured:false,source:null});
  const [keyInput,setKeyInput]=useState('');
  const [editingKey,setEditingKey]=useState(false);
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const pickFor=(p:Provider):Pick=>picks[p]??(saved?.provider===p?{model:saved.model,effort:saved.reasoning}:{model:'',effort:'default'});
  const setPick=(p:Provider,v:Pick)=>setPicks(old=>({...old,[p]:v}));
  async function act(label:string,fn:()=>Promise<void>){
    setBusy(label);setStatus('');setError('');
    try{await fn();}catch(e){setError(e instanceof Error?e.message:'Provider action failed.');}
    finally{setBusy('');}
  }
  async function loadCatalog(p:Provider,test=false){
    try{
      const data=await request<{models:ModelOption[]}>('/ai/catalog',{provider:p,test});
      setCatalogs(old=>({...old,[p]:data.models}));
      setHealth(old=>({...old,[p]:{ok:true,detail:`${data.models.length} compatible models reported. No inference requested.`}}));
      return data.models;
    }catch(e){
      setHealth(old=>({...old,[p]:{ok:false,detail:e instanceof Error?e.message:'Provider unavailable.'}}));throw e;
    }
  }
  function discover(p:Provider,test=false){
    void act(test?`Checking ${p} connection`:`Discovering ${p} models`,async()=>{
      const models=await loadCatalog(p,test);
      const cur=pickFor(p);
      if(!models.some(m=>m.id===cur.model&&m.reasoning.includes(cur.effort)))setPick(p,{model:'',effort:'default'});
      setStatus(`${p}: ${models.length} compatible models reported. No inference requested.`);
    });
  }
  function save(route:Route|null){
    void act('Saving AI route',async()=>{
      await request('/ai/routes',{default:route,overrides:routes.overrides});refresh();setPicks({});setStatus(route?'Global default saved.':'Global default cleared.');
    });
  }
  useEffect(()=>{request<{configured:boolean;source:string|null}>('/ai/openrouter-key').then(setKeyState).catch(()=>{});},[]);
  // The providers you actually use load their models by themselves. Listing models sends nothing to the AI and uses no tokens.
  const [loading,setLoading]=useState<Provider[]>([]);
  const inUse=[...new Set([saved,...Object.values(routes.overrides)].flatMap(r=>r?[r.provider]:[]))].sort().join(',');
  useEffect(()=>{
    for(const p of (inUse?inUse.split(','):[]) as Provider[]){
      if(catalogs[p])continue;
      setLoading(list=>[...list,p]);
      void loadCatalog(p).catch(()=>{}).finally(()=>setLoading(list=>list.filter(x=>x!==p)));
    }
  },[inUse]);
  function saveKey(){
    void act('Connecting to OpenRouter',async()=>{
      try{
        setKeyState(await request('/ai/openrouter-key',{key:keyInput}));
        setKeyInput('');setEditingKey(false);
      }catch(e){setHealth(old=>({...old,'OpenRouter Free':{ok:false,detail:e instanceof Error?e.message:'Could not verify the key.'}}));throw e;}
      try{
        await loadCatalog('OpenRouter Free');
        setStatus('OpenRouter key saved and verified. Choose a model and click Use this Provider.');
      }catch{
        setStatus('Your OpenRouter key was verified and saved. No compatible models were loaded yet. Use Refresh models to retry without re-entering the key.');
      }
    });
  }
  function removeKey(){
    void act('Removing OpenRouter key',async()=>{
      setKeyState(await request('/ai/openrouter-key',{key:null}));
      setHealth(old=>({...old,'OpenRouter Free':undefined}));
      setStatus('Saved OpenRouter key removed.');
    });
  }
  function useProvider(p:Provider){
    void act(`Checking ${p}`,async()=>{
      let models:ModelOption[];
      try{models=await loadCatalog(p,true);}
      catch(e){
        const why=e instanceof Error?e.message:'Provider unavailable.';
        if(p==='OpenRouter Free')throw e;
        try{await request('/ai/signin',{provider:p});}
        catch(s){throw new Error(`${why} ${s instanceof Error?s.message:''}`.trim());}
        setStatus(`${p} is not ready (${why}) Sign-in was started in your browser or terminal. Finish it, then click Use this Provider again.`);
        return;
      }
      const cur=pickFor(p);
      const model=models.find(m=>m.id===cur.model&&m.reasoning.includes(cur.effort))?{model:cur.model,reasoning:cur.effort}
        :models[0]?{model:models[0].id,reasoning:'default'}:null;
      if(!model)throw new Error(`${p} reported no compatible models.`);
      await request('/ai/routes',{default:{provider:p,...model},overrides:routes.overrides});
      refresh();setPicks({});setStatus(`Now using ${p} · ${model.model}${cur.model===model.model?'':' (first available model; change it above)'}.`);
    });
  }
  return <section className="panel settings ai-settings">
    <h2>AI Provider</h2>
    <p>Choose which provider powers research, scripts and storyboards. Only the selected provider is used — no automatic fallback. Changing settings never changes an active job.</p>
    <h3>Available Providers</h3>
    <div className="provider-grid">{providers.map(({id,kind,note})=>{
      const active=saved?.provider===id;
      const h=health[id];
      const models=catalogs[id];
      const pick=pickFor(id);
      const supported=models?.find(m=>m.id===pick.model);
      const paused=limited.includes(id);
      return <div key={id} className={`provider-card${active?' provider-card-active':''}`}>
        <div className="provider-card-header">
          <div><strong>{id}</strong>{active&&<span className="provider-active"> ● ACTIVE</span>}<small>{kind}</small></div>
          <span className={`pill ${paused?'warn':h?(h.ok?'good':'bad'):'neutral'}`}>{paused?'Paused':h?(h.ok?'Available':'Unavailable'):'Not checked'}</span>
        </div>
        <small>{h?.detail??note}</small>
        {active&&saved&&<small>Model · {saved.model} · {saved.reasoning==='default'?'provider default reasoning':saved.reasoning}</small>}
        {id==='OpenRouter Free'&&<div className="key-box">
          <small>{keyState.configured?`API key configured (${keyState.source==='saved'?'saved on this computer':'from server environment'}).`:'No API key yet. Get a free key at openrouter.ai/keys.'}</small>
          {(!keyState.configured||editingKey)&&<><label>{keyState.configured?'New API key':'API key'}<input type="password" autoComplete="off" spellCheck={false} placeholder="sk-or-…" value={keyInput} disabled={!!busy} onChange={e=>setKeyInput(e.target.value)}/></label>
            <div className="inline"><button className="primary" disabled={!!busy||keyInput.trim().length<16} onClick={saveKey}>{keyState.configured?'Update key':'Save & connect'}</button>
              {editingKey&&<button disabled={!!busy} onClick={()=>{setEditingKey(false);setKeyInput('');}}>Cancel</button>}</div></>}
          {keyState.configured&&!editingKey&&<div className="inline"><button disabled={!!busy} onClick={()=>setEditingKey(true)}>Update API key</button>
            {keyState.source==='saved'&&<button disabled={!!busy} onClick={removeKey}>Remove key</button>}</div>}
        </div>}
        <label>Model<select aria-label={`${id} model`} value={supported?pick.model:''} disabled={!models?.length||!!busy}
          onChange={e=>setPick(id,{model:e.target.value,effort:'default'})}>
          <option value="">{models?'Choose a model':loading.includes(id)?'Loading models…':'Refresh models first'}</option>
          {models?.map(m=><option value={m.id} key={m.id}>{m.label} · {m.id}</option>)}
        </select></label>
        <label>Reasoning<select aria-label={`${id} reasoning`} value={pick.effort} disabled={!supported||!!busy} onChange={e=>setPick(id,{...pick,effort:e.target.value})}>
          {(supported?.reasoning??['default']).map(level=><option value={level} key={level}>{level==='default'?'Provider default':level}</option>)}
        </select></label>
        <div className="inline provider-card-actions">
          <button className="primary" disabled={!!busy} onClick={()=>supported?save({provider:id,model:pick.model,reasoning:pick.effort}):useProvider(id)}>{active?'Update model':'Use this Provider'}</button>
          <button disabled={!!busy} onClick={()=>discover(id,true)}>Check status</button>
          <button disabled={!!busy} onClick={()=>discover(id)}>Refresh models</button>
        </div>
        {paused&&<div className="message"><div><strong>{id} is paused.</strong><p>Confirm you’ve checked your allowance before allowing another manual attempt.</p>
          <button disabled={!!busy} onClick={()=>void act('Clearing provider pause',async()=>{await request('/ai/clear-limit',{provider:id});refresh();setStatus('Pause cleared. No job was started.');})}>I checked the allowance</button></div></div>}
      </div>;})}</div>
    {saved&&<div className="inline"><button disabled={!!busy} onClick={()=>save(null)}>Clear global default</button></div>}
    {busy&&<Progress label={busy}/>}
    {status&&<p role="status">{status}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    <AiSteps routes={routes} catalogs={catalogs} loadCatalog={loadCatalog} refresh={refresh} busy={!!busy}/>
  </section>;
}
