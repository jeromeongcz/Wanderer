import { useMemo, useState } from 'react';
import { request } from './api.ts';
import { processes } from '../shared/creative.ts';
import type { ModelOption, Provider, Route, Routes } from '../shared/creative.ts';

const providerIds:Provider[]=['Codex','Claude Code','OpenRouter Free'];
type Row={provider:''|Provider;model:string;reasoning:string};
const blank:Row={provider:'',model:'',reasoning:'default'};
const fromRoutes=(r:Routes):Record<string,Row>=>Object.fromEntries(processes.map(([id])=>{
  const o=r.overrides[id];return [id,o?{provider:o.provider,model:o.model,reasoning:o.reasoning}:blank];}));
const same=(a:Row,b:Row)=>a.provider===b.provider&&a.model===b.model&&a.reasoning===b.reasoning;

/** Per-step AI: each step inherits the global default or explicitly overrides provider, model and reasoning. Saved together. */
export function AiSteps({routes,catalogs,loadCatalog,refresh,busy}:{routes:Routes;catalogs:Partial<Record<Provider,ModelOption[]>>;
  loadCatalog:(p:Provider)=>Promise<ModelOption[]>;refresh:()=>void;busy:boolean}){
  const saved=useMemo(()=>fromRoutes(routes),[routes]);
  const [draft,setDraft]=useState<Record<string,Row>|null>(null);
  const rows=draft??saved;
  const [working,setWorking]=useState(false);
  const [msg,setMsg]=useState<{kind:'ok'|'error';text:string}|null>(null);
  const row=(id:string)=>rows[id]??blank;
  const dirty=processes.some(([id])=>!same(row(id),saved[id]??blank));
  const set=(id:string,row:Row)=>setDraft({...rows,[id]:row});
  const incomplete=(id:string)=>{
    const r=row(id);if(!r.provider)return false;
    return !catalogs[r.provider]?.find(m=>m.id===r.model)?.reasoning.includes(r.reasoning);
  };
  const needsModels=providerIds.filter(p=>!catalogs[p]&&processes.some(([id])=>row(id).provider===p));
  async function run(fn:()=>Promise<void>){
    setWorking(true);setMsg(null);
    try{await fn();}catch(e){setMsg({kind:'error',text:e instanceof Error?e.message:'Provider action failed.'});}
    finally{setWorking(false);}
  }
  const loadAll=()=>run(async()=>{
    const failed:string[]=[];
    for(const p of providerIds)try{await loadCatalog(p);}catch{failed.push(p);}
    setMsg(failed.length?{kind:'error',text:`Could not list models for: ${failed.join(', ')}. See its card above.`}:{kind:'ok',text:'Models refreshed. No inference requested.'});
  });
  const save=()=>run(async()=>{
    const overrides:Record<string,Route>={};
    for(const [id,name] of processes){
      const r=row(id);if(!r.provider)continue;
      if(incomplete(id))throw new Error(`${name}: choose a model and a reasoning level the provider reports.`);
      overrides[id]={provider:r.provider,model:r.model,reasoning:r.reasoning};
    }
    await request('/ai/routes',{default:routes.default,overrides});
    setDraft(null);refresh();
    setMsg({kind:'ok',text:'Saved. New jobs use these routes; a running job keeps the route it started with.'});
  });
  const inherited=routes.default?`${routes.default.provider} · ${routes.default.model}`:'no default set';
  return <div className="ai-steps-card">
    <h3>AI for each step</h3>
    <p>Each step inherits the global default or uses its own provider, model and reasoning. Changes apply to future jobs only, and the work never switches provider on its own. Later workflow steps can be configured now but do not run in Phase 2.</p>
    <div className="inline"><button disabled={busy||working} onClick={()=>void loadAll()}>Refresh models</button>
      {needsModels.length>0&&<small>Refresh models to edit steps that use {needsModels.join(', ')}.</small>}</div>
    <div className="ai-steps" role="group" aria-label="Provider, model and reasoning for each step">
      <div className="ai-step ai-step-head" aria-hidden="true"><span>Step</span><span>Provider</span><span>Model</span><span>Reasoning</span></div>
      {processes.map(([id,name])=>{
        const r=row(id);const models=r.provider?catalogs[r.provider]:undefined;
        const m=models?.find(x=>x.id===r.model);
        return <div className="ai-step" key={id}>
          <div><strong>{name}</strong><small>{r.provider?'Explicit override':`Inherits global default (${inherited})`}</small></div>
          <label><span className="ai-lab">Provider</span><select aria-label={`${name} provider`} value={r.provider} disabled={busy||working}
            onChange={e=>set(id,{provider:e.target.value as ''|Provider,model:'',reasoning:'default'})}>
            <option value="">Global default</option>{providerIds.map(p=><option key={p}>{p}</option>)}</select></label>
          <label><span className="ai-lab">Model</span><select aria-label={`${name} model`} value={m?r.model:''} disabled={!r.provider||!models?.length||busy||working}
            onChange={e=>set(id,{...r,model:e.target.value,reasoning:'default'})}>
            <option value="">{!r.provider?'Uses default':models?'Choose a model':'Refresh models first'}</option>
            {r.provider&&r.model&&!m&&<option value={r.model}>{r.model} (refresh to verify)</option>}
            {models?.map(x=><option key={x.id} value={x.id}>{x.label} · {x.id}</option>)}</select></label>
          <label><span className="ai-lab">Reasoning</span><select aria-label={`${name} reasoning`} value={r.reasoning} disabled={!m||busy||working}
            onChange={e=>set(id,{...r,reasoning:e.target.value})}>
            {(m?.reasoning??[r.reasoning]).map(l=><option key={l} value={l}>{l==='default'?'Provider default':l}</option>)}</select></label>
        </div>;})}
    </div>
    <div className="inline"><button className="primary" disabled={!dirty||busy||working} onClick={()=>void save()}>{working?'Saving…':'Save changes'}</button>
      {dirty&&<button disabled={working} onClick={()=>setDraft(null)}>Discard</button>}{dirty&&<small>Unsaved changes</small>}</div>
    {msg&&<p className={msg.kind==='error'?'error':''} role={msg.kind==='error'?'alert':'status'}>{msg.text}</p>}
  </div>;
}
